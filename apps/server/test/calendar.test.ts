// A person's own calendar: what their link shows, that it opens nothing else, and that nothing they may not know is in it.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, loggedUrl, type BuiltApp } from '../src/app';
import { calendarText } from '../src/celebrations/calendar';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { fakeWebAuthn, hl, homerslab, household, ORIGIN, sessionCookie, standalone, withDraws } from './helpers';
import { refusal } from '../src/errors';

// The pinned clock says 26 November 2026 (days.test.ts). Robin's birthday is 12 December.
let built: BuiltApp;
let db: Db;
const NOW = '2026-11-01T10:00:00.000Z';
const ALL = { celebrations: true, birthdays: true, giftDays: true };
beforeEach(async () => {
  db = withDraws(household());
  db.insert(t.celebration).values({ id: 'c_robin', name: 'Robin’s birthday', date: '2025-12-12', poster: 'berry', recurrence: 'yearly', hostId: 'p_robin', birthdayOf: 'p_robin', birthYear: 1985, createdAt: NOW }).run();
  db.insert(t.celebrationPerson).values({ celebrationId: 'c_robin', personId: 'p_robin' }).run();
  built = await buildApp(standalone({ KEEPSAKE_TZ: 'Europe/Zurich' }), db, { webauthn: fakeWebAuthn() });
});
afterEach(() => built.app.close());
const send = (who: string | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { ...(who ? { cookie: sessionCookie(db, `p_${who}`) } : {}), origin: ORIGIN } });
const make = async (who: string, shows: object = ALL) => {
  const r = await send(who, 'POST', '/calendar', shows);
  expect(r.statusCode, r.body).toBe(201);
  return (r.json().url as string).replace(`${ORIGIN}/api`, '');
};
const read = (path: string) => send(null, 'GET', path);
/** Each event as "name start". */
const events = (ics: string) => ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).map((e) => `${/SUMMARY:(.*)\r/.exec(e)![1]} ${/DTSTART[^:]*:(.*)\r/.exec(e)![1]}`);
const pick = (who: string, o: object) => send(who, 'PUT', '/celebrations/c_robin/day', { date: '2026-12-19', from: '14:30', to: '02:00', ...o });

describe('the link', () => {
  it('is read without signing in, as text/calendar, and its token is stored as its hash only', async () => {
    const path = await make('alex');
    const r = await read(path);
    expect([r.statusCode, r.headers['content-type'], r.headers['cache-control']]).toEqual([200, 'text/calendar; charset=utf-8', 'no-store']);
    expect(r.body).toMatch(/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/);
    expect(events(r.body)).toContain('Robin’s birthday 20261212');
    const token = path.split('/')[2]!;
    expect(JSON.stringify(db.select().from(t.calendarFeed).all())).not.toContain(token);
    const mine = (await send('alex', 'GET', '/calendar'));
    expect(mine.body).not.toContain(token);
    expect(mine.json().link).toMatchObject({ ...ALL, lastReadAt: expect.any(String) });
    expect(loggedUrl(`/api${path}?x=1`)).toBe('/api/calendar/…/keepsake.ics?x=1');
  });

  it('a new one ends the old one; Stop ends it; it opens nothing else', async () => {
    const first = await make('alex');
    const second = await make('alex');
    const none = await read(`/calendar/${'x'.repeat(43)}/keepsake.ics`);
    const old = await read(first);
    expect([old.statusCode, old.body]).toEqual([404, none.body]);
    expect((await read(second)).statusCode).toBe(200);
    const token = second.split('/')[2]!;
    expect((await built.app.inject({ url: '/api/calendar', headers: { cookie: `__Host-keepsake_session=${token}` } })).statusCode).toBe(401);
    expect((await send('alex', 'DELETE', '/calendar')).statusCode).toBe(204);
    expect((await read(second)).statusCode).toBe(404);
    expect((await send('alex', 'PUT', '/calendar', ALL)).statusCode).toBe(404);
  });

  it('is a grown-up’s, and goes when they leave or are no longer one', async () => {
    expect((await send('mia', 'POST', '/calendar', ALL)).statusCode).toBe(403);
    expect((await send('alex', 'POST', '/calendar', { celebrations: false, birthdays: false, giftDays: false })).statusCode).toBe(400);
    expect((await send('alex', 'POST', '/calendar', { celebrations: true })).statusCode).toBe(400);
    const sam = await make('sam');
    db.update(t.person).set({ role: 'kid' }).where(eq(t.person.id, 'p_sam')).run();
    expect((await read(sam)).statusCode).toBe(404);
    const robin = await make('robin');
    expect((await send('alex', 'DELETE', '/people/p_robin')).statusCode).toBeLessThan(300);
    expect((await read(robin)).statusCode).toBe(404);
  });

  it('is not made under HomersLab, whose edge lets no calendar in', async () => {
    const other = await buildApp(homerslab(), db, {});
    const r = await other.app.inject({ method: 'POST', url: '/api/calendar', payload: ALL, headers: { ...hl('hl-alex', 'Alex', 'admin'), origin: ORIGIN } });
    expect([r.statusCode, r.json()]).toEqual([409, refusal('calendar_links_off')]);
    await other.app.close();
  });
});

describe('what it shows', () => {
  it('only what was asked for, changed at the same address', async () => {
    const path = await make('alex', { ...ALL, birthdays: false, giftDays: false });
    expect((await read(path)).body).not.toContain('Robin');
    expect((await send('alex', 'PUT', '/calendar', { celebrations: false, birthdays: true, giftDays: false })).statusCode).toBe(200);
    const now = events((await read(path)).body);
    expect(now.length).toBeGreaterThan(0);
    expect(now.every((e) => e.startsWith('Robin’s birthday'))).toBe(true);
  });

  it('a chosen day moves by itself, into the night too, under the same uid; the next year is on its own day', async () => {
    const path = await make('alex');
    const uid = (ics: string) => /UID:(c_robin-2026@keepsake)\r\nDTSTAMP:\w+\r\nDTSTART[^:]*:(\w+)/.exec(ics)!.slice(1);
    expect(uid((await read(path)).body)).toEqual(['c_robin-2026@keepsake', '20261212']);
    expect((await pick('alex', {})).statusCode).toBe(200);
    const r = (await read(path)).body;
    // 14:30 to 02:00 in Zurich, in winter
    expect(r).toContain('DTSTART:20261219T133000Z\r\nDTEND:20261220T010000Z');
    expect(uid(r)).toEqual(['c_robin-2026@keepsake', '20261219T133000Z']);
    expect(events(r)).toContain('Robin’s birthday 20271212');
  });

  it('a day kept from whoever’s birthday it is stays out of their calendar, byte for byte', async () => {
    const body = async (p: string) => (await read(p)).body.replace(/DTSTAMP:\w+/g, '');
    const [robin, sam] = [await make('robin'), await make('sam')];
    const before = await body(robin);
    const file = async (who: string) => (await send(who, 'GET', '/celebrations/c_robin/event.ics')).body.replace(/DTSTAMP:\w+/g, '');
    const fileBefore = await file('robin');
    expect((await pick('alex', { hidden: true })).statusCode).toBe(200);
    expect(await body(robin)).toBe(before);
    expect(await file('robin')).toBe(fileBefore);
    expect(events(await body(sam))).toContain('Robin’s birthday 20261219T133000Z');
    expect(events(await file('sam'))).toEqual(['Robin’s birthday 20261219T133000Z']);
  });

  it('a hidden time on the day itself stays out as well', async () => {
    expect((await pick('alex', { date: '2026-12-12', hidden: true })).statusCode).toBe(200);
    expect(events((await read(await make('robin'))).body)).toContain('Robin’s birthday 20261212');
    expect(events((await read(await make('sam'))).body)).toContain('Robin’s birthday 20261212T133000Z');
  });

  it('a gift day is the day alone, only the giver’s own, once however many gifts', async () => {
    db.delete(t.claim).run();
    const wishes = db.select().from(t.wish).where(eq(t.wish.personId, 'p_robin')).all().slice(0, 1);
    db.insert(t.wish).values({ ...wishes[0]!, id: 'w_second', name: 'A secret second thing' }).run();
    for (const [i, id] of [wishes[0]!.id, 'w_second'].entries()) db.insert(t.claim).values({ id: `cl_${i}`, wishId: id, giverId: 'p_alex', quantity: 1, state: 'claimed', giveOn: '2026-12-05', createdAt: NOW, updatedAt: NOW }).run();
    const [alex, robin, sam] = [await make('alex'), await make('robin'), await make('sam')];
    const body = (await read(alex)).body;
    expect(events(body).filter((e) => e.startsWith('Gift'))).toEqual(['Gift day 20261205']);
    for (const w of db.select().from(t.wish).all()) { expect(body).not.toContain(w.name); expect(body).not.toContain(w.id); }
    expect((await read(robin)).body).not.toContain('Gift day');
    expect((await read(sam)).body).not.toContain('Gift day');
    await send('alex', 'PUT', '/calendar', { ...ALL, giftDays: false });
    expect((await read(alex)).body).not.toContain('Gift day');
  });

  it('nothing of a draw or an age', async () => {
    const body = (await read(await make('alex'))).body;
    expect(body).not.toMatch(/draw|1985|turns/i);
  });
});

describe('one celebration', () => {
  it('the next time, or every year on its own day', async () => {
    await pick('alex', {});
    const once = (await send('sam', 'GET', '/celebrations/c_robin/event.ics')).body;
    expect(once).not.toContain('RRULE');
    const yearly = (await send('sam', 'GET', '/celebrations/c_robin/event.ics?every=year')).body;
    expect(yearly).toContain('DTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213');
    expect(yearly).toContain('RRULE:FREQ=YEARLY\r\n');
    expect((await send(null, 'GET', '/celebrations/c_robin/event.ics')).statusCode).toBe(401);
    expect((await send('sam', 'GET', '/celebrations/nothing/event.ics')).statusCode).toBe(404);
  });

  it('a draw’s guest gets their celebration’s; a share link has none', async () => {
    const made = async (url: string, payload: object) => {
      const token = (await send('alex', 'POST', url, payload)).json().url.split('#')[1] as string;
      const s = await built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token }, headers: { origin: ORIGIN } });
      const cookie = String([s.headers['set-cookie']].flat()[0]).split(';')[0]!;
      return built.app.inject({ url: '/api/guest/event.ics', headers: { cookie, 'x-keepsake-link': s.json().link } });
    };
    const draw = await made('/celebrations/c_xmas/guests', { name: 'Cousin Ada' });
    expect(events(draw.body)).toHaveLength(1);
    expect(draw.body).not.toContain('URL:');
    expect((await made('/people/p_sam/links', { label: 'Friends' })).statusCode).toBe(404);
  });

  it('names and places cannot add lines, and long ones are folded at 75 bytes', () => {
    const name = `Tea; cake, \\ and\r\nATTENDEE:x ${'é'.repeat(80)}`;
    const ics = calendarText([{ uid: 'u', name, day: '2028-02-29', time: null, timeZone: null, place: 'A\nBEGIN:VALARM', url: null, yearly: true }], 'UTC', new Date(NOW));
    expect(ics).not.toMatch(/^(ATTENDEE|BEGIN:VALARM)/m);
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75 && !l.includes('\n'))).toBe(true);
    expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:Tea\\; cake\\, \\\\ and ATTENDEE:x ${'é'.repeat(80)}\r\n`);
    expect(ics).toContain('RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1');
  });
});
