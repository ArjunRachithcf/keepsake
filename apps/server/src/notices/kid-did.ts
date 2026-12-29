// Kids act alone, their parents are told (slice 4.6a, ADR 0018). One notice kind, `kid_did`, points at the audit row of
// what a kid did and goes at the next tick to the kid's parents (the admins when none is set: `managesKid`), each only
// while their own `kid_notices` switch is on (it is by default). 4.6a tells one thing, a wish the kid removed; 4.6b adds
// the others by their audit action (`KID_DID`), and the web shows nothing for a `did` it does not know yet (slice 0.8).
//
// The givers of a removed wish are told too, by `claim_lost`, but only at the morning batch (a batch kind, push.ts):
// a giver's phone lighting up half a minute after the kid's tap would show the kid, who watches, that someone had a
// gift on it. Who it tells is found at the batch, from the gifts on the wish then, while that removal still holds: one a
// parent put back before the morning tells no giver at all, and the pending row is written for every removal alike, so
// the request does the same work whether or not anyone gives it.
//
// A kid can remove as often as they add, so a parent is told at most `KID_DID_PER_DAY` things a kid did in one day (the
// rest are on the kid's page, under "Removed by"): otherwise a kid alone could fill a parent's notices and push their
// other news, a new admin among it, out of the list (4.6a review, finding 1).
import { and, count, eq } from 'drizzle-orm';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { getPerson, household, managesKid } from '../household/people';
import { getWish, type Wish } from '../wishes/wishes';

type Audit = typeof t.audit.$inferSelect;
type AuditAction = Audit['action'];

/** What a kid did, as a `kid_did` notice names it (`Notice.did`), by the audit action it points at. */
export const KID_DID = { wish_kid_removed: 'removed' } as const satisfies Partial<Record<AuditAction, string>>;
export type KidDid = (typeof KID_DID)[keyof typeof KID_DID];
const isKidAction = (a: AuditAction): a is keyof typeof KID_DID => Object.hasOwn(KID_DID, a);

export const auditRow = (db: Db, id: string): Audit | undefined => db.select().from(t.audit).where(eq(t.audit.id, id)).get();

/** What a `kid_did` audit row says the kid did, or null for a row that is not one. */
export const kidDid = (a: Audit): KidDid | null => (isKidAction(a.action) ? KID_DID[a.action] : null);

/** At most this many `kid_did` notices from one kid reach one parent on one day (the notice's `day`). */
export const KID_DID_PER_DAY = 10;

/**
 * Who a `kid_did` tells, at the tick (`day`: the pending row's): the kid's parents (the admins when none is set), each
 * with `kid_notices` on and told fewer than `KID_DID_PER_DAY` things that kid did that day. Nobody for a row that is not
 * a kid's act, once its actor is no longer a kid, or for a removal that no longer holds (put back, removed again or
 * purged before the tick: a push with nothing new behind it, 4.6a review, finding 5).
 */
export function kidDidTold(db: Db, auditId: string, day: string): string[] {
  const a = auditRow(db, auditId);
  const did = a && kidDid(a);
  if (!a || !did || (did === 'removed' && !removalOf(db, a))) return [];
  const kid = getPerson(db, a.actorId);
  if (!kid || kid.role !== 'kid') return [];
  const toldToday = (personId: string) => db.select({ n: count() }).from(t.notice).innerJoin(t.audit, eq(t.notice.subjectId, t.audit.id))
    .where(and(eq(t.notice.personId, personId), eq(t.notice.kind, 'kid_did'), eq(t.notice.day, day), eq(t.audit.actorId, kid.id))).get()?.n ?? 0;
  return household(db).filter((m) => m.kidNotices === 1 && managesKid(db, m, kid) && toldToday(m.id) < KID_DID_PER_DAY).map((m) => m.id);
}

/**
 * The wish a kid's removal (audit `wish_kid_removed`) took off their list, while that removal holds: still removed, and
 * by this removal (`removed_at` is the audit row's moment; a wish put back and removed again is a newer one). Else
 * undefined: put back, purged, or gone with its person.
 */
export function removalOf(db: Db, a: Audit): Wish | undefined {
  if (a.action !== 'wish_kid_removed') return undefined;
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
 * out, as that tick will.
 */
export function claimLostTold(db: Db, auditId: string): string[] {
  const a = auditRow(db, auditId);
  const w = a && removalOf(db, a);
  if (!w || w.removedFrom === 'awaiting_parent') return [];
  const givers = new Set([
    ...db.select({ id: t.claim.giverId }).from(t.claim).where(eq(t.claim.wishId, w.id)).all().map((r) => r.id),
    ...db.select({ id: t.share.giverId }).from(t.share).where(eq(t.share.wishId, w.id)).all().map((r) => r.id),
    ...db.select({ id: t.groupGift.organizerId }).from(t.groupGift).where(eq(t.groupGift.wishId, w.id)).all().map((r) => r.id),
  ].filter((id): id is string => id !== null));
  const waiting = db.select({ day: t.pendingNotice.day }).from(t.pendingNotice)
    .where(and(eq(t.pendingNotice.kind, 'kid_did'), eq(t.pendingNotice.subjectId, auditId))).get();
  const told = new Set(waiting ? kidDidTold(db, auditId, waiting.day)
    : db.select({ id: t.notice.personId }).from(t.notice).where(and(eq(t.notice.kind, 'kid_did'), eq(t.notice.subjectId, auditId))).all().map((r) => r.id));
  return [...givers].filter((id) => !told.has(id));
}
