// The edge's addresses under HomersLab (KEEPSAKE_SIGN_OUT_URL, KEEPSAKE_INVITE_URL, KEEPSAKE_SIGN_IN_URL,
// KEEPSAKE_JOIN_URL): homerslab only, a path on this origin or an https address and nothing else, refused at start;
// signing out reaches everyone, inviting admins only, signing in and asking to join anyone at the public welcome
// (ADR 0014, 0020); and a device leaving for the edge's sign-out can end its push subscription as the person it was for.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { ORIGIN, TEST_P256DH, hl, homerslab, household, sessionCookie, standalone } from './helpers';

const HL = { KEEPSAKE_MODE: 'homerslab', KEEPSAKE_ORIGIN: ORIGIN, KEEPSAKE_EDGE_IDENTITY: 'homerslab-v1', KEEPSAKE_TRUSTED_PROXY: '10.0.0.1' };
const KEYS = ['KEEPSAKE_SIGN_OUT_URL', 'KEEPSAKE_INVITE_URL', 'KEEPSAKE_SIGN_IN_URL', 'KEEPSAKE_JOIN_URL'] as const;

describe('config: the edge\'s addresses', () => {
  it('unset or empty: none', () => {
    expect(loadConfig(HL)).toMatchObject({ signOutUrl: null, inviteUrl: null, signInUrl: null, joinUrl: null });
    expect(loadConfig({ ...HL, KEEPSAKE_SIGN_OUT_URL: '', KEEPSAKE_INVITE_URL: '', KEEPSAKE_SIGN_IN_URL: '', KEEPSAKE_JOIN_URL: '' }))
      .toMatchObject({ signOutUrl: null, inviteUrl: null, signInUrl: null, joinUrl: null });
  });

  it('a path on this origin, or an https address', () => {
    const c = loadConfig({ ...HL, KEEPSAKE_SIGN_OUT_URL: '/outpost.goauthentik.io/sign_out', KEEPSAKE_INVITE_URL: 'https://home.example/people/invite?app=keepsake#new' });
    expect(c.signOutUrl).toBe('/outpost.goauthentik.io/sign_out');
    expect(c.inviteUrl).toBe('https://home.example/people/invite?app=keepsake#new');
    expect(loadConfig({ ...HL, KEEPSAKE_SIGN_OUT_URL: 'https://auth.example:9443/if/flow/default-invalidation-flow/' }).signOutUrl)
      .toBe('https://auth.example:9443/if/flow/default-invalidation-flow/');
    expect(loadConfig({ ...HL, KEEPSAKE_SIGN_OUT_URL: '/' }).signOutUrl).toBe('/');
    expect(loadConfig({ ...HL, KEEPSAKE_SIGN_IN_URL: '/outpost.goauthentik.io/start?rd=/' }).signInUrl).toBe('/outpost.goauthentik.io/start?rd=/');
    expect(loadConfig({ ...HL, KEEPSAKE_JOIN_URL: 'https://auth.example/source/oauth/login/google/' }).joinUrl).toBe('https://auth.example/source/oauth/login/google/');
    expect(loadConfig({ ...HL, KEEPSAKE_JOIN_URL: '/join' }).joinUrl).toBe('/join');
  });

  it.each(KEYS)('%s: anything else is refused at start', (key) => {
    const bad = [
      'javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'data:text/html,hi', 'vbscript:x',
      'http://auth.example/sign_out', 'HTTP://auth.example/', 'ftp://auth.example/',
      '//evil.example/sign_out', '/\\evil.example', '\\\\evil.example', '/ok\\..\\x', '///evil.example',
      'https://user:pw@auth.example/', 'https://', 'https:///x', 'https://auth.example/a b', 'https:auth.example',
      'sign_out', 'outpost.goauthentik.io/sign_out', ' /sign_out', '/sign_out ', '/sign\tout', '/sign\nout', '/sign\rout',
      '/a\u0000b', '/a\u007fb', '/a\u0085b', '/a b', '/a b', `/${'a'.repeat(2000)}`,
    ];
    for (const v of bad) expect(() => loadConfig({ ...HL, [key]: v }), JSON.stringify(v)).toThrow(new RegExp(`${key} must be a path on this origin`));
  });

  it.each(KEYS)('%s: homerslab only; standalone refuses to start with it', (key) => {
    expect(() => standalone({ [key]: '/sign_out' })).toThrow(new RegExp(`${key} is for homerslab mode only`));
    expect(() => standalone({ [key]: 'https://auth.example/' })).toThrow(/homerslab mode only/);
    expect(() => standalone({ [key]: '' })).not.toThrow();
  });

  it('the manifest documents each, as optional config HomersLab gives (never set by Keepsake itself)', () => {
    const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
    for (const k of KEYS) {
      expect(m.config.find((c: { key: string }) => c.key === k), k).toMatchObject({ optional: true });
      expect(Object.keys(m.env), k).not.toContain(k);
    }
  });
});

describe('config: the name of what signs people in (KEEPSAKE_EDGE_NAME)', () => {
  it('unset, empty or only spaces: Homeward', () => {
    expect(loadConfig(HL).edgeName).toBe('Homeward');
    expect(loadConfig({ ...HL, KEEPSAKE_EDGE_NAME: '' }).edgeName).toBe('Homeward');
    expect(loadConfig({ ...HL, KEEPSAKE_EDGE_NAME: '   ' }).edgeName).toBe('Homeward');
    expect(standalone().edgeName).toBe('Homeward');
  });

  it('a name people read: letters, digits, spaces and . - \' up to 40, trimmed', () => {
    for (const [v, want] of [
      ['Rachith', 'Rachith'], ['  Rachith  ', 'Rachith'], ['The Rachiths\' Home', 'The Rachiths\' Home'], ['Zoë-Müller 2', 'Zoë-Müller 2'],
      ['St. Gallen', 'St. Gallen'], ['Zoe\u0308', 'Zoë'], ['a'.repeat(40), 'a'.repeat(40)], ['7', '7'],
    ] as const) expect(loadConfig({ ...HL, KEEPSAKE_EDGE_NAME: v }).edgeName, v).toBe(want);
  });

  it('anything else is refused at start', () => {
    const bad = [
      'a'.repeat(41), '<b>Home</b>', 'Home&Co', 'Home"', 'Rachith’s', 'Home/Lab', 'Home\\Lab', 'Home\tLab', 'Home\nLab',
      'Home\u0000', 'Home\u200bLab', 'Home\u202eLab', 'Home\u00a0Lab', 'Home_Lab', 'Home!', 'https://home.example', '...', "'-'",
    ];
    for (const v of bad) expect(() => loadConfig({ ...HL, KEEPSAKE_EDGE_NAME: v }), JSON.stringify(v)).toThrow(/KEEPSAKE_EDGE_NAME must be 1 to 40/);
  });

  it('homerslab only; standalone refuses to start with it', () => {
    expect(() => standalone({ KEEPSAKE_EDGE_NAME: 'Rachith' })).toThrow(/KEEPSAKE_EDGE_NAME is for homerslab mode only/);
    expect(() => standalone({ KEEPSAKE_EDGE_NAME: '' })).not.toThrow();
  });

  it('the manifest documents it, as optional config', () => {
    const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
    expect(m.config.find((c: { key: string }) => c.key === 'KEEPSAKE_EDGE_NAME')).toMatchObject({ optional: true });
    expect(Object.keys(m.env)).not.toContain('KEEPSAKE_EDGE_NAME');
  });
});

describe('GET /welcome: the sign-in and join addresses, for anyone (ADR 0014, 0020)', () => {
  const PROXY = '127.0.0.1';
  const welcome = async (cfg: ReturnType<typeof standalone>) => {
    const b = await buildApp(cfg, household());
    await b.app.ready();
    const r = await b.app.inject({ url: '/api/welcome', remoteAddress: PROXY });
    await b.app.close();
    expect(r.statusCode, r.body).toBe(200);
    return r.json();
  };

  it('under HomersLab: the address set, from the edge with no identity', async () => {
    expect(await welcome(homerslab(PROXY, { KEEPSAKE_SIGN_IN_URL: '/outpost.goauthentik.io/start?rd=/' }))).toEqual({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', joinUrl: null, edgeName: 'Homeward' });
  });

  it('under HomersLab: where someone new asks to join, as set (KEEPSAKE_JOIN_URL)', async () => {
    expect(await welcome(homerslab(PROXY, { KEEPSAKE_JOIN_URL: 'https://auth.example/source/oauth/login/google/' })))
      .toEqual({ mode: 'homerslab', signInUrl: null, joinUrl: 'https://auth.example/source/oauth/login/google/', edgeName: 'Homeward' });
  });

  it('under HomersLab: the name of what signs people in, the household\'s if set (KEEPSAKE_EDGE_NAME)', async () => {
    expect(await welcome(homerslab(PROXY, { KEEPSAKE_EDGE_NAME: 'Hearth' }))).toEqual({ mode: 'homerslab', signInUrl: null, joinUrl: null, edgeName: 'Hearth' });
  });

  it('unset under HomersLab, and always standalone: none', async () => {
    expect(await welcome(homerslab(PROXY))).toEqual({ mode: 'homerslab', signInUrl: null, joinUrl: null, edgeName: 'Homeward' });
    expect(await welcome(standalone())).toEqual({ mode: 'standalone', signInUrl: null, joinUrl: null, edgeName: null });
  });
});

describe('GET /household: who sees which address', () => {
  const PROXY = '127.0.0.1';
  let built: BuiltApp;
  let db: Db;
  beforeAll(async () => {
    db = household();
    built = await buildApp(homerslab(PROXY, { KEEPSAKE_EGRESS: 'on', KEEPSAKE_SIGN_OUT_URL: '/outpost.goauthentik.io/sign_out', KEEPSAKE_INVITE_URL: 'https://home.example/invite' }), db, { pushTransport: async () => 201 });
    await built.app.ready();
  });
  afterAll(() => built.app.close());
  const get = (h: Record<string, string>) => built.app.inject({ url: '/api/household', headers: h, remoteAddress: PROXY });

  it('an admin: both', async () => {
    const r = await get(hl('hl-alex', 'Alex', 'admin'));
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ mode: 'homerslab', signOutUrl: '/outpost.goauthentik.io/sign_out', inviteUrl: 'https://home.example/invite', edgeName: 'Homeward' });
  });

  it('a grown-up or a kid: signing out only, never the invitation', async () => {
    for (const h of [hl('hl-sam', 'Sam', 'adult'), hl('hl-mia', 'Mia', 'kid')]) {
      const r = await get(h);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ signOutUrl: '/outpost.goauthentik.io/sign_out', inviteUrl: null });
      expect(r.body).not.toContain('home.example');
    }
  });

  it('unset under HomersLab, and always standalone: none', async () => {
    for (const cfg of [homerslab(PROXY), standalone()]) {
      const db2 = household();
      const b = await buildApp(cfg, db2);
      await b.app.ready();
      const headers = cfg.mode === 'homerslab' ? hl('hl-alex', 'Alex', 'admin') : { cookie: sessionCookie(db2, 'p_alex') };
      const r = await b.app.inject({ url: '/api/household', headers, remoteAddress: PROXY });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ signOutUrl: null, inviteUrl: null, edgeName: cfg.mode === 'homerslab' ? 'Homeward' : null });
      await b.app.close();
    }
  });

  it('the household\'s name for what signs people in reaches everyone signed in, and the edge\'s no-role session', async () => {
    const db2 = household();
    const b = await buildApp(homerslab(PROXY, { KEEPSAKE_EDGE_NAME: 'Rachith' }), db2);
    await b.app.ready();
    for (const h of [hl('hl-alex', 'Alex', 'admin'), hl('hl-mia', 'Mia', 'kid')]) {
      const r = await b.app.inject({ url: '/api/household', headers: h, remoteAddress: PROXY });
      expect(r.json(), r.body).toMatchObject({ edgeName: 'Rachith' });
    }
    const s = await b.app.inject({ url: '/api/auth/session', headers: { 'x-homerslab-person': 'hl-new', 'x-homerslab-name': 'New' }, remoteAddress: PROXY });
    expect(s.json()).toEqual({ mode: 'homerslab', signedIn: false, setupNeeded: false, edgeName: 'Rachith' });
    await b.app.close();
  });

  it('before leaving for the edge\'s sign-out, the device ends its push subscription as that person', async () => {
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/phone', keys: { p256dh: TEST_P256DH, auth: Buffer.alloc(16, 3).toString('base64url') } };
    const send = (method: 'PUT' | 'POST', url: string, body: unknown) => built.app.inject({
      method, url, payload: body as object, remoteAddress: PROXY, headers: { ...hl('hl-sam', 'Sam', 'adult'), origin: ORIGIN },
    });
    expect((await send('PUT', '/api/push/subscription', sub)).statusCode).toBeLessThan(300);
    expect(db.select().from(t.pushSubscription).all()).toHaveLength(1);
    expect((await send('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint })).statusCode).toBeLessThan(300);
    expect(db.select().from(t.pushSubscription).all()).toHaveLength(0);
  });
});
