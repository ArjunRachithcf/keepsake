// "About" amounts (slice 3.3a, ADR 0016): a price in another currency than its reader's carries `approx`, what it is
// about in the reader's currency (their own, else the household's; a guest's link's, else the household's), rounded as
// a hint; none without a rate, with rates off, or in the reader's own currency; the stored price never changes. A draw's
// budget the same way (slice 3.3b): `budgetApprox` for each member and a draw guest, the budget frozen in its own.
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import * as t from '../src/db/schema';
import { approxOf, roughly } from '../src/money/approx';
import type { Rates } from '../src/money/rates';
import { ops, expectValid, ORIGIN, withDraws } from './helpers';
import { as, makeHome, type Home } from './m4';

let h: Home | undefined;
afterEach(async () => { await h?.built.app.close(); h = undefined; });

/** The ECB's rates against EUR, a day before the tests' day, asked for an hour ago (fresh). */
const RATES = { CHF: 0.9249, INR: 99.3505, JPY: 173.21, USD: 1.0695 };
const dayBefore = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
function keepRates(h: Home, o: { asOf?: string; fetchedAt?: string } = {}) {
  const asOf = o.asOf ?? dayBefore(1);
  const fetchedAt = o.fetchedAt ?? new Date(Date.now() - 3_600_000).toISOString();
  h.db.insert(t.fxRate).values(Object.entries({ EUR: 1, ...RATES }).map(([code, perEur]) => ({ code, perEur, asOf, fetchedAt }))).run();
}
/** A hat on Robin's list, priced in euros: EUR 50.00 is CHF 46.25 (0.9249) and ₹4,967.53 (99.3505). */
const HAT = 'w_robin_hat';
const priceHat = (h: Home, priceMinor = 5000, priceCurrency = 'EUR') => {
  const at = '2026-11-01T10:00:00.000Z';
  h.db.insert(t.wish).values({ id: HAT, personId: 'p_robin', name: 'A felt hat', state: 'listed', position: 3, addedBy: 'p_robin', createdAt: at, updatedAt: at, priceMinor, priceCurrency })
    .onConflictDoUpdate({ target: t.wish.id, set: { priceMinor, priceCurrency } }).run();
};
const readsIn = (h: Home, who: string, currency: string | null) => h.db.update(t.person).set({ currency }).where(eq(t.person.id, `p_${who}`)).run();
const hatOf = async (h: Home, who: 'alex' | 'sam' | 'robin') => {
  const r = await as(h, who).get('/api/people/p_robin');
  expect(r.statusCode, r.body).toBe(200);
  expectValid(ops.find((o) => o.op.operationId === 'getPerson')!, 200, r.json());
  return (r.json().wishes as { id: string; priceMinor: number; priceCurrency: string; approx?: unknown }[]).find((w) => w.id === HAT)!;
};
const ON = { KEEPSAKE_EGRESS: 'on' };

describe('roughly', () => {
  it.each([
    // [minor, currency, rounded]: whole units below 200, three significant figures from 200 on
    [4625, 'CHF', 4600], [1999, 'CHF', 2000], [19949, 'CHF', 19900], [19950, 'CHF', 20000], [496753, 'INR', 497000],
    [123456, 'EUR', 123000], [99950, 'EUR', 100000], [2341, 'JPY', 2340], [150, 'JPY', 150], [1234, 'KWD', 1000], [49, 'CHF', 0],
  ])('rounds %i %s to %i', (minor, currency, rounded) => {
    expect(roughly(minor, currency)).toBe(rounded);
  });
});

describe('approxOf', () => {
  const now = new Date('2026-12-28T11:00:00Z');
  const at = (asOf: string, fetchedAt: string): Rates => new Map(Object.entries(RATES).map(([c, perEur]) => [c, { perEur, asOf, fetchedAt }]));
  const fresh = at('2026-12-24', '2026-12-28T06:00:00Z');

  it('is the price in the reader\'s currency, rounded, undated while the rate is fresh', () => {
    expect(approxOf(fresh, 129900, 'INR', 'CHF', now)).toEqual({ amountMinor: 1200, currency: 'CHF', rateOf: null });
    expect(approxOf(fresh, 1250, 'CHF', 'JPY', now)).toEqual({ amountMinor: 2340, currency: 'JPY', rateOf: null });
  });

  it('says the rate\'s day when the rate is old', () => {
    expect(approxOf(at('2026-12-10', '2026-12-10T06:00:00Z'), 129900, 'INR', 'CHF', now)).toEqual({ amountMinor: 1200, currency: 'CHF', rateOf: '2026-12-10' });
  });

  it('is nothing without a price, a reader\'s currency, a rate, or a figure to show', () => {
    expect(approxOf(fresh, null, null, 'CHF', now)).toBeNull();
    expect(approxOf(fresh, 5000, 'EUR', null, now)).toBeNull();
    expect(approxOf(fresh, 5000, 'CHF', 'CHF', now)).toBeNull();
    expect(approxOf(fresh, 5000, 'GBP', 'CHF', now)).toBeNull();
    expect(approxOf(fresh, 5000, 'CHF', 'GBP', now)).toBeNull();
    expect(approxOf(new Map(), 5000, 'EUR', 'CHF', now)).toBeNull();
    // ¥40 is CHF 0.21: nothing worth writing "about" before
    expect(approxOf(fresh, 40, 'JPY', 'CHF', now)).toBeNull();
  });
});

describe('a wish\'s price, about in each reader\'s currency', () => {
  it('reads in francs for whoever reads the household\'s, in rupees for whoever chose rupees, and not at all in its own', async () => {
    h = await makeHome(ON);
    keepRates(h);
    priceHat(h);
    readsIn(h, 'sam', 'INR');
    readsIn(h, 'robin', 'EUR');
    // Alex reads the household's francs: EUR 50.00 is CHF 46.25, about CHF 46
    expect(await hatOf(h, 'alex')).toMatchObject({ priceMinor: 5000, priceCurrency: 'EUR', approx: { amountMinor: 4600, currency: 'CHF', rateOf: null } });
    // Sam reads rupees: ₹4,967.53, about ₹4,970
    expect(await hatOf(h, 'sam')).toMatchObject({ priceMinor: 5000, priceCurrency: 'EUR', approx: { amountMinor: 497000, currency: 'INR', rateOf: null } });
    // Robin reads euros, the price's own: no "about"
    expect(await hatOf(h, 'robin')).not.toHaveProperty('approx');
    // nothing stored moved
    expect(h.db.select({ m: t.wish.priceMinor, c: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.id, HAT)).get()).toEqual({ m: 5000, c: 'EUR' });
  });

  it('dates an old rate', async () => {
    h = await makeHome(ON);
    keepRates(h, { asOf: dayBefore(12), fetchedAt: new Date(Date.now() - 12 * 86_400_000).toISOString() });
    priceHat(h);
    expect((await hatOf(h, 'alex')).approx).toEqual({ amountMinor: 4600, currency: 'CHF', rateOf: dayBefore(12) });
  });

  it('is absent without a rate, with rates off, and for a currency without a rate kept', async () => {
    h = await makeHome(ON);
    priceHat(h);
    expect(await hatOf(h, 'alex')).not.toHaveProperty('approx');
    keepRates(h);
    priceHat(h, 5000, 'GBP');
    expect(await hatOf(h, 'alex')).not.toHaveProperty('approx');
    await h.built.app.close();
    // the same rows kept, rates off (egress off, the tests' default): never read
    const db = h.db;
    h = await makeHome();
    db.select().from(t.fxRate).all().forEach((r) => h!.db.insert(t.fxRate).values(r).run());
    priceHat(h);
    expect(await hatOf(h, 'alex')).not.toHaveProperty('approx');
    expect((await as(h, 'alex').get('/api/household')).json().converts).toEqual([]);
  });

  it('reads in the currency a guest reads prices in: the link\'s, else the household\'s', async () => {
    h = await makeHome(ON);
    keepRates(h);
    priceHat(h);
    const hat = async () => {
      const r = await as(h!, 'gR').get('/api/guest');
      expect(r.statusCode, r.body).toBe(200);
      expectValid(ops.find((o) => o.op.operationId === 'getGuestPage')!, 200, r.json());
      return (r.json().wishes as { id: string; approx?: unknown }[]).find((w) => w.id === HAT);
    };
    expect((await hat())?.approx).toEqual({ amountMinor: 4600, currency: 'CHF', rateOf: null });
    expect((await as(h, 'gR').send('PATCH', '/api/guest', { currency: 'JPY' })).statusCode).toBe(200);
    // EUR 50.00 is ¥8,660.50: about ¥8,660
    expect((await hat())?.approx).toEqual({ amountMinor: 8660, currency: 'JPY', rateOf: null });
    expect((await as(h, 'gR').send('PATCH', '/api/guest', { currency: 'EUR' })).statusCode).toBe(200);
    expect(await hat()).not.toHaveProperty('approx');
  });
});

describe('the currencies that convert', () => {
  it('are listed with the household, EUR among them, in code order; none before the first rates', async () => {
    h = await makeHome(ON);
    const household = async () => {
      const r = await as(h!, 'sam').get('/api/household');
      expectValid(ops.find((o) => o.op.operationId === 'getHousehold')!, 200, r.json());
      return r.json().converts;
    };
    expect(await household()).toEqual([]);
    keepRates(h);
    expect(await household()).toEqual(['CHF', 'EUR', 'INR', 'JPY', 'USD']);
  });
});

describe('a draw\'s budget, about in each reader\'s currency (slice 3.3b)', () => {
  /** Christmas's draw (Alex hosts; Alex, Sam, Robin and Mia, a kid, with kids in it) with a budget of CHF 50. */
  const budget = (h: Home, budgetMinor: number | null = 5000, budgetCurrency: string | null = 'CHF') => {
    if (!h.db.select().from(t.draw).get()) withDraws(h.db);
    h.db.update(t.draw).set({ budgetMinor, budgetCurrency }).where(eq(t.draw.id, 'd_xmas')).run();
  };
  const drawOf = async (h: Home, who: 'alex' | 'sam' | 'mia') => {
    const r = await as(h, who).get('/api/celebrations/c_xmas/draw');
    expect(r.statusCode, r.body).toBe(200);
    expectValid(ops.find((o) => o.op.operationId === 'getDraw')!, 200, r.json());
    return r.json() as { budgetMinor: number | null; budgetCurrency: string | null; budgetApprox?: unknown };
  };

  it('reads in rupees for whoever chose rupees, a kid too, and not at all for whoever reads the budget\'s own francs', async () => {
    h = await makeHome(ON);
    keepRates(h);
    budget(h);
    readsIn(h, 'sam', 'INR');
    readsIn(h, 'mia', 'INR');
    // CHF 50.00 is ₹5,370.90 (99.3505 / 0.9249): about ₹5,370
    expect(await drawOf(h, 'sam')).toMatchObject({ budgetMinor: 5000, budgetCurrency: 'CHF', budgetApprox: { amountMinor: 537000, currency: 'INR', rateOf: null } });
    expect((await drawOf(h, 'mia')).budgetApprox).toEqual({ amountMinor: 537000, currency: 'INR', rateOf: null });
    expect(await drawOf(h, 'alex')).not.toHaveProperty('budgetApprox');
    // nothing stored moved
    expect(h.db.select({ m: t.draw.budgetMinor, c: t.draw.budgetCurrency }).from(t.draw).get()).toEqual({ m: 5000, c: 'CHF' });
  });

  it('keeps the budget in francs when the household\'s currency changes, and those reading the new one see about it in theirs', async () => {
    h = await makeHome(ON);
    keepRates(h);
    budget(h);
    expect((await as(h, 'alex').send('PATCH', '/api/household', { currency: 'EUR' })).statusCode).toBe(200);
    // CHF 50.00 is EUR 54.06: about EUR 54
    expect(await drawOf(h, 'alex')).toMatchObject({ budgetMinor: 5000, budgetCurrency: 'CHF', budgetApprox: { amountMinor: 5400, currency: 'EUR', rateOf: null } });
  });

  it('dates an old rate, and is absent without a budget, without a rate, and with rates off', async () => {
    h = await makeHome(ON);
    readsIn(h, 'sam', 'INR');
    budget(h);
    expect(await drawOf(h, 'sam')).not.toHaveProperty('budgetApprox');
    keepRates(h, { asOf: dayBefore(12), fetchedAt: new Date(Date.now() - 12 * 86_400_000).toISOString() });
    expect((await drawOf(h, 'sam')).budgetApprox).toEqual({ amountMinor: 537000, currency: 'INR', rateOf: dayBefore(12) });
    budget(h, 5000, 'GBP');
    expect(await drawOf(h, 'sam')).not.toHaveProperty('budgetApprox');
    budget(h, null, null);
    expect(await drawOf(h, 'sam')).not.toHaveProperty('budgetApprox');
    await h.built.app.close();
    const db = h.db;
    h = await makeHome();
    readsIn(h, 'sam', 'INR');
    db.select().from(t.fxRate).all().forEach((r) => h!.db.insert(t.fxRate).values(r).run());
    budget(h);
    expect(await drawOf(h, 'sam')).not.toHaveProperty('budgetApprox');
  });

  it('reads in the currency a draw guest reads prices in: the link\'s, else the household\'s', async () => {
    h = await makeHome(ON);
    keepRates(h);
    budget(h);
    const made = await as(h, 'alex').send('POST', '/api/celebrations/c_xmas/guests', { name: 'Cousin Ada' });
    expect(made.statusCode, made.body).toBe(201);
    const opened = await h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token: made.json().url.split('#')[1] }, headers: { origin: ORIGIN } });
    expect(opened.statusCode, opened.body).toBe(200);
    const headers = { cookie: String([opened.headers['set-cookie']].flat()[0]).split(';')[0]!, 'x-keepsake-link': opened.json().link as string };
    const draw = async () => {
      const r = await h!.built.app.inject({ url: '/api/guest', headers });
      expect(r.statusCode, r.body).toBe(200);
      expectValid(ops.find((o) => o.op.operationId === 'getGuestPage')!, 200, r.json());
      return r.json().draw as { budgetMinor: number; budgetCurrency: string; budgetApprox?: unknown };
    };
    expect(await draw()).not.toHaveProperty('budgetApprox');
    expect((await h.built.app.inject({ method: 'PATCH', url: '/api/guest', payload: { currency: 'JPY' }, headers: { ...headers, origin: ORIGIN } })).statusCode).toBe(200);
    // CHF 50.00 is ¥9,363.71 (173.21 / 0.9249): about ¥9,360
    expect(await draw()).toMatchObject({ budgetMinor: 5000, budgetCurrency: 'CHF', budgetApprox: { amountMinor: 9360, currency: 'JPY', rateOf: null } });
  });
});
