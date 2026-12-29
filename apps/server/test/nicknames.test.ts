// Names (slice 4.7, ADR 0018; spec §15): the name someone goes by in Keepsake (a display name, read by everyone, guests
// too, and never changed by the edge), and what each person calls the others (a nickname, read by that viewer alone and
// by the parents who set it for a kid). The sweep at the end asks every GET of contracts/openapi.yaml as every seeded
// person and the guest, and finds each nickname only where it may be.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { joinPeople } from '../src/household/kept';
import { passkeysOf } from '../src/auth/passkeys';
import { today } from '../src/celebrations/dates';
import { seeded } from './answers';
import { CALENDAR_TOKEN, GUEST_TOKEN, hl, homerslab, household, isPublic, ops, ORIGIN, sessionCookie, standalone, withM4 } from './helpers';

// household(): Alex (admin), Sam and Robin (grown-ups), Mia (Sam's kid), Leo (a kid nobody is parent of: the admins
// decide for him), Pat (p_gone). withM4(): Robin's birthday, Sam's and Mia's one, Leo's; Alex's share link to Sam for
// the guest Ada.
let built: BuiltApp;
let db: Db;
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const get = async (who: string, url: string) => (await send(who, 'GET', url)).json();
const personIn = (h: { people: { id: string }[] }, id: string) => h.people.find((p) => p.id === id) as Record<string, unknown> | undefined;
const row = (id: string) => db.select().from(t.person).where(eq(t.person.id, id)).get()!;
/** withM4() with Robin's birthday named by Keepsake (withM4 names it by her id, as by hand). */
const named = () => {
  const db = withM4(household());
  db.update(t.celebration).set({ name: 'Robin’s birthday' }).where(eq(t.celebration.id, 'c_b1')).run();
  return db;
};

describe('the name someone goes by', () => {
  beforeEach(async () => { db = named(); built = await buildApp(standalone(), db); });

  it('is theirs to choose, read back in their settings, and everyone reads it in place of their own', async () => {
    const r = await send('p_robin', 'PATCH', '/me/settings', { displayName: '  Robin Rae  ' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ displayName: 'Robin Rae' });
    expect(row('p_robin')).toMatchObject({ name: 'Robin', displayName: 'Robin Rae' });
    for (const who of ['p_alex', 'p_sam', 'p_mia']) expect(personIn(await get(who, '/household'), 'p_robin')).toMatchObject({ name: 'Robin Rae' });
    // only whoever may change it (they, their keepers, the admins) reads that it is a display name
    expect(personIn(await get('p_robin', '/household'), 'p_robin')).toMatchObject({ name: 'Robin Rae', displayName: 'Robin Rae' });
    expect(personIn(await get('p_sam', '/household'), 'p_robin')).not.toHaveProperty('displayName');
    // a birthday Keepsake names follows it, in every language; the stored name keeps their own
    const year = await get('p_sam', '/celebrations');
    expect(year.upcoming.find((c: { id: string }) => c.id === 'c_b1')).toMatchObject({ name: 'Robin Rae’s birthday', autoName: true });
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, 'c_b1')).get()!.name).toBe('Robin’s birthday');
    // blank or null goes back to their own
    expect((await send('p_robin', 'PATCH', '/me/settings', { displayName: ' ' })).json()).toMatchObject({ displayName: null });
    expect(personIn(await get('p_sam', '/household'), 'p_robin')).toMatchObject({ name: 'Robin' });
  });

  it('a form sending back the birthday\'s name as shown (the display name) leaves it named by Keepsake', async () => {
    await send('p_robin', 'PATCH', '/me/settings', { displayName: 'Robin Rae' });
    const r = await send('p_alex', 'PATCH', '/celebrations/c_b1', { name: 'Robin Rae’s birthday' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ name: 'Robin Rae’s birthday', autoName: true });
    await send('p_robin', 'PATCH', '/me/settings', { displayName: null });
    expect((await get('p_alex', '/celebrations')).upcoming.find((c: { id: string }) => c.id === 'c_b1')).toMatchObject({ name: 'Robin’s birthday' });
  });

  it('a guest reads it too: whose list it is, and the first name of whoever shared it', async () => {
    await send('p_sam', 'PATCH', '/me/settings', { displayName: 'Samira Okafor' });
    await send('p_alex', 'PATCH', '/me/settings', { displayName: 'Lex Moreau' });
    const device = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    const g = await built.app.inject({ method: 'GET', url: '/api/guest', headers: { origin: ORIGIN, cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam' } });
    expect(g.statusCode, g.body).toBe(200);
    expect(g.json()).toMatchObject({ person: { id: 'p_sam', name: 'Samira Okafor' }, sharedBy: 'Lex' });
  });

  it('a kid\'s is their parents\' to choose (a kid\'s own change would need to tell them), and a kept person\'s their keepers\'', async () => {
    expect((await send('p_mia', 'PATCH', '/me/settings', { displayName: 'Mimi' })).statusCode).toBe(403);
    expect((await send('p_mia', 'PATCH', '/me/settings', { displayName: 'Mimi' })).json()).toMatchObject({ code: 'display_name_kid' });
    // the kid's other settings stay theirs
    expect((await send('p_mia', 'PATCH', '/me/settings', { language: 'fr' })).statusCode).toBe(200);
    const r = await send('p_sam', 'PATCH', '/people/p_mia/settings', { displayName: 'Mimi' });
    expect(r.statusCode, r.body).toBe(200);
    expect(personIn(await get('p_robin', '/household'), 'p_mia')).toMatchObject({ name: 'Mimi' });
    // nobody else: not another grown-up, not an admin for a kid who has a parent, not an admin for a grown-up
    expect((await send('p_robin', 'PATCH', '/people/p_mia/settings', { displayName: 'X' })).statusCode).toBe(403);
    expect((await send('p_alex', 'PATCH', '/people/p_mia/settings', { displayName: 'X' })).statusCode).toBe(403);
    expect((await send('p_alex', 'PATCH', '/people/p_robin/settings', { displayName: 'X' })).statusCode).toBe(403);
  });

  it('is plain text of up to 60 characters', async () => {
    for (const displayName of ['A\u202Eb', 'x'.repeat(61), 7]) {
      const r = await send('p_robin', 'PATCH', '/me/settings', { displayName });
      expect(r.statusCode, String(displayName)).toBe(400);
    }
    expect(row('p_robin').displayName).toBeNull();
  });
});

describe('the name someone goes by never passes for someone else (review of 4.7, 1)', () => {
  beforeEach(async () => { db = named(); built = await buildApp(standalone(), db); });
  const refused = async (who: string, url: string, displayName: string) => {
    const r = await send(who, 'PATCH', url, { displayName });
    return [r.statusCode, r.json().code];
  };

  it('is refused when it reads like the name or display name of someone the setter sees, or a guest\'s on a link they manage', async () => {
    // case, accents and look-alike letters aside (a Cyrillic S)
    for (const name of ['Sam', ' sám ', '\u0405am']) expect(await refused('p_robin', '/me/settings', name), name).toEqual([409, 'display_name_like']);
    expect((await send('p_sam', 'PATCH', '/me/settings', { displayName: 'Samira Okafor' })).statusCode).toBe(200);
    expect(await refused('p_robin', '/me/settings', 'samira okafor')).toEqual([409, 'display_name_like']);
    // a parent choosing their kid's, too
    expect(await refused('p_sam', '/people/p_mia/settings', 'Robin')).toEqual([409, 'display_name_like']);
    // Ada is the guest on Alex's link to Sam's wishes
    expect(await refused('p_alex', '/me/settings', 'Ada')).toEqual([409, 'display_name_like']);
    expect(row('p_robin').displayName).toBeNull();
    expect(row('p_alex').displayName).toBeNull();
    // their own name, one that tells them apart, and the one they go by already stay theirs
    for (const name of ['robin', 'Sam R.', 'Sam R.']) expect((await send('p_robin', 'PATCH', '/me/settings', { displayName: name })).statusCode, name).toBe(200);
    expect(row('p_robin').displayName).toBe('Sam R.');
  });

  it('is checked only against people the setter sees, so a refusal never tells of someone in another circle', async () => {
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_robin')).run();
    expect((await send('p_robin', 'PATCH', '/me/settings', { displayName: 'Sam' })).statusCode).toBe(200);
  });

  it('and a member or a guest named like someone\'s display name is refused as one named like their name', async () => {
    expect((await send('p_robin', 'PATCH', '/me/settings', { displayName: 'Robin Rae' })).statusCode).toBe(200);
    const add = await send('p_alex', 'POST', '/people', { name: 'Robin Rae', role: 'adult' });
    expect([add.statusCode, add.json().code]).toEqual([409, 'member_name_like']);
    const rename = await send('p_alex', 'PATCH', '/people/p_gone', { name: 'robin rae' });
    expect([rename.statusCode, rename.json().code]).toEqual([409, 'member_name_like']);
    // a guest naming themselves: their claims would read as Robin's
    const device = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    const guest = (name: string) => built.app.inject({ method: 'PUT', url: '/api/guest/name', payload: { name },
      headers: { origin: ORIGIN, cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam' } });
    const like = await guest('Robin Rae');
    expect([like.statusCode, like.json().code]).toEqual([409, 'guest_name_household']);
    expect((await guest('Robin Rae from next door')).statusCode).toBe(200);
  });
});

describe('the name someone goes by, under HomersLab', () => {
  beforeEach(async () => { db = household(); built = await buildApp(homerslab('127.0.0.1'), db); });
  const as = (headers: Record<string, string>, method: 'GET' | 'PATCH', url: string, payload?: object) =>
    built.app.inject({ method, url: `/api${url}`, payload, headers: { origin: ORIGIN, ...headers } });

  it('stays whatever the edge calls them: the sync changes their own name only', async () => {
    expect((await as(hl('hl-robin', 'Robin', 'adult'), 'PATCH', '/me/settings', { displayName: 'Robin Rae' })).statusCode).toBe(200);
    const r = await as(hl('hl-robin', 'Robin Smith-Rae', 'adult'), 'GET', '/household');
    expect(r.statusCode, r.body).toBe(200);
    expect(row('p_robin')).toMatchObject({ name: 'Robin Smith-Rae', displayName: 'Robin Rae' });
    expect(personIn(r.json(), 'p_robin')).toMatchObject({ name: 'Robin Rae' });
  });
});

describe('what someone calls a person', () => {
  beforeEach(async () => { db = named(); built = await buildApp(standalone(), db); });

  it('is read back by whoever set it alone, beside the name, and in the birthdays Keepsake names for them', async () => {
    const r = await send('p_sam', 'PUT', '/people/p_robin/nickname', { name: ' Robbie ' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ personId: 'p_robin', kidId: null, name: 'Robbie' });
    expect(personIn(await get('p_sam', '/household'), 'p_robin')).toMatchObject({ name: 'Robin', callName: 'Robbie' });
    expect((await get('p_sam', '/people/p_robin')).person).toMatchObject({ name: 'Robin', callName: 'Robbie' });
    expect((await get('p_sam', '/celebrations')).upcoming.find((c: { id: string }) => c.id === 'c_b1')).toMatchObject({ name: 'Robbie’s birthday', autoName: true });
    for (const who of ['p_robin', 'p_alex', 'p_mia']) {
      expect(personIn(await get(who, '/household'), 'p_robin'), who).not.toHaveProperty('callName');
      expect(JSON.stringify(await get(who, '/celebrations')), who).not.toContain('Robbie');
    }
    // forgetting it: null, or blank
    expect((await send('p_sam', 'PUT', '/people/p_robin/nickname', { name: '' })).json()).toEqual({ personId: 'p_robin', kidId: null, name: null });
    expect(personIn(await get('p_sam', '/household'), 'p_robin')).not.toHaveProperty('callName');
    expect(db.select().from(t.nickname).all()).toEqual([]);
  });

  it('a form sending back a birthday\'s name as its sender read it (with their nickname) leaves it named by Keepsake', async () => {
    await send('p_alex', 'PUT', '/people/p_robin/nickname', { name: 'Robbie' });
    const r = await send('p_alex', 'PATCH', '/celebrations/c_b1', { name: 'Robbie’s birthday', place: 'Home' });
    expect(r.statusCode, r.body).toBe(200);
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, 'c_b1')).get()!.name).toBe('Robin’s birthday');
    expect((await get('p_sam', '/celebrations')).upcoming.find((c: { id: string }) => c.id === 'c_b1')).toMatchObject({ name: 'Robin’s birthday', autoName: true });
  });

  it('a kid says their own; a parent says the kid\'s for them and reads it on the person\'s page, as the kid reads it', async () => {
    expect((await send('p_mia', 'PUT', '/people/p_robin/nickname', { name: 'Auntie Ro' })).statusCode).toBe(200);
    const r = await send('p_sam', 'PUT', '/people/p_sam/nickname', { name: 'Papa', kidId: 'p_mia' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ personId: 'p_sam', kidId: 'p_mia', name: 'Papa' });
    const mias = await get('p_mia', '/household');
    expect(personIn(mias, 'p_sam')).toMatchObject({ callName: 'Papa' });
    expect(personIn(mias, 'p_robin')).toMatchObject({ callName: 'Auntie Ro' });
    // Sam's own page lists what Mia calls him, and Robin's what Mia calls her; Sam's own nickname for nobody is set
    expect((await get('p_sam', '/people/p_sam')).kidsCall).toEqual([{ kidId: 'p_mia', name: 'Papa' }]);
    expect((await get('p_sam', '/people/p_robin')).kidsCall).toEqual([{ kidId: 'p_mia', name: 'Auntie Ro' }]);
    // never on the kid's own page, and to nobody who is not the kid's parent (Mia has one: the admins do not decide
    // for her; Leo has none: the admins decide for him, and say his)
    expect(await get('p_sam', '/people/p_mia')).not.toHaveProperty('kidsCall');
    expect(await get('p_robin', '/people/p_sam')).not.toHaveProperty('kidsCall');
    expect((await get('p_alex', '/people/p_robin')).kidsCall).toEqual([{ kidId: 'p_leo', name: null }]);
    expect((await send('p_alex', 'PUT', '/people/p_robin/nickname', { name: 'Robin-Robin', kidId: 'p_leo' })).statusCode).toBe(200);
    expect((await get('p_alex', '/people/p_robin')).kidsCall).toEqual([{ kidId: 'p_leo', name: 'Robin-Robin' }]);
  });

  it('is refused for someone the caller does not decide for, for oneself, and for someone they do not see', async () => {
    expect((await send('p_robin', 'PUT', '/people/p_sam/nickname', { name: 'X', kidId: 'p_mia' })).json()).toMatchObject({ code: 'nickname_not_yours' });
    expect((await send('p_alex', 'PUT', '/people/p_sam/nickname', { name: 'X', kidId: 'p_mia' })).statusCode).toBe(403);
    expect((await send('p_mia', 'PUT', '/people/p_sam/nickname', { name: 'X', kidId: 'p_mia' })).statusCode).toBe(403);
    expect((await send('p_robin', 'PUT', '/people/p_robin/nickname', { name: 'Me' })).json()).toMatchObject({ code: 'nickname_self' });
    expect((await send('p_sam', 'PUT', '/people/p_mia/nickname', { name: 'Me', kidId: 'p_mia' })).statusCode).toBe(409);
    expect((await send('p_robin', 'PUT', '/people/p_nobody/nickname', { name: 'X' })).statusCode).toBe(404);
    for (const body of [{}, { name: 'A\u200Bb' }, { name: 'x'.repeat(61) }, { name: 'X', kidId: 7 }, { name: 'X', extra: 1 }]) {
      expect((await send('p_robin', 'PUT', '/people/p_sam/nickname', body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    // circles: Robin alone in a circle of her own sees nobody else, and may name nobody else
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_robin')).run();
    const nobody = await send('p_robin', 'PUT', '/people/p_nobody/nickname', { name: 'X' });
    const sam = await send('p_robin', 'PUT', '/people/p_sam/nickname', { name: 'X' });
    expect([sam.statusCode, sam.body]).toEqual([nobody.statusCode, nobody.body]);
    // a kid she does not see is the 404 of no one too, never the 403 that would tell the kid exists (review of 4.7, 2)
    const hidden = await send('p_robin', 'PUT', '/people/p_robin/nickname', { name: 'X', kidId: 'p_mia' });
    const none = await send('p_robin', 'PUT', '/people/p_robin/nickname', { name: 'X', kidId: 'p_nobody' });
    expect([hidden.statusCode, hidden.body]).toEqual([404, none.body]);
    // nor may a parent name for their kid someone the kid does not see
    expect((await send('p_sam', 'PUT', '/people/p_robin/nickname', { name: 'X', kidId: 'p_mia' })).statusCode).toBe(404);
    expect(db.select().from(t.nickname).all()).toEqual([]);
  });

  it('stays, unread, while circles part them, and goes with either person', async () => {
    await send('p_sam', 'PUT', '/people/p_gone/nickname', { name: 'Patty' });
    await send('p_robin', 'PUT', '/people/p_sam/nickname', { name: 'Sammy' });
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_gone')).run();
    expect(JSON.stringify(await get('p_sam', '/household'))).not.toContain('Patty');
    expect(db.select().from(t.nickname).all()).toHaveLength(2);
    expect((await send('p_alex', 'DELETE' as 'GET', '/people/p_gone')).statusCode).toBe(204);
    expect(db.select().from(t.nickname).all().map((n) => n.name)).toEqual(['Sammy']);
  });
});

describe('other places that name someone (review of 4.7)', () => {
  beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });

  it('"Your passkeys" names the inviter by the name they go by, and the sheet import matches that name too', async () => {
    db.update(t.person).set({ displayName: 'Lex Moreau' }).where(eq(t.person.id, 'p_alex')).run();
    db.insert(t.passkey).values({ id: 'pk-robin', personId: 'p_robin', publicKey: Buffer.from([1]), label: 'x', createdAt: new Date().toISOString(), invitedBy: 'p_alex' }).run();
    expect(passkeysOf(db, 'p_robin').map((k) => k.invitedBy)).toEqual(['Lex Moreau']);
    const r = await send('p_alex', 'POST', '/import/dry-run', { csv: 'Person,Item\nLex Moreau,A kite\nAlex,A book\n' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().people).toEqual([
      { name: 'Alex', personId: 'p_alex', status: 'matched', rows: 1 },
      { name: 'Lex Moreau', personId: 'p_alex', status: 'matched', rows: 1 },
    ]);
  });
});

describe('"the same person?"', () => {
  beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });

  it('a yes keeps the kept row\'s nicknames, carries the account\'s, and drops one between the two', () => {
    const at = '2026-11-01T10:00:00.000Z';
    db.insert(t.person).values([
      { id: 'p_kept', name: 'Ada', role: 'kid', kept: 1, createdAt: at },
      { id: 'p_acct', name: 'Ada', role: 'kid', joinCandidateOf: 'p_kept', createdAt: at },
    ]).run();
    db.insert(t.nickname).values([
      { viewerId: 'p_kept', personId: 'p_sam', name: 'Papa' }, // a parent's, for the kept kid: stays
      { viewerId: 'p_acct', personId: 'p_sam', name: 'Sam' }, // the account's for the same person: the kept row's wins
      { viewerId: 'p_acct', personId: 'p_robin', name: 'Auntie' }, // the account's own: carried
      { viewerId: 'p_robin', personId: 'p_acct', name: 'Little one' }, // what someone calls the account: carried
      { viewerId: 'p_robin', personId: 'p_kept', name: 'Ada dear' }, // and the kept row's for the same viewer wins
      { viewerId: 'p_acct', personId: 'p_kept', name: 'Me' }, // between the two: it would name themselves
    ]).run();
    joinPeople(db, 'p_kept', 'p_acct');
    expect(db.select().from(t.nickname).all().map((n) => `${n.viewerId} ${n.personId} ${n.name}`).sort())
      .toEqual(['p_kept p_robin Auntie', 'p_kept p_sam Papa', 'p_robin p_kept Ada dear']);
  });
});

describe('a nickname in every answer', () => {
  // Sam calls Robin "NICK-sam-robin" (Robin's birthday, in Sam's calendar feed too); Sam says Mia calls him
  // "NICK-mia-sam"; Mia calls Robin "NICK-mia-robin"; Robin calls Mia "NICK-robin-mia"; Alex says Leo calls him
  // "NICK-leo-alex" (Leo has no parent: the admins decide for him). Each reaches whoever it is for and whoever said it
  // for a kid, and nobody else: not the person it names (unless they said it), not another grown-up, not the guest.
  const MAY_READ: Record<string, string[]> = {
    'NICK-sam-robin': ['p_sam'],
    'NICK-mia-sam': ['p_mia', 'p_sam'],
    'NICK-mia-robin': ['p_mia', 'p_sam'],
    'NICK-robin-mia': ['p_robin'],
    'NICK-leo-alex': ['p_leo', 'p_alex'],
  };
  beforeEach(async () => {
    db = seeded();
    built = await buildApp(standalone(), db);
    const set = async (who: string, personId: string, name: string, kidId?: string) =>
      expect((await send(who, 'PUT', `/people/${personId}/nickname`, { name, ...(kidId ? { kidId } : {}) })).statusCode).toBe(200);
    await set('p_sam', 'p_robin', 'NICK-sam-robin');
    await set('p_sam', 'p_sam', 'NICK-mia-sam', 'p_mia');
    await set('p_mia', 'p_robin', 'NICK-mia-robin');
    await set('p_robin', 'p_mia', 'NICK-robin-mia');
    await set('p_alex', 'p_alex', 'NICK-leo-alex', 'p_leo');
  });

  it('reaches only whoever it is for and the parent who said it for a kid', async () => {
    const values: Record<string, string[]> = {
      personId: db.select({ id: t.person.id }).from(t.person).all().map((r) => r.id),
      celebrationId: db.select({ id: t.celebration.id }).from(t.celebration).all().map((r) => r.id),
      wishId: db.select({ id: t.wish.id }).from(t.wish).all().map((r) => r.id),
      token: [CALENDAR_TOKEN],
    };
    const guest = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    const viewers = [
      ...['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone'].map((who) => ({ who, guest: false, headers: { cookie: sessionCookie(db, who) } })),
      { who: 'guest', guest: true, headers: { cookie: `__Host-keepsake_guest=${guest}`, 'x-keepsake-link': 'l_sam' } },
    ];
    const seen = new Set<string>();
    const leaks: string[] = [];
    for (const v of viewers) {
      for (const o of ops.filter((x) => x.method === 'GET')) {
        const guestRoute = o.path === '/guest' || o.path.startsWith('/guest/');
        if (!isPublic(o) && guestRoute !== v.guest) continue;
        let urls = ['/api' + o.path];
        for (const p of o.params.filter((x) => x.in === 'path')) urls = urls.flatMap((u) => (values[p.name] ?? []).map((x) => u.replace(`{${p.name}}`, encodeURIComponent(x))));
        for (const url of urls) {
          const r = await built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...v.headers } });
          // Sam's calendar feed is Sam's, whoever fetches it
          const reader = url.includes(CALENDAR_TOKEN) ? 'p_sam' : v.who;
          for (const [mark, may] of Object.entries(MAY_READ)) {
            if (!r.body.includes(mark)) continue;
            seen.add(`${mark} ${reader}`);
            if (!may.includes(reader)) leaks.push(`${mark} to ${v.who} at ${url}`);
          }
        }
      }
    }
    expect(leaks).toEqual([]);
    // and each did reach everyone it is for
    for (const [mark, may] of Object.entries(MAY_READ)) for (const who of may) expect(seen.has(`${mark} ${who}`), `${mark} ${who}`).toBe(true);
  });
});
