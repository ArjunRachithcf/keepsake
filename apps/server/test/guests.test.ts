// Guests by link (ADR 0009): the token lives in the link's #fragment and is exchanged by a POST for a session on one
// (two devices: the second exchange spends it); tokens are hashed at rest; revoking ends the session at once; a share link is
// another grown-up's (a kid's: a parent's), never the person's; a guest session never opens with a household session
// it is not for; a guest reaches one person (or one draw and their own person's list for it), claims, asks and names
// themselves, nothing else; a draw link joins the draw under its rules and ends with the draw's day. The person never
// learns a guest's claim.
import { eq } from 'drizzle-orm';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { hashToken } from '../src/auth/tokens';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, hl, homerslab, household, inDays, sessionCookie, standalone, withDraws, withM4 } from './helpers';
import { as, makeHome, ok, pin, reads, setNow, tokenOf, type Home } from './m4';
import { openLink } from '../src/guests/guests';
import { refusal } from '../src/errors';
import { birthdayName } from '../src/words';

const apps: BuiltApp[] = [];
const homes: Home[] = [];
afterEach(async () => { for (const a of apps.splice(0)) await a.app.close(); for (const h of homes.splice(0)) await h.built.app.close(); });
const home = async () => { const h = await makeHome(); homes.push(h); return h; };

async function start(db: Db) {
  const built = await buildApp(standalone(), db);
  apps.push(built);
  const inject = built.app.inject.bind(built.app);
  const person = (id: string) => ({
    get: (url: string) => inject({ url, headers: { cookie: sessionCookie(db, id) } }),
    send: (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => inject({ method, url, payload, headers: { cookie: sessionCookie(db, id), origin: ORIGIN } }),
  });
  /** Opens a link the way the guest page does: the fragment's token in a POST body. Returns the guest's cookie. */
  const exchange = (url: string, as?: string, device?: string) => inject({ method: 'POST', url: '/api/guest/session', payload: { token: url.split('#')[1] },
    headers: { origin: ORIGIN, ...(as || device ? { cookie: [device, as && sessionCookie(db, as)].filter(Boolean).join('; ') } : {}) } });
  /** The guest of an exchange's answer, in that browser: its device cookie, and its link named on every request. */
  const guest = (r: { headers: Record<string, unknown>; json: () => { link: string } }) => {
    const headers = { cookie: cookieOf(r), 'x-keepsake-link': r.json().link };
    return {
      get: (url: string) => inject({ url, headers }),
      send: (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => inject({ method, url, payload, headers: { ...headers, origin: ORIGIN } }),
    };
  };
  return { inject, person, exchange, guest };
}
const cookieOf = (r: { headers: Record<string, unknown> }) => String([r.headers['set-cookie']].flat()[0]).split(';')[0]!;
/** A profile row with fixed dates, different per `tag`, so two households (or a before and after) differ only in it. */
const PEOPLE_IDS = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_quinn', 'p_uma'];
const setProfile = (db: Db, personId: string, tag: string) => {
  const row = { personId, sizesJson: JSON.stringify([{ label: 'Shoes', value: `${tag}-38` }]), sizesUpdatedAt: '2026-10-01T10:00:00.000Z',
    likesJson: JSON.stringify([`${tag} kites`]), likesUpdatedAt: '2026-10-02T10:00:00.000Z', pleaseNoJson: JSON.stringify([`${tag} glitter`]), pleaseNoUpdatedAt: '2026-10-03T10:00:00.000Z' };
  db.insert(t.profile).values(row).onConflictDoUpdate({ target: t.profile.personId, set: row }).run();
};

describe('share links', () => {
  it('the token is exchanged once by a POST for a session; only hashes are kept', async () => {
    const db = household();
    const s = await start(db);
    const made = await s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' });
    expect(made.statusCode, made.body).toBe(201);
    const { url, link } = made.json();
    expect(url).toMatch(/^http:\/\/localhost:8080\/guest#[A-Za-z0-9_-]{43}$/);
    expect(link).toMatchObject({ kind: 'share', label: 'Godmother', person: { id: 'p_robin', name: 'Robin' }, revokedAt: null });
    const token = url.split('#')[1];
    const r = await s.exchange(url);
    expect(r.statusCode, r.body).toBe(200);
    const set = String([r.headers['set-cookie']].flat()[0]);
    expect(set).toMatch(/^__Host-keepsake_guest=[A-Za-z0-9_-]{43}; Max-Age=34560000; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    expect(r.json()).toMatchObject({ kind: 'share', name: null, person: { id: 'p_robin', name: 'Robin' }, celebration: null, draw: null });
    // Neither token is in the database, only their SHA-256.
    const dump = JSON.stringify([db.select().from(t.guestLink).all(), db.select().from(t.guestSession).all()]);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(cookieOf(r).split('=')[1]);
    expect(dump).toContain(hashToken(token));
    // The maker's list never carries the url again; the person's lists no link for them at all.
    expect((await s.person('p_alex').get('/api/links')).json().links.map((l: { id: string }) => l.id)).toEqual([link.id]);
    expect((await s.person('p_alex').get('/api/links')).body).not.toContain(token);
    expect((await s.person('p_robin').get('/api/links')).json().links).toEqual([]);
  });

  it('another grown-up makes a share link (a kid\'s: a parent), never the person; its list is the maker\'s and admins\'', async () => {
    const db = household();
    const s = await start(db);
    const make = (by: string, personId: string) => s.person(by).send('POST', `/api/people/${personId}/links`, { label: 'Granny' });
    for (const [by, p, error] of [
      ['p_robin', 'p_robin', 'another grown-up shares someone\'s wishes, never they themselves'],
      ['p_alex', 'p_alex', 'another grown-up shares someone\'s wishes, never they themselves'],
      ['p_mia', 'p_mia', 'a kid\'s parent shares their wishes'],
      ['p_mia', 'p_robin', 'another grown-up shares someone\'s wishes, never they themselves'],
      ['p_robin', 'p_mia', 'a kid\'s parent shares their wishes'],
      // Mia has a parent set (Sam): an admin is not hers.
      ['p_alex', 'p_mia', 'a kid\'s parent shares their wishes'],
    ] as const) expect([by, p, (await make(by, p)).json().error]).toEqual([by, p, error]);
    const mia = (await make('p_sam', 'p_mia')).json();
    const robin = (await make('p_sam', 'p_robin')).json();
    // Leo has no parent set: the admins are his.
    expect((await make('p_alex', 'p_leo')).statusCode).toBe(201);
    const ids = async (who: string) => (await s.person(who).get('/api/links')).json().links.map((l: { label: string; person: { id: string } }) => l.person.id).sort();
    expect(await ids('p_sam')).toEqual(['p_mia', 'p_robin']);
    expect(await ids('p_alex')).toEqual(['p_leo', 'p_mia', 'p_robin']);
    expect(await ids('p_robin')).toEqual([]);
    expect(await ids('p_mia')).toEqual([]);
    expect(await ids('p_leo')).toEqual([]);
    // Only its maker and admins revoke it (the person never: a 404, as for none).
    expect((await s.person('p_robin').send('DELETE', `/api/links/${robin.link.id}`)).statusCode).toBe(404);
    expect((await s.person('p_mia').send('DELETE', `/api/links/${mia.link.id}`)).statusCode).toBe(404);
    expect((await s.person('p_alex').send('DELETE', `/api/links/${robin.link.id}`)).statusCode).toBe(204);
    expect((await s.person('p_sam').get('/api/links')).json().links.find((l: { id: string }) => l.id === robin.link.id).revokedAt).not.toBeNull();
  });

  it('a kid\'s share links follow the kid\'s current parents (review L-c)', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_sam').send('POST', '/api/people/p_mia/links', { label: 'Granny' }))).json();
    const listed = async (who: string) => (await s.person(who).get('/api/links')).json().links.map((l: { id: string }) => l.id);
    expect([await listed('p_sam'), await listed('p_robin')]).toEqual([[made.link.id], []]);
    // An admin makes Robin Mia's parent instead of Sam: the link goes with Mia.
    await ok(s.person('p_alex').send('PUT', '/api/people/p_mia/managers', { managerIds: ['p_robin'] }));
    expect([await listed('p_sam'), await listed('p_robin'), await listed('p_alex'), await listed('p_mia')]).toEqual([[], [made.link.id], [made.link.id], []]);
    expect((await s.person('p_sam').send('DELETE', `/api/links/${made.link.id}`)).statusCode).toBe(404);
    expect((await s.person('p_robin').send('DELETE', `/api/links/${made.link.id}`)).statusCode).toBe(204);
    // A grown-up's share link stays its maker's (and admins').
    const robin = (await ok(s.person('p_sam').send('POST', '/api/people/p_robin/links', { label: 'Neighbours' }))).json();
    expect([await listed('p_sam'), (await listed('p_robin')).includes(robin.link.id)]).toEqual([[robin.link.id], false]);
  });

  it('a kid\'s list says who answers the guest\'s questions for the kid, by kind and number, never by name (slice 2.1)', async () => {
    const db = household();
    const s = await start(db);
    const open = async (by: string, personId: string) => {
      const made = (await ok(s.person(by).send('POST', `/api/people/${personId}/links`, { label: 'Granny' }))).json();
      return s.guest(await ok(s.exchange(made.url)));
    };
    const by = async (g: Awaited<ReturnType<typeof open>>) => (await ok(g.get('/api/guest'))).json() as { answeredBy: string | null };
    const robin = await open('p_sam', 'p_robin');
    const mia = await open('p_sam', 'p_mia');
    const leo = await open('p_alex', 'p_leo');
    // A grown-up answers for themselves; Mia's one parent (Sam); Leo has none, so the one admin (Alex).
    expect([(await by(robin)).answeredBy, (await by(mia)).answeredBy, (await by(leo)).answeredBy]).toEqual([null, 'parent', 'admin']);
    // Two parents for Mia, two admins for Leo.
    await ok(s.person('p_alex').send('PUT', '/api/people/p_mia/managers', { managerIds: ['p_sam', 'p_robin'] }));
    db.update(t.person).set({ role: 'admin', adminSince: new Date().toISOString() }).where(eq(t.person.id, 'p_robin')).run();
    expect([(await by(mia)).answeredBy, (await by(leo)).answeredBy]).toEqual(['parents', 'admins']);
    // Nobody to name: Mia's only parent is a kid now (a kid manages no one), and Leo's household has no admin.
    db.delete(t.manager).where(eq(t.manager.kidId, 'p_mia')).run();
    db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_leo' }).run();
    db.update(t.person).set({ role: 'adult' }).where(eq(t.person.role, 'admin')).run();
    expect([(await by(mia)).answeredBy, (await by(leo)).answeredBy]).toEqual(['anyone', 'anyone']);
    // Never a name: no grown-up of the household is on the guest's page of a kid's list, but whoever shared it (ADR 0009).
    const { sharedBy, ...page } = (await ok(mia.get('/api/guest'))).json();
    expect(sharedBy).toBe('Sam');
    for (const name of ['Alex', 'Sam', 'Robin']) expect(JSON.stringify(page)).not.toContain(name);
  });

  it('one answer for every failure: unknown, revoked, and a browser whose household session the link is not for', async () => {
    const db = withDraws(household());
    const s = await start(db);
    const bad = await s.exchange('x#' + 'z'.repeat(43));
    expect([bad.statusCode, bad.json()]).toEqual([401, refusal('link_gone')]);
    const robin = (await s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' })).json();
    const mia = (await s.person('p_sam').send('POST', '/api/people/p_mia/links', { label: 'Granny' })).json();
    const cousin = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    // The person, a kid, and (a draw link) anyone in that draw: the one answer, no session made.
    for (const [url, who] of [[robin.url, 'p_robin'], [robin.url, 'p_mia'], [robin.url, 'p_leo'], [mia.url, 'p_mia'], [mia.url, 'p_leo'],
      [cousin.url, 'p_alex'], [cousin.url, 'p_sam'], [cousin.url, 'p_robin'], [cousin.url, 'p_mia']] as const) {
      const r = await s.exchange(url, who);
      expect([who, r.statusCode, r.json(), r.headers['set-cookie']]).toEqual([who, 401, bad.json(), undefined]);
    }
    expect(db.select().from(t.guestSession).all()).toEqual([]);
    // Someone giving to them may (testing the link they made, say); someone not in the draw may.
    expect((await s.exchange(robin.url, 'p_sam')).statusCode).toBe(200);
    const g = await s.exchange(mia.url, 'p_robin');
    expect(g.statusCode).toBe(200);
    expect((await s.exchange(cousin.url, 'p_leo')).statusCode).toBe(401);
    // Revoked: the session ends at once, the link opens nothing.
    expect((await s.person('p_sam').send('DELETE', `/api/links/${mia.link.id}`)).statusCode).toBe(204);
    expect((await s.guest(g).get('/api/guest')).statusCode).toBe(401);
    expect((await s.exchange(mia.url)).json()).toEqual(bad.json());
    const other = await s.inject({ method: 'POST', url: '/api/guest/session', payload: { token: 'z'.repeat(43) }, headers: { origin: 'https://evil.example' } });
    expect(other.statusCode).toBe(403);
  });

  it.each([
    { who: 'robin' as const, links: ['gR', 'gR2'] },
    { who: 'mia' as const, links: ['gM'] },
  ])('$who can never hold a working link to their own wishes: every answer is byte for byte that of a household with none', async ({ who, links }) => {
    const [a, none] = [await home(), await home()];
    // In one twin: their links, a fresh one made by another grown-up, a guest's claim on their wish; in the other none.
    const personId = `p_${who}`;
    const maker = who === 'mia' ? 'sam' : 'alex';
    const made = (await ok(as(a, maker).send('POST', `/api/people/${personId}/links`, { label: 'Neighbours' }))).json();
    const wish = who === 'mia' ? 'w_mia_bike' : (await ok(as(a, 'robin').send('POST', '/api/wishes', { personId, name: 'A lantern', celebrationId: null }))).json().id;
    if (who === 'robin') {
      await ok(as(none, 'robin').send('POST', '/api/wishes', { personId, name: 'A lantern', celebrationId: null }));
      const w = a.db.select().from(t.wish).where(eq(t.wish.id, wish)).get()!;
      none.db.update(t.wish).set({ id: w.id, createdAt: w.createdAt, updatedAt: w.updatedAt }).where(eq(t.wish.name, 'A lantern')).run();
    }
    await ok(as(a, links[0] as 'gR' | 'gM').send('PUT', `/api/guest/wishes/${wish}/claim`, { quantity: 1 }));
    none.db.delete(t.guestLink).where(eq(t.guestLink.personId, personId)).run();
    // A link they would make themselves: refused (and the same in both).
    for (const h of [a, none]) expect((await as(h, who).send('POST', `/api/people/${personId}/links`, { label: 'Me' })).statusCode).toBe(403);
    const [x, y] = [await reads(a, who), await reads(none, who)];
    for (const k of Object.keys(x)) expect(x[k], k).toBe(y[k]);
    // No answer of theirs carries an address or a token; and the one made for them does not open in their browser.
    expect(JSON.stringify(x)).not.toContain('/guest#');
    expect(JSON.stringify(x)).not.toContain(made.url.split('#')[1]);
    const r = await a.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token: made.url.split('#')[1] }, headers: { origin: ORIGIN, cookie: a.cookies[who]! } });
    expect(r.statusCode).toBe(401);
  }, 60_000);

  it('a link opens on two devices: the second exchange spends it, its maker sees both, and they are audited (review N2)', async () => {
    const db = household();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' })).json();
    expect(made.link.openedAt).toBeNull();
    // Refused exchanges spend nothing.
    expect((await s.exchange(made.url, 'p_robin')).statusCode).toBe(401);
    expect(db.select().from(t.guestLink).get()!.openedAt).toBeNull();
    const first = await s.exchange(made.url);
    expect(first.statusCode).toBe(200);
    const cookie = cookieOf(first);
    // Its one other device: a session of its own, and the first is told since when.
    const second = await ok(s.exchange(made.url));
    expect(second.json()).toMatchObject({ link: made.link.id, secondDeviceOn: new Date().toISOString().slice(0, 10) });
    expect((await ok(s.guest(first).get('/api/guest'))).json().secondDeviceOn).toBe(new Date().toISOString().slice(0, 10));
    expect(first.json().secondDeviceOn).toBeNull();
    expect(cookieOf(second)).not.toBe(cookie);
    // A third browser, with or without a household session that may open it: refused, no session made.
    for (const who of [undefined, 'p_sam']) {
      const again = await s.exchange(made.url, who);
      expect([again.statusCode, again.json(), again.headers['set-cookie']]).toEqual([409, refusal('link_two_devices'), undefined]);
    }
    expect(db.select().from(t.guestSession).all()).toHaveLength(2);
    // The same browser following the link again: its own session goes on (the same cookie, no new session).
    const same = await s.inject({ method: 'POST', url: '/api/guest/session', payload: { token: made.url.split('#')[1] }, headers: { origin: ORIGIN, cookie } });
    expect([same.statusCode, cookieOf(same)]).toEqual([200, cookie]);
    expect((await ok(s.exchange(made.url, undefined, cookieOf(second)))).statusCode).toBe(200);
    expect(db.select().from(t.guestSession).all()).toHaveLength(2);
    // The session lasts as long as the link (a browser keeps a cookie 400 days at most).
    const row = db.select().from(t.guestSession).get()!;
    expect(new Date(row.expiresAt).getTime() - new Date(row.createdAt).getTime()).toBe(400 * 86_400_000);
    // Its maker sees it opened, twice; each opening is audited once, with the link as its actor.
    const listed = (await s.person('p_alex').get('/api/links')).json().links[0];
    expect(listed.openedAt).toBe(db.select().from(t.guestLink).get()!.openedAt);
    expect(listed.openedAt).not.toBeNull();
    expect(listed.secondOpenedAt).not.toBeNull();
    expect(db.select().from(t.audit).all().filter((a) => a.action === 'link_opened').map((a) => [a.actorId, a.subjectId])).toEqual([[made.link.id, made.link.id], [made.link.id, made.link.id]]);
    // A revoked link answers as unknown, opened or not.
    await ok(s.person('p_alex').send('DELETE', `/api/links/${made.link.id}`));
    expect((await s.exchange(made.url)).statusCode).toBe(401);
    for (const x of [first, second]) expect((await s.guest(x).get('/api/guest')).statusCode).toBe(401);
  });

  it('a draw link opened by its host shows to the cousin: her page says a second device has it, a third is refused', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    // Alex is in the draw: in his browser, refused; on his phone (no household session) it opens, and spends the link.
    expect((await s.exchange(made.url, 'p_alex')).statusCode).toBe(401);
    expect((await s.exchange(made.url)).statusCode).toBe(200);
    expect((await ok(s.exchange(made.url))).json().secondDeviceOn).toBe(new Date().toISOString().slice(0, 10));
    expect((await s.exchange(made.url)).json().error).toBe('this link was opened on two devices: ask whoever sent it for a new address');
    expect((await s.person('p_alex').get('/api/links')).json().links[0].openedAt).not.toBeNull();
  });

  it('one browser keeps every link it opened, back and forth; a third device still gets the 409 (review M-a)', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    const s = await start(db);
    const robin = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const sam = (await ok(s.person('p_alex').send('POST', '/api/people/p_sam/links', { label: 'Godmother' }))).json();
    const cousin = (await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' }))).json();
    const first = await s.exchange(robin.url);
    let device = cookieOf(first);
    // The same device opens the others: each first exchange gives it a fresh value (review R-2), its links come along.
    for (const l of [sam, cousin]) {
      const next = cookieOf(await ok(s.exchange(l.url, undefined, device)));
      expect(next).not.toBe(device);
      device = next;
    }
    const page = (linkId: string) => s.inject({ url: '/api/guest', headers: { cookie: device, 'x-keepsake-link': linkId } });
    for (let i = 0; i < 2; i++) {
      for (const [l, who] of [[robin, 'Robin'], [sam, 'Sam']] as const) expect((await ok(page(l.link.id))).json().person.name).toBe(who);
      expect((await ok(page(cousin.link.id))).json().kind).toBe('draw');
      // Following each link again from that device opens it again.
      for (const l of [robin, sam, cousin]) expect((await s.exchange(l.url, undefined, device)).statusCode).toBe(200);
    }
    expect(db.select().from(t.guestSession).all()).toHaveLength(3);
    // A link it did not open, or one the device never named: nothing.
    expect((await page('l_nope')).statusCode).toBe(401);
    expect((await s.inject({ url: '/api/guest', headers: { cookie: device } })).statusCode).toBe(401);
    // One more device each; then a third browser (and another device cookie) gets the 409 for each.
    for (const l of [robin, sam, cousin]) await ok(s.exchange(l.url));
    for (const l of [robin, sam, cousin]) {
      expect((await s.exchange(l.url)).statusCode).toBe(409);
      expect((await s.exchange(l.url, undefined, `__Host-keepsake_guest=${'o'.repeat(43)}`)).statusCode).toBe(409);
    }
  });

  it('a planted device value is never kept: the first exchange gives a fresh one, and the planted one opens nothing (review R-2)', async () => {
    const db = household();
    const s = await start(db);
    const robin = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const sam = (await ok(s.person('p_alex').send('POST', '/api/people/p_sam/links', { label: 'Godmother' }))).json();
    // An attacker opens a link of their own with a value they chose, then plants that value in the victim's browser.
    const planted = `__Host-keepsake_guest=${'P'.repeat(43)}`;
    const own = (await ok(s.person('p_alex').send('POST', '/api/people/p_sam/links', { label: 'Mine' }))).json();
    const attacker = await ok(s.exchange(own.url, undefined, planted));
    expect(cookieOf(attacker)).not.toBe(planted);
    // The victim opens Robin's link carrying the planted value, then Sam's with what came back.
    const first = await ok(s.exchange(robin.url, undefined, planted));
    const victim = cookieOf(first);
    expect(victim).not.toBe(planted);
    expect(String([first.headers['set-cookie']].flat()[0])).toMatch(/^__Host-keepsake_guest=[A-Za-z0-9_-]{43}; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
    const page = (cookie: string, linkId: string) => s.inject({ url: '/api/guest', headers: { cookie, 'x-keepsake-link': linkId } });
    expect((await page(planted, robin.link.id)).statusCode).toBe(401);
    expect((await page(victim, robin.link.id)).statusCode).toBe(200);
    const second = cookieOf(await ok(s.exchange(sam.url, undefined, victim)));
    // The earlier values open nothing; the newest opens both of the victim's links, and the link stays on that device.
    for (const old of [planted, victim]) for (const l of [robin, sam]) expect((await page(old, l.link.id)).statusCode).toBe(401);
    for (const l of [robin, sam]) expect((await page(second, l.link.id)).statusCode).toBe(200);
    expect((await s.exchange(robin.url, undefined, second)).statusCode).toBe(200);
    // Robin's link on a second device too; there a further link moves both to a fresh value.
    const other = cookieOf(await ok(s.exchange(robin.url)));
    const moved = cookieOf(await ok(s.exchange(sam.url, undefined, other)));
    expect((await page(other, robin.link.id)).statusCode).toBe(401);
    for (const l of [robin, sam]) expect((await page(moved, l.link.id)).statusCode).toBe(200);
    expect((await s.exchange(robin.url, undefined, moved)).statusCode).toBe(200);
    expect((await s.exchange(robin.url, undefined, victim)).statusCode).toBe(409);
  });

  it('"Forget this link on this device" ends that device\'s session only; it opens twice in all, forgotten or not', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const first = await ok(s.exchange(made.url));
    const device = cookieOf(first);
    expect(db.select().from(t.guestLink).where(eq(t.guestLink.id, made.link.id)).get()!.openedBy).not.toBeNull();
    const out = await s.guest(first).send('POST', '/api/guest/sign-out');
    expect(out.statusCode).toBe(204);
    const cleared = String([out.headers['set-cookie']].flat()[0]).split('; ');
    for (const a of ['__Host-keepsake_guest=', 'Max-Age=0', 'Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict']) expect(cleared, a).toContain(a);
    expect(db.select().from(t.guestLink).where(eq(t.guestLink.id, made.link.id)).get()!.openedBy).toBeNull();
    expect(db.select().from(t.guestSession).all()).toEqual([]);
    // Opened again, on the same device or not, it is its second and last time; then only a new address does.
    const again = await ok(s.exchange(made.url, undefined, device));
    const third = await s.exchange(made.url, undefined, device);
    expect(third.statusCode).toBe(409);
    await ok(s.guest(again).send('POST', '/api/guest/sign-out'));
    expect(db.select().from(t.guestLink).where(eq(t.guestLink.id, made.link.id)).get()!.secondBy).toBeNull();
    expect((await s.exchange(made.url, undefined, device)).statusCode).toBe(409);
  });

  it('a first exchange ends any session the link still had', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const now = new Date().toISOString();
    db.insert(t.guestSession).values({ id: 'stray', linkId: made.link.id, deviceHash: hashToken('s'.repeat(43)), createdAt: now, lastSeenAt: now, expiresAt: '2999-01-01T00:00:00.000Z' }).run();
    await ok(s.exchange(made.url));
    expect(db.select().from(t.guestSession).all().map((x) => x.id)).not.toContain('stray');
    expect(db.select().from(t.guestSession).all()).toHaveLength(1);
  });

  it('a guest session of a link without a count ends after 30 days unused, and goes on while used (review L-2)', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother', lasts: '1y', opens: null }))).json();
    const t0 = Date.now();
    pin(new Date(t0));
    try {
      const g = s.guest(await s.exchange(made.url));
      for (const days of [29, 58]) { setNow(new Date(t0 + days * 86_400_000)); expect((await g.get('/api/guest')).statusCode, String(days)).toBe(200); }
      setNow(new Date(t0 + (58 + 30) * 86_400_000 + 60_000));
      expect((await g.get('/api/guest')).statusCode).toBe(401);
      expect(db.select().from(t.guestSession).all()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('each exchange takes its place in one statement: a stale read never opens a link a third time', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const stale = db.select().from(t.guestLink).where(eq(t.guestLink.id, made.link.id)).get()!;
    expect((await s.exchange(made.url)).statusCode).toBe(200);
    // Read before it was opened, used after: the second place, never the first again, whose session goes on.
    openLink(db, stale, hashToken('d'.repeat(43)), new Date(), 'p_alex');
    // Both taken: the conditional UPDATEs refuse, and nothing is written.
    expect(() => openLink(db, stale, hashToken('e'.repeat(43)), new Date(), 'p_alex')).toThrow('this link was opened on two devices');
    expect(db.select().from(t.guestSession).all()).toHaveLength(2);
    expect(db.select().from(t.audit).all().filter((a) => a.action === 'link_opened')).toHaveLength(2);
  });

  it('the exchange is rate limited like a sign-in', async () => {
    const s = await start(household());
    const codes = [];
    for (let i = 0; i < 22; i++) codes.push((await s.exchange('x#' + 'z'.repeat(43))).statusCode);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes.slice(20)).toEqual([429, 429]);
  });

  it('a guest session opens /guest/* only, and a person\'s session opens no /guest/* route', async () => {
    const h = await home();
    for (const u of ['/api/home', '/api/household', '/api/people/p_robin', '/api/links', '/api/celebrations']) expect((await as(h, 'gR').get(u)).statusCode, u).toBe(401);
    expect((await as(h, 'gR').send('POST', '/api/people/p_robin/questions', { text: 'x?' })).statusCode).toBe(401);
    expect((await as(h, 'gR').send('PUT', '/api/wishes/w_robin_scarf/claim', { quantity: 1 })).statusCode).toBe(401);
    expect((await as(h, 'robin').get('/api/guest')).statusCode).toBe(401);
  });

  it('a guest sees one person\'s listed wishes, claims once named, and names nobody', async () => {
    const h = await home();
    const robin = await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A lantern', celebrationId: null }));
    const lantern = robin.json().id;
    const kite = (await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A kite', celebrationId: null }))).json().id;
    await ok(as(h, 'quinn').send('PUT', `/api/wishes/${kite}/claim`, { quantity: 1 }));
    const page = (await as(h, 'gR').get('/api/guest')).json();
    // The scarf was given last Christmas: gone for givers. Quinn's claim on the kite names nobody.
    expect(page.wishes.map((w: { id: string }) => w.id).sort()).toEqual([lantern, kite].sort());
    expect(page.wishes.find((w: { id: string }) => w.id === kite).gift.claims).toEqual([{ giver: null, guest: null, imported: false, quantity: 1, state: 'claimed', mine: false, acting: false, with: [], how: null, arrived: false }]);
    // The one name on it, on purpose: the first name of whoever shared it (2026-12-25).
    expect(page.sharedBy).toBe('Alex');
    const body = JSON.stringify({ ...page, sharedBy: null });
    for (const leak of ['Quinn', 'p_quinn', 'Alex', 'p_alex', 'ideas']) expect(body, leak).not.toContain(leak);
    expect((await as(h, 'gR').send('PUT', '/api/guest/wishes/w_sam_book/claim', { quantity: 1 })).statusCode).toBe(404);
    expect((await as(h, 'gR').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 })).statusCode).toBe(404);
    h.db.update(t.guestLink).set({ guestName: null }).where(eq(t.guestLink.id, 'l_gR')).run();
    expect((await as(h, 'gR').send('PUT', `/api/guest/wishes/${lantern}/claim`, { quantity: 1 })).json().error).toBe('tell us your name first');
    expect((await ok(as(h, 'gR').send('PUT', '/api/guest/name', { name: 'Ada' }))).json().name).toBe('Ada');
    const c = await ok(as(h, 'gR').send('PUT', `/api/guest/wishes/${lantern}/claim`, { quantity: 1 }));
    expect(c.json().gift.claims).toEqual([{ giver: null, guest: null, imported: false, quantity: 1, state: 'claimed', mine: true, acting: true, with: [], how: null, arrived: false }]);
    expect((await as(h, 'gR2').get('/api/guest')).json().wishes.find((w: { id: string }) => w.id === lantern).gift.claims).toEqual([{ giver: null, guest: null, imported: false, quantity: 1, state: 'claimed', mine: false, acting: false, with: [], how: null, arrived: false }]);
    // The household's givers see the guest's name; Robin and the kids nothing.
    expect((await as(h, 'alex').get('/api/people/p_robin')).json().wishes.find((w: { id: string }) => w.id === lantern).gift.claims[0]).toMatchObject({ giver: null, guest: { name: 'Ada', label: 'Guest gR' } });
    await ok(as(h, 'gR').send('PATCH', `/api/guest/wishes/${lantern}/claim`, { state: 'bought' }));
    // When they give it: theirs to say and to see, nobody else's.
    const now = new Date().toISOString().slice(0, 10);
    expect((await ok(as(h, 'gR').send('PATCH', `/api/guest/wishes/${lantern}/claim`, { giveOn: now }))).json().gift.mine).toMatchObject({ state: 'bought', giveOn: now });
    for (const r of [await as(h, 'gR2').get('/api/guest'), await as(h, 'alex').get('/api/people/p_robin')]) expect(r.body).not.toContain(`"giveOn":"${now}"`);
    expect((await as(h, 'gR').send('DELETE', `/api/guest/wishes/${lantern}/claim`)).statusCode).toBe(204);
  });

  it.each([
    { title: 'a guest\'s claim and question for Robin', viewers: ['robin', 'mia', 'leo'] as const, kid: false },
    { title: 'a guest\'s claim on Mia\'s wish', viewers: ['mia', 'leo'] as const, kid: true },
  ])('the person and kids get the same answers with or without $title', async ({ viewers, kid }) => {
    const [a, none] = [await home(), await home()];
    for (const h of [a, none]) await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A lantern', celebrationId: null }));
    // Same ids in both, made at different moments: align them.
    const id = a.db.select().from(t.wish).where(eq(t.wish.name, 'A lantern')).get()!;
    none.db.update(t.wish).set({ id: id.id, createdAt: id.createdAt, updatedAt: id.updatedAt }).where(eq(t.wish.name, 'A lantern')).run();
    if (kid) await ok(as(a, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    else {
      await ok(as(a, 'gR').send('PUT', `/api/guest/wishes/${id.id}/claim`, { quantity: 1 }));
      await ok(as(a, 'gR').send('POST', '/api/guest/questions', { text: 'Which colour?' }));
    }
    for (const v of viewers) {
      const [x, y] = [await reads(a, v), await reads(none, v)];
      for (const k of Object.keys(x)) expect(x[k], `${v} ${k}`).toBe(y[k]);
    }
  }, 30_000);
  it('a share guest is told the days their wishes are for and their person\'s own birthday, named in the link\'s language (slice 1.10)', async () => {
    const h = await home();
    // Mia's birthday, named by Keepsake. Her one listed wish is for it; nothing of hers is for Christmas.
    h.db.update(t.celebration).set({ birthdayOf: 'p_mia', birthYear: 2019, name: birthdayName('en', ['Mia']) }).where(eq(t.celebration.id, 'c_mia')).run();
    const now = new Date().toISOString().slice(0, 10);
    const next = (mmdd: string) => (`${now.slice(0, 4)}-${mmdd}` >= now ? `${now.slice(0, 4)}-${mmdd}` : `${Number(now.slice(0, 4)) + 1}-${mmdd}`);
    const xmas = { id: 'c_xmas', name: 'Christmas', date: next('12-24'), birthday: false };
    const mia = { id: 'c_mia', name: birthdayName('en', ['Mia']), date: next('03-14'), birthday: true };
    expect((await as(h, 'gM').get('/api/guest')).json().occasions).toEqual([mia]);
    // An any-time wish counts for the person's next celebration: that one is named too.
    await ok(as(h, 'sam').send('POST', '/api/wishes', { personId: 'p_mia', name: 'A kite', celebrationId: null }));
    expect((await as(h, 'gM').get('/api/guest')).json().occasions).toEqual(xmas.date < mia.date ? [xmas, mia] : [mia]);
    // Robin lists nothing a guest could take (the scarf is given): no day at all.
    expect((await as(h, 'gR').get('/api/guest')).json().occasions).toEqual([]);
    // In the link's language where Keepsake gives the name.
    h.db.update(t.guestLink).set({ language: 'fr' }).where(eq(t.guestLink.id, 'l_gM')).run();
    expect((await as(h, 'gM').get('/api/guest')).json().occasions.find((o: { id: string }) => o.id === 'c_mia').name).toBe(birthdayName('fr', ['Mia']));
    // A one-off that is over is no day to give on.
    await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A lantern', celebrationId: 'c_xmas' }));
    expect((await as(h, 'gR').get('/api/guest')).json().occasions).toEqual([xmas]);
    h.db.update(t.celebration).set({ date: inDays(-3), recurrence: 'none' }).where(eq(t.celebration.id, 'c_xmas')).run();
    expect((await as(h, 'gR').get('/api/guest')).json().occasions).toEqual([]);
  });

  it('a share guest\'s days name nobody else: a birthday shared with a kid is their person\'s alone, a celebration no wish is for is left out (slice 1.10, ADR 0009)', async () => {
    const h = await home();
    // Robin and Mia share a birthday (Mia's merged into Robin's, named by Keepsake for both); Robin is also in a wedding
    // of Quinn's and Uma's that no wish of Robin's is for.
    h.db.insert(t.celebration).values([
      { id: 'c_rb', name: birthdayName('en', ['Robin', 'Mia']), date: '1990-06-01', poster: 'berry', recurrence: 'yearly', hostId: 'p_robin', birthdayOf: 'p_robin', birthYear: 1990, createdAt: new Date().toISOString() },
      { id: 'c_wed', name: 'Quinn and Uma\'s wedding', date: inDays(20), poster: 'gold', recurrence: 'none', hostId: 'p_quinn', createdAt: new Date().toISOString() },
    ]).run();
    h.db.update(t.celebration).set({ birthdayOf: 'p_mia', birthYear: 2019, mergedInto: 'c_rb' }).where(eq(t.celebration.id, 'c_mia')).run();
    h.db.insert(t.celebrationPerson).values([{ celebrationId: 'c_rb', personId: 'p_robin' }, { celebrationId: 'c_rb', personId: 'p_mia' }, { celebrationId: 'c_wed', personId: 'p_robin' }, { celebrationId: 'c_wed', personId: 'p_quinn' }, { celebrationId: 'c_wed', personId: 'p_uma' }]).run();
    await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A lantern', celebrationId: 'c_xmas' }));
    const page = (await as(h, 'gR').get('/api/guest')).json();
    expect(page.occasions.map((o: { id: string }) => o.id).sort()).toEqual(['c_rb', 'c_xmas']);
    expect(page.occasions.find((o: { id: string }) => o.id === 'c_rb')).toMatchObject({ name: birthdayName('en', ['Robin']), birthday: true });
    const body = JSON.stringify({ ...page, sharedBy: null });
    for (const leak of ['Mia', 'p_mia', 'Quinn', 'Uma', 'wedding', 'c_wed']) expect(body, leak).not.toContain(leak);
    // A wish for the wedding names it: the guest needs its name to give on its day.
    await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'A vase', celebrationId: 'c_wed' }));
    expect((await as(h, 'gR').get('/api/guest')).json().occasions.map((o: { id: string }) => o.id)).toContain('c_wed');
  });

  it('a share guest sees their person\'s sizes, likes and "please no", read-only', async () => {
    const h = await home();
    await ok(as(h, 'robin').send('PUT', '/api/people/p_robin/profile', { sizes: [{ label: 'Jumper', value: 'M' }], likes: ['Kites'], pleaseNo: ['Glitter'] }));
    await ok(as(h, 'sam').send('PUT', '/api/people/p_mia/profile', { sizes: [{ label: 'Shoes', value: '31' }] }));
    expect((await as(h, 'gR').get('/api/guest')).json().profile).toMatchObject({ sizes: [{ label: 'Jumper', value: 'M' }], likes: ['Kites'], pleaseNo: ['Glitter'] });
    expect((await as(h, 'gM').get('/api/guest')).json().profile).toMatchObject({ sizes: [{ label: 'Shoes', value: '31' }], likes: [], pleaseNo: [] });
    // Read-only: a guest's session opens no profile route, its own or the household's.
    for (const u of ['/api/people/p_robin/profile', '/api/guest/profile']) expect([401, 404], u).toContain((await as(h, 'gR').send('PUT', u, { likes: ['x'] })).statusCode);
    expect(h.db.select().from(t.profile).all().flatMap((r) => JSON.parse(r.likesJson))).toEqual(['Kites']);
  });

  it.each([
    { guest: 'gR' as const, person: 'p_robin' },
    { guest: 'gR2' as const, person: 'p_robin' },
    { guest: 'gM' as const, person: 'p_mia' },
  ])('$guest gets the same answers whatever anyone but their person keeps as a profile', async ({ guest, person }) => {
    const [a, b] = [await home(), await home()];
    setProfile(a.db, person, 'same'); setProfile(b.db, person, 'same');
    for (const p of PEOPLE_IDS.filter((x) => x !== person)) setProfile(a.db, p, `a-${p}`);
    const [x, y] = [await reads(a, guest), await reads(b, guest)];
    for (const k of Object.keys(x)) expect(x[k], k).toBe(y[k]);
    expect(x['/api/guest']).toContain('same kites');
  });
});

describe('a guest session left in a shared browser (review N1)', () => {
  /** A guest route's answer with these cookies along: status, body and headers but `date`. */
  const answer = async (h: Home, cookie: string, link: string, method: 'GET' | 'POST' = 'GET', url = '/api/guest', payload?: object) => {
    const r = await h.built.app.inject({ method, url, payload, headers: { cookie, origin: ORIGIN, 'x-keepsake-link': link } });
    return JSON.stringify([r.statusCode, r.body, Object.entries(r.headers).filter(([k]) => k !== 'date').sort()]);
  };
  const UNKNOWN_GUEST = `__Host-keepsake_guest=${'u'.repeat(43)}`;

  it.each([
    { who: 'robin' as const, guest: 'gR' as const },
    { who: 'mia' as const, guest: 'gM' as const },
    { who: 'mia' as const, guest: 'gR' as const },
    { who: 'leo' as const, guest: 'gM' as const },
  ])('$guest\'s session with $who signed in answers exactly like an unknown one, and ends', async ({ who, guest }) => {
    const h = await home();
    const both = `${h.cookies[guest]}; ${h.cookies[who]}`;
    const unknown = `${UNKNOWN_GUEST}; ${h.cookies[who]}`;
    for (const [m, u, b] of [['GET', '/api/guest'], ['POST', '/api/guest/questions', { text: 'Which colour?' }]] as const) {
      expect(await answer(h, both, `l_${guest}`, m, u, b), u).toBe(await answer(h, unknown, `l_${guest}`, m, u, b));
    }
    expect(await answer(h, both, `l_${guest}`)).not.toContain('set-cookie');
    expect(h.db.select().from(t.question).all()).toEqual([]);
    // The session is gone: without the household session along it opens nothing either.
    expect((await as(h, guest).get('/api/guest')).statusCode).toBe(401);
    expect(h.db.select().from(t.guestSession).where(eq(t.guestSession.linkId, `l_${guest}`)).all()).toEqual([]);
  });

  it('with someone signed in who may see it (giving to its person), the guest session goes on', async () => {
    const h = await home();
    for (const [who, guest] of [['sam', 'gR'], ['robin', 'gM'], ['alex', 'gM']] as const) {
      const r = await h.built.app.inject({ url: '/api/guest', headers: { cookie: `${h.cookies[guest]}; ${h.cookies[who]}`, 'x-keepsake-link': `l_${guest}` } });
      expect([who, guest, r.statusCode, r.headers['set-cookie']]).toEqual([who, guest, 200, undefined]);
    }
  });

  it('a draw guest\'s session with someone of that draw signed in: refused like an unknown one', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    db.insert(t.person).values({ id: 'p_quinn', name: 'Quinn', role: 'adult', createdAt: '2026-11-01T10:00:00.000Z' }).run();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    const g = await s.exchange(made.url);
    const link = { 'x-keepsake-link': made.link.id };
    // A grown-up outside the draw: the session goes on.
    const quinn = await s.inject({ url: '/api/guest', headers: { cookie: `${cookieOf(g)}; ${sessionCookie(db, 'p_quinn')}`, ...link } });
    expect(quinn.statusCode).toBe(200);
    const sam = await s.inject({ url: '/api/guest', headers: { cookie: `${cookieOf(g)}; ${sessionCookie(db, 'p_sam')}`, ...link } });
    const unknown = await s.inject({ url: '/api/guest', headers: { cookie: `__Host-keepsake_guest=${'u'.repeat(43)}; ${sessionCookie(db, 'p_sam')}`, ...link } });
    expect([sam.statusCode, sam.body, sam.headers['set-cookie']]).toEqual([unknown.statusCode, unknown.body, unknown.headers['set-cookie']]);
    expect((await s.guest(g).get('/api/guest')).statusCode).toBe(401);
  });
});

describe('personal draw links', () => {
  /** withDraws: Christmas's draw (Alex hosts; Alex, Sam, Robin, Mia). */
  const fresh = () => { const db = withDraws(household()); db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run(); return db; };

  it('a guest reads the draw\'s budget in its own currency, which a change of the household\'s leaves as it was (slice 3.4)', async () => {
    const db = fresh();
    const s = await start(db);
    const made = await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' });
    const g = s.guest(await s.exchange(made.json().url));
    expect((await g.get('/api/guest')).json().draw).toMatchObject({ budgetMinor: null, budgetCurrency: null });
    await ok(s.person('p_alex').send('PATCH', '/api/celebrations/c_xmas/draw', { budgetMinor: 3000 }));
    await ok(s.person('p_alex').send('PATCH', '/api/household', { currency: 'EUR' }));
    const page = (await g.get('/api/guest')).json();
    expect([page.currency, page.draw.budgetMinor, page.draw.budgetCurrency]).toEqual(['EUR', 3000, 'CHF']);
  });

  it('the host invites a guest: they join the draw, under its rules, see their own person\'s list for it, and the link ends with its day', async () => {
    const db = fresh();
    const s = await start(db);
    expect((await s.person('p_sam').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).statusCode).toBe(403);
    const made = await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json().link).toMatchObject({ kind: 'draw', label: 'Cousin Ada', celebration: { id: 'c_xmas', name: 'Christmas' } });
    const draw = (await s.person('p_alex').get('/api/celebrations/c_xmas/draw')).json();
    expect([draw.total, draw.guests]).toEqual([5, ['Cousin Ada']]);
    const g = s.guest(await s.exchange(made.json().url));
    const before = (await g.get('/api/guest')).json();
    expect(before).toMatchObject({ kind: 'draw', name: 'Cousin Ada', person: null, wishes: [], draw: { drawn: false, opened: false, total: 5 } });
    // No day to name before their person is known (slice 1.10).
    expect(before.occasions).toEqual([]);
    expect((await g.send('POST', '/api/guest/draw/open')).statusCode).toBe(409);
    expect((await g.send('POST', '/api/guest/questions', { text: 'x?' })).json().error).toBe('open your draw first: then you can ask your person');
    expect((await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run')).statusCode).toBe(200);
    const opened = (await ok(g.send('POST', '/api/guest/draw/open'))).json();
    expect(opened.draw).toMatchObject({ drawn: true, opened: true, openedCount: 1 });
    // The one day their list is for: the draw's, never their person's birthday or other celebrations (slice 1.10).
    expect(opened.occasions).toEqual([{ id: 'c_xmas', name: 'Christmas', date: draw.on, birthday: false }]);
    // Their person is one of the four (a guest never draws themselves); their list for Christmas, nothing else.
    expect(['p_alex', 'p_sam', 'p_robin', 'p_mia']).toContain(opened.person.id);
    const theirs = db.select().from(t.wish).all().filter((w) => w.personId === opened.person.id && w.state === 'listed' && (w.celebrationId === null || w.celebrationId === 'c_xmas'))
      .filter((w) => !db.select().from(t.claim).where(eq(t.claim.wishId, w.id)).all().some((c) => c.state === 'given')).map((w) => w.id).sort();
    expect(opened.wishes.map((w: { id: string }) => w.id).sort()).toEqual(theirs);
    // Whoever drew the guest sees a guest, by name.
    const pairsGuest = await Promise.all(['p_alex', 'p_sam', 'p_robin', 'p_mia'].map(async (p) => {
      await s.person(p).send('POST', '/api/celebrations/c_xmas/draw/open');
      return (await s.person(p).get('/api/celebrations/c_xmas/draw')).json().mine;
    }));
    expect(pairsGuest.filter((m) => m.receiverGuest).map((m) => m.receiver.name)).toEqual(['Cousin Ada']);
    // The draw's day is the link's last day; after it the link opens nothing.
    const last = (await s.person('p_alex').get('/api/links')).json().links[0].lastDay;
    expect(last).toBe(draw.on);
    const year = db.select().from(t.draw).get()!.year;
    db.update(t.draw).set({ year: year - 1, occasionOn: inDays(-1) }).where(eq(t.draw.id, 'd_xmas')).run();
    db.update(t.celebration).set({ date: inDays(-1), recurrence: 'none' }).where(eq(t.celebration.id, 'c_xmas')).run();
    expect((await g.get('/api/guest')).statusCode).toBe(401);
    expect((await s.exchange(made.json().url)).statusCode).toBe(401);
  });

  it('guests count toward the draw\'s rules: three people and a guest may draw; inviting after the draw draws again', async () => {
    const db = fresh();
    const s = await start(db);
    await s.person('p_alex').send('PATCH', '/api/celebrations/c_xmas/draw', { people: ['p_alex', 'p_sam', 'p_robin'] });
    expect((await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run')).json().error).toBe('a draw needs at least 4 people');
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' }));
    expect((await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run')).statusCode).toBe(200);
    expect(db.select().from(t.drawAssignment).all()).toHaveLength(4);
    await ok(s.person('p_sam').send('POST', '/api/celebrations/c_xmas/draw/open'));
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ben' }));
    const d = (await s.person('p_sam').get('/api/celebrations/c_xmas/draw')).json();
    expect(d).toMatchObject({ total: 5, opened: 0, guests: ['Cousin Ada', 'Cousin Ben'] });
    expect(d.redrawnAt).not.toBeNull();
    expect(db.select().from(t.drawAssignment).all()).toHaveLength(5);
    // With not last year's person on, five are needed: the guests count.
    await ok(s.person('p_alex').send('PATCH', '/api/celebrations/c_xmas/draw', { notLastYear: true }));
  });

  it('a revoked draw guest leaves a draw not drawn yet', async () => {
    const db = fresh();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    expect((await s.person('p_alex').send('DELETE', `/api/links/${made.link.id}`)).statusCode).toBe(204);
    expect((await s.person('p_alex').get('/api/celebrations/c_xmas/draw')).json()).toMatchObject({ total: 4, guests: [] });
  });

  it('while the draw is secret a draw guest\'s claim for another of its people names nobody', async () => {
    const db = fresh();
    // Whoever the guest draws has something on their Christmas list.
    for (const p of ['robin', 'mia']) db.insert(t.wish).values({ id: `w_${p}_xmas`, personId: `p_${p}`, celebrationId: 'c_xmas', name: 'A puzzle', state: 'listed', position: 9, addedBy: `p_${p}`, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const g = s.guest(await s.exchange(made.url));
    const page = (await ok(g.send('POST', '/api/guest/draw/open'))).json();
    const wish = page.wishes[0];
    expect(wish).toBeDefined();
    await ok(g.send('PUT', `/api/guest/wishes/${wish.id}/claim`, { quantity: 1 }));
    const viewer = ['p_alex', 'p_sam', 'p_robin'].find((p) => p !== page.person.id)!;
    const c = (await s.person(viewer).get(`/api/people/${page.person.id}`)).json().wishes.find((w: { id: string }) => w.id === wish.id).gift.claims[0];
    expect(c).toMatchObject({ giver: null, guest: null, quantity: 1 });
  });
});

describe('a new address for a link (review M-b)', () => {
  it('its managers give the same link a new token: the old address and session end, the new one opens on two devices again', async () => {
    const db = household();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' }))).json();
    const g = s.guest(await s.exchange(made.url));
    await ok(g.send('PUT', '/api/guest/name', { name: 'Ada' }));
    // Not the person, not a kid, not another grown-up: the 404 of none.
    for (const who of ['p_robin', 'p_mia', 'p_sam']) expect((await s.person(who).send('POST', `/api/links/${made.link.id}/address`)).statusCode, who).toBe(404);
    const again = await ok(s.person('p_alex').send('POST', `/api/links/${made.link.id}/address`));
    const fresh = again.json();
    expect(fresh.link).toMatchObject({ id: made.link.id, label: 'Godmother', guestName: 'Ada', openedAt: null, revokedAt: null });
    expect(fresh.url).not.toBe(made.url);
    expect((await g.get('/api/guest')).statusCode).toBe(401);
    expect((await s.exchange(made.url)).statusCode).toBe(401);
    const h = await s.exchange(fresh.url);
    expect([h.statusCode, h.json().name]).toEqual([200, 'Ada']);
    // Both places are free again: one more device, then no other.
    expect((await ok(s.exchange(fresh.url))).json().secondDeviceOn).not.toBeNull();
    expect((await s.exchange(fresh.url)).statusCode).toBe(409);
    expect(db.select().from(t.audit).all().filter((a) => a.subjectId === made.link.id).map((a) => [a.action, a.actorId]))
      .toEqual([['link_created', 'p_alex'], ['link_opened', made.link.id], ['link_reissued', 'p_alex'], ['link_opened', made.link.id], ['link_opened', made.link.id]]);
    // A revoked link gets no new address.
    await ok(s.person('p_alex').send('DELETE', `/api/links/${made.link.id}`));
    expect((await s.person('p_alex').send('POST', `/api/links/${made.link.id}/address`)).statusCode).toBe(404);
  });

  it('only whoever may make the link now gives it a new address: an admin in the draw who is not its host gets the invite\'s 403 (review R-1)', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    // Sam hosts Christmas; Alex (an admin) is in its draw; Quinn is an admin outside it.
    db.update(t.celebration).set({ hostId: 'p_sam' }).where(eq(t.celebration.id, 'c_xmas')).run();
    db.insert(t.person).values({ id: 'p_quinn', name: 'Quinn', role: 'admin', createdAt: '2026-11-01T10:00:00.000Z' }).run();
    const s = await start(db);
    const made = (await ok(s.person('p_sam').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' }))).json();
    await ok(s.person('p_sam').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const g = s.guest(await s.exchange(made.url));
    await ok(g.send('POST', '/api/guest/draw/open'));
    for (const admin of ['p_alex', 'p_quinn']) {
      const invite = await s.person(admin).send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ben' });
      const reissue = await s.person(admin).send('POST', `/api/links/${made.link.id}/address`);
      expect([admin, reissue.statusCode, reissue.body]).toEqual([admin, 403, invite.body]);
      expect(invite.statusCode).toBe(403);
      // Revoking stays theirs (the link is listed to admins).
      expect((await s.person(admin).get('/api/links')).json().links.map((l: { id: string }) => l.id)).toContain(made.link.id);
    }
    // Nothing changed: the cousin's session goes on; the host may reissue.
    expect((await g.get('/api/guest')).statusCode).toBe(200);
    expect(db.select().from(t.audit).all().filter((a) => a.action === 'link_reissued')).toEqual([]);
    const before = (await ok(g.get('/api/guest'))).json();
    expect(before.reissued).toBeNull();
    const fresh = (await ok(s.person('p_sam').send('POST', `/api/links/${made.link.id}/address`))).json();
    // The reissue shows: in the host's list (when, how often), and on the guest's new page (with the earlier one's last use).
    const today = new Date().toISOString().slice(0, 10);
    expect(fresh.link).toMatchObject({ reissueCount: 1, openedAt: null });
    expect(fresh.link.reissuedAt.slice(0, 10)).toBe(today);
    expect((await s.person('p_sam').get('/api/links')).json().links.find((l: { id: string }) => l.id === made.link.id)).toMatchObject({ reissueCount: 1, reissuedAt: fresh.link.reissuedAt });
    expect((await ok(s.exchange(fresh.url))).json().reissued).toEqual({ on: today, count: 1, earlierLastUsedOn: today });
    // Two more, the first of them never opened before the next: the page says the earlier one was never opened.
    await ok(s.person('p_sam').send('POST', `/api/links/${made.link.id}/address`));
    const fourth = (await ok(s.person('p_sam').send('POST', `/api/links/${made.link.id}/address`))).json();
    expect(fourth.link.reissueCount).toBe(3);
    expect((await ok(s.exchange(fourth.url))).json().reissued).toEqual({ on: today, count: 3, earlierLastUsedOn: null });
    // Share links: the creation rule. A kid's link (Sam is Mia's parent): an admin who is not her parent gets its 403.
    const mia = (await ok(s.person('p_sam').send('POST', '/api/people/p_mia/links', { label: 'Granny' }))).json();
    const make = await s.person('p_alex').send('POST', '/api/people/p_mia/links', { label: 'Granny' });
    expect([(await s.person('p_alex').send('POST', `/api/links/${mia.link.id}/address`)).body]).toEqual([make.body]);
    const robin = (await ok(s.person('p_sam').send('POST', '/api/people/p_robin/links', { label: 'Neighbours' }))).json();
    expect((await s.person('p_alex').send('POST', `/api/links/${robin.link.id}/address`)).statusCode).toBe(200);
  });

  it('a drawn draw keeps the guest\'s place, pair and claims: no re-draw and no second participant', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    for (const p of ['alex', 'sam', 'robin', 'mia']) db.insert(t.wish).values({ id: `w_${p}_xmas`, personId: `p_${p}`, celebrationId: 'c_xmas', name: 'A puzzle', state: 'listed', position: 9, addedBy: `p_${p}`, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    const s = await start(db);
    const made = (await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' }))).json();
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const g = s.guest(await s.exchange(made.url));
    const person = (await ok(g.send('POST', '/api/guest/draw/open'))).json().person.id as string;
    await ok(g.send('PUT', `/api/guest/wishes/w_${person.slice(2)}_xmas/claim`, { quantity: 1 }));
    // Her second device opens it, a third is refused; the host gives the link a new address.
    const tablet = s.guest(await ok(s.exchange(made.url)));
    expect((await tablet.get('/api/guest')).json().person.id).toBe(person);
    expect((await s.exchange(made.url)).statusCode).toBe(409);
    const before = { draw: db.select().from(t.draw).get(), participants: db.select().from(t.drawParticipant).all(), pairs: db.select().from(t.drawAssignment).all() };
    const fresh = (await ok(s.person('p_alex').send('POST', `/api/links/${made.link.id}/address`))).json();
    expect({ draw: db.select().from(t.draw).get(), participants: db.select().from(t.drawParticipant).all(), pairs: db.select().from(t.drawAssignment).all() }).toEqual(before);
    expect(before.participants.filter((p) => p.kind === 'guest')).toHaveLength(1);
    for (const x of [g, tablet]) expect((await x.get('/api/guest')).statusCode).toBe(401);
    // On the new device: the same person, opened already, and her claim is hers.
    const page = (await ok(s.exchange(fresh.url))).json();
    expect([page.person.id, page.draw.opened]).toEqual([person, true]);
    expect(page.wishes.find((w: { id: string }) => w.id === `w_${person.slice(2)}_xmas`).gift.claims).toEqual([expect.objectContaining({ mine: true, state: 'claimed' })]);
    expect((await s.person('p_alex').get('/api/celebrations/c_xmas/draw')).json()).toMatchObject({ total: 5, guests: ['Cousin Ada'] });
  });

  it('the person and kids get the same answers whether a link to the person\'s wishes was given a new address', async () => {
    const [a, none] = [await home(), await home()];
    await ok(as(a, 'alex').send('POST', '/api/links/l_gR/address'));
    await ok(as(a, 'sam').send('POST', '/api/links/l_gM/address'));
    for (const v of ['robin', 'mia', 'leo'] as const) {
      const [x, y] = [await reads(a, v), await reads(none, v)];
      for (const k of Object.keys(x)) expect(x[k], `${v} ${k}`).toBe(y[k]);
    }
  }, 30_000);
});

describe('a guest\'s claims once they cannot manage them (review M1)', () => {
  it('revoking a link: only-made claims go, bought ones stay with nobody\'s name; the person and kids learn nothing', async () => {
    const [a, none] = [await home(), await home()];
    for (const h of [a, none]) for (const name of ['A lantern', 'A kite']) await ok(as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_robin', name, celebrationId: null }));
    for (const name of ['A lantern', 'A kite']) {
      const w = a.db.select().from(t.wish).where(eq(t.wish.name, name)).get()!;
      none.db.update(t.wish).set({ id: w.id, createdAt: w.createdAt, updatedAt: w.updatedAt }).where(eq(t.wish.name, name)).run();
    }
    const id = (name: string) => a.db.select().from(t.wish).where(eq(t.wish.name, name)).get()!.id;
    await ok(as(a, 'gR').send('PUT', `/api/guest/wishes/${id('A lantern')}/claim`, { quantity: 1 }));
    await ok(as(a, 'gR2').send('PUT', `/api/guest/wishes/${id('A kite')}/claim`, { quantity: 1 }));
    await ok(as(a, 'gR2').send('PATCH', `/api/guest/wishes/${id('A kite')}/claim`, { state: 'bought' }));
    for (const h of [a, none]) for (const l of ['l_gR', 'l_gR2']) expect((await as(h, 'alex').send('DELETE', `/api/links/${l}`)).statusCode).toBe(204);
    expect(a.db.select().from(t.claim).all().filter((c) => [id('A lantern'), id('A kite')].includes(c.wishId)).map((c) => [c.wishId === id('A kite'), c.state, c.guestId, c.giverId]))
      .toEqual([[true, 'bought', null, null]]);
    // The lantern is free again for the household; the kite shows as bought by nobody named.
    await ok(as(a, 'sam').send('PUT', `/api/wishes/${id('A lantern')}/claim`, { quantity: 1 }));
    await ok(as(none, 'sam').send('PUT', `/api/wishes/${id('A lantern')}/claim`, { quantity: 1 }));
    expect((await as(a, 'alex').get('/api/people/p_robin')).json().wishes.find((w: { id: string }) => w.id === id('A kite')).gift.claims)
      .toEqual([{ giver: null, guest: null, imported: false, quantity: 1, state: 'bought', mine: false, acting: false, with: [], how: null, arrived: false }]);
    for (const v of ['robin', 'mia', 'leo'] as const) {
      const [x, y] = [await reads(a, v), await reads(none, v)];
      for (const k of Object.keys(x)) expect(x[k], `${v} ${k}`).toBe(y[k]);
    }
  }, 60_000);

  it('a re-draw that gives a draw guest someone else, and removing their celebration, keep their claims while the draw\'s veil covers them (Gate surprise M1)', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    for (const p of ['alex', 'sam', 'robin', 'mia']) db.insert(t.wish).values({ id: `w_${p}_xmas`, personId: `p_${p}`, celebrationId: 'c_xmas', name: 'A puzzle', state: 'listed', position: 9, addedBy: `p_${p}`, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const g = s.guest(await s.exchange(made.url));
    const first = (await ok(g.send('POST', '/api/guest/draw/open'))).json().person.id as string;
    await ok(g.send('PUT', `/api/guest/wishes/w_${first.slice(2)}_xmas/claim`, { quantity: 1 }));
    const guestClaims = () => db.select().from(t.claim).all().filter((c) => c.guestId === made.link.id || (c.giverId === null && c.wishId.endsWith('_xmas')));
    expect(guestClaims()).toHaveLength(1);
    // Drawn again until the guest has someone else: their claim on the first person's wish stays, and counts (were it
    // to go, the one claim that went would name whom they drew, Gate surprise M1).
    let now = first;
    for (let i = 0; i < 15 && now === first; i++) {
      await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
      now = (await ok(g.send('POST', '/api/guest/draw/open'))).json().person.id as string;
    }
    expect(now).not.toBe(first);
    expect(guestClaims()).toHaveLength(1);
    // With their new person: a claim, then the celebration goes; both stay, as nobody's claims, under its veil.
    await ok(g.send('PUT', `/api/guest/wishes/w_${now.slice(2)}_xmas/claim`, { quantity: 1 }));
    expect(guestClaims()).toHaveLength(2);
    expect((await s.person('p_alex').send('DELETE', '/api/celebrations/c_xmas')).statusCode).toBe(204);
    expect(db.select().from(t.claim).all().filter((c) => c.giverId === null && c.guestId === null && c.imported === 0)).toHaveLength(2);
  });
});

describe('a wish moved out of a draw guest\'s reach (review L-a)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('their claims stay while the draw covers them (Gate surprise M1), unnamed; the person and kids learn nothing', async () => {
    pin(new Date());
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    // Another celebration everyone in the draw is part of, to move a Christmas wish to.
    db.insert(t.celebration).values({ id: 'c_summer', name: 'Summer party', date: inDays(60), poster: 'gold', recurrence: 'none', hostId: 'p_alex', createdAt: '2026-11-01T10:00:00.000Z' }).run();
    for (const p of ['alex', 'sam', 'robin', 'mia']) {
      db.insert(t.celebrationPerson).values({ celebrationId: 'c_summer', personId: `p_${p}` }).run();
      for (const n of ['1', '2']) db.insert(t.wish).values({ id: `w_${p}_xmas${n}`, personId: `p_${p}`, celebrationId: 'c_xmas', name: `A puzzle ${n}`, state: 'listed', position: 8 + Number(n), addedBy: `p_${p}`, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    }
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const g = s.guest(await s.exchange(made.url));
    const person = (await ok(g.send('POST', '/api/guest/draw/open'))).json().person.id as string;
    const p = person.slice(2);
    // Whoever keeps the person's list moves the wishes: a kid's parent for Mia.
    const mover = person === 'p_mia' ? 'p_sam' : person;
    // Who may not know: the person and kids (a kid's parent sees the kid's gifts, so their answers are not compared).
    const viewers = [...new Set([person, 'p_mia', 'p_leo'])];
    const cookies = Object.fromEntries([...new Set([...viewers, mover])].map((v) => [v, sessionCookie(db, v)]));
    // The twin: the same household up to here, without the guest's claims.
    const twinDb = drizzle(new Database(db.$client.serialize()), { schema: t }) as unknown as Db;
    twinDb.$client.pragma('foreign_keys = ON');
    const twin = await buildApp(standalone(), twinDb);
    apps.push(twin);
    await ok(g.send('PUT', `/api/guest/wishes/w_${p}_xmas1/claim`, { quantity: 1 }));
    await ok(g.send('PUT', `/api/guest/wishes/w_${p}_xmas2/claim`, { quantity: 1 }));
    await ok(g.send('PATCH', `/api/guest/wishes/w_${p}_xmas2/claim`, { state: 'bought' }));
    const answers = async (inject: typeof s.inject) => {
      const out: string[] = [];
      for (const n of ['1', '2']) {
        const r = await inject({ method: 'PATCH', url: `/api/wishes/w_${p}_xmas${n}`, payload: { celebrationId: 'c_summer' }, headers: { cookie: cookies[mover]!, origin: ORIGIN } });
        if (mover === person) out.push(`${r.statusCode} ${r.body}`);
        else expect(r.statusCode).toBe(200);
      }
      for (const v of viewers) for (const u of ['/api/home', `/api/people/${person}`, `/api/people/${person}?for=c_summer`, '/api/celebrations/c_summer']) {
        const r = await inject({ url: u, headers: { cookie: cookies[v]! } });
        out.push(`${v} ${u} ${r.statusCode} ${r.body} ${JSON.stringify(Object.entries(r.headers).filter(([k]) => k !== 'date').sort())}`);
      }
      return out;
    };
    const [x, y] = [await answers(s.inject), await answers(twin.app.inject.bind(twin.app))];
    expect(x).toEqual(y);
    // Both stay, the only-made one too, and still count: nobody claims it twice, and nothing says it was the guest's.
    expect(db.select().from(t.claim).all().filter((c) => c.wishId.includes('_xmas')).map((c) => [c.wishId, c.state, c.guestId, c.giverId]).sort())
      .toEqual([[`w_${p}_xmas1`, 'claimed', made.link.id, null], [`w_${p}_xmas2`, 'bought', made.link.id, null]]);
    const other = ['p_alex', 'p_sam', 'p_robin'].find((q) => q !== person && q !== mover)!;
    expect((await s.person(other).send('PUT', `/api/wishes/w_${p}_xmas1/claim`, { quantity: 1 })).statusCode).toBe(409);
  });
});

describe('a wish waiting for a parent, or removed by a kid, stays within a guest\'s reach', () => {
  it('a kid\'s change keeps her wish listed (slice 1.13): the guest\'s claim stays theirs throughout', async () => {
    const h = await home();
    await ok(as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'mia').send('PATCH', '/api/wishes/w_mia_bike', { note: 'A blue one' }));
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, 'w_mia_bike')).get()!.state).toBe('listed');
    expect((await as(h, 'gM').get('/api/guest')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike')).toMatchObject({ note: 'A blue one', gift: { claims: [expect.objectContaining({ mine: true })] } });
  });

  it('one waiting for a parent (a kid\'s new picture sends a listed wish back, ADR 0013) keeps the guest\'s claim, theirs again once approved', async () => {
    const h = await home();
    await ok(as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'alex').send('PATCH', '/api/wishes/w_alex_tent', { note: 'Any change settles guests\' claims' }));
    expect(h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all().map((c) => [c.guestId, c.state])).toEqual([['l_gM', 'claimed']]);
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/approve'));
    expect((await as(h, 'gM').get('/api/guest')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike').gift.claims).toEqual([expect.objectContaining({ mine: true })]);
  });

  it('a kid\'s removal: the guest with a claim still sees it as it was, gives or releases it, and the claim stays through every change until a parent puts it back', async () => {
    const h = await home();
    await ok(as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'mia').send('DELETE', '/api/wishes/w_mia_bike'));
    // A promise never vanishes (ADR 0018): listed, as it read before, with the guest's claim; no new claim on it.
    const seen = (await as(h, 'gM').get('/api/guest')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike');
    expect(seen).toMatchObject({ state: 'listed', canEdit: false, gift: { claims: [expect.objectContaining({ mine: true })] } });
    expect((await as(h, 'gM').get('/api/guest')).body).not.toContain('"removed"');
    h.db.insert(t.wishPicture).values({ wishId: 'w_mia_bike', jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }).run();
    expect((await as(h, 'gM').get('/api/guest/wishes/w_mia_bike/picture')).statusCode).toBe(200);
    const more = await as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 });
    expect([more.statusCode, more.json().code]).toEqual([409, 'listed_only']);
    await ok(as(h, 'gM').send('PATCH', '/api/guest/wishes/w_mia_bike/claim', { state: 'bought' }));
    await ok(as(h, 'alex').send('PATCH', '/api/wishes/w_alex_tent', { note: 'Any change settles guests\' claims' }));
    expect(h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all().map((c) => [c.guestId, c.state])).toEqual([['l_gM', 'bought']]);
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    expect((await as(h, 'gM').get('/api/guest')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike').gift.claims).toEqual([expect.objectContaining({ mine: true, state: 'bought' })]);
  });

  it('a kid\'s removal: a revoked link\'s claim settles as on any wish, one only claimed goes and one bought stays unnamed', async () => {
    const [claimedOnly, bought] = [await home(), await home()];
    for (const h of [claimedOnly, bought]) await ok(as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(bought, 'gM').send('PATCH', '/api/guest/wishes/w_mia_bike/claim', { state: 'bought' }));
    for (const h of [claimedOnly, bought]) {
      await ok(as(h, 'mia').send('DELETE', '/api/wishes/w_mia_bike'));
      expect((await as(h, 'sam').send('DELETE', '/api/links/l_gM')).statusCode).toBe(204);
    }
    const left = (h: Home) => h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all().map((c) => [c.guestId, c.state]);
    expect([left(claimedOnly), left(bought)]).toEqual([[], [[null, 'bought']]]);
    // So one only claimed no longer keeps it: it goes 30 days later; one bought stays with its gift.
    for (const h of [claimedOnly, bought]) h.built.morning(new Date(Date.now() + 31 * 86_400_000));
    const state = (h: Home) => h.db.select().from(t.wish).where(eq(t.wish.id, 'w_mia_bike')).get()?.state;
    expect([state(claimedOnly), state(bought)]).toEqual([undefined, 'removed']);
  });

  it('a kid\'s removal: a guest who releases their claim no longer sees it; a guest with none never did', async () => {
    const h = await home();
    await ok(as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect((await as(h, 'gM').send('DELETE', '/api/guest/wishes/w_mia_bike/claim')).statusCode).toBe(204);
    expect((await as(h, 'gM').get('/api/guest')).body).not.toContain('w_mia_bike');
    h.db.insert(t.wishPicture).values({ wishId: 'w_mia_bike', jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }).run();
    const [r, missing] = [await as(h, 'gM').get('/api/guest/wishes/w_mia_bike/picture'), await as(h, 'gM').get('/api/guest/wishes/w_nothing/picture')];
    expect([r.statusCode, r.json()]).toEqual([missing.statusCode, missing.json()]);
    const more = await as(h, 'gM').send('PUT', '/api/guest/wishes/w_mia_bike/claim', { quantity: 1 });
    expect(more.statusCode).toBe(404);
    expect(h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all()).toEqual([]);
  });
});

describe('guests\' names (review M2)', () => {
  it('never a household member\'s, case and accents aside, and no control characters; claims show the guest as one', async () => {
    const h = await home();
    for (const name of ['Robin', 'robin', ' ROBIN ', 'Róbin', 'Alex']) expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name })).json().error, name).toBe('someone in the household has that name: add something to tell them apart');
    for (const name of ['Ada\u202Emiss', 'Ada\u0007']) expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name })).json().error).toBe('name: 1 to 60 characters, without control characters');
    expect((await as(h, 'alex').send('POST', '/api/people/p_robin/links', { label: 'Gran\u2066ny' })).json().error).toBe('label: 1 to 60 characters, without control characters');
    expect((await ok(as(h, 'gR').send('PUT', '/api/guest/name', { name: 'Robin from next door' }))).json().name).toBe('Robin from next door');
    const db = withDraws(household());
    const s = await start(db);
    expect((await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'sam' })).json().error).toBe('someone in the household has that name: add something to tell them apart');
    expect(db.select().from(t.guestLink).all()).toEqual([]);
  });

  it('never "Someone" in any language while a person nobody named reads so, a member neither; once all are named it is free', async () => {
    const h = await home();
    h.db.update(t.person).set({ name: '' }).where(eq(t.person.id, 'p_leo')).run();
    expect((await ok(as(h, 'alex').get('/api/household'))).json().people.find((p: { id: string }) => p.id === 'p_leo').name).toBe('Someone');
    for (const name of ['Someone', 'someone', 'Quelqu’un', "Quelqu'un", 'quelqu‘un', 'Jemand', 'कोई', 'ഒരാൾ']) {
      const r = await as(h, 'gR').send('PUT', '/api/guest/name', { name });
      expect([name, r.statusCode, r.json()]).toEqual([name, 409, refusal('guest_name_household')]);
    }
    const r = await as(h, 'alex').send('POST', '/api/people', { name: 'Jemand', role: 'adult' });
    expect([r.statusCode, r.json()]).toEqual([409, refusal('member_name_like')]);
    h.db.update(t.person).set({ name: 'Leo' }).where(eq(t.person.id, 'p_leo')).run();
    expect((await ok(as(h, 'gR').send('PUT', '/api/guest/name', { name: 'Someone' }))).json().name).toBe('Someone');
  });
});

describe('names that show nothing, and members named like guests (review L-b)', () => {
  it('format characters are refused in guests\' names and labels, and characters that show nothing never tell a name apart', async () => {
    const h = await home();
    for (const name of ['Robin\u200B', 'Ro\u200Bbin', 'Ro\u00ADbin', 'Rob\u2060in', 'Ada\u200D', 'Ada\uFEFF', 'Ad\u3164a', 'Ada\u180E'])
      expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name })).json().error, JSON.stringify(name)).toBe('name: 1 to 60 characters, without control characters');
    expect((await as(h, 'alex').send('POST', '/api/people/p_robin/links', { label: 'Gran\u00ADny' })).json().error).toBe('label: 1 to 60 characters, without control characters');
    // Invisible marks that are not format characters (a grapheme joiner, a variation selector) still compare away.
    for (const name of ['Ro\u034Fbin', 'Robin\uFE0F']) expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name })).json().error, JSON.stringify(name)).toBe('someone in the household has that name: add something to tell them apart');
    const { sameName } = await import('../src/guests/guests');
    expect(sameName('Ro\u00ADbin', 'robin')).toBe(true);
    expect(sameName('Rob\u2060in', 'ROBIN')).toBe(true);
    // Look-alikes of other scripts (Gate re-attack): a guest named with a Cyrillic о or a Braille blank is no other Robin.
    expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name: 'R\u043Ebin' })).json().error).toBe('someone in the household has that name: add something to tell them apart');
    expect((await as(h, 'gR').send('PUT', '/api/guest/name', { name: 'Robin\u2800' })).json().error).toBe('name: 1 to 60 characters, without control characters');
    expect(sameName('Gr\u0430ndp\u0430', 'grandpa')).toBe(true);
    expect(sameName('Ian', 'lan')).toBe(false);
  });

  it('a new member (or a new name) like a guest the admin sees is refused until confirmed; a guest on the admin\'s own wishes never shows', async () => {
    const h = await home();
    await ok(as(h, 'gR').send('PUT', '/api/guest/name', { name: 'Ada' }));
    for (const name of ['Ada', ' ada ', 'Guest gM']) {
      const r = await as(h, 'alex').send('POST', '/api/people', { name, role: 'adult' });
      expect([name, r.statusCode, r.json().error]).toEqual([name, 409, 'a guest by link has that name: add something to tell them apart, or confirm']);
    }
    expect((await as(h, 'alex').send('PATCH', '/api/people/p_quinn', { name: 'ADA' })).statusCode).toBe(409);
    expect((await ok(as(h, 'alex').send('PATCH', '/api/people/p_quinn', { name: 'ADA', confirmName: true }))).json().name).toBe('ADA');
    expect((await as(h, 'alex').send('POST', '/api/people', { name: 'Ada', role: 'adult', confirmName: true })).statusCode).toBe(201);
    // A guest of a link to Alex's own wishes (made by Sam): Alex never lists it, so nothing tells him of it.
    const own = (await ok(as(h, 'sam').send('POST', '/api/people/p_alex/links', { label: 'Neighbours' }))).json();
    const g = await h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token: own.url.split('#')[1] }, headers: { origin: ORIGIN } });
    await ok(h.built.app.inject({ method: 'PUT', url: '/api/guest/name', payload: { name: 'Bea' }, headers: { origin: ORIGIN, cookie: cookieOf(g), 'x-keepsake-link': own.link.id } }));
    expect((await as(h, 'alex').send('POST', '/api/people', { name: 'Bea', role: 'adult' })).statusCode).toBe(201);
  });
});

describe('a draw guest\'s profiles', () => {
  it('none before their draw is opened, then their own person\'s only: nobody else\'s changes a byte', async () => {
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    const s = await start(db);
    const made = (await s.person('p_alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' })).json();
    const g = s.guest(await s.exchange(made.url));
    const before = (await ok(g.get('/api/guest'))).body;
    expect(JSON.parse(before).profile).toBeNull();
    const ids = db.select().from(t.person).all().map((p) => p.id);
    for (const p of ids) setProfile(db, p, `x-${p}`);
    expect((await ok(g.get('/api/guest'))).body).toBe(before);
    await ok(s.person('p_alex').send('POST', '/api/celebrations/c_xmas/draw/run'));
    const opened = (await ok(g.send('POST', '/api/guest/draw/open'))).json();
    const mine = opened.person.id as string;
    expect(opened.profile).toMatchObject({ likes: [`x-${mine} kites`] });
    const after = (await ok(g.get('/api/guest'))).body;
    for (const p of ids.filter((x) => x !== mine)) setProfile(db, p, `y-${p}`);
    expect((await ok(g.get('/api/guest'))).body).toBe(after);
    for (const p of ids.filter((x) => x !== mine)) expect(after, p).not.toContain(`x-${p} `);
  });
});

it('tokens look like every other token', () => expect(tokenOf('gR')).toHaveLength(43));

describe('under HomersLab, guest links wait for the edge (Gate routes L5)', () => {
  it('a link left from a standalone past gets no new address, and its token opens nothing', async () => {
    const db = withM4(household());
    db.update(t.person).set({ externalId: 'hl-alex' }).where(eq(t.person.id, 'p_alex')).run();
    const built = await buildApp(homerslab(), db);
    apps.push(built);
    const alex = { ...hl('hl-alex', 'Alex', 'admin'), origin: ORIGIN };
    const send = (url: string, headers: Record<string, string>, payload?: object) => built.app.inject({ method: 'POST', url, headers, payload, remoteAddress: '127.0.0.1' });
    expect((await send('/api/people/p_robin/links', alex, { label: 'Friends' })).statusCode).toBe(409);
    const reissue = await send('/api/links/l_leo/address', alex);
    expect([reissue.statusCode, reissue.json()]).toEqual([409, refusal('guests_off')]);
    expect((await send('/api/guest/session', { origin: ORIGIN }, { token: 'b'.repeat(43) })).statusCode).toBe(409);
  });
});
