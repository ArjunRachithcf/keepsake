// Exchange rates (ADR 0016, slice 3.2): the European Central Bank's reference rates, asked of the Frankfurter service
// through the one egress client (ADR 0011), so a price in another currency can show "about" an amount in the reader's
// (slice 3.3). Once a day, `refreshRates` asks for all of them against EUR: the request is the same for every
// household, so it never shows which currencies a family uses. About 30 currencies; any other shows its price alone.
// - One host, fixed (KEEPSAKE_RATES_HOST, default `api.frankfurter.dev`), https on 443, public addresses only, JSON
//   within 512 KB and 10 s, like every egress request. Nothing at all with KEEPSAKE_RATES or KEEPSAKE_EGRESS off.
// - A good answer replaces every row in one transaction; a refused request or an answer that is not exactly a list of
//   rates leaves the rows as they were, so yesterday's rate is still shown, with its date.
// - `convert` crosses through EUR and writes the result in the target currency's minor units (yen have none, so
//   CHF 12.50 at 173.21 yen and 0.9249 francs to the euro is ¥2,341). Never stored, never used in a rule.
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { EgressError, type Egress, type Rules } from '../net/egress';
import { isCurrency, minorDigits, MONEY_MAX } from './currencies';

/**
 * What is asked for: every rate the ECB publishes, against EUR, the latest day (Frankfurter v2: a list of
 * `{ date, base, quote, rate }`, EUR itself among them at 1). Checked live on 2026-12-28; v1's `/v1/latest` answers too
 * but is deprecated in favour of this one.
 */
export const RATES_PATH = '/v2/rates?base=EUR&providers=ECB';

/** The one host rates come from (KEEPSAKE_RATES_HOST), for the egress client. */
export const ratesRules = (cfg: Pick<Config, 'ratesHost'>): Rules => ({ name: 'rates', hosts: [cfg.ratesHost] });

/** A rate as kept: how much of a currency one euro buys, of which day, asked for when. */
export interface Rate { perEur: number; asOf: string; fetchedAt: string }
export type Rates = ReadonlyMap<string, Rate>;

/** The most rows an answer may hold: the ECB publishes about 30; a list far longer is not its answer. */
const MAX_ROWS = 200;
/** A day as the service writes it. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s: unknown): s is string => typeof s === 'string' && DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/**
 * The rates in an answer, or null when it is not exactly what was asked for: a JSON list of objects, each with base
 * EUR, an ISO 4217 quote the runtime knows (once), a positive finite rate and a real day no later than tomorrow (UTC)
 * of `now`. One bad row refuses the whole answer: half a list is not trusted.
 */
export function parseRates(body: Buffer | string, now: Date): Map<string, { perEur: number; asOf: string }> | null {
  let list: unknown;
  try { list = JSON.parse(typeof body === 'string' ? body : body.toString('utf8')); } catch { return null; }
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ROWS) return null;
  const latest = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
  const out = new Map<string, { perEur: number; asOf: string }>();
  for (const row of list as unknown[]) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const { date, base, quote, rate } = row as Record<string, unknown>;
    if (base !== 'EUR' || !isCurrency(quote) || out.has(quote)) return null;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0 || rate > 1e9) return null;
    if (!isDay(date) || date > latest) return null;
    if (quote === 'EUR' && rate !== 1) return null;
    out.set(quote, { perEur: rate, asOf: date });
  }
  // A list of EUR alone converts nothing.
  if (![...out.keys()].some((c) => c !== 'EUR')) return null;
  return out;
}

export type Refreshed =
  | { ok: true; count: number; asOf: string }
  | { ok: false; reason: 'off' | 'malformed' | EgressError['reason'] };

/**
 * Asks for today's rates and keeps them: every row replaced by a good answer, none touched by anything else. With
 * rates off (KEEPSAKE_RATES=off or KEEPSAKE_EGRESS=off) nothing is sent. Never throws for the service's sake: what went
 * wrong is in the result, for the scheduler to try again later.
 */
export async function refreshRates(db: Db, egress: Egress, cfg: Pick<Config, 'rates' | 'ratesHost'>, now: Date = new Date()): Promise<Refreshed> {
  if (!cfg.rates) return { ok: false, reason: 'off' };
  let body: Buffer;
  try {
    body = (await egress.request(`https://${cfg.ratesHost}${RATES_PATH}`, ratesRules(cfg), 'json')).body;
  } catch (e) {
    if (e instanceof EgressError) return { ok: false, reason: e.reason };
    throw e;
  }
  const rates = parseRates(body, now);
  if (!rates) return { ok: false, reason: 'malformed' };
  const fetchedAt = now.toISOString();
  db.transaction((tx) => {
    tx.delete(t.fxRate).run();
    for (const [code, r] of rates) tx.insert(t.fxRate).values({ code, perEur: r.perEur, asOf: r.asOf, fetchedAt }).run();
  });
  const asOf = [...rates.values()].map((r) => r.asOf).sort().at(-1)!;
  return { ok: true, count: rates.size, asOf };
}

/** The rates kept, by currency; none with rates off (the original price only, ADR 0016). */
export function loadRates(db: Db, cfg: Pick<Config, 'rates'>): Rates {
  if (!cfg.rates) return new Map();
  return new Map(db.select().from(t.fxRate).all().map((r) => [r.code, { perEur: r.perEur, asOf: r.asOf, fetchedAt: r.fetchedAt }]));
}

/** Whether a currency converts: one the rates have (EUR always, once there are any). */
export const converts = (rates: Rates, code: string): boolean => rates.size > 0 && (code === 'EUR' || rates.has(code));

/** The one rate of a currency (EUR is 1, of the same day as the other side's). */
const rateOf = (rates: Rates, code: string): Rate | undefined => {
  const r = rates.get(code);
  if (r || code !== 'EUR' || rates.size === 0) return r;
  const any = rates.values().next().value!;
  return { perEur: 1, asOf: any.asOf, fetchedAt: any.fetchedAt };
};

/**
 * A rate is fresh for this long after it was asked for (ADR 0016: "a rate fetched today" reads "about CHF 14"; an older
 * one adds "(rate of 12 Dec)"). A day and a half, so a refresh a few hours late, or one try that failed, does not date
 * every amount; two missed days do.
 */
export const FRESH_MS = 36 * 3_600_000;

export interface Converted {
  /** In the target currency's minor units, rounded to the nearest. */
  minor: number;
  currency: string;
  /** The day of the older of the two rates (the bank's day, not when it was asked for). */
  asOf: string;
  /** Asked for within `FRESH_MS` of `now`: shown without its date. */
  fresh: boolean;
}

/**
 * `minor` of `from` in `to`, crossed through EUR, or null when either currency has no rate (or the result is past
 * the largest amount). The same currency is not converted: null too, as there is nothing "about" to show.
 */
export function convert(rates: Rates, minor: number, from: string, to: string, now: Date = new Date()): Converted | null {
  if (from === to || !Number.isSafeInteger(minor) || minor < 0) return null;
  const a = rateOf(rates, from);
  const b = rateOf(rates, to);
  if (!a || !b) return null;
  const units = minor / 10 ** minorDigits(from);
  const out = Math.round((units / a.perEur) * b.perEur * 10 ** minorDigits(to));
  if (!Number.isSafeInteger(out) || out > MONEY_MAX) return null;
  const asOf = a.asOf < b.asOf ? a.asOf : b.asOf;
  const fetchedAt = a.fetchedAt < b.fetchedAt ? a.fetchedAt : b.fetchedAt;
  return { minor: out, currency: to, asOf, fresh: now.getTime() - new Date(fetchedAt).getTime() <= FRESH_MS };
}

/** Whether any rate is kept (none before the first good answer). */
export const hasRates = (db: Db): boolean => db.select({ code: t.fxRate.code }).from(t.fxRate).limit(1).get() !== undefined;
