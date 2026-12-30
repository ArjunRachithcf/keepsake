// Celebration dates (ADR 0007): a yearly one (birthdays, Christmas) comes back on the same day every year; 29 February
// falls on 28 February in other years. Pure functions over YYYY-MM-DD strings, in the household's time zone.

import { currentZone, festivalDate, festivalOn, type FestivalKey } from '@keepsake/contracts';

const DAY = 86_400_000;

const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

/**
 * A person's time zone (ADR 0017): an IANA name, checked by constructing Intl.DateTimeFormat with it, and stored under
 * one name per zone, so that one zone is one morning job (`morning@<zone>`): the name Intl resolves it to, whatever the
 * case or alias typed ("europe/zurich" and "EUROPE/ZURICH" are Europe/Zurich, "US/Pacific" is America/Los_Angeles,
 * "utc" is UTC), then renamed to the current IANA spelling where ICU still writes an old one ("Asia/Ho_Chi_Minh",
 * not "Asia/Saigon"). Offsets such as "+01:00" (which newer runtimes take) are refused because they are not IANA names;
 * fixed zones that are (UTC, Etc/GMT+5) are accepted. Null when it is not a zone.
 */
export function ianaZone(name: unknown): string | null {
  if (typeof name !== 'string' || !ZONE_NAME.test(name)) return null;
  try {
    const resolved = new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
    return currentZone(resolved);
  } catch {
    return null;
  }
}

/** Today in a time zone, as YYYY-MM-DD. */
export function today(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const isDate = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2200 && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n: number) => String(n).padStart(2, '0');

/** A yearly date on a given year (29 February on 28 February in other years). */
export function onYear(date: string, year: number): string {
  const [, m, d] = date.split('-').map(Number) as [number, number, number];
  const day = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
  return `${year}-${pad(m)}-${pad(day)}`;
}

/** A movable celebration's dates by year (`celebration_date`, slice 6.2a), as celebrations/celebrations.ts reads them. */
export type Years = Readonly<Record<number, string>>;
/** Where each of a movable one's dates by year came from (`celebration_date.source`). */
export type DateSource = 'host' | 'calendar' | 'rule' | 'table';
/** A date a public holiday calendar gives (slice 6.2c): whose country's, and when that calendar came. */
export interface CalendarDate { date: string; country: string; fetchedAt: string }
/**
 * The public holiday calendars read (slice 6.2c, celebrations/holidays.ts `loadHolidays`): a festival's date in a year
 * from the first listed country's calendar that has one; null when none has.
 */
export type Holidays = (festival: string, year: number) => CalendarDate | null;
/** A celebration's days, and the one it is celebrated on instead, this once (celebrations/days.ts). */
export interface Dated {
  date: string; recurrence: 'none' | 'yearly' | 'movable';
  /** A movable one's dates (its first is `date` as well); none for the others. */
  years?: Years;
  /**
   * A movable one's festival (slice 6.2b): its rule or table gives the date of a year with none in `years`. A date in
   * `years` always wins: its host's own entry, or a date fixed (the morning batch keeps a computed one once it is near).
   */
  festival?: string | null;
  /**
   * The public holiday calendars (slice 6.2c): a festival's date they give comes before its rule's or table's, in the
   * owner's order; none with KEEPSAKE_HOLIDAYS or egress off, and in a test that leaves them out.
   */
  holidays?: Holidays;
  movedFor?: string | null; movedTo?: string | null;
}
/** What a date in a year is worked out from. */
export type Dating = Pick<Dated, 'date' | 'recurrence' | 'years' | 'festival' | 'holidays'>;
/**
 * A festival's date in a year, and where it comes from, in the owner's order (ADR 0019): the public calendars, its
 * computed rule, the shipped table. Null for no festival, one this release does not know, or a year none gives.
 */
function festivalIn(c: Pick<Dated, 'festival' | 'holidays'>, year: number): { date: string; source: DateSource; calendar?: CalendarDate } | null {
  if (!c.festival) return null;
  const cal = c.holidays?.(c.festival, year);
  if (cal) return { date: cal.date, source: 'calendar', calendar: cal };
  return festivalDate(c.festival, year);
}
const yearOf = (day: string) => Number(day.slice(0, 4));

/**
 * A celebration's own date in a year (ADR 0019, slice 6.2a): the one function every date of a celebration comes from,
 * directly or through `nextDate` below (test/dates-callers.contract.test.ts lists who calls them). A one-off has its
 * date in its year only; a yearly one comes back on the same day (29 February on 28 February in other years); a
 * movable one has the date given for that year, and none while nobody has given it (then its host is asked,
 * `date_needed`). Never before its first date.
 */
export function dateIn(c: Dating, year: number): string | null {
  const first = yearOf(c.date);
  if (year < first) return null;
  if (c.recurrence === 'yearly') return onYear(c.date, year);
  if (c.recurrence === 'movable') return c.years?.[year] ?? (year === first ? c.date : festivalIn(c, year)?.date ?? null);
  return year === first ? c.date : null;
}
/**
 * Where a movable one's date in a year comes from (slice 6.2b), in the owner's order: a date kept for that year (its
 * host's own entry, or one fixed, with the source it had), its first date (its host's), its festival's public calendar
 * (slice 6.2c), rule or table; null when nobody has given it, and for a celebration that is not movable.
 */
export function sourceIn(c: Dating & { sources?: Readonly<Record<number, DateSource>> }, year: number): DateSource | null {
  if (c.recurrence !== 'movable' || year < yearOf(c.date)) return null;
  if (c.years?.[year] !== undefined) return c.sources?.[year] ?? 'host';
  if (year === yearOf(c.date)) return 'host';
  return festivalIn(c, year)?.source ?? null;
}
/**
 * The public calendar a movable one's date in a year comes from (slice 6.2c), when `sourceIn` says `calendar`: the
 * country of one fixed from a calendar (`countries`, with no `fetchedAt`), or the calendar that gives it now. Null for
 * every other source ("{date}, from the public calendar for {country}" names the country).
 */
export function calendarIn(c: Dating & { sources?: Readonly<Record<number, DateSource>>; countries?: Readonly<Record<number, string | null>> }, year: number): { country: string; fetchedAt?: string } | null {
  if (sourceIn(c, year) !== 'calendar') return null;
  if (c.years?.[year] !== undefined) { const country = c.countries?.[year]; return country ? { country } : null; }
  const cal = festivalIn(c, year)?.calendar;
  return cal ? { country: cal.country, fetchedAt: cal.fetchedAt } : null;
}
/**
 * The public calendar's date in place of a festival's first date as sent (review of 6.2c): the form fills in the date
 * its rule or table gives (packages/contracts `festivalNext`, as the page knows no calendar), so that date, still to
 * come, is nobody's choice; when a calendar read gives that festival another date that year, the celebration starts on
 * the calendar's. Null for any other date (one its host typed stays theirs), a day that has come, or no calendar.
 */
export function calendarInstead(c: Pick<Dated, 'festival' | 'holidays'>, date: string, from: string): CalendarDate | null {
  if (!c.festival || !c.holidays || date < from || festivalDate(c.festival, yearOf(date))?.date !== date) return null;
  const cal = c.holidays(c.festival, yearOf(date));
  return cal && cal.date !== date ? cal : null;
}
/**
 * The festival a yearly celebration looks like (slice 6.2b): its name says one, and it falls on that festival's date
 * in its first year, or in one of the years since (the last ten, to today's year): so it repeats on a date that was
 * right once, and its host is asked to let it move. Its first year always counts, also one still to come (next
 * Easter, added ahead) and one long past (review of 6.2b). Never someone's own day (a birthday, `festivalsNamed`).
 */
export function looksLikeFestival(c: Pick<Dated, 'date' | 'recurrence'> & { name: string; birthdayOf?: string | null }, today: string): FestivalKey | null {
  if (c.recurrence !== 'yearly' || c.birthdayOf) return null;
  const first = yearOf(c.date);
  const years = [first];
  for (let y = Math.max(first + 1, yearOf(today) - 10); y <= yearOf(today); y++) years.push(y);
  for (const y of years) {
    const key = festivalOn(c.name, onYear(c.date, y));
    if (key) return key;
  }
  return null;
}

/**
 * A movable one's last own date before `from` (its first, when none is): given, or its festival's of this year or the
 * last (slice 6.2b: past the end of the shipped table, the last date the table gave).
 */
const lastDate = (c: Dating, from: string): string =>
  [c.date, ...Object.values(c.years ?? {}), ...[yearOf(from) - 1, yearOf(from)].map((y) => dateIn(c, y))]
    .filter((d): d is string => d !== null && d < from).sort().at(-1) ?? c.date;

/**
 * The celebration's next own date on or after `from`: its date, or for one that comes back its next return (never
 * before its first date). A movable one whose next date nobody has given yet: the last it had, before `from`, so it
 * reads as past until its host gives the next (`dateNeeded`). That includes this year's date missing while its likely
 * day (the same day as its last, a year on) is still to come, even when a later year's is given: a later date never
 * skips a year nobody gave (review of 6.2a, a year typed wrong).
 */
export function nextDate(c: Dating, from: string): string {
  if (c.recurrence === 'none' || c.date >= from) return c.date;
  const year = yearOf(from);
  for (const y of [year, year + 1]) {
    const d = dateIn(c, y);
    if (d && d >= from) return d;
    if (!d && y === year && c.recurrence === 'movable' && onYear(lastDate(c, from), year) >= from) break;
  }
  return lastDate(c, from);
}

/**
 * A celebration's day in a year as a draw (draws/draws.ts `dayOf`) reads it, which may be a year before its first date
 * now or one with no date any more: `dateIn`, but a yearly one comes back on the same day before its first date too
 * (its first date was moved on since the draw), and a movable one with no date given for that year keeps the day the
 * draw kept (`kept`, its `occasion_on`), else the same day as its first date that year (review of 6.2a).
 */
export function dayInYear(c: Dating, year: number, kept: string | null = null): string {
  if (c.recurrence === 'yearly') return onYear(c.date, year);
  return dateIn(c, year) ?? (c.recurrence === 'movable' ? kept ?? onYear(c.date, year) : c.date);
}

/** The next time it comes, from `from` on: `on`, its own day, and `day`, when it is celebrated (the same unless moved). */
export function occurrence(c: Dated, from: string): { on: string; day: string } {
  const n = nextDate(c, from);
  if (c.recurrence === 'none' || !c.movedFor || !c.movedTo || n < c.movedFor) return { on: n, day: n };
  if (c.movedTo >= from) return { on: c.movedFor, day: c.movedTo };
  // Celebrated early, and its own day is still to come: it has been, so the next is a year on. A movable one with no
  // later date given: that time, celebrated on its moved day, which has passed (so `dateNeeded` holds from then on).
  if (n !== c.movedFor) return { on: n, day: n };
  const next = nextDate(c, addDays(n, 1));
  return next > n ? { on: next, day: next } : { on: c.movedFor, day: c.movedTo };
}
/**
 * A movable celebration with no date for the next time it comes, from `from` on (slice 6.2a): its host is asked for it
 * (`date_needed`), and meanwhile it reads as past.
 */
export const dateNeeded = (c: Dated, from: string): boolean => c.recurrence === 'movable' && occurrence(c, from).day < from;
/** How long before a movable celebration's likely next date its host is asked for the real one (ADR 0019). */
export const ASK_DATE_DAYS = 60;
/**
 * The day a movable celebration's host is asked for its next date, from `from` on: 60 days before the same day as its
 * last one, a year on (a festival moves by weeks, not months); null when its next date is known.
 */
export function askDateOn(c: Dated, from: string): string | null {
  return dateNeeded(c, from) ? addDays(likelyDate(c, from), -ASK_DATE_DAYS) : null;
}
/**
 * A movable celebration's likely next date while it is not given (`dateNeeded`): the same day as its last own date, a
 * year on (the first such day on or after `from`). Its last own date is the one `occurrence` falls back to (the day it
 * was moved for, when it was celebrated early).
 */
function likelyDate(c: Dated, from: string): string {
  const last = occurrence(c, from).on;
  let y = Math.max(yearOf(from), yearOf(last) + 1);
  while (onYear(last, y) < from) y++;
  return onYear(last, y);
}
/** The day it is celebrated, the next time from `from` on. */
export const nextDay = (c: Dated, from: string): string => occurrence(c, from).day;
/**
 * `nextDay`, but for a movable celebration whose next date is not given yet its likely next date (`likelyDate`), which
 * is never past: the day a gift for it counts for (gifts/gifts.ts), so that one given meanwhile stays hidden from its
 * person until then (review of 6.2a). It is a guess, never kept with a gift (gifts.ts `keptOccasion`): the real date,
 * once given, counts instead, earlier or later.
 */
export const likelyDay = (c: Dated, from: string): string => (dateNeeded(c, from) ? likelyDate(c, from) : nextDay(c, from));

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

/** The day `n` days after `day` (YYYY-MM-DD). */
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** The wall-clock time in a zone as if it were UTC (for the offset). */
function wallClock(timeZone: string, at: number): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(at)).map((p) => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
}

/** The instant a day's `hour`:00 falls on in a time zone (the morning batch, ADR 0008); with `minute`, any time of it. */
export function atHour(day: string, hour: number, timeZone: string, minute = 0): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const want = Date.UTC(y, m - 1, d, hour, minute);
  let at = want - (wallClock(timeZone, want) - want);
  // Once more across a change of offset (summer time) between the guess and the answer.
  at = want - (wallClock(timeZone, at) - at);
  return new Date(at);
}
