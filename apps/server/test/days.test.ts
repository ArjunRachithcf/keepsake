// The day to celebrate on: asked of the family or picked, with a time; and kept from whoever's birthday it is, everywhere.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { occurrence } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { revealed } from '../src/gifts/gifts';
import { morning } from '../src/jobs/morning';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone, withDraws } from './helpers';

// The pinned clock says 26 November 2026. Alex (admin), Sam, Robin; Mia (Sam's) and Leo, kids. Robin's birthday is
// 12 December, Sam's 1 December; the cousins' exchange (Alex's; Alex, Sam, Robin) comes once, on 6 December.
let built: BuiltApp;
let db: Db;
const NOW = '2026-11-01T10:00:00.000Z';
beforeEach(async () => {
  db = withDraws(household());
  for (const [id, of, name, date] of [['c_robin', 'p_robin', 'Robin', '2025-12-12'], ['c_sam', 'p_sam', 'Sam', '2025-12-01']] as const) {
    db.insert(t.celebration).values({ id, name: `${name}’s birthday`, date, poster: 'berry', recurrence: 'yearly', hostId: of, birthdayOf: of, birthYear: 1985, createdAt: NOW }).run();
    db.insert(t.celebrationPerson).values({ celebrationId: id, personId: of }).run();
  }
  built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
});
afterEach(() => built.app.close());
const send = async (who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const r = await built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, `p_${who}`), origin: ORIGIN } });
  return { status: r.statusCode, body: r.body ? r.json() : null };
};
const slot = (date: string, from: string | null = null, to: string | null = null) => ({ date, from, to });
const THREE = [slot('2026-12-13', '12:00', '15:00'), slot('2026-12-19', '14:30', '19:00'), slot('2026-12-12')];
const ask = (who = 'alex', o: object = {}, id = 'c_robin') => send(who, 'POST', `/celebrations/${id}/day`, { options: THREE, ...o });
const pick = (who = 'alex', o: object = {}, id = 'c_robin') => send(who, 'PUT', `/celebrations/${id}/day`, { ...slot('2026-12-19', '14:30', '19:00'), ...o });
const see = async (who: string, id = 'c_robin') => (await send(who, 'GET', `/celebrations/${id}`)).body.celebration;
const told = async (who: string) => { await built.pusher.idle(); return (await send(who, 'GET', '/notices')).body.notices.map((n: { kind: string }) => n.kind).filter((k: string) => k.startsWith('day_')); };

describe('asking the family', () => {
  it('any grown-up asks about a birthday; everyone answers, a parent for their kid too; the asker picks', async () => {
    const asked = await ask();
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const [p] = asked.body.plans;
    expect(p).toMatchObject({ hidden: false, kids: true, open: true, canManage: true, chosen: null });
    expect(p.options.map((o: { date: string }) => o.date)).toEqual(['2026-12-12', '2026-12-13', '2026-12-19']);
    expect(p.asked).toHaveLength(6);
    expect(asked.body.nextDate).toBe('2026-12-12');
    const url = `/celebrations/c_robin/day/${p.id}`;
    const all = (answer: string) => p.options.map((o: { id: string }) => ({ option: o.id, answer }));
    expect((await send('sam', 'PUT', `${url}/answers`, { answers: all('yes') })).status).toBe(200);
    expect((await send('sam', 'PUT', `${url}/answers`, { personId: 'p_mia', answers: all('maybe') })).status).toBe(200);
    expect((await send('sam', 'PUT', `${url}/answers`, { personId: 'p_alex', answers: all('no') })).status).toBe(403);
    expect((await send('sam', 'PUT', `${url}/answers`, { answers: [{ option: 'nothing', answer: 'no' }] })).status).toBe(409);
    const [now] = (await see('robin')).plans;
    expect(now.options[0]).toMatchObject({ yes: ['p_sam'], maybe: ['p_mia'], no: [] });
    expect(now.waiting).not.toContain('p_sam');
    expect(now.answersFor).toEqual(['p_robin']);
    expect((await pick('sam')).status).toBe(403);
    const done = await pick();
    expect(done.body).toMatchObject({ nextDate: '2026-12-19', ownDate: '2026-12-12', time: { from: '14:30', to: '19:00' }, birthdays: [{ turns: 41 }] });
    expect(done.body.plans[0]).toMatchObject({ open: false, chosen: slot('2026-12-19', '14:30', '19:00') });
    expect((await send('sam', 'PUT', `${url}/answers`, { answers: all('no') })).status).toBe(409);
    expect(await told('sam')).toEqual(['day_set']);
  });

  it('asked again, the same days keep their answers', async () => {
    const p = (await ask()).body.plans[0];
    await send('sam', 'PUT', `/celebrations/c_robin/day/${p.id}/answers`, { answers: p.options.map((o: { id: string }) => ({ option: o.id, answer: 'yes' })) });
    const again = (await ask('alex', { options: [THREE[1], slot('2026-12-20')] })).body.plans[0];
    expect(again.id).toBe(p.id);
    expect(again.options.map((o: { yes: string[] }) => o.yes)).toEqual([['p_sam'], []]);
  });

  it('kids left out are not asked, not told, and see no answers', async () => {
    const p = (await ask('alex', { kids: false })).body.plans[0];
    expect(p.asked).not.toContain('p_mia');
    expect(await told('mia')).toEqual([]);
    expect((await see('mia')).plans[0]).toMatchObject({ options: [], asked: [], waiting: [], answersFor: [] });
    expect((await send('mia', 'PUT', `/celebrations/c_robin/day/${p.id}/answers`, { answers: [{ option: p.options[0].id, answer: 'yes' }] })).status).toBe(403);
  });

  it('whoever has not answered is reminded, once a day', async () => {
    const p = (await ask()).body.plans[0];
    const remind = () => send('alex', 'POST', `/celebrations/c_robin/day/${p.id}/remind`);
    expect((await remind()).body.plans[0].reminded).toBe(true);
    expect((await remind()).status).toBe(409);
    expect((await send('sam', 'POST', `/celebrations/c_robin/day/${p.id}/remind`)).status).toBe(403);
  });

  it.each([
    ['a kid asks', 'mia', {}, 403],
    ['a day that has passed', 'alex', { options: [slot('2026-11-20')] }, 400],
    ['a day months away', 'alex', { options: [slot('2027-05-01')] }, 400],
    ['the same day twice', 'alex', { options: [THREE[0], THREE[0]] }, 400],
    ['half a time', 'alex', { options: [slot('2026-12-13', '12:00')] }, 400],
    ['no days', 'alex', { options: [] }, 400],
    ['hidden from oneself', 'robin', { hidden: true }, 400],
  ])('refused: %s', async (_, who, o, status) => { expect((await ask(who, o)).status).toBe(status); });
});

describe('kept from whoever’s birthday it is', () => {
  // Everything the app reads, as Robin: with a hidden day asked about or chosen it is what it was before.
  const READS = ['/celebrations', '/celebrations/c_robin', '/home', '/household', '/notices', '/people/p_robin', '/people/p_sam'];
  const robinSees = async () => { await built.pusher.idle(); return Promise.all(READS.map(async (u) => [u, await send('robin', 'GET', u)])); };

  it('nothing Robin reads changes, asked or chosen; everyone else knows', async () => {
    const before = await robinSees();
    const asked = await ask('alex', { hidden: true });
    expect(asked.body.plans[0].asked).not.toContain('p_robin');
    expect(await robinSees()).toEqual(before);
    const { id, options } = asked.body.plans[0];
    const url = `/celebrations/c_robin/day/${id}`;
    const nothing = await send('robin', 'PUT', '/celebrations/c_robin/day/none/answers', { answers: [{ option: options[0].id, answer: 'yes' }] });
    expect(await send('robin', 'PUT', `${url}/answers`, { answers: [{ option: options[0].id, answer: 'yes' }] })).toEqual(nothing);
    expect(nothing.status).toBe(404);
    expect((await send('robin', 'POST', `${url}/remind`)).status).toBe(404);
    expect((await send('robin', 'DELETE', url)).status).toBe(404);
    expect((await pick('alex', { hidden: true })).body.nextDate).toBe('2026-12-19');
    expect(await robinSees()).toEqual(before);
    expect((await see('sam')).nextDate).toBe('2026-12-19');
    expect(await told('robin')).toEqual([]);
    expect(await told('sam')).toEqual(['day_set']);
  });

  it('nor when Robin is an admin', async () => {
    db.update(t.person).set({ role: 'admin' }).where(eq(t.person.id, 'p_robin')).run();
    // Alex has opened Keepsake today already: an admin reads the day each person last opened it (slice 1.12).
    await send('alex', 'GET', '/home');
    const before = await robinSees();
    await pick('alex', { hidden: true });
    expect(await robinSees()).toEqual(before);
  });

  it('Robin may choose a day meanwhile, as if there were none; the others see both and theirs counts', async () => {
    await pick('alex', { hidden: true });
    const mine = await pick('robin', slot('2026-12-13'));
    expect(mine.body).toMatchObject({ nextDate: '2026-12-13', time: null });
    expect(mine.body.plans).toHaveLength(1);
    const theirs = await see('sam');
    expect(theirs.nextDate).toBe('2026-12-19');
    expect(theirs.plans.map((p: { hidden: boolean }) => p.hidden)).toEqual([true, false]);
    // Dropped: the day Robin chose stands.
    await send('alex', 'DELETE', `/celebrations/c_robin/day/${theirs.plans[0].id}`);
    expect((await see('sam')).nextDate).toBe('2026-12-13');
  });

  it('is shown to Robin once the asker says so, and stays the same plan', async () => {
    const p = (await ask('alex', { hidden: true })).body.plans[0];
    const shown = (await ask('alex', { hidden: false, replaces: p.id })).body.plans;
    expect(shown).toMatchObject([{ id: p.id, hidden: false }]);
    expect((await see('robin')).plans).toHaveLength(1);
  });

  it('reminders come before the day each knows', async () => {
    db.insert(t.reminder).values({ personId: 'p_sam', aboutId: 'p_robin', days: 7 }).run();
    await pick('alex', { hidden: true });
    const reminded = (day: string) => { morning(db, { timezone: 'UTC' }, new Date(`${day}T09:00:00Z`)); return db.select().from(t.notice).where(eq(t.notice.kind, 'remind')).all().filter((n) => n.subjectId === 'c_robin').map((n) => n.personId); };
    expect(reminded('2026-12-05')).toEqual(['p_robin']);
    expect(reminded('2026-12-12').sort()).toEqual(['p_robin', 'p_sam']);
  });
});

describe('what follows the day', () => {
  it('Robin has the gifts the day after the celebration, not after the birthday', async () => {
    await pick('alex', { hidden: true });
    db.insert(t.wish).values({ id: 'w_lamp', personId: 'p_robin', name: 'A lamp', state: 'listed', position: 9, celebrationId: 'c_robin', addedBy: 'p_robin', createdAt: NOW, updatedAt: NOW }).run();
    db.insert(t.claim).values({ id: 'cl_lamp', wishId: 'w_lamp', giverId: 'p_sam', quantity: 1, state: 'given', givenOn: '2026-12-10', occasionOn: '2026-12-12', createdAt: NOW, updatedAt: NOW }).run();
    const has = (day: string) => JSON.stringify([...revealed(db, day).received]).includes('w_lamp');
    expect([has('2026-12-13'), has('2026-12-19'), has('2026-12-20')]).toEqual([false, false, true]);
  });

  it('next year is on its own day again, also when celebrated early or into the next year', () => {
    const c = { date: '2020-12-30', recurrence: 'yearly' as const, movedFor: '2026-12-30', movedTo: '2027-01-03' };
    expect(occurrence(c, '2026-12-01')).toEqual({ on: '2026-12-30', day: '2027-01-03' });
    expect(occurrence(c, '2027-01-02')).toEqual({ on: '2026-12-30', day: '2027-01-03' });
    expect(occurrence(c, '2027-01-04').day).toBe('2027-12-30');
    const early = { ...c, movedTo: '2026-12-19' };
    expect(occurrence(early, '2026-12-19').day).toBe('2026-12-19');
    expect(occurrence(early, '2026-12-20').day).toBe('2027-12-30');
    expect(occurrence(early, '2025-12-01').day).toBe('2025-12-30');
  });

  it('dropped, or its own day changed: on its own day again', async () => {
    const p = (await pick()).body.plans[0];
    expect((await send('alex', 'DELETE', `/celebrations/c_robin/day/${p.id}`)).body).toMatchObject({ nextDate: '2026-12-12', plans: [], time: null });
    await pick();
    await send('robin', 'PUT', '/people/p_robin/birthday', { birthday: '1985-12-14' });
    expect(await see('sam')).toMatchObject({ nextDate: '2026-12-14', plans: [] });
  });
});

describe('a celebration that is no birthday', () => {
  it('its host or an admin asks its people; its date moves with the day, and back', async () => {
    expect((await ask('sam', {}, 'c_cousins')).status).toBe(403);
    expect((await ask('alex', { hidden: true }, 'c_cousins')).status).toBe(400);
    const p = (await ask('alex', {}, 'c_cousins')).body.plans[0];
    expect([...p.asked].sort()).toEqual(['p_alex', 'p_robin', 'p_sam']);
    const done = (await pick('alex', {}, 'c_cousins')).body;
    expect(done).toMatchObject({ date: '2026-12-19', nextDate: '2026-12-19', ownDate: '2026-12-06', time: { from: '14:30', to: '19:00' }, plans: [{ id: p.id }] });
    expect((await send('alex', 'DELETE', `/celebrations/c_cousins/day/${p.id}`)).body).toMatchObject({ date: '2026-12-06', plans: [] });
  });

  it('Christmas with its draw: the day moves for this year, and not earlier once the names are drawn', async () => {
    expect((await send('alex', 'POST', '/celebrations/c_xmas/draw/run')).status).toBe(200);
    expect((await pick('alex', slot('2026-12-20'), 'c_xmas')).status).toBe(409);
    expect((await see('alex', 'c_xmas')).nextDate).toBe('2026-12-24');
    const later = await pick('alex', slot('2026-12-26'), 'c_xmas');
    expect(later.body).toMatchObject({ nextDate: '2026-12-26', ownDate: '2026-12-24', draw: { year: 2026, on: '2026-12-26' } });
  });
});
