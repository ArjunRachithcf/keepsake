// Words and numbers as people read them, in the page's language (ADR 0015): dates, lists and money come from `Intl`
// in the language's locale (i18n/index.tsx: `locale()`; English is `en-GB`), with Latin digits, the 24-hour clock and
// the day first for everyone. Where a language's own date does not put the day first (Malayalam: "2027 ഒക്‌ടോബർ 29"),
// the parts are put day, month, year. The few words around them ("on 26 Nov", "14:30 to 19:00") are catalogue
// messages, never pieces joined here.
import type { Celebration } from './api';
import { locale, t } from './i18n';

const two = (n: number) => String(n).padStart(2, '0');

// Every instant is written in the household's time zone (KEEPSAKE_TZ, from the household or a guest's page), never
// the device's: "You drew the names · 26 Nov" is the household's 26 Nov, as the days of its celebrations are. Every
// function also takes a zone of its own (ADR 0017), which wins over the household's.
let zone: string | undefined;
/** The household's time zone, once it is known (an unknown name leaves the device's). */
export function setTimeZone(tz: string | null | undefined) {
  try { if (tz) new Intl.DateTimeFormat('en-GB', { timeZone: tz }); zone = tz ?? undefined; } catch { zone = undefined; }
}
export const timeZone = () => zone;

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
const at = (d: string | Date, tz?: string) => parts(d, tz ?? zone);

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
/** "Fri, 25 Dec 2026, 18:00": an instant, in the household's time. */
export function dateTime(iso: string, tz?: string): string {
  return t('format.dateTime', { date: weekdayDate(iso, tz), time: clock(at(iso, tz)) });
}

/** The last day something works that ends at an instant ("16 May"); with the time when that is within two days ("16 May, 18:30"). */
export function until(iso: string, now = new Date(), tz?: string): string {
  const p = at(iso, tz);
  const on = (x: Date) => longDay(today(x, tz), today(now, tz));
  if (p.h === 0 && p.min === 0) return on(new Date(Date.parse(iso) - 1));
  if (Date.parse(iso) - now.getTime() > 2 * 86_400_000) return on(new Date(iso));
  return t('format.dateTime', { date: on(new Date(iso)), time: clock(p) });
}
/** "today", "yesterday", or "on 26 Nov". */
export function ago(d: string, now = new Date(), tz?: string): string {
  const on = d.length === 10 ? d : today(new Date(d), tz);
  const back = Math.round((Date.parse(today(now, tz)) - Date.parse(on)) / 86_400_000);
  return back === 0 || back === 1 ? inDays(-back) : t('format.on', { date: day(on, now, tz) });
}

/** "24 December" (and its year when it is not this one or the next few months): a day written large. */
export function longDay(d: string, now = today(), tz?: string): string {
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
/** The household's today (or the zone's), as YYYY-MM-DD. */
export function today(now = new Date(), tz?: string): string { const p = at(now, tz); return `${p.y}-${two(p.m + 1)}-${two(p.day)}`; }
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

/** "14:30 to 19:00" */
export const slotTime = (s: { from: string | null; to: string | null }) => t('format.slot', { from: s.from ?? '', to: s.to ?? '' });
/** "16th" */
export const ordinal = (n: number) => t('format.ordinal', { n });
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

/** "CHF 129": without its cents when there are none, where a price is written large or beside a name. */
export const shortMoney = (minor: number, currency: string) => money(minor, currency, minor % 10 ** fractionDigits(currency) !== 0);

/** A price as someone typed it: its minor units, and the currency it names ("€20": EUR), if it names one. */
export interface TypedPrice {
  minor: number;
  /** An ISO 4217 code, or a sign several currencies use ("$", "¥", "kr"): see `namesOther`. Null: it names none. */
  names: string | null;
}

/** The words and signs a typed price may carry before or after it, and the currency each names. */
const NAMES: Record<string, string> = {
  chf: 'CHF', fr: 'CHF', sfr: 'CHF', franc: 'CHF', francs: 'CHF', franken: 'CHF', 'fr.': 'CHF', 'sfr.': 'CHF',
  '€': 'EUR', euro: 'EUR', euros: 'EUR', '£': 'GBP', pound: 'GBP', pounds: 'GBP',
  '₹': 'INR', rs: 'INR', 'rs.': 'INR', rupee: 'INR', rupees: 'INR', '₨': 'INR',
  '$': '$', dollar: '$', dollars: '$', 'us$': 'USD', '¥': '¥', yen: 'JPY', '円': 'JPY', kr: 'kr', 'kr.': 'kr', '₩': 'KRW',
};
/** The currencies a shared sign may mean: typed in one of them, it names the household's own. */
const SHARED: Record<string, readonly string[]> = {
  $: ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD', 'MXN'], '¥': ['JPY', 'CNY'], kr: ['SEK', 'NOK', 'DKK', 'ISK'],
};
let codes: Set<string> | undefined;
const nameOf = (mark: string): string | null | undefined => {
  if (!mark) return null;
  const m = mark.toLowerCase();
  if (NAMES[m]) return NAMES[m];
  codes ??= new Set(Intl.supportedValuesOf('currency'));
  return /^[a-z]{3}$/.test(m) && codes.has(m.toUpperCase()) ? m.toUpperCase() : undefined;
};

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
  const minor = amountIn(s.slice(first, last + 1), currency);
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
  if (groups[0]!.length > 12 || !(threes || lakhs)) return null;
  const whole = groups.join('');
  const cents = (frac ?? '').padEnd(Math.max(digits, 2), '0');
  const n = digits === 0 ? Math.round(Number(`${whole}.${cents}`)) : Number(whole) * 10 ** digits + Number(cents.slice(0, digits));
  return Number.isSafeInteger(n) && n <= MONEY_MAX ? n : null;
}

/**
 * Where 2,000 of a currency's units buys little (¥2,000, ₹2,000), the units a price may reach before it is asked about:
 * about what 2,000 francs, euros or dollars buy, rounded, until rates arrive (slice 3.1, ADR 0016).
 */
const BIG: Record<string, number> = {
  JPY: 300_000, KRW: 3_000_000, INR: 200_000, CNY: 15_000, HKD: 20_000, TWD: 70_000, THB: 80_000, PHP: 130_000,
  IDR: 40_000_000, VND: 60_000_000, SEK: 25_000, NOK: 25_000, DKK: 15_000, ISK: 300_000, PLN: 10_000, CZK: 50_000,
  HUF: 800_000, MXN: 40_000, BRL: 12_000, ZAR: 40_000, CLP: 2_000_000, COP: 9_000_000,
};

/** Whether `minor` looks like a price typed in another currency: over 2,000 of the currency's units, or its `BIG`. */
export const isBigAmount = (minor: number, currency: string) => minor > (BIG[currency] ?? 2000) * 10 ** fractionDigits(currency);

/** An amount as it is typed back into a box: "129", "129.50", never "129.00". */
export const toMoneyText = (minor: number | null, currency: string | null) => {
  if (minor === null || !currency) return '';
  const digits = fractionDigits(currency);
  return digits && minor % 10 ** digits !== 0 ? (minor / 10 ** digits).toFixed(digits) : String(Math.round(minor / 10 ** digits));
};

export const host = (link: string) => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; } };

/** "Fri, 25 Dec 2026 · at Avó’s": a celebration's day and place. */
export const celebrationLine = (c: Celebration) => [weekdayDate(c.nextDate), c.place].filter(Boolean).join(' · ');
