// Celebration dates (ADR 0007): a yearly one (birthdays, Christmas) comes back on the same day every year; 29 February
// falls on 28 February in other years. Pure functions over YYYY-MM-DD strings, in the household's time zone.

const DAY = 86_400_000;

const ZONE_NAME = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

// The names ICU still writes the old way, and the current IANA name for each (newer runtimes already write the new one,
// so this is a no-op there). Every other zone is stored as Intl resolves it.
export const RENAMED: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Europe/Kiev': 'Europe/Kyiv', 'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk', 'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei', 'Africa/Asmera': 'Africa/Asmara', 'America/Coral_Harbour': 'America/Atikokan',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Catamarca': 'America/Argentina/Catamarca', 'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza', 'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
};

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
    return RENAMED[resolved] ?? resolved;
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

/** The celebration's next date on or after `from`: its date, or for a yearly one its next return (never before its first date). */
export function nextDate(date: string, recurrence: 'none' | 'yearly', from: string): string {
  if (recurrence === 'none' || date >= from) return date;
  const year = Number(from.slice(0, 4));
  const thisYear = onYear(date, year);
  return thisYear >= from ? thisYear : onYear(date, year + 1);
}

/** A celebration's days, and the one it is celebrated on instead, this once (celebrations/days.ts). */
export interface Dated { date: string; recurrence: 'none' | 'yearly'; movedFor?: string | null; movedTo?: string | null }
/** The next time it comes, from `from` on: `on`, its own day, and `day`, when it is celebrated (the same unless moved). */
export function occurrence(c: Dated, from: string): { on: string; day: string } {
  const n = nextDate(c.date, c.recurrence, from);
  if (c.recurrence === 'none' || !c.movedFor || !c.movedTo || n < c.movedFor) return { on: n, day: n };
  if (c.movedTo >= from) return { on: c.movedFor, day: c.movedTo };
  // Celebrated early, and its own day is still to come: it has been, so the next is a year on.
  const next = n === c.movedFor ? nextDate(c.date, 'yearly', addDays(n, 1)) : n;
  return { on: next, day: next };
}
/** The day it is celebrated, the next time from `from` on. */
export const nextDay = (c: Dated, from: string): string => occurrence(c, from).day;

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
