// Gifts (spec §3, ADR 0003): claims ("I'll get this", how many, then bought, then given) and group gifts (a target,
// each giver's share). The surprise holds here first:
//
// - Only a giver acts on gifts: someone who may see the wish, is not its person, and is not a kid (PR #8: kids see no
//   claims or shares of anyone, so nothing spoils through a kid). An account still asked whether it is a kept person
//   ("the same person?", slice 4.5) is that person here until the answer (`asThePerson`). That is checked before
//   anything about the wish's gifts is read, so the person's (and a kid's) answer to every gift route is the same
//   whatever the gifts are.
// - Nothing here changes a wish's own row: the person's view of their wish cannot move because someone claimed it.
// - When a given gift reaches its person is computed when read (`revealDay`): the day after the later of the occasion
//   stored when it was given, the wish's current occasion and the day it was given. So it only ever moves later: a
//   postponed celebration or a moved wish postpones it, nothing brings it forward. Once its person has it,
//   `revealed_on` latches it: it stays theirs.
// - A giver may say when they give it (`give_on`, decided 2026-12-24). Then that day decides alone: from the day after,
//   the gift is given and its person has it, before the celebration or not. Up to and on that day the giver changes it,
//   clears it or takes the claim back; after it nothing does. Only that giver ever sees the day (`settleDue`).
// - The view layer reads gifts only for a viewer who `seesGifts`. Everyone else's lists follow `revealed()`, what the
//   household has received: built once a day and after each change by whoever makes it (`refreshRevealed`), so a
//   person's own reading requests do the same work whatever is hidden from them.
// - Bring or post (slice 5.3, ADR 0019): a claim says how it reaches its person (`how`), for givers only. After its day
//   (`dueDay`), a claim bought by then and brought is given on that day (`settleDue`); anything else is asked about
//   ("Still giving it?", `askOf`) and stays not given until its giver answers: nothing is marked given by guessing. A
//   posted gift reaches its person only once someone marks it arrived (its giver, or a keeper of its person): until
//   then it is in no answer of theirs (`isOver`), and stays on its givers' lists (`fullyGiven`), to say it arrived.
// - Giving together (slice 5.4, ADR 0019): a claim's giver adds up to three grown-ups who see its person and the wish,
//   and see and are seen by everyone giving it (`mayGiveWith`, `addWith`); each acts on the claim as its giver does (bought, given, the day, how, "It arrived"), may step off, and
//   is among its givers once its person has it (`Over.givers`), so all are thanked. Shown to them on purpose, the claim
//   names its givers to each other in a live draw too; to everyone else a draw's rule stays (`hidesClaim`, `withShown`:
//   no co-giver is named while its giver is unnamed). Nothing here
//   reads who drew whom. Never on a guest's claim (a guest has no person to add) or a group gift (it has no claim).
// - Off-list gifts (slice 5.5, ADR 0019): "I'm bringing something else" adds a wish in state 'offlist' and its adder's
//   claim on it in one transaction (`bringOffList`). From then on it is a claim like any other (bought, given, the day,
//   how, "It arrived", its thank-you), on a wish nobody else may claim, chip in to or give with (`listed`), and it goes
//   when its adder lets go of it (`dropBareOffList`), or leaves before giving it (`dropOffListOf`): an off-list gift is
//   never without its giver's claim, and only a given one outlives its giver.
import { and, eq, inArray, isNotNull, isNull, lt, ne, notExists, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import { asDb, type Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { allCelebrations, isCelebrated, peopleByCelebration, type Celebration } from '../celebrations/celebrations';
import { addDays, dateNeeded, likelyDay, nextDay, today as dayIn } from '../celebrations/dates';
import { asThePerson, stampCurrency, getPerson, keepsFor, type Person } from '../household/people';
import { sees } from '../household/circles';
import { canSee, nextPosition, seeWish, type Wish } from '../wishes/wishes';
import { hidesGiver } from '../draws/draws';

export type Claim = typeof t.claim.$inferSelect;
export type ClaimState = Claim['state'];
export type GroupGift = typeof t.groupGift.$inferSelect;
export type GroupState = GroupGift['state'];
export type Share = typeof t.share.$inferSelect;
/** A co-giver on a claim (slice 5.4). */
export type ClaimWith = typeof t.claimWith.$inferSelect;
/** `with`: the co-givers on the wish's claims (slice 5.4), in the order they were added. */
export interface Gifts { claims: Claim[]; group: GroupGift | null; shares: Share[]; with: ClaimWith[] }
export const NO_GIFTS: Gifts = Object.freeze({ claims: [], group: null, shares: [], with: [] }) as Gifts;

/** At most this many grown-ups give one claim with its giver (slice 5.4). */
export const MAX_WITH = 3;
/** The co-givers on one claim, in the order they were added (the first takes it over when its giver goes). */
export const withOf = (g: Pick<Gifts, 'with'>, claimId: string): ClaimWith[] => g.with.filter((x) => x.claimId === claimId);
/** Whether `personId` gives this claim: its giver, or one of its co-givers. */
export const onClaim = (c: Pick<Claim, 'id' | 'giverId'>, withs: readonly Pick<ClaimWith, 'claimId' | 'personId'>[], personId: string | null): boolean =>
  personId !== null && (c.giverId === personId || withs.some((x) => x.claimId === c.id && x.personId === personId));
/**
 * Whether a claim's giver is unnamed to the viewer, and with it how the claim goes (review H1, the rule of slice 5.3):
 * its giver is (draws.ts `hidesGiver`: a draw's people, until its reveal) and the viewer gives it neither as its giver
 * nor with them (slice 5.4: the giver showed their co-givers this one claim on purpose). A co-giver's own name follows
 * the same rule from when they joined (`withShown`). `viewerId`: null for a viewer sealed from its person, who reads
 * their own as anyone's.
 */
export function hidesClaim(hidden: (personId: string, key: string | null, at: string) => boolean, personId: string, c: Claim,
  withs: readonly Pick<ClaimWith, 'claimId' | 'personId'>[], viewerId: string | null): boolean {
  return !onClaim(c, withs, viewerId) && hidden(personId, giverKey(c), c.createdAt);
}
/**
 * The co-givers of a claim whose names the viewer reads: all of them to its givers; to anyone else none while its giver
 * is unnamed to them (review of 5.4, 1: "Someone and Anne" would name Anne's partner), else those no draw keeps unnamed.
 */
export function withShown(hidden: (personId: string, key: string | null, at: string) => boolean, personId: string, c: Claim,
  withs: readonly ClaimWith[], viewerId: string | null): ClaimWith[] {
  const mine = onClaim(c, withs, viewerId);
  if (!mine && hidesClaim(hidden, personId, c, withs, viewerId)) return [];
  return withs.filter((x) => x.claimId === c.id && (mine || !hidden(personId, x.personId, x.addedAt)));
}

/**
 * Who sees a wish's gifts: anyone but its person, and no kid. A kid's managers do (they coordinate). An account still
 * asked whether it is a kept person counts as that person (`asThePerson`, slice 4.5).
 */
export const seesGifts = (me: Pick<Person, 'id' | 'role'> & { joinCandidateOf?: string | null }, w: Pick<Wish, 'personId'>): boolean =>
  !asThePerson(me, w.personId) && me.role !== 'kid';

// --- When a gift reaches its person (decided 2026-11-25, PR #9 review) ----------------------------------------------

/** The household's celebrations and who is in them, read once for an answer. */
export interface Calendar { byId: Map<string, Celebration>; ofPerson: (personId: string) => Celebration[] }
/** `as`: a celebration as someone sees it (days.ts asSeenBy), for a day that is shown rather than kept to. */
export function calendarOf(db: Db, as: (c: Celebration) => Celebration = (c) => c): Calendar {
  const all = allCelebrations(db).map(as);
  const people = peopleByCelebration(db);
  return { byId: new Map(all.map((c) => [c.id, c])), ofPerson: (id) => all.filter((c) => people.get(c.id)?.includes(id)) };
}

/** A yearly celebration's day a gift given on `on` counts for: one up to this many days before (a late gift), or the next. */
export const LATE_DAYS = 30;
const minusDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
// A movable one whose next date is not given yet (slice 6.2a): its likely next date, so a gift given meanwhile stays
// hidden until then (`likelyDay`).
const occurrence = (c: Celebration, on: string) => (c.recurrence === 'none' ? c.date : likelyDay(c, minusDays(on, LATE_DAYS)));

type WishFor = Pick<Wish, 'personId' | 'celebrationId' | 'wasFor'>;
/**
 * The occasion a gift given on `on` is for, as the wish is now: its celebration's day (a yearly one: the day it counts
 * for); for a wish that became any time when its one-off celebration passed, that day if it is at most LATE_DAYS
 * before `on` (a late gift for the party); for any other any-time wish (or one whose celebration was removed), the
 * person's next celebration on or after `on`; else none.
 */
export function occasionOf(w: WishFor, on: string, cal: Calendar): { celebrationId: string | null; date: string | null } {
  const c = w.celebrationId ? cal.byId.get(w.celebrationId) : undefined;
  if (c) return { celebrationId: c.id, date: occurrence(c, on) };
  const was = w.wasFor ? cal.byId.get(w.wasFor) : undefined;
  if (was && was.recurrence === 'none' && was.date >= minusDays(on, LATE_DAYS)) return { celebrationId: was.id, date: was.date };
  const next = cal.ofPerson(w.personId).map((x) => ({ x, d: nextDay(x, on) })).filter((n) => n.d >= on)
    .sort((a, b) => a.d.localeCompare(b.d) || a.x.name.localeCompare(b.x.name))[0];
  return next ? { celebrationId: next.x.id, date: next.d } : { celebrationId: null, date: null };
}

/**
 * The occasion's day kept when a gift is given (`occasion_on`), so its reveal only moves later from there: `occasionOf`,
 * but none for a movable celebration whose next date is not given yet. Its likely date is a guess, and the real one,
 * once its host gives it, may come earlier (a festival moves by weeks): the gift then counts for that (review of 6.2a, 2).
 */
export function keptOccasion(w: WishFor, on: string, cal: Calendar): string | null {
  const c = w.celebrationId ? cal.byId.get(w.celebrationId) : undefined;
  if (c && dateNeeded(c, minusDays(on, LATE_DAYS))) return null;
  return occasionOf(w, on, cal).date;
}

/**
 * The day a given gift's occasion is read from (`occasionOf`): the day it was given, or the occasion kept then when that
 * came first. A gift given after the day it was for (a "Yes, given" or a parcel that arrived late, slice 5.3) stays for
 * that day: read from the day it was given, an any-time wish's occasion would be its person's next celebration.
 */
export const countsFrom = (g: { givenOn: string; occasionOn: string | null }): string => (g.occasionOn !== null && g.occasionOn < g.givenOn ? g.occasionOn : g.givenOn);

type Given = { state: string; givenOn: string | null; occasionOn: string | null; revealedOn: string | null; giveOn?: string | null; how?: string | null; arrivedAt?: string | null };
/**
 * The last day a given gift stays hidden from its person: the latest of the occasion stored when it was given, the
 * wish's current occasion and the day it was given. It never moves earlier. A day the giver chose is that day.
 */
export function revealDay(w: WishFor, g: Pick<Given, 'givenOn' | 'occasionOn' | 'giveOn'> & { givenOn: string }, cal: Calendar): string {
  if (g.giveOn) return g.giveOn;
  return [g.givenOn, g.occasionOn, occasionOf(w, countsFrom(g), cal).date].filter((d): d is string => d !== null).sort().at(-1)!;
}

/** A posted gift reaches its person once someone marks it arrived (slice 5.3); any other once it is given. */
const arrived = (g: Pick<Given, 'how' | 'arrivedAt'>): boolean => g.how !== 'post' || (g.arrivedAt ?? null) !== null;
/**
 * Given, and its person has it: from the day after `revealDay` (a posted one: and marked arrived), or since it was
 * latched (`revealed_on`).
 */
export const isOver = (w: WishFor, g: Given, cal: Calendar, today: string): boolean =>
  g.state === 'given' && g.givenOn !== null && (g.revealedOn !== null || (arrived(g) && revealDay(w, { ...g, givenOn: g.givenOn }, cal) < today));
/** The day shown for a gift its person has: its reveal day, or (latched after a date moved later) the day before the latch. */
const shownOn = (w: WishFor, g: Given, cal: Calendar, today: string): string => {
  const d = revealDay(w, { ...g, givenOn: g.givenOn! }, cal);
  return d < today || !g.revealedOn ? d : minusDays(g.revealedOn, 1);
};

/** A posted gift its person does not have yet, not marked arrived: it keeps its wish on its givers' lists (slice 5.3). */
export const awaitsArrival = (c: Pick<Claim, 'how' | 'arrivedAt' | 'revealedOn'>): boolean => c.how === 'post' && c.arrivedAt === null && c.revealedOn === null;
/**
 * A parcel a keeper of its person may say arrived (`markArrived`, `Gift.canSayArrived`): posted, bought or given, not
 * arrived. One only claimed is not on its way yet: whatever came, it was not that one.
 */
export const parcelWaits = (c: Pick<Claim, 'how' | 'arrivedAt' | 'revealedOn' | 'state'>): boolean => awaitsArrival(c) && c.state !== 'claimed';
/**
 * Every unit given, and every posted one arrived (a giver's view: gone everywhere). `waits`: the claims whose arrival
 * counts (a guest's page: only the guest's own, so that it tells nothing of how anyone else's gift goes).
 */
export function fullyGiven(w: Pick<Wish, 'quantity'>, g: Gifts, waits: (c: Claim) => boolean = awaitsArrival): boolean {
  if (g.group) return g.group.state === 'given';
  return g.claims.filter((c) => c.state === 'given').reduce((n, c) => n + c.quantity, 0) >= w.quantity && !g.claims.some(waits);
}

// --- After the day: given by itself, or asked (slice 5.3, ADR 0019) --------------------------------------------------

/** "Did it arrive?" is asked again this many days after a "Not yet", at most ARRIVAL_ASKS times; then it rests. */
export const ASK_AGAIN_DAYS = 7;
export const ARRIVAL_ASKS = 3;
const BROUGHT: readonly (string | null)[] = ['bring', 'someone'];

/**
 * The day a claim not given yet is for, as the wish is now: its celebration's next day on or after `from` (the day it
 * was claimed; a one-off: its day), or for an any-time wish the occasion `occasionOf` gives for that day (its person's
 * next celebration, or the one-off it was for, a little late). Null when there is none.
 */
export function dueDay(w: WishFor, from: string, cal: Calendar): string | null {
  const c = w.celebrationId ? cal.byId.get(w.celebrationId) : undefined;
  // A movable one whose next date is not given yet (slice 6.2a): none until its host gives it, so nobody is asked
  // "Still giving it?" about a day that has not been set.
  if (c) return c.recurrence === 'none' ? c.date : dateNeeded(c, from) ? null : nextDay(c, from);
  return occasionOf(w, from, cal).date;
}
/**
 * The household day (`zone`: KEEPSAKE_TZ) of an instant: a claim's `created_at` is UTC, and in a zone ahead of UTC a
 * claim made in the early hours would read the day before (asked at once about a celebration that just passed), behind
 * it the day after (yesterday evening's claim missing today's celebration).
 */
const dayOf = (iso: string, zone: string) => dayIn(zone, new Date(iso));
/** The day a claim was made, in the household's zone (never after today). */
const claimedOn = (c: Pick<Claim, 'createdAt'>, today: string, zone: string) => { const d = dayOf(c.createdAt, zone); return d < today ? d : today; };
/** Bought by its day, and brought (I bring it, someone brings it), with no day of its giver's: given on its day. */
const givesItself = (c: Claim, day: string, zone: string) => c.state === 'bought' && c.giveOn === null && BROUGHT.includes(c.how)
  && (c.boughtOn ?? dayOf(c.updatedAt, zone)) <= day;

/**
 * What a claim's giver is asked, if anything (`Gift.mine.ask`, and `give_check` at the batch): `still_giving` after
 * its day, while it is not given, has no day of its giver's and does not give itself ("Yes, given · It's late: move the
 * day · Not me after all"); `arrived` for a posted gift given and past its reveal day, not marked arrived, from the day
 * after that and again ASK_AGAIN_DAYS after each "Not yet", ARRIVAL_ASKS times at most. `on`: the day it was for (an
 * arrival: the occasion kept when it was given, else the day it was given); `came`: the day the ask came (a notice's day: one notice each time).
 */
export interface Ask { kind: 'still_giving' | 'arrived'; on: string; came: string }
export function askOf(w: WishFor, c: Claim, cal: Calendar, today: string, zone: string): Ask | null {
  if (c.state !== 'given') {
    if (c.giveOn !== null) return null;
    const day = dueDay(w, claimedOn(c, today, zone), cal);
    return day !== null && day < today && !givesItself(c, day, zone) ? { kind: 'still_giving', on: day, came: addDays(day, 1) } : null;
  }
  return arrivalAsk(w, c, cal, today);
}
/** "Did it arrive?" alone (`askOf` for a given claim): it needs no zone, only days. */
export function arrivalAsk(w: WishFor, c: Claim, cal: Calendar, today: string): Ask | null {
  if (c.state !== 'given' || !awaitsArrival(c) || c.givenOn === null || c.asks >= ARRIVAL_ASKS) return null;
  const shown = revealDay(w, { ...c, givenOn: c.givenOn }, cal);
  const came = c.askedOn !== null ? addDays(c.askedOn, ASK_AGAIN_DAYS) : addDays(shown, 1);
  return shown < today && came <= today ? { kind: 'arrived', on: c.occasionOn ?? c.givenOn, came } : null;
}

/** The gifts of these wishes (for the view layer, and only for a viewer who sees them). */
export function giftsOf(db: Db, wishIds: string[]): Map<string, Gifts> {
  const m = new Map<string, Gifts>();
  if (!wishIds.length) return m;
  const at = (id: string) => { let g = m.get(id); if (!g) m.set(id, g = { claims: [], group: null, shares: [], with: [] }); return g; };
  for (const c of db.select().from(t.claim).where(inArray(t.claim.wishId, wishIds)).all()) at(c.wishId).claims.push(c);
  for (const x of db.select({ x: t.claimWith, wishId: t.claim.wishId }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
    .where(inArray(t.claim.wishId, wishIds)).orderBy(t.claimWith.addedAt, t.claimWith.id).all()) at(x.wishId).with.push(x.x);
  for (const g of db.select().from(t.groupGift).where(inArray(t.groupGift.wishId, wishIds)).all()) at(g.wishId).group = g;
  for (const s of db.select().from(t.share).where(inArray(t.share.wishId, wishIds)).all()) at(s.wishId).shares.push(s);
  return m;
}

/**
 * The wishes a giver has a gift on not yet given (home's "You're giving", slice 5.2): their claim not given (or posted
 * and not arrived, slice 5.3), one they give with its giver (slice 5.4), or their share in a group gift not given. Only for the view layer, which shows each only as far as `canSee` lets it and reads
 * its gifts again (view.ts `seen`); a group gift they started without a share of their own is not one.
 */
export function givingWishes(db: Db, giverId: string): Wish[] {
  const open = or(ne(t.claim.state, 'given'), and(eq(t.claim.how, 'post'), isNull(t.claim.arrivedAt), isNull(t.claim.revealedOn)));
  const together = db.select({ id: t.claimWith.claimId }).from(t.claimWith).where(eq(t.claimWith.personId, giverId));
  const ids = new Set([
    ...db.select({ id: t.claim.wishId }).from(t.claim).where(and(or(eq(t.claim.giverId, giverId), inArray(t.claim.id, together)), open)).all().map((r) => r.id),
    ...db.select({ id: t.share.wishId }).from(t.share).innerJoin(t.groupGift, eq(t.groupGift.wishId, t.share.wishId))
      .where(and(eq(t.share.giverId, giverId), ne(t.groupGift.state, 'given'))).all().map((r) => r.id),
  ]);
  return ids.size ? db.select().from(t.wish).where(inArray(t.wish.id, [...ids])).all() : [];
}

/** A gift its person has (given, and the occasion over): one entry per wish, with who gave it and who is named. */
export interface Over {
  wishId: string; personId: string; celebrationId: string | null; on: string;
  givers: { giverId: string | null; named: boolean }[];
  /** Every unit of the wish is given and over: gone from its person's (and kids') lists. */
  received: boolean;
  /** The latest moment one of its posted gifts was marked arrived (null: none was posted): its thank-you is news then. */
  arrivedAt: string | null;
}
export interface Revealed { day: string; over: Over[]; received: Set<string> }

/**
 * Claims whose chosen day has passed are given, on that day (once: they are no longer due after it). Run before
 * anything of the day is read or changed (`revealed`, which every request goes through first: app.ts), so whoever comes
 * first, the giver included, finds it given.
 */
function settleDue(db: Db, today: string, zone: string): void {
  const due = db.select().from(t.claim).where(and(isNotNull(t.claim.giveOn), lt(t.claim.giveOn, today), ne(t.claim.state, 'given'))).all();
  settleBrought(db, today, zone);
  if (!due.length) return;
  const cal = calendarOf(db);
  db.transaction((tx) => {
    for (const c of due) {
      // A removed wish's too (slice 1.13): its giver still sees it and chose the day; its person has it only once the
      // wish is put back (computeRevealed).
      const w = tx.select().from(t.wish).where(eq(t.wish.id, c.wishId)).get()!;
      // updated_at too: a gift given since the names were drawn holds a re-draw back (draws.ts giftBought).
      tx.update(t.claim).set({ state: 'given', givenOn: c.giveOn, occasionOn: keptOccasion(w, c.giveOn!, cal), updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
    }
  });
}

/**
 * A claim bought by its day and brought (slice 5.3) is given on that day, once it has passed: so its person has it from
 * the day after, as with a day its giver chose. One bought after its day, or not said to be brought, is asked about
 * (`askOf`) and never given by itself.
 */
function settleBrought(db: Db, today: string, zone: string): void {
  const bought = db.select().from(t.claim).where(and(eq(t.claim.state, 'bought'), isNull(t.claim.giveOn),
    or(eq(t.claim.how, 'bring'), eq(t.claim.how, 'someone')))).all();
  if (!bought.length) return;
  const cal = calendarOf(db);
  const wishes = new Map(db.select().from(t.wish).where(inArray(t.wish.id, [...new Set(bought.map((c) => c.wishId))])).all().map((w) => [w.id, w]));
  // Only those whose day has passed: most days none is, and no write is opened for nothing (review of 5.3).
  const due = bought.flatMap((c) => {
    const w = wishes.get(c.wishId)!;
    const day = dueDay(w, claimedOn(c, today, zone), cal);
    return day === null || day >= today || !givesItself(c, day, zone) ? [] : [{ c, w, day }];
  });
  if (!due.length) return;
  db.transaction((tx) => {
    for (const { c, w, day } of due) {
      tx.update(t.claim).set({ state: 'given', givenOn: day, occasionOn: keptOccasion(w, day, cal), updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
    }
  });
}

function computeRevealed(db: Db, today: string, zone: string): Revealed {
  settleDue(db, today, zone);
  const ids = new Set([
    ...db.select({ id: t.claim.wishId }).from(t.claim).where(isNotNull(t.claim.givenOn)).all().map((r) => r.id),
    ...db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(isNotNull(t.groupGift.givenOn)).all().map((r) => r.id),
  ]);
  const gifts = giftsOf(db, [...ids]);
  const cal = calendarOf(db);
  const wishes = ids.size ? db.select().from(t.wish).where(inArray(t.wish.id, [...ids])).all() : [];
  const over: Over[] = [];
  const latch: { claims: string[]; groups: string[] } = { claims: [], groups: [] };
  for (const w of wishes) {
    const g = gifts.get(w.id)!;
    // A wish a kid removed (slice 1.13) reveals nothing new while it is removed: only what its person already had (a
    // latched gift) still counts, so what the kid reads is the same whether or not anyone gave more of it since. Put
    // back, it reveals as any wish does. So does a declined one (slice 5.1a: a kid's wish that went back to a parent
    // with a new picture after someone claimed it, and that the parent said no to), until it is brought back.
    const had = (x: Given) => isOver(w, x, cal, today) && ((w.state !== 'removed' && w.state !== 'declined') || x.revealedOn !== null);
    const done: Given[] = g.group ? (had(g.group) ? [g.group] : []) : g.claims.filter(had);
    if (!done.length) continue;
    if (g.group && !g.group.revealedOn) latch.groups.push(g.group.wishId);
    for (const c of g.group ? [] : (done as Claim[])) if (!c.revealedOn) latch.claims.push(c.id);
    const last = done.reduce((a, b) => (shownOn(w, b, cal, today) > shownOn(w, a, cal, today) ? b : a));
    over.push({
      wishId: w.id, personId: w.personId, celebrationId: occasionOf(w, countsFrom({ ...last, givenOn: last.givenOn! }), cal).celebrationId, on: shownOn(w, last, cal, today),
      // a claim's co-givers with its giver (slice 5.4): all are thanked, each named as they choose
      givers: g.group ? g.shares.map((x) => ({ giverId: x.giverId, named: x.named === 1 }))
        : (done as Claim[]).flatMap((c) => [{ giverId: c.giverId, named: c.named === 1 }, ...withOf(g, c.id).map((x) => ({ giverId: x.personId, named: x.named === 1 }))]),
      received: g.group ? true : (done as Claim[]).reduce((n, c) => n + c.quantity, 0) >= w.quantity,
      arrivedAt: g.group ? null : (done as Claim[]).map((c) => c.arrivedAt).filter((a): a is string => a !== null).sort().at(-1) ?? null,
    });
  }
  // Latched: from today on its person has it, whatever the dates do later.
  if (latch.claims.length) db.update(t.claim).set({ revealedOn: today }).where(inArray(t.claim.id, latch.claims)).run();
  if (latch.groups.length) db.update(t.groupGift).set({ revealedOn: today }).where(inArray(t.groupGift.wishId, latch.groups)).run();
  over.sort((a, b) => b.on.localeCompare(a.on) || a.wishId.localeCompare(b.wishId));
  return { day: today, over, received: new Set(over.filter((o) => o.received).map((o) => o.wishId)) };
}

const REVEALED = new WeakMap<Db, Revealed>();
/** After any change to gifts, wishes, celebrations or people: rebuilt by whoever made the change (data.ts). */
export function refreshRevealed(db: Db, today: string, zone: string): void {
  REVEALED.set(db, computeRevealed(db, today, zone));
}
/** What the household has received by `today` (rebuilt once a day besides the changes). */
export function revealed(db: Db, today: string, zone: string): Revealed {
  const r = REVEALED.get(db);
  if (r && r.day === today) return r;
  refreshRevealed(db, today, zone);
  return REVEALED.get(db)!;
}

export interface Thanks { wishId: string; celebrationId: string | null; on: string; from: string[] }
/**
 * The thank-yous: the viewer's received gifts (and, for a kid's parent, the kid's: they help write them), naming only
 * the givers who chose it. The others stay hidden for good. Never before the occasion is over.
 */
export function thanksFor(db: Db, viewer: Person, today: string, zone: string): Thanks[] {
  const mine = (personId: string) => {
    if (personId === viewer.id) return true;
    const owner = getPerson(db, personId);
    return Boolean(owner && keepsFor(db, viewer, owner));
  };
  return revealed(db, today, zone).over.filter((o) => mine(o.personId)).slice(0, 100).map((o) => ({
    wishId: o.wishId, celebrationId: o.celebrationId, on: o.on,
    // once each: someone may give a wish both with a claim of their own and with another's (slice 5.4)
    from: [...new Set(o.givers.filter((x) => x.named && x.giverId).map((x) => x.giverId!))],
  }));
}

export interface Gave { wishId: string; celebrationId: string | null; on: string; named: boolean }
/** A giver's own gifts that their person has: where they choose to put their name on each. */
export function gaveBy(db: Db, giverId: string, today: string, zone: string): Gave[] {
  return revealed(db, today, zone).over.flatMap((o) => {
    const me = o.givers.filter((x) => x.giverId === giverId);
    return me.length ? [{ wishId: o.wishId, celebrationId: o.celebrationId, on: o.on, named: me.some((x) => x.named) }] : [];
  }).slice(0, 100);
}

// --- What givers do ---------------------------------------------------------------------------------------------

/**
 * The wish a giver acts on: one they may see (else 404, as for any hidden wish), and theirs to give (else 403). Both
 * are decided from the wish and the caller alone, before anything about gifts is read. `today`: the household's day,
 * so a co-celebrant gives on the wish its celebration's page lists (wishes.ts `canSee`).
 */
function giving(db: Db, me: Person, wishId: string, today?: string): Wish {
  const w = seeWish(db, me, wishId, today);
  // an account still asked whether it is the wish's (kept) person is refused as the person is (slice 4.5)
  if (asThePerson(me, w.personId)) throw new Refused(403, 'own_wish_give');
  if (me.role === 'kid') throw new Refused(403, 'claims_grown_up');
  return w;
}
/** A new claim or group gift only on a listed wish: not on one a kid removed, which its givers still see (slice 1.13). */
const listed = (w: Wish) => {
  if (w.state !== 'listed' || w.removedAt !== null) throw new Refused(409, 'listed_only');
};
const overNow = (db: Db, w: Wish, g: Given, today: string) => isOver(w, g, calendarOf(db), today);
/** Marked given today: the occasion's day as it is now is kept (`keptOccasion`), so the reveal can only move later from here. */
export const givenFields = (db: Db, w: Wish, given: boolean, today: string) =>
  (given ? { givenOn: today, occasionOn: keptOccasion(w, today, calendarOf(db)) } : { givenOn: null, occasionOn: null });
/**
 * A claim marked given today (slice 5.3), as `givenFields`; but once its day (`dueDay`) has passed, with no day of its
 * giver's, for that day ("Yes, given" to "Still giving it?", a parcel said to have arrived late): the occasion kept is
 * that day's, and `countsFrom` reads it so. So it counts for the day it was for, not its person's next celebration (a
 * year off for an any-time wish, or for a yearly one more than LATE_DAYS late), and its person has it from tomorrow, as
 * any gift given late.
 */
function claimGivenFields(db: Db, w: Wish, c: Claim, today: string, zone: string) {
  if (c.giveOn === null) {
    const cal = calendarOf(db);
    const day = dueDay(w, claimedOn(c, today, zone), cal);
    if (day !== null && day < today) return { givenOn: today, occasionOn: keptOccasion(w, day, cal) ?? day };
  }
  return givenFields(db, w, true, today);
}

/** Who gives: someone of the household, or a guest by their link (ADR 0009). */
export type Giver = { personId: string } | { guestId: string };
const giverIs = (who: Giver) => ('personId' in who ? eq(t.claim.giverId, who.personId) : eq(t.claim.guestId, who.guestId));
const isGivers = (c: Pick<Claim, 'giverId' | 'guestId'>, who: Giver) => ('personId' in who ? c.giverId === who.personId : c.guestId !== null && c.guestId === who.guestId);
/** One key per giver across people and guests (`g:<link id>` for a guest), as unrevealedDraws keeps them. */
export const giverKey = (c: Pick<Claim, 'giverId' | 'guestId'>): string | null => c.giverId ?? (c.guestId ? `g:${c.guestId}` : null);

/**
 * The claim a giver acts on: their own, else (a person) the one they give with its giver (slice 5.4), which they mark
 * bought or given, date, say how it goes and that it arrived as its giver does. One of their own comes first: someone
 * may have both, since refusing to add a co-giver who has a claim of their own would tell its giver that they do. Given
 * with more than one giver, the one they were added to first (`added_at`, then the row's id), as view.ts reads it
 * (`sharedClaim`) and `removeWith` steps off (review of 5.4 g48, 3).
 */
function claimOf(db: Db, who: Giver, wishId: string): Claim | undefined {
  const own = db.select().from(t.claim).where(and(eq(t.claim.wishId, wishId), giverIs(who))).get();
  if (own || !('personId' in who)) return own;
  return db.select({ c: t.claim }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
    .where(and(eq(t.claim.wishId, wishId), eq(t.claimWith.personId, who.personId))).orderBy(t.claimWith.addedAt, t.claimWith.id).get()?.c;
}
/**
 * Of a wish's claims (`claims`, with their co-givers `withs`), the one `personId` gives with its giver and acts on when
 * they have none of their own: the one they were added to first, as `claimOf` reads it. `withs` in `giftsOf`'s order.
 */
export function sharedClaim<C extends Pick<Claim, 'id' | 'giverId'>>(claims: readonly C[], withs: readonly Pick<ClaimWith, 'claimId' | 'personId'>[], personId: string): C | undefined {
  for (const x of withs) {
    if (x.personId !== personId) continue;
    const c = claims.find((y) => y.id === x.claimId && y.giverId !== personId);
    if (c) return c;
  }
  return undefined;
}
function myClaim(db: Db, me: Person, wishId: string): Claim | undefined {
  return claimOf(db, { personId: me.id }, wishId);
}
/** The co-giver row of `who` on this claim, when they give it with its giver rather than as its giver. */
function withRow(db: Db, who: Giver, c: Claim): ClaimWith | undefined {
  if (!('personId' in who) || c.giverId === who.personId) return undefined;
  return db.select().from(t.claimWith).where(and(eq(t.claimWith.claimId, c.id), eq(t.claimWith.personId, who.personId))).get();
}
/** A claim's names go when it changes state, its co-givers' with its giver's: each puts theirs on again once it is over. */
const unname = (db: Db, claimId: string) => db.update(t.claimWith).set({ named: 0 }).where(eq(t.claimWith.claimId, claimId)).run();
function myShare(db: Db, me: Pick<Person, 'id'>, wishId: string): Share | undefined {
  return db.select().from(t.share).where(and(eq(t.share.wishId, wishId), eq(t.share.giverId, me.id))).get();
}
function groupOf(db: Db, wishId: string): GroupGift | undefined {
  return db.select().from(t.groupGift).where(eq(t.groupGift.wishId, wishId)).get();
}
function mustGroup(db: Db, wishId: string): GroupGift {
  const g = groupOf(db, wishId);
  if (!g) throw new Refused(404, 'not_group_gift');
  return g;
}
const ts = () => new Date().toISOString();

/** "I'll get this" (or change how many): within what is left, not on a group gift, not once you have given it. */
export function claimWish(db: Db, me: Person, wishId: string, quantity: number, today?: string): Wish {
  return claimFor(db, giving(db, me, wishId, today), { personId: me.id }, quantity);
}
/** The same for any giver, on a wish already checked as theirs to give (giving(), or guests/guests.ts for a guest). */
export function claimFor(db: Db, w: Wish, who: Giver, quantity: number): Wish {
  listed(w);
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    if (groupOf(tx, w.id)) throw new Refused(409, 'group_gift_chip_in');
    const claims = tx.select().from(t.claim).where(eq(t.claim.wishId, w.id)).all();
    const mine = claims.find((c) => isGivers(c, who));
    if (mine?.state === 'given') throw new Refused(409, 'given_already');
    const others = claims.filter((c) => c !== mine).reduce((n, c) => n + c.quantity, 0);
    if (others + quantity > w.quantity) throw new Refused(409, others >= w.quantity ? 'taken' : 'not_that_many_left');
    if (mine) tx.update(t.claim).set({ quantity, updatedAt: ts() }).where(eq(t.claim.id, mine.id)).run();
    else {
      tx.insert(t.claim).values({
        id: ulid(), wishId: w.id, giverId: 'personId' in who ? who.personId : null, guestId: 'guestId' in who ? who.guestId : null,
        quantity, state: 'claimed', createdAt: ts(), updatedAt: ts(),
      }).run();
    }
  });
  return w;
}

/**
 * "I'll get it myself if it's a yes" (slice 5.1c, ADR 0019): of these wishes, each one listed that its suggester holds
 * (`hold_for`) is claimed for them, once, in the transaction that lists it (the yes, or a kid growing up with it
 * waiting), and the hold is cleared either way. Only when they may claim it now, as "I'll get this" checks: they see it
 * as listed, are not its person (nor asked whether they are, `asThePerson`) and are not a kid; and while nothing else
 * holds it (nothing does, on a wish just listed). Otherwise it is listed unclaimed, as any suggestion, and their
 * `suggestion_approved` asks them as before. Its person reads the same either way: claims are never theirs to see.
 */
export function claimHolds(db: Db, wishIds: string[]): void {
  if (!wishIds.length) return;
  const held = db.select().from(t.wish).where(and(inArray(t.wish.id, wishIds), eq(t.wish.state, 'listed'), isNotNull(t.wish.holdFor))).all();
  for (const w of held) {
    db.update(t.wish).set({ holdFor: null }).where(eq(t.wish.id, w.id)).run();
    const p = getPerson(db, w.holdFor!);
    if (!p || p.role === 'kid' || asThePerson(p, w.personId) || w.removedAt !== null || !canSee(db, p, w)) continue;
    if (groupOf(db, w.id) || db.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, w.id)).get()) continue;
    db.insert(t.claim).values({ id: ulid(), wishId: w.id, giverId: p.id, guestId: null, quantity: 1, state: 'claimed', createdAt: ts(), updatedAt: ts() }).run();
  }
}

/** Bought, given (today), or back: a given gift its person has by now stays given. */
export function setClaimState(db: Db, me: Person, wishId: string, state: ClaimState, today: string, zone: string): Wish {
  return setClaimStateFor(db, giving(db, me, wishId, today), { personId: me.id }, state, today, zone);
}
/** Given after its day: on that day (`claimGivenFields`). `zone`: the household's, for the day it was claimed. */
export function setClaimStateFor(db: Db, w: Wish, who: Giver, state: ClaimState, today: string, zone: string): Wish {
  const c = claimOf(db, who, w.id);
  if (!c) throw new Refused(404, 'not_claimed');
  if (c.state === state) return w;
  if (overNow(db, w, c, today)) throw new Refused(409, c.giveOn ? RECEIVED : 'given_and_over');
  // The day it was bought (slice 5.3): kept once given, gone when it is only claimed again. Asked afresh after a change.
  const boughtOn = state === 'bought' ? today : state === 'claimed' ? null : c.boughtOn;
  const dates = state === 'given' ? claimGivenFields(db, w, c, today, zone) : givenFields(db, w, false, today);
  // both in the caller's transaction (data.ts `atomically`)
  db.update(t.claim).set({ state, ...dates, named: 0, boughtOn, askedOn: null, asks: 0, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  unname(db, c.id);
  return w;
}

export function setHow(db: Db, me: Person, wishId: string, how: t.ClaimHow | null, today: string): Wish {
  return setHowFor(db, giving(db, me, wishId, today), { personId: me.id }, how, today);
}
export function setArrived(db: Db, me: Person, wishId: string, yes: boolean, today: string, zone: string): Wish {
  return setArrivedFor(db, giving(db, me, wishId, today), { personId: me.id }, yes, today, zone);
}
/** How it reaches its person (slice 5.3): bring, post, someone brings it, or not said; not once its person has it. */
export function setHowFor(db: Db, w: Wish, who: Giver, how: t.ClaimHow | null, today: string): Wish {
  const c = claimOf(db, who, w.id);
  if (!c) throw new Refused(404, 'not_claimed');
  if (c.how === how) return w;
  if (overNow(db, w, c, today)) throw new Refused(409, c.giveOn ? RECEIVED : 'given_and_over');
  db.update(t.claim).set({ how, arrivedAt: null, askedOn: null, asks: 0, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  return w;
}

/**
 * "It arrived" or "Not yet" from a posted gift's giver (slice 5.3). Arrived: its person has it from the day after its
 * reveal day, or now when that has passed; one not marked given yet is given today, for its day once that has passed
 * (`claimGivenFields`): its person has it from tomorrow. Not yet: an arrival marked by
 * mistake is taken back while its person does not have it; otherwise, while "Did it arrive?" is asked, it is asked
 * again ASK_AGAIN_DAYS later.
 */
export function setArrivedFor(db: Db, w: Wish, who: Giver, yes: boolean, today: string, zone: string): Wish {
  const c = claimOf(db, who, w.id);
  if (!c) throw new Refused(404, 'not_claimed');
  if (c.how !== 'post') throw new Refused(409, 'arrived_posted_only');
  if (overNow(db, w, c, today)) throw new Refused(409, 'given_and_over');
  if (yes) {
    if (c.arrivedAt !== null) return w;
    arrive(db, w, c, today, zone);
  } else if (c.arrivedAt !== null) {
    db.update(t.claim).set({ arrivedAt: null, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  } else if (arrivalAsk(w, c, calendarOf(db), today)) {
    db.update(t.claim).set({ askedOn: today, asks: c.asks + 1 }).where(eq(t.claim.id, c.id)).run();
  }
  return w;
}
/**
 * Marks a posted claim arrived, given today when it was not given yet (no one posts back what has arrived); for its day
 * once that has passed (`claimGivenFields`).
 */
function arrive(db: Db, w: Wish, c: Claim, today: string, zone: string): void {
  const given = c.state === 'given' ? {} : { state: 'given' as const, ...claimGivenFields(db, w, c, today, zone), named: 0 };
  db.update(t.claim).set({ ...given, arrivedAt: ts(), updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  if (c.state !== 'given') unname(db, c.id);
}

/**
 * A keeper of a wish's person (a kid's parent, a kept person's keeper; slice 5.3) says that what was posted to them
 * arrived: every posted claim on the wish bought or given and not marked arrived (`parcelWaits`; one only claimed is not
 * sent yet), but one whose giver is unnamed to the keeper (a draw's: `hidesGiver`), which its giver says arrived: that
 * one waiting would tell the keeper who drew their kid. Refused as any giving is first (the person, a kid), then to
 * anyone else (409 when nothing posted waits, the same when only such a parcel does).
 */
export function markArrived(db: Db, me: Person, wishId: string, today: string, zone: string): Wish {
  const w = giving(db, me, wishId, today);
  const owner = getPerson(db, w.personId);
  if (!owner || !keepsFor(db, me, owner)) throw new Refused(403, 'arrived_keepers');
  const hidden = hidesGiver(db, me, today, zone);
  const g = giftsOf(db, [w.id]).get(w.id) ?? NO_GIFTS;
  const posted = g.claims.filter((c) => parcelWaits(c) && !hidesClaim(hidden, w.personId, c, g.with, me.id));
  if (!posted.length) throw new Refused(409, 'nothing_posted');
  db.transaction((tx) => { for (const c of posted) arrive(asDb(tx), w, c, today, zone); });
  return w;
}

const RECEIVED = 'received_stays' as const;
/** How far ahead a giver may say they give it. */
export const GIVE_AHEAD_DAYS = 366;
/** When its giver gives it (null: not said). Changed or cleared up to and on that day; from the next it is given. */
export function setGiveOn(db: Db, me: Person, wishId: string, giveOn: string | null, today: string): Wish {
  return setGiveOnFor(db, giving(db, me, wishId, today), { personId: me.id }, giveOn, today);
}
export function setGiveOnFor(db: Db, w: Wish, who: Giver, giveOn: string | null, today: string): Wish {
  const c = claimOf(db, who, w.id);
  if (!c) throw new Refused(404, 'not_claimed');
  if (overNow(db, w, c, today)) throw new Refused(409, c.giveOn ? RECEIVED : 'given_and_over');
  if (giveOn !== null && (giveOn < today || giveOn > minusDays(today, -GIVE_AHEAD_DAYS))) throw new Refused(409, 'give_on_range');
  if (c.giveOn === giveOn) return w;
  db.update(t.claim).set({ giveOn, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  return w;
}

export function unclaimWish(db: Db, me: Person, wishId: string, today?: string): void {
  unclaimFor(db, giving(db, me, wishId, today), { personId: me.id }, today);
}
/**
 * "Not me after all". A co-giver steps off (slice 5.4), whatever the claim's state, until its person has it (then the
 * thank-you's givers stay as they were). Its giver lets go of it: one only claimed or bought passes to its first
 * co-giver (`passOn`), who keeps it; with none, it goes. A given one is marked not given first, as before.
 */
export function unclaimFor(db: Db, w: Wish, who: Giver, today?: string): void {
  const c = claimOf(db, who, w.id);
  if (!c) throw new Refused(404, 'not_claimed');
  const mine = withRow(db, who, c);
  if (mine) {
    if (today !== undefined && overNow(db, w, c, today)) throw new Refused(409, RECEIVED);
    db.delete(t.claimWith).where(eq(t.claimWith.id, mine.id)).run();
    return;
  }
  if (c.state === 'given') throw new Refused(409, c.giveOn && c.revealedOn ? RECEIVED : 'given_unmark_first');
  db.transaction((tx) => {
    if (!passOn(asDb(tx), c)) tx.delete(t.claim).where(eq(t.claim.id, c.id)).run();
    // an off-list gift nobody gives any more goes with its claim (slice 5.5)
    dropBareOffList(asDb(tx), [w.id]);
  });
}

/**
 * Off-list gifts with no claim left (slice 5.5): deleted, among `ids`. Its adder letting go ("Not me after all")
 * leaves nothing to give: kept, it would read to the others as something someone brings that nobody does. Their leaving
 * takes the ones not given yet with them (`dropOffListOf`).
 */
export function dropBareOffList(db: Db, ids: string[]): void {
  db.delete(t.wish).where(and(eq(t.wish.state, 'offlist'), inArray(t.wish.id, ids),
    notExists(db.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, t.wish.id))))).run();
}

/**
 * A leaver's off-list gifts not given yet (slice 5.5 review): deleted with their claims as they leave (people.ts
 * `removePerson`). Only its adder may change or remove one (wishes.ts `canEdit`), and its person and their keepers never
 * see it before they have it: kept without its adder, one bought for any time would read to the other grown-ups as
 * something someone brings, and nobody could take it away. One given stays, without a giver, as any given gift does: its
 * person has it, or will on its day, and thanks for it.
 */
export function dropOffListOf(db: Db, giverId: string): void {
  db.delete(t.wish).where(and(eq(t.wish.state, 'offlist'), eq(t.wish.addedBy, giverId),
    notExists(db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, t.wish.id), eq(t.claim.state, 'given')))))).run();
}

/** "I'm bringing something else" (slice 5.5): what it is, the celebration it is for (null: any time) and the day, if said. */
export interface OffListInput { text: string; celebrationId: string | null; giveOn: string | null }
/** At most this many off-list gifts of one grown-up's for one person, not had yet: a suggester's cap (wishes.ts). */
export const MAX_OFF_LIST = 30;

/**
 * "I'm bringing something else" (slice 5.5, ADR 0019): a grown-up says they bring something not on someone's list. One
 * transaction adds a wish in state 'offlist' (what it is, the celebration of theirs it is for, if any) and the caller's
 * claim of one on it, with the day they give it when said (`give_on`, as `setGiveOnFor` checks it). Refused as "I'll get
 * this" refuses (`giving`): someone the caller does not see is someone not in the household (404), their own list and an
 * account asked whether it is the person are 403 `own_wish_give`, a kid 403 `claims_grown_up`. Whom it is seen by is
 * wishes.ts `canSee`'s; nothing is told to anyone, so the person's answers are the same as without it.
 */
export function bringOffList(db: Db, me: Person, personId: string, i: OffListInput, today: string): string {
  const owner = getPerson(db, personId);
  if (!owner || !sees(db, me, owner)) throw new Refused(404, 'no_such_person');
  if (asThePerson(me, owner.id)) throw new Refused(403, 'own_wish_give');
  if (me.role === 'kid') throw new Refused(403, 'claims_grown_up');
  if (i.celebrationId !== null && !isCelebrated(db, i.celebrationId, owner.id)) throw new Refused(400, 'wish_celebration');
  if (i.giveOn !== null && (i.giveOn < today || i.giveOn > minusDays(today, -GIVE_AHEAD_DAYS))) throw new Refused(409, 'give_on_range');
  const open = db.select({ id: t.wish.id }).from(t.wish).where(and(eq(t.wish.personId, owner.id), eq(t.wish.addedBy, me.id), eq(t.wish.state, 'offlist'),
    notExists(db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, t.wish.id), isNotNull(t.claim.revealedOn)))))).all().length;
  if (open >= MAX_OFF_LIST) throw new Refused(409, 'offlist_full');
  const id = ulid(), now = ts();
  db.transaction((tx) => {
    tx.insert(t.wish).values({
      id, personId: owner.id, celebrationId: i.celebrationId, name: i.text.trim(), quantity: 1, position: nextPosition(asDb(tx), owner.id),
      state: 'offlist', addedBy: me.id, createdAt: now, updatedAt: now,
    }).run();
    tx.insert(t.claim).values({ id: ulid(), wishId: id, giverId: me.id, quantity: 1, state: 'claimed', giveOn: i.giveOn, createdAt: now, updatedAt: now }).run();
  });
  return id;
}

/**
 * A claim whose giver lets go of it or leaves (slice 5.4: "Not me after all", a wish they remove, `removePerson`)
 * passes to its first co-giver who has no claim of their own on the wish (one person, one claim a wish): they become
 * its giver, with their own name on it as it was. Returns whether it passed.
 */
export function passOn(db: Db, c: Pick<Claim, 'id' | 'wishId'>): boolean {
  const withs = db.select().from(t.claimWith).where(eq(t.claimWith.claimId, c.id)).orderBy(t.claimWith.addedAt, t.claimWith.id).all();
  const next = withs.find((x) => !db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, c.wishId), eq(t.claim.giverId, x.personId))).get());
  if (!next) return false;
  db.delete(t.claimWith).where(eq(t.claimWith.id, next.id)).run();
  db.update(t.claim).set({ giverId: next.personId, named: next.named, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  return true;
}

/**
 * Whoever takes a wish off a list lets go of their gifts on it (wishes.ts `removeWish`, slice 5.1b): from slice 5.4
 * the claims they give with another step them off, and a claim of theirs others give with passes to the first of them
 * (`passOn`), who keeps it and is told it left the list; one nobody gives with goes, as before.
 */
export function letGoOf(db: Db, wishId: string, personId: string): void {
  db.delete(t.claimWith).where(and(eq(t.claimWith.personId, personId),
    inArray(t.claimWith.claimId, db.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, wishId))))).run();
  const own = db.select().from(t.claim).where(and(eq(t.claim.wishId, wishId), eq(t.claim.giverId, personId))).get();
  if (own && !passOn(db, own)) db.delete(t.claim).where(eq(t.claim.id, own.id)).run();
}

/**
 * Whether `p` may give a claim of `me`'s on `w` with them (slice 5.4, ADR 0019), besides the co-givers `withs` already
 * on it: a grown-up with an account (no kid, nobody kept: no account to act or be thanked with), never the wish's
 * person (or an account still asked whether it is them), who sees its person (ADR 0018 `sees`) and may see the wish,
 * and who sees and is seen by the giver and by everyone already giving it (review of 5.4, 3: the givers of a claim read
 * each other by name, so nobody is shown to someone outside their circles who never agreed to it; `sees` is one way for
 * an admin). Nothing here reads a draw. `read` lets a caller asking for many people at once (view.ts `canAdd`) answer
 * `sees` and the people from what it already read; the answer is the same.
 */
export function mayGiveWith(db: Db, me: Person, w: Wish, p: Person | undefined, withs: readonly Pick<ClaimWith, 'personId'>[], read: GiveWithReads = {}): p is Person {
  const see = read.sees ?? ((a: Person, b: Person) => sees(db, a, b));
  const person = read.person ?? ((id: string) => getPerson(db, id));
  const owner = person(w.personId);
  if (!p || !owner || p.id === me.id || p.role === 'kid' || p.kept === 1 || asThePerson(p, w.personId)) return false;
  if (!see(p, owner) || !canSee(db, p, w)) return false;
  const both = (a: Person | undefined) => a !== undefined && see(a, p) && see(p, a);
  return both(me) && withs.every((x) => x.personId === p.id || both(person(x.personId)));
}
/** What `mayGiveWith` may be told instead of reading it again: whether one person sees another, and someone by id. */
export interface GiveWithReads { sees?: (a: Person, b: Person) => boolean; person?: (id: string) => Person | undefined }

/**
 * Giving together (slice 5.4, ADR 0019): a claim's giver adds a grown-up who gives it with them, up to MAX_WITH. Only
 * its giver adds (403 for a co-giver); not once its person has it, nor on a wish taken off its list. Whoever may not
 * give it with them (`mayGiveWith`) gets the 404 of someone who is not there, whatever the reason, so the refusal tells
 * nothing. Someone with a claim of their own on it may be added (refusing would tell the giver they have one). Nothing
 * here reads a draw: in a live draw the giver is told before whom this names to whom (`Gift.mine.withTells`,
 * `withShows`, `canAdd[].tells`). Returns the new row's id (null when they were on it already): its notice.
 */
export function addWith(db: Db, me: Person, wishId: string, personId: string, today: string): string | null {
  const w = giving(db, me, wishId, today);
  const c = myClaim(db, me, wishId);
  if (!c) throw new Refused(404, 'not_claimed');
  if (c.giverId !== me.id) throw new Refused(403, 'with_giver_adds');
  if (personId === me.id) throw new Refused(409, 'with_yourself');
  const p = getPerson(db, personId);
  const withs = db.select().from(t.claimWith).where(eq(t.claimWith.claimId, c.id)).all();
  if (!mayGiveWith(db, me, w, p, withs)) throw new Refused(404, 'no_such_person');
  listed(w);
  if (overNow(db, w, c, today)) throw new Refused(409, 'given_and_over');
  return db.transaction((tx0) => {
    const tx = asDb(tx0);
    const now = tx.select().from(t.claimWith).where(eq(t.claimWith.claimId, c.id)).all();
    if (now.some((x) => x.personId === p.id)) return null;
    if (now.length >= MAX_WITH) throw new Refused(409, 'with_three');
    const id = ulid();
    tx.insert(t.claimWith).values({ id, claimId: c.id, personId: p.id, named: 0, addedAt: ts(), addedBy: me.id }).run();
    return id;
  });
}

/**
 * A co-giver comes off a claim (slice 5.4): its giver takes anyone off, a co-giver only themselves ("Step off", as
 * "Not me after all" does for them); not once its person has it, when the thank-you's givers stay as they were. One who
 * also has a claim of their own on the wish steps off the one they give with (review of 5.4, 4): their own is the one
 * "Not me after all" lets go of.
 */
export function removeWith(db: Db, me: Person, wishId: string, personId: string, today: string): void {
  const w = giving(db, me, wishId, today);
  const own = myClaim(db, me, wishId);
  const shared = personId === me.id
    ? db.select({ c: t.claim }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
      .where(and(eq(t.claim.wishId, wishId), eq(t.claimWith.personId, me.id))).orderBy(t.claimWith.addedAt, t.claimWith.id).get()?.c
    : undefined;
  const c = shared ?? own;
  if (!c) throw new Refused(404, 'not_claimed');
  if (c.giverId !== me.id && personId !== me.id) throw new Refused(403, 'with_giver_adds');
  const row = db.select().from(t.claimWith).where(and(eq(t.claimWith.claimId, c.id), eq(t.claimWith.personId, personId))).get();
  if (!row) throw new Refused(404, 'not_with');
  if (overNow(db, w, c, today)) throw new Refused(409, RECEIVED);
  db.delete(t.claimWith).where(eq(t.claimWith.id, row.id)).run();
}

/**
 * Whom `giving_with` tells (slice 5.4): the co-giver on that row, while they still give it with its giver and see the
 * wish and its person. Worked out at the tick, as every notice's people are.
 */
export function givingWithTold(db: Db, withId: string): string[] {
  const x = db.select().from(t.claimWith).where(eq(t.claimWith.id, withId)).get();
  const c = x && db.select().from(t.claim).where(eq(t.claim.id, x.claimId)).get();
  const w = c && db.select().from(t.wish).where(eq(t.wish.id, c.wishId)).get();
  const p = x && getPerson(db, x.personId);
  const owner = w && getPerson(db, w.personId);
  return x && c && w && p && owner && c.giverId !== null && sees(db, p, owner) && canSee(db, p, w) ? [p.id] : [];
}

/**
 * An admin releases a wish's imported reservation (a Reserved row of the sheet whose buyer is nobody here, review L1).
 * Refused as any giving is first (the wish's person, kids: before a claim is read), then to anyone but an admin.
 */
export function releaseImported(db: Db, me: Person, wishId: string): Wish {
  const w = giving(db, me, wishId);
  if (me.role !== 'admin') throw new Refused(403, 'imported_admins_release');
  // A given one (the sheet's Given rows, ADR 0005) is the person's once revealed: released, it would come back to their
  // list and leave their thank-yous (Gate re-attack R3). Only a reservation nobody has given yet is released.
  const held = db.select().from(t.claim).where(and(eq(t.claim.wishId, w.id), eq(t.claim.imported, 1))).get();
  if (held && (held.state === 'given' || held.revealedOn !== null)) throw new Refused(409, 'reservation_stays');
  const gone = db.delete(t.claim).where(and(eq(t.claim.wishId, w.id), eq(t.claim.imported, 1))).run().changes;
  if (!gone) throw new Refused(404, 'no_such_reservation');
  db.insert(t.audit).values({ id: ulid(), at: ts(), actorId: me.id, action: 'reservation_released', subjectId: w.id }).run();
  return w;
}

/**
 * Once its person has it, a giver puts their name on what they gave (or takes it off), so they can thank them. On a
 * claimed wish: on every claim of it they give that is over, their own and those they give with its giver (slice 5.4),
 * as `gaveBy` lists the wish for any of them; a co-giver's name on their own row, not the claim's giver's. Refused only
 * when none is over (review of 5.4 g48: a claim of their own still to give, or a first shared one, no longer hides one
 * that is over).
 */
export function setNamed(db: Db, me: Person, wishId: string, named: boolean, today: string): Wish {
  const w = giving(db, me, wishId, today);
  const g = groupOf(db, w.id);
  const set = { named: named ? 1 : 0, updatedAt: ts() };
  if (g) {
    const mine = myShare(db, me, w.id);
    if (!mine || !overNow(db, w, g, today)) throw new Refused(409, 'thanks_after');
    db.update(t.share).set(set).where(eq(t.share.id, mine.id)).run();
    return w;
  }
  const own = db.select().from(t.claim).where(and(eq(t.claim.wishId, w.id), eq(t.claim.giverId, me.id))).all();
  const shared = db.select({ c: t.claim, x: t.claimWith }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
    .where(and(eq(t.claim.wishId, w.id), eq(t.claimWith.personId, me.id))).all().filter((r) => r.c.giverId !== me.id);
  const ownOver = own.filter((c) => overNow(db, w, c, today));
  const sharedOver = shared.filter((r) => overNow(db, w, r.c, today));
  if (!ownOver.length && !sharedOver.length) throw new Refused(409, 'thanks_after');
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    if (ownOver.length) tx.update(t.claim).set(set).where(inArray(t.claim.id, ownOver.map((c) => c.id))).run();
    if (sharedOver.length) tx.update(t.claimWith).set({ named: set.named }).where(inArray(t.claimWith.id, sharedOver.map((r) => r.x.id))).run();
  });
  return w;
}

/**
 * Makes a wish a group gift with a target, in the wish's own currency (the household's for a wish without a price), the
 * gift's for good (ADR 0016); not one somebody has claimed. With `myShareMinor` it chips in at once (slice 1.14: "The
 * gift costs" and "Your share" in one sheet); the share is a share like any other: at most the target, and counted in
 * the day's changes.
 */
export function startGroup(db: Db, me: Person, wishId: string, targetMinor: number, myShareMinor: number | undefined, today: string): Wish {
  const w = giving(db, me, wishId, today);
  listed(w);
  const code = w.priceCurrency ?? stampCurrency(db);
  if (!code) throw new Refused(409, 'no_currency_yet');
  if (myShareMinor !== undefined && myShareMinor > targetMinor) throw new Refused(409, 'over_target');
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    if (groupOf(tx, w.id)) throw new Refused(409, 'group_gift_already');
    if (tx.select({ id: t.claim.id }).from(t.claim).where(eq(t.claim.wishId, w.id)).get()) throw new Refused(409, 'taken');
    tx.insert(t.groupGift).values({ wishId: w.id, organizerId: me.id, targetMinor, currency: code, state: 'open', createdAt: ts(), updatedAt: ts() }).run();
    if (myShareMinor === undefined) return;
    countShareChange(tx, me, w.id, today);
    tx.insert(t.share).values({ id: ulid(), wishId: w.id, giverId: me.id, amountMinor: myShareMinor, createdAt: ts(), updatedAt: ts() }).run();
  });
  return w;
}

/** Whoever started it runs it; if they have left the household, anyone who chipped in. */
export function managesGroup(db: Db, me: Pick<Person, 'id'>, g: GroupGift): boolean {
  if (g.organizerId) return g.organizerId === me.id;
  return Boolean(myShare(db, me, g.wishId));
}

export function editGroup(db: Db, me: Person, wishId: string, patch: { targetMinor?: number; state?: GroupState }, today: string, raised: (sharers: string[]) => void = () => {}): Wish {
  const w = giving(db, me, wishId, today);
  const g = mustGroup(db, w.id);
  if (!managesGroup(db, me, g)) throw new Refused(403, 'group_gift_starter');
  if (patch.targetMinor !== undefined && g.state !== 'open') throw new Refused(409, 'bought_target_stays');
  // Any target until someone chips in: one refused for what is in would let the organizer find the total (Gate surprise
  // L3). Then it only goes up, and only by whoever started it (re-attack R1): moving it to and fro, "enough" flipping,
  // gave the total in a few tries.
  // And at most once a day, each raise told to the sharers (re-attack 2, Q3): raising it a franc at a time until
  // "enough" turned false gave the total in a dozen tries.
  const sharers = db.select({ giverId: t.share.giverId }).from(t.share).where(eq(t.share.wishId, w.id)).all();
  const raising = patch.targetMinor !== undefined && patch.targetMinor !== g.targetMinor && sharers.length > 0;
  if (raising) {
    if (g.organizerId !== me.id || patch.targetMinor! < g.targetMinor) throw new Refused(409, 'target_raise_starter');
    if (g.raisedOn === today) throw new Refused(409, 'target_raised_today');
  }
  const state = patch.state ?? g.state;
  if (state !== g.state && overNow(db, w, g, today)) throw new Refused(409, 'given_and_over');
  const dates = state === g.state ? {} : givenFields(db, w, state === 'given', today);
  db.transaction((tx) => {
    tx.update(t.groupGift).set({ targetMinor: patch.targetMinor ?? g.targetMinor, state, ...dates, ...(raising ? { raisedOn: today } : {}), updatedAt: ts() }).where(eq(t.groupGift.wishId, w.id)).run();
    if (raising) raised(sharers.map((x) => x.giverId).filter((id): id is string => id !== null && id !== me.id));
    if (state !== g.state) tx.update(t.share).set({ named: 0 }).where(eq(t.share.wishId, w.id)).run();
  });
  return w;
}

/** Back to a plain wish, while nobody else has chipped in. */
export function endGroup(db: Db, me: Person, wishId: string): void {
  const w = giving(db, me, wishId);
  const g = mustGroup(db, w.id);
  if (!managesGroup(db, me, g)) throw new Refused(403, 'group_gift_starter');
  const shares = db.select().from(t.share).where(eq(t.share.wishId, w.id)).all();
  if (shares.some((s) => s.giverId !== me.id)) throw new Refused(409, 'shares_back_first');
  db.delete(t.groupGift).where(eq(t.groupGift.wishId, w.id)).run();
}

/**
 * How many times a day one giver chips in, changes or takes back their share of one gift (Gate re-attack R1): searching
 * their own share for the point where "enough" flips found the others' amount in 14 tries; at 3 a day that takes
 * weeks, by which time the gift is bought. Accepted as a slow oracle (ADR 0003).
 */
export const SHARE_CHANGES_A_DAY = 3;
function countShareChange(db: Db, me: Person, wishId: string, today: string): void {
  const row = db.select().from(t.shareChange).where(and(eq(t.shareChange.wishId, wishId), eq(t.shareChange.giverId, me.id))).get();
  const changes = row && row.day === today ? row.changes : 0;
  if (changes >= SHARE_CHANGES_A_DAY) throw new Refused(409, 'share_changes_today');
  db.insert(t.shareChange).values({ wishId, giverId: me.id, day: today, changes: changes + 1 })
    .onConflictDoUpdate({ target: [t.shareChange.wishId, t.shareChange.giverId], set: { day: today, changes: changes + 1 } }).run();
}

/** Chips in (or changes your share) while the group gift is open, up to its target all together. */
export function chipIn(db: Db, me: Person, wishId: string, amountMinor: number, today: string): Wish {
  const w = giving(db, me, wishId, today);
  const g = mustGroup(db, w.id);
  if (g.state !== 'open') throw new Refused(409, 'bought_shares_stay');
  // A share alone within the target; the shares together may go past it ("enough"): a refusal for what others put in
  // would let a giver find their amounts (Gate surprise L3).
  if (amountMinor > g.targetMinor) throw new Refused(409, 'over_target');
  const mine = myShare(db, me, w.id);
  // A wish a kid removed takes no new share (slice 1.13); one already in may still change.
  if (!mine && w.removedAt !== null) throw new Refused(409, 'listed_only');
  if (mine?.amountMinor === amountMinor) return w;
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    countShareChange(tx, me, w.id, today);
    if (mine) tx.update(t.share).set({ amountMinor, updatedAt: ts() }).where(eq(t.share.id, mine.id)).run();
    else tx.insert(t.share).values({ id: ulid(), wishId: w.id, giverId: me.id, amountMinor, createdAt: ts(), updatedAt: ts() }).run();
  });
  return w;
}

export function withdrawShare(db: Db, me: Person, wishId: string, today: string): void {
  const w = giving(db, me, wishId, today);
  const g = mustGroup(db, w.id);
  if (g.state !== 'open') throw new Refused(409, 'bought_shares_stay');
  const mine = myShare(db, me, w.id);
  if (!mine) throw new Refused(404, 'not_chipped_in');
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    countShareChange(tx, me, w.id, today);
    tx.delete(t.share).where(eq(t.share.id, mine.id)).run();
  });
}
