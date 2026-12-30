// The public holiday calendars job (slice 6.2c, ADR 0019): each listed country's calendar (celebrations/holidays.ts) is
// asked for about once a month through the one egress client (ADR 0011), apart from the morning batch, so a slow or
// broken calendar never holds up a notice.
// - One host, fixed (`HOLIDAY_HOST`, Google), https on 443, public addresses only, `text/calendar` within 1 MB and 10 s;
//   a calendar over its limit is refused whole, never read cut short. The address names the country's calendar and
//   nothing of the household; the service learns the home's address, the client name and the countries listed.
// - A calendar comes whole or not at all: a good answer replaces every date that country's calendar gave, in one
//   transaction, once the dates near or drawn for are fixed as they were (jobs/morning.ts `fixDatesNow`); a refused
//   request, an answer that is not a calendar, or one with no event where the last gave dates, leaves them as they
//   were, and the country is asked again `RETRY_MS` later. Only festivals Keepsake knows are kept (packages/contracts `holidayFestivals`).
// - Nothing at all with KEEPSAKE_HOLIDAYS or KEEPSAKE_EGRESS off: no country is listed then.
import { asc, eq } from 'drizzle-orm';
import { HOLIDAY_HOST, holidayCalendarUrl, holidayFestivals } from '@keepsake/contracts';
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { isDate } from '../celebrations/dates';
import { EgressError, type Egress, type Rules } from '../net/egress';
import { fixDatesNow } from './morning';

/** The calendars' one host, for the egress client. */
export const HOLIDAY_RULES: Rules = { name: 'calendar', hosts: [HOLIDAY_HOST] };
/** A country's calendar is asked for again once the last one that came is this old ("about monthly"). */
export const REFRESH_DAYS = 30;
/** After a try that failed, the next one this much later. */
export const RETRY_MS = 6 * 3_600_000;
/** How often the job looks for a calendar that is due (a country just added is asked for within this). */
export const TICK_MS = 3_600_000;
/** The most events a calendar may list (the largest measured had 565 for eleven years on 2026-12-30). */
const MAX_EVENTS = 5000;

/** One event of a calendar: its day and its name. */
export interface HolidayEvent { date: string; name: string }

/** A text value as ICS writes it (RFC 5545 3.3.11): `\,` `\;` `\\` and `\n` read back. */
const unescape = (v: string) => v.replace(/\\([\\,;nN])/g, (_m, c: string) => (c === 'n' || c === 'N' ? ' ' : c));

/**
 * The all-day events of an ICS calendar (RFC 5545), or null when the body is not one whole calendar (`BEGIN:VCALENDAR`
 * to `END:VCALENDAR`) or lists more than `MAX_EVENTS`. Lines are unfolded first; an event's day is its DTSTART's date
 * (a time, if any, is dropped: holidays are whole days), its name its SUMMARY. A cancelled event, or one that repeats
 * (RRULE, which public holiday calendars do not use), is left out, as is one with no real day or no name.
 */
export function parseCalendar(body: Buffer | string): HolidayEvent[] | null {
  const text = (typeof body === 'string' ? body : body.toString('utf8')).replace(/^\uFEFF/, '');
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).map((l) => l.trimEnd());
  if (lines[0]?.toUpperCase() !== 'BEGIN:VCALENDAR' || !lines.some((l) => l.toUpperCase() === 'END:VCALENDAR')) return null;
  const events: HolidayEvent[] = [];
  let e: { date?: string; name?: string; skip?: boolean } | null = null;
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(';')[0]!.toUpperCase();
    const value = line.slice(colon + 1);
    if (name === 'BEGIN' && value.toUpperCase() === 'VEVENT') { e = {}; continue; }
    if (!e) continue;
    if (name === 'END' && value.toUpperCase() === 'VEVENT') {
      if (!e.skip && e.date && e.name) events.push({ date: e.date, name: e.name });
      if (events.length > MAX_EVENTS) return null;
      e = null;
    } else if (name === 'DTSTART') {
      const m = /^(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/.exec(value.trim());
      const day = m ? `${m[1]}-${m[2]}-${m[3]}` : '';
      if (isDate(day)) e.date = day;
    } else if (name === 'SUMMARY') {
      e.name = unescape(value).replace(/\s+/g, ' ').trim().slice(0, 200);
    } else if (name === 'RRULE' || (name === 'STATUS' && value.trim().toUpperCase() === 'CANCELLED')) {
      e.skip = true;
    }
  }
  return events;
}

export type HolidaysRefreshed =
  | { country: string; ok: true; festivals: number }
  | { country: string; ok: false; reason: 'malformed' | EgressError['reason'] };

/** Whether a country's calendar is due at `now`: none came yet, or the last is `REFRESH_DAYS` old, and no try lately. */
const due = (f: typeof t.holidayFeed.$inferSelect, now: Date) =>
  (!f.fetchedAt || now.getTime() - Date.parse(f.fetchedAt) >= REFRESH_DAYS * 86_400_000) && (!f.triedAt || now.getTime() - Date.parse(f.triedAt) >= RETRY_MS);

/**
 * Asks for every listed country's calendar that is due, one after the other in their order, and keeps the festivals'
 * dates of each that comes whole. Never throws for a calendar's sake: what went wrong, by country, is in the result
 * (the reason only, for the log). With calendars off nothing is listed, so nothing is sent.
 */
export async function refreshHolidays(db: Db, egress: Egress, cfg: Pick<Config, 'holidays' | 'timezone'>, now: Date = new Date()): Promise<HolidaysRefreshed[]> {
  if (!cfg.holidays) return [];
  const out: HolidaysRefreshed[] = [];
  for (const feed of db.select().from(t.holidayFeed).orderBy(asc(t.holidayFeed.rank)).all()) {
    if (!due(feed, now)) continue;
    const { country } = feed;
    const url = holidayCalendarUrl(country);
    const tried = () => db.update(t.holidayFeed).set({ triedAt: now.toISOString() }).where(eq(t.holidayFeed.country, country)).run();
    if (!url) { tried(); out.push({ country, ok: false, reason: 'not-allowed' }); continue; }
    let body: Buffer;
    try {
      body = (await egress.request(url, HOLIDAY_RULES, 'calendar')).body;
    } catch (e) {
      if (!(e instanceof EgressError)) throw e;
      tried();
      out.push({ country, ok: false, reason: e.reason });
      continue;
    }
    const events = parseCalendar(body);
    // A calendar with no event at all, for a country whose calendar gave dates before, is taken for a passing fault, not
    // for its dates all gone: they are kept, and it is asked again `RETRY_MS` later (review of 6.2c).
    const emptied = events?.length === 0 && db.select({ country: t.holidayDate.country }).from(t.holidayDate).where(eq(t.holidayDate.country, country)).get() !== undefined;
    if (!events || emptied) { tried(); out.push({ country, ok: false, reason: 'malformed' }); continue; }
    const festivals = holidayFestivals(events);
    let count = 0;
    db.transaction((tx) => {
      // Removed from the list while its calendar was on its way: nothing of it is kept.
      if (!tx.select({ country: t.holidayFeed.country }).from(t.holidayFeed).where(eq(t.holidayFeed.country, country)).get()) return;
      // The dates near or drawn for since the last morning batch are fixed first, as they are: a calendar that comes
      // never moves them (review of 6.2c).
      fixDatesNow(tx as unknown as Db, cfg, now);
      tx.delete(t.holidayDate).where(eq(t.holidayDate.country, country)).run();
      for (const [festival, years] of festivals) {
        for (const [year, date] of years) { tx.insert(t.holidayDate).values({ country, festival, year, date }).run(); count++; }
      }
      tx.update(t.holidayFeed).set({ fetchedAt: now.toISOString(), triedAt: now.toISOString() }).where(eq(t.holidayFeed.country, country)).run();
    });
    out.push({ country, ok: true, festivals: count });
  }
  return out;
}

/**
 * Looks for calendars that are due at start and then every `TICK_MS`, one look at a time; `failed` hears each country
 * whose calendar did not come and why (never a date or a household detail). Returns a stop function.
 */
export function scheduleHolidays(refresh: (now: Date) => Promise<HolidaysRefreshed[]>, failed: (country: string, why: string) => void = () => undefined): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const arm = async () => {
    if (stopped) return;
    try {
      for (const r of await refresh(new Date())) if (!r.ok) failed(r.country, r.reason);
    } catch (e) {
      failed('*', e instanceof Error ? e.message : 'the calendars could not be kept');
    }
    if (stopped) return;
    timer = setTimeout(() => void arm(), TICK_MS);
    timer.unref();
  };
  void arm();
  return () => { stopped = true; clearTimeout(timer); };
}
