// Wishes (spec §3, ADR 0007): a wish belongs to its person and is for one celebration or any time. Who may see one is
// decided here (`canSee`) and applied by the view layer before anything is counted, filtered or sorted (ADR 0003).
//
// - The person adds their own: listed at once, except a kid's, which waits for a manager (awaiting_parent).
// - A kid's manager adds one for the kid: listed.
// - Anyone else adds one for someone: a suggestion, which the person (or a kid's manager) approves or declines.
//   A kid's approval of a suggestion still waits for a manager.
// - A kid's change to a listed wish of theirs keeps it listed (slice 1.13, ADR 0018; parents are told from 4.6b).
// - A kid's removal of their own wish keeps it, and its claims, as state 'removed' (slice 1.13, ADR 0018): gone for the
//   kid and every giver at once, the same whether or not anyone claimed it; their keepers see it under "Removed by
//   {kid}" and may put it back. Anyone else's removal deletes, as before.
import { and, asc, count, eq, inArray, max } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { isIn } from '../celebrations/celebrations';
import { stampCurrency, getPerson, keeps, managesKid, mustGetPerson, type Person } from '../household/people';

export type Wish = typeof t.wish.$inferSelect;
export type WishState = t.WishState;
/** The states an answer may carry today (ADR 0021): every state but the tombstones. */
export type ShownState = Exclude<WishState, Tombstone>;
type Tombstone = (typeof t.WISH_TOMBSTONES)[number];

export const isTombstone = (s: WishState): s is Tombstone => (t.WISH_TOMBSTONES as readonly WishState[]).includes(s);

/**
 * A seen wish's state, for an answer. A tombstone never gets this far (`canSee`, the guest's `reaches`): one here is a
 * bug that would send a state a cached web shell may not know (ADR 0021), so it stops the answer instead.
 */
export function shownState(w: Wish): ShownState {
  if (isTombstone(w.state)) throw new Error(`wish ${w.id} is a tombstone (${w.state}) and may not be shown`);
  return w.state;
}

export interface WishInput {
  name: string; link: string | null; priceMinor: number | null; quantity: number; note: string | null;
  mostWanted: boolean; celebrationId: string | null;
}

/**
 * Who may see a wish (before any claim exists; claims come with M2 and are cut in the view layer). Every state has its
 * branch: a tombstone (declined, removed, offlist: ADR 0019, 0021) is seen by nobody until the slice that writes it
 * says who sees it (5.1, 1.13, 5.5), so no answer can carry one before then. A removed wish (1.13) stays unseen here,
 * by its keepers too: they read it only as a `RemovedWish` (`removedFor`), never as a wish, so no answer carries the
 * state 'removed' and no route that takes a wish reaches one.
 */
export function canSee(db: Db, me: Person, w: Wish): boolean {
  switch (w.state) {
    case 'listed': return true;
    case 'declined': case 'removed': case 'offlist': return false;
    case 'awaiting_parent': case 'suggested': {
      const owner = getPerson(db, w.personId);
      if (!owner) return false;
      if (w.state === 'awaiting_parent') return keeps(db, me, owner);
      return w.addedBy === me.id || keeps(db, me, owner);
    }
    default: return unknownState(w.state);
  }
}

/** A type-level check that every state has its branch; at run time, a state from a newer server is seen by nobody. */
function unknownState(_s: never): false {
  return false;
}

/** May change or remove it: whoever keeps the person's list; the one who suggested it, while it is a suggestion. */
export function canEdit(db: Db, me: Person, w: Wish): boolean {
  const owner = getPerson(db, w.personId);
  if (!owner) return false;
  if (w.state === 'suggested') return w.addedBy === me.id;
  return keeps(db, me, owner);
}

/** May approve or decline it: a suggestion's person or a kid's manager; a kid's waiting wish, its manager. */
export function canApprove(db: Db, me: Person, w: Wish): boolean {
  const owner = getPerson(db, w.personId);
  if (!owner) return false;
  if (w.state === 'suggested') return w.addedBy !== me.id && keeps(db, me, owner);
  if (w.state === 'awaiting_parent') return managesKid(db, me, owner);
  return false;
}

export function getWish(db: Db, id: string): Wish | undefined {
  return db.select().from(t.wish).where(eq(t.wish.id, id)).get();
}

/** A wish the caller may see, or 404 (one answer whether it exists or is hidden). */
export function seeWish(db: Db, me: Person, id: string): Wish {
  const w = getWish(db, id);
  if (!w || !canSee(db, me, w)) throw new Refused(404, 'no_such_wish');
  return w;
}

export function wishesOf(db: Db, personIds: string[]): Wish[] {
  return personIds.length ? db.select().from(t.wish).where(inArray(t.wish.personId, personIds)).all() : [];
}

export function wishesAddedBy(db: Db, personId: string, state: WishState): Wish[] {
  return db.select().from(t.wish).where(and(eq(t.wish.addedBy, personId), eq(t.wish.state, state))).all();
}

export function allWaiting(db: Db): Wish[] {
  return db.select().from(t.wish).where(inArray(t.wish.state, ['awaiting_parent', 'suggested'])).all();
}

function checkFor(db: Db, personId: string, celebrationId: string | null): void {
  if (celebrationId !== null && !isIn(db, celebrationId, personId)) throw new Refused(400, 'wish_celebration');
}

/**
 * A price and its currency as written (ADR 0016): a new price is in the household's currency; no price, no currency;
 * the same figure again (a form sends every field) keeps the one it had, so an edit of the note relabels nothing.
 */
function priced(db: Db, priceMinor: number | null, was?: Pick<Wish, 'priceMinor' | 'priceCurrency'>): { priceMinor: number | null; priceCurrency: string | null } {
  if (priceMinor === null) return { priceMinor, priceCurrency: null };
  if (was && was.priceMinor === priceMinor && was.priceCurrency) return { priceMinor, priceCurrency: was.priceCurrency };
  const code = stampCurrency(db);
  if (!code) throw new Refused(409, 'no_currency_yet');
  return { priceMinor, priceCurrency: code };
}

/**
 * At most this many wishes on a person's list (listed and waiting: `WISH_ON_LIST`; never a suggestion or a tombstone),
 * and this many of one person's suggestions waiting for another.
 */
export const MAX_WISHES = 300; // the messages below say these numbers
export const MAX_SUGGESTIONS = 30;

function onList(db: Db, personId: string): number {
  return db.select({ n: count() }).from(t.wish).where(and(eq(t.wish.personId, personId), inArray(t.wish.state, t.WISH_ON_LIST))).get()?.n ?? 0;
}
function checkRoom(db: Db, personId: string): void {
  if (onList(db, personId) >= MAX_WISHES) throw new Refused(409, 'list_full');
}

/** After the last of the person's wishes that is not a tombstone (a tombstone keeps its place and takes no new one). */
export const nextPosition = (db: Db, personId: string) =>
  (db.select({ p: max(t.wish.position) }).from(t.wish).where(and(eq(t.wish.personId, personId), inArray(t.wish.state, t.WISH_LIVE))).get()?.p ?? -1) + 1;

export function addWish(db: Db, me: Person, personId: string, i: WishInput): Wish {
  const owner = mustGetPerson(db, personId);
  checkFor(db, owner.id, i.celebrationId);
  const price = priced(db, i.priceMinor);
  const state: WishState = owner.id === me.id ? (me.role === 'kid' ? 'awaiting_parent' : 'listed')
    : managesKid(db, me, owner) ? 'listed' : 'suggested';
  if (state === 'suggested') {
    const waiting = db.select({ n: count() }).from(t.wish)
      .where(and(eq(t.wish.personId, owner.id), eq(t.wish.addedBy, me.id), eq(t.wish.state, 'suggested'))).get()?.n ?? 0;
    if (waiting >= MAX_SUGGESTIONS) throw new Refused(409, 'suggestions_full');
  } else checkRoom(db, owner.id);
  const now = new Date().toISOString();
  const id = ulid();
  db.insert(t.wish).values({
    id, personId: owner.id, celebrationId: i.celebrationId, name: i.name.trim(), link: i.link, ...price,
    quantity: i.quantity, note: i.note?.trim() || null, mostWanted: i.mostWanted ? 1 : 0, position: nextPosition(db, owner.id),
    state, addedBy: me.id, createdAt: now, updatedAt: now,
  }).run();
  return getWish(db, id)!;
}

export function editWish(db: Db, me: Person, id: string, patch: Partial<WishInput>): Wish {
  const w = seeWish(db, me, id);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_change_not_yours');
  const celebrationId = patch.celebrationId === undefined ? w.celebrationId : patch.celebrationId;
  if (patch.celebrationId !== undefined) checkFor(db, w.personId, celebrationId);
  const price = patch.priceMinor === undefined ? {} : priced(db, patch.priceMinor, w);
  // A kid's change to a listed wish keeps it listed (slice 1.13, ADR 0018): sending it back to a parent hid it from
  // its givers. The earlier text and the parents' notice come with 4.6b.
  const state: WishState = w.state;
  db.update(t.wish).set({
    name: patch.name?.trim() ?? w.name,
    link: patch.link === undefined ? w.link : patch.link,
    ...price,
    quantity: patch.quantity ?? w.quantity,
    note: patch.note === undefined ? w.note : patch.note?.trim() || null,
    mostWanted: patch.mostWanted === undefined ? w.mostWanted : patch.mostWanted ? 1 : 0,
    celebrationId, wasFor: patch.celebrationId === undefined ? w.wasFor : null, state, updatedAt: new Date().toISOString(),
  }).where(eq(t.wish.id, id)).run();
  return getWish(db, id)!;
}

/**
 * Removes a wish. A kid's removal of their own listed wish keeps it as state 'removed', with its claims, group gift,
 * shares and picture, and says when and by whom (slice 1.13, ADR 0018): what the kid and every giver read afterwards is
 * the same whether or not anyone had claimed it. So does a kid's removal of one waiting for a parent that carries a
 * gift (a wish sent back before 1.13); one with none no giver ever saw, so it is deleted, and adding and removing in a
 * loop leaves nothing behind. Anyone else's removal deletes it.
 */
export function removeWish(db: Db, me: Person, id: string): void {
  const w = seeWish(db, me, id);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_remove_not_yours');
  if (me.role === 'kid' && me.id === w.personId && (w.state === 'listed' || (w.state === 'awaiting_parent' && hasGift(db, w.id)))) {
    const now = new Date().toISOString();
    db.update(t.wish).set({ state: 'removed', removedAt: now, removedBy: me.id, updatedAt: now }).where(eq(t.wish.id, id)).run();
    return;
  }
  db.delete(t.wish).where(eq(t.wish.id, id)).run();
}

/** Whether anyone is getting the wish: a claim (a guest's too) or a group gift on it. */
function hasGift(db: Db, wishId: string): boolean {
  return Boolean(db.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, wishId)).get()
    ?? db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(eq(t.groupGift.wishId, wishId)).get());
}

/**
 * Who sees a removed wish, and may put it back: whoever keeps its person (a kid's parents; the admins when none is
 * set), never the person themselves (slice 1.13). Everyone else reads it as no wish at all.
 */
export function seesRemoved(db: Db, me: Person, w: Wish): boolean {
  if (w.state !== 'removed' || w.personId === me.id) return false;
  const owner = getPerson(db, w.personId);
  return Boolean(owner && keeps(db, me, owner));
}

/** The removed wishes of a person the viewer keeps, the 100 most recently removed first; none for anyone else. */
export function removedFor(db: Db, me: Person, personId: string): Wish[] {
  return db.select().from(t.wish).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'removed'))).all()
    .filter((w) => seesRemoved(db, me, w))
    .sort((a, b) => (b.removedAt ?? '').localeCompare(a.removedAt ?? '') || a.id.localeCompare(b.id))
    .slice(0, MAX_REMOVED_SHOWN);
}
/** How many removed wishes a keeper's page lists, as for the other lists cut at 100. */
export const MAX_REMOVED_SHOWN = 100;

/**
 * "Put it back" (slice 1.13): a keeper lists a removed wish again, its claims and shares as they were. It takes a new
 * place at the end of the list (a tombstone's old position is not kept, ADR 0021) and needs room on it; a wish for a
 * celebration its person is no longer in comes back as any time. A keeper's putting back is their yes, so a wish removed
 * while it waited for a parent comes back listed. 404 for anyone who does not see it, as for a missing wish.
 */
export function restoreWish(db: Db, me: Person, id: string): Wish {
  const w = getWish(db, id);
  if (!w || !seesRemoved(db, me, w)) throw new Refused(404, 'no_such_wish');
  checkRoom(db, w.personId);
  const celebrationId = w.celebrationId !== null && !isIn(db, w.celebrationId, w.personId) ? null : w.celebrationId;
  db.update(t.wish).set({
    state: 'listed', removedAt: null, removedBy: null, position: nextPosition(db, w.personId), celebrationId,
    updatedAt: new Date().toISOString(),
  }).where(eq(t.wish.id, id)).run();
  return getWish(db, id)!;
}

/** How long a removed wish with nothing given on it is kept (ADR 0018). */
export const REMOVED_DAYS = 30;

/**
 * Deletes the removed wishes whose 30 days are over and that carry no claim and no group gift (ADR 0018): a claim,
 * group gift, share or thank-you goes with its wish (ON DELETE CASCADE), so one with a gift on it stays as long as the
 * gift does. Returns how many went.
 */
export function purgeRemoved(db: Db, now: Date): number {
  const before = new Date(now.getTime() - REMOVED_DAYS * 86_400_000).toISOString();
  const old = db.select({ id: t.wish.id, removedAt: t.wish.removedAt }).from(t.wish).where(eq(t.wish.state, 'removed')).all()
    .filter((w) => w.removedAt !== null && w.removedAt <= before).map((w) => w.id);
  if (!old.length) return 0;
  const held = new Set([
    ...db.select({ id: t.claim.wishId }).from(t.claim).where(inArray(t.claim.wishId, old)).all().map((r) => r.id),
    ...db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(inArray(t.groupGift.wishId, old)).all().map((r) => r.id),
  ]);
  const go = old.filter((id) => !held.has(id));
  if (go.length) db.delete(t.wish).where(inArray(t.wish.id, go)).run();
  return go.length;
}

export function approveWish(db: Db, me: Person, id: string): Wish {
  const w = seeWish(db, me, id);
  if (!canApprove(db, me, w)) throw new Refused(403, 'wish_approve_not_yours');
  const owner = mustGetPerson(db, w.personId);
  if (w.state === 'suggested') checkRoom(db, owner.id);
  // A kid saying yes to a suggestion still needs a manager's yes; a manager's yes lists it.
  const state: WishState = w.state === 'suggested' && owner.role === 'kid' && me.id === owner.id ? 'awaiting_parent' : 'listed';
  db.update(t.wish).set({ state, updatedAt: new Date().toISOString() }).where(eq(t.wish.id, id)).run();
  return getWish(db, id)!;
}

/** A declined suggestion or a kid's declined wish is gone. */
export function declineWish(db: Db, me: Person, id: string): void {
  const w = seeWish(db, me, id);
  if (!canApprove(db, me, w)) throw new Refused(403, 'wish_decline_not_yours');
  db.delete(t.wish).where(eq(t.wish.id, id)).run();
}

/** A person's own order: exactly their listed and waiting wishes (suggestions are not on the list yet). */
/**
 * Orders the wishes the caller sees on that list (`visible`, the view's `orderable`); the others (received ones, gone
 * from the list) keep their places: the new order fills the places the seen ones had (Gate surprise L2).
 */
export function orderWishes(db: Db, me: Person, personId: string, ids: string[], visible: (personId: string) => string[]): void {
  const owner = mustGetPerson(db, personId);
  if (!keeps(db, me, owner)) throw new Refused(403, 'order_not_yours');
  const all = db.select({ id: t.wish.id }).from(t.wish)
    .where(and(eq(t.wish.personId, owner.id), inArray(t.wish.state, t.WISH_ON_LIST)))
    .orderBy(asc(t.wish.position), asc(t.wish.createdAt)).all().map((r) => r.id);
  const seen = new Set(visible(owner.id));
  const mine = all.filter((x) => seen.has(x));
  if (ids.length !== mine.length || new Set(ids).size !== ids.length || !ids.every((x) => mine.includes(x))) {
    throw new Refused(400, 'wish_ids_each_once');
  }
  const next = [...ids];
  const order = all.map((x) => (seen.has(x) ? next.shift()! : x));
  db.transaction((tx) => order.forEach((wid, i) => tx.update(t.wish).set({ position: i }).where(eq(t.wish.id, wid)).run()));
}
