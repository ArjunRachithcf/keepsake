// Movable dates (slice 6.2a, ADR 0019): a celebration that comes every year on a date of its own, one date a year from
// its host, read through the one function (`dateIn`); with no date for its next time it reads as past and its host is
// asked about 60 days ahead (`date_needed`).
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { askDateOn, dateIn, dateNeeded, nextDate, occurrence, type Dated } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refusal } from '../src/errors';
import { morning } from '../src/jobs/morning';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone } from './helpers';

const EASTER: Dated = { date: '2026-04-05', recurrence: 'movable', years: { 2026: '2026-04-05', 2027: '2027-03-28' } };

describe('the one function', () => {
  it('gives a one-off its date in its year, a yearly one the same day each year, a movable one the date given', () => {
    const once: Dated = { date: '2026-12-06', recurrence: 'none' };
    const yearly: Dated = { date: '2024-02-29', recurrence: 'yearly' };
    expect([2025, 2026, 2027].map((y) => dateIn(once, y))).toEqual([null, '2026-12-06', null]);
    expect([2023, 2024, 2025, 2028].map((y) => dateIn(yearly, y))).toEqual([null, '2024-02-29', '2025-02-28', '2028-02-29']);
    expect([2025, 2026, 2027, 2028].map((y) => dateIn(EASTER, y))).toEqual([null, '2026-04-05', '2027-03-28', null]);
    // read without its years, a movable one still has its first date
    expect(dateIn({ date: '2026-04-05', recurrence: 'movable' }, 2026)).toBe('2026-04-05');
  });

  it('gives a movable one its next date, else its last and asks for the next 60 days before the same day a year on', () => {
    expect(nextDate(EASTER, '2026-01-01')).toBe('2026-04-05');
    expect(nextDate(EASTER, '2026-11-26')).toBe('2027-03-28');
    expect(nextDate(EASTER, '2027-03-28')).toBe('2027-03-28');
    expect(nextDate(EASTER, '2027-03-29')).toBe('2027-03-28');
    expect([dateNeeded(EASTER, '2027-03-28'), dateNeeded(EASTER, '2027-03-29')]).toEqual([false, true]);
    expect(askDateOn(EASTER, '2026-11-26')).toBeNull();
    // 28 March 2028, less 60 days (2028 is a leap year)
    expect(askDateOn(EASTER, '2027-03-29')).toBe('2028-01-28');
    expect(askDateOn(EASTER, '2028-03-27')).toBe('2028-01-28');
    // that day passed with no date: the time after it
    expect(askDateOn(EASTER, '2028-03-29')).toBe('2029-01-27');
    // a yearly one never needs a date
    expect(dateNeeded({ date: '2024-12-24', recurrence: 'yearly' }, '2026-12-25')).toBe(false);
  });

  it('moves a movable one\'s day this once as a yearly one\'s', () => {
    const moved: Dated = { ...EASTER, movedFor: '2027-03-28', movedTo: '2027-04-04' };
    expect(occurrence(moved, '2027-03-30')).toEqual({ on: '2027-03-28', day: '2027-04-04' });
    expect(dateNeeded(moved, '2027-04-04')).toBe(false);
    expect(dateNeeded(moved, '2027-04-05')).toBe(true);
  });
});

// The pinned clock says 26 November 2026 (UTC). Alex is an admin, Sam and Robin adults.
let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; vi.useRealTimers(); });
async function start(db = household()) {
  built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
  const b = built;
  const send = async (who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
    const r = await b.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, `p_${who}`), origin: ORIGIN } });
    return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.body };
  };
  return { db, send };
}
type Send = Awaited<ReturnType<typeof start>>['send'];
const add = async (send: Send, name: string, date: string, people = ['p_alex', 'p_sam', 'p_robin']) => {
  const r = await send('alex', 'POST', '/celebrations', { name, date, poster: 'gold', recurrence: 'movable', people });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string };
};
const years = (db: Db, id: string) => db.select().from(t.celebrationDate).where(eq(t.celebrationDate.celebrationId, id)).all()
  .map((d) => `${d.year} ${d.date} ${d.source}`).sort();

describe('a celebration whose date moves', () => {
  it('is made with this year\'s date, and its host adds the next years\' and corrects one', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Lantern walk', '2026-12-20');
    expect(c).toMatchObject({ recurrence: 'movable', date: '2026-12-20', nextDate: '2026-12-20', upcoming: true, dateNeeded: false });
    expect(years(db, c.id)).toEqual(['2026 2026-12-20 host']);
    const next = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-09' });
    expect(next.body).toMatchObject({ date: '2026-12-20', nextDate: '2026-12-20', dateNeeded: false });
    expect(years(db, c.id)).toEqual(['2026 2026-12-20 host', '2027 2027-12-09 host']);
    // this year's corrected: its first date follows; next year's stays
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2026-12-19' })).body).toMatchObject({ date: '2026-12-19', nextDate: '2026-12-19' });
    expect(years(db, c.id)).toEqual(['2026 2026-12-19 host', '2027 2027-12-09 host']);
    // another grown-up may not
    expect((await send('sam', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-10' })).status).toBe(403);
  });

  it('with no date for its next time reads as past, refuses a draw and a day, and takes the next date', async () => {
    const { send } = await start();
    const c = await add(send, 'Holi', '2026-03-03');
    expect(c).toMatchObject({ nextDate: '2026-03-03', upcoming: false, dateNeeded: true });
    expect((await send('alex', 'POST', `/celebrations/${c.id}/draw`, { people: ['p_alex', 'p_sam', 'p_robin'] })).body).toEqual(refusal('movable_date_needed'));
    expect((await send('alex', 'PUT', `/celebrations/${c.id}/day`, { date: '2027-03-20', from: null, to: null })).body).toEqual(refusal('movable_date_needed'));
    const given = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-03-22' });
    expect(given.body).toMatchObject({ date: '2026-03-03', nextDate: '2027-03-22', upcoming: true, dateNeeded: false });
    expect((await send('alex', 'POST', `/celebrations/${c.id}/draw`, { people: ['p_alex', 'p_sam', 'p_robin'] })).status).toBe(201);
  });

  it('becomes movable from its date given, or yearly again without its years; a birthday stays yearly', async () => {
    const { db, send } = await start();
    const moving = await send('alex', 'PATCH', '/celebrations/c_xmas', { recurrence: 'movable', date: '2026-12-24' });
    expect(moving.body).toMatchObject({ recurrence: 'movable', date: '2026-12-24', nextDate: '2026-12-24', dateNeeded: false });
    expect(years(db, 'c_xmas')).toEqual(['2026 2026-12-24 host']);
    const back = await send('alex', 'PATCH', '/celebrations/c_xmas', { recurrence: 'yearly' });
    expect(back.body).toMatchObject({ recurrence: 'yearly', date: '2026-12-24', nextDate: '2026-12-24', dateNeeded: false });
    expect(years(db, 'c_xmas')).toEqual([]);
    db.insert(t.celebration).values({ id: 'c_robin', name: 'Robin’s birthday', date: '1990-06-02', poster: 'berry', recurrence: 'yearly', hostId: 'p_robin', birthdayOf: 'p_robin', createdAt: '2026-01-01T00:00:00.000Z' }).run();
    db.insert(t.celebrationPerson).values({ celebrationId: 'c_robin', personId: 'p_robin' }).run();
    expect((await send('robin', 'PATCH', '/celebrations/c_robin', { recurrence: 'movable' })).body).toEqual(refusal('birthday_stays'));
  });

  it('keeps a drawn draw\'s day: that year\'s date only moves later; another year\'s is free', async () => {
    const { db, send } = await start();
    const four = ['p_alex', 'p_sam', 'p_robin', 'p_mia'];
    const c = await add(send, 'Lantern walk', '2026-12-20', four);
    expect((await send('alex', 'POST', `/celebrations/${c.id}/draw`, { people: four, kidsDraw: true })).status).toBe(201);
    const run = await send('alex', 'POST', `/celebrations/${c.id}/draw/run`);
    expect(run.status, JSON.stringify(run.body)).toBe(200);
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2026-12-18' })).body).toEqual(refusal('drawn_celebration_later_only'));
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-09' })).status).toBe(200);
    expect(db.select().from(t.audit).all().filter((a) => a.action === 'draw_moved')).toHaveLength(0);
    const later = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2026-12-22' });
    expect(later.body).toMatchObject({ nextDate: '2026-12-22', draw: { on: '2026-12-22' } });
    expect(db.select().from(t.audit).all().filter((a) => a.action === 'draw_moved')).toHaveLength(1);
  });

  it('is written in a calendar as each year\'s event, never with a rule', async () => {
    const { send } = await start();
    const c = await add(send, 'Lantern walk', '2026-12-20');
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-09' });
    const link = await send('alex', 'POST', '/calendar', { celebrations: true, birthdays: true, giftDays: true });
    expect(link.status).toBe(201);
    const feed = await send('alex', 'GET', (link.body.url as string).replace(`${ORIGIN}/api`, ''));
    const lantern = (feed.body as string).replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).filter((e) => e.includes('SUMMARY:Lantern walk'));
    expect(lantern.map((e) => /DTSTART[^:]*:(\d+)/.exec(e)![1])).toEqual(['20261220', '20271209']);
    expect(feed.body).not.toContain('RRULE');
    const file = await send('alex', 'GET', `/celebrations/${c.id}/event.ics?every=year`);
    expect(file.body).toContain('DTSTART;VALUE=DATE:20261220');
    expect(file.body).not.toContain('RRULE');
  });
});

describe('asking its host for the next date', () => {
  const at = (day: string) => new Date(`${day}T09:00:00.000Z`);
  const kinds = async (send: Send, who: string) => ((await send(who, 'GET', '/notices')).body.notices as { kind: string; celebration: { id: string } | null }[])
    .filter((n) => n.kind === 'date_needed');

  it('60 days before the same day a year on, once, to its host, until the date is given', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-02') });
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Holi', '2026-03-03');
    const cfg = standalone();
    // 3 March 2027, less 60 days, is 2 January
    expect(morning(db, cfg, at('2027-01-01'))).not.toContain('p_alex');
    expect(morning(db, cfg, at('2027-01-02'))).toContain('p_alex');
    expect(morning(db, cfg, at('2027-01-03'))).not.toContain('p_alex');
    expect(await kinds(send, 'alex')).toMatchObject([{ celebration: { id: c.id, name: 'Holi' } }]);
    expect(await kinds(send, 'sam')).toEqual([]);
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-03-22' });
    expect(await kinds(send, 'alex')).toEqual([]);
  });

  it('to the admins when it has no host', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-02') });
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Holi', '2026-03-03');
    db.update(t.celebration).set({ hostId: null }).where(eq(t.celebration.id, c.id)).run();
    const told = morning(db, standalone(), at('2027-01-02'));
    expect(told).toContain('p_alex');
    expect(told).not.toContain('p_sam');
  });
});
