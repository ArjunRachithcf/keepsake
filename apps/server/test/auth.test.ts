// Standalone sign-in, step by step (Philobiblos ADR 0010), with a stand-in authenticator (helpers.fakeWebAuthn). The
// first admin comes from the setup link in the data folder, never from the first visitor.
import { execFileSync } from 'node:child_process';
import { chmodSync, chownSync, existsSync, linkSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp, type BuiltApp } from '../src/app';
import { createInvite, createRecoveryLink, ensureSetupLink, findInvite, SETUP_FILE, watchSetupLink } from '../src/auth/invites';
import { FRESH_MINUTES, IDLE_DAYS, createSession, liveSession } from '../src/auth/sessions';
import { hashToken } from '../src/auth/tokens';
import { Challenges } from '../src/auth/webauthn';
import { loadConfig, type Config } from '../src/config';
import { openDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, fakeWebAuthn, household, sessionCookie } from './helpers';
import { refusal } from '../src/errors';

const H = { origin: ORIGIN };
/** Another account's uid, and whether this run can really give a file to it (root with CAP_CHOWN, say in CI). */
const OTHER_UID = 65534;
const CAN_CHOWN = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-chown-'));
  try {
    const f = join(dir, 'probe');
    writeFileSync(f, '');
    chownSync(f, OTHER_UID, OTHER_UID);
    return statSync(f).uid === OTHER_UID && process.getuid?.() !== OTHER_UID;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();
let cfg: Config;
let db: Db;
let app: BuiltApp['app'];

beforeEach(async () => {
  cfg = loadConfig({ KEEPSAKE_MODE: 'standalone', KEEPSAKE_DATA_DIR: mkdtempSync(join(tmpdir(), 'keepsake-auth-')), KEEPSAKE_KEYS_DIR: join(mkdtempSync(join(tmpdir(), 'keepsake-keys-')), 'keys') });
  db = openDb(':memory:');
  app = (await buildApp(cfg, db, { webauthn: fakeWebAuthn() })).app;
});
afterEach(() => app.close());

const post = (url: string, payload?: object, headers: Record<string, string> = {}) => app.inject({ method: 'POST', url, payload, headers: { ...H, ...headers } });
async function enrol(token: string, name?: string, credId = 'cred-1') {
  const o = await post('/api/auth/enrol/options', { token, ...(name ? { name } : {}) });
  expect(o.statusCode, o.body).toBe(200);
  const { challengeId, options } = o.json();
  return post('/api/auth/enrol/verify', { challengeId, response: { id: credId, challenge: options.challenge }, label: 'Laptop' });
}
const cookieOf = (res: { cookies: { name: string; value: string }[] }) => {
  const c = res.cookies.find((x) => x.name === '__Host-keepsake_session');
  return c ? `__Host-keepsake_session=${c.value}` : '';
};
const setupToken = () => readFileSync(join(cfg.keysDir, SETUP_FILE), 'utf8').trim().split('#')[1]!;

describe('the first admin', () => {
  it('an empty install has no admin and lets nobody in; the setup link is in a private file, used once, then removed', async () => {
    expect((await app.inject({ url: '/api/household' })).statusCode).toBe(401);
    const file = ensureSetupLink(db, cfg)!;
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, 'utf8')).toMatch(new RegExp(`^${ORIGIN}/setup#[A-Za-z0-9_-]{43}\\n$`));
    expect((await app.inject({ url: '/api/auth/session' })).json()).toEqual({ mode: 'standalone', signedIn: false, setupNeeded: true });

    const token = setupToken();
    const res = await enrol(token, 'Alex');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ signedIn: true, person: { name: 'Alex', role: 'admin', signsIn: true } });
    expect(res.cookies.find((c) => c.name === '__Host-keepsake_session')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(existsSync(file)).toBe(false);
    expect((await app.inject({ url: '/api/household', headers: { cookie: cookieOf(res) } })).json().me.role).toBe('admin');
    // The first admin joins the circle that takes new people, as everyone after them (ADR 0018, slice 4.1a).
    expect(db.select({ circleId: t.circleMember.circleId, steward: t.circleMember.steward }).from(t.circleMember).all()).toEqual([{ circleId: t.FAMILY_CIRCLE, steward: 0 }]);
    expect((await post('/api/auth/enrol/options', { token, name: 'Mallory' })).statusCode).toBe(401);
    expect(ensureSetupLink(db, cfg)).toBeNull();
  });

  it('the session cookie is __Host- only: one a sibling subdomain could plant (no prefix) is no session (Gate routes L1)', async () => {
    db.insert(t.person).values({ id: 'p_robin', name: 'Robin', role: 'adult', createdAt: new Date().toISOString() }).run();
    const live = createSession(db, 'p_robin').token;
    const session = (cookie: string) => app.inject({ url: '/api/auth/session', headers: { cookie } }).then((r) => r.json().signedIn);
    expect([await session(`keepsake_session=${live}`), await session(`__Host-keepsake_session=${live}`)]).toEqual([false, true]);
  });

  it('a restart keeps an unused, unexpired setup link: the one someone was sent still works', () => {
    const file = ensureSetupLink(db, cfg)!;
    const first = setupToken();
    expect(ensureSetupLink(db, cfg)).toBe(file);
    expect(ensureSetupLink(db, cfg, new Date(Date.now() + 23 * 3_600_000))).toBe(file);
    expect(setupToken()).toBe(first);
    expect(findInvite(db, first)).not.toBeNull();
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('a restart replaces a setup link that expired, or whose file is gone, changed or holds another link', () => {
    ensureSetupLink(db, cfg);
    const first = setupToken();
    // expired: a fresh one, and the old one stops working
    ensureSetupLink(db, cfg, new Date(Date.now() + 25 * 3_600_000));
    const second = setupToken();
    expect(second).not.toBe(first);
    expect(findInvite(db, first)).toBeNull();
    // the file gone
    const file = join(cfg.keysDir, SETUP_FILE);
    rmSync(file);
    ensureSetupLink(db, cfg);
    const third = setupToken();
    expect(third).not.toBe(second);
    expect(findInvite(db, second)).toBeNull();
    // the file changed to a token that is no open setup invite
    writeFileSync(file, `${ORIGIN}/setup#${'Z'.repeat(43)}\n`);
    ensureSetupLink(db, cfg);
    expect(setupToken()).not.toBe('Z'.repeat(43));
    expect(findInvite(db, third)).toBeNull();
    // another origin in the file (KEEPSAKE_ORIGIN changed): a fresh link at the new address
    const token = setupToken();
    writeFileSync(file, `https://elsewhere.example/setup#${token}\n`);
    ensureSetupLink(db, cfg);
    expect(readFileSync(file, 'utf8')).toMatch(new RegExp(`^${ORIGIN}/setup#`));
    expect(findInvite(db, token)).toBeNull();
  });

  it('the setup page can tell a good link from a replaced or used one before a name is typed (400 against 401)', async () => {
    ensureSetupLink(db, cfg);
    const first = setupToken();
    expect((await post('/api/auth/enrol/options', { token: first })).statusCode).toBe(400);
    ensureSetupLink(db, cfg, new Date(Date.now() + 25 * 3_600_000));
    const replaced = await post('/api/auth/enrol/options', { token: first });
    expect([replaced.statusCode, replaced.json()]).toEqual([401, refusal('link_gone')]);
    // asking without a name spends nothing: the newest link still works
    expect((await enrol(setupToken(), 'Alex')).statusCode).toBe(200);
  });

  it('a used setup link is not replaced at a restart: the household has its admin, and the file is gone', async () => {
    ensureSetupLink(db, cfg);
    expect((await enrol(setupToken(), 'Alex')).statusCode).toBe(200);
    expect(ensureSetupLink(db, cfg)).toBeNull();
    expect(existsSync(join(cfg.keysDir, SETUP_FILE))).toBe(false);
  });

  it('a link planted at the path is not followed (nor kept): a fresh link replaces it, even one to the live link', () => {
    ensureSetupLink(db, cfg);
    const first = setupToken();
    const file = join(cfg.keysDir, SETUP_FILE);
    // someone moves the file away and puts a symlink to it in its place: it holds the live link, 0600, one link
    const target = join(cfg.keysDir, 'elsewhere.txt');
    const live = readFileSync(file, 'utf8');
    writeFileSync(target, live, { mode: 0o600 });
    rmSync(file);
    symlinkSync(target, file);
    ensureSetupLink(db, cfg);
    // the next write removes the symlink, not its target, and the planted link is void
    expect(lstatSync(file).isSymbolicLink()).toBe(false);
    expect(readFileSync(target, 'utf8')).toBe(live);
    expect(findInvite(db, first)).toBeNull();
    expect(findInvite(db, setupToken())).not.toBeNull();
  });

  it('a file holding another kind of open link (an admin\'s invite) at /setup is not kept as the setup link', () => {
    ensureSetupLink(db, cfg);
    const setup = setupToken();
    db.insert(t.person).values({ id: 'p_sam', name: 'Sam', role: 'adult', createdAt: new Date().toISOString() }).run();
    const invite = createInvite(db, cfg, { kind: 'admin', personId: 'p_sam' });
    const file = join(cfg.keysDir, SETUP_FILE);
    rmSync(file);
    writeFileSync(file, `${ORIGIN}/setup#${invite.token}\n`, { mode: 0o600 });
    ensureSetupLink(db, cfg);
    expect([setupToken() === invite.token, setupToken() === setup]).toEqual([false, false]);
    expect(findInvite(db, setupToken())?.kind).toBe('setup');
  });

  describe('a kept link file must be exactly as Keepsake wrote it (PR #17 review, M1); otherwise a fresh 0600 file, old link void', () => {
    const file = () => join(cfg.keysDir, SETUP_FILE);
    // What matters, not inode numbers (a filesystem may hand the same number to the new file at once): a new token in
    // the file, the old one refused (401), the file 0600 with one link.
    const replaced = async (first: string) => {
      ensureSetupLink(db, cfg);
      const st = lstatSync(file());
      expect(st.isFile()).toBe(true);
      expect(st.mode & 0o777).toBe(0o600);
      expect(st.nlink).toBe(1);
      expect(st.uid).toBe(process.getuid?.());
      expect(setupToken()).not.toBe(first);
      expect(findInvite(db, first)).toBeNull();
      const old = await post('/api/auth/enrol/options', { token: first });
      expect([old.statusCode, old.json()]).toEqual([401, refusal('link_gone')]);
      expect((await post('/api/auth/enrol/options', { token: setupToken() })).statusCode).toBe(400);
    };
    const start = () => { ensureSetupLink(db, cfg); return setupToken(); };

    it('kept as written: the same link, 0600, one link', () => {
      const first = start();
      ensureSetupLink(db, cfg);
      const st = statSync(file());
      expect([setupToken(), st.mode & 0o777, st.nlink]).toEqual([first, 0o600, 1]);
      expect(findInvite(db, first)?.kind).toBe('setup');
    });
    it('widened to 644 (or any group or other bit): replaced', async () => {
      for (const mode of [0o644, 0o640, 0o604, 0o601]) {
        const first = start();
        chmodSync(file(), mode);
        await replaced(first);
      }
    });
    it('a hard link to it elsewhere: replaced, and the copy holds a void link', async () => {
      const first = start();
      const copy = join(cfg.keysDir, 'copy.txt');
      linkSync(file(), copy);
      await replaced(first);
      expect(readFileSync(copy, 'utf8')).toContain(first);
    });
    it('a FIFO at the path: no hang at start, replaced', async () => {
      const first = start();
      rmSync(file());
      execFileSync('mkfifo', ['-m', '600', file()]);
      await replaced(first);
    });
    it('a big file starting with the live link: replaced', async () => {
      const first = start();
      const live = readFileSync(file(), 'utf8');
      rmSync(file());
      writeFileSync(file(), live + 'x'.repeat(4096), { mode: 0o600 });
      await replaced(first);
    });
    it.skipIf(!CAN_CHOWN)('owned by another user: replaced', async () => {
      const first = start();
      chownSync(file(), OTHER_UID, OTHER_UID);
      expect(statSync(file()).uid).toBe(OTHER_UID);
      await replaced(first);
    });
  });

  it('while Keepsake runs, a link that expires is replaced in the file (PR #17 review, L2)', () => {
    vi.useFakeTimers();
    try {
      let now = new Date();
      ensureSetupLink(db, cfg, now);
      const first = setupToken();
      const written: string[] = [];
      const stop = watchSetupLink(db, cfg, { written: (f) => written.push(f), failed: (e) => { throw e; }, everyMs: 1000, now: () => now });
      now = new Date(now.getTime() + 23 * 3_600_000);
      vi.advanceTimersByTime(1000);
      expect([written.length, setupToken()]).toEqual([0, first]);
      now = new Date(now.getTime() + 2 * 3_600_000);
      vi.advanceTimersByTime(1000);
      expect(written).toEqual([join(cfg.keysDir, SETUP_FILE)]);
      expect(setupToken()).not.toBe(first);
      expect(findInvite(db, setupToken(), now)?.kind).toBe('setup');
      // the new one is kept at the next checks
      const second = setupToken();
      vi.advanceTimersByTime(3000);
      expect([written.length, setupToken()]).toEqual([1, second]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('deleting the link file alone voids its link within a minute, no restart (PR #17 re-review, L-b)', () => {
    vi.useFakeTimers();
    try {
      ensureSetupLink(db, cfg);
      const first = setupToken();
      const written: string[] = [];
      const stop = watchSetupLink(db, cfg, { written: (f) => written.push(f), failed: (e) => { throw e; } });
      rmSync(join(cfg.keysDir, SETUP_FILE));
      vi.advanceTimersByTime(60_000);
      stop();
      expect(written).toHaveLength(1);
      expect(findInvite(db, first)).toBeNull();
      expect(findInvite(db, setupToken())?.kind).toBe('setup');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the watch does nothing once the household has its admin (the file is removed as at a start)', async () => {
    vi.useFakeTimers();
    try {
      ensureSetupLink(db, cfg);
      const written: string[] = [];
      const stop = watchSetupLink(db, cfg, { written: (f) => written.push(f), failed: (e) => { throw e; }, everyMs: 1000 });
      vi.useRealTimers();
      expect((await enrol(setupToken(), 'Alex')).statusCode).toBe(200);
      vi.useFakeTimers();
      stop();
      expect(written).toEqual([]);
      expect(existsSync(join(cfg.keysDir, SETUP_FILE))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('needs a name; a wrong or reused challenge fails', async () => {
    ensureSetupLink(db, cfg);
    expect((await post('/api/auth/enrol/options', { token: setupToken() })).statusCode).toBe(400);
    const o = (await post('/api/auth/enrol/options', { token: setupToken(), name: 'Alex' })).json();
    expect((await post('/api/auth/enrol/verify', { challengeId: o.challengeId, response: { id: 'c', challenge: 'other' } })).statusCode).toBe(401);
    expect((await post('/api/auth/enrol/verify', { challengeId: o.challengeId, response: { id: 'c', challenge: o.options.challenge } })).statusCode).toBe(401);
  });
});

describe('sign-in', () => {
  async function adminWithPasskey() {
    ensureSetupLink(db, cfg);
    await enrol(setupToken(), 'Alex', 'cred-alex');
  }

  it('a sign-in clears this browser\'s guest cookie and ends its guest sessions (review L-2)', async () => {
    await adminWithPasskey();
    const alex = db.select().from(t.person).get()!.id;
    db.insert(t.guestLink).values({ id: 'l_x', kind: 'share', personId: alex, label: 'x', tokenHash: 'h', createdAt: new Date().toISOString(), approvedAt: new Date().toISOString() }).run();
    const now = new Date().toISOString();
    const device = 'd'.repeat(43);
    db.insert(t.guestSession).values([
      { id: 's1', linkId: 'l_x', deviceHash: hashToken(device), createdAt: now, lastSeenAt: now, expiresAt: '2999-01-01T00:00:00.000Z' },
      { id: 's2', linkId: 'l_x', deviceHash: hashToken('e'.repeat(43)), createdAt: now, lastSeenAt: now, expiresAt: '2999-01-01T00:00:00.000Z' },
    ]).run();
    const o = (await post('/api/auth/sign-in/options')).json();
    const res = await post('/api/auth/sign-in/verify', { challengeId: o.challengeId, response: { id: 'cred-alex', challenge: o.options.challenge } }, { cookie: `__Host-keepsake_guest=${device}` });
    expect(res.statusCode, res.body).toBe(200);
    const cleared = [res.headers['set-cookie']].flat().map(String).find((c) => c.startsWith('__Host-keepsake_guest=;'))!;
    // With the attributes it was set with, or a browser ignores the clearing of a __Host- cookie (fifth review, L-a).
    for (const a of ['Max-Age=0', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']) expect(cleared.split('; '), a).toContain(a);
    expect(db.select().from(t.guestSession).all().map((x) => x.id)).toEqual(['s2']);
  });

  it('a passkey signs in, sign-out ends the session', async () => {
    await adminWithPasskey();
    const o = (await post('/api/auth/sign-in/options')).json();
    const res = await post('/api/auth/sign-in/verify', { challengeId: o.challengeId, response: { id: 'cred-alex', challenge: o.options.challenge } });
    expect(res.statusCode, res.body).toBe(200);
    const cookie = cookieOf(res);
    expect((await app.inject({ url: '/api/household', headers: { cookie } })).statusCode).toBe(200);
    expect(db.select().from(t.passkey).where(eq(t.passkey.id, 'cred-alex')).get()!.counter).toBe(1);
    expect((await post('/api/auth/sign-out', undefined, { cookie })).statusCode).toBe(204);
    expect((await app.inject({ url: '/api/household', headers: { cookie } })).statusCode).toBe(401);
  });

  it('an unknown passkey and a bad signature get the same answer', async () => {
    await adminWithPasskey();
    for (const response of [{ id: 'nobody', challenge: 'x' }, { id: 'cred-alex', challenge: 'wrong' }]) {
      const o = (await post('/api/auth/sign-in/options')).json();
      const res = await post('/api/auth/sign-in/verify', { challengeId: o.challengeId, response });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual(refusal('passkey_no_match'));
    }
  });

  it('a kid signs in with their own passkey', async () => {
    await adminWithPasskey();
    db.insert(t.person).values({ id: 'p_kid', name: 'Mia', role: 'kid', createdAt: new Date().toISOString() }).run();
    db.insert(t.passkey).values({ id: 'cred-kid', personId: 'p_kid', publicKey: Buffer.from([1]), label: 'x', createdAt: new Date().toISOString() }).run();
    const o = (await post('/api/auth/sign-in/options')).json();
    const res = await post('/api/auth/sign-in/verify', { challengeId: o.challengeId, response: { id: 'cred-kid', challenge: o.options.challenge } });
    expect(res.json().person).toMatchObject({ name: 'Mia', role: 'kid' });
  });

  it('sign-in steps are rate limited', async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await post('/api/auth/sign-in/options')).statusCode;
    expect(last).toBe(429);
  });

  it('one address cannot use up another\'s budget: refused tries do not count towards the global 300', async () => {
    const from = (remoteAddress: string) => app.inject({ method: 'POST', url: '/api/auth/sign-in/options', headers: H, remoteAddress });
    // 400 tries from one address: 20 let through, the rest refused by its own limit (and not counted globally).
    const flood = [];
    for (let i = 0; i < 400; i++) flood.push((await from('192.0.2.7')).statusCode);
    expect(flood.filter((c) => c === 200)).toHaveLength(20);
    // Another client still has all of its own 20.
    const other = [];
    for (let i = 0; i < 20; i++) other.push((await from('198.51.100.9')).statusCode);
    expect(other.every((c) => c === 200)).toBe(true);
  });

  it('the four sign-in steps share one budget of 20 a minute per client (Gate routes L3), and guests opening a link have their own', async () => {
    const routes = ['/api/auth/sign-in/options', '/api/auth/sign-in/verify', '/api/auth/enrol/options', '/api/auth/enrol/verify'];
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) codes.push((await app.inject({ method: 'POST', url: routes[i % 4]!, headers: H, payload: {}, remoteAddress: '192.0.2.44' })).statusCode);
    expect([codes.slice(0, 20).includes(429), codes.slice(20)]).toEqual([false, [429, 429, 429, 429, 429]]);
    // Used up for the family's steps, not for a guest's (2026-12-25; test/edge-paths.test.ts has the other way round).
    expect((await app.inject({ method: 'POST', url: '/api/guest/session', headers: H, payload: {}, remoteAddress: '192.0.2.44' })).statusCode).toBe(401);
  });

  it('IPv6 counts by /64: one host cannot spread its tries over its addresses', async () => {
    const from = (remoteAddress: string) => app.inject({ method: 'POST', url: '/api/auth/sign-in/options', headers: H, remoteAddress });
    const codes = [];
    for (let i = 0; i < 21; i++) codes.push((await from(`2001:db8:7:7::${(i + 1).toString(16)}`)).statusCode);
    expect(codes.at(-1)).toBe(429);
    expect((await from('2001:db8:7:8::1')).statusCode).toBe(200);
  });
});

describe('invites', () => {
  let hh: Db;
  let a: BuiltApp['app'];
  beforeEach(async () => { hh = household(); a = (await buildApp(cfg, hh, { webauthn: fakeWebAuthn() })).app; });
  afterEach(() => a.close());
  const call = (url: string, cookie: string, payload?: object) => a.inject({ method: 'POST', url, payload, headers: { ...H, cookie } });
  async function enrolWith(token: string, credId: string) {
    const o = (await call('/api/auth/enrol/options', '', { token })).json();
    return call('/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: credId, challenge: o.options.challenge }, label: 'Phone' });
  }
  const stale = (personId: string) => `__Host-keepsake_session=${createSession(hh, personId, null, new Date(Date.now() - (FRESH_MINUTES + 1) * 60_000)).token}`;

  it('an admin invites someone without a passkey (a kid too), with a fresh sign-in; once only', async () => {
    expect((await call('/api/people/p_sam/invites', stale('p_alex'))).statusCode).toBe(403);
    expect((await call('/api/people/p_sam/invites', sessionCookie(hh, 'p_sam'))).statusCode).toBe(403);
    const inv = await call('/api/people/p_mia/invites', sessionCookie(hh, 'p_alex'));
    expect(inv.statusCode).toBe(201);
    expect(inv.json().url).toMatch(new RegExp(`^${ORIGIN}/enrol#[A-Za-z0-9_-]{43}$`));
    const v = await enrolWith(inv.json().url.split('#')[1], 'cred-mia');
    expect(v.json().person).toMatchObject({ id: 'p_mia', role: 'kid', signsIn: true });
    expect((await call('/api/people/p_mia/invites', sessionCookie(hh, 'p_alex'))).statusCode).toBe(409);
  });

  describe('a link sent to the wrong person', () => {
    const make = async (who = 'p_alex') => (await call('/api/people/p_mia/invites', sessionCookie(hh, who))).json().url.split('#')[1] as string;
    const cancel = (who: string, of = 'p_mia') => a.inject({ method: 'DELETE', url: `/api/people/${of}/invites`, headers: { ...H, cookie: sessionCookie(hh, who) } });
    const opens = async (token: string) => (await call('/api/auth/enrol/options', '', { token })).statusCode === 200;
    const waiting = async (who: string) => (await a.inject({ url: '/api/household', headers: { cookie: sessionCookie(hh, who) } })).json().people.find((p: { id: string }) => p.id === 'p_mia').invite;

    it('stops when a new one is made', async () => {
      const [first, second] = [await make(), await make()];
      expect([await opens(first), await opens(second)]).toEqual([false, true]);
      expect((await enrolWith(second, 'cred-mia')).statusCode).toBe(200);
    });

    it('is cancelled by an admin or their parent only, even once someone has it open; it is audited, and Mia stays', async () => {
      const token = await make();
      expect((await cancel('p_robin')).statusCode).toBe(403);
      const o = (await call('/api/auth/enrol/options', '', { token })).json(); // open on the wrong person's phone
      expect((await cancel('p_alex')).statusCode).toBe(204);
      expect((await call('/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: 'cred-wrong', challenge: o.options.challenge }, label: 'Phone' })).statusCode).toBe(401);
      expect(hh.select().from(t.passkey).where(eq(t.passkey.personId, 'p_mia')).all()).toEqual([]);
      expect((await cancel('p_alex')).statusCode).toBe(204); // nothing left to cancel, nothing more audited
      expect(hh.select().from(t.audit).all().map((x) => [x.action, x.subjectId])).toEqual([['invite_created', 'p_mia'], ['invite_cancelled', 'p_mia']]);
      expect(await opens(await make())).toBe(true);
      expect((await cancel('p_alex', 'p_nobody')).statusCode).toBe(404);
    });

    it('admins and their parent see that one waits, and until when; nobody sees its address, others nothing', async () => {
      expect(await waiting('p_alex')).toBeNull();
      const token = await make();
      const w = await waiting('p_alex');
      expect(Date.parse(w.expiresAt) - Date.parse(w.createdAt)).toBeGreaterThan(6.9 * 86_400_000);
      expect(JSON.stringify(w)).not.toContain(token);
      expect(await waiting('p_robin')).toBeNull();
      await cancel('p_alex');
      expect(await waiting('p_alex')).toBeNull();
    });

    it('leaves the person\'s own links alone', async () => {
      const own = (await call('/api/me/passkeys/invite', sessionCookie(hh, 'p_alex'))).json().url.split('#')[1];
      await cancel('p_alex', 'p_alex');
      expect(await opens(own)).toBe(true);
    });
  });

  it('you add a passkey on another device with your own link; it needs a fresh sign-in', async () => {
    expect((await call('/api/me/passkeys/invite', stale('p_alex'))).statusCode).toBe(403);
    const inv = await call('/api/me/passkeys/invite', sessionCookie(hh, 'p_alex'));
    expect(inv.statusCode).toBe(201);
    expect((await enrolWith(inv.json().url.split('#')[1], 'cred-alex-phone')).json().person).toMatchObject({ id: 'p_alex' });
  });

  it('a passkey that is already enrolled answers 409', async () => {
    const inv = await call('/api/me/passkeys/invite', sessionCookie(hh, 'p_alex'));
    const v = await enrolWith(inv.json().url.split('#')[1], 'pk1');
    expect(v.statusCode).toBe(409);
  });

  it('the last admin who signs in stays; nobody removes themselves', async () => {
    const h = { ...H, cookie: sessionCookie(hh, 'p_alex') };
    expect((await a.inject({ method: 'PATCH', url: '/api/people/p_alex', headers: h, payload: { role: 'adult' } })).statusCode).toBe(409);
    expect((await a.inject({ method: 'DELETE', url: '/api/people/p_alex', headers: h })).statusCode).toBe(409);
    expect((await a.inject({ method: 'POST', url: '/api/people', headers: h, payload: { name: 'Pat', role: 'adult', extra: 1 } })).statusCode).toBe(400);
  });

  it('a recovery link is for an admin, into the same private file', () => {
    expect(() => createRecoveryLink(hh, cfg, 'p_sam')).toThrow(/no admin/);
    const file = createRecoveryLink(hh, cfg, 'p_alex');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readFileSync(file, 'utf8')).toMatch(/\/enrol#/);
  });

  // slice 2.5 review, finding 8: the page it opens is in the admin's saved language before they sign in, as every
  // other one-time link for someone is
  it('a recovery link opens in the admin\'s saved language (?l=)', () => {
    hh.update(t.person).set({ language: 'fr' }).where(eq(t.person.id, 'p_alex')).run();
    expect(readFileSync(createRecoveryLink(hh, cfg, 'p_alex'), 'utf8')).toMatch(/\/enrol\?l=fr#[A-Za-z0-9_-]{43}\n$/);
  });

  it('neither the setup link nor a recovery link is ever in the data folder (its backup), only in the keys folder (Gate routes L2)', () => {
    const empty = openDb(':memory:');
    const inData = () => readdirSync(cfg.dataDir).filter((f) => f.includes('link'));
    // One an earlier version left in data/ goes at the next write.
    writeFileSync(join(cfg.dataDir, SETUP_FILE), 'old');
    const setup = ensureSetupLink(empty, cfg)!;
    expect([dirname(setup), inData()]).toEqual([cfg.keysDir, []]);
    const recovery = createRecoveryLink(hh, cfg, 'p_alex');
    expect([dirname(recovery), inData(), statSync(cfg.keysDir).mode & 0o777]).toEqual([cfg.keysDir, [], 0o700]);
    expect(() => createRecoveryLink(hh, { ...cfg, keysDir: join(cfg.dataDir, 'keys') }, 'p_alex')).toThrow(/KEEPSAKE_KEYS_DIR/);
  });
});

describe('sessions, links and challenges expire', () => {
  it('a session ends after a week idle or 30 days', () => {
    const hh = household();
    const t0 = new Date('2026-11-01T00:00:00Z');
    const { token } = createSession(hh, 'p_alex', null, t0);
    expect(liveSession(hh, token, new Date(t0.getTime() + 86_400_000))?.personId).toBe('p_alex');
    expect(liveSession(hh, token, new Date(t0.getTime() + (IDLE_DAYS + 2) * 86_400_000))).toBeNull();
    const s2 = createSession(hh, 'p_alex', null, t0);
    for (let d = 0; d < 29; d += 5) expect(liveSession(hh, s2.token, new Date(t0.getTime() + d * 86_400_000))?.personId).toBe('p_alex');
    expect(liveSession(hh, s2.token, new Date(t0.getTime() + 31 * 86_400_000))).toBeNull();
    expect(liveSession(hh, 'not a token')).toBeNull();
  });
  it('an admin\'s invite lasts 7 days, your own link 24 hours; only the hash is stored', () => {
    const hh = household();
    const t0 = new Date('2026-11-01T00:00:00Z');
    const { token } = createInvite(hh, cfg, { kind: 'admin', personId: 'p_sam', createdBy: 'p_alex', now: t0 });
    expect(findInvite(hh, token, new Date(t0.getTime() + 6 * 86_400_000))).not.toBeNull();
    expect(findInvite(hh, token, new Date(t0.getTime() + 8 * 86_400_000))).toBeNull();
    const own = createInvite(hh, cfg, { kind: 'self', personId: 'p_alex', createdBy: 'p_alex', now: t0 });
    expect(findInvite(hh, own.token, new Date(t0.getTime() + 25 * 3_600_000))).toBeNull();
    expect(JSON.stringify(hh.select().from(t.invite).all())).not.toContain(token);
  });
  it('a challenge lasts 5 minutes and is used once', () => {
    const c = new Challenges();
    const id = c.put({ challenge: 'a', kind: 'sign-in' }, 'k', 0);
    expect(c.take(id, 'enrol', 1)).toBeNull();
    const id2 = c.put({ challenge: 'b', kind: 'sign-in' }, 'k', 0);
    expect(c.take(id2, 'sign-in', 5 * 60_000 + 1)).toBeNull();
    const id3 = c.put({ challenge: 'c', kind: 'sign-in' }, 'k', 0);
    expect(c.take(id3, 'sign-in', 1)).toMatchObject({ challenge: 'c' });
    expect(c.take(id3, 'sign-in', 2)).toBeNull();
  });
});

describe('one client cannot push out another\'s challenges', () => {
  it('each client holds 20; when all are full, the biggest holder loses its oldest', () => {
    const c = new Challenges(60_000, 30, 20);
    const mine = c.put({ challenge: 'mine', kind: 'sign-in' }, 'me', 0);
    for (let i = 0; i < 500; i++) c.put({ challenge: `flood${i}`, kind: 'sign-in' }, 'flooder', 1);
    expect(c.take(mine, 'sign-in', 2)).toMatchObject({ challenge: 'mine' });
    const others = Array.from({ length: 15 }, (_, i) => c.put({ challenge: `o${i}`, kind: 'sign-in' }, `client${i}`, 3));
    for (const id of others) expect(c.take(id, 'sign-in', 4)).not.toBeNull();
  });
});

describe('passkeys and sessions after the first (Philobiblos ADR 0010)', () => {
  let hh: Db;
  let a: BuiltApp['app'];
  beforeEach(async () => {
    hh = household(); // Alex has pk1 and pk2
    a = (await buildApp(cfg, hh, { webauthn: fakeWebAuthn() })).app;
  });
  afterEach(() => a.close());
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, cookie: string, payload?: object) => a.inject({ method, url, payload, headers: { ...H, cookie } });
  const pkSession = (personId: string, passkeyId: string) => `__Host-keepsake_session=${createSession(hh, personId, passkeyId).token}`;

  it('you list your passkeys; removing one ends the sessions it signed in; the last one stays', async () => {
    const via1 = pkSession('p_alex', 'pk1');
    const via2 = pkSession('p_alex', 'pk2');
    expect((await call('GET', '/api/me/passkeys', via1)).json().passkeys.map((k: { id: string }) => k.id).sort()).toEqual(['pk1', 'pk2']);
    expect((await call('DELETE', '/api/me/passkeys/pk2', via1)).statusCode).toBe(204);
    expect((await call('GET', '/api/household', via2)).statusCode).toBe(401);
    expect((await call('GET', '/api/household', via1)).statusCode).toBe(200);
    expect((await call('DELETE', '/api/me/passkeys/pk1', via1)).statusCode).toBe(409);
    expect((await call('DELETE', '/api/me/passkeys/nope', via1)).statusCode).toBe(404);
    // someone else's passkey is a 404 too
    hh.insert(t.passkey).values({ id: 'pk-sam', personId: 'p_sam', publicKey: Buffer.from([1]), label: 'x', createdAt: new Date().toISOString() }).run();
    expect((await call('DELETE', '/api/me/passkeys/pk-sam', via1)).statusCode).toBe(404);
  });

  it('sign out everywhere ends every session of yours', async () => {
    const one = sessionCookie(hh, 'p_sam');
    const two = sessionCookie(hh, 'p_sam');
    const r = await call('POST', '/api/me/sessions/end', one);
    expect(r.statusCode).toBe(204);
    for (const c of [one, two]) expect((await call('GET', '/api/household', c)).statusCode).toBe(401);
  });

  it('a kid\'s parent or an admin ends someone\'s sessions; nobody else', async () => {
    const mia = sessionCookie(hh, 'p_mia');
    expect((await call('POST', '/api/people/p_mia/sessions/end', sessionCookie(hh, 'p_robin'))).statusCode).toBe(403);
    expect((await call('POST', '/api/people/p_sam/sessions/end', sessionCookie(hh, 'p_mia'))).statusCode).toBe(403);
    expect((await call('POST', '/api/people/p_mia/sessions/end', sessionCookie(hh, 'p_sam'))).statusCode).toBe(204);
    expect((await call('GET', '/api/household', mia)).statusCode).toBe(401);
    const robin = sessionCookie(hh, 'p_robin');
    expect((await call('POST', '/api/people/p_robin/sessions/end', sessionCookie(hh, 'p_alex'))).statusCode).toBe(204);
    expect((await call('GET', '/api/household', robin)).statusCode).toBe(401);
  });

  it('recovery replaces the admin\'s passkeys and ends their sessions', async () => {
    const old = pkSession('p_alex', 'pk1');
    const file = createRecoveryLink(hh, cfg, 'p_alex');
    const token = readFileSync(file, 'utf8').trim().split('#')[1]!;
    const o = (await call('POST', '/api/auth/enrol/options', '', { token })).json();
    const v = await call('POST', '/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: 'cred-new', challenge: o.options.challenge } });
    expect(v.statusCode, v.body).toBe(200);
    expect(hh.select().from(t.passkey).where(eq(t.passkey.personId, 'p_alex')).all().map((k) => k.id)).toEqual(['cred-new']);
    expect((await call('GET', '/api/household', old)).statusCode).toBe(401);
  });

  it('recovery also takes the admin\'s open invites: the lost device cannot use one', async () => {
    const inv = await call('POST', '/api/people/p_sam/invites', sessionCookie(hh, 'p_alex'));
    expect(inv.statusCode).toBe(201);
    const file = createRecoveryLink(hh, cfg, 'p_alex');
    const token = readFileSync(file, 'utf8').trim().split('#')[1]!;
    const o = (await call('POST', '/api/auth/enrol/options', '', { token })).json();
    expect((await call('POST', '/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: 'cred-new', challenge: o.options.challenge } })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/enrol/options', '', { token: inv.json().url.split('#')[1] })).statusCode).toBe(401);
  });

  it('an admin, just signed in with a passkey, resets the passkeys of someone who lost every device; audited', async () => {
    hh.insert(t.passkey).values({ id: 'pk-sam', personId: 'p_sam', publicKey: Buffer.from([1]), label: 'x', createdAt: new Date().toISOString() }).run();
    const sams = pkSession('p_sam', 'pk-sam');
    const old = (personId: string) => `__Host-keepsake_session=${createSession(hh, personId, 'pk1', new Date(Date.now() - 6 * 60_000)).token}`;
    // not someone else, not with a sign-in older than 5 minutes, never an admin's
    expect((await call('POST', '/api/people/p_sam/passkeys/reset', pkSession('p_robin', 'pk1'))).statusCode).toBe(403);
    expect((await call('POST', '/api/people/p_sam/passkeys/reset', old('p_alex'))).statusCode).toBe(403);
    const admin = await call('POST', '/api/people/p_alex/passkeys/reset', pkSession('p_alex', 'pk1'));
    expect(admin.statusCode).toBe(409);
    expect(admin.json().error).toBe('an admin recovers with keepsake recover');
    expect((await call('POST', '/api/people/p_nobody/passkeys/reset', pkSession('p_alex', 'pk1'))).statusCode).toBe(404);
    // Alex is the household's one admin: the reset is asked, and waits a day (Gate routes M1); asking again changes nothing.
    const asked = await call('POST', '/api/people/p_sam/passkeys/reset', pkSession('p_alex', 'pk1'));
    expect([asked.statusCode, asked.json()]).toEqual([200, { state: 'asked', waitsFor: 'a_day', notBefore: expect.any(String), askedBy: { id: 'p_alex', name: 'Alex' }, approvedBy: null }]);
    expect((await call('POST', '/api/people/p_sam/passkeys/reset', pkSession('p_alex', 'pk1'))).json().state).toBe('asked');
    expect(hh.select().from(t.passkey).where(eq(t.passkey.personId, 'p_sam')).all()).toHaveLength(1);
    // A day later: the reset, passkeys and sessions gone, then the usual invite works again.
    hh.update(t.passkeyReset).set({ notBefore: new Date(Date.now() - 1000).toISOString() }).run();
    expect((await call('POST', '/api/people/p_sam/passkeys/reset', pkSession('p_alex', 'pk1'))).json().state).toBe('done');
    expect(hh.select().from(t.passkey).where(eq(t.passkey.personId, 'p_sam')).all()).toEqual([]);
    expect((await call('GET', '/api/household', sams)).statusCode).toBe(401);
    expect((await call('POST', '/api/people/p_sam/invites', pkSession('p_alex', 'pk1'))).statusCode).toBe(201);
    expect(hh.select().from(t.audit).all().map((x) => [x.actorId, x.action, x.subjectId])).toEqual([
      ['p_alex', 'reset_asked', 'p_sam'], ['p_alex', 'passkeys_reset', 'p_sam'], ['p_alex', 'invite_created', 'p_sam']]);
  });

  it('an admin who stops being one takes their unused invites along', async () => {
    hh.insert(t.passkey).values({ id: 'pk-robin', personId: 'p_robin', publicKey: Buffer.from([1]), label: 'x', createdAt: new Date().toISOString() }).run();
    hh.update(t.person).set({ role: 'admin' }).where(eq(t.person.id, 'p_robin')).run();
    const inv = await call('POST', '/api/people/p_sam/invites', sessionCookie(hh, 'p_robin'));
    expect(inv.statusCode).toBe(201);
    expect((await call('POST', '/api/people/p_robin', sessionCookie(hh, 'p_alex'))).statusCode).toBe(404); // not a route: PATCH is
    const demote = await a.inject({ method: 'PATCH', url: '/api/people/p_robin', payload: { role: 'adult' }, headers: { ...H, cookie: sessionCookie(hh, 'p_alex') } });
    expect(demote.statusCode).toBe(200);
    expect((await call('POST', '/api/auth/enrol/options', '', { token: inv.json().url.split('#')[1] })).statusCode).toBe(401);
  });

  it('a link that expires between the two enrolment steps no longer works', async () => {
    const inv = await call('POST', '/api/people/p_sam/invites', sessionCookie(hh, 'p_alex'));
    const token = inv.json().url.split('#')[1];
    const o = (await call('POST', '/api/auth/enrol/options', '', { token })).json();
    hh.update(t.invite).set({ expiresAt: new Date(Date.now() - 1000).toISOString() }).run();
    const v = await call('POST', '/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: 'cred-sam', challenge: o.options.challenge } });
    expect(v.statusCode).toBe(401);
    expect(hh.select().from(t.passkey).where(eq(t.passkey.personId, 'p_sam')).all()).toEqual([]);
  });
});

describe('the first admin\'s passkey carries their person id', () => {
  it('the user handle given to the authenticator is the id the admin gets', async () => {
    ensureSetupLink(db, cfg);
    const o = (await post('/api/auth/enrol/options', { token: setupToken(), name: 'Alex' })).json();
    const v = await post('/api/auth/enrol/verify', { challengeId: o.challengeId, response: { id: 'cred-a', challenge: o.options.challenge } });
    expect(o.options.user.id).toBe(v.json().person.id);
  });
});

describe('sign-in rate limits', () => {
  it('count each client apart behind a configured proxy, and everyone together', async () => {
    const pcfg = loadConfig({ KEEPSAKE_MODE: 'standalone', KEEPSAKE_TRUSTED_PROXY: '10.0.0.5', KEEPSAKE_DATA_DIR: cfg.dataDir });
    const b = (await buildApp(pcfg, openDb(':memory:'), { webauthn: fakeWebAuthn() })).app;
    const from = (xff: string) => b.inject({ method: 'POST', url: '/api/auth/sign-in/options', headers: { ...H, 'x-forwarded-for': xff }, remoteAddress: '10.0.0.5' });
    for (let i = 0; i < 20; i++) expect((await from('192.0.2.1')).statusCode).toBe(200);
    expect((await from('192.0.2.1')).statusCode).toBe(429);
    expect((await from('192.0.2.2')).statusCode).toBe(200); // someone else behind the same proxy still signs in
    // a forged X-Forwarded-For from anywhere but the proxy counts as the socket's address
    const direct = (xff: string) => b.inject({ method: 'POST', url: '/api/auth/sign-in/options', headers: { ...H, 'x-forwarded-for': xff }, remoteAddress: '198.51.100.7' });
    for (let i = 0; i < 20; i++) await direct(`203.0.113.${i}`);
    expect((await direct('203.0.113.99')).statusCode).toBe(429);
    // everyone together: 300 a minute
    let last = 0;
    for (let i = 0; i < 300; i++) last = (await from(`192.0.2.${100 + (i % 100)}`)).statusCode;
    expect(last).toBe(429);
    await b.close();
  });
});
