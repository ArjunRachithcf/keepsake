// Public holiday calendars (slice 6.2c, ADR 0019): a movable celebration that follows a festival takes each year's
// date, in the owner's order, from its host's own entry, the public calendar (the server's country first, then those
// the admins add), the computed rule, the shipped table, then its host. A calendar's date that disagrees with a computed
// one wins until the date is fixed (within 60 days, or drawn for). With calendars or egress off nothing is asked and
// nothing a calendar gave is used.
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refusal } from '../src/errors';
import { parseCalendar, refreshHolidays, REFRESH_DAYS, RETRY_MS } from '../src/jobs/holidays';
import { morning } from '../src/jobs/morning';
import { EgressError, type Egress } from '../src/net/egress';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone } from './helpers';

/** A calendar as Google writes one: CRLF, folded lines, escapes, an observance's description. */
function ics(events: [string, string][], extra = ''): string {
  const lines = ['BEGIN:VCALENDAR', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Holidays'];
  events.forEach(([date, name], i) => {
    const d = date.replaceAll('-', '');
    lines.push('BEGIN:VEVENT', `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${d}`, 'DTSTAMP:20261230T085444Z', `UID:${d}_${i}@google.com`, 'CLASS:PUBLIC',
      'DESCRIPTION:Observance\\nTo hide observances\\, go to Google Calendar Setting', ' s > Holidays', 'STATUS:CONFIRMED', `SUMMARY:${name}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  });
  return `${lines.join('\r\n')}\r\n${extra}END:VCALENDAR\r\n`;
}

describe('a calendar read', () => {
  it('lists its all-day events by day and name: lines unfolded, escapes read, cancelled and repeating ones left out', () => {
    const body = ics([['2027-05-09', 'Mother’s Day'], ['2027-03-28', 'Easter Sunday']],
      'BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270101\r\nSUMMARY:New Year\\, again\r\nRRULE:FREQ=YEARLY\r\nEND:VEVENT\r\n'
      + 'BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270106\r\nSUMMARY:Epiphany\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\n'
      + 'BEGIN:VEVENT\r\nDTSTART:20271224T000000Z\r\nSUMMARY:Christmas Eve\\; a long\r\n  name\r\nEND:VEVENT\r\n'
      + 'BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270230\r\nSUMMARY:Not a day\r\nEND:VEVENT\r\n'
      + 'BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270707\r\nEND:VEVENT\r\n');
    expect(parseCalendar(Buffer.from(body))).toEqual([
      { date: '2027-05-09', name: 'Mother’s Day' }, { date: '2027-03-28', name: 'Easter Sunday' }, { date: '2027-12-24', name: 'Christmas Eve; a long name' },
    ]);
    // LF only, and a byte-order mark
    expect(parseCalendar(`\uFEFF${ics([['2027-03-28', 'Easter Sunday']]).replaceAll('\r\n', '\n')}`)).toEqual([{ date: '2027-03-28', name: 'Easter Sunday' }]);
  });

  it('is no calendar when it is not one, or not whole', () => {
    for (const body of ['', '<html><title>Sign in</title></html>', '{"items":[]}', ics([['2027-03-28', 'Easter Sunday']]).replace('END:VCALENDAR\r\n', '')]) {
      expect(parseCalendar(body), body.slice(0, 20)).toBeNull();
    }
    expect(parseCalendar(ics([]))).toEqual([]);
  });
});

describe('the settings', () => {
  const base = { KEEPSAKE_MODE: 'standalone', KEEPSAKE_DATA_DIR: '/nonexistent', KEEPSAKE_SEALING_KEY: 'x'.repeat(44) };
  it('KEEPSAKE_COUNTRY: a country with a public calendar, any case; KEEPSAKE_HOLIDAYS on or off, off with egress off', () => {
    expect(loadConfig(base)).toMatchObject({ country: null, holidays: true });
    expect(loadConfig({ ...base, KEEPSAKE_COUNTRY: 'is' }).country).toBe('IS');
    expect(loadConfig({ ...base, KEEPSAKE_COUNTRY: ' SG ', KEEPSAKE_HOLIDAYS: '' }).country).toBe('SG');
    for (const bad of ['XX', 'UK', 'Iceland', 'I', 'ISL']) expect(() => loadConfig({ ...base, KEEPSAKE_COUNTRY: bad }), bad).toThrow(/KEEPSAKE_COUNTRY/);
    expect(loadConfig({ ...base, KEEPSAKE_HOLIDAYS: 'off' }).holidays).toBe(false);
    expect(loadConfig({ ...base, KEEPSAKE_EGRESS: 'off', KEEPSAKE_HOLIDAYS: 'on' }).holidays).toBe(false);
    expect(() => loadConfig({ ...base, KEEPSAKE_HOLIDAYS: 'yes' })).toThrow(/KEEPSAKE_HOLIDAYS must be on or off/);
  });
});

// The pinned clock says 26 November 2026 (UTC). Alex is an admin, Sam an adult.
// Iceland's calendar is the server's (KEEPSAKE_COUNTRY), Singapore's and France's are added; Deepavali is a day after
// the shipped table's 29 October 2027 in Singapore's.
const IS = ics([
  ['2027-03-26', 'Good Friday'], ['2027-03-28', 'Easter Sunday'], ['2027-05-09', 'Mother’s Day'],
  ['2027-05-16', 'Whit Sunday'], ['2027-06-17', 'Icelandic National Day'], ['2028-04-16', 'Easter Sunday'],
]);
const SG = ics([['2027-10-30', 'Deepavali'], ['2027-02-06', 'Chinese New Year'], ['2027-05-09', 'Mother\'s Day'], ['2027-03-26', 'Good Friday']]);
const FR = ics([['2027-05-30', 'Mother\'s Day'], ['2028-05-28', 'Mother\'s Day']]);
const CALENDARS: Record<string, string> = { is: IS, singapore: SG, french: FR };

let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; vi.useRealTimers(); });
/** A fake egress client: each country's calendar by its id in the address, or the error a test sets for it. */
function calendars(answers: Record<string, string | EgressError> = CALENDARS) {
  const asked: string[] = [];
  const egress: Egress = {
    request: async (url, rules, want) => {
      asked.push(url);
      expect([rules.name, rules.hosts, want]).toEqual(['calendar', ['calendar.google.com'], 'calendar']);
      const id = /\/ical\/en\.([a-z_]+)%23holiday%40group\.v\.calendar\.google\.com\/public\/basic\.ics$/.exec(url)?.[1] ?? '';
      const a = answers[id];
      if (a instanceof EgressError) throw a;
      if (a === undefined) throw new EgressError('status', 'not found', 500);
      return { status: 200, type: 'text/calendar', body: Buffer.from(a), url };
    },
  };
  return { asked, egress };
}
async function start(env: NodeJS.ProcessEnv = { KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'IS' }, db = household(), egress = calendars().egress) {
  await built?.app.close();
  built = await buildApp(standalone(env), db, { webauthn: fakeWebAuthn(), egress });
  const b = built;
  const send = async (who: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: object) => {
    const r = await b.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, `p_${who}`), origin: ORIGIN } });
    return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.body };
  };
  return { db, send, built: b };
}
type Send = Awaited<ReturnType<typeof start>>['send'];
const people = ['p_alex', 'p_sam'];
const add = async (send: Send, name: string, date: string, festival: string | null) => {
  const r = await send('alex', 'POST', '/celebrations', { name, date, poster: 'gold', recurrence: 'movable', people, festival });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string };
};
const get = async (send: Send, id: string) => (await send('alex', 'GET', `/celebrations/${id}`)).body.celebration as Record<string, unknown>;
const fixed = (db: Db, id: string) => db.select().from(t.celebrationDate).where(eq(t.celebrationDate.celebrationId, id)).all()
  .map((d) => `${d.year} ${d.date} ${d.source} ${d.country ?? '-'}${d.fetchedAt ? ' fetched' : ''}`).sort();
const feeds = (db: Db) => db.select().from(t.holidayFeed).orderBy(t.holidayFeed.rank).all().map((f) => `${f.country}${f.fetchedAt ? ' fetched' : ''}${f.triedAt ? ' tried' : ''}`);
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);

describe('the calendars asked for', () => {
  it('are the server\'s country\'s and the admins\', each about once a month, by the address that names the country only', async () => {
    const { asked, egress } = calendars();
    const { db, send, built: b } = await start(undefined, household(), egress);
    expect(feeds(db)).toEqual(['IS']);
    expect((await send('alex', 'PATCH', '/household', { holidayCountries: ['SG', 'IS', 'FR', 'SG'] })).body.holidays).toEqual({ on: true, country: 'IS', countries: ['SG', 'FR'] });
    expect(feeds(db)).toEqual(['IS', 'SG', 'FR']);
    const now = new Date();
    expect((await b.holidays(now)).map((r) => [r.country, r.ok])).toEqual([['IS', true], ['SG', true], ['FR', true]]);
    expect(asked).toEqual(['is', 'singapore', 'french'].map((id) => `https://calendar.google.com/calendar/ical/en.${id}%23holiday%40group.v.calendar.google.com/public/basic.ics`));
    expect(feeds(db)).toEqual(['IS fetched tried', 'SG fetched tried', 'FR fetched tried']);
    // only the festivals Keepsake knows are kept
    expect(db.select().from(t.holidayDate).where(eq(t.holidayDate.country, 'IS')).all().map((d) => `${d.festival} ${d.date}`).sort())
      .toEqual(['easter 2027-03-28', 'easter 2028-04-16', 'good_friday 2027-03-26', 'mothers_day 2027-05-09', 'pentecost 2027-05-16']);
    // not again within the month; again once it is a month old
    expect(await b.holidays(new Date(now.getTime() + (REFRESH_DAYS - 1) * 86_400_000))).toEqual([]);
    expect((await b.holidays(new Date(now.getTime() + REFRESH_DAYS * 86_400_000))).length).toBe(3);
    expect(asked.length).toBe(6);
  });

  it('keep what a calendar gave when the next does not come whole, and ask again hours later', async () => {
    const answers: Record<string, string | EgressError> = { ...CALENDARS };
    const { egress } = calendars(answers);
    const { db, built: b } = await start(undefined, household(), egress);
    const now = new Date();
    await b.holidays(now);
    const later = new Date(now.getTime() + REFRESH_DAYS * 86_400_000);
    for (const [answer, reason] of [[new EgressError('size', 'too big'), 'size'], ['<html>Sign in</html>', 'malformed']] as const) {
      answers.is = answer;
      db.update(t.holidayFeed).set({ triedAt: null }).run();
      expect(await b.holidays(later)).toEqual([{ country: 'IS', ok: false, reason }]);
      expect(db.select().from(t.holidayDate).all().length).toBe(5);
      // tried just now: not again for a while
      expect(await b.holidays(new Date(later.getTime() + RETRY_MS - 1000))).toEqual([]);
    }
    answers.is = ics([['2027-03-28', 'Easter Sunday']]);
    expect(await b.holidays(new Date(later.getTime() + RETRY_MS))).toEqual([{ country: 'IS', ok: true, festivals: 1 }]);
    expect(db.select().from(t.holidayDate).all().map((d) => `${d.festival} ${d.date}`)).toEqual(['easter 2027-03-28']);
  });

  it('take a calendar with no event at all for a passing fault while it gave dates before, and ask again hours later (review of 6.2c)', async () => {
    const answers: Record<string, string | EgressError> = { ...CALENDARS, singapore: ics([]) };
    const { egress } = calendars(answers);
    const { db, send, built: b } = await start(undefined, household(), egress);
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    const now = new Date();
    // Singapore's never gave a date: an empty one is just that
    expect((await b.holidays(now)).map((r) => [r.country, r.ok])).toEqual([['IS', true], ['SG', true]]);
    const later = new Date(now.getTime() + REFRESH_DAYS * 86_400_000);
    answers.is = ics([]);
    expect(await b.holidays(later)).toEqual([{ country: 'IS', ok: false, reason: 'malformed' }, { country: 'SG', ok: true, festivals: 0 }]);
    expect(db.select().from(t.holidayDate).where(eq(t.holidayDate.country, 'IS')).all().length).toBe(5);
    expect(feeds(db)).toEqual(['IS fetched tried', 'SG fetched tried']);
    expect(await b.holidays(new Date(later.getTime() + RETRY_MS - 1000))).toEqual([]);
    answers.is = IS;
    expect(await b.holidays(new Date(later.getTime() + RETRY_MS))).toEqual([{ country: 'IS', ok: true, festivals: 5 }]);
  });

  it('are none with calendars or egress off: nothing is asked, and nothing a calendar gave before is kept', async () => {
    const db = household();
    const { built: on } = await start(undefined, db);
    await on.holidays(new Date());
    expect(db.select().from(t.holidayDate).all().length).toBe(5);
    for (const env of [{ KEEPSAKE_EGRESS: 'off', KEEPSAKE_COUNTRY: 'IS' }, { KEEPSAKE_EGRESS: 'on', KEEPSAKE_HOLIDAYS: 'off', KEEPSAKE_COUNTRY: 'IS' }]) {
      const { asked, egress } = calendars();
      const { send, built: b } = await start(env, db, egress);
      expect(feeds(db)).toEqual([]);
      expect(db.select().from(t.holidayDate).all()).toEqual([]);
      expect(await b.holidays(new Date())).toEqual([]);
      expect(await refreshHolidays(db, egress, { holidays: false, timezone: 'UTC' })).toEqual([]);
      expect(asked).toEqual([]);
      expect((await send('alex', 'GET', '/household')).body.holidays).toEqual({ on: false, country: null, countries: [] });
      expect((await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] })).body).toEqual(refusal('holidays_off'));
    }
  });

  it('are the admins\' to add: two-letter codes Google has a calendar for, at most ten; a country removed goes with its dates', async () => {
    const { db, send, built: b } = await start();
    expect((await send('sam', 'PATCH', '/household', { holidayCountries: ['SG'] })).status).toBe(403);
    for (const bad of [['sg'], ['XX'], 'SG', [12], ['SG', 'JP', 'FR', 'DE', 'AT', 'IT', 'ES', 'PT', 'NL', 'BE', 'LU']]) {
      expect((await send('alex', 'PATCH', '/household', { holidayCountries: bad })).body, JSON.stringify(bad)).toEqual(refusal('holiday_countries'));
    }
    // the server's own is not counted among the ten
    expect((await send('alex', 'PATCH', '/household', { holidayCountries: ['IS', 'SG', 'JP', 'FR', 'DE', 'AT', 'IT', 'ES', 'PT', 'NL', 'BE'] })).status).toBe(200);
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    await b.holidays(new Date());
    expect(db.select().from(t.holidayDate).where(eq(t.holidayDate.country, 'SG')).all().length).toBeGreaterThan(0);
    expect((await send('sam', 'GET', '/household')).body.holidays).toEqual({ on: true, country: 'IS', countries: ['SG'] });
    expect((await send('alex', 'PATCH', '/household', { holidayCountries: [] })).body.holidays.countries).toEqual([]);
    expect(feeds(db)).toEqual(['IS fetched tried']);
    expect(db.select().from(t.holidayDate).where(eq(t.holidayDate.country, 'SG')).all()).toEqual([]);
  });

  it('a calendar on its way when its country is removed leaves nothing', async () => {
    let release: () => void = () => undefined;
    const egress: Egress = { request: async (url) => { await new Promise<void>((ok) => { release = ok; }); return { status: 200, type: 'text/calendar', body: Buffer.from(SG), url }; } };
    const { db, send, built: b } = await start({ KEEPSAKE_EGRESS: 'on' }, household(), egress);
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    const asking = b.holidays(new Date());
    await vi.waitFor(() => expect(release).not.toBe(undefined));
    await send('alex', 'PATCH', '/household', { holidayCountries: [] });
    release();
    await asking;
    expect(db.select().from(t.holidayDate).all()).toEqual([]);
  });
});

describe('a festival\'s date from a public calendar', () => {
  it('comes before its rule or table, says whose calendar it is from, and falls back in order when calendars are off', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-01') });
    const db = household();
    const { send, built: b } = await start(undefined, db);
    const easter = await add(send, 'Easter', '2026-04-05', 'easter');
    const diwali = await add(send, 'Diwali', '2026-11-08', 'diwali');
    // before any calendar came: the rule, the table
    expect(await get(send, easter.id)).toMatchObject({ nextDate: '2027-03-28', dateSource: 'rule', dateCountry: null });
    expect(await get(send, diwali.id)).toMatchObject({ nextDate: '2027-10-29', dateSource: 'table', dateCountry: null });
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    await b.holidays(new Date());
    // Iceland's Easter is the rule's, and the calendar's all the same; Singapore's Deepavali is a day after the table's
    expect(await get(send, easter.id)).toMatchObject({ nextDate: '2027-03-28', dateSource: 'calendar', dateCountry: 'IS' });
    expect(await get(send, diwali.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    // the list of celebrations says the same
    const list = (await send('alex', 'GET', '/celebrations')).body.upcoming as { id: string; nextDate: string; dateCountry: string | null }[];
    expect(list.find((c) => c.id === diwali.id)).toMatchObject({ nextDate: '2027-10-30', dateCountry: 'SG' });
    // its host's own entry still wins
    expect((await send('alex', 'PATCH', `/celebrations/${easter.id}`, { date: '2027-04-04', replacesDate: '2027-03-28' })).body)
      .toMatchObject({ nextDate: '2027-04-04', dateSource: 'host', dateCountry: null });
    // egress off: the calendars go, and the table gives the date again
    const off = await start({ KEEPSAKE_EGRESS: 'off', KEEPSAKE_COUNTRY: 'IS' }, db);
    expect(await get(off.send, diwali.id)).toMatchObject({ nextDate: '2027-10-29', dateSource: 'table', dateCountry: null });
  });

  it('of the server\'s country first, then the admins\' in their order', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-01') });
    const db = household();
    const { send, built: b } = await start(undefined, db);
    const mothers = await add(send, 'Mother\'s Day', '2026-05-10', 'mothers_day');
    const goodFriday = await add(send, 'Good Friday', '2026-04-03', 'good_friday');
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    await b.holidays(new Date());
    // both calendars have them: Iceland's, the server's
    expect(await get(send, mothers.id)).toMatchObject({ nextDate: '2027-05-09', dateSource: 'calendar', dateCountry: 'IS' });
    expect(await get(send, goodFriday.id)).toMatchObject({ dateCountry: 'IS' });
    // with no server country, the admins' first
    const other = await start({ KEEPSAKE_EGRESS: 'on' }, db);
    expect(feeds(db)).toEqual(['SG fetched tried']);
    expect(await get(other.send, mothers.id)).toMatchObject({ dateSource: 'calendar', dateCountry: 'SG' });
  });

  it('is fixed with its country once within 60 days, and a later calendar no longer moves it', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-08-25') });
    const db = household();
    const answers: Record<string, string> = { singapore: ics([['2027-10-30', 'Deepavali']]) };
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'SG' }, db, calendars(answers).egress);
    const diwali = await add(send, 'Diwali', '2026-11-08', 'diwali');
    await b.holidays(new Date());
    // 30 October is 66 days on: not fixed yet
    morning(db, standalone(), at('2027-08-25'));
    expect(fixed(db, diwali.id)).toEqual(['2026 2026-11-08 host -']);
    vi.setSystemTime(at('2027-09-01'));
    morning(db, standalone(), at('2027-09-01'));
    expect(fixed(db, diwali.id)).toEqual(['2026 2026-11-08 host -', '2027 2027-10-30 calendar SG fetched']);
    // the calendar changes its mind a month later; the date the family plans for stays, and still says whose it was
    answers.singapore = ics([['2027-10-31', 'Deepavali']]);
    vi.setSystemTime(at('2027-10-01'));
    expect((await b.holidays(new Date())).map((r) => r.ok)).toEqual([true]);
    expect(await get(send, diwali.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    // and calendars off: the fixed date stays, its country with it
    const off = await start({ KEEPSAKE_EGRESS: 'off' }, db);
    expect(await get(off.send, diwali.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
  });

  it('another festival drops the calendar date it had fixed, as a computed one', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-08-25') });
    const db = household();
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'SG' }, db);
    const c = await add(send, 'Lights', '2026-11-08', 'diwali');
    await b.holidays(new Date());
    vi.setSystemTime(at('2027-09-01'));
    morning(db, standalone(), at('2027-09-01'));
    expect(fixed(db, c.id)).toContain('2027 2027-10-30 calendar SG fetched');
    expect((await send('alex', 'PATCH', `/celebrations/${c.id}`, { festival: 'thanksgiving_us' })).body).toMatchObject({ nextDate: '2027-11-25', dateSource: 'rule' });
    expect(fixed(db, c.id)).toEqual(['2026 2026-11-08 host -']);
  });

  it('is its first date too when it is made on the date the form fills in, its rule\'s or table\'s (review of 6.2c)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-08-01') });
    const db = household();
    const { egress } = calendars({ singapore: ics([['2026-11-09', 'Deepavali'], ['2027-10-30', 'Deepavali']]) });
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'SG' }, db, egress);
    // before a calendar came, the table's date is its host's first date, as before
    const early = await add(send, 'Diwali', '2027-10-29', 'diwali');
    expect(await get(send, early.id)).toMatchObject({ nextDate: '2027-10-29', dateSource: 'host' });
    await b.holidays(new Date());
    // the form fills in the table's 29 October; Singapore's calendar says the 30th, and the celebration starts on it
    const made = await send('alex', 'POST', '/celebrations', { name: 'Diwali', date: '2027-10-29', poster: 'gold', recurrence: 'movable', people, festival: 'diwali' });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ date: '2027-10-30', nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    expect(fixed(db, made.body.id)).toEqual(['2027 2027-10-30 calendar SG fetched']);
    // a change that sends no date keeps it so
    expect((await send('alex', 'PATCH', `/celebrations/${made.body.id}`, { name: 'Deepavali' })).body).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    // a date its host typed stays theirs, and so does a day that has come
    expect((await add(send, 'Diwali', '2027-10-28', 'diwali')).id).toBeTruthy();
    const typed = (await send('alex', 'GET', '/celebrations')).body.upcoming.find((c: { nextDate: string }) => c.nextDate === '2027-10-28');
    expect(typed).toMatchObject({ dateSource: 'host', dateCountry: null });
    const past = await add(send, 'Diwali', '2026-11-08', 'diwali');
    expect(fixed(db, past.id)).toEqual(['2026 2026-11-08 host -']);
    // a yearly one made movable on the table's date, still to come, starts on the calendar's as well
    const yearly = await send('alex', 'POST', '/celebrations', { name: 'Lights', date: '2027-10-29', poster: 'gold', recurrence: 'yearly', people });
    expect(yearly.status).toBe(201);
    expect((await send('alex', 'PATCH', `/celebrations/${yearly.body.id}`, { recurrence: 'movable', festival: 'diwali' })).body)
      .toMatchObject({ date: '2027-10-30', nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    // calendars off: none is read, and the date sent is the first date
    const off = await start({ KEEPSAKE_EGRESS: 'off' }, db);
    const offline = await off.send('alex', 'POST', '/celebrations', { name: 'Diwali', date: '2027-10-29', poster: 'gold', recurrence: 'movable', people, festival: 'diwali' });
    expect(offline.body).toMatchObject({ nextDate: '2027-10-29', dateSource: 'host', dateCountry: null });
  });

  it('a year drawn for, or near, since the morning batch is fixed as it is before a calendar comes or goes (review of 6.2c)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-08-25') });
    const db = household();
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'IS' }, db);
    morning(db, standalone(), at('2027-08-25'));
    // drawn for after today's batch, 65 days ahead, on the table's 29 October
    const four = [...people, 'p_robin', 'p_mia'];
    const made = await send('alex', 'POST', '/celebrations', { name: 'Diwali', date: '2026-11-08', poster: 'gold', recurrence: 'movable', people: four, festival: 'diwali' });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const drawn = made.body as { id: string };
    const draw = await send('alex', 'POST', `/celebrations/${drawn.id}/draw`, { people: four, kidsDraw: true });
    expect(draw.status, JSON.stringify(draw.body)).toBeLessThan(300);
    expect((await send('alex', 'POST', `/celebrations/${drawn.id}/draw/run`)).status).toBeLessThan(300);
    // Singapore's calendar, added and asked for within the hour, says the 30th: the drawn day stays the table's
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    await b.holidays(new Date());
    expect(await get(send, drawn.id)).toMatchObject({ nextDate: '2027-10-29', dateSource: 'table', dateCountry: null });
    expect(fixed(db, drawn.id)).toEqual(['2026 2026-11-08 host -', '2027 2027-10-29 table -']);
    // made after the batch within 60 days, on the calendar's date: removing the country does not move it back
    vi.setSystemTime(at('2027-09-10'));
    const near = await add(send, 'Deepavali', '2026-11-08', 'diwali');
    expect(await get(send, near.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    await send('alex', 'PATCH', '/household', { holidayCountries: [] });
    expect(await get(send, near.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
    // and the same at a start with calendars off
    const later = await add(send, 'Lights', '2026-11-08', 'diwali');
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    db.update(t.holidayFeed).set({ fetchedAt: null, triedAt: null }).run();
    await b.holidays(new Date());
    db.delete(t.celebrationDate).where(eq(t.celebrationDate.celebrationId, later.id)).run();
    db.insert(t.celebrationDate).values({ celebrationId: later.id, year: 2026, date: '2026-11-08', source: 'host' }).run();
    expect(await get(send, later.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar' });
    const off = await start({ KEEPSAKE_EGRESS: 'off', KEEPSAKE_COUNTRY: 'IS' }, db);
    expect(await get(off.send, later.id)).toMatchObject({ nextDate: '2027-10-30', dateSource: 'calendar', dateCountry: 'SG' });
  });
});

describe('a day the family planned for (review of 6.2c)', () => {
  const diwaliOn = (date: string) => ics([[date, 'Deepavali']]);
  const plan = (db: Db, id: string) => [
    ...db.select().from(t.dayPlan).where(eq(t.dayPlan.celebrationId, id)).all().map((p) => `plan ${p.forDate} ${p.date ?? '-'} ${p.fromTime ?? '-'}`),
    ...db.select().from(t.celebration).where(eq(t.celebration.id, id)).all().map((c) => `moved ${c.movedFor ?? '-'} ${c.movedTo ?? '-'}`),
  ];

  it('stays on its festival\'s date when a calendar comes or goes, however far ahead', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-06-01') });
    const db = household();
    const { egress } = calendars({ singapore: diwaliOn('2027-10-28') });
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on' }, db, egress);
    morning(db, standalone(), at('2027-06-01'));
    // a day chosen for the table's 29 October, five months ahead
    const c = await add(send, 'Diwali', '2026-11-08', 'diwali');
    const picked = await send('alex', 'PUT', `/celebrations/${c.id}/day`, { date: '2027-10-30', from: '18:00', to: '21:00' });
    expect(picked.status, JSON.stringify(picked.body)).toBeLessThan(300);
    expect(plan(db, c.id)).toEqual(['plan 2027-10-29 2027-10-30 18:00', 'moved 2027-10-29 2027-10-30']);
    // Singapore's calendar says the 28th: the day planned for stays the table's, its plan with it
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG'] });
    await b.holidays(new Date());
    expect(await get(send, c.id)).toMatchObject({ ownDate: '2027-10-29', nextDate: '2027-10-30', dateSource: 'table', dateCountry: null });
    expect(plan(db, c.id)).toEqual(['plan 2027-10-29 2027-10-30 18:00', 'moved 2027-10-29 2027-10-30']);
    expect(fixed(db, c.id)).toEqual(['2026 2026-11-08 host -', '2027 2027-10-29 table -']);
    // one planned for on the calendar's date: the country removed, it stays there
    const other = await add(send, 'Deepavali', '2026-11-08', 'diwali');
    expect(await get(send, other.id)).toMatchObject({ nextDate: '2027-10-28', dateSource: 'calendar', dateCountry: 'SG' });
    const asked = await send('alex', 'POST', `/celebrations/${other.id}/day`, { options: [{ date: '2027-10-30', from: '18:00', to: '21:00' }], kids: true });
    expect(asked.status, JSON.stringify(asked.body)).toBeLessThan(300);
    await send('alex', 'PATCH', '/household', { holidayCountries: [] });
    expect(await get(send, other.id)).toMatchObject({ nextDate: '2027-10-28', dateSource: 'calendar', dateCountry: 'SG' });
    expect(plan(db, other.id)).toEqual(['plan 2027-10-28 - -', 'moved - -']);
    // and one with no plan, as far ahead, follows the calendars as before
    const free = await add(send, 'Lights', '2026-11-08', 'diwali');
    expect(await get(send, free.id)).toMatchObject({ nextDate: '2027-10-29', dateSource: 'table' });
  });

  it('a year near since the morning batch stays as it is when the countries change places', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: at('2027-09-01') });
    const db = household();
    const { egress } = calendars({ singapore: diwaliOn('2027-10-28'), malaysia: diwaliOn('2027-10-27') });
    const { send, built: b } = await start({ KEEPSAKE_EGRESS: 'on' }, db, egress);
    morning(db, standalone(), at('2027-09-01'));
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG', 'MY'] });
    await b.holidays(new Date());
    // made after today's batch, 57 days ahead, on Singapore's date
    const c = await add(send, 'Diwali', '2026-11-08', 'diwali');
    expect(await get(send, c.id)).toMatchObject({ nextDate: '2027-10-28', dateCountry: 'SG' });
    expect((await send('alex', 'PATCH', '/household', { holidayCountries: ['MY', 'SG'] })).body.holidays.countries).toEqual(['MY', 'SG']);
    expect(await get(send, c.id)).toMatchObject({ nextDate: '2027-10-28', dateSource: 'calendar', dateCountry: 'SG' });
    // next year's, far ahead, follows the new order
    expect(db.select().from(t.celebrationDate).where(eq(t.celebrationDate.celebrationId, c.id)).all().map((d) => d.year)).toEqual([2026, 2027]);
  });
});

describe('the household\'s settings', () => {
  it('a request refused is refused whole: nothing of it is written (review of 6.2c)', async () => {
    const db = household();
    const { send } = await start(undefined, db);
    const before = (await send('alex', 'GET', '/household')).body as { currency: string | null; placeName: string | null };
    expect((await send('alex', 'PATCH', '/household', { currency: before.currency === 'EUR' ? 'CHF' : 'EUR', placeName: 'Somewhere', holidayCountries: ['XX'] })).body).toEqual(refusal('holiday_countries'));
    expect((await send('alex', 'PATCH', '/household', { placeName: 'Somewhere', holidayCountries: ['SG', 'JP', 'FR', 'DE', 'AT', 'IT', 'ES', 'PT', 'NL', 'BE', 'LU'] })).body).toEqual(refusal('holiday_countries'));
    expect((await send('alex', 'GET', '/household')).body).toMatchObject({ currency: before.currency, placeName: before.placeName });
    const off = await start({ KEEPSAKE_EGRESS: 'off' }, db);
    expect((await off.send('alex', 'PATCH', '/household', { placeName: 'Elsewhere', holidayCountries: [] })).body).toEqual(refusal('holidays_off'));
    expect((await off.send('alex', 'GET', '/household')).body).toMatchObject({ placeName: before.placeName });
    // a good one writes them all
    const on = await start(undefined, db);
    expect((await on.send('alex', 'PATCH', '/household', { placeName: 'Somewhere', holidayCountries: ['SG'] })).body).toMatchObject({ placeName: 'Somewhere', holidays: { countries: ['SG'] } });
  });

  it('never lists the server\'s country among the admins\', once KEEPSAKE_COUNTRY becomes one of them', async () => {
    const db = household();
    const { send } = await start(undefined, db);
    await send('alex', 'PATCH', '/household', { holidayCountries: ['SG', 'FR'] });
    const moved = await start({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_COUNTRY: 'SG' }, db);
    expect((await moved.send('alex', 'GET', '/household')).body.holidays).toEqual({ on: true, country: 'SG', countries: ['FR'] });
    expect(feeds(db)).toEqual(['SG', 'FR']);
  });
});
