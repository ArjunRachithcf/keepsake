// Money (slice 0.3b, ADR 0016): every new price, group gift target and draw budget is stamped with the household's
// currency when it is written, and keeps it when the household's currency changes; an amount's minor units are the
// currency's own (Intl); the cap is 100,000,000,000 minor units everywhere. These tests read the rows; the answers'
// currencies, and a price typed in another currency, are test/price-currency.test.ts's (slice 3.1).
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { MONEY_MAX, isCurrency, minorDigits, sameFigure } from '../src/money/currencies';
import { minorUnits } from '../src/wishes/preview';
import { ORIGIN, household, sessionCookie, standalone, withDraws } from './helpers';

let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; });

async function app(o: { currency?: string | null; draws?: boolean } = {}) {
  const db: Db = o.draws ? withDraws(household()) : household();
  if (o.currency !== null) db.insert(t.setting).values({ key: 'currency', value: o.currency ?? 'CHF' }).run();
  built = await buildApp(standalone(), db);
  const cookies = Object.fromEntries(['alex', 'sam', 'robin'].map((p) => [p, sessionCookie(db, `p_${p}`)]));
  const send = (who: 'alex' | 'sam' | 'robin', method: 'POST' | 'PATCH' | 'PUT', url: string, payload: object) =>
    built!.app.inject({ method, url, payload, headers: { cookie: cookies[who]!, origin: ORIGIN } });
  const household_ = (currency: string | null) => send('alex', 'PATCH', '/api/household', { currency });
  const wish = (id: string) => db.select({ priceMinor: t.wish.priceMinor, priceCurrency: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.id, id)).get();
  return { db, send, setHousehold: household_, wish };
}

describe('currencies', () => {
  it('knows ISO 4217 codes through Intl, and refuses made-up or lower-case ones', () => {
    expect(['CHF', 'EUR', 'INR', 'JPY', 'KWD', 'USD'].every(isCurrency)).toBe(true);
    expect(['chf', 'XYZ', 'CH', 'EURO', '', null, 5].some(isCurrency)).toBe(false);
  });

  it('counts minor units as Intl writes them: 2, 0 for yen, 3 for dinars', () => {
    expect(['CHF', 'EUR', 'INR', 'USD'].map(minorDigits)).toEqual([2, 2, 2, 2]);
    expect(['JPY', 'KRW', 'KWD', 'BHD'].map(minorDigits)).toEqual([0, 0, 3, 3]);
    expect(minorDigits('nope')).toBe(2);
  });

  it('relabels the same figure as written into another currency\'s minor units, and never rounds (review of 3.1)', () => {
    expect(sameFigure(4500000, 'CHF', 'JPY')).toBe(45000); // CHF 45,000.00 → ¥45,000
    expect(sameFigure(45000, 'JPY', 'CHF')).toBe(4500000);
    expect(sameFigure(4500000, 'CHF', 'KWD')).toBe(45000000); // 45,000.000 dinars
    expect(sameFigure(45000000, 'KWD', 'JPY')).toBe(45000);
    expect(sameFigure(129900, 'CHF', 'INR')).toBe(129900); // same digits: unchanged
    expect(sameFigure(1250, 'CHF', 'JPY')).toBeNull(); // CHF 12.50: yen has no fraction
    expect(sameFigure(12345, 'KWD', 'CHF')).toBeNull(); // 12.345 dinars: francs have two digits
    expect(sameFigure(12340, 'KWD', 'CHF')).toBe(1234);
    expect(sameFigure(MONEY_MAX, 'CHF', 'KWD')).toBeNull(); // over the largest amount kept
    expect(sameFigure(MONEY_MAX / 10, 'CHF', 'KWD')).toBe(MONEY_MAX);
  });

  it('a page\'s price is read in its currency\'s own minor units, up to the cap', () => {
    expect(minorUnits('12.5', 'KWD')).toBe(12500);
    // Dinars are written with three decimals: "12.345" is twelve dinars, not twelve thousand.
    expect(minorUnits('12.345', 'KWD')).toBe(12345);
    expect(minorUnits('1.250', 'KWD')).toBe(1250);
    expect(minorUnits('KWD 1,234.500', 'KWD')).toBe(1234500);
    expect(minorUnits('1,250', 'BHD')).toBe(1250000); // a comma before three digits still groups thousands
    expect(minorUnits('1.250.000', 'KWD')).toBe(1250000000); // so does a "." that comes twice
    expect(minorUnits('1.250', 'CHF')).toBe(125000); // and a "." before three digits elsewhere
    expect(minorUnits('1,299', 'INR')).toBe(129900);
    expect(minorUnits('1500', 'JPY')).toBe(1500);
    expect(minorUnits('1,000,000,000', 'CHF')).toBe(MONEY_MAX);
    expect(minorUnits('1,000,000,000.01', 'CHF')).toBeNull();
  });
});

describe('a wish\'s price', () => {
  it('is stamped with the household\'s currency, and keeps it when the household\'s currency changes', async () => {
    const { send, setHousehold, wish } = await app();
    const r = await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'A lamp', celebrationId: null, priceMinor: 4500 });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().id as string;
    expect(wish(id)).toEqual({ priceMinor: 4500, priceCurrency: 'CHF' });
    expect((await setHousehold('EUR')).statusCode).toBe(200);
    // The same figure again (a form sends every field) relabels nothing; nor does an edit of another field.
    expect((await send('alex', 'PATCH', `/api/wishes/${id}`, { note: 'Brass', priceMinor: 4500 })).statusCode).toBe(200);
    expect(wish(id)).toEqual({ priceMinor: 4500, priceCurrency: 'CHF' });
    // A new figure is typed in the household's currency of now.
    expect((await send('alex', 'PATCH', `/api/wishes/${id}`, { priceMinor: 3900 })).statusCode).toBe(200);
    expect(wish(id)).toEqual({ priceMinor: 3900, priceCurrency: 'EUR' });
    // No price, no currency.
    expect((await send('alex', 'PATCH', `/api/wishes/${id}`, { priceMinor: null })).statusCode).toBe(200);
    expect(wish(id)).toEqual({ priceMinor: null, priceCurrency: null });
    // A suggestion is stamped the same way.
    const s = await send('robin', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A pan', celebrationId: null, priceMinor: 6000 });
    expect(s.statusCode, s.body).toBe(201);
    expect(wish(s.json().id)).toEqual({ priceMinor: 6000, priceCurrency: 'EUR' });
  });

  it('without a household currency: a new price is refused, a kept one is not', async () => {
    const { db, send, setHousehold, wish } = await app();
    const id = (await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'A lamp', celebrationId: null, priceMinor: 4500 })).json().id as string;
    await setHousehold(null);
    const refused = await send('alex', 'PATCH', `/api/wishes/${id}`, { priceMinor: 5000 });
    expect([refused.statusCode, refused.json().code]).toEqual([409, 'no_currency_yet']);
    expect((await send('alex', 'PATCH', `/api/wishes/${id}`, { note: 'x', priceMinor: 4500 })).statusCode).toBe(200);
    expect(wish(id)).toEqual({ priceMinor: 4500, priceCurrency: 'CHF' });
    const none = await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'A rug', celebrationId: null, priceMinor: 100 });
    expect([none.statusCode, none.json().code]).toEqual([409, 'no_currency_yet']);
    expect(db.select().from(t.wish).where(eq(t.wish.name, 'A rug')).all()).toEqual([]);
  });

  it('may be up to 100,000,000,000 minor units (₹1,000,000,000), not more', async () => {
    const { send, setHousehold, wish } = await app();
    await setHousehold('INR');
    const ok = await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'A house', celebrationId: null, priceMinor: MONEY_MAX });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(wish(ok.json().id)).toEqual({ priceMinor: MONEY_MAX, priceCurrency: 'INR' });
    const over = await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'Two houses', celebrationId: null, priceMinor: MONEY_MAX + 1 });
    expect([over.statusCode, over.json().params?.field]).toEqual([400, 'priceMinor']);
  });

  it('a made-up household currency stored before codes were checked is stamped on nothing', async () => {
    const { db, send } = await app({ currency: 'XYZ' });
    const r = await send('alex', 'POST', '/api/wishes', { personId: 'p_alex', name: 'A rug', celebrationId: null, priceMinor: 100 });
    expect([r.statusCode, r.json().code]).toEqual([409, 'no_currency_yet']);
    const g = await send('alex', 'POST', '/api/wishes/w_mia_bike/group', { targetMinor: 5000 });
    expect([g.statusCode, g.json().code]).toEqual([409, 'no_currency_yet']);
    expect(db.select().from(t.wish).where(eq(t.wish.name, 'A rug')).all()).toEqual([]);
  });

  it('the household\'s currency is an ISO 4217 code Intl knows', async () => {
    const { setHousehold } = await app();
    const r = await setHousehold('XYZ');
    expect([r.statusCode, r.json().code]).toEqual([400, 'currency_code']);
  });

  it('an imported price is stamped with the household\'s currency, in its minor units', async () => {
    const { db, send, setHousehold } = await app();
    await setHousehold('JPY');
    const r = await send('alex', 'POST', '/api/import', { csv: 'Person,Item,Price\nAlex,A kite,1500\nSam,A book,250000000000\n' });
    expect(r.statusCode, r.body).toBe(200);
    expect(db.select({ name: t.wish.name, priceMinor: t.wish.priceMinor, priceCurrency: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.addedBy, 'p_alex')).all()
      .filter((w) => w.name === 'A kite')).toEqual([{ name: 'A kite', priceMinor: 1500, priceCurrency: 'JPY' }]);
    // Over the cap: kept without a price (and so without a currency).
    expect(db.select({ priceMinor: t.wish.priceMinor, priceCurrency: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.name, 'A book')).all()).toEqual([{ priceMinor: null, priceCurrency: null }]);
  });
});

describe('a group gift', () => {
  it('a wish without a price: in the household\'s currency when it starts, for good; its target and shares go up to the cap', async () => {
    const { db, send, setHousehold } = await app();
    await setHousehold('INR');
    const r = await send('alex', 'POST', '/api/wishes/w_mia_bike/group', { targetMinor: MONEY_MAX });
    expect(r.statusCode, r.body).toBe(200);
    const gift = () => db.select({ targetMinor: t.groupGift.targetMinor, currency: t.groupGift.currency }).from(t.groupGift).where(eq(t.groupGift.wishId, 'w_mia_bike')).get();
    expect(gift()).toEqual({ targetMinor: MONEY_MAX, currency: 'INR' });
    await setHousehold('CHF');
    expect((await send('alex', 'PATCH', '/api/wishes/w_mia_bike/group', { targetMinor: 2_000_000 })).statusCode).toBe(200);
    expect(gift()).toEqual({ targetMinor: 2_000_000, currency: 'INR' });
    const share = await send('sam', 'PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 2_000_000 });
    expect(share.statusCode, share.body).toBe(200);
    const over = await send('alex', 'PATCH', '/api/wishes/w_mia_bike/group', { targetMinor: MONEY_MAX + 1 });
    expect([over.statusCode, over.json().params?.field], over.body).toEqual([400, 'targetMinor']);
  });

  it('is in the wish\'s own currency, not the household\'s of now', async () => {
    const { db, send, setHousehold, wish } = await app();
    db.update(t.wish).set({ priceMinor: 50000, priceCurrency: 'CHF' }).where(eq(t.wish.id, 'w_mia_bike')).run(); // priced while the household was in CHF
    expect(wish('w_mia_bike')).toEqual({ priceMinor: 50000, priceCurrency: 'CHF' });
    await setHousehold('INR');
    const r = await send('alex', 'POST', '/api/wishes/w_mia_bike/group', { targetMinor: 50000 });
    expect(r.statusCode, r.body).toBe(200);
    expect(db.select({ currency: t.groupGift.currency }).from(t.groupGift).where(eq(t.groupGift.wishId, 'w_mia_bike')).get()).toEqual({ currency: 'CHF' });
  });

  it('a priced wish starts one even without a household currency', async () => {
    const { db, send, setHousehold } = await app();
    db.update(t.wish).set({ priceMinor: 50000, priceCurrency: 'CHF' }).where(eq(t.wish.id, 'w_mia_bike')).run(); // priced while the household was in CHF
    await setHousehold(null);
    const r = await send('alex', 'POST', '/api/wishes/w_mia_bike/group', { targetMinor: 50000 });
    expect(r.statusCode, r.body).toBe(200);
    expect(db.select({ currency: t.groupGift.currency }).from(t.groupGift).where(eq(t.groupGift.wishId, 'w_mia_bike')).get()).toEqual({ currency: 'CHF' });
  });

  it('without a household currency, none starts', async () => {
    const { send } = await app({ currency: null });
    const r = await send('alex', 'POST', '/api/wishes/w_mia_bike/group', { targetMinor: 5000 });
    expect([r.statusCode, r.json().code]).toEqual([409, 'no_currency_yet']);
  });
});

describe('a draw\'s budget', () => {
  const budget = (db: Db) => db.select({ budgetMinor: t.draw.budgetMinor, budgetCurrency: t.draw.budgetCurrency }).from(t.draw).where(eq(t.draw.celebrationId, 'c_cousins')).get();

  it('is stamped with the household\'s currency, keeps it while its figure stays, and a new figure takes the household\'s of now', async () => {
    const { db, send, setHousehold } = await app({ draws: true });
    const r = await send('alex', 'POST', '/api/celebrations/c_cousins/draw', { people: ['p_alex', 'p_sam', 'p_robin'], budgetMinor: 5000 });
    expect(r.statusCode, r.body).toBe(201);
    expect(budget(db)).toEqual({ budgetMinor: 5000, budgetCurrency: 'CHF' });
    await setHousehold('EUR');
    // The same figure again (the form sends every field) relabels nothing.
    expect((await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: 5000, notLastYear: true })).statusCode).toBe(200);
    expect(budget(db)).toEqual({ budgetMinor: 5000, budgetCurrency: 'CHF' });
    // A figure typed now is typed in the household's currency, as the form labels it, like a wish's price.
    expect((await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: 6000 })).statusCode).toBe(200);
    expect(budget(db)).toEqual({ budgetMinor: 6000, budgetCurrency: 'EUR' });
    // Without a household currency, a change that keeps the budget is not refused for it.
    await setHousehold(null);
    expect((await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { notLastYear: false })).statusCode).toBe(200);
    expect(budget(db)).toEqual({ budgetMinor: 6000, budgetCurrency: 'EUR' });
    expect((await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: null })).statusCode).toBe(200);
    expect(budget(db)).toEqual({ budgetMinor: null, budgetCurrency: null });
    const again = await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: 4000 });
    expect([again.statusCode, again.json().code]).toEqual([409, 'no_currency_yet']);
    await setHousehold('EUR');
    expect((await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: MONEY_MAX })).statusCode).toBe(200);
    expect(budget(db)).toEqual({ budgetMinor: MONEY_MAX, budgetCurrency: 'EUR' });
    const over = await send('alex', 'PATCH', '/api/celebrations/c_cousins/draw', { budgetMinor: MONEY_MAX + 1 });
    expect([over.statusCode, over.json().params?.field], over.body).toEqual([400, 'budgetMinor']);
  });

  it('no budget, no currency', async () => {
    const { db, send } = await app({ draws: true });
    expect((await send('alex', 'POST', '/api/celebrations/c_cousins/draw', { people: ['p_alex', 'p_sam'], budgetMinor: null })).statusCode).toBe(201);
    expect(budget(db)).toEqual({ budgetMinor: null, budgetCurrency: null });
  });
});
