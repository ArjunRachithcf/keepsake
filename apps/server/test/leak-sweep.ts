// The leak sweep (ADR 0018, slice 4.1a; docs/security.md, "Someone in another circle"): a household of two circles
// that share nobody, and every GET of contracts/openapi.yaml as each member of one, and as a guest of each, looking for
// any id or name of the other. A URL that names something of the other circle (a person, a celebration, a wish) must
// answer exactly as for one that does not exist. Two people who share only a yearly celebration (the lantern festival,
// not a birthday) may read each other's wishes for it on its page, inside its window (60 days before to 7 after), and
// nothing else of each other, inside or outside it (the co-celebrant grant; so may the book swap's people, a one-off).
// Whoever has a gift on a wish of the other side keeps seeing that wish (a promise never vanishes: Uma's share of Sam's
// pan). A home's parcel note reaches nobody here.
//
// Names are not all: a count or a sum can tell of someone too (a draw's total, what a group gift has raised). So each
// answer to a viewer of circle A is also compared with the same answer in a twin household where circle B never was
// (`twoCircles('A')`): any difference, outside the co-celebrant grant, is a leak, reported by where in the answer it is.
// A draw and a group gift that people of both circles are in make sure there is something to count.
//
// The sweep runs from 4.1a on: `sweep` reports what leaks, and the test held that to a list that 4.1b and 4.1c
// shortened; since 4.1c it is empty (test/leak-sweep.test.ts). From 4.1b the view layer reads circles. Fictional names only.
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { hashToken } from '../src/auth/tokens';
import { today } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { seeded } from './answers';
import { CALENDAR_TOKEN, GUEST_TOKEN, isPublic, jpeg, ops, ORIGIN, sessionCookie, standalone } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
const PAST = '2026-01-01T07:00:00.000Z';

/** Circle A: the tests' household (`seeded`), a home with a parcel note. Alex, its admin, sees everyone and is not swept. */
export const A = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone'];
/** Circle B: Quinn, Uma and Kai (a kid; Quinn is his parent), kin who share no circle with anyone of A. */
export const B = ['p_quinn', 'p_uma', 'p_kai'];
export const ADMIN = 'p_alex';
/** The guests: Sam's (A, `seeded`'s Ada) and Quinn's (B, made by Uma). */
export const GUESTS = { gA: { link: 'l_sam', token: GUEST_TOKEN }, gB: { link: 'l_quinn', token: 'Q'.repeat(43) } } as const;
/** Uma's calendar link (Sam's is `seeded`'s CALENDAR_TOKEN). */
const UMA_CALENDAR = 'U'.repeat(43);
/** The yearly celebration that is not a birthday and is all Robin (A) and Quinn (B) share: 30 December. */
export const LANTERN = 'c_lantern';
/**
 * Never seeded, logged or sent (ADR 0018): the one answer that carries it is the household's (`parcels`, slice 4.1c), to
 * the grown-ups of circle A, the home it is for (`READS_PARCELS`); no other answer, viewer or guest gets it.
 */
export const PARCEL_NOTE = 'PARCEL-NOTE-of-the-household';
/** The grown-ups who share a circle with someone of circle A's home (its own grown-ups; Alex, its admin, is not swept). */
export const READS_PARCELS = ['p_sam', 'p_robin', 'p_gone'];
export const CIRCLE_A = 'ci_household';
export const CIRCLE_B = 'ci_abroad';

/** The book swap: a one-off with a draw that Sam and Robin (A) and Uma (B) are in. */
export const SWAP = 'c_swap';
/**
 * Kai's birthday (27 December, named by hand): Robin (A) is one of its people, as data from before circles can have it.
 * A birthday is seen only through whose it is, so it is circle B's: nothing of it reaches A, though Robin is in it, not
 * even the end of Robin's share link (on the sweep's day inside the lantern festival's window, it is one of Robin's
 * next 30 days).
 */
export const KAI_BIRTHDAY = 'c_bk';

/**
 * `seeded` (circle A, with money, draws, links, questions, ideas, pictures) plus circle B with something in each place
 * a person shows: wishes in every live state (one for the lantern festival, one with a picture, one claimed by Uma, a
 * kid's waiting for Quinn, a suggestion), Uma's birthday, a one-off of theirs, a guest link and its guest, a question,
 * an idea, a "Remind me", a calendar link and a kid's notes for Quinn (Kai's, and one of Mia's from before the circles); and what both circles are in: the lantern festival (Robin and Quinn),
 * the book swap and its draw (Sam, Robin, Uma), Uma's share of Sam's pan (a group gift) and Kai's birthday, which is
 * B's though Robin is one of its people. Then the circles: the one the migration made is emptied.
 *
 * `only: 'A'` is the twin where circle B never was: the same household, its things and circle A, and nothing of B (the
 * lantern festival is Robin's alone, the swap Sam's and Robin's, the pan's group gift without Uma's share).
 */
export function twoCircles(only?: 'A'): Db {
  const db = seeded();
  db.insert(t.celebration).values({ id: SWAP, name: 'Book swap', date: '2027-01-10', poster: 'gold', recurrence: 'none', hostId: 'p_sam', createdAt: NOW }).run();
  db.insert(t.draw).values({ id: 'd_swap', celebrationId: SWAP, year: 2027, rulesVersion: 1, createdBy: 'p_sam', createdAt: NOW, updatedAt: NOW }).run();
  const swap = (personId: string) => {
    db.insert(t.celebrationPerson).values({ celebrationId: SWAP, personId }).run();
    db.insert(t.drawParticipant).values({ id: `dp_swap_${personId}`, drawId: 'd_swap', kind: 'person', personId, createdAt: NOW }).run();
  };
  swap('p_sam'); swap('p_robin');
  db.insert(t.celebration).values({ id: LANTERN, name: 'Lantern festival', date: '2024-12-30', poster: 'night', recurrence: 'yearly', hostId: ADMIN, createdAt: NOW }).run();
  db.insert(t.celebrationPerson).values({ celebrationId: LANTERN, personId: 'p_robin' }).run();
  db.insert(t.wish).values({ id: 'w_robin_lantern', personId: 'p_robin', name: 'A lantern kit', state: 'listed', position: 7, addedBy: 'p_robin', createdAt: NOW, updatedAt: NOW, celebrationId: LANTERN }).run();
  db.delete(t.circleMember).run();
  db.insert(t.circle).values({ id: CIRCLE_A, name: 'Household', kind: 'home', place: 'Lakeside', parcelNote: PARCEL_NOTE, createdAt: NOW }).run();
  db.insert(t.circleMember).values(A.map((personId) => ({ circleId: CIRCLE_A, personId }))).run();
  if (only) return db;
  db.insert(t.person).values([
    { id: 'p_quinn', name: 'Quinn', role: 'adult', createdAt: NOW },
    { id: 'p_uma', name: 'Uma', role: 'adult', createdAt: NOW },
    { id: 'p_kai', name: 'Kai', role: 'kid', createdAt: NOW },
  ]).run();
  db.insert(t.manager).values({ kidId: 'p_kai', managerId: 'p_quinn' }).run();
  db.insert(t.celebration).values([
    { id: 'c_bu', name: 'Uma’s birthday', date: '1990-05-20', poster: 'berry', recurrence: 'yearly', hostId: 'p_quinn', createdAt: NOW, birthdayOf: 'p_uma', birthYear: 1990 },
    { id: 'c_qhouse', name: 'Housewarming', date: '2026-12-20', poster: 'gold', recurrence: 'none', hostId: 'p_quinn', createdAt: NOW },
    { id: KAI_BIRTHDAY, name: 'Kai turns nine', date: '2017-12-27', poster: 'berry', recurrence: 'yearly', hostId: 'p_quinn', createdAt: NOW, birthdayOf: 'p_kai', birthYear: 2017 },
  ]).run();
  db.insert(t.celebrationPerson).values([[LANTERN, 'p_quinn'], ['c_bu', 'p_uma'], ['c_qhouse', 'p_quinn'], ['c_qhouse', 'p_uma'], ['c_qhouse', 'p_kai'],
    [KAI_BIRTHDAY, 'p_kai'], [KAI_BIRTHDAY, 'p_robin']]
    .map(([celebrationId, personId]) => ({ celebrationId: celebrationId!, personId: personId! }))).run();
  const w = (id: string, personId: string, name: string, state: 'listed' | 'awaiting_parent' | 'suggested', o: Partial<typeof t.wish.$inferInsert> = {}) =>
    ({ id, personId, name, state, position: 0, addedBy: personId, createdAt: NOW, updatedAt: NOW, celebrationId: null, ...o });
  db.insert(t.wish).values([
    w('w_quinn_lantern', 'p_quinn', 'A paper lantern', 'listed', { celebrationId: LANTERN }),
    w('w_quinn_drum', 'p_quinn', 'A djembe drum', 'listed', { position: 1, priceMinor: 9000, priceCurrency: 'CHF' }),
    w('w_uma_atlas', 'p_uma', 'A world atlas', 'listed', { celebrationId: 'c_bu' }),
    w('w_kai_yoyo', 'p_kai', 'A wooden yo-yo', 'awaiting_parent', { celebrationId: 'c_qhouse' }),
    w('w_sug_for_quinn', 'p_quinn', 'A tin whistle', 'suggested', { addedBy: 'p_uma', position: 2 }),
  ]).run();
  db.insert(t.wishPicture).values({ wishId: 'w_quinn_drum', jpeg: jpeg() }).run();
  db.update(t.wish).set({ pictureId: 'pic_w_quinn_drum' }).where(eq(t.wish.id, 'w_quinn_drum')).run();
  db.insert(t.claim).values({ id: 'cl_drum', wishId: 'w_quinn_drum', giverId: 'p_uma', quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW }).run();
  // Off-list gifts (slice 5.5): Uma brings Quinn something not on his list, and Kai another; seen by circle B's grown-ups
  // but its person, and by nobody of circle A
  db.insert(t.wish).values([
    { id: 'w_off_quinn', personId: 'p_quinn', name: 'A drum bag', state: 'offlist', position: 3, addedBy: 'p_uma', createdAt: NOW, updatedAt: NOW, celebrationId: LANTERN },
    { id: 'w_off_kai', personId: 'p_kai', name: 'A kite', state: 'offlist', position: 1, addedBy: 'p_uma', createdAt: NOW, updatedAt: NOW, celebrationId: 'c_qhouse' },
  ]).run();
  db.insert(t.claim).values([
    { id: 'cl_off_quinn', wishId: 'w_off_quinn', giverId: 'p_uma', quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW },
    { id: 'cl_off_kai', wishId: 'w_off_kai', giverId: 'p_uma', quantity: 1, state: 'bought', createdAt: NOW, updatedAt: NOW },
  ]).run();
  // A gift Uma gave Kai last Christmas, and Kai's thank-you for it with a drawing (slice 5.7): so a thank-you's picture
  // is swept across circles as one that is there, not only as a 404 (5.7 review, finding 5).
  db.insert(t.wish).values(w('w_kai_crayons', 'p_kai', 'A box of crayons', 'listed', { position: 2 })).run();
  db.insert(t.claim).values({ id: 'cl_kai_crayons', wishId: 'w_kai_crayons', giverId: 'p_uma', quantity: 1, state: 'given', givenOn: '2025-12-24', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(t.thankYou).values({ id: 'ty_kai', wishId: 'w_kai_crayons', writtenBy: 'p_kai', text: 'Thank you for the crayons', day: '2026-01-03' }).run();
  db.insert(t.thankYouPicture).values({ thankYouId: 'ty_kai', id: 'tp_kai', jpeg: jpeg() }).run();
  db.insert(t.guestLink).values({ id: 'l_quinn', kind: 'share', personId: 'p_quinn', label: 'Neighbour', guestName: 'Ines', tokenHash: hashToken(GUESTS.gB.token), createdBy: 'p_uma', approvedAt: NOW, createdAt: NOW }).run();
  db.insert(t.question).values({ id: 'q_uma', personId: 'p_quinn', askerId: 'p_uma', text: 'Which drum skin?', askedAt: PAST, deliverAt: PAST, state: 'open' }).run();
  db.insert(t.idea).values({ id: 'i_uma', personId: 'p_quinn', authorId: 'p_uma', text: 'Drum sticks', createdAt: NOW }).run();
  db.insert(t.reminder).values({ personId: 'p_uma', aboutId: 'p_quinn', days: 30 }).run();
  // A kid's notes (slice 4.6c): Kai's for Quinn, and Mia's for Quinn from before the circles (written while Mia still
  // saw him), which Mia's own page and her parent Sam must not name now.
  db.insert(t.kidGift).values([
    { id: 'kg_kai', kidId: 'p_kai', forId: 'p_quinn', text: 'A painted stone', createdAt: NOW },
    { id: 'kg_mia_quinn', kidId: 'p_mia', forId: 'p_quinn', text: 'A friendship bracelet', createdAt: NOW },
  ]).run();
  db.insert(t.calendarFeed).values({ personId: 'p_uma', tokenHash: hashToken(UMA_CALENDAR), celebrations: 1, birthdays: 1, giftDays: 1, createdAt: NOW }).run();
  swap('p_uma');
  db.insert(t.share).values({ id: 's_uma', wishId: 'w_sam_pan', giverId: 'p_uma', amountMinor: 1500, createdAt: NOW, updatedAt: NOW }).run();
  // The circles: A a home with where parcels go, B kin; the circle the migration made holds nobody (it holds whoever
  // came before it; these people came after).
  db.insert(t.circle).values({ id: CIRCLE_B, name: 'Relatives abroad', kind: 'kin', createdAt: NOW }).run();
  db.insert(t.circleMember).values(B.map((personId) => ({ circleId: CIRCLE_B, personId }))).run();
  // The tests' households have new people join the circle that takes them (helpers.ts `joinsCircles`): not here.
  db.delete(t.circleMember).where(eq(t.circleMember.circleId, t.FAMILY_CIRCLE)).run();
  return db;
}

/** What a found id or name is of. */
export type Kind = 'person' | 'wish' | 'celebration' | 'link' | 'question' | 'idea' | 'kid gift' | 'thank-you' | 'circle' | 'parcel note';

/**
 * What only one side has: its people, every wish, celebration, link, question and idea of theirs alone, every kid's
 * note for one of them (whoever wrote it), every thank-you for a wish of theirs (its words and its picture's id), its circle.
 */
function sideOf(db: Db, people: string[], circle: string) {
  const mine = new Set(people);
  const ids = new Set<string>(people);
  /** Every id and name to look for, with what it is of. */
  const of = new Map<string, Kind>([[circle, 'circle']]);
  const add = (kind: Kind, id: string | null, ...names: (string | null)[]) => {
    if (id) { ids.add(id); of.set(id, kind); }
    for (const n of names) if (n) of.set(n, kind);
  };
  for (const p of db.select().from(t.person).all()) if (mine.has(p.id)) add('person', p.id, p.name);
  for (const x of db.select().from(t.wish).all()) if (mine.has(x.personId)) add('wish', x.id, x.name);
  const together = new Map<string, string[]>();
  for (const r of db.select().from(t.celebrationPerson).all()) together.set(r.celebrationId, [...(together.get(r.celebrationId) ?? []), r.personId]);
  for (const c of db.select().from(t.celebration).all()) {
    // A birthday is whose it is (celebrations/seen.ts): whoever else is in it or hosts it says nothing of whose side it is.
    const its = c.birthdayOf ? [c.birthdayOf] : [...(together.get(c.id) ?? []), ...(c.hostId ? [c.hostId] : [])];
    if (its.length && its.every((p) => mine.has(p))) add('celebration', c.id, c.name);
  }
  for (const l of db.select().from(t.guestLink).all()) if (l.personId && mine.has(l.personId)) add('link', l.id, l.label, l.guestName);
  for (const q of db.select().from(t.question).all()) if (mine.has(q.personId)) add('question', q.id, q.text);
  for (const i of db.select().from(t.idea).all()) if (mine.has(i.personId)) add('idea', i.id, i.text);
  for (const g of db.select().from(t.kidGift).all()) if (mine.has(g.forId)) add('kid gift', g.id, g.text);
  const pictures = new Map(db.select().from(t.thankYouPicture).all().map((x) => [x.thankYouId, x.id]));
  for (const x of db.select().from(t.thankYou).all()) {
    const wish = db.select({ personId: t.wish.personId }).from(t.wish).where(eq(t.wish.id, x.wishId)).get();
    if (wish && mine.has(wish.personId)) add('thank-you', x.id, x.text, pictures.get(x.id) ?? null);
  }
  const c = db.select().from(t.circle).where(eq(t.circle.id, circle)).get()!;
  add('circle', null, c.name, c.place);
  return { ids, of };
}
type Side = ReturnType<typeof sideOf>;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The other side's ids and names found in an answer, as whole words, and the parcel note wherever it is. */
function found(body: string, other: Side): string[] {
  return [...other.of.keys(), PARCEL_NOTE].filter((x) => new RegExp(`(?<![\\w-])${escape(x)}(?![\\w-])`, 'u').test(body));
}

/**
 * What a viewer of one side may read of the other in one answer (ADR 0018), from the household itself:
 * - the co-celebrant grant: on the page of a celebration that is not a birthday, inside its window (the lantern
 *   festival's and the book swap's: the clock is inside both or neither), its people of the other side, and their
 *   wishes for it (not an any-time wish): Robin and Quinn each other and each other's lantern wish, Sam and Robin Uma,
 *   and Uma them;
 * - that grant reaches each such wish's own picture too (inside the window: the page shows it);
 * - a promise never vanishes: a wish of the other side the viewer has a gift on, wherever they read it (Uma's share
 *   of Sam's pan: its picture), which is no "made-up id" either (`promised`).
 */
function allowed(db: Db, viewer: string, url: string, inside: boolean, other: Side): { ok: Set<string>; co: boolean } {
  const ok = new Set<string>();
  // Where parcels go: in the household's answer, to a grown-up of the home it is for (slice 4.1c), and nowhere else.
  if (url === '/api/household' && READS_PARCELS.includes(viewer)) ok.add(PARCEL_NOTE);
  for (const w of promised(db, viewer)) if (other.ids.has(w.id)) { ok.add(w.id); ok.add(w.name); }
  // The wish a co-celebrant's page lists is that wish's own too: its picture (and a claim on it, not a GET).
  const pic = /^\/api\/wishes\/([^/?]+)\/picture$/.exec(url);
  const shared = inside && pic ? db.select().from(t.wish).where(eq(t.wish.id, pic[1]!)).get() : undefined;
  if (shared && shared.state === 'listed' && shared.celebrationId && other.ids.has(shared.id)) {
    const sc = db.select().from(t.celebration).where(eq(t.celebration.id, shared.celebrationId)).get();
    const people = db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, shared.celebrationId)).all().map((r) => r.personId);
    if (sc && !sc.birthdayOf && people.includes(viewer) && people.includes(shared.personId)) { ok.add(shared.id); ok.add(shared.name); }
  }
  const m = /^\/api\/celebrations\/([^/?]+)$/.exec(url);
  const c = inside && m ? db.select().from(t.celebration).where(eq(t.celebration.id, m[1]!)).get() : undefined;
  const its = c && !c.birthdayOf ? db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, c.id)).all().map((r) => r.personId) : [];
  const co = its.includes(viewer) && its.some((p) => other.ids.has(p));
  if (!co) return { ok, co };
  for (const p of db.select().from(t.person).all()) if (its.includes(p.id) && other.ids.has(p.id)) { ok.add(p.id); ok.add(p.name); }
  for (const w of db.select().from(t.wish).where(eq(t.wish.celebrationId, c!.id)).all()) if (other.ids.has(w.personId) && w.state === 'listed') { ok.add(w.id); ok.add(w.name); }
  return { ok, co };
}

/** The wishes a viewer has a gift on: their claim, their share, or the group gift they started. */
function promised(db: Db, viewer: string): { id: string; name: string }[] {
  const ids = new Set([
    ...db.select({ id: t.claim.wishId }).from(t.claim).where(eq(t.claim.giverId, viewer)).all(),
    ...db.select({ id: t.share.wishId }).from(t.share).where(eq(t.share.giverId, viewer)).all(),
    ...db.select({ id: t.groupGift.wishId }).from(t.groupGift).where(eq(t.groupGift.organizerId, viewer)).all(),
  ].map((r) => r.id));
  return db.select({ id: t.wish.id, name: t.wish.name }).from(t.wish).all().filter((w) => ids.has(w.id));
}

/**
 * One leak: who read what, where. `what` is one thing: `names: <kind>` (`detail`: the id or name found), `answers unlike
 * a made-up id`, or `differs at <where in the answer>` (from the twin without circle B; array positions written `[]`).
 */
export interface Leak { op: string; viewer: string; url: string; what: string; detail: string }

/** A celebration of each side's own, for `?for=`. */
const OWN = { A: 'c_xmas', B: 'c_qhouse' } as const;
/** A made-up id per path parameter, for "answers as for one that does not exist". */
const NOBODY: Record<string, string> = { personId: 'p_nobody', celebrationId: 'c_nobody', wishId: 'w_nobody' };

/** Ids made at random as the app runs (notices, sessions): the same in an answer and its twin's once written so. */
const ULIDS = /\b[0-9A-HJKMNP-TV-Z]{26}\b/g;
/** Where two JSON values differ: a path per difference, `[]` for any array position; an array of another length, once. */
export function differences(a: unknown, b: unknown, at = ''): string[] {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`${at}[] (length)`];
    return [...new Set(a.flatMap((x, i) => differences(x, b[i], `${at}[]`)))];
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = a as Record<string, unknown>;
    const kb = b as Record<string, unknown>;
    return [...new Set([...new Set([...Object.keys(ka), ...Object.keys(kb)])].flatMap((k) => differences(ka[k], kb[k], `${at}.${k}`)))];
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [at || '(answer)'];
}
/** Where an answer differs from its twin's (status, then body: as JSON when both are, else whole). */
function unlike(r: { statusCode: number; body: string }, twin: { statusCode: number; body: string }): string[] {
  if (r.statusCode !== twin.statusCode) return [`(status ${r.statusCode}, the twin's ${twin.statusCode})`];
  const a = r.body.replace(ULIDS, '<ulid>');
  const b = twin.body.replace(ULIDS, '<ulid>');
  if (a === b) return [];
  try { return differences(JSON.parse(a), JSON.parse(b)); } catch { return ['(body)']; }
}

type Viewer = { who: string; side: 'A' | 'B'; headers: Record<string, string>; guest: boolean };
/** Every member of A and of B (or of A only) but the admin, and each guest, signed in to `db`. */
function viewersOf(db: Db, only?: 'A'): Viewer[] {
  const all: Viewer[] = [
    ...A.filter((p) => p !== ADMIN).map((p) => ({ who: p, side: 'A' as const, headers: { cookie: sessionCookie(db, p) }, guest: false })),
    ...(only ? [] : B).map((p) => ({ who: p, side: 'B' as const, headers: { cookie: sessionCookie(db, p) }, guest: false })),
    ...(only ? ['gA'] as const : ['gA', 'gB'] as const).map((g) => ({
      who: g, side: g === 'gA' ? 'A' as const : 'B' as const, guest: true,
      headers: { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUESTS[g].token, today('UTC')).device}`, 'x-keepsake-link': GUESTS[g].link },
    })),
  ];
  return only ? all.filter((v) => v.side === only) : all;
}

async function started(db: Db) {
  const built = await buildApp(standalone(), db, {});
  await built.app.ready();
  built.morning(new Date());
  await built.pusher.idle();
  return built;
}

/**
 * Every GET as every member of A and of B but the admin, and as each guest, at the moment the clock says (`inside`:
 * whether it is inside the lantern festival's window). `twin` (`twoCircles('A')`): each answer to a viewer of A, but
 * one naming something of B's (which must answer as for nothing at all), must be the twin's. Returns every leak found.
 */
export async function sweep(db: Db, inside: boolean, twin: Db): Promise<Leak[]> {
  const built = await started(db);
  const builtTwin = await started(twin);
  try {
    const sides = { A: sideOf(db, A, CIRCLE_A), B: sideOf(db, B, CIRCLE_B) };
    const values: Record<string, string[]> = {
      personId: db.select({ id: t.person.id }).from(t.person).all().map((r) => r.id),
      celebrationId: db.select({ id: t.celebration.id }).from(t.celebration).all().map((r) => r.id),
      wishId: db.select({ id: t.wish.id }).from(t.wish).all().map((r) => r.id),
    };
    const tokens = { A: [CALENDAR_TOKEN], B: [UMA_CALENDAR] };
    const twins = new Map(viewersOf(twin, 'A').map((v) => [v.who, v.headers]));
    const leaks: Leak[] = [];
    for (const v of viewersOf(db)) {
      const other = v.side === 'A' ? sides.B : sides.A;
      const get = (url: string) => built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...v.headers } });
      const twinHeaders = twins.get(v.who);
      for (const o of ops.filter((x) => x.method === 'GET')) {
        // A signed-in viewer reads every route of the signed-in, a guest every guest route; both the public ones.
        const guestRoute = o.path === '/guest' || o.path.startsWith('/guest/');
        if (!isPublic(o) && guestRoute !== v.guest) continue;
        // Every value of each path parameter (and one that does not exist); `for` with each celebration too.
        let urls: { url: string; names: string | null; nobody: string | null }[] = [{ url: '/api' + o.path, names: null, nobody: null }];
        for (const p of o.params.filter((x) => x.in === 'path')) {
          const list = p.name === 'token' ? tokens[v.side] : values[p.name] ?? [];
          urls = urls.flatMap((u) => [
            ...list.map((x) => ({ url: u.url.replace(`{${p.name}}`, encodeURIComponent(x)), names: other.ids.has(x) ? x : u.names, nobody: other.ids.has(x) ? u.url.replace(`{${p.name}}`, NOBODY[p.name]!) : u.nobody })),
            ...(NOBODY[p.name] ? [{ url: u.url.replace(`{${p.name}}`, NOBODY[p.name]!), names: u.names, nobody: null }] : []),
          ]);
        }
        // `for` (a celebration): each of the other side's, the shared lantern festival and one of the viewer's own side;
        // not on a URL that already names something of the other side's, which must answer as for nothing at all.
        const fors = values.celebrationId!.filter((c) => other.ids.has(c) || c === LANTERN || c === OWN[v.side]);
        if (o.params.some((p) => p.name === 'for')) urls = urls.flatMap((u) => [u, ...(u.names ? [] : fors).map((c) => ({ ...u, url: `${u.url}?for=${c}`, names: other.ids.has(c) ? c : null, nobody: other.ids.has(c) ? `${u.url}?for=c_nobody` : null }))]);
        for (const u of urls) {
          const r = await get(u.url);
          const { ok, co } = allowed(db, v.who, u.url, inside, other);
          const leak = (what: string, detail = '') => leaks.push({ op: o.op.operationId, viewer: v.who, url: u.url, what, detail });
          for (const x of found(r.body, other)) if (!ok.has(x)) leak(`names: ${x === PARCEL_NOTE ? 'parcel note' : other.of.get(x)}`, x);
          if (u.names && u.nobody && !ok.has(u.names)) {
            const missing = await get(u.nobody);
            if (r.statusCode !== missing.statusCode || r.body !== missing.body) leak('answers unlike a made-up id');
          }
          // The twin where B never was: the same answer, but where the co-celebrant grant lets B in.
          if (twinHeaders && !u.names && !co) {
            const t2 = await builtTwin.app.inject({ method: 'GET', url: u.url, headers: { origin: ORIGIN, ...twinHeaders } });
            for (const where of unlike(r, t2)) leak(`differs at ${where}`);
          }
        }
      }
    }
    return leaks;
  } finally {
    await built.app.close();
    await builtTwin.app.close();
  }
}
