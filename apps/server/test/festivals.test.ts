// Festivals (slice 6.2b, ADR 0019): a movable celebration that follows a festival takes the date of each year its host
// gives none from the festival's computed rule or the shipped table, fixed once it is near or drawn for; past the
// table's end its host is asked as before. A yearly one there was before, whose name and date match a festival, is
// offered to its host once ("This looks like Easter. Let the date move?") and never converted by itself.
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { askDateOn, dateIn, dateNeeded, looksLikeFestival, nextDate, sourceIn, type Dated } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refusal } from '../src/errors';
import { morning } from '../src/jobs/morning';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone } from './helpers';

describe('a festival\'s dates through the one function', () => {
  const easter: Dated = { date: '2026-04-05', recurrence: 'movable', years: { 2026: '2026-04-05' }, festival: 'easter' };

  it('gives each year its host gave none the festival\'s date, and a date given always wins', () => {
    expect([2025, 2026, 2027, 2028].map((y) => dateIn(easter, y))).toEqual([null, '2026-04-05', '2027-03-28', '2028-04-16']);
    expect(nextDate(easter, '2026-11-26')).toBe('2027-03-28');
    expect(dateNeeded(easter, '2026-11-26')).toBe(false);
    expect(askDateOn(easter, '2027-03-29')).toBeNull();
    const given = { ...easter, years: { ...easter.years, 2027: '2027-04-04' }, sources: { 2026: 'host', 2027: 'host' } as const };
    expect(dateIn(given, 2027)).toBe('2027-04-04');
    expect([2026, 2027, 2028].map((y) => sourceIn(given, y))).toEqual(['host', 'host', 'rule']);
    // a festival this release does not know gives none: its host is asked, as before
    expect(dateNeeded({ ...easter, festival: 'carnival_basel' }, '2026-11-26')).toBe(true);
    // a yearly one has no source: its date is its own
    expect(sourceIn({ date: '2024-12-24', recurrence: 'yearly', festival: 'easter' }, 2027)).toBeNull();
  });

  it('past the shipped table\'s end, reads as past from its last table date and asks its host', () => {
    const diwali: Dated = { date: '2026-11-08', recurrence: 'movable', years: { 2026: '2026-11-08' }, festival: 'diwali' };
    expect([2027, 2031, 2032].map((y) => dateIn(diwali, y))).toEqual(['2027-10-29', '2031-11-14', null]);
    expect(sourceIn(diwali, 2031)).toBe('table');
    expect(nextDate(diwali, '2031-11-20')).toBe('2031-11-14');
    expect(dateNeeded(diwali, '2031-11-20')).toBe(true);
    // 14 November 2032, less 60 days
    expect(askDateOn(diwali, '2031-11-20')).toBe('2032-09-15');
  });

  it('looks like a festival for a yearly one whose name and date match it in a year since its first', () => {
    const easterYearly = { name: 'Easter', date: '2026-04-05', recurrence: 'yearly' as const, birthdayOf: null };
    expect(looksLikeFestival(easterYearly, '2026-11-26')).toBe('easter');
    // named so, on another day: no (12 April 2026 is Orthodox Easter, which "Easter" may mean too)
    expect(looksLikeFestival({ ...easterYearly, date: '2026-04-19' }, '2026-11-26')).toBeNull();
    expect(looksLikeFestival({ ...easterYearly, date: '2026-04-12' }, '2026-11-26')).toBe('orthodox_easter');
    // the right day, another name; a birthday; a movable one already
    expect(looksLikeFestival({ ...easterYearly, name: 'Spring lunch' }, '2026-11-26')).toBeNull();
    expect(looksLikeFestival({ ...easterYearly, birthdayOf: 'p_sam' }, '2026-11-26')).toBeNull();
    expect(looksLikeFestival({ ...easterYearly, recurrence: 'movable' as const }, '2026-11-26')).toBeNull();
    // a first date moved to this year's festival: its first year did not match, this one does
    expect(looksLikeFestival({ name: 'Fête des mères', date: '2025-05-31', recurrence: 'yearly', birthdayOf: null }, '2026-11-26')).toBe('mothers_day_fr');
    // its first year counts whenever it is (review of 6.2b): added ahead for next Easter or Diwali, or long ago
    expect(looksLikeFestival({ ...easterYearly, date: '2027-03-28' }, '2026-12-30')).toBe('easter');
    expect(looksLikeFestival({ name: 'Diwali', date: '2027-10-29', recurrence: 'yearly', birthdayOf: null }, '2026-12-30')).toBe('diwali');
    expect(looksLikeFestival({ ...easterYearly, date: '2008-03-23' }, '2026-12-30')).toBe('easter');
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
const people = ['p_alex', 'p_sam', 'p_robin'];
const add = async (send: Send, name: string, date: string, festival: string | null, recurrence = 'movable', on = people) => {
  const r = await send('alex', 'POST', '/celebrations', { name, date, poster: 'gold', recurrence, people: on, festival });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string };
};
const years = (db: Db, id: string) => db.select().from(t.celebrationDate).where(eq(t.celebrationDate.celebrationId, id)).all()
  .map((d) => `${d.year} ${d.date} ${d.source}`).sort();
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);

describe('a celebration that follows a festival', () => {
  it('is made with its festival and comes next on its festival\'s date, which Keepsake works out', async () => {
    const { db, send } = await start();
    const c = await add(send, 'Easter', '2026-04-05', 'easter');
    expect(c).toMatchObject({ recurrence: 'movable', festival: 'easter', date: '2026-04-05', nextDate: '2027-03-28', upcoming: true, dateNeeded: false, dateSource: 'rule', festivalOffer: null });
    expect(years(db, c.id)).toEqual(['2026 2026-04-05 host']);
    // its host gives one year's date: that year's is theirs
    const given = await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-04-04', replacesDate: '2027-03-28' });
    expect(given.body).toMatchObject({ nextDate: '2027-04-04', dateSource: 'host' });
    expect(years(db, c.id)).toEqual(['2026 2026-04-05 host', '2027 2027-04-04 host']);
  });

  it('takes only a festival Keepsake knows, and keeps one only while it is movable', async () => {
    const { db, send } = await start();
    expect((await send('alex', 'POST', '/celebrations', { name: 'Fasnacht', date: '2027-02-08', poster: 'gold', recurrence: 'movable', people, festival: 'carnival' })).body).toEqual(refusal('festival_unknown'));
    expect((await send('alex', 'POST', '/celebrations', { name: 'Fasnacht', date: '2027-02-08', poster: 'gold', recurrence: 'movable', people, festival: 12 })).status).toBe(400);
    const yearly = await add(send, 'Easter lunch', '2027-03-28', 'easter', 'yearly');
    expect(yearly).toMatchObject({ recurrence: 'yearly', festival: null });
    const c = await add(send, 'Easter', '2026-04-05', 'easter');
    // made yearly, its festival goes; movable again with none, its host gives every date
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { recurrence: 'yearly' })).body).toMatchObject({ recurrence: 'yearly', festival: null });
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, c.id)).get()!.festival).toBeNull();
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { recurrence: 'movable' })).body).toMatchObject({ festival: null, dateNeeded: true });
    // and a festival given back, its dates come again
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'easter' })).body).toMatchObject({ festival: 'easter', nextDate: '2027-03-28', dateNeeded: false });
  });

  it('is never asked for a date its festival gives, and is asked past the table\'s end', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-08-30') });
    const db = household();
    const { send } = await start(db);
    await add(send, 'Diwali', '2026-11-08', 'diwali');
    // 29 October 2027 less 60 days is 30 August: nothing to ask, the table has it
    expect(morning(db, standalone(), at('2027-08-30'))).not.toContain('p_alex');
    const lastTable = await add(send, 'Diwali at home', '2031-11-14', 'diwali');
    vi.setSystemTime(at('2032-09-15'));
    expect(morning(db, standalone(), at('2032-09-15'))).toContain('p_alex');
    const notices = (await send('alex', 'GET', '/notices')).body.notices as { kind: string; celebration: { id: string } | null }[];
    expect(notices.filter((n) => n.kind === 'date_needed').map((n) => n.celebration!.id)).toContain(lastTable.id);
  });

  it('has its computed date fixed once it is within 60 days, with the source it had', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-01-27') });
    const db = household();
    const { send } = await start(db);
    const e = await add(send, 'Easter', '2026-04-05', 'easter');
    const d = await add(send, 'Diwali', '2026-11-08', 'diwali');
    // 28 March 2027 is 60 days on from 27 January; 29 October is not near yet
    morning(db, standalone(), at('2027-01-26'));
    expect(years(db, e.id)).toEqual(['2026 2026-04-05 host']);
    morning(db, standalone(), at('2027-01-27'));
    expect(years(db, e.id)).toEqual(['2026 2026-04-05 host', '2027 2027-03-28 rule']);
    expect(years(db, d.id)).toEqual(['2026 2026-11-08 host']);
    vi.setSystemTime(at('2027-08-30'));
    morning(db, standalone(), at('2027-08-30'));
    expect(years(db, d.id)).toEqual(['2026 2026-11-08 host', '2027 2027-10-29 table']);
    // fixed, it reads as its festival's still
    expect((await send('alex', 'GET', `/celebrations/${d.id}`)).body.celebration).toMatchObject({ nextDate: '2027-10-29', dateSource: 'table' });
  });

  it('has the year of its draw fixed, whenever that is', async () => {
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Diwali', '2026-11-08', 'diwali');
    const drawn = await send('alex', 'POST', `/celebrations/${c.id}/draw`, { people });
    expect(drawn.status, JSON.stringify(drawn.body)).toBeLessThan(300);
    morning(db, standalone(), at('2026-11-26'));
    expect(years(db, c.id)).toEqual(['2026 2026-11-08 host', '2027 2027-10-29 table']);
  });

  it('given another festival, drops the dates its last one fixed that are to come, and keeps its host\'s and those that came', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-04-01') });
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Mother’s Day', '2026-05-10', 'mothers_day');
    db.insert(t.celebrationDate).values([
      { celebrationId: c.id, year: 2027, date: '2027-05-09', source: 'rule' },
      { celebrationId: c.id, year: 2028, date: '2028-05-14', source: 'host' },
    ]).run();
    const r = await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'mothers_day_fr' });
    expect(r.body).toMatchObject({ festival: 'mothers_day_fr', nextDate: '2027-05-30', dateSource: 'rule' });
    expect(years(db, c.id)).toEqual(['2026 2026-05-10 host', '2028 2028-05-14 host']);
  });

  it('given another festival, keeps the day plans and the day moved for of the years whose date stays (review of 6.2b)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-11-26') });
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Easter', '2026-04-05', 'easter');
    // 2027: its host's own date; 2028 is Easter's (16 April), which Orthodox Easter is too
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { date: '2027-04-04', replacesDate: '2027-03-28' })).status).toBe(200);
    const ask = await send('alex', 'POST', `/celebrations/${c.id}/day`, { options: [{ date: '2027-04-03' }, { date: '2027-04-04' }] });
    expect(ask.status, JSON.stringify(ask.body)).toBeLessThan(300);
    const plans = () => db.select().from(t.dayPlan).where(eq(t.dayPlan.celebrationId, c.id)).all().length;
    expect(plans()).toBe(1);
    const r = await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'orthodox_easter' });
    expect(r.body).toMatchObject({ festival: 'orthodox_easter', nextDate: '2027-04-04', dateSource: 'host' });
    expect(plans()).toBe(1);
    // a year whose date the change moves loses what was planned for it: Easter's 28 March 2027 to Orthodox Easter's 2 May
    const other = await add(send, 'Easter brunch', '2026-04-05', 'easter');
    expect((await send('alex', 'POST', `/celebrations/${other.id}/day`, { options: [{ date: '2027-03-27' }, { date: '2027-03-28' }] })).status).toBeLessThan(300);
    const otherPlans = () => db.select().from(t.dayPlan).where(eq(t.dayPlan.celebrationId, other.id)).all().length;
    expect(otherPlans()).toBe(1);
    expect((await send('alex', 'PATCH', `/celebrations/${other.id}`, { festival: 'orthodox_easter' })).body).toMatchObject({ nextDate: '2027-05-02' });
    expect(otherPlans()).toBe(0);
    expect(plans()).toBe(1);
  });

  it('keeps a date sent that its festival gives already as its festival\'s, never its host\'s (review of 6.2b)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-11-26') });
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Easter', '2026-04-05', 'easter');
    // an older page sends back the date it shows on any change
    const r = await send('alex', 'PATCH', `/celebrations/${c.id}`, { name: 'Easter at the lake', date: '2027-03-28' });
    expect(r.body).toMatchObject({ name: 'Easter at the lake', nextDate: '2027-03-28', dateSource: 'rule' });
    expect(years(db, c.id)).toEqual(['2026 2026-04-05 host']);
    // with no festival yet and none for next time, the one picked fills in its date: still the festival's
    const lights = await add(send, 'Lights', '2026-11-08', null);
    const picked = await send('alex', 'PATCH', `/celebrations/${lights.id}`, { festival: 'diwali', date: '2027-10-29' });
    expect(picked.body).toMatchObject({ festival: 'diwali', nextDate: '2027-10-29', dateSource: 'table' });
    expect(years(db, lights.id)).toEqual(['2026 2026-11-08 host']);
    // another date for that year is its host's
    expect((await send('alex', 'PATCH', `/celebrations/${lights.id}`, { date: '2027-10-30', replacesDate: '2027-10-29' })).body).toMatchObject({ dateSource: 'host' });
  });

  it('keeps a festival it has that this release does not know, on any other change (review of 6.2b)', async () => {
    const db = household();
    const { send } = await start(db);
    const c = await add(send, 'Fasnacht', '2026-02-23', null);
    db.update(t.celebration).set({ festival: 'carnival_basel' }).where(eq(t.celebration.id, c.id)).run();
    const r = await send('alex', 'PATCH', `/celebrations/${c.id}`, { name: 'Fasnacht in town' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, c.id)).get()!.festival).toBe('carnival_basel');
    // one sent is checked still
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'carnival_lucerne' })).body).toEqual(refusal('festival_unknown'));
  });

  it('given another festival with a drawn draw, its day only moves later', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-04-01') });
    const db = household();
    const { send } = await start(db);
    const four = [...people, 'p_mia'];
    const c = await add(send, 'Mother’s Day', '2026-05-31', 'mothers_day_fr', 'movable', four);
    const draw = await send('alex', 'POST', `/celebrations/${c.id}/draw`, { people: four, kidsDraw: true });
    expect(draw.status, JSON.stringify(draw.body)).toBeLessThan(300);
    const run = await send('alex', 'POST', `/celebrations/${c.id}/draw/run`);
    expect(run.status, JSON.stringify(run.body)).toBeLessThan(300);
    // France's last Sunday of May (30 May) to the second Sunday (9 May): earlier, refused
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'mothers_day' })).body).toEqual(refusal('drawn_celebration_later_only'));
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'fathers_day' })).status).toBe(200);
  });
});

describe('a yearly celebration that looks like a festival', () => {
  const kinds = async (send: Send, who: string) => ((await send(who, 'GET', '/notices')).body.notices as { kind: string; celebration: { id: string } | null }[])
    .filter((n) => n.kind === 'festival_offer');
  /** A yearly one as it was when 6.2b came: due to be checked once (migration 0037). */
  const before = async (send: Send, db: Db, name: string, date: string) => {
    const c = await add(send, name, date, null, 'yearly');
    db.update(t.celebration).set({ festivalOffer: 'due' }).where(eq(t.celebration.id, c.id)).run();
    return c;
  };

  it('is offered to its host once, and never converted by itself', async () => {
    const db = household();
    const { send } = await start(db);
    const easter = await before(send, db, 'Easter', '2026-04-05');
    const lunch = await before(send, db, 'Easter lunch', '2026-04-19');
    const made = await add(send, 'Easter', '2026-04-05', null, 'yearly');
    expect(morning(db, standalone(), at('2026-11-26'))).toContain('p_alex');
    expect(await kinds(send, 'alex')).toMatchObject([{ celebration: { id: easter.id, name: 'Easter' } }]);
    expect(await kinds(send, 'sam')).toEqual([]);
    const row = (id: string) => db.select().from(t.celebration).where(eq(t.celebration.id, id)).get()!;
    expect([row(easter.id).festivalOffer, row(lunch.id).festivalOffer, row(made.id).festivalOffer]).toEqual(['asked', null, null]);
    expect(row(easter.id)).toMatchObject({ recurrence: 'yearly', festival: null });
    // whoever may change it reads the offer; nobody else
    expect((await send('alex', 'GET', `/celebrations/${easter.id}`)).body.celebration).toMatchObject({ festivalOffer: 'easter', recurrence: 'yearly' });
    expect((await send('sam', 'GET', `/celebrations/${easter.id}`)).body.celebration).toMatchObject({ festivalOffer: null });
    // the next batch tells nothing again
    expect(morning(db, standalone(), at('2026-11-27'))).not.toContain('p_alex');
  });

  it('lets its date move when its host says so, and is not asked again', async () => {
    const db = household();
    const { send } = await start(db);
    const easter = await before(send, db, 'Easter', '2026-04-05');
    morning(db, standalone(), at('2026-11-26'));
    const moved = await send('alex', 'PATCH', `/celebrations/${easter.id}`, { recurrence: 'movable', festival: 'easter' });
    expect(moved.body).toMatchObject({ recurrence: 'movable', festival: 'easter', date: '2026-04-05', nextDate: '2027-03-28', festivalOffer: null });
    expect(years(db, easter.id)).toEqual(['2026 2026-04-05 host']);
    expect(await kinds(send, 'alex')).toEqual([]);
    // made yearly again, it is never asked again
    expect((await send('alex', 'PATCH', `/celebrations/${easter.id}`, { recurrence: 'yearly' })).body).toMatchObject({ festivalOffer: null });
  });

  it('keeps its date when its host says so, and is not asked again', async () => {
    const db = household();
    const { send } = await start(db);
    const easter = await before(send, db, 'Easter', '2026-04-05');
    morning(db, standalone(), at('2026-11-26'));
    expect((await send('sam', 'DELETE', `/celebrations/${easter.id}/festival-offer`)).status).toBe(403);
    const kept = await send('alex', 'DELETE', `/celebrations/${easter.id}/festival-offer`);
    expect(kept.status).toBe(200);
    expect(kept.body).toMatchObject({ recurrence: 'yearly', festivalOffer: null });
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, easter.id)).get()!.festivalOffer).toBe('kept');
    expect(await kinds(send, 'alex')).toEqual([]);
  });

  it('is offered when it was added ahead, its first date still to come (review of 6.2b)', async () => {
    const db = household();
    const { send } = await start(db);
    const easter = await before(send, db, 'Easter', '2027-03-28');
    expect(morning(db, standalone(), at('2026-11-26'))).toContain('p_alex');
    expect(db.select().from(t.celebration).where(eq(t.celebration.id, easter.id)).get()!.festivalOffer).toBe('asked');
    expect((await send('alex', 'GET', `/celebrations/${easter.id}`)).body.celebration).toMatchObject({ festivalOffer: 'easter' });
  });

  it('goes to the admins when it has no host, and is not offered once renamed', async () => {
    const db = household();
    const { send } = await start(db);
    const easter = await before(send, db, 'Pâques', '2026-04-05');
    db.update(t.celebration).set({ hostId: null }).where(eq(t.celebration.id, easter.id)).run();
    expect(morning(db, standalone(), at('2026-11-26'))).toContain('p_alex');
    expect((await send('alex', 'GET', `/celebrations/${easter.id}`)).body.celebration).toMatchObject({ festivalOffer: 'easter' });
    await send('alex', 'PATCH', `/celebrations/${easter.id}`, { name: 'Spring lunch' });
    expect((await send('alex', 'GET', `/celebrations/${easter.id}`)).body.celebration).toMatchObject({ festivalOffer: null });
    expect(await kinds(send, 'alex')).toEqual([]);
  });
});
