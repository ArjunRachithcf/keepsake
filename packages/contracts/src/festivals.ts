// The festivals whose date moves, and their dates (slice 6.2b, ADR 0019): computed rules for the ones a rule gives
// (Easter and the days counted from it, each country's Mother's and Father's Day, Thanksgiving), and a shipped table
// with a source per date for the ones that follow a lunar or lunisolar calendar (Diwali and the like). Pure, shared by
// the server (celebrations/dates.ts `dateIn`, the morning batch) and the form (the festival picked, its next date).
// A festival's name is the catalogue's `festival.<key>` (packages/i18n), in the reader's language.

/** Where a date of a festival comes from: a rule worked out here, or the shipped table (`celebration_date.source`). */
export type FestivalSource = 'rule' | 'table';

/**
 * A festival of the shipped table: one date a year, with where it was read. A year the table does not hold has no
 * date here, and its host is asked (`date_needed`), as for a movable celebration with no festival.
 */
interface TableFestival { kind: 'table'; dates: Readonly<Record<number, string>>; source: string }
/** A festival a rule gives, any year from 1900 to 2200; `source`: where the rule is written. */
interface RuleFestival { kind: 'rule'; date: (year: number) => string; source: string }

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** The weekday of a day, 0 for Sunday. */
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
/** The `n`th `wd` (0 Sunday … 6 Saturday) of a month. */
const nth = (y: number, m: number, wd: number, n: number) => ymd(y, m, 1 + ((wd - weekday(y, m, 1) + 7) % 7) + (n - 1) * 7);
/** The last `wd` of a month. */
function last(y: number, m: number, wd: number): string {
  const end = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return ymd(y, m, end - ((weekday(y, m, end) - wd + 7) % 7));
}

/** Western Easter Sunday in the Gregorian calendar (the anonymous Gregorian computus, Meeus/Jones/Butcher). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return ymd(y, Math.floor(n / 31), (n % 31) + 1);
}
/** Orthodox Easter Sunday (the Julian computus, Meeus), as a Gregorian date. */
export function orthodoxEaster(y: number): string {
  const d = (19 * (y % 19) + 15) % 30, e = (2 * (y % 4) + 4 * (y % 7) - d + 34) % 7, n = d + e + 114;
  // The Julian calendar is 13 days behind from 1900 to 2099, 14 from 2100 to 2199.
  return shift(ymd(y, Math.floor(n / 31), (n % 31) + 1), Math.floor(y / 100) - Math.floor(y / 400) - 2);
}
const fromEaster = (n: number) => (y: number) => shift(easter(y), n);
/**
 * Mother's Day in France: the last Sunday of May, or the first Sunday of June when that is Pentecost (2023: 4 June).
 */
export function mothersDayFrance(y: number): string {
  const day = last(y, 5, 0);
  return day === shift(easter(y), 49) ? nth(y, 6, 0, 1) : day;
}

const COMPUTUS = 'The Gregorian computus (Meeus, Astronomical Algorithms, 1991, ch. 8)';
const TAD = (path: string) => `timeanddate.com/holidays/${path}, read 2026-12-30 (preliminary dates as it marks them)`;

/** Every festival Keepsake knows, by key (`celebration.festival`). The order is the picker's. */
export const FESTIVALS = {
  easter: { kind: 'rule', date: easter, source: COMPUTUS },
  good_friday: { kind: 'rule', date: fromEaster(-2), source: `${COMPUTUS}: two days before Easter` },
  easter_monday: { kind: 'rule', date: fromEaster(1), source: `${COMPUTUS}: the day after Easter` },
  ascension: { kind: 'rule', date: fromEaster(39), source: `${COMPUTUS}: 39 days after Easter` },
  pentecost: { kind: 'rule', date: fromEaster(49), source: `${COMPUTUS}: 49 days after Easter` },
  whit_monday: { kind: 'rule', date: fromEaster(50), source: `${COMPUTUS}: 50 days after Easter` },
  orthodox_easter: { kind: 'rule', date: orthodoxEaster, source: 'The Julian computus (Meeus, Astronomical Algorithms, 1991, ch. 8), 13 days added from 1900 to 2099' },
  mothers_day: { kind: 'rule', date: (y) => nth(y, 5, 0, 2), source: 'The second Sunday of May (Switzerland, Germany, Austria, Italy, the United States, Canada, India, Australia…)' },
  mothers_day_fr: { kind: 'rule', date: mothersDayFrance, source: 'Code de l’action sociale et des familles, art. R215-1 (law of 24 May 1950): the last Sunday of May, the first Sunday of June when that is Pentecost' },
  mothering_sunday: { kind: 'rule', date: fromEaster(-21), source: `${COMPUTUS}: the fourth Sunday of Lent, three weeks before Easter (the United Kingdom, Ireland)` },
  fathers_day: { kind: 'rule', date: (y) => nth(y, 6, 0, 3), source: 'The third Sunday of June (France, the United States, the United Kingdom, Canada, India…)' },
  fathers_day_ch: { kind: 'rule', date: (y) => nth(y, 6, 0, 1), source: 'The first Sunday of June (Switzerland)' },
  fathers_day_de: { kind: 'rule', date: fromEaster(39), source: `${COMPUTUS}: Ascension Day, Vatertag (Germany)` },
  thanksgiving_us: { kind: 'rule', date: (y) => nth(y, 11, 4, 4), source: 'The fourth Thursday of November (5 U.S.C. § 6103)' },
  thanksgiving_ca: { kind: 'rule', date: (y) => nth(y, 10, 1, 2), source: 'The second Monday of October (Holidays Act, R.S.C. 1985, c. H-5)' },
  diwali: { kind: 'table', source: `${TAD('india/diwali')}; 2027, 2028, 2029 and 2031 also drikpanchang.com (Lakshmi Puja), read 2026-12-30`, dates: {
    2021: '2021-11-04', 2022: '2022-10-24', 2023: '2023-11-12', 2024: '2024-10-31', 2025: '2025-10-20', 2026: '2026-11-08',
    2027: '2027-10-29', 2028: '2028-10-17', 2029: '2029-11-05', 2030: '2030-10-26', 2031: '2031-11-14',
  } },
  holi: { kind: 'table', source: TAD('india/holi'), dates: {
    2021: '2021-03-29', 2022: '2022-03-18', 2023: '2023-03-08', 2024: '2024-03-25', 2025: '2025-03-14', 2026: '2026-03-04',
    2027: '2027-03-22', 2028: '2028-03-11', 2029: '2029-03-01', 2030: '2030-03-20', 2031: '2031-03-09',
  } },
  raksha_bandhan: { kind: 'table', source: TAD('india/raksha-bandhan'), dates: {
    2021: '2021-08-22', 2022: '2022-08-11', 2023: '2023-08-30', 2024: '2024-08-19', 2025: '2025-08-09', 2026: '2026-08-28',
    2027: '2027-08-17', 2028: '2028-08-05', 2029: '2029-08-23', 2030: '2030-08-13', 2031: '2031-08-02',
  } },
  onam: { kind: 'table', source: `${TAD('india/onam')}: Thiruvonam`, dates: {
    2021: '2021-08-21', 2022: '2022-09-08', 2023: '2023-08-29', 2024: '2024-09-15', 2025: '2025-09-05', 2026: '2026-08-26',
    2027: '2027-09-12', 2028: '2028-09-01', 2029: '2029-08-22', 2030: '2030-09-09', 2031: '2031-08-30',
  } },
  lunar_new_year: { kind: 'table', source: TAD('china/spring-festival'), dates: {
    2021: '2021-02-12', 2022: '2022-02-01', 2023: '2023-01-22', 2024: '2024-02-10', 2025: '2025-01-29', 2026: '2026-02-17',
    2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-03', 2031: '2031-01-23',
  } },
  hanukkah: { kind: 'table', source: 'hebcal.com/holidays/chanukah, read 2026-12-30: the evening the first candle is lit', dates: {
    2026: '2026-12-04', 2027: '2027-12-24', 2028: '2028-12-12', 2029: '2029-12-01', 2030: '2030-12-20', 2031: '2031-12-09',
  } },
} as const satisfies Record<string, RuleFestival | TableFestival>;

export type FestivalKey = keyof typeof FESTIVALS;
export const FESTIVAL_KEYS = Object.keys(FESTIVALS) as FestivalKey[];
export const isFestival = (key: unknown): key is FestivalKey => typeof key === 'string' && Object.hasOwn(FESTIVALS, key);

/**
 * A festival's date in a year, and where it comes from; null for a key Keepsake does not know (a later release's,
 * read by an older one) or a year its table does not hold.
 */
export function festivalDate(key: string | null | undefined, year: number): { date: string; source: FestivalSource } | null {
  if (!isFestival(key) || !Number.isInteger(year) || year < 1900 || year > 2200) return null;
  const f: RuleFestival | TableFestival = FESTIVALS[key];
  if (f.kind === 'rule') return { date: f.date(year), source: 'rule' };
  const date = f.dates[year];
  return date ? { date, source: 'table' } : null;
}
/** A festival's next date on or after `from` (YYYY-MM-DD), this year's or next year's; null when none is known. */
export function festivalNext(key: string | null | undefined, from: string): string | null {
  const year = Number(from.slice(0, 4));
  for (const y of [year, year + 1]) {
    const d = festivalDate(key, y);
    if (d && d.date >= from) return d.date;
  }
  return null;
}
/** The last year the shipped table holds a date for (null for a festival a rule gives, or not known). */
export function festivalUntil(key: string | null | undefined): number | null {
  if (!isFestival(key)) return null;
  const f: RuleFestival | TableFestival = FESTIVALS[key];
  return f.kind === 'table' ? Math.max(...Object.keys(f.dates).map(Number)) : null;
}

/** A name compared as typed: one way to write an accent (NFC), lower case, single spaces, one apostrophe. */
const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/[’`]/g, '\'').replace(/\s+/g, ' ').trim();
/** Someone's or a couple's own day, on its date whatever festival its name also says ("Ada's birthday at Easter"). */
const OWN_DAY = /birthday|anniversary|anniversaire|name day|geburtstag|namenstag|hochzeitstag|jahrestag|जन्मदिन|सालगिरह|वर्षगांठ|പിറന്നാൾ|വാർഷികം/u;
/** A Latin name counts only as a whole word ("holiday" is not Holi). */
const word = (s: string) => new RegExp(`(?<![\\p{L}])(?:${s})(?![\\p{L}\\p{M}])`, 'u');
/**
 * Names of the festivals, in the languages Keepsake is written in (English, French, German, Hindi, Malayalam), each
 * with the festivals it may mean, likeliest first: the first that matches decides. "Fête des mères" is France's and
 * French-speaking Switzerland's (the second Sunday of May), so both; a date typed chooses between them (`festivalFor`).
 */
const NAMES: readonly (readonly [RegExp, readonly FestivalKey[]])[] = [
  [word('orthodox easter|p[âa]ques? orthodoxes?|orthodoxe[sn]? ostern'), ['orthodox_easter']],
  [word('good friday|vendredi saint|karfreitag'), ['good_friday']],
  [word('easter monday|lundi de p[âa]ques|ostermontag'), ['easter_monday']],
  [word('whit ?monday|pentecost monday|lundi de pentec[ôo]te|pfingstmontag'), ['whit_monday']],
  [/ऑर्थोडॉक्स ईस्टर|ഓർത്തഡോക്സ് ഈസ്റ്റർ/u, ['orthodox_easter']],
  [/गुड फ्राइडे|ദുഃഖവെള്ളി/u, ['good_friday']],
  [/ईस्टर मंडे|ഈസ്റ്റർ തിങ്കൾ/u, ['easter_monday']],
  [word('mothering sunday'), ['mothering_sunday']],
  // "Pâques" only: "la Pâque" (singular) is Passover, "Pâque juive"
  [word('easter|p[âa]ques|ostern|ostersonntag'), ['easter', 'easter_monday', 'good_friday', 'orthodox_easter']],
  [/ईस्टर|ഈസ്റ്റർ/u, ['easter', 'easter_monday', 'good_friday', 'orthodox_easter']],
  [word('ascension(?: day)?|auffahrt|christi himmelfahrt|himmelfahrt'), ['ascension']],
  [word('pentecost|whitsun(?:day)?|whit sunday|pentec[ôo]te|pfingsten|pfingstsonntag'), ['pentecost', 'whit_monday']],
  [word('f[êe]te des m[èe]res'), ['mothers_day_fr', 'mothers_day']],
  [word('mother(?:\'s|s\'?)? day|muttertag'), ['mothers_day', 'mothers_day_fr', 'mothering_sunday']],
  [/मदर्स डे|मातृ दिवस|മാതൃദിനം/u, ['mothers_day', 'mothers_day_fr', 'mothering_sunday']],
  [word('vatertag'), ['fathers_day_de', 'fathers_day_ch']],
  [word('f[êe]te des p[èe]res'), ['fathers_day', 'fathers_day_ch']],
  [word('father(?:\'s|s\'?)? day'), ['fathers_day', 'fathers_day_ch', 'fathers_day_de']],
  [/फ़ादर्स डे|फादर्स डे|पितृ दिवस|പിതൃദിനം/u, ['fathers_day', 'fathers_day_ch', 'fathers_day_de']],
  [word('action de gr[âa]ces?'), ['thanksgiving_ca', 'thanksgiving_us']],
  [word('thanksgiving'), ['thanksgiving_us', 'thanksgiving_ca']],
  [/थैंक्सगिविंग|താങ്ക്സ്ഗിവിംഗ്/u, ['thanksgiving_us', 'thanksgiving_ca']],
  [word('diwali|deepavali|divali'), ['diwali']],
  [/दिवाली|दीपावली|ദീപാവലി/u, ['diwali']],
  [word('holi'), ['holi']],
  [/होली|ഹോളി/u, ['holi']],
  [word('raksha ?bandhan|rakhi'), ['raksha_bandhan']],
  [/रक्षा ?बंधन|राखी|രക്ഷാ ?ബന്ധൻ/u, ['raksha_bandhan']],
  [word('onam|thiruvonam'), ['onam']],
  [/ओणम|ഓണം|തിരുവോണം/u, ['onam']],
  [word('lunar new year|chinese new year|spring festival|nouvel an chinois|nouvel an lunaire|chinesisches neujahr(?:sfest)?|mondneujahr'), ['lunar_new_year']],
  [word('hanukk?ah|chanukk?ah|hanouk?ka'), ['hanukkah']],
];

/** The festivals a celebration's name may mean, likeliest first; none for someone's own day or any other name. */
export function festivalsNamed(name: string): FestivalKey[] {
  const n = plain(name);
  if (n === '' || OWN_DAY.test(n)) return [];
  return [...(NAMES.find(([re]) => re.test(n))?.[1] ?? [])];
}
/**
 * The festival a name means, with a date typed: the first of `festivalsNamed` that falls on that date that year, else
 * the likeliest; null for a name that says none.
 */
export function festivalFor(name: string, date?: string | null): FestivalKey | null {
  const keys = festivalsNamed(name);
  const on = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? keys.find((k) => festivalDate(k, Number(date.slice(0, 4)))?.date === date) : undefined;
  return on ?? keys[0] ?? null;
}
/** The festival a name means that falls on this date that year: null when none does (`festivalFor` without a guess). */
export function festivalOn(name: string, date: string): FestivalKey | null {
  return festivalsNamed(name).find((k) => festivalDate(k, Number(date.slice(0, 4)))?.date === date) ?? null;
}

/**
 * How far a public calendar's date may be from the shipped table's and still be that festival's (Diwali a day apart
 * from the table's in some calendars). A festival a rule gives is its calendar's only on the rule's own date: a
 * calendar's other date is another observance of that name (Romania's Mother's Day on the first Sunday of May, Greece's
 * Orthodox Good Friday), never a disagreement (review of 6.2c).
 */
export const HOLIDAY_SLACK_DAYS = 3;
const apart = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
/** An Orthodox observance ("Orthodox Good Friday", "Orthodox Pentecost") is never a western festival's. */
const ORTHODOX = /(?<![\p{L}])orthodox/iu;
/** What a calendar adds to a name that says nothing of the day: "Diwali (regional holiday)", "(tentative)", "(half-day)". */
const ASIDE = /\((?:regional holiday|tentative|half-day)\)/giu;
/**
 * A name about another day than the festival's own, never taken for it (review of 6.2c): its eve ("Chinese New Year's
 * Eve"), a further day ("Second Day of Lunar New Year", "Hanukkah (Day 2)"), a day off or holiday in its stead ("Day off
 * for Diwali/Deepavali", "Spring Festival Holiday"), an observed or substitute day, the day after or following.
 */
const OTHER_DAY = /(?<![\p{L}])(?:eve|day \d+|(?:second|third|fourth|fifth|sixth|seventh|eighth) day|day off|holiday|observed|substitute|(?:weekday|day) (?:after|following)|golden week)(?![\p{L}])/iu;
/**
 * Festivals whose calendars count their days from the first whole day, where Keepsake's date is the evening before:
 * Google lists "Hanukkah (Day 1)" to "(Day 8)" from the day after the first candle is lit (hebcal's date, the table's).
 * Only the first day's event counts for them, a day earlier; any other of their events is another day (review of 6.2c).
 */
const FROM_EVENING_BEFORE: ReadonlySet<FestivalKey> = new Set(['hanukkah']);
const FIRST_DAY = /\(day 1\)|(?<![\p{L}])first day of(?![\p{L}])/iu;

/**
 * The festivals a public holiday calendar gives (slice 6.2c), by festival and year. An event about another day than a
 * festival's own (`OTHER_DAY`) is none; each other event whose name says a festival (`festivalsNamed`, read in English
 * as the calendars are asked for; a name that says Orthodox only Orthodox Easter) is the one of those festivals whose
 * own date it is ("Mother's Day" on the last Sunday of May is France's, "Easter Sunday" on Orthodox Easter is that
 * one), else, for a festival of the shipped table, the likeliest whose own date that year is within
 * `HOLIDAY_SLACK_DAYS` (a calendar a day apart from the table), else, in a year the table does not hold, the one
 * festival its name says, when the calendar has that one event for it that year: two would be a guess (review of
 * 6.2c). Any other date is another observance, not Keepsake's festival. Of two events for one festival in a year the
 * table holds, the nearer to its own date, else the earlier. A table festival's date that differs from Keepsake's is
 * the calendar's: it wins (ADR 0019).
 */
export function holidayFestivals(events: readonly { name: string; date: string }[]): Map<FestivalKey, Map<number, string>> {
  const best = new Map<string, { key: FestivalKey; year: number; date: string; off: number }>();
  /** The dates a festival's name alone gave, in years the table does not hold: kept only when there is one. */
  const alone = new Map<string, { key: FestivalKey; year: number; dates: Set<string> }>();
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    const name = e.name.replace(ASIDE, ' ');
    const first = FIRST_DAY.test(name);
    if (OTHER_DAY.test(name.replace(FIRST_DAY, ' '))) continue;
    const named = festivalsNamed(name).filter((key) => (key === 'orthodox_easter' || !ORTHODOX.test(name)) && (!FROM_EVENING_BEFORE.has(key) || first));
    if (!named.length) continue;
    const date = FROM_EVENING_BEFORE.has(named[0]!) ? shift(e.date, -1) : e.date;
    const year = Number(date.slice(0, 4));
    // the one whose own date it is, else the likeliest of the table's whose own date is near it
    const near = named.map((key) => { const own = festivalDate(key, year); return { key, off: own ? apart(own.date, date) : Infinity, rule: own?.source === 'rule' }; })
      .filter((k) => k.off === 0 || (!k.rule && k.off <= HOLIDAY_SLACK_DAYS));
    const pick = near.find((k) => k.off === 0) ?? near[0];
    if (!pick) {
      const key = named[0]!;
      if (named.length !== 1 || festivalDate(key, year) || festivalUntil(key) === null) continue;
      const at = `${key}:${year}`;
      alone.set(at, { key, year, dates: (alone.get(at)?.dates ?? new Set<string>()).add(date) });
      continue;
    }
    const at = `${pick.key}:${year}`;
    const had = best.get(at);
    if (!had || pick.off < had.off || (pick.off === had.off && date < had.date)) best.set(at, { key: pick.key, year, date, off: pick.off });
  }
  const out = new Map<FestivalKey, Map<number, string>>();
  for (const b of best.values()) out.set(b.key, (out.get(b.key) ?? new Map()).set(b.year, b.date));
  for (const a of alone.values()) if (a.dates.size === 1) out.set(a.key, (out.get(a.key) ?? new Map()).set(a.year, [...a.dates][0]!));
  return out;
}
