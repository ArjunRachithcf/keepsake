// Guests and calendars under a home server's edge (contracts/edge-paths-v1.md): off until the edge's exact promise is
// set, then the same flow as standalone, refused without the client's address; and each budget of tries is its own.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { EDGE_CALENDARS, EDGE_GUESTS, loadConfig, type Config } from '../src/config';
import type { Db } from '../src/db/open';
import { fakeWebAuthn, hl, homerslab, household, ORIGIN, sessionCookie, standalone, withDraws, withM4 } from './helpers';

const PROXY = '127.0.0.1';
const ALEX = hl('hl-alex', 'Alex', 'admin');
const ON = { KEEPSAKE_EDGE_GUESTS: EDGE_GUESTS, KEEPSAKE_EDGE_CALENDARS: EDGE_CALENDARS };
const base = { KEEPSAKE_MODE: 'homerslab', KEEPSAKE_EDGE_IDENTITY: 'homerslab-v1', KEEPSAKE_TRUSTED_PROXY: PROXY, KEEPSAKE_ORIGIN: ORIGIN, KEEPSAKE_DATA_DIR: '/nonexistent' };

let db: Db;
let built: BuiltApp;
beforeEach(() => { db = withM4(withDraws(household())); });
afterEach(async () => { await built?.app.close(); });
const up = async (cfg: Config) => { built = await buildApp(cfg, db, { webauthn: fakeWebAuthn() }); };
const send = (method: 'GET' | 'POST' | 'PUT', url: string, headers: Record<string, string> = {}, payload?: object, remoteAddress = PROXY) =>
  built.app.inject({ method, url, payload, remoteAddress, headers: { ...(method === 'GET' ? {} : { origin: ORIGIN }), ...headers } });
const via = (ip: string) => ({ 'x-forwarded-for': ip });

describe('the settings', () => {
  it('standalone: both on, and the edge\'s settings refused; homerslab: off unless the exact promise is set', () => {
    expect(standalone()).toMatchObject({ guestLinks: true, calendarLinks: true });
    for (const v of [undefined, '']) expect(loadConfig({ ...base, KEEPSAKE_EDGE_GUESTS: v, KEEPSAKE_EDGE_CALENDARS: v })).toMatchObject({ guestLinks: false, calendarLinks: false });
    expect(loadConfig({ ...base, KEEPSAKE_EDGE_GUESTS: EDGE_GUESTS })).toMatchObject({ guestLinks: true, calendarLinks: false });
    expect(loadConfig({ ...base, KEEPSAKE_EDGE_CALENDARS: EDGE_CALENDARS })).toMatchObject({ guestLinks: false, calendarLinks: true });
    for (const k of ['KEEPSAKE_EDGE_GUESTS', 'KEEPSAKE_EDGE_CALENDARS']) {
      for (const v of ['on', 'true', 'homerslab-guests-v2', ' ']) expect(() => loadConfig({ ...base, [k]: v }), `${k}=${v}`).toThrow(k);
      expect(() => standalone({ [k]: k === 'KEEPSAKE_EDGE_GUESTS' ? EDGE_GUESTS : EDGE_CALENDARS })).toThrow(/homerslab mode only/);
    }
  });

  it('the household\'s answer says what works', async () => {
    await up(homerslab(PROXY));
    expect((await send('GET', '/api/household', ALEX)).json()).toMatchObject({ guestLinks: false, calendarLinks: false });
    await built.app.close();
    await up(homerslab(PROXY, ON));
    expect((await send('GET', '/api/household', ALEX)).json()).toMatchObject({ guestLinks: true, calendarLinks: true });
  });
});

describe('guests through the edge', () => {
  it('a link is made and opened, the guest claims; without the client\'s address, or past the edge, it is refused', async () => {
    await up(homerslab(PROXY, ON));
    const made = await send('POST', '/api/people/p_robin/links', ALEX, { label: 'Godmother' });
    expect(made.statusCode, made.body).toBe(201);
    const token = made.json().url.split('#')[1];
    const off = [409, { error: 'guest links are off until guests can reach Keepsake' }];
    for (const [headers, from] of [[{}, PROXY], [via('not an address'), PROXY], [via('198.51.100.7'), '203.0.113.9']] as const) {
      const r = await send('POST', '/api/guest/session', headers, { token }, from);
      expect([r.statusCode, r.json()]).toEqual(off);
    }
    const open = await send('POST', '/api/guest/session', via('198.51.100.7'), { token });
    expect(open.statusCode, open.body).toBe(200);
    const guest = { cookie: String([open.headers['set-cookie']].flat()[0]).split(';')[0]!, 'x-keepsake-link': open.json().link, ...via('198.51.100.7') };
    expect((await send('GET', '/api/guest', guest)).json()).toMatchObject({ kind: 'share', person: { name: 'Robin' } });
    expect((await send('PUT', '/api/guest/name', guest, { name: 'Ada' })).statusCode).toBe(200);
    // The guest's cookie is nobody of the household.
    expect((await send('GET', '/api/household', guest)).statusCode).toBe(401);
    // And the person, where the edge does name them, still cannot.
    expect((await send('POST', '/api/guest/session', { ...hl('hl-robin', 'Robin', 'adult'), ...via('198.51.100.8') }, { token })).statusCode).not.toBe(200);
  });
});

describe('calendars through the edge', () => {
  it('a link is made and read without a person; switched off again, it opens nothing', async () => {
    await up(homerslab(PROXY, ON));
    const made = await send('POST', '/api/calendar', ALEX, { celebrations: true, birthdays: true, giftDays: false });
    expect(made.statusCode, made.body).toBe(201);
    const path = new URL(made.json().url).pathname;
    expect(path).toMatch(/^\/api\/calendar\/[^/]+\/keepsake\.ics$/);
    const read = await send('GET', path, via('198.51.100.7'));
    expect(read.statusCode).toBe(200);
    expect(read.body).toMatch(/^BEGIN:VCALENDAR/);
    await built.app.close();
    await up(homerslab(PROXY));
    expect((await send('GET', path, via('198.51.100.7'))).statusCode).toBe(404);
  });
});

describe('each budget is its own', () => {
  const signIn = (ip: string) => send('POST', '/api/auth/sign-in/options', {}, {}, ip);
  const open = (ip: string) => send('POST', '/api/guest/session', {}, { token: 'z'.repeat(43) }, ip);
  const ip = (i: number) => `198.51.${100 + Math.floor(i / 200)}.${1 + (i % 200)}`;

  it('a flood of guest links, from one address or many, keeps nobody from signing in', async () => {
    await up(standalone());
    const one = [];
    for (let i = 0; i < 21; i++) one.push((await open('203.0.113.5')).statusCode);
    expect(one).toEqual([...Array(20).fill(401), 429]);
    let last = 0;
    for (let i = 0; i < 290; i++) last = (await open(ip(i))).statusCode;
    expect(last).toBe(429);
    expect((await signIn('203.0.113.5')).statusCode).toBe(200);
  });

  it('calendars: 60 a minute per client, and sign-in goes on', async () => {
    await up(standalone());
    const codes = [];
    for (let i = 0; i < 61; i++) codes.push((await send('GET', `/api/calendar/${'z'.repeat(43)}/keepsake.ics`, {}, undefined, '203.0.113.5')).statusCode);
    expect([codes[0], codes[59], codes[60]]).toEqual([404, 404, 429]);
    expect((await signIn('203.0.113.5')).statusCode).toBe(200);
  });

  it('one guest changes at most 60 things a minute; reading and another guest go on', async () => {
    await up(standalone());
    const alex = { cookie: sessionCookie(db, 'p_alex') };
    const guest = async (label: string) => {
      const made = (await send('POST', '/api/people/p_robin/links', alex, { label })).json();
      const r = await send('POST', '/api/guest/session', {}, { token: made.url.split('#')[1] });
      return { cookie: String([r.headers['set-cookie']].flat()[0]).split(';')[0]!, 'x-keepsake-link': r.json().link };
    };
    const [a, b] = [await guest('A'), await guest('B')];
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await send('PUT', '/api/guest/name', a, { name: `Ada ${i}` })).statusCode;
    expect(last).toBe(429);
    expect((await send('GET', '/api/guest', a)).statusCode).toBe(200);
    expect((await send('PUT', '/api/guest/name', b, { name: 'Bea' })).statusCode).toBe(200);
  });
});
