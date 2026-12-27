// When someone last opened Keepsake (slice 1.12): standalone, a session's request marks its person seen, as the edge's
// request does under HomersLab, at most once an hour. Only the admins read it (`Person.opened`, for Family settings),
// and only as never, in the last 30 days or longer ago: never the day, which would say who opened Keepsake the day
// before an anonymous question came (ADR 0008). Absent for everyone else, a kid's parent included.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { openedOf } from '../src/household/people';
import { hl, homerslab, household, ORIGIN, sessionCookie, standalone } from './helpers';

const T0 = new Date('2026-12-10T09:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const DAY = 24 * 60;
let built: BuiltApp | undefined;
let db: Db;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: T0 }); db = household(); });
afterEach(async () => { await built?.app.close(); built = undefined; vi.useRealTimers(); });
const seen = (id: string) => db.select().from(t.person).where(eq(t.person.id, id)).get()!.lastSeenAt;

describe('the three spans', () => {
  it('never, recently up to 30 days, longAgo after', () => {
    expect(openedOf({ lastSeenAt: null }, T0)).toBe('never');
    expect(openedOf({ lastSeenAt: T0.toISOString() }, T0)).toBe('recently');
    expect(openedOf({ lastSeenAt: T0.toISOString() }, at(30 * DAY))).toBe('recently');
    expect(openedOf({ lastSeenAt: T0.toISOString() }, at(30 * DAY + 1))).toBe('longAgo');
  });
});

describe('standalone', () => {
  beforeEach(async () => { built = await buildApp(standalone(), db); });
  const get = (who: string, url: string, cookie = sessionCookie(db, who)) =>
    built!.app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie, origin: ORIGIN } });
  const opened = async (url = '/household') =>
    Object.fromEntries(((await get('p_alex', url)).json() as { people: { id: string; opened: string }[] }).people.map((p) => [p.id, p.opened]));

  it('a request marks its person seen, again only once the mark is an hour old', async () => {
    const cookie = sessionCookie(db, 'p_robin');
    expect(seen('p_robin')).toBeNull();
    expect((await get('p_robin', '/home', cookie)).statusCode).toBe(200);
    expect(seen('p_robin')).toBe(T0.toISOString());
    vi.setSystemTime(at(59));
    await get('p_robin', '/home', cookie);
    expect(seen('p_robin')).toBe(T0.toISOString());
    vi.setSystemTime(at(61));
    await get('p_robin', '/household', cookie);
    expect(seen('p_robin')).toBe(at(61).toISOString());
    // Nobody else was marked; a request without a live session marks nobody.
    expect((await get('p_robin', '/home', `__Host-keepsake_session=${'x'.repeat(43)}`)).statusCode).toBe(401);
    expect(db.select().from(t.person).all().filter((p) => p.lastSeenAt).map((p) => p.id)).toEqual(['p_robin']);
  });

  it('the admins read never, recently or longAgo, and no more', async () => {
    await get('p_robin', '/home');
    db.update(t.person).set({ lastSeenAt: at(-31 * DAY).toISOString() }).where(eq(t.person.id, 'p_sam')).run();
    expect(await opened()).toEqual({ p_alex: 'recently', p_robin: 'recently', p_sam: 'longAgo', p_mia: 'never', p_leo: 'never', p_gone: 'never' });
    expect((await get('p_alex', '/people/p_sam')).json().person.opened).toBe('longAgo');
    // A month on, without opening it again, Robin reads longAgo too; nothing on the answer says the day.
    vi.setSystemTime(at(31 * DAY));
    expect(await opened()).toMatchObject({ p_robin: 'longAgo' });
    expect(JSON.stringify((await get('p_alex', '/household')).json())).not.toContain('2026-12-10');
  });

  it('absent for anyone else, a kid\'s parent included', async () => {
    for (const who of ['p_sam', 'p_robin', 'p_mia']) {
      expect(((await get(who, '/household')).json().people as object[]).filter((p) => 'opened' in p), who).toEqual([]);
      expect('opened' in (await get(who, '/auth/session')).json().person, who).toBe(false);
    }
    expect('opened' in (await get('p_sam', '/people/p_mia')).json().person).toBe(false);
  });
});

describe('under HomersLab', () => {
  it('the edge\'s request marks its person as before, and the admins read it the same way', async () => {
    built = await buildApp(homerslab('127.0.0.1'), db);
    const get = (url: string, h: Record<string, string>) => built!.app.inject({ method: 'GET', url: `/api${url}`, headers: h, remoteAddress: '127.0.0.1' });
    await get('/home', hl('hl-robin', 'Robin', 'adult'));
    expect(seen('p_robin')).toBe(T0.toISOString());
    const people = (await get('/household', hl('hl-alex', 'Alex', 'admin'))).json().people as { id: string; opened: string }[];
    expect(Object.fromEntries(people.map((p) => [p.id, p.opened]))).toMatchObject({ p_robin: 'recently', p_alex: 'recently', p_sam: 'never' });
    expect(((await get('/household', hl('hl-sam', 'Sam', 'adult'))).json().people as object[]).some((p) => 'opened' in p)).toBe(false);
  });
});
