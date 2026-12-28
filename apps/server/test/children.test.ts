// Adding a child: any grown-up who says they are the parent or legal guardian, in both modes; and the child's sign-in.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { fakeWebAuthn, homerslab, household, ORIGIN, sessionCookie, standalone } from './helpers';

// Alex is an admin, Sam and Robin grown-ups, Mia (Sam's) and Leo kids; the pinned clock says 26 November 2026.
let built: BuiltApp;
let db: Db;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() }); });
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const NORA = { name: 'Nora', birthday: '2021-06-04', guardian: true };
const people = () => db.select().from(t.person).all().length;

describe('adding a child', () => {
  it('a grown-up who is no admin adds one: a kid, theirs, with a birthday, and audited', async () => {
    const r = await send('p_robin', 'POST', '/children', { ...NORA, managerIds: ['p_sam'] });
    expect(r.statusCode, r.body).toBe(201);
    const nora = r.json();
    expect(nora).toMatchObject({ name: 'Nora', role: 'kid', birthday: '2021-06-04', signsIn: false, setsBirthday: true, canInvite: true, canRemove: false });
    expect([...nora.managers].sort()).toEqual(['p_robin', 'p_sam']);
    expect(db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, nora.id)).get()).toMatchObject({ name: 'Nora’s birthday', birthYear: 2021, hostId: 'p_robin' });
    // the other parent named is made one too, audited like a tick on Family settings, and told (slice 1.4)
    expect(db.select().from(t.audit).where(eq(t.audit.subjectId, nora.id)).all().map((a) => [a.actorId, a.action])).toEqual([['p_robin', 'person_created'], ['p_robin', 'managers_changed']]);
    await built.pusher.idle();
    const told = (who: string) => (send(who, 'GET', '/notices').then((x) => x.json().notices.filter((n: { kind: string }) => n.kind === 'parent_made').map((n: { person: { id: string }; by: { id: string } }) => [n.person.id, n.by.id])));
    expect(await told('p_sam')).toEqual([[nora.id, 'p_robin']]);
    expect(await told('p_robin')).toEqual([]);
  });

  it('whoever adds them is always a parent, named or not', async () => {
    expect((await send('p_robin', 'POST', '/children', NORA)).json().managers).toEqual(['p_robin']);
  });

  it.each([
    ['without saying they are the parent or guardian', 'p_robin', { ...NORA, guardian: false }, 400],
    ['with that left out', 'p_robin', { name: 'Nora', birthday: '2021-06-04' }, 400],
    ['a kid', 'p_mia', NORA, 403],
    ['no birthday', 'p_robin', { name: 'Nora', guardian: true }, 400],
    ['a birthday to come', 'p_robin', { ...NORA, birthday: '2027-01-01' }, 400],
    ['a kid as a parent', 'p_robin', { ...NORA, managerIds: ['p_mia'] }, 400],
    ['a stranger as a parent', 'p_robin', { ...NORA, managerIds: ['p_nobody'] }, 400],
    ['a role of their choosing', 'p_robin', { ...NORA, role: 'admin' }, 400],
  ])('refused, and nothing is left behind: %s', async (_n, who, body, status) => {
    const before = [people(), db.select().from(t.celebration).all().length, db.select().from(t.audit).all().length];
    const r = await send(who, 'POST', '/children', body);
    expect(r.statusCode, r.body).toBe(status);
    expect([people(), db.select().from(t.celebration).all().length, db.select().from(t.audit).all().length]).toEqual(before);
  });

  it('a name like another\'s needs a second yes', async () => {
    expect((await send('p_robin', 'POST', '/children', { ...NORA, name: 'mia' })).statusCode).toBe(409);
    expect((await send('p_robin', 'POST', '/children', { ...NORA, name: 'mia', confirmName: true })).statusCode).toBe(201);
  });
});

describe('a child\'s own sign-in', () => {
  it('their parent makes and cancels the link; another grown-up neither makes, cancels nor sees one', async () => {
    const id = (await send('p_robin', 'POST', '/children', NORA)).json().id as string;
    expect((await send('p_sam', 'POST', `/people/${id}/invites`)).statusCode).toBe(403);
    expect((await send('p_robin', 'POST', `/people/${id}/invites`)).statusCode).toBe(201);
    const seen = async (who: string) => (await send(who, 'GET', `/people/${id}`)).json().person;
    expect(await seen('p_robin')).toMatchObject({ canInvite: true, invite: { expiresAt: expect.any(String) } });
    expect(await seen('p_sam')).toMatchObject({ canInvite: false, invite: null, setsBirthday: false });
    expect((await send('p_sam', 'DELETE', `/people/${id}/invites`)).statusCode).toBe(403);
    expect((await send('p_robin', 'DELETE', `/people/${id}/invites`)).statusCode).toBeLessThan(300);
    expect((await seen('p_robin')).invite).toBeNull();
  });

  it('being a parent opens nobody else\'s account: not a grown-up\'s, not another\'s kid\'s', async () => {
    await send('p_robin', 'POST', '/children', NORA);
    for (const of of ['p_sam', 'p_alex', 'p_mia', 'p_leo']) expect((await send('p_robin', 'POST', `/people/${of}/invites`)).statusCode, of).toBe(403);
  });
});

describe('under HomersLab', () => {
  it('a child is added there too, and an admin removes that one but nobody HomersLab keeps', async () => {
    await built.app.close();
    built = await buildApp(homerslab('127.0.0.1'), db);
    const as = (id: string, role: string) => (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => built.app.inject({
      method, url: `/api${url}`, payload, headers: { origin: ORIGIN, 'x-homerslab-person': id, 'x-homerslab-name': id, 'x-homerslab-role': role },
    });
    const parent = as('hl-parent', 'adult'), admin = as('hl-admin', 'admin');
    const r = await parent('POST', '/children', NORA);
    expect(r.statusCode, r.body).toBe(201);
    const nora = r.json();
    expect(nora).toMatchObject({ role: 'kid', canInvite: false, setsBirthday: true });
    const list = (await admin('GET', '/household')).json().people as { id: string; name: string; canRemove: boolean }[];
    const adult = list.find((p) => p.name === 'hl-parent')!;
    expect([list.find((p) => p.id === nora.id)!.canRemove, adult.canRemove]).toEqual([true, false]);
    expect((await admin('DELETE', `/people/${adult.id}`)).statusCode).toBe(409);
    expect((await parent('DELETE', `/people/${nora.id}`)).statusCode).toBe(403);
    expect((await admin('DELETE', `/people/${nora.id}`)).statusCode).toBeLessThan(300);
    expect(db.select().from(t.person).where(eq(t.person.id, nora.id)).get()).toBeUndefined();
  });
});

describe('where a new child lives (slice 4.4, ADR 0018)', () => {
  // People here are in no circle, but whom a test places (the migration's "Family" circle takes new people).
  const NOW = '2026-11-01T10:00:00.000Z';
  const circlesOf = (id: string) => db.select({ id: t.circleMember.circleId }).from(t.circleMember).where(eq(t.circleMember.personId, id)).all().map((r) => r.id).sort();
  const add = (o: { id: string; kind: 'home' | 'kin'; autoJoin?: boolean; place?: string; members?: string[] }) => {
    db.insert(t.circle).values({ id: o.id, name: o.id, kind: o.kind, autoJoin: o.autoJoin ? 1 : 0, place: o.place ?? null, createdAt: NOW }).run();
    for (const personId of o.members ?? []) db.insert(t.circleMember).values({ circleId: o.id, personId, steward: 0 }).run();
  };
  const family = () => db.select({ id: t.circle.id }).from(t.circle).where(eq(t.circle.autoJoin, 1)).all().map((c) => c.id);
  beforeEach(async () => {
    await built.app.close();
    db = household({ joinsCircles: false });
    built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
  });

  it('joins the home of whoever adds them, and the circles that take new people, but a home that takes them too', async () => {
    const auto = family();
    add({ id: 'ci_robins', kind: 'home', place: 'Reykjavík', members: ['p_robin'] });
    add({ id: 'ci_open_home', kind: 'home', autoJoin: true, members: ['p_alex'] });
    add({ id: 'ci_abroad', kind: 'kin', autoJoin: true });
    const r = await send('p_robin', 'POST', '/children', NORA);
    expect(r.statusCode, r.body).toBe(201);
    expect(circlesOf(r.json().id)).toEqual([...auto, 'ci_abroad', 'ci_robins'].sort());
    expect(r.json().livesIn).toBe('Reykjavík');
  });

  it('with no home of the adder, joins what takes new people, a home that does included, as anyone new', async () => {
    const auto = family();
    add({ id: 'ci_open_home', kind: 'home', autoJoin: true, members: ['p_alex'] });
    const r = await send('p_robin', 'POST', '/children', NORA);
    expect(r.statusCode, r.body).toBe(201);
    expect(circlesOf(r.json().id)).toEqual([...auto, 'ci_open_home'].sort());
  });

  it('a child refused once the person and the memberships are written leaves none of them behind', async () => {
    // A birthday after the pinned day is refused by setBirthday, inside the transaction and after addPerson has put the
    // child in Robin's home and the circles that take new people: the whole of it has to roll back.
    add({ id: 'ci_robins', kind: 'home', members: ['p_robin'] });
    add({ id: 'ci_abroad', kind: 'kin', autoJoin: true });
    const before = [people(), db.select().from(t.circleMember).all().length];
    const r = await send('p_robin', 'POST', '/children', { ...NORA, birthday: '2027-06-04' });
    expect(r.statusCode, r.body).toBe(400);
    expect(r.json()).toMatchObject({ code: 'birthday_has_come' });
    expect([people(), db.select().from(t.circleMember).all().length]).toEqual(before);
  });
});
