// The leak sweep (ADR 0018, slice 4.1a; docs/security.md, "Someone in another circle"): a household of two circles
// that share nobody, and every GET of contracts/openapi.yaml as each member of one, and as a guest of each, looking for
// any id or name of the other. A URL that names something of the other circle (a person, a celebration, a wish) must
// answer exactly as for one that does not exist. Two people who share only a yearly celebration (the lantern festival,
// not a birthday) may read each other's wishes for it on its page, inside its window (60 days before to 7 after), and
// nothing else of each other, inside or outside it (the co-celebrant grant). A home's parcel note reaches nobody here.
//
// The sweep runs from 4.1a on, before anything reads a circle: `sweep` reports what leaks, and the test holds that to a
// list that only 4.1b and 4.1c shorten, until it is empty (test/leak-sweep.test.ts). Fictional names only.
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
/** Never seeded, logged or sent (ADR 0018): no answer to anyone carries it. */
export const PARCEL_NOTE = 'PARCEL-NOTE-of-the-household';
export const CIRCLE_A = 'ci_household';
export const CIRCLE_B = 'ci_abroad';

/**
 * `seeded` (circle A, with money, draws, links, questions, ideas, pictures) plus circle B with something in each place
 * a person shows: wishes in every live state (one for the lantern festival, one with a picture, one claimed by Uma, a
 * kid's waiting for Quinn, a suggestion), Uma's birthday, a one-off of theirs, a guest link and its guest, a question,
 * an idea, a "Remind me" and a calendar link. Then the circles: the one the migration made is emptied.
 */
export function twoCircles(): Db {
  const db = seeded();
  db.insert(t.person).values([
    { id: 'p_quinn', name: 'Quinn', role: 'adult', createdAt: NOW },
    { id: 'p_uma', name: 'Uma', role: 'adult', createdAt: NOW },
    { id: 'p_kai', name: 'Kai', role: 'kid', createdAt: NOW },
  ]).run();
  db.insert(t.manager).values({ kidId: 'p_kai', managerId: 'p_quinn' }).run();
  db.insert(t.celebration).values([
    { id: LANTERN, name: 'Lantern festival', date: '2024-12-30', poster: 'night', recurrence: 'yearly', hostId: ADMIN, createdAt: NOW },
    { id: 'c_bu', name: 'Uma’s birthday', date: '1990-05-20', poster: 'berry', recurrence: 'yearly', hostId: 'p_quinn', createdAt: NOW, birthdayOf: 'p_uma', birthYear: 1990 },
    { id: 'c_qhouse', name: 'Housewarming', date: '2026-12-20', poster: 'gold', recurrence: 'none', hostId: 'p_quinn', createdAt: NOW },
  ]).run();
  db.insert(t.celebrationPerson).values([[LANTERN, 'p_robin'], [LANTERN, 'p_quinn'], ['c_bu', 'p_uma'], ['c_qhouse', 'p_quinn'], ['c_qhouse', 'p_uma'], ['c_qhouse', 'p_kai']]
    .map(([celebrationId, personId]) => ({ celebrationId: celebrationId!, personId: personId! }))).run();
  const w = (id: string, personId: string, name: string, state: 'listed' | 'awaiting_parent' | 'suggested', o: Partial<typeof t.wish.$inferInsert> = {}) =>
    ({ id, personId, name, state, position: 0, addedBy: personId, createdAt: NOW, updatedAt: NOW, celebrationId: null, ...o });
  db.insert(t.wish).values([
    w('w_robin_lantern', 'p_robin', 'A lantern kit', 'listed', { celebrationId: LANTERN, position: 7 }),
    w('w_quinn_lantern', 'p_quinn', 'A paper lantern', 'listed', { celebrationId: LANTERN }),
    w('w_quinn_drum', 'p_quinn', 'A djembe drum', 'listed', { position: 1, priceMinor: 9000, priceCurrency: 'CHF' }),
    w('w_uma_atlas', 'p_uma', 'A world atlas', 'listed', { celebrationId: 'c_bu' }),
    w('w_kai_yoyo', 'p_kai', 'A wooden yo-yo', 'awaiting_parent', { celebrationId: 'c_qhouse' }),
    w('w_sug_for_quinn', 'p_quinn', 'A tin whistle', 'suggested', { addedBy: 'p_uma', position: 2 }),
  ]).run();
  db.insert(t.wishPicture).values({ wishId: 'w_quinn_drum', jpeg: jpeg() }).run();
  db.update(t.wish).set({ pictureId: 'pic_w_quinn_drum' }).where(eq(t.wish.id, 'w_quinn_drum')).run();
  db.insert(t.claim).values({ id: 'cl_drum', wishId: 'w_quinn_drum', giverId: 'p_uma', quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(t.guestLink).values({ id: 'l_quinn', kind: 'share', personId: 'p_quinn', label: 'Neighbour', guestName: 'Ines', tokenHash: hashToken(GUESTS.gB.token), createdBy: 'p_uma', approvedAt: NOW, createdAt: NOW }).run();
  db.insert(t.question).values({ id: 'q_uma', personId: 'p_quinn', askerId: 'p_uma', text: 'Which drum skin?', askedAt: PAST, deliverAt: PAST, state: 'open' }).run();
  db.insert(t.idea).values({ id: 'i_uma', personId: 'p_quinn', authorId: 'p_uma', text: 'Drum sticks', createdAt: NOW }).run();
  db.insert(t.reminder).values({ personId: 'p_uma', aboutId: 'p_quinn', days: 30 }).run();
  db.insert(t.calendarFeed).values({ personId: 'p_uma', tokenHash: hashToken(UMA_CALENDAR), celebrations: 1, birthdays: 1, giftDays: 1, createdAt: NOW }).run();
  // The circles: A a home with where parcels go, B kin; the circle the migration made holds nobody (it holds whoever
  // came before it; these people came after).
  db.delete(t.circleMember).run();
  db.insert(t.circle).values([
    { id: CIRCLE_A, name: 'Household', kind: 'home', place: 'Lakeside', parcelNote: PARCEL_NOTE, createdAt: NOW },
    { id: CIRCLE_B, name: 'Relatives abroad', kind: 'kin', createdAt: NOW },
  ]).run();
  db.insert(t.circleMember).values([...A.map((personId) => ({ circleId: CIRCLE_A, personId })), ...B.map((personId) => ({ circleId: CIRCLE_B, personId }))]).run();
  return db;
}

/** What only one side has: its people, and every wish, celebration, link, question and idea of theirs alone. */
function sideOf(db: Db, people: string[], circle: string) {
  const mine = new Set(people);
  const ids = new Set<string>(people);
  const words = new Set<string>([circle]);
  for (const p of db.select().from(t.person).all()) if (mine.has(p.id)) words.add(p.name);
  for (const x of db.select().from(t.wish).all()) if (mine.has(x.personId)) { ids.add(x.id); words.add(x.name); }
  const together = new Map<string, string[]>();
  for (const r of db.select().from(t.celebrationPerson).all()) together.set(r.celebrationId, [...(together.get(r.celebrationId) ?? []), r.personId]);
  for (const c of db.select().from(t.celebration).all()) {
    const its = together.get(c.id) ?? [];
    const host = c.hostId ? [c.hostId] : [];
    if ([...its, ...host].length && [...its, ...host].every((p) => mine.has(p))) { ids.add(c.id); words.add(c.name); }
  }
  for (const l of db.select().from(t.guestLink).all()) if (l.personId && mine.has(l.personId)) { ids.add(l.id); words.add(l.label); if (l.guestName) words.add(l.guestName); }
  for (const q of db.select().from(t.question).all()) if (mine.has(q.personId)) { ids.add(q.id); words.add(q.text); }
  for (const i of db.select().from(t.idea).all()) if (mine.has(i.personId)) { ids.add(i.id); words.add(i.text); }
  words.add(db.select().from(t.circle).where(eq(t.circle.id, circle)).get()!.name);
  return { ids, words };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The other side's ids and names found in an answer, as whole words. */
function found(body: string, other: { ids: Set<string>; words: Set<string> }): string[] {
  return [...other.ids, ...other.words, PARCEL_NOTE].filter((x) => new RegExp(`(?<![\\w-])${escape(x)}(?![\\w-])`, 'u').test(body));
}

/**
 * What a viewer of one side may read of the other in one answer: the co-celebrant grant, inside the lantern festival's
 * window, on its page, for Robin and Quinn: each other, and each other's wish for it (not an any-time wish).
 */
function allowed(viewer: string, url: string, inside: boolean): Set<string> {
  if (!inside || url !== `/api/celebrations/${LANTERN}`) return new Set();
  if (viewer === 'p_robin') return new Set(['p_quinn', 'Quinn', 'w_quinn_lantern', 'A paper lantern']);
  if (viewer === 'p_quinn') return new Set(['p_robin', 'Robin', 'w_robin_lantern', 'A lantern kit']);
  return new Set();
}

/** One leak: who read what, where, and why it counts. */
export interface Leak { op: string; viewer: string; url: string; what: string }

/** A celebration of each side's own, for `?for=`. */
const OWN = { A: 'c_xmas', B: 'c_qhouse' } as const;
/** A made-up id per path parameter, for "answers as for one that does not exist". */
const NOBODY: Record<string, string> = { personId: 'p_nobody', celebrationId: 'c_nobody', wishId: 'w_nobody' };

/**
 * Every GET as every member of A and of B but the admin, and as each guest, at the moment the clock says (`inside`:
 * whether it is inside the lantern festival's window). Returns every leak found.
 */
export async function sweep(db: Db, inside: boolean): Promise<Leak[]> {
  const built = await buildApp(standalone(), db, {});
  await built.app.ready();
  try {
    built.morning(new Date());
    await built.pusher.idle();
    const sides = { A: sideOf(db, A, CIRCLE_A), B: sideOf(db, B, CIRCLE_B) };
    const values: Record<string, string[]> = {
      personId: db.select({ id: t.person.id }).from(t.person).all().map((r) => r.id),
      celebrationId: db.select({ id: t.celebration.id }).from(t.celebration).all().map((r) => r.id),
      wishId: db.select({ id: t.wish.id }).from(t.wish).all().map((r) => r.id),
    };
    const tokens = { A: [CALENDAR_TOKEN], B: [UMA_CALENDAR] };
    const viewers: { who: string; side: 'A' | 'B'; headers: Record<string, string>; guest: boolean }[] = [
      ...A.filter((p) => p !== ADMIN).map((p) => ({ who: p, side: 'A' as const, headers: { cookie: sessionCookie(db, p) }, guest: false })),
      ...B.map((p) => ({ who: p, side: 'B' as const, headers: { cookie: sessionCookie(db, p) }, guest: false })),
      ...(['gA', 'gB'] as const).map((g) => ({
        who: g, side: g === 'gA' ? 'A' as const : 'B' as const, guest: true,
        headers: { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUESTS[g].token, today('UTC')).device}`, 'x-keepsake-link': GUESTS[g].link },
      })),
    ];
    const leaks: Leak[] = [];
    for (const v of viewers) {
      const other = v.side === 'A' ? sides.B : sides.A;
      const get = (url: string) => built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...v.headers } });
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
          const ok = allowed(v.who, u.url, inside);
          const seen = found(r.body, other).filter((x) => !ok.has(x));
          if (seen.length) leaks.push({ op: o.op.operationId, viewer: v.who, url: u.url, what: `names ${seen.join(', ')}` });
          if (u.names && u.nobody) {
            const missing = await get(u.nobody);
            if (r.statusCode !== missing.statusCode || r.body !== missing.body) leaks.push({ op: o.op.operationId, viewer: v.who, url: u.url, what: `answers ${r.statusCode}, not as ${u.nobody} (${missing.statusCode})` });
          }
        }
      }
    }
    return leaks;
  } finally {
    await built.app.close();
  }
}
