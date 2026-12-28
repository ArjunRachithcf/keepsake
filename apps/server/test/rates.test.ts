// Exchange rates (slice 3.2, ADR 0016): the answer is read strictly, a bad one keeps the rows there were, a cross rate
// goes through EUR into the target currency's own minor units, and with rates or egress off nothing is sent at all.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RATES_HOST, loadConfig } from '../src/config';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { RATES_HOUR, RATES_RETRY_MS, ratesDue, scheduleRates } from '../src/jobs/rates';
import { convert, converts, FRESH_DAYS, FRESH_MS, loadRates, parseRates, RATES_PATH, refreshRates, STALE_DAYS, type Rates, type Refreshed } from '../src/money/rates';
import { createEgress, EgressError, type Egress, type Rules, type Want } from '../src/net/egress';
import { household, standalone } from './helpers';

afterEach(() => { vi.useRealTimers(); });

const NOW = new Date('2026-12-28T11:00:00Z');
/** The ECB's day as Frankfurter v2 gave it on 2026-12-28 (a few of its 30 rows; EUR itself at 1). */
const ROWS = [
  { date: '2026-12-24', base: 'EUR', quote: 'CHF', rate: 0.9249 },
  { date: '2026-12-24', base: 'EUR', quote: 'EUR', rate: 1.0 },
  { date: '2026-12-24', base: 'EUR', quote: 'INR', rate: 99.3505 },
  { date: '2026-12-24', base: 'EUR', quote: 'JPY', rate: 173.21 },
  { date: '2026-12-24', base: 'EUR', quote: 'USD', rate: 1.0695 },
];
const answer = (rows: unknown = ROWS) => Buffer.from(JSON.stringify(rows));

/** An egress client that answers every request with `body` (or throws `error`), and keeps what was asked. */
function fakeEgress(o: { body?: Buffer; error?: EgressError } = {}) {
  const asked: { url: string; rules: Rules; want: Want }[] = [];
  const egress: Egress = {
    request: async (url, rules, want) => {
      asked.push({ url, rules, want });
      if (o.error) throw o.error;
      return { status: 200, type: 'application/json', body: o.body ?? answer(), url };
    },
  };
  return { egress, asked };
}
const ON = () => standalone({ KEEPSAKE_EGRESS: 'on' });
const rows = (db: Db) => db.select().from(t.fxRate).orderBy(t.fxRate.code).all();

describe('the answer', () => {
  it('is read as the ECB rates against EUR, of their day', () => {
    const r = parseRates(answer(), NOW);
    expect(r && Object.fromEntries(r)).toEqual({
      CHF: { perEur: 0.9249, asOf: '2026-12-24' }, EUR: { perEur: 1, asOf: '2026-12-24' }, INR: { perEur: 99.3505, asOf: '2026-12-24' },
      JPY: { perEur: 173.21, asOf: '2026-12-24' }, USD: { perEur: 1.0695, asOf: '2026-12-24' },
    });
  });

  it.each([
    ['not JSON', '<html>busy</html>'],
    ['cut off (the 512 KB limit)', JSON.stringify(ROWS).slice(0, 60)],
    ['an object, not a list (v1\'s shape)', JSON.stringify({ base: 'EUR', date: '2026-12-24', rates: { CHF: 0.9249 } })],
    ['an empty list', '[]'],
    ['EUR alone', JSON.stringify([ROWS[1]])],
    ['another base', JSON.stringify([...ROWS.slice(0, 1), { ...ROWS[2], base: 'USD' }])],
    ['a code that is no currency (a coin)', JSON.stringify([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'AAVE', rate: 0.01 }])],
    ['a made-up code', JSON.stringify([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'QQQ', rate: 2 }])],
    ['a currency twice', JSON.stringify([...ROWS, ROWS[0]])],
    ['a zero rate', JSON.stringify([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'GBP', rate: 0 }])],
    ['a negative rate', JSON.stringify([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'GBP', rate: -0.8 }])],
    ['a rate in words', JSON.stringify([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'GBP', rate: '0.84' }])],
    ['EUR not at 1', JSON.stringify([{ ...ROWS[1], rate: 1.1 }, ROWS[0]])],
    ['a day that does not exist', JSON.stringify([{ ...ROWS[0], date: '2026-02-30' }])],
    ['a day after tomorrow', JSON.stringify([{ ...ROWS[0], date: '2026-12-30' }])],
    ['a row that is not an object', JSON.stringify([...ROWS, 'CHF'])],
  ])('is refused whole when it is %s', (_what, body) => {
    expect(parseRates(body, NOW)).toBeNull();
  });
});

describe('convert', () => {
  const fetchedAt = new Date(NOW.getTime() - 3_600_000).toISOString();
  const rates: Rates = new Map(ROWS.map((r) => [r.quote, { perEur: r.rate, asOf: r.date, fetchedAt }]));

  it('crosses through EUR: francs to rupees and back', () => {
    // CHF 14.00 / 0.9249 * 99.3505 = ₹1,503.85
    expect(convert(rates, 1400, 'CHF', 'INR', NOW)).toEqual({ minor: 150385, currency: 'INR', asOf: '2026-12-24', fresh: true });
    expect(convert(rates, 150385, 'INR', 'CHF', NOW)?.minor).toBe(1400);
  });

  it('writes a currency without minor units in whole units, and reads one', () => {
    // CHF 12.50 is ¥2,341 (2340.9), not 234,090: yen have no cents.
    expect(convert(rates, 1250, 'CHF', 'JPY', NOW)?.minor).toBe(2341);
    // ¥1,299 is CHF 6.94.
    expect(convert(rates, 1299, 'JPY', 'CHF', NOW)?.minor).toBe(694);
  });

  it('to and from EUR, whose rate is 1', () => {
    expect(convert(rates, 1000, 'EUR', 'CHF', NOW)?.minor).toBe(925);
    expect(convert(rates, 925, 'CHF', 'EUR', NOW)?.minor).toBe(1000);
    // EUR converts even when an answer leaves its own row out.
    const noEur: Rates = new Map([...rates].filter(([c]) => c !== 'EUR'));
    expect(convert(noEur, 1000, 'EUR', 'USD', NOW)).toEqual({ minor: 1070, currency: 'USD', asOf: '2026-12-24', fresh: true });
  });

  it('rounds the exact amount: EUR 10.00 at 1.0695 is 1069.5 cents, so 1070 (review of 3.2: not 1069.4999…)', () => {
    expect(convert(rates, 1000, 'EUR', 'USD', NOW)?.minor).toBe(1070);
    expect(convert(rates, 1250, 'CHF', 'JPY', NOW)?.minor).toBe(2341);
    expect(convert(rates, 2341, 'JPY', 'CHF', NOW)?.minor).toBe(1250);
  });

  it('gives nothing without a rate on either side, for the same currency, or with no rates at all', () => {
    expect(convert(rates, 1000, 'KWD', 'CHF', NOW)).toBeNull();
    expect(convert(rates, 1000, 'CHF', 'BRL', NOW)).toBeNull();
    expect(convert(rates, 1000, 'CHF', 'CHF', NOW)).toBeNull();
    expect(convert(new Map(), 1000, 'EUR', 'CHF', NOW)).toBeNull();
    expect([converts(rates, 'JPY'), converts(rates, 'KWD'), converts(new Map(), 'EUR')]).toEqual([true, false, false]);
  });

  it('is fresh for a day and a half after the rates were asked for, then dated by the older of its two rates', () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    const two: Rates = new Map([['CHF', { perEur: 0.9249, asOf: '2026-12-24', fetchedAt: at(FRESH_MS + 1) }], ['INR', { perEur: 99.3505, asOf: '2026-12-23', fetchedAt: at(FRESH_MS + 1) }]]);
    expect(convert(two, 1400, 'CHF', 'INR', NOW)).toMatchObject({ asOf: '2026-12-23', fresh: false });
    const fresh: Rates = new Map([...two].map(([c, r]) => [c, { ...r, fetchedAt: at(FRESH_MS) }]));
    expect(convert(fresh, 1400, 'CHF', 'INR', NOW)?.fresh).toBe(true);
  });

  it('is dated when the rate was already old when it was asked for: a cache or a copy of the service that stopped', () => {
    const justAsked = new Date(NOW.getTime() - 60_000).toISOString();
    const of = (chf: string, inr: string): Rates => new Map([['CHF', { perEur: 0.9249, asOf: chf, fetchedAt: justAsked }], ['INR', { perEur: 99.3505, asOf: inr, fetchedAt: justAsked }]]);
    // The review's case: 2019's rates, asked for a minute ago, are not "about" anything today.
    expect(convert(of('2019-01-02', '2019-01-02'), 1400, 'CHF', 'INR', NOW)).toMatchObject({ asOf: '2019-01-02', fresh: false });
    // Maundy Thursday to Easter Tuesday, and a refresh before that day's rates: six days back is still the latest.
    expect(FRESH_DAYS).toBe(6);
    expect(convert(of('2026-12-22', '2026-12-24'), 1400, 'CHF', 'INR', NOW)).toMatchObject({ asOf: '2026-12-22', fresh: true });
    expect(convert(of('2026-12-24', '2026-12-21'), 1400, 'CHF', 'INR', NOW)).toMatchObject({ asOf: '2026-12-21', fresh: false });
  });
});

describe('refreshRates', () => {
  it('asks the one host for every ECB rate against EUR, as JSON, and keeps them', async () => {
    const db = household();
    const { egress, asked } = fakeEgress();
    expect(await refreshRates(db, egress, ON(), NOW)).toEqual({ ok: true, count: 5, asOf: '2026-12-24' });
    expect(asked).toEqual([{ url: `https://${DEFAULT_RATES_HOST}${RATES_PATH}`, rules: { name: 'rates', hosts: ['api.frankfurter.dev'] }, want: 'json' }]);
    expect(RATES_PATH).toBe('/v2/rates?base=EUR&providers=ECB');
    expect(rows(db).map((r) => [r.code, r.perEur, r.asOf, r.fetchedAt])).toEqual(ROWS.map((r) => [r.quote, r.rate, r.date, NOW.toISOString()]));
  });

  it('a good answer replaces every row: a currency the bank stopped publishing goes', async () => {
    const db = household();
    await refreshRates(db, fakeEgress({ body: answer([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'RUB', rate: 90 }]) }).egress, ON(), NOW);
    await refreshRates(db, fakeEgress().egress, ON(), new Date(NOW.getTime() + 86_400_000));
    expect(rows(db).map((r) => r.code)).toEqual(['CHF', 'EUR', 'INR', 'JPY', 'USD']);
  });

  it.each([
    ['a malformed answer', { body: Buffer.from('{"rates":') }, 'malformed'],
    ['an answer with one bad row', { body: answer([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'GBP', rate: null }]) }, 'malformed'],
    ['a service that is down', { error: new EgressError('status', 'api.frankfurter.dev answered 503', 503) }, 'status'],
    ['a service that does not answer', { error: new EgressError('timeout', 'api.frankfurter.dev took longer than 10000 ms') }, 'timeout'],
  ] as const)('%s keeps the rows there were, and says why', async (_what, o, reason) => {
    const db = household();
    await refreshRates(db, fakeEgress().egress, ON(), NOW);
    const before = rows(db);
    expect(await refreshRates(db, fakeEgress(o).egress, ON(), new Date(NOW.getTime() + 86_400_000))).toEqual({ ok: false, reason });
    expect(rows(db)).toEqual(before);
    // and they still convert, dated: the rate of 24 Dec, asked for two days before
    expect(convert(loadRates(db, ON()), 1400, 'CHF', 'INR', new Date(NOW.getTime() + 2 * 86_400_000))).toMatchObject({ asOf: '2026-12-24', fresh: false });
  });

  it.each([
    ['all of 2019 (the review\'s case)', ROWS.map((r) => ({ ...r, date: '2019-01-02' }))],
    ['one rate of 2010 among today\'s', ROWS.map((r) => (r.quote === 'INR' ? { ...r, date: '2010-01-01' } : r))],
    [`one rate ${STALE_DAYS + 1} days old`, ROWS.map((r) => (r.quote === 'JPY' ? { ...r, date: '2026-11-27' } : r))],
  ])('an answer with a rate older than a month is stale, on an empty table too: %s', async (_what, list) => {
    const db = household();
    expect(await refreshRates(db, fakeEgress({ body: answer(list) }).egress, ON(), NOW)).toEqual({ ok: false, reason: 'stale' });
    expect(rows(db)).toEqual([]);
    // Thirty days back is still taken.
    expect(await refreshRates(db, fakeEgress({ body: answer(ROWS.map((r) => ({ ...r, date: '2026-11-28' }))) }).egress, ON(), NOW)).toMatchObject({ ok: true, asOf: '2026-11-28' });
  });

  it('an answer with a rate older than the one kept never replaces them (a cached or lagging copy); the same day does', async () => {
    const db = household();
    await refreshRates(db, fakeEgress().egress, ON(), NOW);
    const before = rows(db);
    const later = new Date(NOW.getTime() + 86_400_000);
    const older = answer(ROWS.map((r) => ({ ...r, date: '2026-12-23', rate: r.quote === 'EUR' ? 1 : r.rate * 2 })));
    expect(await refreshRates(db, fakeEgress({ body: older }).egress, ON(), later)).toEqual({ ok: false, reason: 'stale' });
    expect(rows(db)).toEqual(before);
    // Each currency against its own kept rate: one row of the kept day among older ones does not take the rest back.
    const mixed = answer(ROWS.map((r) => (r.quote === 'CHF' ? r : { ...r, date: '2026-12-23' })));
    expect(await refreshRates(db, fakeEgress({ body: mixed }).egress, ON(), later)).toEqual({ ok: false, reason: 'stale' });
    expect(rows(db)).toEqual(before);
    // A currency new to the answer has nothing kept to be older than.
    const withGbp = answer([...ROWS, { date: '2026-12-24', base: 'EUR', quote: 'GBP', rate: 0.84 }]);
    expect(await refreshRates(db, fakeEgress({ body: withGbp }).egress, ON(), later)).toMatchObject({ ok: true, count: 6 });
    expect(await refreshRates(db, fakeEgress().egress, ON(), later)).toMatchObject({ ok: true, asOf: '2026-12-24' });
    expect(rows(db).every((r) => r.fetchedAt === later.toISOString())).toBe(true);
  });

  it('with egress off (and so rates), or rates off, sends nothing: no request, no lookup, and no rate is used', async () => {
    for (const cfg of [standalone({ KEEPSAKE_EGRESS: 'off' }), standalone({ KEEPSAKE_EGRESS: 'off', KEEPSAKE_RATES: 'on' }), standalone({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_RATES: 'off' })]) {
      expect(cfg.rates).toBe(false);
      const db = household();
      const { egress, asked } = fakeEgress();
      expect(await refreshRates(db, egress, cfg, NOW)).toEqual({ ok: false, reason: 'off' });
      expect(asked).toEqual([]);
      expect(rows(db)).toEqual([]);
      // rows kept from before rates were switched off are not read
      await refreshRates(db, egress, ON(), NOW);
      expect(loadRates(db, cfg).size).toBe(0);
      expect(convert(loadRates(db, cfg), 1400, 'CHF', 'INR', NOW)).toBeNull();
    }
    // The real client off, even if asked: refused before any name is looked up.
    const looked: string[] = [];
    const off = createEgress({ enabled: false, resolve: async (h) => { looked.push(h); return [{ address: '93.184.216.34', family: 4 }]; } });
    expect(await refreshRates(household(), off, { rates: true, ratesHost: DEFAULT_RATES_HOST }, NOW)).toEqual({ ok: false, reason: 'off' });
    expect(looked).toEqual([]);
  });

  it('asks a copy someone runs (KEEPSAKE_RATES_HOST) there alone; the real client refuses any other host for rates', async () => {
    const db = household();
    const { egress, asked } = fakeEgress();
    await refreshRates(db, egress, standalone({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_RATES_HOST: 'Rates.Example.org' }), NOW);
    expect(asked.map((a) => [a.url, a.rules.hosts])).toEqual([[`https://rates.example.org${RATES_PATH}`, ['rates.example.org']]]);
    // A copy on the home network is refused like any private address (ADR 0011): never a lookup that reaches it.
    const lan = createEgress({ resolve: async () => [{ address: '192.168.1.20', family: 4 }] });
    expect(await refreshRates(db, lan, { rates: true, ratesHost: 'rates.example.org' }, NOW)).toEqual({ ok: false, reason: 'private-address' });
  });
});

describe('the settings', () => {
  it('rates are on by default and follow egress; the host is one host name', () => {
    const base = { KEEPSAKE_MODE: 'standalone', KEEPSAKE_DATA_DIR: '/nonexistent', KEEPSAKE_KEYS_DIR: '/nonexistent-keys' };
    expect(loadConfig(base)).toMatchObject({ rates: true, ratesHost: 'api.frankfurter.dev' });
    expect(loadConfig({ ...base, KEEPSAKE_EGRESS: 'off' }).rates).toBe(false);
    expect(loadConfig({ ...base, KEEPSAKE_RATES: 'off' }).rates).toBe(false);
    expect(loadConfig({ ...base, KEEPSAKE_RATES: '', KEEPSAKE_RATES_HOST: '' })).toMatchObject({ rates: true, ratesHost: 'api.frankfurter.dev' });
    expect(() => loadConfig({ ...base, KEEPSAKE_RATES: 'yes' })).toThrow(/KEEPSAKE_RATES must be on or off/);
    for (const bad of ['https://rates.example.org', 'rates.example.org:8443', 'rates.example.org/v2', '203.0.113.5', 'localhost', 'a.b,c.d']) {
      expect(() => loadConfig({ ...base, KEEPSAKE_RATES_HOST: bad }), bad).toThrow(/KEEPSAKE_RATES_HOST/);
    }
  });
});

describe('the daily job', () => {
  const cfg = { timezone: 'Asia/Tokyo' };
  it('runs at a start with no rate kept, tries a failure again three hours later, then once a day from 06:00', async () => {
    // 03:00 in Tokyo on 1 December, before the day's hour: due all the same, as nothing is kept yet.
    vi.useFakeTimers({ now: new Date('2026-11-30T18:00:00Z') });
    const db = household();
    const runs: string[] = [];
    const failures: string[] = [];
    let fail = 1;
    const refresh = async (now: Date): Promise<Refreshed> => {
      runs.push(now.toISOString());
      if (fail-- > 0) return { ok: false, reason: 'status' };
      return refreshRates(db, fakeEgress({ body: answer(ROWS.map((r) => ({ ...r, date: '2026-11-30' }))) }).egress, ON(), now);
    };
    const stop = scheduleRates(db, cfg, refresh, (why) => failures.push(why));
    await vi.advanceTimersByTimeAsync(0);
    expect(runs).toEqual(['2026-11-30T18:00:00.000Z']);
    await vi.advanceTimersByTimeAsync(RATES_RETRY_MS + 1000);
    expect(runs).toHaveLength(2);
    expect(failures).toEqual(['status']);
    // Done for today: nothing more until tomorrow's 06:00 in Tokyo (21:00 UTC the day before).
    expect(ratesDue(db, cfg, new Date())).toBe(false);
    await vi.advanceTimersByTimeAsync(20 * 3_600_000);
    expect(runs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10 * 3_600_000);
    expect(runs.slice(2)).toEqual(['2026-12-01T21:00:01.000Z']);
    stop();
  });

  it('a restart the same day asks nothing more; with rates kept, a start before the hour waits for it', () => {
    vi.useFakeTimers({ now: new Date('2026-11-30T18:00:00Z') });
    const db = household();
    expect(ratesDue(db, cfg, new Date())).toBe(true);
    db.insert(t.fxRate).values({ code: 'CHF', perEur: 0.92, asOf: '2026-11-30', fetchedAt: '2026-11-30T05:00:00.000Z' }).run();
    expect(ratesDue(db, cfg, new Date())).toBe(false);
    expect(ratesDue(db, cfg, new Date(`2026-11-30T${15 + RATES_HOUR}:00:00Z`))).toBe(true);
    db.insert(t.jobRun).values({ name: 'rates', day: '2026-12-01', at: '2026-11-30T21:00:00.000Z' }).run();
    expect(ratesDue(db, cfg, new Date('2026-12-01T10:00:00Z'))).toBe(false);
  });
});
