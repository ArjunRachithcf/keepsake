// A celebration's own place and zone (slice 3.8, ADR 0017): a host may say it is celebrated in another zone than the
// household's (`celebration.time_zone`). Its slot times are wall-clock times there, and its calendar entries are written
// at those instants; a whole day stays a whole day. The zone is the celebration's own: stored only when it differs from
// the household's, never copied from its host's by the server, unchanged when a person's zone changes, and never on a
// guest's page.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, household, sessionCookie, standalone, withDraws } from './helpers';

// The pinned clock says 26 November 2026 (days.test.ts): Zurich is on winter time (UTC+1), New York on EST (UTC-5).
let built: BuiltApp;
let db: Db;
beforeEach(async () => {
  db = withDraws(household());
  built = await buildApp(standalone({ KEEPSAKE_TZ: 'Europe/Zurich' }), db);
});
afterEach(() => built.app.close());
const send = (who: string | null, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { ...(who ? { cookie: sessionCookie(db, `p_${who}`) } : {}), origin: ORIGIN } });
const LANTERNS = { name: 'Lantern evening', date: '2026-12-20', place: null, poster: 'night', recurrence: 'none', people: ['p_alex', 'p_sam'] };
const add = async (o: object = {}) => {
  const r = await send('alex', 'POST', '/celebrations', { ...LANTERNS, ...o });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; timeZone: string | null };
};
const stored = (id: string) => db.select({ z: t.celebration.timeZone }).from(t.celebration).where(eq(t.celebration.id, id)).get()!.z;
/** Each event of a calendar file as "start end". */
const times = (ics: string) => ics.split('BEGIN:VEVENT').slice(1).map((e) => `${/DTSTART[^:]*:(\w+)/.exec(e)![1]} ${/DTEND[^:]*:(\w+)/.exec(e)![1]}`);

describe('a celebration\'s own zone', () => {
  it('is stored under its one name, read by everyone who sees the celebration, and null when it is the household\'s', async () => {
    const c = await add({ timeZone: 'Asia/Saigon' });
    expect([c.timeZone, stored(c.id)]).toEqual(['Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh']);
    const page = (await send('sam', 'GET', `/celebrations/${c.id}`)).json();
    expect(JSON.stringify(page)).toContain('"timeZone":"Asia/Ho_Chi_Minh"');
    expect((await send('sam', 'GET', '/celebrations')).json().upcoming.find((x: { id: string }) => x.id === c.id).timeZone).toBe('Asia/Ho_Chi_Minh');
    // the household's own, or none, is the household's: it follows KEEPSAKE_TZ
    expect((await add({ timeZone: 'Europe/Zurich' })).timeZone).toBeNull();
    expect((await add({ timeZone: null })).timeZone).toBeNull();
    expect((await add()).timeZone).toBeNull();
  });

  it('is never filled in from its host\'s zone by the server: the form shows it before saving', async () => {
    expect((await send('alex', 'PATCH', '/me/settings', { timeZone: 'Asia/Tokyo' })).statusCode).toBe(200);
    const c = await add();
    expect(stored(c.id)).toBeNull();
  });

  it('is changed by its host or an admin, kept when not sent, cleared by null; a stranger to it may not', async () => {
    const c = await add({ timeZone: 'Asia/Tokyo' });
    const patch = (who: string, o: object) => send(who, 'PATCH', `/celebrations/${c.id}`, o);
    expect((await patch('alex', { name: 'Lanterns' })).json().timeZone).toBe('Asia/Tokyo');
    expect((await patch('alex', { timeZone: 'America/New_York' })).json().timeZone).toBe('America/New_York');
    expect((await patch('sam', { timeZone: 'Asia/Tokyo' })).statusCode).toBe(403);
    expect((await patch('alex', { timeZone: null })).json().timeZone).toBeNull();
    expect(stored(c.id)).toBeNull();
  });

  it('is an IANA name, never an offset or a word', async () => {
    for (const timeZone of ['+09:00', 'UTC+9', 'Tokyo', 12, '']) {
      const r = await send('alex', 'POST', '/celebrations', { ...LANTERNS, timeZone });
      expect(r.statusCode, String(timeZone)).toBe(400);
      expect(r.json()).toMatchObject({ code: 'field_time_zone_or_null', params: { field: 'timeZone' } });
    }
    const c = await add();
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { timeZone: 'Mars/Olympus' })).statusCode).toBe(400);
  });

  it('stays the celebration\'s when a person\'s zone changes, its host\'s included', async () => {
    const c = await add({ timeZone: 'Asia/Tokyo' });
    await send('alex', 'PATCH', '/me/settings', { timeZone: 'America/New_York' });
    await send('alex', 'PATCH', '/me/settings', { timeZone: null });
    expect(stored(c.id)).toBe('Asia/Tokyo');
  });
});

describe('its slot times', () => {
  it('are wall-clock times there in its calendar file and in the year\'s link; a whole day stays a whole day', async () => {
    const c = await add({ timeZone: 'Asia/Tokyo' });
    const file = async () => (await send('sam', 'GET', `/celebrations/${c.id}/event.ics`)).body;
    expect(times(await file())).toEqual(['20261220 20261221']);
    expect(await file()).toContain('DTSTART;VALUE=DATE:20261220');
    expect((await send('alex', 'PUT', `/celebrations/${c.id}/day`, { date: '2026-12-20', from: '18:00', to: '21:00' })).statusCode).toBe(200);
    // 18:00 to 21:00 in Tokyo (UTC+9), not in Zurich (which would be 17:00Z)
    expect(times(await file())).toEqual(['20261220T090000Z 20261220T120000Z']);
    const link = (await send('sam', 'POST', '/calendar', { celebrations: true, birthdays: false, giftDays: false })).json().url.replace(`${ORIGIN}/api`, '');
    expect((await send(null, 'GET', link)).body).toContain('DTSTART:20261220T090000Z\r\nDTEND:20261220T120000Z');
  });

  it('keep their wall-clock time when the zone changes, into the night too; the household\'s again with none', async () => {
    const c = await add({ timeZone: 'Asia/Tokyo' });
    await send('alex', 'PUT', `/celebrations/${c.id}/day`, { date: '2026-12-20', from: '19:30', to: '01:00' });
    const file = async () => times((await send('sam', 'GET', `/celebrations/${c.id}/event.ics`)).body);
    expect(await file()).toEqual(['20261220T103000Z 20261220T160000Z']);
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { timeZone: 'America/New_York' });
    expect(await file()).toEqual(['20261221T003000Z 20261221T060000Z']);
    expect((await send('sam', 'GET', '/celebrations')).json().upcoming.find((x: { id: string }) => x.id === c.id).time).toEqual({ from: '19:30', to: '01:00' });
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { timeZone: null });
    expect(await file()).toEqual(['20261220T183000Z 20261221T000000Z']);
  });

  it('follow its zone\'s summer time, on the day itself', async () => {
    // New York moves to summer time on 8 March 2027: 18:00 there is 23:00Z before and 22:00Z after.
    const c = await add({ timeZone: 'America/New_York', date: '2027-03-06' });
    const pick = (date: string) => send('alex', 'PUT', `/celebrations/${c.id}/day`, { date, from: '18:00', to: '20:00' });
    const file = async () => times((await send('sam', 'GET', `/celebrations/${c.id}/event.ics`)).body);
    expect((await pick('2027-03-06')).statusCode).toBe(200);
    expect(await file()).toEqual(['20270306T230000Z 20270307T010000Z']);
    expect((await pick('2027-03-20')).statusCode).toBe(200);
    expect(await file()).toEqual(['20270320T220000Z 20270321T000000Z']);
  });
});

describe('a guest', () => {
  it('never reads a celebration\'s zone: their page and file stay on the household\'s day, all day', async () => {
    expect((await send('alex', 'PATCH', '/celebrations/c_xmas', { timeZone: 'Asia/Tokyo' })).statusCode).toBe(200);
    const token = (await send('alex', 'POST', '/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json().url.split('#')[1] as string;
    const s = await built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token }, headers: { origin: ORIGIN } });
    const cookie = String([s.headers['set-cookie']].flat()[0]).split(';')[0]!;
    const headers = { cookie, 'x-keepsake-link': s.json().link as string };
    const page = await built.app.inject({ url: '/api/guest', headers });
    expect(page.statusCode, page.body).toBe(200);
    expect(page.body).not.toMatch(/Tokyo/);
    const file = (await built.app.inject({ url: '/api/guest/event.ics', headers })).body;
    expect(file).toContain('DTSTART;VALUE=DATE:');
    expect(file).not.toMatch(/Tokyo/);
  });
});
