// Wishes (spec §3, ADR 0007): a wish belongs to its person and is for one celebration or any time. Who may see one is
// decided here (`canSee`) and applied by the view layer before anything is counted, filtered or sorted (ADR 0003).
//
// - The person adds their own: listed at once, except a kid's, which waits for a manager (awaiting_parent).
// - A kid's manager adds one for the kid: listed.
// - Anyone else adds one for someone: a suggestion, which the person (or a kid's manager) approves or declines.
//   A kid's approval of a suggestion still waits for a manager.
// - A kid's change to a listed wish of theirs keeps it listed (slice 1.13, ADR 0018); what it read before is kept for
//   the parents, who are told and may undo it (slice 4.6b, `before_json`); a new picture still sends it back to a
//   manager (pictures.ts, ADR 0013).
// - A kid's removal of their own wish keeps it, and its claims, as state 'removed' (slice 1.13, ADR 0018): gone for the
//   kid and every non-giver at once, the same whether or not anyone claimed it; whoever has a gift on it keeps seeing
//   it as it read before ("a promise never vanishes"); their keepers see it under "Removed by {kid}" and may put it
//   back. The kid's parents are told at the next tick, its givers at the morning batch (slice 4.6a, notices/kid-did.ts).
// - Anyone else's removal deletes, as before, unless the wish is listed and someone has a gift on it (slice 5.1b): then
//   it stays as state 'removed' for its givers only (a promise never vanishes), never in anyone's "Removed by", and
//   they are told at the morning batch (`claim_lost`). Its person and its keepers read the same either way.
// - A no to a suggestion or a kid's waiting wish keeps it, as state 'declined' (slice 5.1a, ADR 0019): gone at once
//   for everyone, its suggester included; whoever could have said yes or no to it sees it under "Said no" for 30 days
//   (`declinedFor`) and may bring it back (`restoreWish`), which is also the Undo of the toast. Whoever suggested it, or
//   the kid whose own wish it was, is told (slice 5.1b, notices/outcomes.ts), and so are they of a yes that lists it.
// - A grown-up suggesting a wish may say they will get it themselves if it's a yes (`hold_for`, slice 5.1c): the yes
//   that lists it claims it for them in the same transaction (gifts.ts `claimHolds`). Only they ever read the hold.
// - A grown-up bringing something that is not on the list adds it as state 'offlist' with their own claim on it (slice
//   5.5, ADR 0019, gifts.ts `bringOffList`): before the day it is seen by the grown-ups who may give to its person, never
//   by the person, a kid or a guest; once its person has it, they read it as any gift received. Only its adder changes
//   or removes it, until its person has it.
import { and, asc, count, eq, gt, inArray, isNotNull, max, notExists } from 'drizzle-orm';
import { ulid } from 'ulid';
import { asDb, type Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { sameFigure } from '../money/currencies';
import { getCelebration, isCelebrated } from '../celebrations/celebrations';
import { coCelebrant, sees } from '../household/circles';
import { asThePerson, stampCurrency, getPerson, keeps, keepsFor, managesKid, mustGetPerson, type Person } from '../household/people';
import { afterKidChange, keptAfter, stillChanged, toTell, undone, type Before, type Parts } from '../notices/before';
import { claimHolds, letGoOf } from '../gifts/gifts';

export type Wish = typeof t.wish.$inferSelect;
export type WishState = t.WishState;
/**
 * The states an answer may carry today (ADR 0021): every state but the tombstones that are never sent, declined and
 * removed. An off-list gift (slice 5.5) is sent as 'offlist' to whoever may see it: the tolerant web of slice 0.8 has
 * been live for many releases, and a shell older than this one draws a state it does not know as nothing.
 */
export type ShownState = Exclude<WishState, Unsent>;
type Tombstone = (typeof t.WISH_TOMBSTONES)[number];
type Unsent = Exclude<Tombstone, 'offlist'>;

export const isTombstone = (s: WishState): s is Tombstone => (t.WISH_TOMBSTONES as readonly WishState[]).includes(s);

/**
 * A seen wish's state, for an answer. A declined or removed wish never gets this far (`canSee`, the guest's `reaches`;
 * a removed wish a giver still sees comes as it read before, `asBefore`): one here is a bug that would send a state no
 * answer carries (ADR 0021), so it stops the answer instead.
 */
export function shownState(w: Wish): ShownState {
  if (w.state === 'declined' || w.state === 'removed') throw new Error(`wish ${w.id} is a tombstone (${w.state}) and may not be shown`);
  return w.state;
}

export interface WishInput {
  name: string; link: string | null; priceMinor: number | null; quantity: number; note: string | null;
  mostWanted: boolean; celebrationId: string | null;
  /** The currency the price is typed in (slice 3.1); null or absent: as `priced` says. Checked already (`isCurrency`). */
  priceCurrency?: string | null;
}

/**
 * Who may see a wish. First whose it is (ADR 0018, slice 4.1b): someone who `sees` its person (circles.ts); a
 * co-celebrant (`today` given: a listed wish for a celebration that is not a birthday, that the viewer and its person
 * are both people of, inside its window, `coCelebrant`; nothing else of theirs), so the wish its page lists is the wish
 * its picture, its claim and its own answer reach; and whoever has a gift on it (a promise never vanishes: their claim,
 * their share or the group gift they started, `givesOn`), wherever they saw it. `seen`: the ids the viewer sees, when
 * the caller has them (view.ts `seenBy`), the same as asking `sees` for each. Without `today` (a caller that has no
 * household day), the co-celebrant grant does not apply.
 *
 * Then by state (claims come with M2 and are cut in the view layer). Every state has its branch: a tombstone (declined,
 * removed, offlist: ADR 0019, 0021) is seen by nobody until the slice that writes it says who sees it (5.1, 1.13, 5.5),
 * so no answer can carry one before then. A removed wish (1.13) is seen only by whoever has a gift on it (`giverSees`),
 * and then as it read before (`asBefore`, which `seeWish` and the view apply): its keepers read it as a `RemovedWish`
 * (`removedFor`), and no answer carries the state 'removed'. A declined wish (5.1a) is seen by nobody as a wish: whoever
 * could have said yes or no to it reads it as a `DeclinedWish` under "Said no" (`declinedFor`). An off-list gift (5.5)
 * is seen by whoever has a gift on it (its adder, `givesOn`) and by every grown-up who may give to its person
 * (`offListSeen`); never by its person, a kid or an account still asked whether it is its person. Once its person has it,
 * they read it among what they received (view.ts `mayRead`), never here: before the day no answer of theirs can hold it.
 */
export function canSee(db: Db, me: Person, w: Wish, o: SeeOptions = {}): boolean {
  if (!seesWhose(db, me, w, o)) return false;
  switch (w.state) {
    case 'listed': return true;
    case 'removed': return giverSees(db, me, w);
    case 'declined': return false;
    case 'offlist': return offListSeen(db, me, w);
    case 'awaiting_parent': case 'suggested': {
      const owner = getPerson(db, w.personId);
      if (!owner) return false;
      if (w.state === 'awaiting_parent') return keeps(db, me, owner);
      return w.addedBy === me.id || keeps(db, me, owner);
    }
    default: return unknownState(w.state);
  }
}

/**
 * Who sees an off-list gift before the day (slice 5.5, ADR 0019): whoever has a gift on it (its adder), and the grown-ups
 * who may give to its person (`seesGifts` in gifts.ts: not its person, nor an account asked whether it is them, and no
 * kid), so nobody brings the same thing twice. Whose it is was checked first (`seesWhose`). Never a guest: a guest's page
 * reaches listed wishes only (guests.ts).
 */
function offListSeen(db: Db, me: Person, w: Wish): boolean {
  return givesOn(db, me.id, w.id) || (me.role !== 'kid' && !asThePerson(me, w.personId));
}

/** What `canSee` may be told: the ids the viewer sees, and the household's day (for the co-celebrant grant). */
export interface SeeOptions { seen?: ReadonlySet<string>; today?: string }

/** Whether the viewer may see a wish for whose it is (`canSee`, before its state). */
function seesWhose(db: Db, me: Person, w: Wish, o: SeeOptions): boolean {
  if (o.seen ? o.seen.has(w.personId) : seesId(db, me, w.personId)) return true;
  if (o.today !== undefined && coCelebrantWish(db, me, w, o.today)) return true;
  return givesOn(db, me.id, w.id);
}
/** The co-celebrant grant (ADR 0018) as a wish carries it: listed, for a celebration the viewer shares with its person. */
function coCelebrantWish(db: Db, me: Person, w: Wish, today: string): boolean {
  if (w.state !== 'listed' || w.celebrationId === null) return false;
  const c = getCelebration(db, w.celebrationId);
  return c !== undefined && coCelebrant(db, me, w.personId, c, today);
}
const seesId = (db: Db, me: Person, personId: string) => {
  const p = getPerson(db, personId);
  return p !== undefined && sees(db, me, p);
};

/** A type-level check that every state has its branch; at run time, a state from a newer server is seen by nobody. */
function unknownState(_s: never): false {
  return false;
}

/**
 * A promise never vanishes (ADR 0018, slice 1.13): whoever has a gift on a wish a kid removed (their claim, their share,
 * or the group gift they started) keeps seeing that one wish, so they can still give it, release it or say when; the
 * kid and everyone else do not. Only one removed from the list: a wish removed while it waited for a parent was seen by
 * no giver then either, so the removal shows them nothing new.
 */
function giverSees(db: Db, me: Person, w: Wish): boolean {
  return w.state === 'removed' && w.removedFrom !== 'awaiting_parent' && givesOn(db, me.id, w.id);
}

/**
 * Whether this person has a gift on the wish: their claim, one they give with its giver (slice 5.4), their share, or the
 * group gift they started.
 */
export function givesOn(db: Db, personId: string, wishId: string): boolean {
  return Boolean(db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, wishId), eq(t.claim.giverId, personId))).get()
    ?? db.select({ id: t.claimWith.id }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
      .where(and(eq(t.claim.wishId, wishId), eq(t.claimWith.personId, personId))).get()
    ?? db.select({ id: t.share.id }).from(t.share).where(and(eq(t.share.wishId, wishId), eq(t.share.giverId, personId))).get()
    ?? db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(and(eq(t.groupGift.wishId, wishId), eq(t.groupGift.organizerId, personId))).get());
}

/**
 * A removed wish as it read before the kid removed it (slice 1.13): its state then, everything else as it is, and
 * `removedAt` still set, so nobody may change, approve or newly claim it (`canEdit`, `canApprove`, gifts.ts `listed`).
 * Any other wish as it is. Only for whoever may see it: a giver (`canSee`), or a thank-you's readers (view.ts).
 */
export const asBefore = (w: Wish): Wish => (w.state === 'removed' ? { ...w, state: w.removedFrom ?? 'listed' } : w);

/**
 * May change or remove it: whoever keeps the person's list; the one who suggested it, while it is a suggestion; an
 * off-list gift's adder alone (slice 5.5), never its person nor their keepers. Nobody, while a kid's removal holds it
 * (`removedAt`): it comes back only with "Put it back".
 */
export function canEdit(db: Db, me: Person, w: Wish): boolean {
  if (w.removedAt !== null) return false;
  if (w.state === 'offlist') return w.addedBy !== null && w.addedBy === me.id && me.role !== 'kid';
  const owner = getPerson(db, w.personId);
  if (!owner) return false;
  if (w.state === 'suggested') return w.addedBy === me.id;
  return keeps(db, me, owner);
}

/** May approve or decline it: a suggestion's person or a kid's manager; a kid's waiting wish, its manager. */
export function canApprove(db: Db, me: Person, w: Wish): boolean {
  if (w.removedAt !== null) return false;
  const owner = getPerson(db, w.personId);
  if (!owner) return false;
  if (w.state === 'suggested') return w.addedBy !== me.id && keeps(db, me, owner);
  if (w.state === 'awaiting_parent') return managesKid(db, me, owner);
  return false;
}

/**
 * Who suggested a wish: whoever added it as a suggestion for its person (`wasSuggestion`, kept whatever its state
 * since), else nobody. Not whoever merely added it: a keeper's own addition to a kid's list is listed at once, and a
 * kid's new picture can send it back to wait for a parent (pictures.ts), which makes it no suggestion (5.1b review).
 */
export const suggestedBy = (w: Wish): string | null => (w.wasSuggestion === 1 && w.addedBy !== w.personId ? w.addedBy : null);

/**
 * Whom a yes or no to this wish concerns as its suggester: `suggestedBy`, unless the wish was listed already and a kid's
 * new picture sent it back to wait for a parent (pictures.ts keeps its decision: `decidedAt` set, by someone other than
 * the kid). A parent's yes or no to that picture is about the kid's edit, which its suggester is not told of (5.1b final
 * review). A suggestion still on its way onto the list is undecided (new, or brought back after a no, which clears
 * the decision) or waits after its kid's own yes.
 */
const suggesterToTell = (w: Wish): string | null =>
  w.state === 'awaiting_parent' && w.decidedAt !== null && w.decidedBy !== w.personId ? null : suggestedBy(w);

export function getWish(db: Db, id: string): Wish | undefined {
  return db.select().from(t.wish).where(eq(t.wish.id, id)).get();
}

/**
 * A wish the caller may see, as they see it (`asBefore`), or 404 (one answer whether it exists or is hidden). `today`:
 * the household's day, where a co-celebrant may reach it (its picture, a claim on it: `canSee`).
 */
export function seeWish(db: Db, me: Person, id: string, today?: string): Wish {
  const w = getWish(db, id);
  if (!w || !canSee(db, me, w, { today })) throw new Refused(404, 'no_such_wish');
  return asBefore(w);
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
  if (celebrationId !== null && !isCelebrated(db, celebrationId, personId)) throw new Refused(400, 'wish_celebration');
}

/**
 * A price and its currency as written (ADR 0016): the currency it is typed in when the writer says one (slice 3.1; the
 * minor units are taken as sent, so 1250 with JPY is ¥1,250; a currency sent alone goes to `relabelled` instead), else
 * a new figure is in the household's currency and the same figure again (a form sends every field) keeps the one it
 * had, so an edit of the note relabels nothing. No price, no currency, whatever currency is sent. Refused only when no
 * currency is said and the household has none.
 */
function priced(db: Db, priceMinor: number | null, code: string | null | undefined, was?: Pick<Wish, 'priceMinor' | 'priceCurrency'>): { priceMinor: number | null; priceCurrency: string | null } {
  if (priceMinor === null) return { priceMinor, priceCurrency: null };
  if (code) return { priceMinor, priceCurrency: code };
  if (was && was.priceMinor === priceMinor && was.priceCurrency) return { priceMinor, priceCurrency: was.priceCurrency };
  const stamp = stampCurrency(db);
  if (!stamp) throw new Refused(409, 'no_currency_yet');
  return { priceMinor, priceCurrency: stamp };
}

/** A price relabelled to `code`, the same figure as written (money/currencies.ts `sameFigure`). */
function relabelled(w: Pick<Wish, 'priceMinor' | 'priceCurrency'>, code: string): { priceMinor: number; priceCurrency: string } {
  const priceMinor = w.priceMinor !== null && w.priceCurrency ? sameFigure(w.priceMinor, w.priceCurrency, code) : null;
  if (priceMinor === null) throw new Refused(409, 'price_not_in_currency');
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

/**
 * Adds a wish. `holdForMe` (slice 5.1c, ADR 0019): "I'll get it myself if it's a yes", only on a suggestion and only
 * from a grown-up (kids make no claims, 403 `claims_grown_up`); on anything else 400 `hold_for_suggestion`, never
 * dropped without a word.
 */
export function addWish(db: Db, me: Person, personId: string, i: WishInput, holdForMe = false): Wish {
  const owner = mustGetPerson(db, personId);
  // Suggesting goes through `sees` (ADR 0018): someone the caller does not see is someone not in the household.
  if (!sees(db, me, owner)) throw new Refused(404, 'no_such_person');
  checkFor(db, owner.id, i.celebrationId);
  const price = priced(db, i.priceMinor, i.priceCurrency);
  const state: WishState = owner.id === me.id ? (me.role === 'kid' ? 'awaiting_parent' : 'listed')
    : keepsFor(db, me, owner) ? 'listed' : 'suggested';
  if (holdForMe) checkHold(me, state);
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
    state, addedBy: me.id, createdAt: now, updatedAt: now, wasSuggestion: state === 'suggested' ? 1 : 0, holdFor: holdForMe ? me.id : null,
  }).run();
  return getWish(db, id)!;
}

/** "I'll get it myself" is a grown-up's (a claim, gifts.ts), on a suggestion waiting for a yes. */
function checkHold(me: Person, state: WishState): void {
  if (me.role === 'kid') throw new Refused(403, 'claims_grown_up');
  if (state !== 'suggested') throw new Refused(400, 'hold_for_suggestion');
}

/**
 * "I'll get it myself if it's a yes", said or taken back by whoever suggested it while it is still a suggestion
 * (slice 5.1c, ADR 0019): `canEdit` (403 `wish_change_not_yours` otherwise), then as `addWish` checks it. Once a kid
 * has said yes to it, it waits for a parent and is no longer theirs to change (`canEdit`), so the hold stays as it was.
 */
export function setHold(db: Db, me: Person, id: string, on: boolean): void {
  const w = seeWish(db, me, id);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_change_not_yours');
  checkHold(me, w.state);
  db.update(t.wish).set({ holdFor: on ? me.id : null }).where(eq(t.wish.id, id)).run();
}

/** The fields of a wish its editor changes: what `before_json` keeps for "Undo" (slice 4.6b). */
export type WishFields = Pick<Wish, 'name' | 'link' | 'priceMinor' | 'priceCurrency' | 'quantity' | 'note' | 'mostWanted' | 'celebrationId' | 'wasFor'>;
const fieldsOf = (w: WishFields): WishFields => ({
  name: w.name, link: w.link, priceMinor: w.priceMinor, priceCurrency: w.priceCurrency, quantity: w.quantity, note: w.note,
  mostWanted: w.mostWanted, celebrationId: w.celebrationId, wasFor: w.wasFor,
});
const sameFields = (a: WishFields, b: WishFields) => JSON.stringify(fieldsOf(a)) === JSON.stringify(fieldsOf(b));

/** What Undo puts back, or leaves, as a whole (notices/before.ts): a price with its currency, a celebration with "was for". */
export const WISH_PARTS: Parts<WishFields> = [['name'], ['link'], ['priceMinor', 'priceCurrency'], ['quantity'], ['note'], ['mostWanted'], ['celebrationId', 'wasFor']];

/**
 * Changes a wish. A kid's change to a listed wish of theirs keeps it listed (slice 1.13, ADR 0018): sending it back to a
 * parent hid it from its givers. It also keeps what the wish read before, for the parents' "Undo" (slice 4.6b,
 * `before_json`, notices/before.ts): the first change of a household day (`today`) starts a run with an audit row
 * (`wish_kid_edited`), handed to `told` inside the change's transaction for the `kid_did` notice; the kid's further
 * changes that day keep it, so the parents are told once a day per wish. What it read before goes back to before the
 * kid's first change not yet undone, across days. A kid's change back to that leaves nothing to undo or tell (a run
 * started that day stays as a marker, `keptAfter`, so changing it back and forth leaves one audit row a day); a
 * keeper's own change clears it: an undo would overwrite it. A save that changes nothing leaves it.
 */
export function editWish(db: Db, me: Person, id: string, patch: Partial<WishInput>, today = '', told: (auditId: string) => void = () => undefined): Wish {
  const w = seeWish(db, me, id);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_change_not_yours');
  if (w.state === 'offlist') {
    offListOpen(db, w);
    // one thing, with its adder's one claim on it (slice 5.5): never more of it
    if (patch.quantity !== undefined && patch.quantity !== 1) throw Refused.field('quantity', 'whole_number', 1, 1);
  }
  const celebrationId = patch.celebrationId === undefined ? w.celebrationId : patch.celebrationId;
  if (patch.celebrationId !== undefined) checkFor(db, w.personId, celebrationId);
  // A currency sent alone relabels the price there is: the figure as written stays, its minor units follow the new
  // currency's digits (CHF 12.00 is ¥12, review of 3.1), and a currency that cannot write it (CHF 12.50 in yen) is
  // refused, never rounded. With no price it changes nothing.
  const price = patch.priceMinor !== undefined ? priced(db, patch.priceMinor, patch.priceCurrency, w)
    : patch.priceCurrency && w.priceMinor !== null ? relabelled(w, patch.priceCurrency) : {};
  const next: WishFields = {
    ...fieldsOf(w),
    name: patch.name?.trim() ?? w.name,
    link: patch.link === undefined ? w.link : patch.link,
    ...price,
    quantity: patch.quantity ?? w.quantity,
    note: patch.note === undefined ? w.note : patch.note?.trim() || null,
    // "most wanted" says nothing of a gift that is not on its person's list: an off-list one keeps it off (review of 5.5)
    mostWanted: w.state === 'offlist' ? 0 : patch.mostWanted === undefined ? w.mostWanted : patch.mostWanted ? 1 : 0,
    // "was for" goes only when the wish is moved: the form sends the celebration it has with every save (4.6b review)
    celebrationId, wasFor: celebrationId === w.celebrationId ? w.wasFor : null,
  };
  const now = new Date().toISOString();
  // What the kid's parents may undo (slice 4.6b): only a listed wish of the kid's own, changed by the kid; a waiting
  // one is seen by a parent before anyone else anyway. The kid's change to a waiting wish leaves it as it is.
  // A save that changes nothing leaves it, whoever saves (the form sends every field).
  const kidAlone = me.role === 'kid' && me.id === w.personId, changed = !sameFields(w, next);
  let beforeJson = kidAlone || !changed ? w.beforeJson : null, run: string | null = null, newRun = false;
  if (kidAlone && w.state === 'listed' && changed) {
    const fresh = ulid();
    const b: Before<WishFields> = afterKidChange(w.beforeJson, fieldsOf(w), next, WISH_PARTS, today, fresh);
    const left = stillChanged(b, next, WISH_PARTS);
    beforeJson = keptAfter(b, left, fresh);
    run = toTell(db, b, left, fresh);
    newRun = run === fresh;
  }
  db.transaction((tx) => {
    tx.update(t.wish).set({ ...next, state: w.state, beforeJson, updatedAt: now }).where(eq(t.wish.id, id)).run();
    if (run) {
      if (newRun) tx.insert(t.audit).values({ id: run, at: now, actorId: me.id, action: 'wish_kid_edited', subjectId: id }).run();
      told(run);
    }
  });
  return getWish(db, id)!;
}

/**
 * "Undo" (slice 4.6b): the parts of the wish its kid changed read again as before (`before_json`, notices/before.ts),
 * those someone else has written since stay as they are, and `before_json` is cleared. A celebration its person has left
 * since comes back as any time. Audited (`wish_change_undone`). Who may, and whether the change still stands, is the
 * caller's (notices/kid-did.ts `undoKidDid`).
 */
export function undoWishChange(db: Db, me: Person, w: Wish, b: Before<WishFields>): Wish {
  const was = undone(b, fieldsOf(w), WISH_PARTS);
  const celebrationId = was.celebrationId !== null && !isCelebrated(db, was.celebrationId, w.personId) ? null : was.celebrationId;
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(t.wish).set({ ...was, celebrationId, beforeJson: null, updatedAt: now }).where(eq(t.wish.id, w.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now, actorId: me.id, action: 'wish_change_undone', subjectId: w.id }).run();
  });
  return getWish(db, w.id)!;
}

/**
 * Removes a wish. A kid's removal of their own wish (listed, or waiting for a parent) keeps it as state 'removed', with
 * its claims, group gift, shares and picture, and says when, by whom and from which state (slice 1.13, ADR 0018): what
 * the kid reads afterwards is the same whether or not anyone had claimed it, and their keepers can put it back. A
 * waiting wish is kept too: a kid's new picture sends a listed wish back to a parent (ADR 0013), so deleting waiting
 * ones would get round "Put it back". At most `MAX_REMOVED_SHOWN` with no gift on them are kept per person (the oldest
 * go), so adding and removing in a loop leaves no more than a keeper's page lists. Anyone else's removal deletes it,
 * except a listed wish someone has a gift on (slice 5.1b): that one stays as 'removed', `removed_from` left null (nobody
 * puts it back, and it is in nobody's "Removed by"), for its givers only, who still see it as it read (`giverSees`);
 * the remover's own claim and share go first (a group gift of theirs too, when nobody else chipped in to it). The
 * same statements run either way (the delete only finds no row when a gift holds it), so the request does the same work
 * whether or not anyone gives it. `told`: called with the removal's audit row inside its transaction, for the notices
 * that point at it, handed over whether or not anyone has a gift on it: a kid's (`byKid`: `kid_did` to the parents and
 * `claim_lost` to its givers, slice 4.6a) and a listed wish's grown-up removal (`claim_lost` only, 5.1b).
 */
export function removeWish(db: Db, me: Person, id: string, told: (auditId: string, byKid: boolean) => void = () => undefined): void {
  const w = seeWish(db, me, id);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_remove_not_yours');
  if (me.role === 'kid' && me.id === w.personId && (w.state === 'listed' || w.state === 'awaiting_parent')) {
    const now = new Date().toISOString(), removedFrom = w.state;
    db.transaction((tx0) => {
      const tx = asDb(tx0);
      tx.update(t.wish).set({ state: 'removed', removedAt: now, removedBy: me.id, removedFrom, updatedAt: now }).where(eq(t.wish.id, id)).run();
      const auditId = ulid();
      tx.insert(t.audit).values({ id: auditId, at: now, actorId: me.id, action: 'wish_kid_removed', subjectId: id }).run();
      keepRemovedWithin(tx, w.personId);
      told(auditId, true);
    });
    return;
  }
  if (w.state === 'listed') {
    const now = new Date().toISOString();
    db.transaction((tx0) => {
      const tx = asDb(tx0);
      tx.update(t.wish).set({ state: 'removed', removedAt: now, removedBy: me.id, removedFrom: null, updatedAt: now }).where(eq(t.wish.id, id)).run();
      const auditId = ulid();
      tx.insert(t.audit).values({ id: auditId, at: now, actorId: me.id, action: 'wish_removed', subjectId: id }).run();
      // Whoever takes it off lets go of their own gift on it, as every such removal did before 5.1b: their claim, their
      // share, and a group gift they started that nobody else has chipped in to. It holds nothing for them, so they do not
      // go on reading it as listed, unable to remove it again (5.1b review). A group gift of theirs that others chipped in
      // to stays, with those shares, and they keep reading the wish as its organizer, to finish or end it. A claim they
      // give with another they step off; one of theirs others give with passes to the first of them (slice 5.4).
      letGoOf(tx, id, me.id);
      tx.delete(t.share).where(and(eq(t.share.wishId, id), eq(t.share.giverId, me.id))).run();
      tx.delete(t.groupGift).where(and(eq(t.groupGift.wishId, id), eq(t.groupGift.organizerId, me.id),
        notExists(tx.select({ id: t.share.id }).from(t.share).where(eq(t.share.wishId, id))))).run();
      // gone at once, unless a claim (a guest's too), a share or a group gift holds it
      tx.delete(t.wish).where(and(eq(t.wish.id, id),
        notExists(tx.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, id))),
        notExists(tx.select({ id: t.share.id }).from(t.share).where(eq(t.share.wishId, id))),
        notExists(tx.select({ id: t.groupGift.wishId }).from(t.groupGift).where(eq(t.groupGift.wishId, id))))).run();
      told(auditId, false);
    });
    return;
  }
  // an off-list gift goes with its adder's claim (slice 5.5), until its person has it
  if (w.state === 'offlist') offListOpen(db, w);
  db.delete(t.wish).where(eq(t.wish.id, id)).run();
}

/**
 * An off-list gift its person has (a claim on it latched as theirs, gifts.ts `computeRevealed`, which every request runs
 * first) stays as it is: they read it among what they received, and its thank-you points at it (409 `offlist_had`).
 */
export function offListOpen(db: Db, w: Pick<Wish, 'id'>): void {
  const had = db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, w.id), isNotNull(t.claim.revealedOn))).get();
  if (had) throw new Refused(409, 'offlist_had');
}

/** The wishes among these that someone is getting: a claim (a guest's too) or a group gift on them. */
function withGift(db: Db, ids: string[]): Set<string> {
  if (!ids.length) return new Set();
  return new Set([
    ...db.select({ id: t.claim.wishId }).from(t.claim).where(inArray(t.claim.wishId, ids)).all().map((r) => r.id),
    ...db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(inArray(t.groupGift.wishId, ids)).all().map((r) => r.id),
  ]);
}

/** The most recently removed first; one order for what is kept (`keepRemovedWithin`) and what is listed (`removedFor`). */
const byRemoved = (a: Pick<Wish, 'id' | 'removedAt'>, b: Pick<Wish, 'id' | 'removedAt'>) =>
  (b.removedAt ?? '').localeCompare(a.removedAt ?? '') || a.id.localeCompare(b.id);

/** Deletes a person's removed wishes with no gift on them beyond the `MAX_REMOVED_SHOWN` most recently removed. */
function keepRemovedWithin(db: Db, personId: string): void {
  const removed = db.select({ id: t.wish.id, removedAt: t.wish.removedAt }).from(t.wish).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'removed'))).all();
  const held = withGift(db, removed.map((w) => w.id));
  const over = removed.filter((w) => !held.has(w.id))
    .sort(byRemoved).slice(MAX_REMOVED_SHOWN).map((w) => w.id);
  if (over.length) db.delete(t.wish).where(inArray(t.wish.id, over)).run();
}

/**
 * Who sees a removed wish under "Removed by", and may put it back: whoever keeps its person (a kid's parents; the
 * admins when none is set), never the kid themselves (slice 1.13). A kid who has become a grown-up keeps their own, but
 * only for the `REMOVED_DAYS` in which every removed wish is kept alike: past them only one with a gift on it is left
 * (`purgeRemoved`), so showing it would tell them someone has a gift on it.
 */
export function seesRemoved(db: Db, me: Person, w: Wish, now: Date = new Date()): boolean {
  // A grown-up's removal kept for its givers (slice 5.1b, `removed_from` null) is nobody's to see or put back: it is
  // there only because someone has a gift on it.
  if (w.state !== 'removed' || w.removedFrom === null) return false;
  const owner = getPerson(db, w.personId);
  if (!owner) return false;
  if (owner.id !== me.id) return keeps(db, me, owner);
  return owner.role !== 'kid' && w.removedAt !== null && w.removedAt > purgedUpTo(now);
}

/**
 * The removed wishes of a person the viewer keeps, the 100 most recently removed first; none for anyone else. A former
 * kid sees none of their own while they removed more than 100 in the last 30 days: past the 100 most recent, one with
 * no gift has gone at once (`keepRemovedWithin`) while one with a gift stays, so putting one back would bring up an
 * older one only where someone has a gift on it. Their own removals (the audit, the same whatever anyone gave) decide.
 */
export function removedFor(db: Db, me: Person, personId: string, now: Date = new Date()): Wish[] {
  const shown = db.select().from(t.wish).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'removed'))).all()
    .filter((w) => seesRemoved(db, me, w, now));
  if (shown.length && personId === me.id && removalsSince(db, personId, purgedUpTo(now)) > MAX_REMOVED_SHOWN) return [];
  return shown.sort(byRemoved).slice(0, MAX_REMOVED_SHOWN);
}

/** How many of their own wishes a person removed as a kid after this instant (audit `wish_kid_removed`). */
function removalsSince(db: Db, personId: string, after: string): number {
  return db.select({ n: count() }).from(t.audit)
    .where(and(eq(t.audit.action, 'wish_kid_removed'), eq(t.audit.actorId, personId), gt(t.audit.at, after))).get()?.n ?? 0;
}
/** How many removed wishes a keeper's page lists, as for the other lists cut at 100. */
export const MAX_REMOVED_SHOWN = 100;

/**
 * "Put it back" (slice 1.13): a keeper returns a removed wish to the state it was removed from, its claims and shares as
 * they were: listed, or waiting for a parent again (so a kid's new picture is still seen by a parent first, ADR 0013);
 * a grown-up's (removed as a kid) comes back listed. It takes a new place at the end of the list (a tombstone's old
 * position is not kept, ADR 0021) and needs room on it (409 `list_full`); a wish for a celebration its person is no
 * longer in comes back as any time. 404 for anyone who does not see it under "Removed by", as for a missing wish.
 * A declined wish comes back the same way from "Said no" (`bringBack`, slice 5.1a).
 */
export function restoreWish(db: Db, me: Person, id: string): Wish {
  const w = getWish(db, id);
  // A declined one: "Bring back" and the toast's Undo (slice 5.1a), for whoever sees it under "Said no".
  if (w?.state === 'declined') {
    if (!declinedFor(db, me, [w.personId]).some((x) => x.id === id)) throw new Refused(404, 'no_such_wish');
    return bringBack(db, me, w);
  }
  // Only one listed under "Removed by": past the 100 most recent, one with no gift has gone (`keepRemovedWithin`).
  if (!w || !removedFor(db, me, w.personId).some((x) => x.id === id)) throw new Refused(404, 'no_such_wish');
  checkRoom(db, w.personId);
  const celebrationId = w.celebrationId !== null && !isCelebrated(db, w.celebrationId, w.personId) ? null : w.celebrationId;
  const state = mustGetPerson(db, w.personId).role === 'kid' ? w.removedFrom ?? 'listed' : 'listed';
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(t.wish).set({
      state, removedAt: null, removedBy: null, removedFrom: null, position: nextPosition(asDb(tx), w.personId), celebrationId, updatedAt: now,
    }).where(eq(t.wish.id, id)).run();
    // A held suggestion a kid removed while it waited for a parent, put back listed once they have grown up: listing it
    // claims it for its suggester, as the yes would have (slice 5.1c).
    if (state === 'listed') claimHolds(asDb(tx), [id]);
    tx.insert(t.audit).values({ id: ulid(), at: now, actorId: me.id, action: 'wish_put_back', subjectId: id }).run();
  });
  return getWish(db, id)!;
}

/** How long a removed wish with nothing given on it is kept (ADR 0018). */
export const REMOVED_DAYS = 30;
/** A removed wish with no gift that was removed at or before this instant is gone, or goes at the next morning batch. */
const purgedUpTo = (now: Date) => new Date(now.getTime() - REMOVED_DAYS * 86_400_000).toISOString();

/**
 * Deletes the removed wishes whose 30 days are over and that carry no claim and no group gift (ADR 0018): a claim,
 * group gift, share or thank-you goes with its wish (ON DELETE CASCADE), so one with a gift on it stays as long as the
 * gift does. Returns how many went.
 */
export function purgeRemoved(db: Db, now: Date): number {
  const before = purgedUpTo(now);
  // A grown-up's removal kept for its givers (slice 5.1b) goes once no gift holds it, whatever its age: nobody sees it.
  const old = db.select({ id: t.wish.id, removedAt: t.wish.removedAt, removedFrom: t.wish.removedFrom }).from(t.wish).where(eq(t.wish.state, 'removed')).all()
    .filter((w) => w.removedFrom === null || (w.removedAt !== null && w.removedAt <= before)).map((w) => w.id);
  if (!old.length) return 0;
  const held = withGift(db, old);
  const go = old.filter((id) => !held.has(id));
  if (go.length) db.delete(t.wish).where(inArray(t.wish.id, go)).run();
  return go.length;
}

/**
 * Yes to a suggestion or a kid's waiting wish. When it lists the wish, `told` gets, inside the change's transaction,
 * whom to tell (slice 5.1b, ADR 0019): its suggester (`suggestion_approved`, at the morning batch) the first time a
 * suggestion is listed (`suggesterToTell`; never whoever says the yes, outcomes.ts), and the kid (`wish_approved`, at the next tick) for one that waited for a parent. A kid's own yes to a
 * suggestion lists nothing (it waits for a parent) and tells nobody. A suggestion its suggester said they would get
 * themselves is claimed for them in the same transaction (slice 5.1c, gifts.ts `claimHolds`); its person's answers
 * read the same either way.
 */
export function approveWish(db: Db, me: Person, id: string, told: (kind: 'suggestion_approved' | 'wish_approved') => void = () => undefined): Wish {
  const w = seeWish(db, me, id);
  if (!canApprove(db, me, w)) throw new Refused(403, 'wish_approve_not_yours');
  const owner = mustGetPerson(db, w.personId);
  if (w.state === 'suggested') checkRoom(db, owner.id);
  // A kid saying yes to a suggestion still needs a manager's yes; a manager's yes lists it.
  const state: WishState = w.state === 'suggested' && owner.role === 'kid' && me.id === owner.id ? 'awaiting_parent' : 'listed';
  const now = new Date().toISOString();
  // A yes is a decision on the wish as it reads now: a kid's earlier change it kept (a new picture sent the wish back,
  // pictures.ts) has nothing left to undo, so its notice does not come back once listed (4.6b final review, ADR 0018).
  db.transaction((tx) => {
    tx.update(t.wish).set({ state, beforeJson: null, decidedAt: now, decidedBy: me.id, updatedAt: now }).where(eq(t.wish.id, id)).run();
    if (state !== 'listed') return;
    // "I'll get it myself if it's a yes" (slice 5.1c): claimed for its suggester in this same transaction.
    claimHolds(asDb(tx), [id]);
    if (suggesterToTell(w) !== null) told('suggestion_approved');
    if (w.state === 'awaiting_parent') told('wish_approved');
  });
  return getWish(db, id)!;
}

/**
 * No to a suggestion or a kid's waiting wish (slice 5.1a, ADR 0019): it keeps its row as state 'declined', with when, by
 * whom, from which state and the optional word, and an audit row. `told` gets it inside the transaction with whom it
 * concerns: a kid's parents when the kid said no alone (slice 4.6b's `kid_did`); the one who suggested it, for a
 * suggestion (`suggester`, `suggestedBy`, slice 5.1b); the kid, for a wish that waited for a parent (`kid`). The word
 * goes to whoever the one who said no wrote it for: the suggester for a no to the suggestion itself, the kid for a no to
 * a wish that waited for a parent (the suggester of one the kid said yes to is told of that no without it). It is gone at once for everyone as a wish; whoever could have said yes or no to it sees it under
 * "Said no" and may bring it back. At most `MAX_DECLINED_SHOWN` are kept per person (the oldest go), so saying no in a
 * loop leaves no more rows than "Said no" lists; the rest go 30 days after the no (`purgeDeclined`).
 * On a wish already declined, only the one who said no may change the word, while it is under their "Said no" (slice
 * 5.1b: the no is sent at once, the word may follow); anyone else gets the 404 of a missing wish, as before.
 */
export function declineWish(db: Db, me: Person, id: string, word: string | null = null, told: (auditId: string, to: 'parents' | 'suggester' | 'kid') => void = () => undefined): void {
  const row = getWish(db, id);
  if (row?.state === 'declined') {
    if (row.decidedBy !== me.id || !seesDeclined(db, me, row)) throw new Refused(404, 'no_such_wish');
    db.update(t.wish).set({ declineWord: word?.trim() || null }).where(eq(t.wish.id, id)).run();
    return;
  }
  const w = seeWish(db, me, id);
  if (!canApprove(db, me, w)) throw new Refused(403, 'wish_decline_not_yours');
  // canApprove is true only for these two states
  const declinedFrom = w.state as t.DeclinedFrom;
  const now = new Date().toISOString();
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    tx.update(t.wish).set({ state: 'declined', declinedFrom, decidedAt: now, decidedBy: me.id, declineWord: word?.trim() || null, updatedAt: now })
      .where(eq(t.wish.id, id)).run();
    const auditId = ulid();
    tx.insert(t.audit).values({ id: auditId, at: now, actorId: me.id, action: 'wish_said_no', subjectId: id }).run();
    keepDeclinedWithin(tx, w.personId);
    // A kid's no to a suggestion for them, alone: their parents are told and may bring it back (slice 4.6b).
    if (me.role === 'kid' && me.id === w.personId) told(auditId, 'parents');
    // Whoever suggested it (a kid's waiting wish may be a suggestion the kid said yes to, never one a new picture sent
    // back), and the kid whose waiting wish it was (slice 5.1b).
    if (suggesterToTell(w) !== null) told(auditId, 'suggester');
    if (declinedFrom === 'awaiting_parent') told(auditId, 'kid');
  });
}

/** How many declined wishes "Said no" lists, and how many are kept per person: as for the other lists cut at 100. */
export const MAX_DECLINED_SHOWN = 100;
/** How long a declined wish is kept, from the no (ADR 0019). */
export const DECLINED_DAYS = 30;
const declinedUpTo = (now: Date) => new Date(now.getTime() - DECLINED_DAYS * 86_400_000).toISOString();

/** The most recently declined first; one order for what is kept and what is listed. */
const byDecided = (a: Pick<Wish, 'id' | 'decidedAt'>, b: Pick<Wish, 'id' | 'decidedAt'>) =>
  (b.decidedAt ?? '').localeCompare(a.decidedAt ?? '') || a.id.localeCompare(b.id);

/** Deletes a person's declined wishes beyond the `MAX_DECLINED_SHOWN` most recently declined. */
function keepDeclinedWithin(db: Db, personId: string): void {
  const over = db.select({ id: t.wish.id, decidedAt: t.wish.decidedAt }).from(t.wish).where(and(eq(t.wish.personId, personId), eq(t.wish.state, 'declined'))).all()
    .sort(byDecided).slice(MAX_DECLINED_SHOWN).map((w) => w.id);
  if (over.length) db.delete(t.wish).where(inArray(t.wish.id, over)).run();
}

/**
 * Who sees a declined wish under "Said no", and may bring it back: whoever could have said yes or no to it in the state
 * it was declined from (`canApprove` then): for a suggestion, a kid's parents, and its person only for a no of their own
 * (a kid who said no alone; never its suggester); for a kid's waiting wish, the kid's parents (the admins for a kid with
 * none), not the kid. A kid never learns that a parent said no to a suggestion for them, nor takes that no back (before
 * 5.1a a parent's no was final and named nobody). A grown-up's own wish has no one who could say yes or no to it, so a
 * kid's waiting wish declined before they grew up is no one's: it goes with the purge.
 * Only within the 30 days it is kept, and only one declined by a decision (a row without `declined_from` is no one's).
 */
export function seesDeclined(db: Db, me: Person, w: Wish, now: Date = new Date()): boolean {
  if (w.state !== 'declined' || w.declinedFrom === null || w.decidedAt === null || w.decidedAt <= declinedUpTo(now)) return false;
  if (me.id === w.personId && w.decidedBy !== me.id) return false;
  return seesId(db, me, w.personId) && canApprove(db, me, { ...w, state: w.declinedFrom });
}

/**
 * The declined wishes the viewer may bring back, of these people (all when left out), the 100 most recently declined
 * first (slice 5.1a): what "Said no" lists, on the viewer's home (their own and their kids') and on a kid's page.
 */
export function declinedFor(db: Db, me: Person, personIds?: string[], now: Date = new Date()): Wish[] {
  const where = personIds ? and(eq(t.wish.state, 'declined'), inArray(t.wish.personId, personIds)) : eq(t.wish.state, 'declined');
  return db.select().from(t.wish).where(where).all().filter((w) => seesDeclined(db, me, w, now))
    .sort(byDecided).slice(0, MAX_DECLINED_SHOWN);
}

/**
 * "Bring back" and the Undo of a no (slice 5.1a): back in the state it was declined from, undecided, at the end of the
 * list (a tombstone's old position is not kept, ADR 0021): a suggestion waits for a yes again, a kid's wish waits for a
 * parent again (only while its person is a kid: `seesDeclined`). A kid's waiting wish needs room on the list (409
 * `list_full`); a wish for a celebration its person is no longer in comes back as any time. Audited. The suggester's
 * 30 waiting suggestions (`MAX_SUGGESTIONS`) are not checked: they bound what a suggester sends, and this is the
 * decider's own act, bounded by the 100 declined kept; a 409 about it would tell the decider about the suggester.
 */
function bringBack(db: Db, me: Person, w: Wish): Wish {
  const state: WishState = w.declinedFrom ?? 'suggested';
  if (state !== 'suggested') checkRoom(db, w.personId);
  const celebrationId = w.celebrationId !== null && !isCelebrated(db, w.celebrationId, w.personId) ? null : w.celebrationId;
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(t.wish).set({
      state, declinedFrom: null, decidedAt: null, decidedBy: null, declineWord: null, position: nextPosition(asDb(tx), w.personId), celebrationId, updatedAt: now,
    }).where(eq(t.wish.id, w.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now, actorId: me.id, action: 'wish_brought_back', subjectId: w.id }).run();
  });
  return getWish(db, w.id)!;
}

/** Deletes the declined wishes whose 30 days are over (ADR 0019). Returns how many went. */
export function purgeDeclined(db: Db, now: Date): number {
  const before = declinedUpTo(now);
  const go = db.select({ id: t.wish.id, decidedAt: t.wish.decidedAt }).from(t.wish).where(eq(t.wish.state, 'declined')).all()
    .filter((w) => w.decidedAt === null || w.decidedAt <= before).map((w) => w.id);
  if (go.length) db.delete(t.wish).where(inArray(t.wish.id, go)).run();
  return go.length;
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
  // One a kid removed that the viewer still sees as it was (slice 1.13) may come along (a page from before it was
  // removed still lists it; now it shows under "Removed by" only); it has no place on the list to take, so it is left
  // out of the order.
  const sent = ids.filter((x) => all.includes(x) || !seen.has(x));
  if (sent.length !== mine.length || new Set(ids).size !== ids.length || !sent.every((x) => mine.includes(x))) {
    throw new Refused(400, 'wish_ids_each_once');
  }
  const next = [...sent];
  const order = all.map((x) => (seen.has(x) ? next.shift()! : x));
  db.transaction((tx) => order.forEach((wid, i) => tx.update(t.wish).set({ position: i }).where(eq(t.wish.id, wid)).run()));
}
