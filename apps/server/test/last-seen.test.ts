// When someone last opened Keepsake (slice 1.12): standalone, a session's request marks its person seen, as the edge's
// request does under HomersLab, at most once an hour. Only the admins read it (`Person.opened`, for Family settings),
// and only as never, in the 4 whole weeks before this one, or longer ago, judged as of the start of this week (Monday,
// UTC): a visit changes nothing until the next Monday, when every answer turns at once. An answer that turned at the
// visit, or 30 days after it to the hour, would say who was online the day before an anonymous question came (ADR
// 0008; review of slice 1.12). Absent for everyone else, a kid's parent included.
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { openedOf, weekOf } from '../src/household/people';
import { hl, homerslab, household, ORIGIN, sessionCookie, standalone } from './helpers';

/** A Thursday; its week starts on Monday 7 December, the next on Monday 14 December. */
const T0 = new Date('2026-12-10T09:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const iso = (s: string) => new Date(s);
const NEXT_MONDAY = iso('2026-12-14T00:00:00.000Z');
const DAY = 24 * 60;
const MIN = 60_000;
const WEEK = 7 * DAY * MIN;
const built: BuiltApp[] = [];
const apps = new Map<Db, FastifyInstance>();
let db: Db;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: T0 }); db = household(); });
afterEach(async () => {
  for (const b of built.splice(0)) await b.app.close();
  apps.clear();
  vi.useRealTimers();
});
const row = (id: string, d = db) => d.select().from(t.person).where(eq(t.person.id, id)).get()!;
const seen = (id: string) => row(id).lastSeenAt;
const app = async (d: Db) => {
  if (!apps.has(d)) { const b = await buildApp(standalone(), d); built.push(b); apps.set(d, b.app); }
  return apps.get(d)!;
};
const get = async (d: Db, who: string, url: string) =>
  (await app(d)).inject({ method: 'GET', url: `/api${url}`, headers: { cookie: sessionCookie(d, who), origin: ORIGIN } });
const opened = async (d = db) =>
  Object.fromEntries(((await get(d, 'p_alex', '/household')).json() as { people: { id: string; opened: string }[] }).people.map((p) => [p.id, p.opened]));

describe('the weeks', () => {
  it('a week starts on Monday at midnight UTC', () => {
    expect(weekOf(T0.getTime())).toBe('2026-12-07');
    expect(weekOf(Date.parse('2026-12-07T00:00:00.000Z'))).toBe('2026-12-07');
    expect(weekOf(Date.parse('2026-12-06T23:59:59.999Z'))).toBe('2026-11-30');
    expect(weekOf(Date.parse('2027-01-03T12:00:00.000Z'))).toBe('2026-12-28');
  });

  it('a visit this week changes nothing until next Monday; then recently for 4 whole weeks, then longAgo, each at a Monday', () => {
    const p = { lastSeenAt: T0.toISOString(), seenWeekBefore: null };
    expect(openedOf({ lastSeenAt: null, seenWeekBefore: null }, T0)).toBe('never');
    expect(openedOf(p, T0)).toBe('never');
    expect(openedOf(p, new Date(NEXT_MONDAY.getTime() - 1))).toBe('never');
    expect(openedOf(p, NEXT_MONDAY)).toBe('recently');
    expect(openedOf(p, new Date(NEXT_MONDAY.getTime() + 4 * WEEK - 1))).toBe('recently');
    expect(openedOf(p, new Date(NEXT_MONDAY.getTime() + 4 * WEEK))).toBe('longAgo');
  });

  it('this week, the visit before it decides', () => {
    expect(openedOf({ lastSeenAt: T0.toISOString(), seenWeekBefore: '2026-11-09' }, T0)).toBe('recently');
    expect(openedOf({ lastSeenAt: T0.toISOString(), seenWeekBefore: '2026-11-02' }, T0)).toBe('longAgo');
  });
});

describe('standalone', () => {
  it('a request marks its person seen, again only once the mark is an hour old; the first mark of a week keeps the week before', async () => {
    expect(seen('p_robin')).toBeNull();
    expect((await get(db, 'p_robin', '/home')).statusCode).toBe(200);
    expect(row('p_robin')).toMatchObject({ lastSeenAt: T0.toISOString(), seenWeekBefore: null });
    vi.setSystemTime(at(59));
    await get(db, 'p_robin', '/home');
    expect(seen('p_robin')).toBe(T0.toISOString());
    vi.setSystemTime(at(61));
    await get(db, 'p_robin', '/household');
    expect(row('p_robin')).toMatchObject({ lastSeenAt: at(61).toISOString(), seenWeekBefore: null });
    // Next week, the week of the visit before; later visits that week keep it.
    vi.setSystemTime(at(7 * DAY));
    await get(db, 'p_robin', '/home');
    expect(row('p_robin')).toMatchObject({ lastSeenAt: at(7 * DAY).toISOString(), seenWeekBefore: '2026-12-07' });
    vi.setSystemTime(at(8 * DAY));
    await get(db, 'p_robin', '/home');
    expect(row('p_robin')).toMatchObject({ lastSeenAt: at(8 * DAY).toISOString(), seenWeekBefore: '2026-12-07' });
    // Nobody else was marked; a request without a live session marks nobody.
    const res = await (await app(db)).inject({ method: 'GET', url: '/api/home', headers: { cookie: `__Host-keepsake_session=${'x'.repeat(43)}`, origin: ORIGIN } });
    expect(res.statusCode).toBe(401);
    expect(db.select().from(t.person).all().filter((p) => p.lastSeenAt).map((p) => p.id)).toEqual(['p_robin']);
  });

  it('the admins read never, recently or longAgo, and no more; a first visit shows only from the next Monday', async () => {
    await get(db, 'p_robin', '/home');
    db.update(t.person).set({ lastSeenAt: at(-40 * DAY).toISOString() }).where(eq(t.person.id, 'p_sam')).run();
    expect(await opened()).toEqual({ p_alex: 'never', p_robin: 'never', p_sam: 'longAgo', p_mia: 'never', p_leo: 'never', p_gone: 'never' });
    expect((await get(db, 'p_alex', '/people/p_sam')).json().person.opened).toBe('longAgo');
    vi.setSystemTime(new Date(NEXT_MONDAY.getTime() - MIN));
    expect(await opened()).toMatchObject({ p_robin: 'never', p_alex: 'never' });
    vi.setSystemTime(NEXT_MONDAY);
    expect(await opened()).toMatchObject({ p_robin: 'recently', p_alex: 'recently', p_sam: 'longAgo' });
    // Sam comes back after a month: still longAgo that week, recently from the next Monday.
    await get(db, 'p_sam', '/home');
    expect(await opened()).toMatchObject({ p_sam: 'longAgo' });
    vi.setSystemTime(new Date(NEXT_MONDAY.getTime() + WEEK));
    expect(await opened()).toMatchObject({ p_sam: 'recently' });
    // Without opening it again, Robin reads longAgo from the Monday 4 whole weeks after the week of the visit.
    vi.setSystemTime(new Date(NEXT_MONDAY.getTime() + 4 * WEEK - MIN));
    expect(await opened()).toMatchObject({ p_robin: 'recently' });
    vi.setSystemTime(new Date(NEXT_MONDAY.getTime() + 4 * WEEK));
    expect(await opened()).toMatchObject({ p_robin: 'longAgo' });
    expect(JSON.stringify((await get(db, 'p_alex', '/household')).json())).not.toContain('2026-12-10');
  });

  it('twin households whose people opened Keepsake at other hours of the same weeks read the same to the admin, at every instant', async () => {
    const twin = household();
    const visit = async (d: Db, who: string, when: string) => { vi.setSystemTime(iso(when)); await get(d, who, '/home'); };
    // Sam last came five weeks back, at night in one home and in the evening of another day of that week in the other.
    await visit(db, 'p_sam', '2026-11-02T03:00:00.000Z');
    await visit(twin, 'p_sam', '2026-11-08T21:00:00.000Z');
    // Robin opens it for the first time on Monday just after midnight in one, on Sunday just before the next in the
    // other; Sam comes back on Tuesday in one and Saturday in the other.
    const visits: [Db, string, string][] = [
      [db, 'p_robin', '2026-12-07T00:10:00.000Z'], [twin, 'p_sam', '2026-12-08T08:00:00.000Z'],
      [twin, 'p_robin', '2026-12-13T23:50:00.000Z'], [db, 'p_sam', '2026-12-12T20:00:00.000Z'],
    ];
    // The admin looks often, across both edges: the week's start, and four whole weeks after it.
    const looks = ['2026-12-07T00:05:00.000Z', '2026-12-07T00:30:00.000Z', '2026-12-08T09:00:00.000Z', '2026-12-10T12:00:00.000Z',
      '2026-12-13T23:59:00.000Z', '2026-12-14T00:01:00.000Z', '2027-01-10T23:59:00.000Z', '2027-01-11T00:01:00.000Z'];
    const seenAs: string[] = [];
    for (const when of [...looks, ...visits.map((v) => v[2])].sort()) {
      for (const v of visits.filter((x) => x[2] === when)) await visit(...v);
      vi.setSystemTime(iso(when));
      const a = JSON.stringify((await get(db, 'p_alex', '/household')).json());
      const b = JSON.stringify((await get(twin, 'p_alex', '/household')).json());
      expect(b, when).toBe(a);
      const o = await opened();
      seenAs.push(`${o.p_robin}/${o.p_sam}`);
    }
    // And the answers did turn: Robin never, then recently, then longAgo; Sam longAgo, recently, longAgo.
    expect([...new Set(seenAs)]).toEqual(['never/longAgo', 'recently/recently', 'longAgo/longAgo']);
  });

  it('absent for anyone else, a kid\'s parent included', async () => {
    for (const who of ['p_sam', 'p_robin', 'p_mia']) {
      expect(((await get(db, who, '/household')).json().people as object[]).filter((p) => 'opened' in p), who).toEqual([]);
      expect('opened' in (await get(db, who, '/auth/session')).json().person, who).toBe(false);
    }
    expect('opened' in (await get(db, 'p_sam', '/people/p_mia')).json().person).toBe(false);
  });
});

describe('under HomersLab', () => {
  it('the edge\'s request marks its person as before, and the admins read it the same way', async () => {
    const b = await buildApp(homerslab('127.0.0.1'), db);
    built.push(b);
    const req = (url: string, h: Record<string, string>) => b.app.inject({ method: 'GET', url: `/api${url}`, headers: h, remoteAddress: '127.0.0.1' });
    const read = async () => Object.fromEntries(((await req('/household', hl('hl-alex', 'Alex', 'admin'))).json().people as { id: string; opened: string }[]).map((p) => [p.id, p.opened]));
    await req('/home', hl('hl-robin', 'Robin', 'adult'));
    expect(seen('p_robin')).toBe(T0.toISOString());
    expect(await read()).toMatchObject({ p_robin: 'never', p_alex: 'never', p_sam: 'never' });
    vi.setSystemTime(NEXT_MONDAY);
    expect(await read()).toMatchObject({ p_robin: 'recently', p_alex: 'recently', p_sam: 'never' });
    expect(row('p_alex').seenWeekBefore).toBe('2026-12-07');
    expect(((await req('/household', hl('hl-sam', 'Sam', 'adult'))).json().people as object[]).some((p) => 'opened' in p)).toBe(false);
  });
});
