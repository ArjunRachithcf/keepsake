// Every operation of contracts/openapi.yaml is served, and only those; each answers with a status the spec declares
// and a body that validates against the spec's schema for it; and deny by default holds (securitySchemes, Origin).
import { readdirSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { DEFAULT_RATES_HOST, EDGE_IDENTITY } from '../src/config';
import { PUSH_HOSTS } from '../src/net/egress';
import { HOLIDAY_HOST } from '@keepsake/contracts';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { today } from '../src/celebrations/dates';
import { GUEST_TOKEN, ORIGIN, expectValid, fakeWebAuthn, hl, homerslab, household, withDraws, withM4, isPublic, ops, request, security, sessionCookie, spec, standalone } from './helpers';

describe.each(['standalone', 'homerslab'] as const)('contracts/openapi.yaml (%s)', (mode) => {
  let built: BuiltApp;
  let db: Db;
  let auth: Record<string, string>;
  /**
   * Mia, a kid: the operations only a kid may call (a note of what she makes, slice 4.6c) are hers. Standalone, a session
   * made when asked: an earlier operation ends her sessions.
   */
  const kid = () => (mode === 'standalone' ? { cookie: sessionCookie(db, 'p_mia') } : hl('hl-mia', 'Mia', 'kid'));
  /** Sam's share-link guest (withM4): the /guest/* operations take this session, and only it. */
  let guest: Record<string, string>;
  beforeAll(async () => {
    db = withM4(withDraws(household()));
    // A wish Leo removed (slice 1.13), for the admin to put back: nobody is set for Leo, so the admins keep him.
    db.insert(t.wish).values({ id: 'w_leo_removed', personId: 'p_leo', name: 'A yo-yo', state: 'removed', position: 3, addedBy: 'p_leo', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z', removedAt: '2026-11-02T10:00:00.000Z', removedBy: 'p_leo', removedFrom: 'listed' }).run();
    // Two more circles (slice 4.1c): one for an admin to remove, one to fill.
    db.insert(t.circle).values(['ci_spare', 'ci_extra'].map((id) => ({ id, name: id, kind: 'kin' as const, createdAt: '2026-11-01T10:00:00.000Z' }))).run();
    // Robin's ₹1,29,900 saved as 129,900 francs before prices kept their own currency (slice 3.1), for the admin to relabel.
    db.insert(t.wish).values({ id: 'w_robin_odd', personId: 'p_robin', name: 'A shawl', priceMinor: 129900_00, priceCurrency: 'CHF', state: 'listed', position: 9, addedBy: 'p_robin', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    // Two kept people (slice 4.5), each with a newer account asked about them: one to join, one to say no to.
    for (const n of ['one', 'two']) {
      db.insert(t.person).values({ id: `p_kept_${n}`, name: `Kept ${n}`, role: 'adult', kept: 1, createdAt: '2026-11-01T10:00:00.000Z' }).run();
      db.insert(t.person).values({ id: `p_new_${n}`, name: `Kept ${n}`, role: 'adult', joinCandidateOf: `p_kept_${n}`, createdAt: '2026-11-02T10:00:00.000Z' }).run();
    }
    // A change Leo made alone to a listed wish (slice 4.6b), told to the admin, who undoes it from the notice.
    db.insert(t.wish).values({ id: 'w_leo_changed', personId: 'p_leo', name: 'A box kite', state: 'listed', position: 4, addedBy: 'p_leo', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-02T10:00:00.000Z',
      beforeJson: JSON.stringify({ audit: 'a_leo_edit', day: '2026-11-02', was: { name: 'A kite', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: 0, celebrationId: null, wasFor: null },
        now: { name: 'A box kite', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: 0, celebrationId: null, wasFor: null } }) }).run();
    db.insert(t.audit).values({ id: 'a_leo_edit', at: '2026-11-02T10:00:00.000Z', actorId: 'p_leo', action: 'wish_kid_edited', subjectId: 'w_leo_changed' }).run();
    db.insert(t.notice).values({ id: 'n_leo_edit', personId: 'p_alex', kind: 'kid_did', subjectId: 'a_leo_edit', day: '2026-11-02' }).run();
    // A gift Sam posted to Leo (slice 5.3), for Alex, who keeps Leo, to say it arrived.
    db.insert(t.wish).values({ id: 'w_leo_parcel', personId: 'p_leo', name: 'A puzzle', state: 'listed', position: 5, addedBy: 'p_leo', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    db.insert(t.claim).values({ id: 'cl_leo_parcel', wishId: 'w_leo_parcel', giverId: 'p_sam', quantity: 1, state: 'bought', how: 'post', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    // A wish of Robin's Alex claimed (slice 5.4), for Alex to give with Sam and then take Sam off.
    db.insert(t.wish).values({ id: 'w_robin_together', personId: 'p_robin', name: 'A tent lamp', state: 'listed', position: 6, addedBy: 'p_robin', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    db.insert(t.claim).values({ id: 'cl_robin_together', wishId: 'w_robin_together', giverId: 'p_alex', quantity: 1, state: 'claimed', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    // A note Mia keeps of what she makes for Alex (slice 4.6c), for her to remove: only a kid makes one.
    db.insert(t.kidGift).values({ id: 'kg_mia', kidId: 'p_mia', forId: 'p_alex', text: 'A clay bowl', createdAt: '2026-11-02T10:00:00.000Z' }).run();
    // An answer Robin gave to Sam's question (slice 5.6), for Alex, an admin, to change and then delete.
    db.insert(t.question).values({ id: 'q_answered', personId: 'p_robin', askerId: 'p_sam', text: 'Which colour?', askedAt: '2026-01-01T07:00:00.000Z', deliverAt: '2026-01-01T07:00:00.000Z', state: 'answered', answer: 'Green', answeredAt: '2026-01-02T07:00:00.000Z' }).run();
    auth = mode === 'standalone' ? { cookie: sessionCookie(db, 'p_alex') } : hl('hl-alex', 'Alex', 'admin');
    guest = { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUEST_TOKEN, today('UTC')).device}`, 'x-keepsake-link': 'l_sam' };
    // Egress on, with stand-ins: a shop that answers a page, and push services that accept every push (nothing leaves).
    const on = { KEEPSAKE_EGRESS: 'on', KEEPSAKE_SHOP_HOSTS: 'shop.example' };
    built = await buildApp(mode === 'standalone' ? standalone(on) : homerslab('127.0.0.1', on), db, {
      webauthn: fakeWebAuthn(), pushTransport: async () => 201,
      egress: { request: async (url) => ({ status: 200, type: 'text/html', body: Buffer.from('<title>A kite</title>'), url }) },
    });
    await built.app.ready();
  });
  afterAll(() => built.app.close());

  it('the server has exactly the spec\'s routes', () => {
    const specRoutes = ops.map((o) => `${o.method} /api${o.path.replace(/\{(\w+)\}/g, ':$1')}`).sort();
    expect(built.apiRoutes.map((r) => `${r.method} ${r.url}`).sort()).toEqual(specRoutes);
  });

  // In spec order, as the household's admin (public operations without credentials). Under HomersLab, people and
  // passkeys are HomersLab's: those answer 409 or 404, which the spec declares.
  const elsewhere = new Set(['addPerson', 'editPerson', 'removePerson', 'invitePerson', 'cancelInvite', 'inviteSelf', 'listPasskeys', 'removePasskey', 'signOutEverywhere', 'endSessions', 'resetPasskeys', 'cancelPasskeyReset', 'confirmPasskeyReset']);
  it.each(ops.map((o) => [`${o.method} ${o.path} (${o.op.operationId})`, o] as const))('%s', async (_name, o) => {
    const req = request(o);
    // Signing out everywhere would end the admin's sessions for the operations after it: someone else signs out.
    const forGuest = security(o).some((s) => 'guestSession' in s);
    const who = forGuest ? guest : o.op.operationId === 'signOutEverywhere' && mode === 'standalone' ? { cookie: sessionCookie(db, 'p_robin') }
      : ['addKidGift', 'removeKidGift'].includes(o.op.operationId) ? kid() : auth;
    const res = await built.app.inject({ ...req, headers: { ...req.headers, ...(isPublic(o) ? {} : who) } });
    if (!isPublic(o)) {
      if (mode === 'homerslab' && elsewhere.has(o.op.operationId)) expect([404, 409], res.body).toContain(res.statusCode);
      // A share-link guest has no draw to open: the spec's 404.
      else if (['openGuestDraw', 'guestCelebrationFile'].includes(o.op.operationId)) expect(res.statusCode, res.body).toBe(404);
      // Nobody reset Alex: nothing to confirm (Gate routes M1), the spec's 404.
      else if (o.op.operationId === 'confirmPasskeyReset') expect(res.statusCode, res.body).toBe(404);
      // Guest links wait for HomersLab's edge (Homeward #317): refused there.
      else if (mode === 'homerslab' && ['shareLink', 'inviteGuest', 'reissueLink', 'keepLink', 'askForLink'].includes(o.op.operationId)) expect(res.statusCode, res.body).toBe(409);
      // No page was read just before: no ticket, no picture (test/pictures.test.ts has the whole way).
      else if (o.op.operationId === 'readShopPicture') expect(res.statusCode, res.body).toBe(409);
      // Calendar links wait for its edge as well: none is made there.
      else if (mode === 'homerslab' && o.op.operationId === 'makeCalendarLink') expect(res.statusCode, res.body).toBe(409);
      else expect(res.statusCode, res.body).toBeLessThan(300);
    }
    if (res.headers['content-type']?.toString().startsWith('text/calendar')) {
      expect(o.op.responses[String(res.statusCode)]!.content).toHaveProperty(['text/calendar']);
      expect(res.body).toMatch(/^BEGIN:VCALENDAR\r\n[^]*END:VCALENDAR\r\n$/);
      return;
    }
    expectValid(o, res.statusCode, res.body ? res.json() : undefined);
    if (o.op.operationId === 'health') expect(res.json().mode).toBe(mode);
  });

  // Deny by default: the top-level requirement holds no anonymous `{}`, and every operation's effective security is
  // non-empty with no `{}`, except health's and the sign-in steps'.
  it('only /health, /welcome and the sign-in steps are open; every other operation declares 401 and 403', () => {
    const isAnonymous = (sec: unknown) => !Array.isArray(sec) || sec.length === 0 || sec.some((r) => Object.keys(r as object).length === 0);
    expect(isAnonymous(spec.security), 'top-level security').toBe(false);
    const open = ops.filter((o) => isAnonymous(o.op.security ?? spec.security)).map((o) => o.op.operationId).sort();
    expect(open).toEqual(['askForLink', 'authSession', 'enrolOptions', 'enrolVerify', 'health', 'readCalendar', 'signInOptions', 'signInVerify', 'signOut', 'startGuest', 'welcome']);
    for (const o of ops.filter((x) => !isPublic(x))) expect(Object.keys(o.op.responses), o.op.operationId).toEqual(expect.arrayContaining(['401', '403']));
  });

  it.each(ops.filter((o) => !isPublic(o)).map((o) => [o.op.operationId, o] as const))('%s: 401 without a person', async (_n, o) => {
    const req = request(o);
    const anon = await built.app.inject(req);
    expect(anon.statusCode).toBe(401);
    expectValid(o, 401, anon.json());
  });

  it.each(ops.filter((o) => o.method !== 'GET').map((o) => [o.op.operationId, o] as const))('%s: refused from another origin or without one', async (_n, o) => {
    const req = request(o);
    for (const origin of ['https://evil.example', undefined]) {
      const { origin: _o, ...rest } = req.headers;
      const res = await built.app.inject({ ...req, headers: { ...rest, ...auth, ...(origin ? { origin } : {}) } });
      expect(res.statusCode).toBe(403);
      expectValid(o, 403, res.json());
    }
  });
});

describe('the HomersLab manifest', () => {
  it('asks HomersLab for the edge\'s promise and the settings, and sets none of them itself', () => {
    const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
    expect(m.identity.edge).toBe(EDGE_IDENTITY);
    for (const k of ['KEEPSAKE_EDGE_IDENTITY', 'KEEPSAKE_TRUSTED_PROXY', 'KEEPSAKE_ORIGIN']) expect(Object.keys(m.env ?? {}), k).not.toContain(k);
    expect(m.audience).toBe('household');
  });

  it('names its egress: the push services the client allows, the shops from KEEPSAKE_SHOP_HOSTS, the rate service and the holiday calendars; the VAPID key as a secret file', () => {
    const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
    // Philobiblos' convention (PR #12 review, N2): config as '${VAR}' in egress, the push services as push_egress.
    expect(m.network.egress).toEqual(['${KEEPSAKE_SHOP_HOSTS}']);
    expect(m.network.push_egress).toEqual(PUSH_HOSTS.map((h) => (typeof h === 'string' ? h : '*.notify.windows.com')));
    // The rate service as its own key (as push has), the host the client asks: KEEPSAKE_RATES_HOST, else the default.
    expect(m.network.rates_egress).toEqual([`\${KEEPSAKE_RATES_HOST:-${DEFAULT_RATES_HOST}}`]);
    // The holiday calendars as their own key (slice 6.2c): the one host the client asks them of.
    expect(m.network.calendar_egress).toEqual([HOLIDAY_HOST]);
    expect(Object.keys(m.network).sort()).toEqual(['calendar_egress', 'egress', 'push_egress', 'rates_egress']);
    expect(m.config.map((x: { key: string }) => x.key)).toEqual(expect.arrayContaining(['KEEPSAKE_COUNTRY', 'KEEPSAKE_HOLIDAYS']));
    expect(m.secrets.map((x: { key: string; file: boolean }) => [x.key, x.file])).toEqual([['KEEPSAKE_SEALING_KEY', true], ['KEEPSAKE_VAPID_KEY', true]]);
    expect(Object.keys(m.env)).not.toContain('KEEPSAKE_VAPID_KEY');
  });
});

describe('the HomersLab manifest: what the edge lets through without a sign-in', () => {
  const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
  const shell = readdirSync(new URL('../../web/public/', import.meta.url)).filter((f) => !f.startsWith('.')).map((f) => `/${f}`);

  it('guest_paths are complete and nothing more: the guest page, the welcome, the build, the guest API, the welcome\'s setting, a calendar link and the web shell\'s static files', () => {
    expect([...m.guest_paths].sort()).toEqual(['/guest', '/welcome', '/assets/*', '/api/guest', '/api/guest/*', '/api/welcome', '/api/calendar/*/keepsake.ics', ...shell].sort());
    // the shell's files are the build's own, none a page of the household's
    for (const f of shell) expect(f).toMatch(/^\/[a-z0-9-]+\.(?:ico|svg|png|webmanifest|js)$/);
  });

  it('every guest operation lies under /api/guest, and every operation there takes a guest link or session only', () => {
    for (const o of ops) {
      const guestOnly = JSON.stringify(security(o)) === JSON.stringify([{ guestSession: [] }]);
      const under = o.path === '/guest' || o.path.startsWith('/guest/');
      if (guestOnly) expect(under, o.op.operationId).toBe(true);
      if (under) expect(guestOnly || (['/guest/session', '/guest/ask'].includes(o.path) && isPublic(o)), o.op.operationId).toBe(true);
    }
  });

  it('the edge strips every client X-HomersLab-* header on every path, guest paths included', () => {
    expect(m.identity.strips_client_headers).toBe('all_paths');
  });

  it('under HomersLab nothing on a guest path answers anyone the edge does not name with the household\'s data', async () => {
    const db = withM4(withDraws(household()));
    const { app } = await buildApp(homerslab('127.0.0.1'), db, { webauthn: fakeWebAuthn() });
    for (const o of ops.filter((x) => x.path === '/guest' || x.path.startsWith('/guest/'))) {
      // as the edge forwards a guest path: from its address, no identity, no session
      const res = await app.inject({ ...request(o), remoteAddress: '127.0.0.1' });
      expect([401, 409], `${o.op.operationId} ${res.statusCode}`).toContain(res.statusCode);
    }
    await app.close();
  });
});

describe('the welcome\'s setting (ADR 0014): a guest path, so the same bytes for anyone, and nothing of the household', () => {
  it('/api/welcome from the edge\'s address with no identity: the mode, the sign-in and join addresses and the name of what signs people in only, the same for two households', async () => {
    const answers: string[] = [];
    for (const db of [household(), withM4(withDraws(household()))]) {
      const { app } = await buildApp(homerslab('127.0.0.1', { KEEPSAKE_SIGN_IN_URL: '/outpost.goauthentik.io/start?rd=/', KEEPSAKE_JOIN_URL: 'https://auth.example/source/oauth/login/google/', KEEPSAKE_EDGE_NAME: 'Hearth' }), db, { webauthn: fakeWebAuthn() });
      const res = await app.inject({ url: '/api/welcome', remoteAddress: '127.0.0.1' });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.headers['cache-control']).toContain('no-store');
      expect(Object.keys(res.json()).sort()).toEqual(['edgeName', 'joinUrl', 'mode', 'signInUrl']);
      answers.push(res.body);
      await app.close();
    }
    expect(answers[0]).toBe(answers[1]);
    expect(JSON.parse(answers[0]!)).toEqual({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', joinUrl: 'https://auth.example/source/oauth/login/google/', edgeName: 'Hearth' });
  });
});

describe('the HomersLab manifest: how it must be run (Gate routes, Info)', () => {
  it('asks for the hardening docker-compose.yml and the smoke test use: a user not root, a read-only root, no capabilities, no new privileges', () => {
    const m = parse(readFileSync(new URL('../../../contracts/homerslab-app.yaml', import.meta.url), 'utf8'));
    expect(m.runtime).toEqual({ run_as_non_root: true, read_only_root: true, tmpfs: ['/tmp'], cap_drop: ['ALL'], no_new_privileges: true, pids_limit: 64 });
    const c = parse(readFileSync(new URL('../../../docker-compose.yml', import.meta.url), 'utf8')).services.keepsake;
    expect([c.read_only, c.tmpfs, c.cap_drop, c.security_opt, c.pids_limit]).toEqual([true, ['/tmp'], ['ALL'], ['no-new-privileges:true'], 64]);
    // A field HomersLab's manifest does not have yet is asked for, not claimed (Homeward #86).
    expect(m.identity.household_api).toBe('requested');
  });
});

describe('answers', () => {
  it('a JSON body that is not JSON is a 400 in the spec\'s shape', async () => {
    const db = household();
    const { app } = await buildApp(standalone(), db);
    const res = await app.inject({ method: 'POST', url: '/api/wishes', headers: { cookie: sessionCookie(db, 'p_alex'), origin: ORIGIN, 'content-type': 'application/json' }, payload: '{nope' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'the request is not valid', code: 'request_not_valid' });
    await app.close();
  });
});

describe('admins only, refused to anyone else (standalone)', () => {
  const ADMIN_ONLY = ['editHousehold', 'addPerson', 'editPerson', 'removePerson', 'setManagers', 'invitePerson', 'cancelInvite', 'resetPasskeys', 'importDryRun', 'importSheet'];
  it.each(ADMIN_ONLY)('%s as a grown-up who is not an admin: 403, nothing changed', async (id) => {
    const db = household();
    const { app } = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
    const o = ops.find((x) => x.op.operationId === id)!;
    const req = request(o);
    // Robin has opened Keepsake already: a request marks its person seen (slice 1.12), refused or not.
    const cookie = sessionCookie(db, 'p_robin');
    await app.inject({ method: 'GET', url: '/api/home', headers: { cookie } });
    const before = JSON.stringify([db.select().from(t.person).all(), db.select().from(t.manager).all(), db.select().from(t.passkey).all(), db.select().from(t.invite).all(), db.select().from(t.setting).all()]);
    const res = await app.inject({ ...req, headers: { ...req.headers, cookie } });
    expect(res.statusCode, res.body).toBe(403);
    expectValid(o, 403, res.json());
    expect(JSON.stringify([db.select().from(t.person).all(), db.select().from(t.manager).all(), db.select().from(t.passkey).all(), db.select().from(t.invite).all(), db.select().from(t.setting).all()])).toBe(before);
    await app.close();
  });
});

describe('order and position give no hidden wish away (ADR 0003)', () => {
  // Every viewer × the lists a person's wishes appear in: the wishes carry no stored position, and the answer holds
  // no id of a wish hidden from the viewer, so neither a gap nor a number counts what they cannot see.
  const viewers = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo'];
  const hiddenFrom: Record<string, string[]> = {
    p_alex: [], p_sam: ['w_leo_kite', 'w_sug_for_alex'], p_robin: ['w_mia_slime', 'w_leo_kite'],
    p_mia: ['w_leo_kite', 'w_sug_for_alex'], p_leo: ['w_mia_slime', 'w_sug_for_alex', 'w_sug_for_mia'],
  };
  it.each(viewers)('%s', async (who) => {
    const db = household();
    const { app } = await buildApp(standalone(), db);
    const cookie = sessionCookie(db, who);
    // a new listed wish for Mia from her parent, and a suggestion from Leo: their answers count nothing either
    const add = await app.inject({ method: 'POST', url: '/api/wishes', headers: { origin: ORIGIN, cookie: sessionCookie(db, 'p_sam') }, payload: { personId: 'p_mia', name: 'A scooter', celebrationId: null } });
    const sug = await app.inject({ method: 'POST', url: '/api/wishes', headers: { origin: ORIGIN, cookie: sessionCookie(db, 'p_leo') }, payload: { personId: 'p_mia', name: 'Marbles', celebrationId: null } });
    for (const r of [add, sug]) expect(r.statusCode).toBe(201);
    expect(add.json()).not.toHaveProperty('position');
    expect(sug.json()).not.toHaveProperty('position');
    for (const url of ['/api/home', '/api/people/p_mia', '/api/people/p_leo', '/api/people/p_alex', '/api/celebrations/c_xmas', '/api/celebrations/c_mia']) {
      const res = await app.inject({ url, headers: { cookie } });
      expect(res.statusCode, url).toBe(200);
      expect(res.body, `${who} ${url}`).not.toContain('"position"');
      for (const w of hiddenFrom[who]!) expect(res.body, `${who} ${url} ${w}`).not.toContain(w);
    }
    await app.close();
  });
});

describe('docs/security.md (ADR 0006)', () => {
  it('names every route of the spec with its actor and control', () => {
    const doc = readFileSync(new URL('../../../docs/security.md', import.meta.url), 'utf8');
    const missing = ops.map((o) => `/api${o.path.replace(/\{\w+\}/g, '{id}')}`).filter((p) => !doc.includes(`\`${p}\``) && !doc.includes(` ${p}\``));
    expect(missing).toEqual([]);
  });
});
