// Words and numbers as people read them, in the page's language (ADR 0015): dates, lists and money come from `Intl`
// in the language's locale (i18n/index.tsx: `locale()`; English is `en-GB`), with Latin digits, the 24-hour clock and
// the day first for everyone. Where a language's own date does not put the day first (Malayalam: "2027 ഒക്‌ടോബർ 29"),
// the parts are put day, month, year. The few words around them ("on 26 Nov", "14:30 to 19:00") are catalogue
// messages, never pieces joined here.
import { BATCH_HOUR, askedOver, currentZone } from '@keepsake/contracts';
import type { Approx, Celebration } from './api';
import { locale, t } from './i18n';

const two = (n: number) => String(n).padStart(2, '0');

// Two zones (ADR 0017, slice 3.5). The household's (KEEPSAKE_TZ, from the household or a guest's page) is every rule's
// day: "You drew the names · 26 Nov" is the household's 26 Nov, as the days of its celebrations are, and a day chosen
// to give on or ask about is one of its days (`houseToday`). The reader's own (their saved zone, the device's while it is
// automatic; the household's for a guest) is the day they live on: the countdown, "today" on a birthday, how far off a
// notice's day is (`myToday`), as the server's `daysUntil` is. Every clock time names its zone (slice 1.2): where the
// device's zone shows another time, both are written, "19:00 for you (15:30 in Zurich)", and a time is typed in the
// device's zone (`fromZoned`). Every function also takes a zone of its own, which wins over the household's.
let zone: string | undefined;
/** The reader's own zone (their saved one), or undefined for a guest and before it is known: then the household's. */
let mine: string | undefined;
/** The name the admin typed for the household's place (`place_name`), or null for its zone's main city. */
let placeTyped: string | null = null;
const known = (tz: string | null | undefined) => { try { if (tz) new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return tz ?? undefined; } catch { return undefined; } };
/**
 * The household's time zone, once it is known (an unknown name leaves the device's), the name of its place, and the
 * reader's own zone (the person's saved one; none for a guest, who reads the household's day).
 */
export function setTimeZone(tz: string | null | undefined, place: string | null = null, reader: string | null = null) {
  zone = known(tz);
  mine = known(reader);
  placeTyped = place?.trim() || null;
}
export const timeZone = () => zone;
/** The zone the reader's own day is in: theirs, else the household's (else the device's). */
export const myZone = () => mine ?? zone;

/** A time zone as a person reads it: its main city ("Atlantic/Reykjavik" is Reykjavik; "America/Argentina/Buenos_Aires" is Buenos Aires, Argentina). */
export const zoneName = (tz: string) => tz.split('/').slice(1).reverse().join(', ').replace(/_/g, ' ') || tz.replace(/_/g, ' ');
/** The household's place as a clock time names it: "15:30 in {place}". */
export const placeName = () => placeTyped ?? (zone ? zoneName(zone) : '');

/** Whose clock a time is on: its zone (undefined: the device's) and the place a clock time names, "18:00 in {place}". */
export interface Clock { zone: string | undefined; place: string }
/**
 * A celebration's clock (ADR 0017, slice 3.8): its own zone where it has one other than the household's, named by the
 * place its host typed, else by its zone's main city ("18:00 in Tokyo (09:00 for you)"); else the household's. Its slot
 * times are wall-clock times on it, and a Google hand-off is in its zone.
 */
export function clockOf(c?: { timeZone: string | null; place: string | null } | null): Clock {
  let own: string | null = null;
  try { if (c?.timeZone && c.timeZone !== zone) { new Intl.DateTimeFormat('en-GB', { timeZone: c.timeZone }); own = c.timeZone; } } catch { own = null; }
  return own ? { zone: own, place: c!.place?.trim() || zoneName(own) } : { zone, place: placeName() };
}

let deviceSet: string | undefined;
/** This device's time zone, as the browser reports it under its current name (Kyiv, not Kiev; undefined where it reports none). */
export const deviceZone = (): string | undefined => {
  if (deviceSet) return deviceSet;
  try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; return z ? currentZone(z) : undefined; } catch { return undefined; }
};
/** Another device's zone for the tests (undefined: the browser's own again). */
export const setDeviceZone = (tz: string | undefined) => { deviceSet = tz; };

const formats = new Map<string, Intl.DateTimeFormat>();
/** One formatter per locale, options and zone, made once. */
function dtf(loc: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${loc}|${JSON.stringify(o)}`;
  let f = formats.get(k);
  if (!f) formats.set(k, f = new Intl.DateTimeFormat(loc, o));
  return f;
}

interface Parts { y: number; m: number; day: number; wd: number; h: number; min: number }
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** A YYYY-MM-DD calendar day as its parts; an instant (with a time) as the day and time it is in the zone (the device's without one). */
function parts(d: string | Date, tz: string | undefined): Parts {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const x = new Date(`${d}T00:00:00Z`);
    return { y: x.getUTCFullYear(), m: x.getUTCMonth(), day: x.getUTCDate(), wd: x.getUTCDay(), h: 0, min: 0 };
  }
  const x = typeof d === 'string' ? new Date(d) : d;
  // the device's zone, read as it is now (a formatter made once would keep the zone of the moment it was made)
  if (!tz) return { y: x.getFullYear(), m: x.getMonth(), day: x.getDate(), wd: x.getDay(), h: x.getHours(), min: x.getMinutes() };
  let f: Record<string, string>;
  try {
    f = Object.fromEntries(dtf('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(x).map((p) => [p.type, p.value]));
  } catch { return parts(x, undefined); }
  return { y: Number(f.year), m: Number(f.month) - 1, day: Number(f.day), wd: WEEKDAY_EN.indexOf(f.weekday!), h: Number(f.hour), min: Number(f.minute) };
}
// without the household's zone, the device's (one a test set, else the browser's own)
const at = (d: string | Date, tz?: string) => parts(d, tz ?? zone ?? deviceSet);

const ORDER = ['day', 'month', 'year'];
/** A calendar day (already in the right zone) written by `Intl` in the page's language, day first. */
function written(p: { y: number; m: number; day: number }, o: Intl.DateTimeFormatOptions): string {
  const noon = new Date(Date.UTC(p.y, p.m, p.day, 12));
  const f = dtf(locale(), { ...o, timeZone: 'UTC' });
  const ps = f.formatToParts(noon);
  const order = ps.map((x) => ORDER.indexOf(x.type)).filter((i) => i >= 0);
  if (order.every((x, i) => i === 0 || order[i - 1]! < x)) return f.format(noon);
  // a language whose own order is not day first: its own words, put day, month, year (the weekday before them)
  const v = (type: string) => ps.find((x) => x.type === type)?.value;
  return [v('weekday'), v('day'), v('month'), v('year')].filter(Boolean).join(' ');
}

/** The time of day, on the 24-hour clock with Latin digits: "18:05". */
const clock = (p: { h: number; min: number }) => `${two(p.h)}:${two(p.min)}`;

/** One `Intl` formatter of a kind per locale, made once (a page lists many rows). */
function perLocale<F>(make: (loc: string) => F): () => F {
  const made = new Map<string, F>();
  return () => {
    const loc = locale();
    let f = made.get(loc);
    if (!f) made.set(loc, f = make(loc));
    return f;
  };
}
const relative = perLocale((loc) => new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }));
const conjunction = perLocale((loc) => new Intl.ListFormat(loc, { type: 'conjunction' }));

/** "today", "tomorrow", "in 3 days", "yesterday", "3 days ago", in the page's language. */
export function inDays(n: number): string {
  return relative().format(n, 'day');
}

/** "25 Dec 2026": a calendar day in a sentence. */
export const mediumDate = (d: string, tz?: string) => written(at(d, tz), { day: 'numeric', month: 'short', year: 'numeric' });
/** "Fri, 25 Dec 2026": a celebration's day. */
export const weekdayDate = (d: string, tz?: string) => written(at(d, tz), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** "12 Jan": a day beside another one, or in the sidebar's Coming up. */
export const dayMonthShort = (d: string, tz?: string) => written(at(d, tz), { day: 'numeric', month: 'short' });
/** "26 Nov" (and its year when it is not this year): when something happened. */
export function day(d: string, now = new Date(), tz?: string): string {
  const p = at(d, tz);
  return written(p, p.y === at(now, tz).y ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}
/**
 * "Fri, 25 Dec 2026, 18:00": an instant. Where the device's zone shows another time than the household's, both:
 * "Fri, 25 Dec 2026, 19:00 for you (15:30 in Zurich)". With a zone of its own, that zone's only.
 */
export function dateTime(iso: string, tz?: string): string {
  if (tz) return t('format.dateTime', { date: weekdayDate(iso, tz), time: clock(at(iso, tz)) });
  return twoClocks(iso, (p) => written(p, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
}

const sameDay = (a: Parts, b: Parts) => a.y === b.y && a.m === b.m && a.day === b.day;
const shortDay = (p: Parts) => written(p, { day: 'numeric', month: 'short' });
/**
 * The instant in the device's zone and in the household's (or `there`, a celebration's own), or null where both read the
 * same (or the household's is not known).
 */
function zonesDiffer(iso: string | Date, there = zone): { mine: Parts; theirs: Parts } | null {
  if (!there) return null;
  const mine = parts(iso, deviceZone());
  const theirs = parts(iso, there);
  return sameDay(mine, theirs) && mine.h === theirs.h && mine.min === theirs.min ? null : { mine, theirs };
}
/**
 * An instant as a clock time, with the day `dateOf` writes in front when it is given: once where the zones agree, else
 * "{mine} for you ({theirs} in {place})". Where the two days differ, each time carries its day ("24 Dec, 23:30").
 */
function twoClocks(iso: string | Date, dateOf?: (p: Parts) => string): string {
  const z = zonesDiffer(iso);
  const write = (p: Parts, date?: (p: Parts) => string) => (date ? t('format.dateTime', { date: date(p), time: clock(p) }) : clock(p));
  if (!z) return write(at(iso), dateOf);
  const apart = !sameDay(z.mine, z.theirs);
  return t('clock.both', { mine: write(z.mine, dateOf ?? (apart ? shortDay : undefined)), theirs: write(z.theirs, apart ? shortDay : undefined), place: placeName() });
}
/** Whether this device's clock reads another time than the household's at an instant (now without one). */
export const clockDiffers = (instant: string | Date = new Date(), c: Clock = clockOf()) => zonesDiffer(instant, c.zone) !== null;
/** "18:00", or "19:00 for you (15:30 in Zurich)" where the device's zone shows another time. */
export const clockAt = (iso: string | Date) => twoClocks(iso);
/** The device's time of an instant ("04:30", or "24 Dec, 18:00" where its day is not the household's), or null where the zones agree. */
export function yourClock(iso: string | Date): string | null {
  const z = zonesDiffer(iso);
  return z ? (sameDay(z.mine, z.theirs) ? clock(z.mine) : t('format.dateTime', { date: shortDay(z.mine), time: clock(z.mine) })) : null;
}

/** The batch's hour as the household's clock reads it: "08:00". */
export const batchClock = () => clock({ h: BATCH_HOUR, min: 0 });
const ymd = (p: { y: number; m: number; day: number }) => `${p.y}-${two(p.m + 1)}-${two(p.day)}`;
/** The batch of a household day (YYYY-MM-DD) as an instant: 08:00 there. */
const batchOf = (on: string) => fromZoned(`${on}T${two(BATCH_HOUR)}:00`, zone);

/**
 * When the morning batch comes every day, with no day in it (a daily statement): "08:00", or where this device's clock
 * reads another, "14:30 for you (08:00 in Zurich)", "23:00 for you, the day before (08:00 in Zurich)".
 */
export function batchDaily(now = new Date()): string {
  if (!zone) return batchClock();
  const z = zonesDiffer(batchOf(houseToday(now)));
  if (!z) return batchClock();
  const ahead = Date.UTC(z.mine.y, z.mine.m, z.mine.day) - Date.UTC(z.theirs.y, z.theirs.m, z.theirs.day);
  const key = ahead < 0 ? 'clock.bothDayBefore' : ahead > 0 ? 'clock.bothDayAfter' : 'clock.both';
  return t(key, { mine: clock(z.mine), theirs: clock(z.theirs), place: placeName() });
}

/**
 * One delivery of the morning batch, its day in it: "25 Dec at 08:00", or where this device's clock reads another,
 * "24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich)" (the household's day said again only where it is another).
 * `on` is the household's day of the batch; `instant` the server's `arrivesAt` where it gives one.
 */
export function batchAt(on: string, instant?: string | null, now = new Date()): string {
  const when = instant ?? (zone ? batchOf(on) : null);
  const theirs = (withDay: boolean) => (withDay ? t('clock.dayAt', { date: day(on, now), time: batchClock() }) : batchClock());
  const z = when ? zonesDiffer(when) : null;
  if (!z) return theirs(true);
  const apart = !sameDay(z.mine, z.theirs);
  return t('clock.both', { mine: t('clock.dayAt', { date: day(ymd(z.mine), now), time: clock(z.mine) }), theirs: theirs(apart), place: placeName() });
}

/**
 * Whether the server's `instant` for the batch of household day `on` is later than that day's 08:00: the batch is due
 * and has not run (a failed one waiting to be tried again), so it comes shortly rather than at the hour (slice 1.6
 * review). Never while the household's zone is not known, as `batchAt` then writes the hour alone.
 */
export const batchOverdue = (on: string, instant: string) => zone !== undefined && Date.parse(instant) > Date.parse(batchOf(on));

/**
 * The promise of the ask sheet: a question asked now comes with tomorrow's batch (the household's tomorrow, the
 * server's `deliveryOf`). "Tomorrow at 08:00." where that is this device's tomorrow too, else the day said.
 */
export function batchPromise(now = new Date()): string {
  const on = addDays(houseToday(now), 1);
  if (!zone) return t('clock.batchTomorrow', { time: batchClock() });
  const when = batchOf(on);
  const z = zonesDiffer(when);
  if (!z) return t('clock.batchTomorrow', { time: batchClock() });
  const mineTomorrow = ymd(z.mine) === addDays(ymd(parts(now, deviceZone())), 1);
  return mineTomorrow && sameDay(z.mine, z.theirs)
    ? t('clock.batchTomorrow', { time: t('clock.both', { mine: clock(z.mine), theirs: clock(z.theirs), place: placeName() }) })
    : t('clock.batchOn', { when: batchAt(on, when, now) });
}

/**
 * Where this device's clock reads another time than the household's, when a household day (YYYY-MM-DD) ends here, as a
 * sentence with no date in it: "Days here end at midnight in Zurich: 15:00 for you." ("09:30 the next day for you"
 * where that midnight falls on the following day here); null where the clocks agree or the household's is not known.
 */
export function dayEnd(d: string): string | null {
  if (!zone) return null;
  const z = zonesDiffer(fromZoned(`${addDays(d, 1)}T00:00`, zone));
  if (!z) return null;
  const mine = ymd(z.mine);
  const key = mine > d ? 'clock.dayEndsNext' : mine < d ? 'clock.dayEndsBefore' : 'clock.dayEnds';
  return t(key, { place: placeName(), time: clock(z.mine) });
}

/**
 * "2026-12-24T19:00" (as a datetime-local field holds it) read in a zone (the device's without one), as an instant.
 * A time that summer time skips (02:30 on the morning clocks go forward) is the moment an hour later, as a browser
 * takes it; one that happens twice (clocks go back) is the first.
 */
export function fromZoned(local: string, tz?: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new RangeError(`not a local time: ${local}`);
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  // `Date.UTC` reads a year below 100 as 19xx: a datetime-local field holds "0026" while a year is half typed, and no
  // time anyone means is before the year 1000, so such a year is refused, as a year of five digits is
  if (y < 1000) throw new RangeError(`not a local time: ${local}`);
  const wanted = Date.UTC(y, mo - 1, d, h, mi);
  const where = tz ?? deviceZone();
  const offset = (ms: number) => { const p = parts(new Date(ms), where); return Date.UTC(p.y, p.m, p.day, p.h, p.min) - Math.floor(ms / 60_000) * 60_000; };
  // The zone's offsets a day either side of the wall time (read as if it were UTC) are every offset the real instant
  // can have, in any zone from UTC-12 to UTC+14, as long as the clocks do not change twice within a day. Each gives a
  // candidate; a candidate is the time only where its own offset is the one it was read with. A doubled time has two
  // (the earlier is the first), a skipped time none.
  const before = offset(wanted - 86_400_000);
  const after = offset(wanted + 86_400_000);
  const fits = [wanted - before, wanted - after].filter((at) => offset(at) === wanted - at).sort((a, b) => a - b);
  // a skipped time: read with the offset before the change, which lands as far past the change as it was typed
  return new Date(fits[0] ?? wanted - before).toISOString();
}
/** An instant as a datetime-local field holds it ("2026-12-24T19:00") in a zone (the device's without one). */
export function toZoned(iso: string, tz?: string): string {
  const p = parts(iso, tz ?? deviceZone());
  return `${p.y}-${two(p.m + 1)}-${two(p.day)}T${two(p.h)}:${two(p.min)}`;
}

/**
 * A household day something works through, to its end at midnight there: the day as `write` puts it ("26 December"),
 * and where this device's clock reads another time at that midnight, whose day it is and when it ends here: "26 December
 * in Zurich (15:00 for you)", "26 December in Zurich (27 Dec, 13:00 for you)". `end` is that midnight where it is known.
 */
export function throughDay(d: string, write: (d: string) => string = (x) => longDay(x), end?: string): string {
  if (!zone) return write(d);
  const z = zonesDiffer(end ?? fromZoned(`${addDays(d, 1)}T00:00`, zone));
  if (!z) return write(d);
  const time = ymd(z.mine) === d ? clock(z.mine) : t('format.dateTime', { date: shortDay(z.mine), time: clock(z.mine) });
  return t('clock.untilEnd', { date: write(d), place: placeName(), time });
}

/**
 * The last day something works that ends at an instant ("16 May"); with the time when that is within two days ("16 May,
 * 18:30"); both zones' where they differ, a day that ends at the household's midnight included (`throughDay`).
 */
export function until(iso: string, now = new Date(), tz?: string): string {
  const p = at(iso, tz);
  const on = (x: Date) => longDay(houseToday(x, tz), houseToday(now, tz));
  if (p.h === 0 && p.min === 0) {
    if (tz) return on(new Date(Date.parse(iso) - 1));
    return throughDay(houseToday(new Date(Date.parse(iso) - 1)), (d) => longDay(d, houseToday(now)), iso);
  }
  if (Date.parse(iso) - now.getTime() > 2 * 86_400_000) return on(new Date(iso));
  if (tz) return t('format.dateTime', { date: on(new Date(iso)), time: clock(p) });
  return twoClocks(iso, (x) => longDay(`${x.y}-${two(x.m + 1)}-${two(x.day)}`, houseToday(now)));
}
/** "today", "yesterday", or "on 26 Nov". */
export function ago(d: string, now = new Date(), tz?: string): string {
  const on = d.length === 10 ? d : houseToday(new Date(d), tz);
  const back = Math.round((Date.parse(houseToday(now, tz)) - Date.parse(on)) / 86_400_000);
  return back === 0 || back === 1 ? inDays(-back) : t('format.on', { date: day(on, now, tz) });
}

/** "24 December" (and its year when it is not this one or the next few months): a day written large. */
export function longDay(d: string, now = houseToday(), tz?: string): string {
  const far = Math.abs(Date.parse(d.slice(0, 10)) - Date.parse(now)) > 300 * 86_400_000;
  return written(at(d, tz), far ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' });
}
/** A birthday, "12 March 1985", or "12 March" when the year is not said. */
export const birthdayText = (b: string) => {
  const p = { y: b.length === 10 ? Number(b.slice(0, 4)) : 2000, m: Number(b.slice(-5, -3)) - 1, day: Number(b.slice(-2)) };
  return written(p, b.length === 10 ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' });
};
const weekday = (d: string, tz: string | undefined, style: 'long' | 'short') => { const p = at(d, tz); return dtf(locale(), { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(p.y, p.m, p.day, 12))); };
/** "Saturday" */
export const longWeekday = (d: string, tz?: string) => weekday(d, tz, 'long');
/** "Sat" */
export const shortWeekday = (d: string, tz?: string) => weekday(d, tz, 'short');
/** The twelve months' names, January first, as a picker lists them. */
export const monthNames = () => Array.from({ length: 12 }, (_, m) => dtf(locale(), { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m, 1, 12))));

// ---------- the calendar a day is chosen in; weeks start on Monday ----------
/** The heads of a calendar's columns, Monday first: two letters in a Latin script ("Mo", "lu"), the narrow form in another. */
export function weekHeads(): string[] {
  return Array.from({ length: 7 }, (_, i) => {
    const noon = new Date(Date.UTC(2024, 0, 1 + i, 12)); // 1 January 2024 was a Monday
    const short = dtf(locale(), { weekday: 'short', timeZone: 'UTC' }).format(noon).replace(/\.$/, '');
    return /^\p{Script=Latin}/u.test(short) ? short.slice(0, 2) : dtf(locale(), { weekday: 'narrow', timeZone: 'UTC' }).format(noon);
  });
}
/** The household's today (or the zone's), as YYYY-MM-DD: the day every rule reads. */
export function houseToday(now = new Date(), tz?: string): string { const p = at(now, tz); return `${p.y}-${two(p.m + 1)}-${two(p.day)}`; }
/** The reader's own today, as YYYY-MM-DD (ADR 0017): the day the server's `daysUntil` counts from; never a rule's. */
export const myToday = (now = new Date()): string => houseToday(now, mine);
/**
 * A celebration's next day on or after `from`, as the server works it out (celebrations/dates.ts `nextDate`): its date,
 * or for a yearly one typed in the past this year's day, or next year's once that has passed (29 February on the 28th).
 */
export function nextOn(date: string, yearly: boolean, from: string): string {
  if (!yearly || date >= from) return date;
  const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const on = (y: number) => `${y}${date.slice(4, 10) === '-02-29' && !leap(y) ? '-02-28' : date.slice(4, 10)}`;
  const year = Number(from.slice(0, 4));
  return on(year) >= from ? on(year) : on(year + 1);
}
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** "January 2027" of "2027-01" */
export const monthName = (m: string) => written({ y: Number(m.slice(0, 4)), m: Number(m.slice(5)) - 1, day: 1 }, { month: 'long', year: 'numeric' });
/** "Jan", "juil.": a month beside the year's line (its year said elsewhere). */
export const shortMonth = (m: string) => written({ y: Number(m.slice(0, 4)), m: Number(m.slice(5)) - 1, day: 1 }, { month: 'short' });
/** Every day of a month ("2027-01"), with its column (1 Monday to 7 Sunday). */
export function monthDays(m: string): { date: string; column: number }[] {
  const n = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => { const date = `${m}-${two(i + 1)}`; return { date, column: ((at(date).wd + 6) % 7) + 1 }; });
}

/**
 * "14:30 to 19:00", on the celebration's clock (`c`: its own zone, slice 3.8; the household's without one). Given its
 * day, where this device's clock reads another time, both: "18:00 to 22:30 for you (14:30 to 19:00 in Zurich)" (ADR 0017).
 * To a time before the one it starts at: into the night, the next day.
 */
export function slotTime(s: { from: string | null; to: string | null }, date?: string, c: Clock = clockOf()): string {
  const theirs = t('format.slot', { from: s.from ?? '', to: s.to ?? '' });
  if (!date || !c.zone || !s.from || !s.to) return theirs;
  const from = fromZoned(`${date}T${s.from}`, c.zone);
  const z = zonesDiffer(from, c.zone);
  if (!z) return theirs;
  const to = parts(fromZoned(`${s.to > s.from ? date : addDays(date, 1)}T${s.to}`, c.zone), deviceZone());
  const mine = t('format.slot', { from: clock(z.mine), to: clock(to) });
  return t('clock.both', { mine: sameDay(z.mine, z.theirs) ? mine : t('format.dateTime', { date: shortDay(z.mine), time: mine }), theirs, place: c.place });
}
/** "Alex, Robin and Sam", as the page's language lists names. */
export const listOf = (xs: string[]) => conjunction().format(xs);
const disjunction = perLocale((loc) => new Intl.ListFormat(loc, { type: 'disjunction' }));
/** "Robin or Anne": one of them, in the page's language. */
export const eitherOf = (xs: string[]) => disjunction().format(xs);

/** "4, 8 and 9 January", "30 January and 2 February" */
export function daysText(ds: string[]): string {
  return listOf(ds.map((d, i) => (ds[i + 1]?.slice(0, 7) === d.slice(0, 7) ? String(Number(d.slice(8))) : longDay(d))));
}

/** "from October 2026", for a dated profile part. */
export const since = (iso: string | null, tz?: string) => {
  if (!iso) return '';
  const p = at(iso, tz);
  return t('format.since', { month: monthName(`${p.y}-${two(p.m + 1)}`) });
};

export function fractionDigits(currency: string): number {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/**
 * "CHF 89.00" in English, "89,00 CHF" in French and German: with the currency's cents, as a price tag has them, and one
 * way per language whatever the device is set to (ADR 0015). `cents: false` leaves them out.
 */
export function money(minor: number, currency: string, cents = true): string {
  const digits = fractionDigits(currency);
  const shown = cents ? digits : 0;
  return new Intl.NumberFormat(locale(), { style: 'currency', currency, maximumFractionDigits: shown, minimumFractionDigits: shown }).format(minor / 10 ** digits);
}

/** A currency's name in the page's language ("Indian rupee", "roupie indienne"), or its code where the browser has none. */
export function currencyName(code: string): string {
  try { return new Intl.DisplayNames([locale()], { type: 'currency' }).of(code) ?? code; } catch { return code; }
}

/**
 * A country's name in the page's language ("Japan", "Japon", "Japan"), from its ISO code (a public holiday calendar's,
 * slice 6.2c), or the code where the browser has none.
 */
export function countryName(code: string): string {
  try { return new Intl.DisplayNames([locale()], { type: 'region' }).of(code) ?? code; } catch { return code; }
}

/** "CHF 129": without its cents when there are none, where a price is written large or beside a name. */
export const shortMoney = (minor: number, currency: string) => money(minor, currency, minor % 10 ** fractionDigits(currency) !== 0);

/**
 * "about CHF 46", or "about CHF 46 (rate of 12 Dec)" when the rate is not recent: a hint beside a price in another
 * currency than the reader's (slice 3.3a, ADR 0016), already rounded by the server. Never a price.
 */
export function aboutMoney(a: Approx): string {
  const amount = shortMoney(a.amountMinor, a.currency);
  return a.rateOf ? t('price.aboutDated', { amount, day: dayMonthShort(a.rateOf) }) : t('price.about', { amount });
}

/**
 * A draw's budget as the sentence before the one it goes with (slice 3.3b, ADR 0016): "About EUR 50.", or with about
 * what it is in the reader's currency, "About EUR 50 (about ¥8,000 for you)." and "(…, rate of 12 Dec)" when the rate
 * is not recent. `guest` picks the guest page's words, which a kid never reads.
 */
export function budgetAbout(minor: number, currency: string, a: Approx | undefined, guest = false): string {
  const amount = shortMoney(minor, currency);
  if (!a) return guest ? t('guest.drawBudget', { amount }) : t('draw.about', { amount });
  const mine = shortMoney(a.amountMinor, a.currency);
  if (a.rateOf) {
    const day = dayMonthShort(a.rateOf);
    return guest ? t('guest.drawBudgetForDated', { amount, mine, day }) : t('draw.aboutForDated', { amount, mine, day });
  }
  return guest ? t('guest.drawBudgetFor', { amount, mine }) : t('draw.aboutFor', { amount, mine });
}

/** A price as someone typed it: its minor units, and the currency it names ("€20": EUR), if it names one. */
export interface TypedPrice {
  minor: number;
  /** An ISO 4217 code, or a sign several currencies use ("$", "¥", "kr"): see `namesOther`. Null: it names none. */
  names: string | null;
}

/** The words and signs a typed price may carry before or after it, and the currency each names. */
const NAMES: Record<string, string> = {
  chf: 'CHF', sfr: 'CHF', franken: 'CHF', 'sfr.': 'CHF', fr: 'fr', 'fr.': 'fr', franc: 'fr', francs: 'fr',
  '€': 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', pound: 'GBP', pounds: 'GBP',
  '₹': 'INR', rs: 'rs', 'rs.': 'rs', rupee: 'rs', rupees: 'rs', '₨': 'rs',
  '$': '$', dollar: '$', dollars: '$', 'us$': 'USD', '¥': '¥', yen: 'JPY', '円': 'JPY', kr: 'kr', 'kr.': 'kr', '₩': 'KRW',
};
/**
 * The currencies a shared sign or word may mean: typed in one of them, it names the household's own ("Rs. 500" in
 * rupees of Pakistan, "20 francs" in CFA francs, "$500" in Argentine pesos).
 */
const SHARED: Record<string, readonly string[]> = {
  $: ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN', 'CLP', 'COP', 'ARS', 'UYU', 'TWD'], '¥': ['JPY', 'CNY'],
  kr: ['SEK', 'NOK', 'DKK', 'ISK'], rs: ['INR', 'PKR', 'LKR', 'NPR', 'MUR', 'SCR'], fr: ['CHF', 'XOF', 'XAF', 'XPF'],
};
let codes: Set<string> | undefined;
const nameOf = (mark: string): string | null | undefined => {
  if (!mark) return null;
  const m = mark.toLowerCase();
  if (NAMES[m]) return NAMES[m];
  // "20 CHF." as the server reads it: a point straight after a word's letters is the sentence's, not the amount's
  if (/\p{L}\.$/u.test(m)) return nameOf(m.slice(0, -1));
  codes ??= new Set(Intl.supportedValuesOf('currency'));
  return /^[a-z]{3}$/.test(m) && codes.has(m.toUpperCase()) ? m.toUpperCase() : undefined;
};

/**
 * The currency a typed price is in (slice 3.1, ADR 0016): the one it names ("₹1,299": INR, "45 €": EUR); for a sign
 * several currencies share ("$", "kr", "¥", "Rs", "francs") the first of `prefer` that shares it (the box's own
 * currency, then the household's, then the typist's: whoever has dollars is not asked which), else `ask` lists them;
 * one that names none is in `box`, the currency the box shows.
 */
export function currencyOf(p: TypedPrice, box: string | null, prefer: readonly (string | null | undefined)[] = []): string | null | { ask: readonly string[]; sign: string } {
  if (p.names === null) return box;
  const shared = SHARED[p.names];
  if (!shared) return p.names;
  return [box, ...prefer].find((c): c is string => !!c && shared.includes(c)) ?? { ask: shared, sign: p.names };
}

/** A typed price without the sign or word of its currency ("₹1,299" is "1,299"; "50.- CHF" is "50"), as a currency picked for it replaces them. */
export function withoutMark(text: string): string {
  const first = text.search(/\d/);
  if (first < 0) return text;
  let last = text.length - 1;
  while (!/\d/.test(text[last]!)) last--;
  return text.slice(first, last + 1);
}

/** Whether a typed price names another currency than `currency` ("₹1,299" where prices are in CHF). */
export const namesOther = (p: TypedPrice, currency: string) => p.names !== null && p.names !== currency && !SHARED[p.names]?.includes(currency);

/**
 * What someone typed as a price, in minor units: "24", "12,5", "50.-", "1'299.50", "39,90", "1 299,50", "1,29,900",
 * "CHF 20", "20 francs", "₹1,299". Null when nothing is typed; undefined when it is not a price. A comma or point
 * followed by one or two digits at the end is the decimal one; three digits after it group thousands ("1,299"), in
 * threes or as India groups them. Read as the server reads a shop page's price (`minorUnits`, preview.ts): the two are
 * held to the same amounts in contracts/amounts.json (ADR 0016).
 */
export function parseMoney(text: string, currency: string): TypedPrice | null | undefined {
  const s = text.trim();
  if (!s) return null;
  const first = s.search(/\d/);
  if (first < 0) return undefined;
  let last = s.length - 1;
  while (!/\d/.test(s[last]!)) last--;
  // "50.-": no minor units; the dash and the separator before it are neither the amount nor a currency
  const after = s.slice(last + 1).replace(/^\s*[.,]?\s*[-\u2013\u2014]+/, '').trim();
  const before = s.slice(0, first).trim();
  if (before && after) return undefined;
  const names = nameOf(before || after);
  if (names === undefined) return undefined;
  const core = s.slice(first, last + 1);
  // a currency with no minor units (yen, won) has no fraction to round: "1.5" there is a typo, not ¥2
  if (fractionDigits(currency) === 0 && /[.,](?:[1-9]\d?|0[1-9])$/.test(core.replace(/[\s'\u2019]/g, ''))) return undefined;
  const minor = amountIn(core, currency);
  return minor === null ? undefined : { minor, names };
}

/** The largest amount Keepsake keeps, in minor units (the server's `MONEY_MAX`). */
const MONEY_MAX = 100_000_000_000;

/** Digits and separators ("1'299.50") in the currency's minor units, or null: `minorUnits` without the marks. */
function amountIn(core: string, currency: string): number | null {
  const s = core.replace(/[\s'\u2019]/g, '');
  if (!/^\d+([.,]\d+)*$/.test(s)) return null;
  const groups = s.split(/[.,]/);
  const seps = s.replace(/\d/g, '').split('');
  const digits = fractionDigits(currency);
  const lastLen = groups.at(-1)!.length;
  // a currency with three minor digits (KWD) writes three after its only "." ("12.345")
  const dinars = digits >= 3 && seps.at(-1) === '.' && seps.indexOf('.') === seps.length - 1 && lastLen <= digits;
  const frac = groups.length > 1 && (lastLen <= 2 || dinars) ? groups.pop()! : null;
  const rest = groups.slice(1);
  const threes = rest.every((g) => g.length === 3);
  const lakhs = groups[0]!.length <= 2 && rest.at(-1)?.length === 3 && rest.slice(0, -1).every((g) => g.length === 2);
  // "0.500", "0,299": a first group of thousands never starts with a zero; read as CHF 500 it would be a typo kept
  if (groups[0]!.length > 12 || !(threes || lakhs) || (rest.length > 0 && groups[0]!.startsWith('0'))) return null;
  const whole = groups.join('');
  const cents = (frac ?? '').padEnd(Math.max(digits, 2), '0');
  const n = digits === 0 ? Math.round(Number(`${whole}.${cents}`)) : Number(whole) * 10 ** digits + Number(cents.slice(0, digits));
  return Number.isSafeInteger(n) && n <= MONEY_MAX ? n : null;
}

/** Whether `minor` looks like a price typed in another currency: over 2,000 of the currency's units, or its `ASKED_OVER`. */
export const isBigAmount = (minor: number, currency: string) => minor > askedOver(currency) * 10 ** fractionDigits(currency);

/** An amount as it is typed back into a box: "129", "129.50", never "129.00". */
export const toMoneyText = (minor: number | null, currency: string | null) => {
  if (minor === null || !currency) return '';
  const digits = fractionDigits(currency);
  return digits && minor % 10 ** digits !== 0 ? (minor / 10 ** digits).toFixed(digits) : String(Math.round(minor / 10 ** digits));
};

export const host = (link: string) => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** "Fri, 25 Dec 2026 · at Avó’s": a celebration's day and place. */
export const celebrationLine = (c: Celebration) => [weekdayDate(c.nextDate), c.place].filter(Boolean).join(' · ');
