// A time zone per person (slice 3.5, ADR 0017): view.ts reads two days by name. `myDay`, the reader's own (their saved
// zone, else the household's), is what they read: a celebration's next date, its days until, whether it is still to
// come, the week a notice is "New". `houseDay`, the household's, is every rule: what is received, whether planning is
// offered for this time, what a guest reads. Here the household is in Zurich, one reader is in Tokyo (ahead) and one in
// Los Angeles (behind), at instants when their days are not the household's.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { dayZoneOf } from '../src/household/settings';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

// 18:30 on 24 December in Zurich: 02:30 on the 25th in Tokyo, 09:30 on the 24th in Los Angeles
const EVE = new Date('2026-12-24T17:30:00.000Z');
// 00:30 on 25 December in Zurich: 15:30 on the 24th in Los Angeles
const PAST_MIDNIGHT = new Date('2026-12-24T23:30:00.000Z');

interface Celebration { id: string; nextDate: string; houseDate: string; daysUntil: number; upcoming: boolean; canPlan: boolean }

describe('whose day a celebration is counted on', () => {
  let db: Db;
  let app: FastifyInstance;
  const get = async (who: string, url: string) => {
    const r = await app.inject({ url, headers: { cookie: sessionCookie(db, who) } });
    expect(r.statusCode, r.body).toBe(200);
    return r.json();
  };
  const patch = (who: string, url: string, payload: object) => app.inject({ method: 'PATCH', url, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
  const put = (who: string, url: string, payload: object) => app.inject({ method: 'PUT', url, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
  const xmas = async (who: string): Promise<Celebration> => (await get(who, '/api/celebrations/c_xmas')).celebration;
  const zone = (id: string, timeZone: string | null) => db.update(t.person).set({ timeZone }).where(eq(t.person.id, id)).run();
  beforeAll(async () => {
    db = household();
    vi.useFakeTimers({ toFake: ['Date'], now: EVE });
    app = (await buildApp(standalone({ KEEPSAKE_TZ: 'Europe/Zurich' }), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  it('a reader ahead of the household has had the day already: Christmas Eve is next year\'s for them, today for the household', async () => {
    vi.setSystemTime(EVE);
    // their device sends its zone, with automatic still on (the web's sync, ADR 0017)
    const sent = await patch('p_sam', '/api/me/settings', { timeZone: 'Asia/Tokyo', timeZoneAuto: true });
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.json()).toMatchObject({ timeZone: 'Asia/Tokyo', timeZoneAuto: true });
    expect(await xmas('p_robin')).toMatchObject({ nextDate: '2026-12-24', daysUntil: 0, upcoming: true });
    expect(await xmas('p_sam')).toMatchObject({ nextDate: '2027-12-24', daysUntil: 364, upcoming: true });
    // the same on Year and on their home's "next"
    const year = await get('p_sam', '/api/celebrations') as { upcoming: Celebration[] };
    expect(year.upcoming.find((c) => c.id === 'c_xmas')).toMatchObject({ nextDate: '2027-12-24', daysUntil: 364 });
    const home = await get('p_sam', '/api/home') as { celebrations: Celebration[] };
    expect(home.celebrations.find((c) => c.id === 'c_xmas')).toMatchObject({ daysUntil: 364 });
  });

  it('a reader behind the household still has the day: Christmas Eve is today for them after midnight in Zurich', async () => {
    vi.setSystemTime(PAST_MIDNIGHT);
    zone('p_robin', 'America/Los_Angeles');
    try {
      expect(await xmas('p_robin')).toMatchObject({ nextDate: '2026-12-24', daysUntil: 0, upcoming: true });
      // nobody else moves: the household's reader is on the 25th, so Christmas Eve is next year's
      expect(await xmas('p_alex')).toMatchObject({ nextDate: '2027-12-24', daysUntil: 364 });
    } finally { zone('p_robin', null); }
  });

  it('planning is offered only while the time shown is the household\'s, which planning writes', async () => {
    vi.setSystemTime(EVE);
    // Alex hosts Christmas: on the household's day the day may still be planned
    expect((await xmas('p_alex')).canPlan).toBe(true);
    zone('p_alex', 'Asia/Tokyo');
    try {
      // shown next year's, while planning would write this year's: not offered
      expect(await xmas('p_alex')).toMatchObject({ nextDate: '2027-12-24', canPlan: false });
    } finally { zone('p_alex', null); }
  });

  it('a one-off whose day has gone in Zurich is not offered for planning to a reader whose own day it still is', async () => {
    vi.setSystemTime(PAST_MIDNIGHT);
    db.insert(t.celebration).values({ id: 'c_party', name: 'Party', date: '2026-12-24', poster: 'gold', recurrence: 'none', hostId: 'p_alex', createdAt: EVE.toISOString() }).run();
    zone('p_alex', 'America/Los_Angeles');
    try {
      // still today on the 24th in Los Angeles, but planning would be refused: the household's day is the 25th
      const party = (await get('p_alex', '/api/celebrations/c_party')).celebration as Celebration;
      expect(party).toMatchObject({ nextDate: '2026-12-24', houseDate: '2026-12-24', daysUntil: 0, upcoming: true, canPlan: false });
      const tried = await put('p_alex', '/api/celebrations/c_party/day', { date: '2026-12-27' });
      expect(tried.json(), tried.body).toMatchObject({ code: 'day_has_come' });
    } finally {
      zone('p_alex', null);
      db.delete(t.celebration).where(eq(t.celebration.id, 'c_party')).run();
    }
  });

  it('the household\'s next time is sent beside the reader\'s, for what rules count from (the day to give, a draw)', async () => {
    vi.setSystemTime(EVE);
    expect(await xmas('p_sam')).toMatchObject({ nextDate: '2027-12-24', houseDate: '2026-12-24' });
    expect(await xmas('p_robin')).toMatchObject({ nextDate: '2026-12-24', houseDate: '2026-12-24' });
    vi.setSystemTime(PAST_MIDNIGHT);
    zone('p_robin', 'America/Los_Angeles');
    try {
      expect(await xmas('p_robin')).toMatchObject({ nextDate: '2026-12-24', houseDate: '2027-12-24' });
    } finally { zone('p_robin', null); }
  });

  it('a notice about the day chosen stays while the household\'s time it is about stands, whatever the reader\'s day', async () => {
    vi.setSystemTime(EVE);
    // Sam is in Tokyo, where Christmas Eve has gone; the day was chosen for this year's, the household's
    db.insert(t.dayPlan).values({ id: 'dp_xmas', celebrationId: 'c_xmas', forDate: '2026-12-24', was: '2026-12-24', date: '2026-12-24', askedBy: 'p_alex', createdAt: EVE.toISOString() }).run();
    db.insert(t.notice).values({ id: 'n_day', personId: 'p_sam', kind: 'day_set', subjectId: 'c_xmas', day: '2026-12-24' }).run();
    try {
      const notices = (await get('p_sam', '/api/notices')) as { notices: { id: string }[] };
      expect(notices.notices.map((n) => n.id)).toContain('n_day');
    } finally {
      db.delete(t.notice).where(eq(t.notice.id, 'n_day')).run();
      db.delete(t.dayPlan).where(eq(t.dayPlan.id, 'dp_xmas')).run();
    }
  });

  it('a rule stays on the household\'s day: a gift given for Christmas is not received on a reader\'s own day after it', async () => {
    vi.setSystemTime(EVE);
    db.insert(t.claim).values({ id: 'cl_book', wishId: 'w_sam_book', giverId: 'p_alex', quantity: 1, state: 'given', givenOn: '2026-12-20', createdAt: EVE.toISOString(), updatedAt: EVE.toISOString() }).run();
    try {
      // the 25th in Tokyo, the 24th in Zurich: the cookbook is still on Sam's list, with no thank-you to write
      const home = await get('p_sam', '/api/home') as { wishes: { id: string }[]; thanks: unknown[] };
      expect(home.wishes.map((w) => w.id)).toContain('w_sam_book');
      expect(home.thanks).toEqual([]);
    } finally { db.delete(t.claim).where(eq(t.claim.id, 'cl_book')).run(); }
  });

  it('a notice is "New" for the reader\'s own week', async () => {
    vi.setSystemTime(EVE);
    // told on the 18th (the household's day): its seventh day is the 24th, so it is still new in Zurich, not in Tokyo
    db.insert(t.notice).values({ id: 'n_old', personId: 'p_sam', kind: 'reveal', subjectId: 'c_xmas', day: '2026-12-18' }).run();
    try {
      const read = async () => ((await get('p_sam', '/api/notices')) as { notices: { id: string; read: boolean }[] }).notices.find((n) => n.id === 'n_old')?.read;
      expect(await read()).toBe(true);
      zone('p_sam', null);
      expect(await read()).toBe(false);
    } finally {
      zone('p_sam', 'Asia/Tokyo');
      db.delete(t.notice).where(eq(t.notice.id, 'n_old')).run();
    }
  });

  it('a kid\'s own zone moves only what they read; a zone chosen for them by a parent too', async () => {
    vi.setSystemTime(EVE);
    // Sam is Mia's parent: a zone chosen by hand turns automatic off
    const chosen = await patch('p_sam', '/api/people/p_mia/settings', { timeZone: 'Asia/Tokyo' });
    expect(chosen.json()).toMatchObject({ timeZone: 'Asia/Tokyo', timeZoneAuto: false });
    try {
      expect(await xmas('p_mia')).toMatchObject({ nextDate: '2027-12-24', daysUntil: 364 });
    } finally { zone('p_mia', null); }
    // a kid nobody chose a zone for reads the household's day
    expect(await xmas('p_mia')).toMatchObject({ nextDate: '2026-12-24', daysUntil: 0 });
  });
});

describe('the zone a person\'s own day is read in', () => {
  it('their saved zone under its one name, else the household\'s', () => {
    expect(dayZoneOf({ timeZone: null }, 'Europe/Zurich')).toBe('Europe/Zurich');
    expect(dayZoneOf({ timeZone: 'Asia/Tokyo' }, 'Europe/Zurich')).toBe('Asia/Tokyo');
    expect(dayZoneOf({ timeZone: 'asia/tokyo' }, 'Europe/Zurich')).toBe('Asia/Tokyo');
    // a row nobody could have written through the API reads as no zone, never as an error
    expect(dayZoneOf({ timeZone: 'Mars/Olympus' }, 'Europe/Zurich')).toBe('Europe/Zurich');
  });
});
