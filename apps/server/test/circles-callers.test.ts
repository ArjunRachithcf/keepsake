// Circles behind the remaining callers, and the circles API (ADR 0018, slice 4.1c), in the leak sweep's household
// (test/leak-sweep.ts: circle A, a home with where parcels go, is the tests' household; circle B, Quinn, Uma and Kai, a
// kid whose parent is Quinn, share no circle with A). The sweep proves no GET of the other side's reaches anyone; these
// check each write and rule on its own: who can be added to a celebration or a draw, who is drawn together, the
// calendar feed, reminders, names, the import, share links, a child's parents, and making and filling circles.
// Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { openAll } from '../src/draws/draws';
import { keyring } from '../src/draws/sealed';
import { refusal } from '../src/errors';
import { birthdayName } from '../src/words';
import { morning, nextReminder } from '../src/jobs/morning';
import { A, CIRCLE_A, CIRCLE_B, KAI_BIRTHDAY, PARCEL_NOTE, SWAP, twoCircles } from './leak-sweep';
import { askedOf, concerned, waitingOn } from '../src/celebrations/days';
import { getCelebration } from '../src/celebrations/celebrations';
import { expectValid, ops, ORIGIN, sessionCookie, standalone } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
const cfg = standalone();
const op = (id: string) => ops.find((o) => o.op.operationId === id)!;

let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; });

async function start(db: Db) {
  built = await buildApp(cfg, db, {});
  await built.app.ready();
  const app = built.app;
  return (who: string) => ({
    get: (url: string) => app.inject({ method: 'GET', url, headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } }),
    send: (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
      app.inject({ method, url, payload: payload as object, headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } }),
  });
}

describe('the circles API', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('everyone reads the circles they are in, an admin every one; none carries where parcels go', async () => {
    const db = twoCircles();
    const as = await start(db);
    const sam = await as('p_sam').get('/api/circles');
    expectValid(op('getCircles'), 200, sam.json());
    expect(sam.json()).toEqual({ circles: [{ id: CIRCLE_A, name: 'Household', kind: 'home', autoJoin: false, place: 'Lakeside', members: [...A].sort().map((personId) => ({ personId, steward: false })), canChange: false, canSetMembers: false }] });
    expect((await as('p_uma').get('/api/circles')).json().circles.map((c: { id: string }) => c.id)).toEqual([CIRCLE_B]);
    // The admin: every circle, homes first; the one the migration made reads "Family" in their language, unnamed.
    const alex = (await as('p_alex').get('/api/circles')).json();
    expect(alex.circles.map((c: { id: string; name: string; canChange: boolean }) => [c.id, c.name, c.canChange])).toEqual([[CIRCLE_A, 'Household', true], [t.FAMILY_CIRCLE, 'Family', true], [CIRCLE_B, 'Relatives abroad', true]]);
    for (const who of ['p_alex', 'p_sam', 'p_uma', 'p_kai']) expect((await as(who).get('/api/circles')).body).not.toContain(PARCEL_NOTE);
  });

  it('the household lists the circles too; a person their circles the viewer reads and where they live', async () => {
    const db = twoCircles();
    const as = await start(db);
    const h = (await as('p_sam').get('/api/household')).json();
    expectValid(op('getHousehold'), 200, h);
    expect(h.circles.map((c: { id: string }) => c.id)).toEqual([CIRCLE_A]);
    expect([h.me.circles, h.me.livesIn]).toEqual([[CIRCLE_A], 'Lakeside']);
    const quinn = (await as('p_alex').get('/api/household')).json().people.find((p: { id: string }) => p.id === 'p_quinn');
    expect([quinn.circles, quinn.livesIn]).toEqual([[CIRCLE_B], null]);
    // A kid reads their circles, and no parcel note.
    const mia = (await as('p_mia').get('/api/household')).json();
    expect([mia.me.circles, mia.parcels]).toEqual([[CIRCLE_A], []]);
  });

  it('an admin in no circle with a home\'s people does not read where its parcels go: being an admin is not enough', async () => {
    const db = twoCircles();
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_alex')).run();
    const as = await start(db);
    const h = (await as('p_alex').get('/api/household')).json();
    expect(h.parcels).toEqual([]);
    expect(h.circles).toHaveLength(3);
    expect((await as('p_sam').get('/api/household')).json().parcels).toEqual([{ circle: CIRCLE_A, place: 'Lakeside', note: PARCEL_NOTE, people: ['p_gone', 'p_leo', 'p_mia', 'p_robin', 'p_sam'] }]);
  });

  it('admins make, change and remove circles; nobody else does', async () => {
    const db = twoCircles();
    const as = await start(db);
    const body = { name: 'Cousins', kind: 'kin' };
    const no = await as('p_sam').send('POST', '/api/circles', body);
    expect([no.statusCode, no.json()]).toEqual([403, refusal('admins_only')]);
    const made = await as('p_alex').send('POST', '/api/circles', body);
    expect(made.statusCode).toBe(201);
    expectValid(op('addCircle'), 201, made.json());
    const id = made.json().id as string;
    expect(made.json()).toMatchObject({ name: 'Cousins', kind: 'kin', autoJoin: false, place: null, members: [], canChange: true, canSetMembers: true });
    // A place or where parcels go is for a home; a home made kin drops both.
    expect((await as('p_alex').send('PATCH', `/api/circles/${id}`, { place: 'Hillside' })).json()).toEqual(refusal('circle_home_only'));
    const home = await as('p_alex').send('PATCH', `/api/circles/${id}`, { kind: 'home', place: 'Hillside', parcelNote: '1 Hill Road' });
    expectValid(op('editCircle'), 200, home.json());
    expect(home.json()).toMatchObject({ kind: 'home', place: 'Hillside' });
    expect(home.body).not.toContain('1 Hill Road');
    expect((await as('p_alex').send('PATCH', `/api/circles/${id}`, { kind: 'kin' })).json().place).toBeNull();
    expect(db.select().from(t.circle).where(eq(t.circle.id, id)).get()?.parcelNote).toBeNull();
    // Someone not an admin cannot change one, whether they are in it or not.
    expect((await as('p_sam').send('PATCH', `/api/circles/${CIRCLE_A}`, { name: 'Ours' })).json()).toEqual(refusal('admins_only'));
    expect((await as('p_sam').send('DELETE', `/api/circles/${id}`)).statusCode).toBe(403);
    expect((await as('p_alex').send('DELETE', `/api/circles/${id}`)).statusCode).toBe(204);
    expect((await as('p_alex').send('DELETE', `/api/circles/${id}`)).json()).toEqual(refusal('no_such_circle'));
    expect(db.select().from(t.audit).all().filter((a) => a.subjectId === id).map((a) => a.action)).toEqual(['circle_created', 'circle_changed', 'circle_changed', 'circle_removed']);
  });

  it('the circle the migration made stays unnamed when its form sends back the name it was shown, in any language', async () => {
    const db = twoCircles();
    const as = await start(db);
    for (const name of ['Family', 'Famille', 'Familie']) {
      expect((await as('p_alex').send('PATCH', `/api/circles/${t.FAMILY_CIRCLE}`, { name, autoJoin: true })).json().name).toBe('Family');
      expect(db.select().from(t.circle).where(eq(t.circle.id, t.FAMILY_CIRCLE)).get()?.name).toBe('');
    }
    expect((await as('p_alex').send('PATCH', `/api/circles/${t.FAMILY_CIRCLE}`, { name: 'Everyone' })).json().name).toBe('Everyone');
  });

  it('an admin sets who is in a circle and its stewards; a steward its people among those they see; nobody else', async () => {
    const db = twoCircles();
    const as = await start(db);
    const members = (ids: [string, boolean][]) => ({ members: ids.map(([personId, steward]) => ({ personId, steward })) });
    const set = await as('p_alex').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', false], ['p_uma', true], ['p_kai', false]]));
    expect(set.statusCode).toBe(200);
    expectValid(op('setCircleMembers'), 200, set.json());
    // Uma, its steward, sees nobody of A: adding Sam is adding someone not in the household.
    expect((await as('p_uma').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', false], ['p_uma', true], ['p_kai', false], ['p_sam', false]]))).json()).toEqual(refusal('people_not_in_household'));
    // Quinn is in it and no steward; Sam is not in it, so for him it does not exist.
    expect((await as('p_quinn').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', false]]))).json()).toEqual(refusal('circle_admins_stewards'));
    expect((await as('p_sam').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_sam', false]]))).json()).toEqual(refusal('no_such_circle'));
    // A steward leaves the stewards as they are; a kid is never one.
    expect((await as('p_uma').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', true], ['p_uma', true], ['p_kai', false]]))).json()).toEqual(refusal('circle_stewards_by_admin'));
    // Nor takes themselves out: that changes the stewards too, so only an admin does it (review of 4.1c, 2).
    expect((await as('p_uma').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', false], ['p_kai', false]]))).json()).toEqual(refusal('circle_stewards_by_admin'));
    expect((await as('p_alex').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_kai', true]]))).json()).toEqual(refusal('circle_steward_grown_up'));
    // Uma takes Kai out; the answer is the circles as she reads them.
    const out = await as('p_uma').send('PUT', `/api/circles/${CIRCLE_B}/members`, members([['p_quinn', false], ['p_uma', true]]));
    expect(out.json().circles[0].members).toEqual([{ personId: 'p_quinn', steward: false }, { personId: 'p_uma', steward: true }]);
    // A badly made list is a field's problem.
    expect((await as('p_alex').send('PUT', `/api/circles/${CIRCLE_B}/members`, { members: [{ personId: 'p_quinn' }] })).json().code).toBe('field_members');
  });
});

describe('who can be added to a celebration', () => {
  it('a host adds only people they see; whom the form could not show stays', async () => {
    const db = twoCircles();
    const as = await start(db);
    const body = { name: 'Picnic', date: '2027-06-01', place: null, poster: 'gold', recurrence: 'none', people: ['p_sam', 'p_quinn'] };
    expect((await as('p_sam').send('POST', '/api/celebrations', body)).json()).toEqual(refusal('people_not_in_household'));
    expect((await as('p_sam').send('POST', '/api/celebrations', { ...body, people: ['p_sam', 'p_robin'] })).statusCode).toBe(201);
    // The book swap holds Uma, whom Sam does not see: his form sends Sam and Robin back, and she stays.
    expect((await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}`, { people: ['p_sam', 'p_robin'] })).statusCode).toBe(200);
    expect(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, SWAP)).all().map((r) => r.personId).sort()).toEqual(['p_robin', 'p_sam', 'p_uma']);
    expect((await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}`, { people: ['p_sam', 'p_robin', 'p_quinn'] })).json()).toEqual(refusal('people_not_in_household'));
    // An admin sees everyone.
    expect((await as('p_alex').send('POST', '/api/celebrations', body)).statusCode).toBe(201);
  });

  it('a host switches only people they see to "joins in"; whether someone is celebrated is decided over whom they are shown', async () => {
    // slice 6.1, the review's first finding: the book swap holds Uma, whom Sam does not see; out of its co-celebrant
    // window she is not shown to him at all, and the twin without circle B answers him the same
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-01T09:00:00.000Z') });
    try {
      const answers: unknown[][] = [];
      for (const only of [undefined, 'A'] as const) {
        const db = twoCircles(only);
        if (!only) db.insert(t.wish).values({ id: 'w_uma_swap', personId: 'p_uma', name: 'A novel', state: 'listed', position: 9, addedBy: 'p_uma', celebrationId: SWAP, createdAt: NOW, updatedAt: NOW }).run();
        const as = await start(db);
        const roles = () => Object.fromEntries(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, SWAP)).all().map((r) => [r.personId, r.role]));
        const before = roles();
        const sent = [];
        for (const joins of [['p_uma'], ['p_sam', 'p_robin'], ['p_robin', 'p_uma']]) {
          const r = await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}`, { joins });
          sent.push([r.statusCode, r.statusCode === 200 ? null : r.json().code]);
        }
        answers.push(sent);
        // Uma keeps her role and her wish for it; Robin's switch went through
        expect(roles()).toEqual({ ...before, p_robin: 'joins' });
        if (!only) expect(db.select().from(t.wish).where(eq(t.wish.id, 'w_uma_swap')).get()?.celebrationId).toBe(SWAP);
        await built!.app.close(); built = undefined;
      }
      expect(answers[0]).toEqual([[200, null], [400, 'celebrated_at_least_one'], [200, null]]);
      expect(answers[1]).toEqual(answers[0]);
    } finally { vi.useRealTimers(); }
  });

  it('a co-celebrant the host is shown counts as celebrated, and keeps the role they had', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') });
    try {
      const db = twoCircles();
      const as = await start(db);
      const page = (await as('p_sam').get(`/api/celebrations/${SWAP}`)).json();
      expect(page.celebration.celebrated.sort()).toEqual(['p_robin', 'p_sam', 'p_uma']);
      // Sam and Robin join in: Uma, shown to him as a co-celebrant, is celebrated still, as his form shows
      expect((await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}`, { joins: ['p_sam', 'p_robin', 'p_uma'] })).statusCode).toBe(200);
      expect(Object.fromEntries(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, SWAP)).all().map((r) => [r.personId, r.role])))
        .toEqual({ p_sam: 'joins', p_robin: 'joins', p_uma: 'celebrated' });
    } finally { vi.useRealTimers(); }
  });
});

describe('who is drawn together', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });
  const PARTY = 'c_party';
  /** A party Alex hosts, with everyone of A's grown-ups and of B, and a fourth of B (Noor), so each side could draw alone. */
  function party(db: Db) {
    db.insert(t.person).values({ id: 'p_noor', name: 'Noor', role: 'adult', createdAt: NOW }).run();
    db.insert(t.circleMember).values({ circleId: CIRCLE_B, personId: 'p_noor' }).run();
    db.insert(t.celebration).values({ id: PARTY, name: 'Party', date: '2027-03-01', poster: 'gold', recurrence: 'none', hostId: 'p_alex', createdAt: NOW }).run();
    for (const p of ['p_alex', 'p_sam', 'p_robin', 'p_gone', 'p_quinn', 'p_uma', 'p_noor']) db.insert(t.celebrationPerson).values({ celebrationId: PARTY, personId: p }).run();
  }

  it('people who do not see each other are never in one draw by the form: refused, naming nobody', async () => {
    const db = twoCircles();
    party(db);
    const as = await start(db);
    const r = await as('p_alex').send('POST', `/api/celebrations/${PARTY}/draw`, { people: ['p_sam', 'p_robin', 'p_gone', 'p_quinn'] });
    expect([r.statusCode, r.json()]).toEqual([400, refusal('draw_people_apart')]);
    expect((await as('p_alex').send('POST', `/api/celebrations/${PARTY}/draw`, { people: ['p_quinn', 'p_uma', 'p_noor'] })).statusCode).toBe(201);
    // Adding someone apart from those in it later is refused the same way.
    expect((await as('p_alex').send('PATCH', `/api/celebrations/${PARTY}/draw`, { people: ['p_quinn', 'p_uma', 'p_noor', 'p_sam'] })).json()).toEqual(refusal('draw_people_apart'));
  });

  it('a host adds to a draw only people they see', async () => {
    const db = twoCircles();
    db.insert(t.celebrationPerson).values({ celebrationId: SWAP, personId: 'p_quinn' }).run();
    const as = await start(db);
    expect((await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin', 'p_quinn'] })).json()).toEqual(refusal('draw_people_in_celebration'));
  });

  it('people whose circles parted them after they joined are kept apart when the names are drawn, or the draw is refused', async () => {
    const db = twoCircles();
    party(db);
    // Everyone in one circle while the draw is made, as on the day circles ship.
    for (const p of ['p_quinn', 'p_uma', 'p_noor']) db.insert(t.circleMember).values({ circleId: CIRCLE_A, personId: p }).run();
    const as = await start(db);
    const all = ['p_alex', 'p_sam', 'p_robin', 'p_gone', 'p_quinn', 'p_uma', 'p_noor'];
    expect((await as('p_alex').send('POST', `/api/celebrations/${PARTY}/draw`, { people: all })).statusCode).toBe(201);
    db.delete(t.circleMember).where(eq(t.circleMember.circleId, CIRCLE_A)).run();
    db.insert(t.circleMember).values(A.map((personId) => ({ circleId: CIRCLE_A, personId }))).run();
    // B has three in it now (Quinn, Uma, Noor): drawing them only among themselves would tell each whom the others drew.
    const r = await as('p_alex').send('POST', `/api/celebrations/${PARTY}/draw/run`);
    expect([r.statusCode, r.json()]).toEqual([409, refusal('draw_people_apart')]);
    // With Kai (Quinn's kid, kids drawing), added while everyone shared a circle again, B has four: drawn, and nobody
    // draws anyone of the other side.
    db.insert(t.celebrationPerson).values({ celebrationId: PARTY, personId: 'p_kai' }).run();
    db.insert(t.circleMember).values(['p_quinn', 'p_uma', 'p_noor', 'p_kai'].map((personId) => ({ circleId: CIRCLE_A, personId }))).run();
    expect((await as('p_alex').send('PATCH', `/api/celebrations/${PARTY}/draw`, { people: [...all, 'p_kai'], kidsDraw: true })).statusCode).toBe(200);
    db.delete(t.circleMember).where(eq(t.circleMember.circleId, CIRCLE_A)).run();
    db.insert(t.circleMember).values(A.map((personId) => ({ circleId: CIRCLE_A, personId }))).run();
    expect((await as('p_alex').send('POST', `/api/celebrations/${PARTY}/draw/run`)).statusCode).toBe(200);
    const d = db.select().from(t.draw).where(eq(t.draw.celebrationId, PARTY)).get()!;
    const personOf = new Map(db.select().from(t.drawParticipant).where(eq(t.drawParticipant.drawId, d.id)).all().map((p) => [p.id, p.personId!]));
    const side = (id: string) => (A.includes(personOf.get(id)!) ? 'A' : 'B');
    const pairs = [...openAll(db, keyring(cfg), d)];
    expect(pairs).toHaveLength(8);
    for (const [g, r2] of pairs) expect(side(r2!), `${personOf.get(g)} drew ${personOf.get(r2!)}`).toBe(side(g));
  });

  it('what the form kept unseen is not checked against the host: a kid they do not see stays when "Kids draw too" goes off', async () => {
    const db = twoCircles();
    db.insert(t.celebrationPerson).values({ celebrationId: SWAP, personId: 'p_kai' }).run();
    db.insert(t.drawParticipant).values({ id: 'dp_swap_p_kai', drawId: 'd_swap', kind: 'person', personId: 'p_kai', createdAt: NOW }).run();
    db.update(t.draw).set({ kidsDraw: 1 }).where(eq(t.draw.id, 'd_swap')).run();
    const as = await start(db);
    const r = await as('p_sam').send('PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin'], kidsDraw: false });
    expect(r.statusCode).toBe(200);
    expect(db.select().from(t.drawParticipant).where(eq(t.drawParticipant.drawId, 'd_swap')).all().map((p) => p.personId).sort()).toEqual(['p_kai', 'p_robin', 'p_sam', 'p_uma']);
  });
});

describe('the calendar feed and reminders follow the circles', () => {
  /** Each event of a calendar's text as `[uid without its year, summary]`. */
  const eventsOf = (ics: string) => ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1)
    .map((e) => [/UID:([^@\r]*)/.exec(e)![1]!.replace(/-(\d{4}|file)$/, ''), /SUMMARY:(.*)\r/.exec(e)![1]!] as const);

  it('a calendar shows only the celebrations its reader sees: no birthday of someone in another circle, even one they are in', async () => {
    const db = twoCircles();
    const as = await start(db);
    const made = await as('p_robin').send('POST', '/api/calendar', { celebrations: true, birthdays: true, giftDays: false });
    expect(made.statusCode, made.body).toBe(201);
    const feed = await built!.app.inject({ url: (made.json().url as string).replace(/^https?:\/\/[^/]+/, '') });
    expect(feed.statusCode).toBe(200);
    const uids = eventsOf(feed.body).map(([uid]) => uid);
    expect(uids).toContain('c_lantern');
    expect(uids).toContain(SWAP);
    expect(uids).not.toContain('c_bk');
    expect(uids).not.toContain('c_bu');
  });

  it('two birthdays made one before circles parted them are named in the feed and the file only with the people its reader sees', async () => {
    const db = twoCircles();
    // Robin's birthday, with Uma's made one with it while everyone shared a circle: Keepsake names it after both.
    db.update(t.celebration).set({ name: birthdayName('en', ['Robin', 'Uma']) }).where(eq(t.celebration.id, 'c_b1')).run();
    db.update(t.celebration).set({ mergedInto: 'c_b1' }).where(eq(t.celebration.id, 'c_bu')).run();
    const as = await start(db);
    const made = await as('p_sam').send('POST', '/api/calendar', { celebrations: true, birthdays: true, giftDays: false });
    const feed = await built!.app.inject({ url: (made.json().url as string).replace(/^https?:\/\/[^/]+/, '') });
    const file = await as('p_sam').get('/api/celebrations/c_b1/event.ics');
    expect([feed.statusCode, file.statusCode]).toEqual([200, 200]);
    for (const ics of [feed.body, file.body]) {
      const names = eventsOf(ics).filter(([uid]) => uid === 'c_b1').map(([, name]) => name);
      expect([names.length > 0, new Set(names)]).toEqual([true, new Set([birthdayName('en', ['Robin'])])]);
      expect(ics).not.toContain('Uma');
    }
    // Uma sees it through her own birthday, and shares no circle with Robin: hers names only her.
    const umas = await as('p_uma').get('/api/celebrations/c_b1/event.ics');
    expect(umas.statusCode).toBe(200);
    expect(eventsOf(umas.body).map(([, name]) => name)).toEqual([birthdayName('en', ['Uma'])]);
    expect(umas.body).not.toContain('Robin');
  });

  it('a celebration reminds only whoever sees it, and "Remind me" only while its owner sees whom it is about', () => {
    const db = twoCircles();
    // Robin asked to be reminded about Kai before circles parted them; Quinn, Kai's parent, too.
    db.insert(t.reminder).values([{ personId: 'p_robin', aboutId: 'p_kai', days: 30 }, { personId: 'p_quinn', aboutId: 'p_kai', days: 30 }]).run();
    morning(db, { timezone: 'UTC' }, new Date('2026-12-21T09:00:00.000Z'));
    const told = (who: string) => db.select().from(t.notice).where(and(eq(t.notice.personId, who), eq(t.notice.kind, 'remind'), eq(t.notice.subjectId, 'c_bk'))).all();
    // Kai's birthday (27 December): Robin is one of its people, from before circles, and is told nothing of it.
    expect(told('p_robin')).toEqual([]);
    expect(told('p_quinn')).toHaveLength(1);
    expect(told('p_kai')).toHaveLength(1);
    expect(nextReminder(db, { timezone: 'UTC' }, new Date('2026-12-10T09:00:00.000Z'), 'p_robin', 'p_kai', 30)).toBeNull();
    // Quinn's next is the housewarming (20 December), which Kai is in too.
    expect(nextReminder(db, { timezone: 'UTC' }, new Date('2026-12-10T09:00:00.000Z'), 'p_quinn', 'p_kai', 30)?.celebrationId).toBe('c_qhouse');
  });
});

describe('day plans and birthday asks follow the circles', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });
  const OTHER = ['p_sam', 'p_robin', 'p_gone', 'p_mia', 'p_leo'];
  const toldOf = (db: Db, subjectId: string) => db.select().from(t.notice).where(eq(t.notice.subjectId, subjectId)).all().map((n) => n.personId);

  it('a birthday\'s day is asked of, waited on, told and reminded to whoever sees it, nobody of another circle (review of 4.1c, 1)', async () => {
    const db = twoCircles();
    const as = await start(db);
    // Kai's birthday (27 December): Robin is one of its people, from before circles, and does not see it.
    const asked = await as('p_quinn').send('POST', `/api/celebrations/${KAI_BIRTHDAY}/day`, { options: [{ date: '2026-12-26', from: null, to: null }, { date: '2026-12-28', from: null, to: null }], kids: true });
    expect(asked.statusCode, asked.body).toBe(200);
    const planId = asked.json().plans[0].id as string;
    // Quinn reads whom he sees of it (not Alex, the admin, though Alex sees it and is asked).
    expect(asked.json().plans[0].asked.sort()).toEqual(['p_kai', 'p_quinn', 'p_uma']);
    const c = getCelebration(db, KAI_BIRTHDAY)!;
    const p = db.select().from(t.dayPlan).where(eq(t.dayPlan.id, planId)).get()!;
    expect(concerned(db, c, p).sort()).toEqual(['p_alex', 'p_kai', 'p_quinn', 'p_uma']);
    expect(askedOf(db, c, p).sort()).toEqual(['p_alex', 'p_kai', 'p_quinn', 'p_uma']);
    expect(waitingOn(db, c, p).sort()).toEqual(['p_alex', 'p_kai', 'p_quinn', 'p_uma']);
    expect((await as('p_quinn').send('POST', `/api/celebrations/${KAI_BIRTHDAY}/day/${planId}/remind`)).statusCode).toBe(200);
    const pending = db.select().from(t.pendingNotice).where(eq(t.pendingNotice.subjectId, KAI_BIRTHDAY)).all();
    expect(pending.length).toBeGreaterThan(0);
    for (const r of pending) for (const who of OTHER) expect(r.people ?? '').not.toContain(who);
    await built!.pusher.idle();
    const told = toldOf(db, KAI_BIRTHDAY);
    expect(told).toContain('p_uma');
    for (const who of OTHER) expect(told).not.toContain(who);
  });

  it('an ask to celebrate two birthdays together pushes nobody who does not see whose the asking one is', async () => {
    const db = twoCircles();
    db.insert(t.celebration).values([
      { id: 'c_ba', name: 'Alex’s birthday', date: '1980-05-20', poster: 'berry', recurrence: 'yearly', hostId: 'p_alex', birthdayOf: 'p_alex', birthYear: 1980, createdAt: NOW },
      { id: 'c_bq', name: 'Quinn’s birthday', date: '1985-05-20', poster: 'berry', recurrence: 'yearly', hostId: 'p_quinn', birthdayOf: 'p_quinn', birthYear: 1985, createdAt: NOW },
    ]).run();
    const as = await start(db);
    // Alex, an admin, sees Uma; Uma does not see Alex, so the ask is never shown to her, and she is not pushed for it.
    expect((await as('p_alex').send('POST', '/api/celebrations/c_ba/merge', { with: 'c_bu' })).statusCode).toBeLessThan(300);
    // Quinn, whom Uma sees: she is.
    expect((await as('p_quinn').send('POST', '/api/celebrations/c_bq/merge', { with: 'c_bu' })).statusCode).toBeLessThan(300);
    await built!.pusher.idle();
    expect(toldOf(db, 'c_ba')).toEqual([]);
    expect(toldOf(db, 'c_bq')).toEqual(['p_uma']);
  });
});

describe('names, the import, share links and a child\'s parents', () => {
  it('a new member\'s name is checked only against the people the caller sees; so is a draw guest\'s, by its host', async () => {
    const db = twoCircles();
    const as = await start(db);
    const child = (name: string, managerIds: string[] = []) => as('p_sam').send('POST', '/api/children', { name, birthday: '2020-02-02', guardian: true, managerIds });
    expect((await child('Robin')).json()).toEqual(refusal('member_name_like'));
    expect((await child('Uma')).statusCode).toBe(201);
    // The other parents named with a child are people the adder sees.
    expect((await child('Ada', ['p_quinn'])).json()).toEqual(refusal('manager_not_in_household'));
    expect((await child('Ada', ['p_robin'])).statusCode).toBe(201);
    expect((await as('p_sam').send('POST', `/api/celebrations/${SWAP}/guests`, { name: 'Robin' })).json()).toEqual(refusal('guest_name_household'));
    expect((await as('p_sam').send('POST', `/api/celebrations/${SWAP}/guests`, { name: 'Quinn' })).statusCode).toBe(201);
  });

  it('a share link to someone the caller does not see is a link to someone not in the household', async () => {
    const db = twoCircles();
    const as = await start(db);
    expect((await as('p_sam').send('POST', '/api/people/p_quinn/links', { label: 'Neighbour' })).json()).toEqual(refusal('no_such_person'));
    expect((await as('p_sam').send('POST', '/api/people/p_robin/links', { label: 'Neighbour' })).statusCode).toBe(201);
    // Only circles decide it: Sam's draws sealed after a reset, Robin an unrevealed draw-mate of his, he still makes one
    // (review of 4.1c, 3); asking about Robin, a write on what concerns the draw, is still refused.
    db.update(t.draw).set({ drawnAt: NOW }).where(eq(t.draw.id, 'd_xmas')).run();
    db.update(t.person).set({ drawsSealedAt: NOW }).where(eq(t.person.id, 'p_sam')).run();
    expect((await as('p_sam').send('POST', '/api/people/p_robin/links', { label: 'Book club' })).statusCode).toBe(201);
    expect((await as('p_sam').send('PUT', '/api/people/p_robin/reminder', { days: 7 })).json()).toEqual(refusal('no_such_person'));
  });

  it('the import gives a reservation to its buyer only when they see the wish\'s person; otherwise it is nobody\'s', async () => {
    const db = twoCircles();
    const as = await start(db);
    const plan = async (buyer: string) => (await as('p_alex').send('POST', '/api/import/dry-run', { csv: `Person,Item,Status,Bought by\nQuinn,A kite,Reserved,${buyer}\n`, people: {}, occasions: {} })).json();
    const sam = await plan('Sam');
    expect([sam.claims, sam.warnings]).toEqual([1, [{ row: 2, kind: 'buyer_unknown' }]]);
    const uma = await plan('Uma');
    expect([uma.claims, uma.warnings]).toEqual([1, []]);
  });
});
