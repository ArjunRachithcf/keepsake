// The household (spec §2, ADR 0001): people, their roles, and who manages which kid. Standalone keeps them here; under
// HomersLab they arrive with each request from the edge (identity.ts) and are kept in step. Kids' managers are
// Keepsake's own in both modes (HomersLab's household API may give them later).
import { and, count, eq, inArray, isNull, ne } from 'drizzle-orm';
import { ulid } from 'ulid';
import { dropBirthday, renameBirthday } from '../celebrations/birthdays';
import type { Db } from '../db/open';
import { asDb } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import type { Identity, Role } from '../identity';
import { isCurrency } from '../money/currencies';
import { joinAutoCircles, noKidStewards } from './circles';
import { claimHolds, dropOffListOf, passOn } from '../gifts/gifts';

export type Person = typeof t.person.$inferSelect;

const rank = (r: Role) => ({ admin: 0, adult: 1, kid: 2 })[r];

/** The name everyone reads for a person (before any nickname, slice 4.7): the one they chose in Keepsake, else their own. */
export const goesBy = (p: Pick<Person, 'name' | 'displayName'>): string => p.displayName || p.name;

export function household(db: Db): Person[] {
  // by the name they go by (slice 4.7: a display name, else their own)
  return db.select().from(t.person).all().sort((a, b) => rank(a.role) - rank(b.role) || goesBy(a).localeCompare(goesBy(b)));
}

export function getPerson(db: Db, id: string): Person | undefined {
  return db.select().from(t.person).where(eq(t.person.id, id)).get();
}

export function mustGetPerson(db: Db, id: string): Person {
  const p = getPerson(db, id);
  if (!p) throw new Refused(404, 'no_such_person');
  return p;
}

/** The kid's managers, or a kept person's keepers, as set; empty when none are set (then the admins keep them: keepsFor). */
export function managersOf(db: Db, kidId: string): string[] {
  return db.select({ id: t.manager.managerId }).from(t.manager).where(eq(t.manager.kidId, kidId)).all().map((r) => r.id);
}

/** Someone others keep (ADR 0018): a kid, or a kept person (no account, slice 4.5). */
export const isKeptOrKid = (p: Pick<Person, 'role' | 'kept'>) => p.role === 'kid' || p.kept === 1;

/**
 * Whether `me` is, for the surprise, the person `personId`: that person, or an account still asked whether it is them
 * ("the same person?", slice 4.5: `join_candidate_of`, which only ever names someone still kept). Until a yes or a no,
 * the account sees no gifts or ideas for them and gives nothing to them, as the person would.
 */
export const asThePerson = (me: Pick<Person, 'id'> & { joinCandidateOf?: string | null }, personId: string): boolean =>
  me.id === personId || (me.joinCandidateOf != null && me.joinCandidateOf === personId);

/**
 * Whether `me` keeps `p` for them (`manager` generalised, slice 4.5): a kid's parent or a kept person's keeper as set,
 * or, while none is set, any admin (so a kid's wish never waits for nobody, and a kept person is never nobody's). Never
 * themselves, never a kid, and nobody keeps a grown-up who has an account.
 */
export function keepsFor(db: Db, me: Pick<Person, 'id' | 'role'>, p: Pick<Person, 'id' | 'role' | 'kept'>): boolean {
  if (!isKeptOrKid(p) || me.id === p.id || me.role === 'kid') return false;
  const set = managersOf(db, p.id);
  return set.length ? set.includes(me.id) : me.role === 'admin';
}

/**
 * Whether `me` manages the kid `kidId`: `keepsFor`, for a kid only (approving a kid's wishes, a kid's photos and sign-in
 * link stay a parent's). False for anyone who is not a kid.
 */
export function managesKid(db: Db, me: Pick<Person, 'id' | 'role'>, kid: Pick<Person, 'id' | 'role'>): boolean {
  return kid.role === 'kid' && keepsFor(db, me, { id: kid.id, role: kid.role, kept: 0 });
}

/** Who keeps a person's list and profile: the person, a kid's managers and a kept person's keepers. */
export function keeps(db: Db, me: Pick<Person, 'id' | 'role'>, p: Pick<Person, 'id' | 'role' | 'kept'>): boolean {
  return me.id === p.id || keepsFor(db, me, p);
}

/** Who keeps someone kept or a kid: their keepers as set, else the admins. */
export function keepersOf(db: Db, p: Pick<Person, 'id'>): string[] {
  const set = managersOf(db, p.id);
  return set.length ? set : db.select({ id: t.person.id }).from(t.person).where(eq(t.person.role, 'admin')).all().map((r) => r.id);
}

export function hasPasskey(db: Db, personId: string): boolean {
  return Boolean(db.select({ id: t.passkey.id }).from(t.passkey).where(eq(t.passkey.personId, personId)).get());
}

/** No admin can sign in yet (standalone): the household needs its setup link. */
export function setupNeeded(db: Db): boolean {
  const row = db.select({ n: count() }).from(t.passkey).innerJoin(t.person, eq(t.person.id, t.passkey.personId))
    .where(eq(t.person.role, 'admin')).get();
  return (row?.n ?? 0) === 0;
}

/** Admins who can sign in (standalone), other than `except`: at least one must stay. */
function adminsWithPasskey(db: Db, except: string): number {
  return db.selectDistinct({ id: t.person.id }).from(t.person).innerJoin(t.passkey, eq(t.passkey.personId, t.person.id))
    .where(and(eq(t.person.role, 'admin'), ne(t.person.id, except))).all().length;
}

export interface PersonInput { name: string; role: Role }

/**
 * Someone new, in the circles that take new people. `kept`: someone without an account (slice 4.5): a child a parent
 * adds, or a kept grown-up. `home`, when given, is the home they live in from the start (a
 * child joins the home of whoever adds them, slice 4.4): they are placed in it first, so a home that takes new people
 * does not take them as well (a person is in at most one home, ADR 0018).
 */
export function addPerson(db: Db, i: PersonInput & { kept?: boolean }, home?: string): Person {
  const at = new Date().toISOString();
  const p = { id: ulid(), name: i.name.trim(), role: i.role, createdAt: at, adminSince: i.role === 'admin' ? at : null, kept: i.kept ? 1 : 0 };
  db.transaction((tx) => {
    tx.insert(t.person).values(p).run();
    if (home) tx.insert(t.circleMember).values({ circleId: home, personId: p.id, steward: 0 }).run();
    // New people join the circles that take them (ADR 0018): on the day circles ship, the one holding everyone.
    joinAutoCircles(asDb(tx), p.id);
  });
  return getPerson(db, p.id)!;
}

/**
 * Someone Keepsake itself keeps, not HomersLab: a kid a parent added here, or a kept person (slice 4.5), so changed and
 * removed here too. One joined with an account carries its edge id and is HomersLab's from then on.
 */
export const keptHere = (p: Pick<Person, 'role' | 'externalId' | 'kept'>) => !p.externalId && (p.role === 'kid' || p.kept === 1);

export function editPerson(db: Db, id: string, patch: Partial<PersonInput>): Person {
  const p = mustGetPerson(db, id);
  const role = patch.role ?? p.role;
  if (role !== 'admin' && p.role === 'admin' && adminsWithPasskey(db, id) === 0) throw new Refused(409, 'admin_needed');
  applyPerson(db, p, patch.name?.trim() ?? p.name, role);
  return getPerson(db, id)!;
}

/** A person's new name and role, and what follows from the role (managers, a former kid's waiting wishes). */
/** How long someone demoted from admin still counts as one for passkey resets. */
export const ADMIN_STAYS_DAYS = 30;
/** An admin, or one demoted within ADMIN_STAYS_DAYS: their passkeys are never reset by another admin. */
export const wasAdmin = (p: Pick<Person, 'role' | 'adminUntil'>, now = new Date()) => p.role === 'admin' || (p.adminUntil !== null && p.adminUntil > now.toISOString());

function applyPerson(db: Db, p: Person, name: string, role: Role): void {
  const id = p.id;
  db.transaction((tx) => {
    tx.update(t.person).set({ name, role }).where(eq(t.person.id, id)).run();
    if (name !== p.name) renameBirthday(asDb(tx), id, p.name);
    // Since when they are an admin (Gate re-attack B1): a second admin's yes to a reset counts after a week only.
    if (role === 'admin' && p.role !== 'admin') tx.update(t.person).set({ adminSince: new Date().toISOString() }).where(eq(t.person.id, id)).run();
    if (role !== 'admin') tx.update(t.person).set({ adminSince: null }).where(eq(t.person.id, id)).run();
    // Someone who stops being a kid has no managers, unless kept (their keepers stay, slice 4.5); a kid manages nobody.
    if (role !== 'kid' && p.kept !== 1) tx.delete(t.manager).where(eq(t.manager.kidId, id)).run();
    if (role === 'kid') tx.delete(t.manager).where(eq(t.manager.managerId, id)).run();
    // A circle's stewards are grown-ups (ADR 0018).
    if (role === 'kid') noKidStewards(asDb(tx), id);
    if (role !== 'kid' && p.role === 'kid') settleKidWishes(asDb(tx), id);
    // An admin who stops being one takes their unused invites along (Philobiblos ADR 0010): otherwise they could still
    // put a passkey on someone else's account with one.
    if (p.role === 'admin' && role !== 'admin') {
      tx.delete(t.invite).where(and(eq(t.invite.createdBy, id), eq(t.invite.kind, 'admin'), isNull(t.invite.usedAt))).run();
      // Still an admin for passkey resets for a while (Gate routes M1): demoting someone, resetting them and promoting
      // them again would otherwise get round "never an admin's passkeys".
      tx.update(t.person).set({ adminUntil: new Date(Date.now() + ADMIN_STAYS_DAYS * 86_400_000).toISOString() }).where(eq(t.person.id, id)).run();
    }
  });
}

/**
 * A former kid's waiting wishes are theirs to keep now: listed. So is one removed while it waited (slice 1.13): its
 * givers see it again, as they would have had it not been removed, to give or release what they promised. A suggestion
 * among them that its suggester said they would get themselves is claimed for them as it is listed (slice 5.1c).
 */
export function settleKidWishes(db: Db, personId: string): void {
  const waiting = db.select({ id: t.wish.id }).from(t.wish).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'awaiting_parent'))).all().map((w) => w.id);
  db.update(t.wish).set({ state: 'listed' }).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'awaiting_parent'))).run();
  claimHolds(db, waiting);
  db.update(t.wish).set({ removedFrom: 'listed' })
    .where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'removed'), eq(t.wish.removedFrom, 'awaiting_parent'))).run();
}

export function removePerson(db: Db, id: string, by: string): void {
  const p = mustGetPerson(db, id);
  if (id === by) throw new Refused(409, 'not_yourself');
  if (p.role === 'admin' && adminsWithPasskey(db, id) === 0) throw new Refused(409, 'admin_needed');
  db.transaction((tx) => {
    // A claim only made, and a share of a group gift not given yet, go with them: others can claim or end it. Bought
    // and given ones stay, without a giver and never named (the foreign keys set the giver to null): a wish must not
    // come back, or a thank-you go, because a giver left (ADR 0003). A claim of theirs others give with (slice 5.4)
    // passes first to the first of them, who keeps it whatever its state; their own rows as a co-giver go with them.
    for (const c of tx.select().from(t.claim).where(eq(t.claim.giverId, id)).all()) passOn(asDb(tx), c);
    // an off-list gift of theirs not given yet goes with them (slice 5.5): nobody brings it any more, and nobody else
    // may take it away
    dropOffListOf(asDb(tx), id);
    tx.delete(t.claim).where(and(eq(t.claim.giverId, id), eq(t.claim.state, 'claimed'))).run();
    const notGiven = tx.select({ id: t.groupGift.wishId }).from(t.groupGift).where(ne(t.groupGift.state, 'given')).all().map((g) => g.id);
    if (notGiven.length) tx.delete(t.share).where(and(eq(t.share.giverId, id), inArray(t.share.wishId, notGiven))).run();
    tx.update(t.claim).set({ named: 0 }).where(eq(t.claim.giverId, id)).run();
    tx.update(t.share).set({ named: 0 }).where(eq(t.share.giverId, id)).run();
    dropBirthday(asDb(tx), id);
    tx.delete(t.person).where(eq(t.person.id, id)).run();
  });
}

/**
 * Sets a kid's managers, or a kept person's keepers (slice 4.5): grown-ups of the household who sign in, never someone
 * kept themselves (they could not act for anyone).
 */
export function setManagers(db: Db, kidId: string, managerIds: string[]): void {
  const kid = mustGetPerson(db, kidId);
  if (!isKeptOrKid(kid)) throw new Refused(409, 'managers_for_kids');
  const ids = [...new Set(managerIds)];
  const found = ids.length ? db.select().from(t.person).where(inArray(t.person.id, ids)).all() : [];
  if (found.length !== ids.length) throw new Refused(400, 'manager_not_in_household');
  if (found.some((m) => m.role === 'kid')) throw new Refused(400, 'kid_manages_kid');
  if (found.some((m) => m.kept === 1 || m.id === kid.id)) throw new Refused(400, 'keeper_kept');
  db.transaction((tx) => {
    tx.delete(t.manager).where(eq(t.manager.kidId, kidId)).run();
    for (const m of ids) tx.insert(t.manager).values({ kidId, managerId: m }).run();
  });
}

/**
 * Under HomersLab: the person the edge names, added the first time and kept in step after (name, role). A request
 * without a valid role is refused by the caller: Keepsake cannot tell an adult from a kid without it.
 */
/** How stale lastSeenAt may be before a request writes it again (one write an hour, not one a request). */
const SEEN_EVERY_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The week of an instant, as the date of its Monday in UTC (1 January 1970 was a Thursday). */
export function weekOf(ms: number): string {
  const day = Math.floor(ms / DAY_MS);
  return new Date((day - ((day + 3) % 7)) * DAY_MS).toISOString().slice(0, 10);
}
/**
 * Marks someone seen by a request of theirs, at most once an hour: under HomersLab the edge's request, standalone their
 * session's. The first mark of a week keeps the week of the mark before it (`seenWeekBefore`), so `openedOf` can judge
 * as of the week's start. Admins read it on Family settings, only as `openedOf` has it (slice 1.12). `p` changes too.
 */
export function markSeen(db: Db, p: Person, now = new Date()): void {
  const last = p.lastSeenAt ? Date.parse(p.lastSeenAt) : null;
  if (last !== null && now.getTime() - last <= SEEN_EVERY_MS) return;
  const seenWeekBefore = last !== null && weekOf(last) < weekOf(now.getTime()) ? weekOf(last) : p.seenWeekBefore;
  db.update(t.person).set({ lastSeenAt: now.toISOString(), seenWeekBefore }).where(eq(t.person.id, p.id)).run();
  Object.assign(p, { lastSeenAt: now.toISOString(), seenWeekBefore });
}
/** How many whole weeks before this one a visit still reads as opening Keepsake lately: about a month. */
export const OPENED_LATELY_WEEKS = 4;
/**
 * When someone last opened Keepsake, as the admins read it (slice 1.12): never, in the 4 whole weeks before this one, or
 * longer ago. It is judged as of the start of this week (Monday, UTC), on the visits before it: a visit this week
 * changes nothing until next Monday, and then every answer turns at once. An answer that turned at the visit, or 30
 * days after it to the hour, would say who was online the day before an anonymous question came (ADR 0008).
 */
export function openedOf(p: Pick<Person, 'lastSeenAt' | 'seenWeekBefore'>, now = new Date()): 'never' | 'recently' | 'longAgo' {
  const thisWeek = weekOf(now.getTime());
  const lastWeek = p.lastSeenAt ? weekOf(Date.parse(p.lastSeenAt)) : null;
  const before = lastWeek && lastWeek < thisWeek ? lastWeek : p.seenWeekBefore;
  if (!before) return 'never';
  return before >= weekOf(now.getTime() - OPENED_LATELY_WEEKS * 7 * DAY_MS) ? 'recently' : 'longAgo';
}
/** `onNew`: called with someone the edge brings for the first time, once they are in (kept.ts `askSamePerson`). */
export function syncHomersLabPerson(db: Db, id: Identity & { role: Role }, now = new Date(), onNew?: (p: Person) => void): Person {
  const existing = db.select().from(t.person).where(eq(t.person.externalId, id.externalId)).get();
  if (!existing) {
    // A name nobody gave is empty: it reads "Someone" in each reader's language (view.ts, words.ts; ADR 0015).
    const p = { id: ulid(), externalId: id.externalId, name: id.name ?? '', role: id.role, createdAt: now.toISOString(), lastSeenAt: now.toISOString(), adminSince: id.role === 'admin' ? now.toISOString() : null };
    db.transaction((tx) => {
      tx.insert(t.person).values(p).run();
      joinAutoCircles(asDb(tx), p.id);
    });
    const made = getPerson(db, p.id)!;
    onNew?.(made);
    return made;
  }
  // A request through the edge is the only sign Keepsake has that someone is still in the household (Gate surprise L5).
  markSeen(db, existing, now);
  // Before slice 0.5 a name nobody gave was stored as the English "Someone": it becomes empty, so it is read in each
  // reader's language. Only while the edge still gives none: a person it calls "Someone" keeps that name.
  const unnamedBefore = !id.name && existing.name === 'Someone';
  // The name only: a display name chosen in Keepsake stays whatever the edge calls them (slice 4.7).
  if (existing.role !== id.role || (id.name && existing.name !== id.name) || unnamedBefore) {
    // HomersLab decides roles there: no last-admin check (nobody signs in with a Keepsake passkey).
    applyPerson(db, existing, id.name ?? (unnamedBefore ? '' : existing.name), id.role);
    return getPerson(db, existing.id)!;
  }
  return existing;
}

/** The household's currency (ISO 4217), or null until an admin sets it: prices wait for it (no default). */
export function currency(db: Db): string | null {
  return db.select().from(t.setting).where(eq(t.setting.key, 'currency')).get()?.value ?? null;
}

/**
 * The currency a new amount is stamped with (ADR 0016): the household's, when it is one Intl knows. One stored before
 * `PATCH /api/household` checked codes with `isCurrency` (any three capitals were taken) is no currency here, so a new
 * price waits for an admin to set a real one rather than taking the made-up code for good.
 */
export function stampCurrency(db: Db): string | null {
  const code = currency(db);
  return isCurrency(code) ? code : null;
}

/** The name an admin typed for the household's place ("15:30 in {place}", ADR 0017), or null for none. */
export function placeName(db: Db): string | null {
  return db.select().from(t.setting).where(eq(t.setting.key, 'place_name')).get()?.value ?? null;
}

/** Names the household's place; null clears the name (the pages then name the zone's main city). */
export function setPlaceName(db: Db, name: string | null): void {
  if (name === null) db.delete(t.setting).where(eq(t.setting.key, 'place_name')).run();
  else db.insert(t.setting).values({ key: 'place_name', value: name }).onConflictDoUpdate({ target: t.setting.key, set: { value: name } }).run();
}

export function setCurrency(db: Db, code: string | null): void {
  if (code === null) db.delete(t.setting).where(eq(t.setting.key, 'currency')).run();
  else db.insert(t.setting).values({ key: 'currency', value: code }).onConflictDoUpdate({ target: t.setting.key, set: { value: code } }).run();
}
