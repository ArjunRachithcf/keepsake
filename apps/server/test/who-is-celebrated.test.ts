// Who is celebrated (slice 6.1, ADR 0019): a celebration says who of its people is celebrated (`celebrated`) and who
// joins in (`joins`). Only the celebrated have a list for it: a wish, an off-list gift and an import row are for it only
// when their person is celebrated, and its page lists only them. Whoever joins in gives, may be in its draw and sees it.
// Switching someone to "joins in" turns their wishes for it into any-time ones, claims kept. A birthday's roles do not
// change by hand. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { setBirthday } from '../src/celebrations/birthdays';
import { mustGetPerson } from '../src/household/people';
import { ORIGIN, household, inDays, sessionCookie, standalone } from './helpers';

let db: Db;
let built: BuiltApp;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });
afterEach(async () => { await built.app.close(); });

const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const ok = async (p: ReturnType<typeof send>) => { const r = await p; expect(r.statusCode, r.body).toBeLessThan(300); return r.json(); };
const refused = async (p: ReturnType<typeof send>, status: number, code: string) => {
  const r = await p;
  expect(r.statusCode, r.body).toBe(status);
  expect(r.json().code).toBe(code);
};
const roles = (id: string) => Object.fromEntries(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, id)).all().map((r) => [r.personId, r.role]));
const wishFor = (id: string) => db.select({ c: t.wish.celebrationId }).from(t.wish).where(eq(t.wish.id, id)).get()?.c;

/** Mother's Day as a family keeps it: Sam is celebrated, Alex, Robin and the kids join in. */
const mothersDay = (who = 'p_alex') => ok(send(who, 'POST', '/celebrations', {
  name: 'Mother’s Day', date: inDays(20), poster: 'gold', recurrence: 'yearly',
  people: ['p_sam', 'p_alex', 'p_robin', 'p_mia'], joins: ['p_alex', 'p_robin', 'p_mia'],
}));

describe('who is celebrated', () => {
  it('a new celebration names who is celebrated and who joins in; left out, everyone is celebrated', async () => {
    const c = await mothersDay();
    expect(c.people.sort()).toEqual(['p_alex', 'p_mia', 'p_robin', 'p_sam']);
    expect(c.celebrated).toEqual(['p_sam']);
    expect(roles(c.id)).toEqual({ p_sam: 'celebrated', p_alex: 'joins', p_robin: 'joins', p_mia: 'joins' });
    const all = await ok(send('p_alex', 'POST', '/celebrations', { name: 'Summer party', date: inDays(30), poster: 'pine', recurrence: 'none', people: ['p_alex', 'p_sam'] }));
    expect(all.celebrated.sort()).toEqual(['p_alex', 'p_sam']);
    // the household's Christmas, from before: everyone on it is celebrated
    const xmas = (await ok(send('p_robin', 'GET', '/celebrations'))).upcoming.find((x: { id: string }) => x.id === 'c_xmas');
    expect(xmas.celebrated.sort()).toEqual(xmas.people.sort());
  });

  it('whoever joins in is one of its people, and someone is celebrated', async () => {
    const base = { name: 'Dinner', date: inDays(5), poster: 'night', recurrence: 'none', people: ['p_alex', 'p_sam'] };
    await refused(send('p_alex', 'POST', '/celebrations', { ...base, joins: ['p_robin'] }), 400, 'joins_in_people');
    await refused(send('p_alex', 'POST', '/celebrations', { ...base, joins: ['p_alex', 'p_sam'] }), 400, 'celebrated_at_least_one');
    await refused(send('p_alex', 'POST', '/celebrations', { ...base, joins: 'p_sam' }), 400, 'field_ids');
    const c = await mothersDay();
    await refused(send('p_alex', 'PATCH', `/celebrations/${c.id}`, { joins: ['p_sam', 'p_alex', 'p_robin', 'p_mia'] }), 400, 'celebrated_at_least_one');
    // taking out the only one celebrated leaves nobody celebrated
    await refused(send('p_alex', 'PATCH', `/celebrations/${c.id}`, { people: ['p_alex', 'p_robin', 'p_mia'] }), 400, 'celebrated_at_least_one');
    expect(roles(c.id)).toEqual({ p_sam: 'celebrated', p_alex: 'joins', p_robin: 'joins', p_mia: 'joins' });
  });

  it('only a celebrated person has a list for it: a wish, an off-list gift and a move are for it only then', async () => {
    const c = await mothersDay();
    await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'Garden gloves', celebrationId: c.id }));
    await refused(send('p_robin', 'POST', '/wishes', { personId: 'p_robin', name: 'A lamp', celebrationId: c.id }), 400, 'wish_celebration');
    // a parent adding for a kid who joins in
    await refused(send('p_sam', 'POST', '/wishes', { personId: 'p_mia', name: 'Crayons', celebrationId: c.id }), 400, 'wish_celebration');
    await refused(send('p_alex', 'PATCH', '/wishes/w_alex_old', { celebrationId: c.id }), 400, 'wish_celebration');
    await refused(send('p_sam', 'POST', '/people/p_robin/offlist', { text: 'Flowers', celebrationId: c.id }), 400, 'wish_celebration');
    await ok(send('p_robin', 'POST', '/people/p_sam/offlist', { text: 'Flowers', celebrationId: c.id }));
  });

  it('its page lists the celebrated only; the Family tab\'s next day for someone is one they are celebrated on', async () => {
    const c = await mothersDay();
    const page = await ok(send('p_robin', 'GET', `/celebrations/${c.id}`));
    expect(page.lists.map((l: { person: { id: string } }) => l.person.id)).toEqual(['p_sam']);
    // Robin joins in on Mother's Day, sooner than Christmas: her next day stays Christmas
    const line = (await ok(send('p_sam', 'GET', '/family'))).people.find((l: { personId: string }) => l.personId === 'p_robin');
    expect(line.next).toBe('c_xmas');
    const sams = (await ok(send('p_robin', 'GET', '/family'))).people.find((l: { personId: string }) => l.personId === 'p_sam');
    expect(sams.next).toBe(c.id);
  });

  it('switching someone to "joins in" turns their wishes for it into any-time ones, and keeps the claims on them', async () => {
    // Christmas from before: Sam is celebrated, with a cookbook for it that Robin is getting
    await ok(send('p_robin', 'PUT', '/wishes/w_sam_book/claim', { quantity: 1 }));
    const c = await ok(send('p_alex', 'PATCH', '/celebrations/c_xmas', { joins: ['p_sam'] }));
    expect(c.celebrated).not.toContain('p_sam');
    expect(c.people).toContain('p_sam');
    expect(wishFor('w_sam_book')).toBeNull();
    expect(wishFor('w_alex_tent')).toBe('c_xmas');
    expect(db.select().from(t.claim).where(and(eq(t.claim.wishId, 'w_sam_book'), eq(t.claim.giverId, 'p_robin'))).get()?.state).toBe('claimed');
    // back to celebrated: the wish stays for any time, and may be put on it again
    await ok(send('p_alex', 'PATCH', '/celebrations/c_xmas', { joins: [] }));
    expect(wishFor('w_sam_book')).toBeNull();
    await ok(send('p_sam', 'PATCH', '/wishes/w_sam_book', { celebrationId: 'c_xmas' }));
  });

  it('people sent without who joins in: everyone keeps their role, and someone new is celebrated', async () => {
    const c = await mothersDay();
    await ok(send('p_alex', 'PATCH', `/celebrations/${c.id}`, { people: ['p_sam', 'p_alex', 'p_robin', 'p_mia', 'p_leo'] }));
    expect(roles(c.id)).toEqual({ p_sam: 'celebrated', p_alex: 'joins', p_robin: 'joins', p_mia: 'joins', p_leo: 'celebrated' });
    // and a name changed alone changes nobody's
    await ok(send('p_alex', 'PATCH', `/celebrations/${c.id}`, { name: 'Mothering Sunday' }));
    expect(roles(c.id)).toEqual({ p_sam: 'celebrated', p_alex: 'joins', p_robin: 'joins', p_mia: 'joins', p_leo: 'celebrated' });
  });

  it('whoever joins in gives and may be in its draw', async () => {
    const c = await mothersDay();
    await ok(send('p_alex', 'POST', `/celebrations/${c.id}/draw`, { people: ['p_sam', 'p_alex', 'p_robin'] }));
    const w = await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'A teapot', celebrationId: c.id }));
    await ok(send('p_robin', 'PUT', `/wishes/${w.id}/claim`, { quantity: 1 }));
  });

  it('a birthday\'s own person is celebrated and nobody changes who joins in by hand', async () => {
    const today = inDays(0);
    setBirthday(db, mustGetPerson(db, 'p_alex'), 'p_robin', '1990-06-01', today);
    const b = db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, 'p_robin')).get()!;
    expect(roles(b.id)).toEqual({ p_robin: 'celebrated' });
    await refused(send('p_robin', 'PATCH', `/celebrations/${b.id}`, { joins: ['p_robin'] }), 409, 'birthday_stays');
    await ok(send('p_robin', 'PATCH', `/celebrations/${b.id}`, { joins: [], place: 'Home' }));
    // one made by hand where they joined in becomes theirs: they are celebrated on it
    db.insert(t.celebration).values({ id: 'c_sam_bd', name: 'Sam\'s birthday', date: '2020-04-02', poster: 'berry', recurrence: 'yearly', hostId: 'p_alex', createdAt: today }).run();
    db.insert(t.celebrationPerson).values([{ celebrationId: 'c_sam_bd', personId: 'p_sam', role: 'joins' }]).run();
    setBirthday(db, mustGetPerson(db, 'p_sam'), 'p_sam', '1985-04-02', today);
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, 'c_sam_bd')).get()?.birthdayOf).toBe('p_sam');
    expect(roles('c_sam_bd')).toEqual({ p_sam: 'celebrated' });
  });
});
