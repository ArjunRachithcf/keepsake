// Kids act alone, their parents are told (slices 4.6a and 4.6b, ADR 0018). One notice kind, `kid_did`, points at the
// audit row of what a kid did and goes at the next tick to the kid's parents (the admins when none is set:
// `managesKid`), each only while their own `kid_notices` switch is on (it is by default). What the kid did is read from
// the audit action (`KID_DID`): a wish removed (4.6a); a listed wish changed, a suggestion said no to, the birthday
// changed, the profile changed, whether others read their age, a thank-you written, and signing out (4.6b). The web
// shows nothing for a `did` it does not know yet (slice 0.8).
//
// A notice is told and listed only while what it points at still stands (`stands`): a removal not put back, a change
// not undone or overtaken by a newer one, a no not taken back, the latest change of the birthday or of the age switch,
// a thank-you still there. A parent may take back a change of a wish or of the profile from the notice (`undoKidDid`):
// what it read before the kid's first change not yet undone is kept for that, with what the kid left (notices/before.ts),
// one run a day, so a kid who changes their profile ten times tells a parent once, and only the parts nobody else has
// written since are put back.
//
// The givers of a removed wish are told too, by `claim_lost`, but only at the morning batch (a batch kind, push.ts; from
// slice 5.1b also of a listed wish its person or a keeper removed, wishes.ts `removeWish`):
// a giver's phone lighting up half a minute after the kid's tap would show the kid, who watches, that someone had a
// gift on it. Who it tells is found at the batch, from the gifts on the wish then, while that removal still holds: one a
// parent put back before the morning tells no giver at all, and the pending row is written for every removal alike, so
// the request does the same work whether or not anyone gives it.
//
// A kid can act as often as they like, so a parent is told at most `KID_DID_PER_DAY` things a kid did in one day (the
// rest are on the kid's page): otherwise a kid alone could fill a parent's notices and push their other news, a new
// admin among it, out of the list (4.6a review, finding 1).
import { and, count, desc, eq, gt } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { getPerson, household, managesKid, type Person } from '../household/people';
import { getProfile, profileStillChanged, undoProfileChange, type ProfileParts } from '../household/profile';
import { getThankYou } from '../thanks/thanks';
import { getWish, undoWishChange, WISH_PARTS, type Wish, type WishFields } from '../wishes/wishes';
import { beforeOf, stillChanged, undone, type Before } from './before';

type Audit = typeof t.audit.$inferSelect;
type AuditAction = Audit['action'];

/** What a kid did, by the audit action a `kid_did` notice points at: what `Notice.did` says. */
export const KID_DID = {
  wish_kid_removed: 'removed', wish_kid_edited: 'edited', wish_said_no: 'declined', birthday_kid_changed: 'birthday',
  profile_kid_changed: 'profile', show_age_kid_changed: 'show_age', kid_thanked: 'thanked', kid_signed_out: 'signed_out',
} as const satisfies Partial<Record<AuditAction, string>>;
export type KidDid = (typeof KID_DID)[keyof typeof KID_DID];
const isKidAction = (a: AuditAction): a is keyof typeof KID_DID => Object.hasOwn(KID_DID, a);

export const auditRow = (db: Db, id: string): Audit | undefined => db.select().from(t.audit).where(eq(t.audit.id, id)).get();

/** What a `kid_did` audit row says the kid did, or null for a row that is not one. */
export const kidDid = (a: Audit): KidDid | null => (isKidAction(a.action) ? KID_DID[a.action] : null);

/** At most this many `kid_did` notices from one kid reach one parent on one day (the notice's `day`). */
export const KID_DID_PER_DAY = 10;

/** A kid's acts that may repeat without end (signing out, their birthday, the age switch): `mayLog` bounds their rows. */
export type RepeatedAct = 'birthday_kid_changed' | 'kid_signed_out' | 'show_age_kid_changed';
/** A sign-out within this long of the last one is the same: the page's `/me/signing-out` and the sign-out itself. */
export const SIGNED_OUT_GAP_MS = 10 * 60_000;

/**
 * Whether a kid's act that may repeat still leaves an audit row, and so a `kid_did` (4.6b review, finding 4): fewer than
 * `KID_DID_PER_DAY` of the same in the last 24 hours, and no sign-out in the last `SIGNED_OUT_GAP_MS`. The notices are
 * capped already (`kidDidTold`); this keeps a kid looping a request from growing the audit log and the queue without
 * end. The act itself is done either way, and the parents have already been told of one like it.
 */
export function mayLog(db: Db, kidId: string, action: RepeatedAct, now = new Date()): boolean {
  const since = (ms: number) => db.select({ n: count() }).from(t.audit)
    .where(and(eq(t.audit.actorId, kidId), eq(t.audit.action, action), gt(t.audit.at, new Date(now.getTime() - ms).toISOString()))).get()?.n ?? 0;
  return since(24 * 3600_000) < KID_DID_PER_DAY && (action !== 'kid_signed_out' || since(SIGNED_OUT_GAP_MS) === 0);
}

/**
 * Something a kid did alone, kept (slice 4.6b): its audit row, whose id the caller hands to the queue as a `kid_did` in
 * the same transaction. `subjectId`: what it points at (the kid for the birthday and signing out, the thank-you). Null,
 * and nothing written, for an act repeated past `mayLog` (a thank-you is once a gift).
 */
export function kidActed(db: Db, kid: Pick<Person, 'id'>, action: 'birthday_kid_changed' | 'kid_thanked' | 'kid_signed_out', subjectId: string): string | null {
  if (action !== 'kid_thanked' && !mayLog(db, kid.id, action)) return null;
  const id = ulid();
  db.insert(t.audit).values({ id, at: new Date().toISOString(), actorId: kid.id, action, subjectId }).run();
  return id;
}

/**
 * A kid's change to a listed wish (`wish_kid_edited`), while it stands: the latest run's (an earlier day's is overtaken
 * by it), on a wish still on the list, with some part still as the kid left it. `was`: what Undo would make it read.
 */
export function changeOf(db: Db, a: Audit): { wish: Wish; was: WishFields; before: Before<WishFields> } | undefined {
  if (a.action !== 'wish_kid_edited') return undefined;
  const w = getWish(db, a.subjectId);
  const b = w && beforeOf<WishFields>(w.beforeJson);
  if (!w || !b || b.audit !== a.id || w.personId !== a.actorId || w.state !== 'listed' || !stillChanged(b, w, WISH_PARTS)) return undefined;
  return { wish: w, was: undone(b, w as WishFields, WISH_PARTS), before: b };
}

/** A kid's no to a suggestion for them (`wish_said_no` by its own person), while it stands: still declined by that no. */
export function noOf(db: Db, a: Audit): Wish | undefined {
  if (a.action !== 'wish_said_no') return undefined;
  const w = getWish(db, a.subjectId);
  return w && w.state === 'declined' && w.personId === a.actorId && w.decidedBy === a.actorId && w.decidedAt === a.at ? w : undefined;
}

/** A kid's change to their profile (`profile_kid_changed`), while it stands: the latest run's, some part still as the kid left it. */
export function profileChangeOf(db: Db, a: Audit): Before<ProfileParts> | undefined {
  if (a.action !== 'profile_kid_changed') return undefined;
  const p = getProfile(db, a.subjectId);
  const b = beforeOf<ProfileParts>(p.beforeJson);
  return b && b.audit === a.id && profileStillChanged(p, b) ? b : undefined;
}

/** Whether this is the kid's latest row of its action about the same thing (the birthday, the age switch): an older one is overtaken. */
const latest = (db: Db, a: Audit) => db.select({ id: t.audit.id }).from(t.audit)
  .where(and(eq(t.audit.action, a.action), eq(t.audit.subjectId, a.subjectId))).orderBy(desc(t.audit.at), desc(t.audit.id)).limit(1).get()?.id === a.id;

/** Whether what a kid did still stands, so that a notice pointing at it means something (see the file's head). */
export function stands(db: Db, a: Audit): boolean {
  switch (kidDid(a)) {
    case 'removed': return Boolean(removalOf(db, a));
    case 'edited': return Boolean(changeOf(db, a));
    case 'declined': return Boolean(noOf(db, a));
    case 'profile': return Boolean(profileChangeOf(db, a));
    case 'birthday': case 'show_age': return a.subjectId === a.actorId && latest(db, a);
    case 'thanked': { const x = getThankYou(db, a.subjectId); return Boolean(x && x.writtenBy === a.actorId); }
    case 'signed_out': return a.subjectId === a.actorId;
    case null: return false;
  }
}

/**
 * A parent takes back a kid's change from its `kid_did` notice (slice 4.6b): the parts of a listed wish, or of the
 * profile, the kid changed and nobody has written since read as before the kid's change. Only whoever the kid's change may tell (`managesKid`, the switch aside) and only while
 * it stands; else 409 `undo_gone` (undone already, overtaken by a newer change, or nothing that can be undone).
 */
export function undoKidDid(db: Db, me: Person, auditId: string): void {
  const a = auditRow(db, auditId);
  const kid = a && getPerson(db, a.actorId);
  if (!a || !kid || !managesKid(db, me, kid)) throw new Refused(409, 'undo_gone');
  const change = changeOf(db, a);
  if (change) { undoWishChange(db, me, change.wish, change.before); return; }
  const before = profileChangeOf(db, a);
  if (before) { undoProfileChange(db, me, kid.id, before); return; }
  throw new Refused(409, 'undo_gone');
}

/**
 * Who a `kid_did` tells, at the tick (`day`: the pending row's): the kid's parents (the admins when none is set), each
 * with `kid_notices` on and told fewer than `KID_DID_PER_DAY` things that kid did that day. Nobody for a row that is not
 * a kid's act, once its actor is no longer a kid, or for an act that no longer stands (`stands`: a removal put back,
 * a change undone, before the tick: a push with nothing new behind it, 4.6a review, finding 5).
 */
export function kidDidTold(db: Db, auditId: string, day: string): string[] {
  const a = auditRow(db, auditId);
  const did = a && kidDid(a);
  if (!a || !did || !stands(db, a)) return [];
  const kid = getPerson(db, a.actorId);
  if (!kid || kid.role !== 'kid') return [];
  const toldToday = (personId: string) => db.select({ n: count() }).from(t.notice).innerJoin(t.audit, eq(t.notice.subjectId, t.audit.id))
    .where(and(eq(t.notice.personId, personId), eq(t.notice.kind, 'kid_did'), eq(t.notice.day, day), eq(t.audit.actorId, kid.id))).get()?.n ?? 0;
  return household(db).filter((m) => m.kidNotices === 1 && managesKid(db, m, kid) && toldToday(m.id) < KID_DID_PER_DAY).map((m) => m.id);
}

/**
 * The wish a kid's removal (audit `wish_kid_removed`) took off their list, while that removal holds: still removed, and
 * by this removal (`removed_at` is the audit row's moment; a wish put back and removed again is a newer one). Else
 * undefined: put back, purged, or gone with its person. Also a grown-up's removal of a listed wish (`wish_removed`,
 * slice 5.1b), while a gift still holds it.
 */
export function removalOf(db: Db, a: Audit): Wish | undefined {
  if (a.action !== 'wish_kid_removed' && a.action !== 'wish_removed') return undefined;
  const w = getWish(db, a.subjectId);
  return w && w.state === 'removed' && w.removedAt === a.at ? w : undefined;
}

/**
 * Who a `claim_lost` tells, at the morning batch: whoever has a gift on the wish then (a claim, a share, or the group
 * gift they started), while the removal holds and only for one removed from the list (a waiting wish was seen by no
 * giver: they see it again only if its person grows up, ADR 0018). Never someone the same removal's `kid_did` told: a
 * parent who gives to their kid hears of it once, with "Put it back". Who that was is read from the notices it made,
 * not worked out again now: a parent's switch, or who the kid's parents are, may have changed since the tick (4.6a
 * review, finding 2). Only while its `kid_did` still waits for a tick (a removal just before the batch) is it worked
 * out, as that tick will. From slice 5.1b a grown-up's removal of a listed wish tells its givers the same way (no
 * `kid_did` there), never the one who removed it (a parent who gives to their kid and removed the wish themselves).
 */
export function claimLostTold(db: Db, auditId: string): string[] {
  const a = auditRow(db, auditId);
  const w = a && removalOf(db, a);
  if (!a || !w || w.removedFrom === 'awaiting_parent') return [];
  const givers = new Set([
    ...db.select({ id: t.claim.giverId }).from(t.claim).where(eq(t.claim.wishId, w.id)).all().map((r) => r.id),
    // whoever gives a claim on it with its giver (slice 5.4)
    ...db.select({ id: t.claimWith.personId }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId)).where(eq(t.claim.wishId, w.id)).all().map((r) => r.id),
    ...db.select({ id: t.share.giverId }).from(t.share).where(eq(t.share.wishId, w.id)).all().map((r) => r.id),
    ...db.select({ id: t.groupGift.organizerId }).from(t.groupGift).where(eq(t.groupGift.wishId, w.id)).all().map((r) => r.id),
  ].filter((id): id is string => id !== null));
  const waiting = db.select({ day: t.pendingNotice.day }).from(t.pendingNotice)
    .where(and(eq(t.pendingNotice.kind, 'kid_did'), eq(t.pendingNotice.subjectId, auditId))).get();
  const told = new Set(waiting ? kidDidTold(db, auditId, waiting.day)
    : db.select({ id: t.notice.personId }).from(t.notice).where(and(eq(t.notice.kind, 'kid_did'), eq(t.notice.subjectId, auditId))).all().map((r) => r.id));
  return [...givers].filter((id) => !told.has(id) && id !== a.actorId);
}
