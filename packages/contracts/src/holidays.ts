// Public holiday calendars (slice 6.2c, ADR 0019): Google's public holiday calendar of a country, read as ICS, gives
// the dates of the festivals it lists (Easter, Mother's Day, Diwali…) ahead of Keepsake's own rules and table. One
// calendar per country: the server's (KEEPSAKE_COUNTRY) and those the admins add in Family settings. Shared by the
// server (which asks for them) and Family settings (which lists the countries that may be added).

/** The one host the calendars come from (the egress client's `calendar` rules, the manifest's `calendar_egress`). */
export const HOLIDAY_HOST = 'calendar.google.com';

/**
 * The countries whose calendar has an older name than its ISO code at Google (`en.<name>`); every other country's is
 * `en.<code>` (lower case). Checked live on 2026-12-30: each answers 200 with text/calendar, and `en.<code>` answers 500
 * for these. Israel's is the one Google names `en.jewish` ("Holidays in Israel").
 */
const OLD_NAMES: Readonly<Record<string, string>> = {
  AT: 'austrian', AU: 'australian', BG: 'bulgarian', BR: 'brazilian', CA: 'canadian', CN: 'china', CZ: 'czech', DE: 'german',
  DK: 'danish', ES: 'spain', FI: 'finnish', FR: 'french', GB: 'uk', GR: 'greek', HK: 'hong_kong', HR: 'croatian',
  HU: 'hungarian', ID: 'indonesian', IE: 'irish', IL: 'jewish', IN: 'indian', IT: 'italian', JP: 'japanese', KR: 'south_korea',
  LT: 'lithuanian', LV: 'latvian', MX: 'mexican', MY: 'malaysia', NL: 'dutch', NO: 'norwegian', NZ: 'new_zealand', PH: 'philippines',
  PL: 'polish', PT: 'portuguese', RO: 'romanian', RU: 'russian', SE: 'swedish', SG: 'singapore', SI: 'slovenian', SK: 'slovak',
  TR: 'turkish', TW: 'taiwan', UA: 'ukrainian', US: 'usa', VN: 'vietnamese', ZA: 'sa',
};
/** The others Google has a calendar for under their ISO code (the same check, 2026-12-30), some of them empty. */
const BY_CODE = (
  'AD AE AF AG AI AL AM AO AQ AR AS AW AX AZ BA BB BD BE BF BH BI BJ BL BM BN BO BQ BS BT BV BW BY BZ CC CD CF CG CH CI ' +
  'CK CL CM CO CR CU CV CW CX CY DJ DM DO DZ EC EE EG EH ER ET FJ FK FM FO GA GD GE GF GG GH GI GL GM GN GP GQ GS GT GU ' +
  'GW GY HM HN HT IM IO IQ IR IS JE JM JO KE KG KH KI KM KN KP KW KY KZ LA LB LC LI LK LR LS LU LY MA MC MD ME MF MG MH ' +
  'MK ML MM MN MO MP MQ MR MS MT MU MV MW MZ NA NC NE NF NG NI NP NR NU OM PA PE PF PG PK PM PN PR PS PW PY QA RE RS RW ' +
  'SA SB SC SD SH SJ SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TT TV TZ UG UM UY UZ VA VC VE VG ' +
  'VI VU WF WS YE YT ZM ZW'
).split(' ');

/** Every country with a public holiday calendar, by ISO 3166-1 alpha-2 code, in code order. */
export const HOLIDAY_COUNTRIES: readonly string[] = Object.freeze([...Object.keys(OLD_NAMES), ...BY_CODE].sort());
const KNOWN = new Set(HOLIDAY_COUNTRIES);
export const isHolidayCountry = (code: unknown): code is string => typeof code === 'string' && KNOWN.has(code);

/** The most countries the admins may add (the server's own is not counted). */
export const MAX_HOLIDAY_COUNTRIES = 10;

/**
 * The address of a country's calendar, with its names in English (the festival names Keepsake reads are English
 * there): the calendar's id, `en.<name>#holiday@group.v.calendar.google.com`, written with `#` and `@` as `%23` and
 * `%40` once, which the egress client sends as they are (never `%2523`). Null for a code Google has none for.
 */
export function holidayCalendarUrl(code: string): string | null {
  if (!isHolidayCountry(code)) return null;
  const name = OLD_NAMES[code] ?? code.toLowerCase();
  return `https://${HOLIDAY_HOST}/calendar/ical/en.${name}%23holiday%40group.v.calendar.google.com/public/basic.ics`;
}
