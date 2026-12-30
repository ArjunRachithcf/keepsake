// Movable dates (slice 6.2a, ADR 0019): a celebration that comes every year on a date of its own, one date a year from
// its host, read through the one function (`dateIn`); with no date for its next time it reads as past and its host is
// asked about 60 days ahead (`date_needed`).
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { askDateOn, dateIn, dateNeeded, dayInYear, likelyDay, nextDate, occurrence, type Dated } from '../src/celebrations/dates';
import { getCelebration } from '../src/celebrations/celebrations';
import { dayOf, isRevealed } from '../src/draws/draws';
import { askOf, calendarOf, revealed } from '../src/gifts/gifts';
import { usualEnd } from '../src/guests/guests';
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

  it('never skips a year nobody gave for a later one given, while that year\'s likely day is still to come (review of 6.2a)', () => {
    const skipped: Dated = { date: '2026-04-05', recurrence: 'movable', years: { 2026: '2026-04-05', 2028: '2028-04-16' } };
    // 2027's date is missing and its likely day (5 April) is to come: it reads as past and its host is asked
    expect(nextDate(skipped, '2027-01-01')).toBe('2026-04-05');
    expect(dateNeeded(skipped, '2027-01-01')).toBe(true);
    expect(askDateOn(skipped, '2027-01-01')).toBe('2027-02-04');
    expect(likelyDay(skipped, '2027-01-01')).toBe('2027-04-05');
    // that likely day has gone: 2028's counts
    expect(nextDate(skipped, '2027-04-06')).toBe('2028-04-16');
    expect(dateNeeded(skipped, '2027-04-06')).toBe(false);
    // read in 2026 after its date, 2027 is next year: nothing changes
    expect(nextDate({ ...skipped, years: { 2026: '2026-04-05', 2027: '2027-03-28' } }, '2026-11-26')).toBe('2027-03-28');
  });

  it('moves a movable one\'s day this once as a yearly one\'s', () => {
    const moved: Dated = { ...EASTER, movedFor: '2027-03-28', movedTo: '2027-04-04' };
    expect(occurrence(moved, '2027-03-30')).toEqual({ on: '2027-03-28', day: '2027-04-04' });
    expect(dateNeeded(moved, '2027-04-04')).toBe(false);
    expect(dateNeeded(moved, '2027-04-05')).toBe(true);
  });

  it('has been, moved earlier this once with no later date, from the day after its moved day (review of 6.2a)', () => {
    const moved: Dated = { ...EASTER, movedFor: '2027-03-28', movedTo: '2027-03-21' };
    expect(occurrence(moved, '2027-03-21')).toEqual({ on: '2027-03-28', day: '2027-03-21' });
    expect(dateNeeded(moved, '2027-03-21')).toBe(false);
    // celebrated: not coming again on its own day, and its next date asked for as after 28 March
    for (const from of ['2027-03-22', '2027-03-28', '2027-03-29']) {
      expect(occurrence(moved, from)).toEqual({ on: '2027-03-28', day: '2027-03-21' });
      expect(dateNeeded(moved, from)).toBe(true);
      expect(askDateOn(moved, from)).toBe('2028-01-28');
    }
    // with next year's date given, the next is next year's, as for a yearly one
    const known: Dated = { ...moved, years: { ...EASTER.years, 2028: '2028-04-16' } };
    expect(occurrence(known, '2027-03-22')).toEqual({ on: '2028-04-16', day: '2028-04-16' });
    expect(occurrence({ date: '2026-03-28', recurrence: 'yearly', movedFor: '2027-03-28', movedTo: '2027-03-21' }, '2027-03-22')).toEqual({ on: '2028-03-28', day: '2028-03-28' });
  });

  it('gives a draw its year\'s day even before the first date, or the day it kept (review of 6.2a)', () => {
    // a yearly one whose first date was moved on: its same day, as before
    expect(dayInYear({ date: '2027-12-24', recurrence: 'yearly' }, 2026)).toBe('2026-12-24');
    expect(dayOf({ date: '2027-12-24', recurrence: 'yearly' }, 2026)).toBe('2026-12-24');
    // a movable year with no date any more: the day kept, else the same day as its first date that year
    expect(dayInYear({ date: '2027-03-28', recurrence: 'movable', years: { 2027: '2027-03-28' } }, 2026, '2026-04-20')).toBe('2026-04-20');
    expect(dayInYear({ date: '2027-03-28', recurrence: 'movable', years: { 2027: '2027-03-28' } }, 2026)).toBe('2026-03-28');
    expect(dayInYear(EASTER, 2027, '2027-01-01')).toBe('2027-03-28');
  });

  it('counts a gift for its likely next date while that is not given (review of 6.2a)', () => {
    const holi: Dated = { date: '2026-03-03', recurrence: 'movable', years: { 2026: '2026-03-03' } };
    expect(likelyDay(holi, '2026-11-27')).toBe('2027-03-03');
    expect(likelyDay(holi, '2026-02-01')).toBe('2026-03-03');
    expect(likelyDay({ ...holi, years: { 2026: '2026-03-03', 2027: '2027-03-22' } }, '2026-11-27')).toBe('2027-03-22');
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

  it('drops the year of the date its form corrects, so a year typed wrong goes and its first date may move later (review of 6.2a, 3)', async () => {
    const { db, send } = await start();
    // made on the wrong year, then corrected as the form sends it: next year's date goes, and the ask for it will come
    const c = await add(send, 'Lantern walk', '2027-12-20');
    const fixed = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2026-12-20', replacesDate: '2027-12-20' });
    expect(fixed.body).toMatchObject({ date: '2026-12-20', nextDate: '2026-12-20' });
    expect(years(db, c.id)).toEqual(['2026 2026-12-20 host']);
    // its first date, still to come, moves a year later
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-09', replacesDate: '2026-12-20' })).body).toMatchObject({ date: '2027-12-09', nextDate: '2027-12-09' });
    expect(years(db, c.id)).toEqual(['2027 2027-12-09 host']);
    // the same year's date: corrected, as without it; without it another year's is added, as before
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-10', replacesDate: '2027-12-09' });
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2028-11-26' });
    expect(years(db, c.id)).toEqual(['2027 2027-12-10 host', '2028 2028-11-26 host']);
    // a date that is not one of its own any more (a page behind it), or one without the date that replaces it
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2029-11-15', replacesDate: '2028-11-25' })).body).toEqual(refusal('movable_replaces_gone'));
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { name: 'Lanterns', replacesDate: '2028-11-26' })).body).toEqual(refusal('replaces_date_day'));
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2029-11-15', replacesDate: 'soon' })).body).toEqual(refusal('replaces_date_day'));
    expect(years(db, c.id)).toEqual(['2027 2027-12-10 host', '2028 2028-11-26 host']);
    // ignored by a change that leaves it no longer movable
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-10', recurrence: 'yearly', replacesDate: '2030-01-01' })).body).toMatchObject({ recurrence: 'yearly', date: '2027-12-10' });
    expect(years(db, c.id)).toEqual([]);
  });

  it('never drops a date that has come: on its own day, next year\'s date given over it is added, and a gift given the next day reaches its person (review of 6.2a, second round)', async () => {
    const { db, send } = await start();
    // today (26 November) is its day; Alex claims Sam's wish for it
    const c = await add(send, 'Lantern walk', '2026-11-26', ['p_alex', 'p_sam']);
    const NOW = '2026-11-26T00:00:00.000Z';
    db.insert(t.wish).values({ id: 'w_lantern', personId: 'p_sam', name: 'Lantern', state: 'listed', position: 5, addedBy: 'p_sam', createdAt: NOW, updatedAt: NOW, celebrationId: c.id, wasSuggestion: 0 }).run();
    expect((await send('alex', 'PUT', '/wishes/w_lantern/claim', { quantity: 1 })).status).toBe(200);
    // the form shows today's date and sends it as the one next year's replaces: both stay
    const next = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-11-15', replacesDate: '2026-11-26' });
    expect(next.body).toMatchObject({ date: '2026-11-26', nextDate: '2026-11-26', daysUntil: 0, dateNeeded: false });
    expect(years(db, c.id)).toEqual(['2026 2026-11-26 host', '2027 2027-11-15 host']);
    // marked given the next day: for today's, so Sam has it the day after that, not in a year
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-27T10:00:00.000Z') });
    expect((await send('alex', 'PATCH', '/wishes/w_lantern/claim', { state: 'given' })).status).toBe(200);
    expect(db.select().from(t.claim).where(eq(t.claim.wishId, 'w_lantern')).get()).toMatchObject({ givenOn: '2026-11-27', occasionOn: '2026-11-26' });
    expect(revealed(db, '2026-11-28', 'UTC').over.some((o) => o.wishId === 'w_lantern')).toBe(true);
    // a date already past is never dropped either; one still to come still is
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2028-11-20', replacesDate: '2026-11-26' });
    expect(years(db, c.id)).toEqual(['2026 2026-11-26 host', '2027 2027-11-15 host', '2028 2028-11-20 host']);
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2029-11-19', replacesDate: '2028-11-20' });
    expect(years(db, c.id)).toEqual(['2026 2026-11-26 host', '2027 2027-11-15 host', '2029 2029-11-19 host']);
  });

  it('keeps who is celebrated and who joins in (slice 6.1) when its host gives a year\'s date', async () => {
    const { db, send } = await start();
    const made = await send('alex', 'POST', '/celebrations', { name: 'Lantern walk', date: '2026-12-20', poster: 'gold', recurrence: 'movable', people: ['p_alex', 'p_sam', 'p_robin'], joins: ['p_robin'] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const id = (made.body as { id: string }).id;
    expect(made.body).toMatchObject({ recurrence: 'movable', celebrated: ['p_alex', 'p_sam'] });
    const next = await send('alex', 'PATCH', `/celebrations/${id}`, { date: '2027-12-09' });
    expect(next.body).toMatchObject({ celebrated: ['p_alex', 'p_sam'], dateNeeded: false });
    expect(years(db, id)).toEqual(['2026 2026-12-20 host', '2027 2027-12-09 host']);
    // and changing who joins in leaves its years alone
    expect(((await send('alex', 'PATCH', `/celebrations/${id}`, { joins: [] })).body as { celebrated: string[] }).celebrated.sort()).toEqual(['p_alex', 'p_robin', 'p_sam']);
    expect(years(db, id)).toEqual(['2026 2026-12-20 host', '2027 2027-12-09 host']);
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

  it('keeps a past draw past when its first date moves on, a year later or by becoming movable (review of 6.2a)', async () => {
    for (const patch of [{ recurrence: 'movable', date: '2027-03-28' }, { date: '2027-04-05' }, { recurrence: 'movable' }]) {
      const { db, send } = await start();
      const four = ['p_alex', 'p_sam', 'p_robin', 'p_mia'];
      const made = await send('alex', 'POST', '/celebrations', { name: 'Spring day', date: '2025-04-20', poster: 'gold', recurrence: 'yearly', people: four });
      const id = made.body.id as string;
      const NOW = '2026-01-01T00:00:00.000Z';
      db.insert(t.draw).values({ id: 'd_past', celebrationId: id, year: 2026, rulesVersion: 1, kidsDraw: 1, createdBy: 'p_alex', createdAt: NOW, updatedAt: NOW,
        drawnAt: NOW, occasionOn: '2026-04-20', revealOn: '2026-04-22' }).run();
      for (const p of four) db.insert(t.drawParticipant).values({ id: `dpp_${p}`, drawId: 'd_past', kind: 'person', personId: p, createdAt: NOW }).run();
      const d = () => db.select().from(t.draw).where(eq(t.draw.id, 'd_past')).get()!;
      expect((await send('alex', 'PATCH', `/celebrations/${id}`, patch)).status).toBe(200);
      if (patch.recurrence) {
        // and back to yearly from its next date, then movable again: its years dropped, the draw keeps its day
        expect((await send('alex', 'PATCH', `/celebrations/${id}`, { recurrence: 'yearly', date: '2027-03-28' })).status).toBe(200);
        expect((await send('alex', 'PATCH', `/celebrations/${id}`, { recurrence: 'movable', date: '2027-03-28' })).status).toBe(200);
      }
      expect(isRevealed(getCelebration(db, id)!, d(), '2026-11-26'), JSON.stringify(patch)).toBe(true);
      expect(db.select().from(t.audit).all().filter((a) => a.action === 'draw_moved')).toHaveLength(0);
      const next = await send('alex', 'POST', `/celebrations/${id}/draw`, { people: four, kidsDraw: true });
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      const page = (await send('alex', 'GET', `/celebrations/${id}`)).body;
      expect(page.draw ?? page.celebration?.draw).toMatchObject({ year: 2027, drawn: false });
      await built!.app.close(); built = undefined;
    }
  });

  it('becomes a one-off only on a day to come: a page from before 6.2a renaming it sends its past first date (review of 6.2a)', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Holi', '2026-03-03');
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-03-22' });
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { name: 'Holi!', date: '2026-03-03', recurrence: 'none' })).body).toEqual(refusal('movable_page_old'));
    expect(years(db, c.id)).toEqual(['2026 2026-03-03 host', '2027 2027-03-22 host']);
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { recurrence: 'none' })).body).toEqual(refusal('movable_once_past'));
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2026-11-01', recurrence: 'none' })).body).toEqual(refusal('movable_once_past'));
    const once = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-03-22', recurrence: 'none' });
    expect(once.body).toMatchObject({ recurrence: 'none', date: '2027-03-22' });
    expect(years(db, c.id)).toEqual([]);
  });

  it('stays movable when a page from before 6.2a renames it with its first date still to come (review of 6.2a, 1)', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Lantern walk', '2026-12-20');
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-12-09' });
    // what the old form sends: every field, "Every year" unticked since it is not `yearly`, and the first date
    const old = { name: 'Lantern walk!', date: '2026-12-20', place: null, poster: 'gold', recurrence: 'none', people: ['p_alex', 'p_sam', 'p_robin'], timeZone: null };
    const r = await send('alex', 'PATCH', `/celebrations/${c.id}`, old);
    expect([r.status, r.body]).toEqual([409, refusal('movable_page_old')]);
    expect(getCelebration(db, c.id)).toMatchObject({ name: 'Lantern walk', recurrence: 'movable' });
    expect(years(db, c.id)).toEqual(['2026 2026-12-20 host', '2027 2027-12-09 host']);
    // the form of 6.2a makes it a one-off on its first date by leaving that date out, or on another day to come
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { ...old, date: undefined })).body).toMatchObject({ name: 'Lantern walk!', recurrence: 'none', date: '2026-12-20' });
    expect(years(db, c.id)).toEqual([]);
  });

  it('keeps a gift for it hidden, and asks nothing, while its next date is not given (review of 6.2a)', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Holi', '2026-03-03', ['p_alex', 'p_sam']);
    const NOW = '2026-11-26T00:00:00.000Z';
    for (const w of ['w_colours', 'w_kite']) {
      db.insert(t.wish).values({ id: w, personId: 'p_sam', name: w, state: 'listed', position: 5, addedBy: 'p_sam', createdAt: NOW, updatedAt: NOW, celebrationId: c.id, wasSuggestion: 0 }).run();
      expect((await send('alex', 'PUT', `/wishes/${w}/claim`, { quantity: 1 })).status).toBe(200);
    }
    const claim = (w: string) => db.select().from(t.claim).where(eq(t.claim.wishId, w)).get()!;
    const wish = (w: string) => db.select().from(t.wish).where(eq(t.wish.id, w)).get()!;
    // not "Still giving it?" the next morning about last March's
    expect(askOf(wish('w_colours'), claim('w_colours'), calendarOf(db), '2026-11-27', 'UTC')).toBeNull();
    // given now: for the same day next year, so hidden from Sam until then
    expect((await send('alex', 'PATCH', '/wishes/w_colours/claim', { state: 'given' })).status).toBe(200);
    // its likely date is not kept with it: a guess (review of 6.2a, 2)
    expect(claim('w_colours')).toMatchObject({ state: 'given', occasionOn: null });
    expect(revealed(db, '2026-11-27', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(false);
    // its date given (later): the gift waits for it; the other claim is asked about after it
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-03-14' });
    expect(revealed(db, '2027-03-14', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(false);
    expect(revealed(db, '2027-03-15', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(true);
    expect(askOf(wish('w_kite'), claim('w_kite'), calendarOf(db), '2027-03-14', 'UTC')).toBeNull();
    expect(askOf(wish('w_kite'), claim('w_kite'), calendarOf(db), '2027-03-15', 'UTC')).toMatchObject({ kind: 'still_giving', on: '2027-03-14' });
  });

  it('gives a gift for it to its person after its real date when that comes earlier than the likely one (review of 6.2a, 2)', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Holi', '2026-03-03', ['p_alex', 'p_sam']);
    const NOW = '2026-11-26T00:00:00.000Z';
    db.insert(t.wish).values({ id: 'w_colours', personId: 'p_sam', name: 'Colours', state: 'listed', position: 5, addedBy: 'p_sam', createdAt: NOW, updatedAt: NOW, celebrationId: c.id, wasSuggestion: 0 }).run();
    expect((await send('alex', 'PUT', '/wishes/w_colours/claim', { quantity: 1 })).status).toBe(200);
    expect((await send('alex', 'PATCH', '/wishes/w_colours/claim', { state: 'given' })).status).toBe(200);
    // hidden until its likely date while the real one is missing
    expect(revealed(db, '2027-02-21', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(false);
    // its host gives a date before it: Sam has it from the day after that date, not twelve days later
    await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-02-20' });
    expect(revealed(db, '2027-02-20', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(false);
    expect(revealed(db, '2027-02-21', 'UTC').over.some((o) => o.wishId === 'w_colours')).toBe(true);
  });

  it('ends a share link a week after its date, and not after a date missing (review of 6.2a)', async () => {
    const { db, send } = await start();
    const missing = await add(send, 'Holi', '2026-03-03', ['p_sam']);
    expect(usualEnd(db, 'p_sam', '2026-11-26').celebration?.id).not.toBe(missing.id);
    const soon = await add(send, 'Lantern walk', '2026-12-05', ['p_sam']);
    expect(usualEnd(db, 'p_sam', '2026-11-26')).toMatchObject({ day: '2026-12-12', celebration: { id: soon.id } });
    await send('alex', 'PATCH', `/celebrations/${soon.id}`, { date: '2026-12-03' });
    expect(usualEnd(db, 'p_sam', '2026-11-26')).toMatchObject({ day: '2026-12-10', celebration: { id: soon.id } });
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

  it('to the admins when its host is now a kid (review of 6.2a)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-02') });
    const db = household();
    const { send } = await start(db);
    const made = await send('sam', 'POST', '/celebrations', { name: 'Holi', date: '2026-03-03', poster: 'gold', recurrence: 'movable', people: ['p_alex', 'p_sam'] });
    expect(made.status).toBe(201);
    db.update(t.person).set({ role: 'kid' }).where(eq(t.person.id, 'p_sam')).run();
    const told = morning(db, standalone(), at('2027-01-02'));
    expect(told).toContain('p_alex');
    expect(told).not.toContain('p_sam');
    expect(await kinds(send, 'alex')).toMatchObject([{ celebration: { id: made.body.id } }]);
  });
});
