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
      name: 'Robin’s birthday', nextDate: '2027-03-12', recurrence: 'yearly', people: ['p_robin'], host: { id: 'p_robin' }, birthdays: [{ personId: 'p_robin', turns: 42 }],
    });
  });

  it('one from before without its year has no age, until they set the whole date', async () => {
    await set('p_robin', 'p_robin', '1985-03-12');
    db.update(t.celebration).set({ birthYear: null }).where(eq(t.celebration.birthdayOf, 'p_robin')).run();
    expect(await birthday('p_robin')).toBe('03-12');
    expect(await celebration('p_robin')).toMatchObject({ birthdays: [{ personId: 'p_robin', turns: null }] });
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(await celebration('p_robin')).toMatchObject({ birthdays: [{ personId: 'p_robin', turns: 42 }] });
  });

  it('today counts, and 29 February comes on the 28th in other years', async () => {
    await set('p_robin', 'p_robin', '1985-11-26');
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2026-11-26', daysUntil: 0, birthdays: [{ personId: 'p_robin', turns: 41 }] });
    await set('p_robin', 'p_robin', '1984-02-29');
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-02-28', birthdays: [{ personId: 'p_robin', turns: 43 }] });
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

  it('is only for the person, whoever asks', async () => {
    for (const [who, of, status] of [['p_robin', 'p_robin', 200], ['p_sam', 'p_robin', 403], ['p_alex', 'p_robin', 403], ['p_robin', 'p_alex', 403], ['p_mia', 'p_sam', 403], ['p_mia', 'p_mia', 200]] as const) {
      expect((await set(who, of, '2000-05-09')).statusCode, `${who} for ${of}`).toBe(status);
    }
    expect((await set('p_alex', 'p_nobody', '2000-05-09')).statusCode).toBe(404);
  });

  it('a kid\'s: the kid and the kid\'s parent, signed in or not (slice 1.13: a parent may correct it); nobody else', async () => {
    const mia = async (who: string) => (await send(who, 'GET', '/people/p_mia')).json().person.setsBirthday;
    const all = async () => [(await set('p_sam', 'p_mia', '2018-05-09')).statusCode, (await set('p_alex', 'p_mia', '2018-05-09')).statusCode, await mia('p_sam'), await mia('p_alex')];
    db.update(t.person).set({ externalId: null }).where(eq(t.person.id, 'p_mia')).run();
    expect(await all()).toEqual([200, 403, true, false]);
    db.insert(t.passkey).values({ id: 'pk_mia', personId: 'p_mia', publicKey: Buffer.from([1]), label: 'Tablet', createdAt: '2026-11-01T10:00:00.000Z' }).run();
    expect(await all()).toEqual([200, 403, true, false]);
    // The kid set it herself, wrongly; her parent corrects it.
    expect((await set('p_mia', 'p_mia', '2018-06-09')).statusCode).toBe(200);
    expect((await set('p_sam', 'p_mia', '2018-05-09')).statusCode).toBe(200);
    expect(rows('p_mia').map((c) => c.date.slice(5))).toEqual(['05-09']);
    db.delete(t.passkey).where(eq(t.passkey.id, 'pk_mia')).run();
    db.update(t.person).set({ externalId: 'hl-mia' }).where(eq(t.person.id, 'p_mia')).run(); // known to HomersLab
    expect(await all()).toEqual([200, 403, true, false]);
    // A grown-up's is theirs alone, an admin's asking or not.
    expect((await set('p_alex', 'p_robin', '1985-03-12')).statusCode).toBe(403);
  });

  it('only days that exist and have come', async () => {
    for (const b of ['1985-02-29', '02-30', '13-01', '00-12', '04-31', '3-12', '0312', '--03-12', '2026-11-27', '1850-01-01', '85-03-12', '', 5, null, undefined]) {
      const r = await set('p_robin', 'p_robin', b);
      expect(r.statusCode, String(b)).toBe(400);
      if (typeof b === 'string' && b !== '2026-11-27') expect(r.json().code, b).toBe('birthday_date');
    }
    expect(rows('p_robin')).toEqual([]);
  });
});

describe('the year is optional (slice 4.3)', () => {
  it('a day and a month alone make the birthday, with no age', async () => {
    const r = await set('p_robin', 'p_robin', '03-12');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ id: 'p_robin', birthday: '03-12' });
    expect(rows('p_robin')).toMatchObject([{ birthYear: null, recurrence: 'yearly' }]);
    expect(await celebration('p_robin')).toMatchObject({ name: 'Robin’s birthday', nextDate: '2027-03-12', birthdays: [{ personId: 'p_robin', turns: null }] });
  });

  it('a day without its year drops the year known before, and the whole date brings it back, on the one celebration', async () => {
    await set('p_robin', 'p_robin', '1985-03-12');
    const id = rows('p_robin')[0]!.id;
    expect((await set('p_robin', 'p_robin', '03-12')).json().birthday).toBe('03-12');
    expect(await celebration('p_robin')).toMatchObject({ id, birthdays: [{ turns: null }] });
    await set('p_robin', 'p_robin', '04-02');
    expect(await celebration('p_robin')).toMatchObject({ id, nextDate: '2027-04-02', birthdays: [{ turns: null }] });
    expect((await set('p_robin', 'p_robin', '1985-04-02')).json().birthday).toBe('1985-04-02');
    expect(await celebration('p_robin')).toMatchObject({ id, birthdays: [{ turns: 42 }] });
    expect(rows('p_robin').map((c) => c.id)).toEqual([id]);
  });

  it('29 February without a year is a day, and comes on the 28th in other years', async () => {
    expect((await set('p_robin', 'p_robin', '02-29')).statusCode).toBe(200);
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-02-28', birthdays: [{ turns: null }] });
    expect(await birthday('p_robin')).toBe('02-29');
  });

  it('a kid\'s parent sets one without the year, and a child is added with none', async () => {
    expect((await set('p_sam', 'p_mia', '05-09')).json().birthday).toBe('05-09');
    const r = await send('p_robin', 'POST', '/children', { name: 'Nora', birthday: '06-04', guardian: true });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().birthday).toBe('06-04');
  });
});

describe('whether others read the age (slice 4.3)', () => {
  const as = async (who: string, of: string) => {
    const person = (await send(who, 'GET', `/people/${of}`)).json().person;
    const id = rows(of)[0]!.id;
    const one = (await send(who, 'GET', `/celebrations/${id}`)).json().celebration;
    const list = (await send(who, 'GET', '/celebrations')).json() as Record<'upcoming' | 'past', { id: string; birthdays: unknown[] }[]>;
    const listed = [...list.upcoming, ...list.past].find((c) => c.id === id);
    const inHousehold = ((await send(who, 'GET', '/household')).json().people as { id: string; birthday: string }[]).find((p) => p.id === of);
    // the same everywhere the person or their birthday shows
    expect(inHousehold?.birthday, `${who} reads ${of} in the household`).toBe(person.birthday);
    expect(listed?.birthdays, `${who} reads ${of}'s birthday in the list`).toEqual(one.birthdays);
    return { birthday: person.birthday as string, turns: one.birthdays.find((b: { personId: string }) => b.personId === of).turns as number | null, showAge: person.showAge as boolean | undefined };
  };

  it('on by default: everyone reads the year and the age', async () => {
    await set('p_robin', 'p_robin', '1985-03-12');
    for (const who of ['p_robin', 'p_sam', 'p_alex', 'p_mia']) expect(await as(who, 'p_robin'), who).toMatchObject({ birthday: '1985-03-12', turns: 42 });
    expect((await as('p_robin', 'p_robin')).showAge).toBe(true);
  });

  it('off: the person reads the whole date and their age, everyone else (an admin too) the day alone and no age', async () => {
    await set('p_robin', 'p_robin', '1985-03-12');
    expect((await send('p_robin', 'PATCH', '/me/settings', { showAge: false })).statusCode).toBe(200);
    expect(await as('p_robin', 'p_robin')).toEqual({ birthday: '1985-03-12', turns: 42, showAge: false });
    for (const who of ['p_sam', 'p_mia']) expect(await as(who, 'p_robin'), who).toEqual({ birthday: '03-12', turns: null, showAge: undefined });
    // an admin reads whether it is shown (as the person's other settings), never the year
    expect(await as('p_alex', 'p_robin')).toEqual({ birthday: '03-12', turns: null, showAge: false });
    // still kept: shown again, it is all there
    await send('p_robin', 'PATCH', '/me/settings', { showAge: true });
    expect(await as('p_sam', 'p_robin')).toMatchObject({ birthday: '1985-03-12', turns: 42 });
  });

  it('a kid\'s: the kid and the kid\'s parents read it whole; the admins only when they keep the kid', async () => {
    await set('p_sam', 'p_mia', '2018-05-09');
    await set('p_alex', 'p_leo', '2019-07-01');
    expect((await send('p_sam', 'PATCH', '/people/p_mia/settings', { showAge: false })).statusCode).toBe(200);
    expect((await send('p_leo', 'PATCH', '/me/settings', { showAge: false })).statusCode).toBe(200);
    for (const who of ['p_mia', 'p_sam']) expect(await as(who, 'p_mia'), who).toMatchObject({ birthday: '2018-05-09', turns: 9 });
    for (const who of ['p_alex', 'p_robin', 'p_leo']) expect(await as(who, 'p_mia'), who).toMatchObject({ birthday: '05-09', turns: null });
    // nobody is set for Leo, so the admins keep him
    for (const who of ['p_leo', 'p_alex']) expect(await as(who, 'p_leo'), who).toMatchObject({ birthday: '2019-07-01', turns: 8 });
    for (const who of ['p_sam', 'p_robin', 'p_mia']) expect(await as(who, 'p_leo'), who).toMatchObject({ birthday: '07-01', turns: null });
  });

  // Review of 4.3: a birthday's first date is the birthdate when it is set within a year of it, and a celebration made by
  // hand keeps the year typed; neither may reach anyone who does not read the year.
  const dates = async (who: string, id: string) => {
    const one = (await send(who, 'GET', `/celebrations/${id}`)).json().celebration as { date: string; nextDate: string };
    const list = (await send(who, 'GET', '/celebrations')).json() as Record<'upcoming' | 'past', { id: string; date: string }[]>;
    return { date: one.date, nextDate: one.nextDate, listed: [...list.upcoming, ...list.past].find((c) => c.id === id)?.date };
  };
  it('a baby\'s first date is the birthdate: hidden, the others read the last time its day came, as for anyone born on it', async () => {
    const r = await send('p_sam', 'POST', '/children', { name: 'Nora', birthday: '2026-01-15', guardian: true });
    expect(r.statusCode, r.body).toBe(201);
    const nora = r.json().id as string;
    const id = rows(nora)[0]!.id;
    expect(rows(nora)[0]!.date).toBe('2026-01-15');
    expect(await dates('p_robin', id)).toEqual({ date: '2026-01-15', nextDate: '2027-01-15', listed: '2026-01-15' });
    expect((await send('p_sam', 'PATCH', `/people/${nora}/settings`, { showAge: false })).statusCode).toBe(200);
    // 15 January 2026 is the last time that day came for anyone born on it, in whatever year
    for (const who of ['p_robin', 'p_alex']) expect(await dates(who, id), who).toEqual({ date: '2026-01-15', nextDate: '2027-01-15', listed: '2026-01-15' });
    db.update(t.celebration).set({ date: '2019-01-15' }).where(eq(t.celebration.id, id)).run();
    for (const who of ['p_robin', 'p_alex']) expect(await dates(who, id), who).toEqual({ date: '2026-01-15', nextDate: '2027-01-15', listed: '2026-01-15' });
    expect(await dates('p_sam', id)).toMatchObject({ date: '2019-01-15' });
  });

  it('one made by hand on the birthdate keeps its year from the others once hidden, in the list too', async () => {
    const made = await send('p_robin', 'POST', '/celebrations', { name: 'My birthday', date: '1985-03-12', poster: 'pine', recurrence: 'yearly', people: ['p_robin'] });
    const id = made.json().id as string;
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(rows('p_robin')[0]!.id).toBe(id);
    expect(rows('p_robin')[0]!.date).toBe('1985-03-12');
    await send('p_robin', 'PATCH', '/me/settings', { showAge: false });
    for (const who of ['p_sam', 'p_alex', 'p_mia']) {
      expect(await dates(who, id), who).toEqual({ date: '2026-03-12', nextDate: '2027-03-12', listed: '2026-03-12' });
      expect((await send(who, 'GET', '/celebrations')).body, who).not.toContain('1985');
    }
    expect(await dates('p_robin', id)).toMatchObject({ date: '1985-03-12' });
  });

  it('29 February hidden: dated by the last 29 February, which says nothing of the year either', async () => {
    const made = await send('p_robin', 'POST', '/celebrations', { name: 'My birthday', date: '1984-02-29', poster: 'pine', recurrence: 'yearly', people: ['p_robin'] });
    const id = made.json().id as string;
    await set('p_robin', 'p_robin', '1984-02-29');
    await send('p_robin', 'PATCH', '/me/settings', { showAge: false });
    expect(await dates('p_sam', id)).toEqual({ date: '2024-02-29', nextDate: '2027-02-28', listed: '2024-02-29' });
  });

  // Second review of 4.3: the web finds the birthday itself through the first date when it was celebrated earlier (its
  // next own day is then already next year's), so a hidden year's stand-in must still be a first date, not the next return.
  it('celebrated earlier, a birthday made one with someone who hides their age is still dated on or before today', async () => {
    await set('p_robin', 'p_robin', '1985-11-26');
    await set('p_sam', 'p_sam', '1971-11-26');
    const id = rows('p_robin')[0]!.id;
    const sams = rows('p_sam')[0]!.id;
    for (const who of ['p_robin', 'p_sam']) expect((await send(who, 'POST', `/celebrations/${id}/merge`, { with: sams })).statusCode).toBe(200);
    expect(rows('p_sam')[0]!.mergedInto).toBe(id);
    db.update(t.celebration).set({ date: '1971-11-26', movedFor: '2026-11-26', movedTo: '2026-11-20' }).where(eq(t.celebration.id, id)).run();
    expect((await send('p_sam', 'PATCH', '/me/settings', { showAge: false })).statusCode).toBe(200);
    for (const who of ['p_robin', 'p_alex', 'p_mia']) {
      const c = (await send(who, 'GET', `/celebrations/${id}`)).json().celebration as { date: string; ownDate: string };
      // its next own day is a year on, and its first date is today's, as the web's `isBirthdayToday` needs it
      expect(c, who).toMatchObject({ ownDate: '2027-11-26', date: '2026-11-26' });
      expect(JSON.stringify(c), who).not.toContain('1971');
    }
    expect((await send('p_sam', 'GET', `/celebrations/${id}`)).json().celebration).toMatchObject({ ownDate: '2027-11-26', date: '1971-11-26' });
  });
});

describe('one made by hand before', () => {
  const byHand = async (name: string, date: string, people = ['p_robin'], who = 'p_robin') =>
    (await send(who, 'POST', '/celebrations', { name, date, poster: 'pine', recurrence: 'yearly', people })).json().id as string;
  it.each([['Robin’s birthday', '2027-03-10'], ['My birthday', '2027-03-10'], ['Birthday party', '2027-03-12']])('%s becomes the birthday', async (name, date) => {
    const id = await byHand(name, date);
    await set('p_robin', 'p_robin', '1985-03-12');
    expect(rows('p_robin').map((c) => [c.id, c.name])).toEqual([[id, name]]);
    expect(await celebration('p_robin')).toMatchObject({ nextDate: '2027-03-12', birthdays: [{ personId: 'p_robin', turns: 42 }] });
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

  it('is never cleared, nor its celebration removed, by them or an admin', async () => {
    expect((await set('p_robin', 'p_robin', null)).statusCode).toBe(400);
    for (const who of ['p_robin', 'p_alex']) expect((await send(who, 'DELETE', `/celebrations/${id()}`)).statusCode, who).toBe(409);
    expect(await birthday('p_robin')).toBe('1985-03-12');
  });

  it('its host or an admin changes its place, not its day; it stays yearly, and theirs', async () => {
    for (const who of ['p_robin', 'p_alex']) {
      expect((await send(who, 'PATCH', `/celebrations/${id()}`, { place: 'The garden' })).statusCode).toBe(200);
      for (const body of [{ date: '2027-03-13' }, { recurrence: 'none' }, { people: ['p_sam'] }, { people: ['p_robin', 'p_sam'] }]) expect((await send(who, 'PATCH', `/celebrations/${id()}`, body)).statusCode).toBe(409);
    }
    expect(await birthday('p_robin')).toBe('1985-03-12');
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

  it('in one with a draw from before, its drawn day only moves later', async () => {
    db.insert(t.draw).values({ id: 'd_bday', celebrationId: id(), year: 2027, drawnAt: '2026-11-26T09:00:00.000Z', rulesVersion: 1, createdAt: '2026-11-26T09:00:00.000Z', updatedAt: '2026-11-26T09:00:00.000Z' }).run();
    expect((await set('p_robin', 'p_robin', '1985-03-11')).statusCode).toBe(409);
    expect(await birthday('p_robin')).toBe('1985-03-12');
    expect((await set('p_robin', 'p_robin', '1985-03-20')).statusCode).toBe(200);
  });
});

describe('two on the same day', () => {
  const id = (of: string) => rows(of)[0]!.id;
  const list = async (who = 'p_alex') => (await send(who, 'GET', '/celebrations')).json().upcoming as { id: string; name: string; people: string[]; birthdays: { personId: string; turns: number }[]; sameDay: { id: string }[]; canSplit: boolean }[];
  const theirs = async (who?: string) => (await list(who)).filter((c) => c.birthdays.length);
  const wish = async (who: string) => (await send(who, 'POST', '/wishes', { personId: who, name: 'A kite', celebrationId: id(who) })).json().id as string;
  const on = (w: string) => db.select().from(t.wish).where(eq(t.wish.id, w)).get()!.celebrationId;
  const merge = (who = 'p_robin') => send(who, 'POST', `/celebrations/${id('p_robin')}/merge`, { with: id('p_sam') });
  const drop = (who: string) => send(who, 'DELETE', `/celebrations/${id('p_robin')}/merge/${id('p_sam')}`);
  /** Robin asks, Sam says yes. */
  const both = async () => { expect((await merge()).statusCode).toBe(200); return merge('p_sam'); };
  const news = async (who: string) => { await built.pusher.idle(); return ((await send(who, 'GET', '/notices')).json().notices as { kind: string }[]).map((n) => n.kind).filter((k) => k.startsWith('birthday_')); };
  const waiting = async (who: string) => (await send(who, 'GET', '/home')).json().together as { mine: string; id: string; ours: string[]; theirs: string[] }[];
  beforeEach(async () => { await set('p_robin', 'p_robin', '1985-03-12'); await set('p_sam', 'p_sam', '1987-03-12'); });

  it('are two celebrations, each saying so to the two of them, and nobody else', async () => {
    expect((await theirs()).map((c) => c.people)).toEqual(expect.arrayContaining([['p_robin'], ['p_sam']]));
    for (const [who, n] of [['p_robin', 1], ['p_sam', 1], ['p_alex', 0], ['p_mia', 0]] as const) expect((await theirs(who)).map((c) => c.sameDay.length), who).toEqual([n, n]);
  });

  it('become one with both people, ages and wishes, and split again with nothing lost', async () => {
    const [r, s] = [await wish('p_robin'), await wish('p_sam')];
    expect((await both()).json()).toMatchObject({ name: 'Robin and Sam’s birthday', sameDay: [], canSplit: true, birthdays: [{ personId: 'p_robin', turns: 42 }, { personId: 'p_sam', turns: 40 }] });
    expect((await theirs()).map((c) => [...c.people].sort())).toEqual([['p_robin', 'p_sam']]);
    expect([on(r), on(s)]).toEqual([id('p_robin'), id('p_robin')]);
    expect(await birthday('p_sam')).toBe('1987-03-12');
    // the address of the one that went leads to the one it is in; it is no celebration of its own meanwhile
    expect((await send('p_sam', 'GET', `/celebrations/${id('p_sam')}`)).json().celebration.id).toBe(id('p_robin'));
    expect((await send('p_sam', 'PATCH', `/celebrations/${id('p_sam')}`, { place: 'Here' })).statusCode).toBe(404);
    expect((await send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'More', celebrationId: id('p_robin') })).statusCode).toBe(201);
    // nobody else joins, and neither is taken out
    for (const people of [['p_robin', 'p_sam', 'p_alex'], ['p_robin']]) expect((await send('p_robin', 'PATCH', `/celebrations/${id('p_robin')}`, { people })).statusCode).toBe(409);
    expect((await send('p_sam', 'DELETE', `/celebrations/${id('p_robin')}/merge`)).statusCode).toBe(200);
    expect((await theirs()).map((c) => [c.name, c.people])).toEqual(expect.arrayContaining([['Robin’s birthday', ['p_robin']], ['Sam’s birthday', ['p_sam']]]));
    expect([on(r), on(s)]).toEqual([id('p_robin'), id('p_sam')]);
  });

  it('only on the same day, only birthdays, and only by the two of them: no kid, no admin', async () => {
    expect((await merge('p_mia')).statusCode).toBe(403);
    expect((await send('p_robin', 'POST', `/celebrations/${id('p_robin')}/merge`, { with: 'c_xmas' })).statusCode).toBe(409);
    expect((await send('p_robin', 'POST', `/celebrations/${id('p_robin')}/merge`, { with: id('p_robin') })).statusCode).toBe(409);
    expect((await merge('p_alex')).statusCode).toBe(403);
    expect((await drop('p_alex')).statusCode).toBe(403);
    await both();
    expect((await send('p_mia', 'DELETE', `/celebrations/${id('p_robin')}/merge`)).statusCode).toBe(403);
    await send('p_alex', 'DELETE', `/celebrations/${id('p_robin')}/merge`);
    await set('p_sam', 'p_sam', '1987-03-13');
    expect((await merge()).statusCode).toBe(409);
  });

  it.each(['p_robin', 'p_sam'])('%s’s day changed: each has their own again', async (who) => {
    const w = await wish(who);
    await both();
    await set(who, who, '1985-04-02');
    expect((await theirs()).map((c) => c.people)).toEqual(expect.arrayContaining([['p_robin'], ['p_sam']]));
    expect(await birthday(who)).toBe('1985-04-02');
    expect(on(w)).toBe(id(who));
  });

  it('a third joins; a new name goes along; one leaving takes only theirs', async () => {
    await set('p_alex', 'p_alex', '1980-03-12');
    await both();
    await send('p_alex', 'POST', `/celebrations/${id('p_alex')}/merge`, { with: id('p_robin') });
    // the yes of either of the two who share it
    expect((await send('p_sam', 'POST', `/celebrations/${id('p_robin')}/merge`, { with: id('p_alex') })).json().people).toHaveLength(3);
    await send('p_alex', 'PATCH', '/people/p_sam', { name: 'Samira' });
    expect((await theirs()).map((c) => c.name)).toEqual(['Alex, Robin and Samira’s birthday']);
    expect((await send('p_alex', 'DELETE', '/people/p_robin')).statusCode).toBeLessThan(300);
    expect((await theirs()).map((c) => [c.name, c.people.length])).toEqual([['Alex and Samira’s birthday', 2]]);
    await send('p_alex', 'DELETE', `/celebrations/${id('p_alex')}/merge`);
    expect((await theirs()).map((c) => c.name).sort()).toEqual(['Alex’s birthday', 'Samira’s birthday']);
  });

  it('one asks and nothing changes until the other says yes; both are told', async () => {
    const asked = await merge();
    expect(asked.json()).toMatchObject({ name: 'Robin’s birthday', people: ['p_robin'], sameDay: [{ mine: id('p_robin'), id: id('p_sam'), ask: 'sent', both: false, ours: ['p_robin'], theirs: ['p_sam'], date: '2027-03-12' }] });
    expect(await theirs()).toHaveLength(2);
    expect(await waiting('p_sam')).toMatchObject([{ mine: id('p_sam'), id: id('p_robin'), theirs: ['p_robin'], ask: 'received' }]);
    for (const who of ['p_robin', 'p_alex', 'p_mia']) expect(await waiting(who), who).toEqual([]);
    expect([await news('p_sam'), await news('p_robin'), await news('p_alex')]).toEqual([['birthday_asked'], [], []]);
    // asking again is no yes, and tells nobody again
    await merge();
    expect(await theirs()).toHaveLength(2);
    expect(await news('p_sam')).toEqual(['birthday_asked']);
    // said yes from Sam's own side: Robin's is the one that stays
    expect((await send('p_sam', 'POST', `/celebrations/${id('p_sam')}/merge`, { with: id('p_robin') })).json()).toMatchObject({ id: id('p_robin'), name: 'Robin and Sam’s birthday' });
    expect([await news('p_sam'), await news('p_robin')]).toEqual([[], ['birthday_joined']]);
    expect(db.select().from(t.birthdayAsk).all()).toEqual([]);
  });

  it.each([['taken back', 'p_robin'], ['not this time', 'p_sam']])('%s: the ask is gone, and a yes is an ask of its own', async (_what, who) => {
    await merge();
    expect((await drop(who)).statusCode).toBe(200);
    expect(await waiting('p_sam')).toEqual([]);
    expect(await news('p_sam')).toEqual([]);
    await merge('p_sam');
    expect(await theirs()).toHaveLength(2);
    expect(await waiting('p_robin')).toHaveLength(1);
  });

  it('either of the two may split it again, whoever hosts it', async () => {
    db.update(t.celebration).set({ hostId: 'p_alex' }).where(eq(t.celebration.birthdayOf, 'p_sam')).run();
    await both(); // Robin hosts it now, and Alex hosts what was Sam's
    expect((await theirs('p_sam')).map((c) => c.canSplit)).toEqual([true]);
    expect((await send('p_sam', 'DELETE', `/celebrations/${id('p_robin')}/merge`)).statusCode).toBe(200);
    expect(await theirs()).toHaveLength(2);
  });

  it('a day changed meanwhile ends the ask', async () => {
    await merge();
    await set('p_sam', 'p_sam', '1987-03-13');
    await set('p_sam', 'p_sam', '1987-03-12');
    expect(await waiting('p_sam')).toEqual([]);
  });

  it('a kid\'s parent answers for them, never the kid; a parent born on their kid\'s day needs nobody\'s yes', async () => {
    await set('p_mia', 'p_mia', '2018-03-12'); // Sam's kid
    const mia = (who: string) => send(who, 'POST', `/celebrations/${id('p_mia')}/merge`, { with: id('p_robin') });
    await send('p_robin', 'POST', `/celebrations/${id('p_robin')}/merge`, { with: id('p_mia') });
    expect((await mia('p_mia')).statusCode).toBe(403);
    expect(await waiting('p_mia')).toEqual([]);
    expect(await waiting('p_sam')).toMatchObject([{ ours: ['p_mia'], theirs: ['p_robin'] }]);
    await send('p_sam', 'DELETE', `/celebrations/${id('p_mia')}/merge/${id('p_robin')}`);
    expect((await send('p_sam', 'POST', `/celebrations/${id('p_sam')}/merge`, { with: id('p_mia') })).json().people).toHaveLength(2);
  });
});
