// Request bodies checked against what contracts/openapi.yaml declares (the contract tests send the spec's samples).
// Each reader returns the value or throws Refused(400) with a message naming the field.
import { CLAIM_HOWS, CLAIM_STATES, DAY_ANSWERS, LANGUAGES, MAX_DAYS, type Language } from '@keepsake/contracts';
import { LASTS, OPENS, USUAL, type Limits } from './guests/guests';
import { Refused, type Field, type Problem } from './errors';
import { ianaZone } from './celebrations/dates';
import { MONEY_MAX, isCurrency } from './money/currencies';

// Routes check amounts and currency codes through here (they import nothing else of the server's: ADR 0003).
export { MONEY_MAX, isCurrency };

export type Body = Record<string, unknown>;

export function object(body: unknown, allowed: readonly string[]): Body {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Refused(400, 'json_object_needed');
  for (const k of Object.keys(body)) if (!allowed.includes(k)) throw Refused.unknownField(k);
  return body as Body;
}

const bad = (field: Field, what: Problem, ...fill: (number | readonly string[])[]): never => { throw Refused.field(field, what, ...fill); };

export function text(b: Body, field: Field, max: number, o: { required?: boolean } = {}): string | undefined {
  const v = b[field];
  if (v === undefined) return o.required ? bad(field, 'required') : undefined;
  if (typeof v !== 'string' || !v.trim() || v.length > max) return bad(field, 'chars', max);
  return v;
}

/**
 * Characters that make a name read as another: control characters, and every format character (Cf: the bidi marks,
 * overrides and isolates, zero-width spaces and joiners, the word joiner, the soft hyphen, review L-b), and the
 * Hangul fillers, letters that show nothing, and the other characters that draw as a blank without being spaces that
 * trim takes (Gate re-attack): the Braille blank, the Khmer inherent vowels, the line and paragraph separators, the
 * musical null notehead and the halfwidth Hangul filler.
 */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u115F\u1160\u2800\u3164\uFFA0\u{1D159}]|\u17B4|\u17B5/u;
/** A name or label shown to others (a guest's, a link's): text without control, format or invisible characters. */
export function plainText(b: Body, field: Field, max: number, o: { required?: boolean } = {}): string | undefined {
  const v = text(b, field, max, o);
  if (v !== undefined && CONTROL.test(v)) return bad(field, 'plain_chars', max);
  return v;
}

/** A place or other optional text shown to others: as plainText, or null (Gate routes L6). */
export function nullablePlainText(b: Body, field: Field, max: number): string | null | undefined {
  const v = nullableText(b, field, max);
  if (typeof v === 'string' && CONTROL.test(v)) return bad(field, 'plain_chars_or_null', max);
  return v;
}

export function nullableText(b: Body, field: Field, max: number): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  if (typeof v !== 'string' || v.length > max) return bad(field, 'chars_or_null', max);
  return v.trim() ? v : null;
}

export function oneOf<T extends string>(b: Body, field: Field, values: readonly T[], o: { required?: boolean } = {}): T | undefined {
  const v = b[field];
  if (v === undefined) return o.required ? bad(field, 'required') : undefined;
  if (typeof v !== 'string' || !values.includes(v as T)) return bad(field, 'one_of', values);
  return v as T;
}

export function int(b: Body, field: Field, min: number, max: number): number | undefined {
  const v = b[field];
  if (v === undefined) return undefined;
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) return bad(field, 'whole_number', min, max);
  return v as number;
}

export function nullableInt(b: Body, field: Field, min: number, max: number): number | null | undefined {
  return b[field] === null ? null : int(b, field, min, max);
}

export function bool(b: Body, field: Field): boolean | undefined {
  const v = b[field];
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') return bad(field, 'boolean');
  return v;
}

export const ID = /^[0-9A-Za-z_-]{1,40}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

export function id(b: Body, field: Field, o: { required?: boolean } = {}): string | undefined {
  const v = b[field];
  if (v === undefined) return o.required ? bad(field, 'required') : undefined;
  return isId(v) ? v : bad(field, 'id');
}

export function nullableId(b: Body, field: Field, o: { required?: boolean } = {}): string | null | undefined {
  const v = b[field];
  if (v === undefined) return o.required ? bad(field, 'required_id') : undefined;
  if (v === null) return null;
  return isId(v) ? v : bad(field, 'id_or_null');
}

export function ids(b: Body, field: Field, o: { min?: number; max: number }): string[] | undefined {
  const v = b[field];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length < (o.min ?? 0) || v.length > o.max || !v.every(isId)) return bad(field, 'ids', o.min ?? 0, o.max);
  return v as string[];
}

export function strings(b: Body, field: Field, o: { maxItems: number; maxLength: number; plain?: boolean }): string[] | undefined {
  const v = b[field];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > o.maxItems || !v.every((s) => typeof s === 'string' && s.trim() && s.length <= o.maxLength)) {
    return bad(field, 'texts', o.maxItems, o.maxLength);
  }
  // Shown to others (profile entries, Gate routes L6): no control, format or invisible characters.
  if (o.plain && (v as string[]).some((s) => CONTROL.test(s))) return bad(field, 'plain_texts', o.maxItems, o.maxLength);
  return (v as string[]).map((s) => s.trim());
}

/**
 * A link as typed: http or https, no user name or password, at most 2000 characters. Stored as given (normalised by
 * URL) and never fetched: the server opens no connection (test/architecture.test.ts).
 */
export function link(b: Body, field: Field): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  if (typeof v !== 'string' || v.length > 2000) return bad(field, 'url_up_to', 2000);
  if (!v.trim()) return null;
  let u: URL;
  try { u = new URL(v.trim()); } catch { return bad(field, 'url'); }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password) return bad(field, 'url_no_credentials');
  return u.href.length > 2000 ? bad(field, 'chars_up_to', 2000) : u.href;
}

export function sizes(b: Body) {
  const v = b.sizes;
  if (v === undefined) return undefined;
  const ok = Array.isArray(v) && v.length <= 30 && v.every((s) => s && typeof s === 'object' && !Array.isArray(s)
    && Object.keys(s).every((k) => k === 'label' || k === 'value')
    && typeof s.label === 'string' && s.label.trim() && s.label.length <= 40
    && typeof s.value === 'string' && s.value.trim() && s.value.length <= 40 && !CONTROL.test(s.label) && !CONTROL.test(s.value));
  if (!ok) throw new Refused(400, 'sizes_shape');
  return (v as { label: string; value: string }[]).map((s) => ({ label: s.label.trim(), value: s.value.trim() }));
}
import { isDate as isDay } from './celebrations/dates';
import { isDate } from './celebrations/dates';
export { isDate };

/** An instant with its time zone (ISO 8601, e.g. 2026-12-24T18:00:00.000Z or +01:00), or null. Returned in UTC. */
export function nullableDateTime(b: Body, field: Field): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  const ok = typeof v === 'string' && v.length <= 40 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v) && !Number.isNaN(Date.parse(v));
  return ok ? new Date(v).toISOString() : bad(field, 'instant_or_null');
}

export function nullableDay(b: Body, field: Field): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  return isDay(v) ? v : bad(field, 'day_or_null');
}

/**
 * A change to a claim: bought, given or back; the day it is given (null: not said); how it reaches its person (null: not
 * said); whether it arrived (posted ones: "It arrived", "Not yet"); one of them at least.
 */
export function claimPatch(body: unknown): ClaimPatch {
  const b = object(body, ['state', 'giveOn', 'how', 'arrived']);
  const p = { state: oneOf(b, 'state', CLAIM_STATES), giveOn: nullableDay(b, 'giveOn'), how: b.how === null ? null : oneOf(b, 'how', CLAIM_HOWS), arrived: bool(b, 'arrived') };
  if (p.state === undefined && p.giveOn === undefined && p.how === undefined && p.arrived === undefined) throw new Refused(400, 'state_or_give_on');
  return p;
}
export interface ClaimPatch { state?: (typeof CLAIM_STATES)[number]; giveOn?: string | null; how?: (typeof CLAIM_HOWS)[number] | null; arrived?: boolean }

/** Pairs of two ids ([[a, b], …]). */
export function idPairs(b: Body, field: Field, max: number): [string, string][] | undefined {
  const v = b[field];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > max || !v.every((p) => Array.isArray(p) && p.length === 2 && p.every(isId))) return bad(field, 'pairs', max);
  return v as [string, string][];
}

/** A wish's fields as typed (POST /wishes, PATCH /wishes/{id}, "Add a wish instead"). */
export const WISH_FIELDS = ['name', 'link', 'priceMinor', 'priceCurrency', 'quantity', 'note', 'mostWanted', 'celebrationId'] as const;
export interface WishFields {
  name: string; link: string | null; priceMinor: number | null; priceCurrency: string | null; quantity: number; note: string | null; mostWanted: boolean;
  celebrationId: string | null;
}
/** A currency an amount is typed in (ADR 0016, slice 3.1): an ISO 4217 code the server knows, or null (not said). */
export function amountCurrency(b: Body, field: Field): string | null | undefined {
  const v = b[field];
  if (v === undefined || v === null) return v;
  return isCurrency(v) ? v : bad(field, 'currency_or_null');
}
export function wishFields(b: Body, required: boolean): Partial<WishFields> {
  const out: Partial<WishFields> = {
    name: plainText(b, 'name', 120, { required }),
    link: link(b, 'link'),
    priceMinor: nullableInt(b, 'priceMinor', 0, MONEY_MAX),
    priceCurrency: amountCurrency(b, 'priceCurrency'),
    quantity: int(b, 'quantity', 1, 99),
    note: nullableText(b, 'note', 500),
    mostWanted: bool(b, 'mostWanted'),
    celebrationId: nullableId(b, 'celebrationId', { required }),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
/** A new wish's fields with their defaults. */
export function newWish(b: Body): WishFields {
  const f = wishFields(b, true);
  return {
    name: f.name!, link: f.link ?? null, priceMinor: f.priceMinor ?? null, priceCurrency: f.priceCurrency ?? null, quantity: f.quantity ?? 1, note: f.note ?? null,
    mostWanted: f.mostWanted ?? false, celebrationId: f.celebrationId ?? null,
  };
}

/** Names from a file mapped to ids or null (the sheet import): at most 200, each name up to 200 characters. */
export function nameMap(b: Body, field: 'people' | 'occasions'): Record<string, string | null> {
  const v = b[field];
  if (v === undefined) return {};
  const ok = v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 200
    && Object.entries(v).every(([k, x]) => k.length >= 1 && k.length <= 200 && (x === null || isId(x)));
  if (!ok) throw new Refused(400, 'csv_names_map');
  return v as Record<string, string | null>;
}

/** The sheet import's body: the CSV (1 to `max` characters) and the names mapped so far. */
export function importInput(body: unknown, max: number): { csv: string; people: Record<string, string | null>; occasions: Record<string, string | null> } {
  const b = object(body, ['csv', 'people', 'occasions']);
  if (typeof b.csv !== 'string' || !b.csv.trim() || b.csv.length > max) throw Refused.field('csv', 'chars', max);
  const out = { csv: b.csv, people: nameMap(b, 'people'), occasions: nameMap(b, 'occasions') };
  return out;
}

/** A device's push subscription as PushSubscription.toJSON() gives it: { endpoint, keys: { p256dh, auth } } (ADR 0010). */
export function pushSubscription(body: unknown): { endpoint: string; p256dh: string; auth: string; sync: boolean } {
  const b = object(body, ['endpoint', 'keys', 'expirationTime', 'sync']);
  if (b.sync !== undefined && typeof b.sync !== 'boolean') throw new Refused(400, 'push_sync');
  if (typeof b.endpoint !== 'string' || !b.endpoint || b.endpoint.length > 1000) throw Refused.field('endpoint', 'url_up_to', 1000);
  const k = b.keys;
  if (!k || typeof k !== 'object' || Array.isArray(k)) throw new Refused(400, 'push_keys');
  const keys = object(k, ['p256dh', 'auth']);
  if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') throw new Refused(400, 'push_keys');
  return { endpoint: b.endpoint, p256dh: keys.p256dh, auth: keys.auth, sync: b.sync === true };
}

/** An endpoint to unsubscribe (any string of up to 1000 characters: only the caller's own match). */
export function endpoint(body: unknown): string {
  const b = object(body, ['endpoint']);
  if (typeof b.endpoint !== 'string' || !b.endpoint || b.endpoint.length > 1000) throw Refused.field('endpoint', 'url_up_to', 1000);
  return b.endpoint;
}

/** A shop link to read (ADR 0011): an https address of up to 2000 characters, without a user name or password. */
export function shopLink(body: unknown): string {
  const v = link(object(body, ['url']), 'url');
  if (!v) throw Refused.field('url', 'required');
  if (!v.startsWith('https:')) throw new Refused(409, 'preview_public_https');
  return v;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A day, all of it or from when to when. */
export function daySlot(b: Body): { date: string; from: string | null; to: string | null } {
  if (!isDate(b.date)) throw new Refused(400, 'date_day');
  const [from, to] = [b.from ?? null, b.to ?? null];
  if (from === null && to === null) return { date: b.date, from: null, to: null };
  if (typeof from !== 'string' || typeof to !== 'string' || !TIME.test(from) || !TIME.test(to) || from === to) throw new Refused(400, 'from_to_times');
  return { date: b.date, from, to };
}
/** Which of the days asked about someone can come: one answer for each day. */
export function dayAnswers(xs: unknown): { option: string; answer: (typeof DAY_ANSWERS)[number] }[] {
  if (!Array.isArray(xs) || xs.length < 1 || xs.length > MAX_DAYS) throw new Refused(400, 'answers_each_day');
  return xs.map((x) => {
    const a = object(x, ['option', 'answer']);
    if (!isId(a.option)) throw Refused.field('option', 'required');
    return { option: a.option, answer: oneOf(a, 'answer', DAY_ANSWERS, { required: true })! };
  });
}

/** What a calendar link shows: all three said. */
export function calendarShows(body: unknown): { celebrations: boolean; birthdays: boolean; giftDays: boolean } {
  const b = object(body, ['celebrations', 'birthdays', 'giftDays']);
  const said = (f: 'celebrations' | 'birthdays' | 'giftDays') => {
    const v = bool(b, f);
    if (v === undefined) throw Refused.field(f, 'required');
    return v;
  };
  return { celebrations: said('celebrations'), birthdays: said('birthdays'), giftDays: said('giftDays') };
}

/** A wish's picture as the adder's device drew it, and the ticket of the shop's picture it was drawn from (none: a photo of their own). */
/** A picture of 100 KB (wishes/pictures.ts), as the text it is sent as: the body limit of the routes that take one. */
export const PICTURE_BODY = 140 * 1024;

/** A picture sent to be kept: a wish's, from a shop (its ticket) or one's own; a thank-you's (`shop` false) one's own only. */
export function picture(body: unknown, shop = true): { image: string; ticket: string | null } {
  const b = object(body, shop ? ['image', 'ticket'] : ['image']);
  if (typeof b.image !== 'string') throw new Refused(400, 'image_jpeg');
  return { image: b.image, ticket: text(b, 'ticket', 40) ?? null };
}

/** A thank-you's words (at most 500 characters) and, if the device sends one, its photo or drawing (slice 5.7). */
export function thanksInput(body: unknown): { text: string; image?: string } {
  const b = object(body, ['text', 'image']);
  if (b.image !== undefined && typeof b.image !== 'string') throw new Refused(400, 'image_jpeg');
  return { text: text(b, 'text', 500, { required: true })!, ...(typeof b.image === 'string' ? { image: b.image } : {}) };
}

/** How long a guest link works and how often it opens; what is not said is as usual (guests/guests.ts USUAL). */
export function linkLimits(b: Body): Limits {
  if (b.opens !== undefined && b.opens !== null && !OPENS.includes(b.opens as (typeof OPENS)[number])) throw Refused.field('opens', 'one_of', OPENS.map(String));
  return { lasts: oneOf(b, 'lasts', LASTS) ?? USUAL.lasts, opens: b.opens === undefined ? USUAL.opens : (b.opens as number | null) };
}

/**
 * The language a guest link's page opens in and the currency its prices are read in (slice 2.5, ADR 0015 and 0016), as
 * its maker sets them (on making it or later) or its guest does (`PATCH /api/guest`): only the fields given; null
 * clears one (the device's language, the household's currency).
 */
export function linkReading(b: Body): { language?: Language | null; currency?: string | null } {
  const out: ReturnType<typeof linkReading> = {};
  if (b.language !== undefined) out.language = b.language === null ? null : LANGUAGES.includes(b.language as Language) ? b.language as Language : bad('language', 'one_of_or_null', LANGUAGES);
  if (b.currency !== undefined) out.currency = b.currency === null ? null : isCurrency(b.currency) ? b.currency : bad('currency', 'currency_or_null');
  return out;
}

/**
 * An IANA time zone, under the one name `Intl` resolves it to (ADR 0017), or null; undefined when not given. A person's
 * zone (`settingsPatch`) and a celebration's own (slice 3.8) alike.
 */
export function nullableZone(b: Body, key: Field): string | null | undefined {
  const v = b[key];
  return v === undefined ? undefined : v === null ? null : ianaZone(v) ?? bad(key, 'time_zone_or_null');
}

/** A person's settings to change (SettingsPatch, slice 0.2): only the fields given. */
export function settingsPatch(body: unknown): { language?: Language | null; timeZone?: string | null; timeZoneAuto?: boolean; currency?: string | null; nightPush?: boolean; kidNotices?: boolean; showAge?: boolean; displayName?: string | null } {
  const b = object(body, ['language', 'timeZone', 'timeZoneAuto', 'currency', 'nightPush', 'kidNotices', 'showAge', 'displayName']);
  const out: ReturnType<typeof settingsPatch> = {};
  if (b.language !== undefined) out.language = b.language === null ? null : LANGUAGES.includes(b.language as Language) ? b.language as Language : bad('language', 'one_of_or_null', LANGUAGES);
  if (b.timeZone !== undefined) out.timeZone = nullableZone(b, 'timeZone');
  if (b.currency !== undefined) out.currency = b.currency === null ? null : isCurrency(b.currency) ? b.currency : bad('currency', 'currency_or_null');
  for (const k of ['timeZoneAuto', 'nightPush', 'kidNotices', 'showAge'] as const) {
    const v = bool(b, k);
    if (v !== undefined) out[k] = v;
  }
  // The name they go by (slice 4.7): shown to others, so plain text; blank or null goes back to their account's.
  const name = nullablePlainText(b, 'displayName', NAME_MAX);
  if (name !== undefined) out.displayName = name === null ? null : name.trim();
  return out;
}

/** The longest name a person goes by in Keepsake, or that someone calls them (slice 4.7). */
export const NAME_MAX = 60;

/** What someone calls a person (slice 4.7, `PUT /people/{id}/nickname`): plain text, or null (blank too) to forget it; and for whom, when a parent sets it for their kid. */
export function nicknameInput(body: unknown): { name: string | null; kidId: string | null } {
  const b = object(body, ['name', 'kidId']);
  if (b.name === undefined) return bad('name', 'required');
  const name = nullablePlainText(b, 'name', NAME_MAX);
  const kidId = b.kidId === undefined || b.kidId === null ? null : isId(b.kidId) ? b.kidId : bad('kidId', 'id_or_null');
  return { name: name ? name.trim() : null, kidId };
}

/** Who is in a circle (slice 4.1c): up to `max` of `{ personId, steward }`, each an id and true or false. */
export function circleMembers(b: Body, max: number): { personId: string; steward: boolean }[] {
  const v = b.members;
  if (v === undefined) return bad('members', 'required');
  const ok = (m: unknown): m is { personId: string; steward: boolean } => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
    const o = m as Record<string, unknown>;
    return Object.keys(o).every((k) => k === 'personId' || k === 'steward') && isId(o.personId) && typeof o.steward === 'boolean';
  };
  if (!Array.isArray(v) || v.length > max || !v.every(ok)) return bad('members', 'members', max);
  return v.map((m) => ({ personId: m.personId, steward: m.steward }));
}
