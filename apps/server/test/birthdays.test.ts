// Birthdays (ADR 0007): one is a yearly celebration marked as someone's; who sets it, the age, and what follows it.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

// The pinned clock: 26 November 2026. Alex is an admin, Sam and Robin grown-ups, Mia (Sam's) and Leo kids.
let built: BuiltApp;
let db: Db;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const set = (who: string, of: string, birthday: unknown) => send(who, 'PUT', `/people/${of}/birthday`, { birthday });
const rows = (of: string) => db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, of)).all();
const birthday = async (of: string) => (await send('p_alex', 'GET', `/people/${of}`)).json().person.birthday;
const celebration = async (of: string) => (await send('p_alex', 'GET', `/celebrations/${rows(of)[0]!.id}`)).json().celebration;

describe('setting a birthday', () => {
  it('makes a yearly celebration of that person alone, with the age they turn', async () => {
    const r = await set('p_robin', 'p_robin', '1985-03-12');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ id: 'p_robin', birthday: '1985-03-12' });
    expect(await celebration('p_robin')).toMatchObject({
      name: 'Robin’s birthday', nextDate: '2027-03-12', recurrence: 'yearly', people: ['p_robin'], host: { id: 'p_robin' }, birthdayOf: 'p_robin', turns: 42,
    });
  });

  it('without the year there is no age', async () => {
    expect((await set('p_robin', 'p_robin', '03-12')).json().birthday).toBe('03-12');
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-03-12', turns: null });
  });

  it('today counts, and 29 February comes on the 28th in other years', async () => {
    await set('p_robin', 'p_robin', '1985-11-26');
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2026-11-26', daysUntil: 0, turns: 41 });
    await set('p_robin', 'p_robin', '1984-02-29');
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-02-28', turns: 43 });
    expect(await birthday('p_robin')).toBe('1984-02-29');
  });

  it('a new day moves the one celebration, and keeps its wishes', async () => {
    await set('p_robin', 'p_robin', '1985-03-12');
    const id = rows('p_robin')[0]!.id;
    const w = (await send('p_robin', 'POST', '/wishes', { personId: 'p_robin', name: 'A kite', celebrationId: id })).json();
    await set('p_robin', 'p_robin', '1985-04-02');
    expect(rows('p_robin').map((c) => c.id)).toEqual([id]);
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-04-02' });
    expect(db.select().from(t.wish).where(eq(t.wish.id, w.id)).get()!.celebrationId).toBe(id);
  });

  it('is for the person, a kid’s parents and admins', async () => {
    for (const [who, of, status] of [['p_sam', 'p_robin', 403], ['p_robin', 'p_mia', 403], ['p_mia', 'p_sam', 403], ['p_mia', 'p_mia', 200], ['p_sam', 'p_mia', 200], ['p_alex', 'p_robin', 200]] as const) {
      expect((await set(who, of, '2000-05-09')).statusCode, `${who} for ${of}`).toBe(status);
    }
    expect((await set('p_alex', 'p_nobody', '05-09')).statusCode).toBe(404);
  });

  it('only days that exist and have come', async () => {
    for (const b of ['1985-02-29', '02-30', '13-01', '2026-11-27', '1850-01-01', '85-03-12', '', 5, undefined]) expect((await set('p_robin', 'p_robin', b)).statusCode, String(b)).toBe(400);
    expect(rows('p_robin')).toEqual([]);
  });
});

describe('one made by hand before', () => {
  const byHand = async (name: string, date: string, people = ['p_robin'], who = 'p_robin') =>
    (await send(who, 'POST', '/celebrations', { name, date, poster: 'pine', recurrence: 'yearly', people })).json().id as string;
  it.each([['Robin’s birthday', '2027-03-10'], ['My birthday', '2027-03-10'], ['Birthday party', '2027-03-12']])('%s becomes the birthday', async (name, date) => {
    const id = await byHand(name, date);
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(rows('p_robin').map((c) => [c.id, c.name])).toEqual([[id, name]]);
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-03-12', turns: 42 });
  });
  it('with others ticked too: they leave it, and their own wishes for it are for any time', async () => {
    const id = await byHand('Robin’s birthday', '2027-03-12', ['p_robin', 'p_sam', 'p_alex']);
    const wish = async (who: string) => (await send(who, 'POST', '/wishes', { personId: who, name: 'A kite', celebrationId: id })).json().id as string;
    const [sams, robins] = [await wish('p_sam'), await wish('p_robin')];
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(rows('p_robin').map((c) => c.id)).toEqual([id]);
    expect((await celebration('p_robin')).people).toEqual(['p_robin']);
    const on = (w: string) => db.select().from(t.wish).where(eq(t.wish.id, w)).get()!.celebrationId;
    expect([on(sams), on(robins)]).toEqual([null, id]);
  });
  it('another’s, or one shared with someone here by name, does not', async () => {
    const ids = [await byHand('Grandma’s birthday', '2027-06-01'), await byHand('Robin and Sam’s birthday', '2027-03-12', ['p_robin', 'p_sam'])];
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(ids).not.toContain(rows('p_robin')[0]!.id);
  });
});

describe('what follows', () => {
  beforeEach(async () => { await set('p_robin', 'p_robin', '1985-03-12'); });
  const id = () => rows('p_robin')[0]!.id;

  it('null, or removing the celebration, clears it; its wishes stay for any time', async () => {
    const w = (await send('p_robin', 'POST', '/wishes', { personId: 'p_robin', name: 'A kite', celebrationId: id() })).json();
    expect((await set('p_robin', 'p_robin', null)).json().birthday).toBeNull();
    expect(rows('p_robin')).toEqual([]);
    expect(db.select().from(t.wish).where(eq(t.wish.id, w.id)).get()!.celebrationId).toBeNull();
    expect((await set('p_robin', 'p_robin', null)).statusCode).toBe(200); // nothing to clear
    await set('p_robin', 'p_robin', '1985-03-12');
    await send('p_robin', 'DELETE', `/celebrations/${id()}`);
    expect(await birthday('p_robin')).toBeNull();
  });

  it('the celebration’s own day is the birthday; it stays yearly, and theirs', async () => {
    await send('p_robin', 'PATCH', `/celebrations/${id()}`, { date: '2027-03-13', people: ['p_robin'] });
    expect(await birthday('p_robin')).toBe('1985-03-13');
    for (const body of [{ recurrence: 'none' }, { people: ['p_sam'] }, { people: ['p_robin', 'p_sam'] }]) expect((await send('p_robin', 'PATCH', `/celebrations/${id()}`, body)).statusCode).toBe(409);
  });

  it('a new name goes along, unless it was given one of its own', async () => {
    await send('p_alex', 'PATCH', '/people/p_robin', { name: 'Robyn' });
    expect(rows('p_robin')[0]!.name).toBe('Robyn’s birthday');
    await send('p_robin', 'PATCH', `/celebrations/${id()}`, { name: 'The big one' });
    await send('p_alex', 'PATCH', '/people/p_robin', { name: 'Robin' });
    expect(rows('p_robin')[0]!.name).toBe('The big one');
  });

  it('leaves with the person when it was theirs alone', async () => {
    const mine = id();
    expect((await send('p_alex', 'DELETE', '/people/p_robin')).statusCode).toBeLessThan(300);
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, mine)).all()).toEqual([]);
  });

  it('nobody else puts their own wish on it, whoever they are; a suggestion for its person waits for their yes', async () => {
    for (const who of ['p_alex', 'p_sam', 'p_mia']) {
      expect((await send(who, 'POST', '/wishes', { personId: who, name: 'Mine', celebrationId: id() })).statusCode, who).toBe(400);
      const own = (await send(who, 'POST', '/wishes', { personId: who, name: 'Mine', celebrationId: null })).json().id;
      expect((await send(who, 'PATCH', `/wishes/${own}`, { celebrationId: id() })).statusCode, who).toBe(400);
    }
    const s = await send('p_sam', 'POST', '/wishes', { personId: 'p_robin', name: 'A scarf', celebrationId: id() });
    expect(s.json()).toMatchObject({ personId: 'p_robin', state: 'suggested' });
  });

  it('has no draw', async () => {
    expect((await send('p_robin', 'POST', `/celebrations/${id()}/draw`, { people: ['p_robin'], budgetMinor: null })).statusCode).toBe(409);
  });

  it('one with a draw from before is not cleared in passing, and its drawn day only moves later', async () => {
    db.insert(t.draw).values({ id: 'd_bday', celebrationId: id(), year: 2027, drawnAt: '2026-11-26T09:00:00.000Z', rulesVersion: 1, createdAt: '2026-11-26T09:00:00.000Z', updatedAt: '2026-11-26T09:00:00.000Z' }).run();
    expect((await set('p_robin', 'p_robin', null)).statusCode).toBe(409);
    expect((await set('p_robin', 'p_robin', '1985-03-11')).statusCode).toBe(409);
    expect(await birthday('p_robin')).toBe('1985-03-12');
    expect((await set('p_robin', 'p_robin', '1985-03-20')).statusCode).toBe(200);
  });
});
