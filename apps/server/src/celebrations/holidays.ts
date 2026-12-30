// Public holiday calendars (slice 6.2c, ADR 0019): which countries' calendars are read, and the festivals' dates they
// gave, as celebrations/dates.ts `dateIn` takes them (the owner's order: the host's own entry, the public calendar, the
// computed rule, the shipped table, then ask the host). The calendars are asked for by jobs/holidays.ts.
// - The countries: the server's (KEEPSAKE_COUNTRY) first, then those the admins add in Family settings (setting
//   `holiday_countries`, in their order, at most `MAX_HOLIDAY_COUNTRIES`). `holiday_feed` is kept in step with both at
//   every start and every change, so a country no longer listed, and with KEEPSAKE_HOLIDAYS or KEEPSAKE_EGRESS off every
//   country, goes with all its calendar gave: no date is ever read from a calendar that is not on.
// - Of two calendars that give a festival in one year, the first listed country's.
import { asc, eq, inArray, notInArray } from 'drizzle-orm';
import { isHolidayCountry, MAX_HOLIDAY_COUNTRIES } from '@keepsake/contracts';
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import type { CalendarDate, Holidays } from './dates';

const SETTING = 'holiday_countries';

/** The countries the admins added (setting `holiday_countries`), in their order; a code no longer known is left out. */
export function addedCountries(db: Db): string[] {
  const raw = db.select().from(t.setting).where(eq(t.setting.key, SETTING)).get()?.value;
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? [...new Set(list.filter(isHolidayCountry))] : [];
  } catch {
    return [];
  }
}

/** Every country whose calendar is read, in order: the server's, then the admins'; none with calendars off. */
export function holidayCountries(db: Db, cfg: Pick<Config, 'holidays' | 'country'>): string[] {
  if (!cfg.holidays) return [];
  return [...new Set([...(cfg.country ? [cfg.country] : []), ...addedCountries(db)])];
}

/**
 * Keeps `holiday_feed` in step with the countries listed (at every start, and after the admins change them): a new one
 * is added, not yet asked for (jobs/holidays.ts asks within the hour); one no longer listed goes, with every date its
 * calendar gave (a date already fixed from it stays with its celebration). Each keeps its place in the order.
 * `beforeDropping`: called first when the calendars that came change, one going or two changing places (which wins a
 * festival's year), so the dates near, drawn or planned for are fixed as they are (jobs/morning.ts `fixDatesNow`), not
 * moved until the next morning batch (review of 6.2c).
 */
export function syncHolidayFeeds(db: Db, cfg: Pick<Config, 'holidays' | 'country'>, beforeDropping?: () => void): void {
  const countries = holidayCountries(db, cfg);
  const came = db.select().from(t.holidayFeed).orderBy(asc(t.holidayFeed.rank)).all().filter((f) => f.fetchedAt).map((f) => f.country);
  const after = countries.filter((c) => came.includes(c));
  if (beforeDropping && came.join() !== after.join()) beforeDropping();
  db.transaction((tx) => {
    if (countries.length) tx.delete(t.holidayFeed).where(notInArray(t.holidayFeed.country, countries)).run();
    else tx.delete(t.holidayFeed).run();
    countries.forEach((country, rank) => {
      tx.insert(t.holidayFeed).values({ country, rank }).onConflictDoUpdate({ target: t.holidayFeed.country, set: { rank } }).run();
    });
  });
}

/**
 * The admins' countries as they are to be kept (`PATCH /household { holidayCountries }`): ISO codes with a public
 * calendar, each once, at most `MAX_HOLIDAY_COUNTRIES` (400 `holiday_countries`), the server's own left out (it is
 * always first). 409 `holidays_off` while calendars are off, so a list is never kept that nothing reads. Writes
 * nothing: the route checks it before it changes any other setting (review of 6.2c).
 */
export function checkAddedCountries(cfg: Pick<Config, 'holidays' | 'country'>, codes: readonly unknown[]): string[] {
  if (!cfg.holidays) throw new Refused(409, 'holidays_off');
  const list = [...new Set(codes)].filter((c) => c !== cfg.country);
  if (!list.every(isHolidayCountry) || list.length > MAX_HOLIDAY_COUNTRIES) throw new Refused(400, 'holiday_countries');
  return list;
}

/** The admins' countries kept (`checkAddedCountries`), and `holiday_feed` in step with them (`syncHolidayFeeds`). */
export function setAddedCountries(db: Db, cfg: Pick<Config, 'holidays' | 'country'>, codes: readonly string[], beforeDropping?: () => void): void {
  const list = checkAddedCountries(cfg, codes);
  db.transaction((tx) => {
    if (list.length) tx.insert(t.setting).values({ key: SETTING, value: JSON.stringify(list) }).onConflictDoUpdate({ target: t.setting.key, set: { value: JSON.stringify(list) } }).run();
    else tx.delete(t.setting).where(eq(t.setting.key, SETTING)).run();
  });
  syncHolidayFeeds(db, cfg, beforeDropping);
}

/**
 * The festivals' dates the calendars gave, as `dateIn` reads them: for a festival and a year, the first listed country
 * whose calendar has it (`holiday_feed.rank`). Empty while no calendar has come (or calendars are off: no feed is kept).
 */
export function loadHolidays(db: Db, festivals?: readonly string[]): Holidays {
  const rows = db.select({ country: t.holidayDate.country, festival: t.holidayDate.festival, year: t.holidayDate.year, date: t.holidayDate.date, fetchedAt: t.holidayFeed.fetchedAt })
    .from(t.holidayDate).innerJoin(t.holidayFeed, eq(t.holidayFeed.country, t.holidayDate.country))
    .where(festivals ? inArray(t.holidayDate.festival, [...festivals]) : undefined)
    .orderBy(asc(t.holidayFeed.rank)).all();
  const byKey = new Map<string, CalendarDate>();
  for (const r of rows) {
    const key = `${r.festival}:${r.year}`;
    if (!byKey.has(key) && r.fetchedAt) byKey.set(key, { date: r.date, country: r.country, fetchedAt: r.fetchedAt });
  }
  return (festival, year) => byKey.get(`${festival}:${year}`) ?? null;
}
