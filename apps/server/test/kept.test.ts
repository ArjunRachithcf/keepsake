// Kept people and "the same person?" (slice 4.5, ADR 0018; spec §15): someone without an account, kept by family
// members, and a new account whose name matches theirs, joined on a yes.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { enrol } from '../src/auth/passkeys';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { unrevealedDraws } from '../src/draws/draws';
import { managesLink, mayOpenAsGuest, sharesFor, type GuestLink } from '../src/guests/guests';
import { JOIN_JSON, JOIN_RULES, joinPeople, namesMatch } from '../src/household/kept';
import { tell } from '../src/notices/notices';
import { fakeWebAuthn, hl, homerslab, household, ORIGIN, sessionCookie, standalone } from './helpers';

// household(): Alex (admin), Sam and Robin (grown-ups), Mia (Sam's kid), Leo (kid), Pat (p_gone); all in one circle.
const BEFORE = '2026-11-01T10:00:00.000Z';
let built: BuiltApp;
let db: Db;
afterEach(() => built.app.close());

const person = (id: string) => db.select().from(t.person).where(eq(t.person.id, id)).get();
const ADA = { name: 'Ada', birthday: '1948-05-03', keeperIds: ['p_sam'] };
/** A kept grown-up kept by Robin and Sam, here before anyone new, with a birthday, a wish and a home. */
function keptAda(): void {
  db.insert(t.person).values({ id: 'p_ada', name: 'Ada', role: 'adult', kept: 1, createdAt: BEFORE }).run();
  db.insert(t.manager).values([{ kidId: 'p_ada', managerId: 'p_robin' }, { kidId: 'p_ada', managerId: 'p_sam' }]).run();
  db.insert(t.circle).values({ id: 'ci_abroad', name: 'Relatives abroad', kind: 'home', place: 'Reykjavík', createdAt: BEFORE }).run();
  db.insert(t.circleMember).values({ circleId: 'ci_abroad', personId: 'p_ada', steward: 0 }).run();
  db.insert(t.celebration).values({ id: 'c_ada', name: 'Ada’s birthday', date: '2025-05-03', poster: 'berry', recurrence: 'yearly', hostId: 'p_robin', birthdayOf: 'p_ada', birthYear: 1948, createdAt: BEFORE }).run();
  db.insert(t.celebrationPerson).values({ celebrationId: 'c_ada', personId: 'p_ada' }).run();
  db.insert(t.wish).values({ id: 'w_ada_shawl', personId: 'p_ada', name: 'A shawl', state: 'listed', position: 0, addedBy: 'p_robin', celebrationId: 'c_ada', createdAt: BEFORE, updatedAt: BEFORE }).run();
}

describe('someone without an account', () => {
  beforeEach(async () => { db = household(); built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() }); });
  const send = (who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
    built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });

  it('any grown-up adds one: a kept grown-up, kept by them and the keepers named, with a birthday; audited; the others told', async () => {
    const r = await send('p_robin', 'POST', '/people/kept', ADA);
    expect(r.statusCode, r.body).toBe(201);
    const ada = r.json();
    expect(ada).toMatchObject({ name: 'Ada', role: 'adult', kept: true, birthday: '1948-05-03', setsBirthday: true, signsIn: false });
    expect([...ada.managers].sort()).toEqual(['p_robin', 'p_sam']);
    expect(person(ada.id)).toMatchObject({ kept: 1, joinCandidateOf: null });
    expect(db.select().from(t.audit).where(eq(t.audit.subjectId, ada.id)).all().map((a) => [a.actorId, a.action])).toEqual([['p_robin', 'person_created'], ['p_robin', 'managers_changed']]);
    await built.pusher.idle();
    const told = await send('p_sam', 'GET', '/notices');
    expect(told.json().notices.filter((n: { kind: string }) => n.kind === 'parent_made').map((n: { person: { id: string } }) => n.person.id)).toEqual([ada.id]);
  });

  it.each([
    ['by a kid', 'p_mia', ADA, 403],
    ['without a birthday', 'p_robin', { name: 'Ada' }, 400],
    ['with a birthday to come', 'p_robin', { ...ADA, birthday: '2027-01-01' }, 400],
    ['with a keeper nobody knows', 'p_robin', { ...ADA, keeperIds: ['p_nobody'] }, 400],
    ['with a kid as a keeper', 'p_robin', { ...ADA, keeperIds: ['p_mia'] }, 400],
    ['in a circle the adder is not in', 'p_robin', { ...ADA, circleIds: ['ci_other'] }, 404],
    ['in two homes', 'p_alex', { ...ADA, circleIds: ['ci_home1', 'ci_home2'] }, 409],
    ['as an admin', 'p_robin', { ...ADA, role: 'admin' }, 400],
  ])('refused, and nothing is left behind: %s', async (_n, who, body, status) => {
    db.insert(t.circle).values(['ci_other', 'ci_home1', 'ci_home2'].map((id) => ({ id, name: id, kind: id === 'ci_other' ? 'kin' as const : 'home' as const, createdAt: BEFORE }))).run();
    const before = [db.select().from(t.person).all().length, db.select().from(t.celebration).all().length, db.select().from(t.circleMember).all().length];
    const r = await send(who, 'POST', '/people/kept', body);
    expect(r.statusCode, r.body).toBe(status);
    expect([db.select().from(t.person).all().length, db.select().from(t.celebration).all().length, db.select().from(t.circleMember).all().length]).toEqual(before);
  });

  it('anyone but an admin names only circles they steward: one they are merely in is refused, as setting its people is', async () => {
    db.insert(t.circle).values({ id: 'ci_cousins', name: 'Cousins', kind: 'kin', createdAt: BEFORE }).run();
    db.insert(t.circleMember).values([{ circleId: 'ci_cousins', personId: 'p_robin', steward: 0 }, { circleId: 'ci_cousins', personId: 'p_sam', steward: 1 }]).run();
    expect((await send('p_robin', 'PUT', '/circles/ci_cousins/members', { members: [] })).statusCode).toBe(403);
    const before = db.select().from(t.person).all().length;
    const r = await send('p_robin', 'POST', '/people/kept', { ...ADA, circleIds: ['ci_cousins'] });
    expect([r.statusCode, r.json().code]).toEqual([403, 'circle_admins_stewards']);
    expect(db.select().from(t.person).all().length).toBe(before);
    // its steward may
    const ok = await send('p_sam', 'POST', '/people/kept', { ...ADA, keeperIds: [], circleIds: ['ci_cousins'] });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().circles).toEqual(expect.arrayContaining(['ci_cousins']));
  });

  it('a kept grown-up who signs in with a link has an account, and keepers no more', async () => {
    const ada = (await send('p_robin', 'POST', '/people/kept', ADA)).json();
    expect((await send('p_alex', 'POST', `/people/${ada.id}/invites`)).statusCode).toBe(201);
    const row = db.select().from(t.invite).where(eq(t.invite.personId, ada.id)).get()!;
    // an account asked whether it was them (slice 4.5) is someone else once they sign in themselves
    db.insert(t.person).values({ id: 'p_new', name: 'Ada', role: 'adult', joinCandidateOf: ada.id, createdAt: '2026-11-20T10:00:00.000Z' }).run();
    const dir = mkdtempSync(join(tmpdir(), 'keepsake-kept-'));
    try {
      expect(enrol(db, { dataDir: dir, keysDir: dir }, { inviteId: row.id }, { id: 'cred-ada', publicKey: new Uint8Array([1]), counter: 0, transports: [], backedUp: false }, 'Phone')).toBe(ada.id);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    expect(person(ada.id)!.kept).toBe(0);
    expect(person('p_new')!.joinCandidateOf).toBeNull();
    expect(db.select().from(t.manager).where(eq(t.manager.kidId, ada.id)).all()).toEqual([]);
    // so an admin who makes them a kid later finds no stale parents
    db.update(t.person).set({ role: 'kid' }).where(eq(t.person.id, ada.id)).run();
    expect((await send('p_alex', 'GET', `/people/${ada.id}`)).json().person.managers).toEqual([]);
  });

  it('is in the circles named and the ones that take new people, one home at most', async () => {
    db.insert(t.circle).values({ id: 'ci_abroad', name: 'Relatives abroad', kind: 'home', place: 'Tokyo', createdAt: BEFORE }).run();
    const r = await send('p_alex', 'POST', '/people/kept', { ...ADA, circleIds: ['ci_abroad'] });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ circles: expect.arrayContaining(['family', 'ci_abroad']), livesIn: 'Tokyo' });
  });

  it('their keepers keep their list, birthday and profile; anyone else suggests; they are told nothing', async () => {
    keptAda();
    // a keeper's wish is listed at once; the admin (not a keeper, as keepers are set) suggests
    expect((await send('p_robin', 'POST', '/wishes', { personId: 'p_ada', name: 'Gloves', celebrationId: null })).json().state).toBe('listed');
    expect((await send('p_alex', 'POST', '/wishes', { personId: 'p_ada', name: 'A teapot', celebrationId: null })).json().state).toBe('suggested');
    expect((await send('p_sam', 'PUT', '/people/p_ada/birthday', { birthday: '05-03' })).statusCode).toBe(200);
    expect((await send('p_alex', 'PUT', '/people/p_ada/birthday', { birthday: '1948-05-03' })).statusCode).toBe(403);
    expect((await send('p_sam', 'PUT', '/people/p_ada/profile', { likes: ['Tea'] })).statusCode).toBe(200);
    const page = (await send('p_robin', 'GET', '/people/p_ada')).json();
    expect(page).toMatchObject({ keeps: true, person: { kept: true, managers: ['p_robin', 'p_sam'] } });
    expect((await send('p_alex', 'GET', '/people/p_ada')).json().keeps).toBe(false);
    // no notices for someone kept, however they are told
    expect(tell(db, ['p_ada', 'p_robin'], 'say_thanks', 'any', '2026-11-26')).toEqual(['p_robin']);
    expect(db.select().from(t.notice).where(eq(t.notice.personId, 'p_ada')).all()).toEqual([]);
    // someone kept keeps nobody, and is no admin
    expect((await send('p_alex', 'PUT', '/people/p_mia/managers', { managerIds: ['p_ada'] })).statusCode).toBe(400);
    expect((await send('p_alex', 'PATCH', '/people/p_ada', { role: 'admin' })).statusCode).toBe(409);
  });

  it('a kept kid who signs in with their link has an account from then on', async () => {
    const nora = (await send('p_robin', 'POST', '/children', { name: 'Nora', birthday: '2018-06-04', guardian: true })).json();
    expect(nora.kept).toBe(true);
    expect((await send('p_robin', 'POST', `/people/${nora.id}/invites`)).statusCode).toBe(201);
    const row = db.select().from(t.invite).where(eq(t.invite.personId, nora.id)).get()!;
    const dir = mkdtempSync(join(tmpdir(), 'keepsake-kept-'));
    try {
      expect(enrol(db, { dataDir: dir, keysDir: dir }, { inviteId: row.id }, { id: 'cred-nora', publicKey: new Uint8Array([1]), counter: 0, transports: [], backedUp: false }, 'Tablet')).toBe(nora.id);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    expect(person(nora.id)!.kept).toBe(0);
  });

  it('a kept kid who enrols is never asked about as a new account, though an older kept name is like theirs', async () => {
    db.insert(t.person).values({ id: 'p_anne', name: 'Anne', role: 'adult', kept: 1, createdAt: BEFORE }).run();
    const kid = (await send('p_robin', 'POST', '/children', { name: 'Anne Dupont', birthday: '2018-06-04', guardian: true })).json();
    expect((await send('p_robin', 'POST', `/people/${kid.id}/invites`)).statusCode).toBe(201);
    const row = db.select().from(t.invite).where(eq(t.invite.personId, kid.id)).get()!;
    const dir = mkdtempSync(join(tmpdir(), 'keepsake-kept-'));
    try {
      expect(enrol(db, { dataDir: dir, keysDir: dir }, { inviteId: row.id }, { id: 'cred-anne', publicKey: new Uint8Array([1]), counter: 0, transports: [], backedUp: false }, 'Tablet')).toBe(kid.id);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    const r = await send(kid.id, 'GET', '/household');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().me.joining).toBeUndefined();
    expect(person(kid.id)!.joinCandidateOf).toBeNull();
    expect(db.select().from(t.pendingNotice).where(eq(t.pendingNotice.kind, 'same_person')).all()).toEqual([]);
  });
});

describe('"the same person?"', () => {
  describe('under HomersLab', () => {
    beforeEach(async () => { db = household(); keptAda(); built = await buildApp(homerslab('127.0.0.1'), db); });
    const as = (headers: Record<string, string>) => (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
      built.app.inject({ method, url: `/api${url}`, payload, headers: { origin: ORIGIN, ...headers } });
    const alex = as(hl('hl-alex', 'Alex', 'admin')), sam = as(hl('hl-sam', 'Sam', 'adult')), robin = as(hl('hl-robin', 'Robin', 'adult'));
    const newcomer = as(hl('hl-ada', 'Ada Lovelace', 'adult'));
    const asked = async (who: typeof alex) => (await who('GET', '/notices')).json().notices
      .filter((n: { kind: string }) => n.kind === 'same_person').map((n: { person: { id: string }; by: { name: string } }) => [n.person.id, n.by.name]);

    it('a new account whose name matches asks the keepers and the admins once, and waits at the birthday gate', async () => {
      const me = (await newcomer('GET', '/household')).json().me;
      expect(me).toMatchObject({ name: 'Ada Lovelace', kept: false, birthday: null, joining: true });
      expect(person(me.id)!.joinCandidateOf).toBe('p_ada');
      await newcomer('GET', '/household');
      await built.pusher.idle();
      expect(await asked(robin)).toEqual([['p_ada', 'Ada Lovelace']]);
      expect(await asked(sam)).toEqual([['p_ada', 'Ada Lovelace']]);
      expect(await asked(alex)).toEqual([['p_ada', 'Ada Lovelace']]);
      expect(await asked(newcomer)).toEqual([]);
      // whoever answers reads it on the kept person's page too; nobody else does
      expect((await robin('GET', '/people/p_ada')).json().samePerson).toEqual([{ id: me.id, name: 'Ada Lovelace' }]);
      expect((await alex('GET', '/people/p_ada')).json().samePerson).toEqual([{ id: me.id, name: 'Ada Lovelace' }]);
      expect((await as(hl('hl-mia', 'Mia', 'kid'))('GET', '/people/p_ada')).json().samePerson).toBeUndefined();
      expect(db.select().from(t.pendingNotice).all()).toEqual([]);
    });

    it('a name that matches nobody kept asks nothing, nor does one who was here first', async () => {
      const other = as(hl('hl-ida', 'Ida', 'adult'));
      expect((await other('GET', '/household')).json().me.joining).toBeUndefined();
      expect((await sam('GET', '/household')).json().me.joining).toBeUndefined();
      expect(db.select().from(t.person).all().filter((p) => p.joinCandidateOf)).toEqual([]);
    });

    it('yes, with an empty new row: one person stays, the kept one, signed in now through the edge', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      const r = await robin('POST', '/people/p_ada/join', { accountId: id });
      expect(r.statusCode, r.body).toBe(204);
      expect((await alex('GET', '/people/p_ada')).json().person).toMatchObject({ id: 'p_ada', name: 'Ada Lovelace', kept: false, birthday: '1948-05-03', managers: [], livesIn: 'Reykjavík' });
      expect(person(id)).toBeUndefined();
      expect(person('p_ada')).toMatchObject({ externalId: 'hl-ada', kept: 0, joinCandidateOf: null });
      // the next request through the edge is the kept person's: one block on Family, their list, no gate
      const me = (await newcomer('GET', '/household')).json();
      expect(me.me).toMatchObject({ id: 'p_ada', birthday: '1948-05-03' });
      expect(me.me.joining).toBeUndefined();
      expect(me.people.filter((p: { name: string }) => p.name.startsWith('Ada'))).toHaveLength(1);
      expect((await newcomer('GET', '/people/p_ada')).json().wishes.map((w: { name: string }) => w.name)).toEqual(['A shawl']);
      expect(db.select().from(t.audit).where(eq(t.audit.action, 'people_joined')).all().map((a) => [a.actorId, a.subjectId])).toEqual([['p_robin', 'p_ada']]);
      await built.pusher.idle();
      expect(await asked(alex)).toEqual([]);
    });

    it('yes, with a wish already made and a birthday of their own: the kept birthday stays and the wish joins the list after', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect((await newcomer('PUT', `/people/${id}/birthday`, { birthday: '1949-01-02' })).statusCode).toBe(200);
      const own = db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, id)).get()!;
      const w = await newcomer('POST', '/wishes', { personId: id, name: 'A kettle', celebrationId: own.id });
      expect(w.statusCode, w.body).toBe(201);
      expect((await sam('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, 'p_ada')).all().map((c) => c.id)).toEqual(['c_ada']);
      expect(db.select().from(t.celebration).where(eq(t.celebration.id, own.id)).get()).toBeUndefined();
      const wishes = db.select().from(t.wish).where(eq(t.wish.personId, 'p_ada')).all().sort((a, b) => a.position - b.position);
      expect(wishes.map((x) => [x.name, x.position, x.celebrationId])).toEqual([['A shawl', 0, 'c_ada'], ['A kettle', 1, 'c_ada']]);
      expect(db.$client.pragma('foreign_key_check')).toEqual([]);
    });

    it('while it waits, the account is the kept person for the surprise: no gifts or ideas for them, nothing given; after a no they show', async () => {
      db.insert(t.circleMember).values({ circleId: 'family', personId: 'p_ada', steward: 0 }).onConflictDoNothing().run();
      db.insert(t.claim).values({ id: 'cl_shawl', wishId: 'w_ada_shawl', giverId: 'p_robin', quantity: 1, state: 'claimed', createdAt: BEFORE, updatedAt: BEFORE }).run();
      db.insert(t.idea).values({ id: 'i_tea', personId: 'p_ada', authorId: 'p_robin', text: 'Tea', createdAt: BEFORE }).run();
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      const page = async (who: typeof alex) => {
        const r = await who('GET', '/people/p_ada');
        expect(r.statusCode, r.body).toBe(200);
        const b = r.json();
        return { gift: b.wishes.find((w: { id: string }) => w.id === 'w_ada_shawl').gift, ideas: b.ideas };
      };
      // someone else of the household reads both; the account, as Ada would, neither
      expect((await page(sam)).gift.claims).toHaveLength(1);
      expect((await page(sam)).ideas.map((i: { text: string }) => i.text)).toEqual(['Tea']);
      expect(await page(newcomer)).toEqual({ gift: undefined, ideas: undefined });
      for (const [method, url, payload] of [['PUT', '/wishes/w_ada_shawl/claim', { quantity: 1 }], ['POST', '/wishes/w_ada_shawl/group', { targetMinor: 5000 }],
        ['PUT', '/wishes/w_ada_shawl/group/share', { amountMinor: 1000 }]] as const) {
        const r = await newcomer(method, url, payload);
        expect([r.statusCode, r.json().code], url).toEqual([403, 'own_wish_give']);
      }
      expect((await newcomer('POST', '/people/p_ada/ideas', { text: 'A torch' })).json().code).toBe('ideas_for_others');
      // nor bring her something off the list (slice 5.5): its page offers it to the readers of her ideas alone
      expect((await newcomer('POST', '/people/p_ada/offlist', { text: 'A torch' })).json().code).toBe('own_wish_give');
      expect(db.select().from(t.claim).where(eq(t.claim.giverId, id)).all()).toEqual([]);
      // nor does it make, manage or open as a guest a share link of Ada's list (it shows what is taken)
      const share = { kind: 'share', personId: 'p_ada', createdBy: id } as GuestLink;
      const ada = person('p_ada')!;
      expect([sharesFor(db, person(id)!, ada), managesLink(db, person(id)!, share), mayOpenAsGuest(db, person(id)!, share)]).toEqual([false, false, false]);
      expect([sharesFor(db, person('p_sam')!, ada), mayOpenAsGuest(db, person('p_sam')!, share)]).toEqual([true, true]);
      // after a no it is someone else: the gifts and ideas show again
      expect((await alex('DELETE', `/people/p_ada/join/${id}`)).statusCode).toBe(204);
      expect((await page(newcomer)).gift.claims).toHaveLength(1);
      expect((await page(newcomer)).ideas.map((i: { text: string }) => i.text)).toEqual(['Tea']);
    });

    it('yes clears every question about the kept person, and the account\'s suggestions for their list become their own wishes', async () => {
      db.insert(t.circleMember).values({ circleId: 'family', personId: 'p_ada', steward: 0 }).onConflictDoNothing().run();
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      const other = as(hl('hl-ada2', 'ADA', 'adult'));
      const second = (await other('GET', '/household')).json().me.id as string;
      expect(person(second)!.joinCandidateOf).toBe('p_ada');
      const w = await newcomer('POST', '/wishes', { personId: 'p_ada', name: 'A teapot', celebrationId: null });
      expect(w.json().state, w.body).toBe('suggested');
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      // the other account is someone else now: no mark naming someone no longer kept, and the gifts are its to see
      expect(person(second)!.joinCandidateOf).toBeNull();
      expect((await other('GET', '/household')).json().me.joining).toBeUndefined();
      expect(db.select().from(t.wish).where(eq(t.wish.id, w.json().id)).get()).toMatchObject({ personId: 'p_ada', addedBy: 'p_ada', state: 'listed', decidedBy: 'p_ada' });
      const mine = (await newcomer('GET', '/people/p_ada')).json();
      expect(mine.wishes.map((x: { name: string; addedBy: unknown }) => [x.name, x.addedBy])).toEqual([['A shawl', { id: 'p_robin', name: 'Robin' }], ['A teapot', null]]);
    });

    it('no: the question goes, the account stays someone else and meets the birthday gate', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect((await alex('DELETE', `/people/p_ada/join/${id}`)).statusCode).toBe(204);
      expect(person(id)!.joinCandidateOf).toBeNull();
      expect((await newcomer('GET', '/household')).json().me.joining).toBeUndefined();
      await built.pusher.idle();
      expect(await asked(robin)).toEqual([]);
      expect((await robin('DELETE', `/people/p_ada/join/${id}`)).statusCode).toBe(409);
      expect(db.select().from(t.audit).where(eq(t.audit.action, 'not_same_person')).all().map((a) => [a.actorId, a.subjectId])).toEqual([['p_alex', id]]);
    });

    it('who may answer: an admin, by hand too; a keeper only the account asked about; nobody else; nobody their own account', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect((await as(hl('hl-mia', 'Mia', 'kid'))('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(403);
      expect((await newcomer('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(403);
      expect((await robin('POST', '/people/p_ada/join', { accountId: 'p_gone' })).statusCode).toBe(409);
      expect((await robin('DELETE', '/people/p_ada/join/p_gone')).statusCode).toBe(409);
      expect((await robin('POST', '/people/p_sam/join', { accountId: id })).statusCode).toBe(409);
      expect((await alex('POST', '/people/p_ada/join', { accountId: 'p_alex' })).statusCode).toBe(409);
      // an admin joins any account with a kept person, asked or not
      const r = await alex('POST', '/people/p_ada/join', { accountId: 'p_gone' });
      expect(r.statusCode, r.body).toBe(204);
      expect(person('p_gone')).toBeUndefined();
      expect(person('p_ada')).toMatchObject({ name: 'Pat', kept: 0 });
      // the account asked about is no longer asked about anyone: the kept person has an account now
      expect((await newcomer('GET', '/household')).json().me.joining).toBeUndefined();
    });

    it('refused while the account gives to the kept person, or both are in one draw', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      db.insert(t.claim).values({ id: 'cl_self', wishId: 'w_ada_shawl', giverId: id, quantity: 1, state: 'claimed', createdAt: BEFORE, updatedAt: BEFORE }).run();
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).json().code).toBe('join_own_gift');
      db.delete(t.claim).where(eq(t.claim.id, 'cl_self')).run();
      db.insert(t.draw).values({ id: 'd_x', celebrationId: 'c_xmas', year: 2026, rulesVersion: 1, createdBy: 'p_alex', createdAt: BEFORE, updatedAt: BEFORE }).run();
      db.insert(t.drawParticipant).values([{ id: 'dp_a', drawId: 'd_x', kind: 'person', personId: 'p_ada', createdAt: BEFORE }, { id: 'dp_n', drawId: 'd_x', kind: 'person', personId: id, createdAt: BEFORE }]).run();
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).json().code).toBe('join_same_draw');
      expect(person(id)).toBeDefined();
    });

    it('a keeper who no longer sees them once they have an account: the yes still answers 204, and the join went through', async () => {
      // Ada is only in "Relatives abroad", which Robin is not in: Robin saw her as her keeper, and keeps her no longer
      // (no circle takes new people, so the account brings none along)
      db.update(t.circle).set({ autoJoin: 0 }).run();
      db.delete(t.circleMember).where(and(eq(t.circleMember.personId, 'p_ada'), eq(t.circleMember.circleId, 'family'))).run();
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      const r = await robin('POST', '/people/p_ada/join', { accountId: id });
      expect(r.statusCode, r.body).toBe(204);
      expect(r.body).toBe('');
      expect(person(id)).toBeUndefined();
      expect(person('p_ada')).toMatchObject({ externalId: 'hl-ada', kept: 0 });
      expect((await robin('GET', '/people/p_ada')).statusCode).toBe(404);
      // a second yes is a 404 now, as for anyone they do not see: nothing changes
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(404);
    });

    it('the veil of a draw the account was in names the person after the join, so its gifts stay unnamed', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      // the account was taken out of a drawn draw with Sam and Robin (draws.ts `veil`), and claimed Sam's cookbook
      db.insert(t.drawVeil).values({ id: 'v_1', drawId: null, peopleJson: JSON.stringify([id, 'p_robin', 'p_sam'].sort()), on: '2099-12-24', revealOn: null, createdAt: BEFORE }).run();
      db.insert(t.claim).values({ id: 'cl_book', wishId: 'w_sam_book', giverId: id, quantity: 1, state: 'claimed', createdAt: BEFORE, updatedAt: BEFORE }).run();
      const giver = async () => ((await robin('GET', '/people/p_sam')).json().wishes as { id: string; gift: { claims: { giver: unknown }[] } }[])
        .find((w) => w.id === 'w_sam_book')!.gift.claims.map((c) => c.giver);
      expect(await giver()).toEqual([null]);
      // and a notice still to be made, naming the account among whom it tells and as its subject
      db.insert(t.pendingNotice).values({ id: 'pn_1', kind: 'new_admin', subjectId: id, day: '2026-11-20', people: JSON.stringify(['p_sam', id]), createdAt: BEFORE, nextAt: '2099-01-01T00:00:00.000Z' }).run();
      db.insert(t.notice).values({ id: 'n_1', personId: 'p_sam', kind: 'new_admin', subjectId: id, day: '2026-11-20' }).run();
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(db.select().from(t.drawVeil).get()!.peopleJson).toBe(JSON.stringify(['p_ada', 'p_robin', 'p_sam']));
      expect(unrevealedDraws(db, '2026-12-01').some((d) => d.people.has('p_ada') && d.people.has('p_sam'))).toBe(true);
      expect(await giver()).toEqual([null]);
      expect(db.select().from(t.pendingNotice).where(eq(t.pendingNotice.id, 'pn_1')).get()).toMatchObject({ subjectId: 'p_ada', people: JSON.stringify(['p_ada', 'p_sam']) });
      expect(db.select().from(t.notice).where(eq(t.notice.id, 'n_1')).get()!.subjectId).toBe('p_ada');
      // no column of either kind is left naming the account
      expect(JSON.stringify([db.select().from(t.drawVeil).all(), db.select().from(t.pendingNotice).all(), db.select().from(t.notice).all()])).not.toContain(id);
    });

    it('an account that hid its age keeps it hidden after the join, though the keepers entered a birth year', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect((await newcomer('PATCH', '/me/settings', { showAge: false })).statusCode).toBe(200);
      expect((await alex('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(person('p_ada')!.showAge).toBe(0);
      expect((await sam('GET', '/people/p_ada')).json().person.birthday).toBe('05-03');
      const c = (await sam('GET', '/celebrations/c_ada')).json().celebration;
      expect(c.birthdays.find((b: { personId: string }) => b.personId === 'p_ada').turns).toBeNull();
    });

    it('a kept person whose age was hidden stays so when the account never hid its own', async () => {
      db.update(t.person).set({ showAge: 0 }).where(eq(t.person.id, 'p_ada')).run();
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect(person(id)!.showAge).toBe(1);
      expect((await alex('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(person('p_ada')!.showAge).toBe(0);
    });

    it('the account\'s notices, and those about it, take the kept person\'s ids: the same news told again is not listed twice', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      expect(tell(db, [id], 'new_admin', 'p_robin', '2026-11-20')).toEqual([id]);
      expect(tell(db, ['p_sam'], 'new_admin', id, '2026-11-20')).toEqual(['p_sam']);
      // a reminder is kept on the day it was told, its id holding the day its celebration comes
      expect(tell(db, [id], 'remind', 'c_sam', '2027-01-10', { aboutId: 'p_sam', toldOn: '2027-01-03' })).toEqual([id]);
      expect((await alex('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(tell(db, ['p_ada'], 'new_admin', 'p_robin', '2026-11-20')).toEqual([]);
      expect(tell(db, ['p_sam'], 'new_admin', 'p_ada', '2026-11-20')).toEqual([]);
      expect(tell(db, ['p_ada'], 'remind', 'c_sam', '2027-01-10', { aboutId: 'p_sam', toldOn: '2027-01-04' })).toEqual([]);
      expect(db.select().from(t.notice).where(eq(t.notice.personId, 'p_ada')).all().map((n) => n.kind).sort()).toEqual(['new_admin', 'remind']);
      expect(db.select().from(t.notice).where(eq(t.notice.personId, 'p_sam')).all().map((n) => n.subjectId)).toEqual(['p_ada']);
    });

    it('a circle both were in keeps the steward\'s tick of either', async () => {
      const id = (await newcomer('GET', '/household')).json().me.id as string;
      db.insert(t.circle).values({ id: 'ci_cousins', name: 'Cousins', kind: 'kin', createdAt: BEFORE }).run();
      db.insert(t.circleMember).values([{ circleId: 'ci_cousins', personId: 'p_ada', steward: 0 }, { circleId: 'ci_cousins', personId: id, steward: 1 }]).run();
      expect((await robin('POST', '/people/p_ada/join', { accountId: id })).statusCode).toBe(204);
      expect(db.select().from(t.circleMember).where(eq(t.circleMember.circleId, 'ci_cousins')).all()).toEqual([{ circleId: 'ci_cousins', personId: 'p_ada', steward: 1 }]);
    });

    it('a kept grown-up is Keepsake\'s there: an admin renames and removes them', async () => {
      const list = (await alex('GET', '/household')).json().people as { id: string; canRemove: boolean }[];
      expect(list.find((p) => p.id === 'p_ada')!.canRemove).toBe(true);
      expect((await alex('PATCH', '/people/p_ada', { name: 'Ada B.' })).statusCode).toBe(200);
      expect((await alex('PATCH', '/people/p_sam', { name: 'Samuel' })).statusCode).toBe(409);
      expect((await alex('DELETE', '/people/p_ada')).statusCode).toBeLessThan(300);
    });
  });

  it('standalone: the first request of a new account asks; on a yes its session is the kept person\'s', async () => {
    db = household();
    keptAda();
    built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
    db.insert(t.person).values({ id: 'p_new', name: 'ada', role: 'adult', createdAt: '2026-11-20T10:00:00.000Z' }).run();
    const cookie = sessionCookie(db, 'p_new');
    const get = (url: string, c = cookie) => built.app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: c, origin: ORIGIN } });
    expect((await get('/household')).json().me.joining).toBe(true);
    const r = await built.app.inject({ method: 'POST', url: '/api/people/p_ada/join', payload: { accountId: 'p_new' }, headers: { cookie: sessionCookie(db, 'p_robin'), origin: ORIGIN } });
    expect(r.statusCode, r.body).toBe(204);
    expect((await get('/household')).json().me).toMatchObject({ id: 'p_ada', name: 'ada', kept: false });
  });
});

describe('joinPeople carries every column that names a person', () => {
  it('has a rule for every foreign key to person, and every rule names a real column', () => {
    db = household();
    built = { app: { close: async () => undefined } } as unknown as BuiltApp;
    const c = db.$client;
    const tables = (c.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'").all() as { name: string }[]).map((r) => r.name);
    const fks = tables.flatMap((name) => (c.prepare(`select "table" as parent, "from" from pragma_foreign_key_list(?)`).all(name) as { parent: string; from: string }[])
      .filter((k) => k.parent === 'person').map((k) => `${name}.${k.from}`));
    expect(fks.length).toBeGreaterThan(40);
    expect(fks.filter((k) => !(k in JOIN_RULES))).toEqual([]);
    for (const key of Object.keys(JOIN_RULES)) {
      const [table, column] = key.split('.') as [string, string];
      expect((c.prepare('select count(*) n from pragma_table_info(?) where name = ?').get(table, column) as { n: number }).n, key).toBe(1);
    }
  });

  it('every column holding a JSON list of ids names a real column', () => {
    db = household();
    built = { app: { close: async () => undefined } } as unknown as BuiltApp;
    for (const key of JOIN_JSON) {
      const [table, column] = key.split('.') as [string, string];
      expect((db.$client.prepare('select count(*) n from pragma_table_info(?) where name = ?').get(table, column) as { n: number }).n, key).toBe(1);
    }
  });

  it('names match by their letters, or a one-word kept name by the first word', () => {
    expect(namesMatch('Ada', 'ADA')).toBe('same');
    expect(namesMatch('Léo', 'Leo')).toBe('same');
    expect(namesMatch('Ada', 'Ada Lovelace')).toBe('first');
    expect(namesMatch('Ada L', 'Ada Lovelace')).toBeNull();
    expect(namesMatch('Ada', 'Adam')).toBeNull();
    expect(namesMatch('', 'Ada')).toBeNull();
    built = { app: { close: async () => undefined } } as unknown as BuiltApp;
  });
});

describe('joinPeople and who is celebrated (slice 6.1)', () => {
  const NEW = '2026-11-20T10:00:00.000Z';
  const roles = (id: string) => Object.fromEntries(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, id)).all().map((r) => [r.personId, r.role]));
  beforeEach(() => {
    db = household(); keptAda();
    built = { app: { close: async () => undefined } } as unknown as BuiltApp;
    db.insert(t.person).values({ id: 'p_new', name: 'Ada Lovelace', role: 'adult', createdAt: NEW }).run();
  });

  it('the person is celebrated where the account was, though the kept row only joined in, and keeps its wish for it', () => {
    db.insert(t.celebration).values({ id: 'c_md', name: 'Mother’s Day', date: '2027-05-09', poster: 'gold', recurrence: 'yearly', hostId: 'p_alex', createdAt: NEW }).run();
    db.insert(t.celebrationPerson).values([
      { celebrationId: 'c_md', personId: 'p_ada', role: 'joins' }, { celebrationId: 'c_md', personId: 'p_new', role: 'celebrated' }, { celebrationId: 'c_md', personId: 'p_alex', role: 'joins' },
    ]).run();
    db.insert(t.wish).values({ id: 'w_new_md', personId: 'p_new', name: 'A teapot', state: 'listed', position: 0, addedBy: 'p_new', celebrationId: 'c_md', createdAt: NEW, updatedAt: NEW }).run();
    joinPeople(db, 'p_ada', 'p_new');
    expect(roles('c_md')).toEqual({ p_ada: 'celebrated', p_alex: 'joins' });
    expect(db.select().from(t.wish).where(eq(t.wish.id, 'w_new_md')).get()).toMatchObject({ personId: 'p_ada', celebrationId: 'c_md' });
    // their own birthday stays theirs
    expect(roles('c_ada')).toEqual({ p_ada: 'celebrated' });
  });

  it('the account\'s birthday that becomes the kept person\'s makes them celebrated on it, though their kept row joined in', () => {
    db.update(t.wish).set({ celebrationId: null }).where(eq(t.wish.id, 'w_ada_shawl')).run();
    db.delete(t.celebration).where(eq(t.celebration.id, 'c_ada')).run();
    db.insert(t.celebration).values({ id: 'c_nb', name: 'Ada Lovelace’s birthday', date: '2025-01-02', poster: 'berry', recurrence: 'yearly', hostId: 'p_new', birthdayOf: 'p_new', birthYear: 1949, createdAt: NEW }).run();
    db.insert(t.celebrationPerson).values([{ celebrationId: 'c_nb', personId: 'p_new', role: 'celebrated' }, { celebrationId: 'c_nb', personId: 'p_ada', role: 'joins' }, { celebrationId: 'c_nb', personId: 'p_sam', role: 'joins' }]).run();
    joinPeople(db, 'p_ada', 'p_new');
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, 'c_nb')).get()?.birthdayOf).toBe('p_ada');
    expect(roles('c_nb')).toEqual({ p_ada: 'celebrated', p_sam: 'joins' });
  });
});
