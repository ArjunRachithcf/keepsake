// A price keeps its currency (slice 3.1, ADR 0016): a wish's price may be typed in any currency the server knows and is
// answered with it; the household's currency is only the default for a new figure; a group gift starts in its wish's
// currency and says so; and the admins get a one-time list of prices saved before this slice that look typed in
// another currency, to relabel by hand.
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, TEST_START, household, sessionCookie, spec, standalone, withM4 } from './helpers';

let built: BuiltApp | undefined;
afterEach(async () => { await built?.app.close(); built = undefined; });

const BEFORE = '2026-11-01T10:00:00.000Z';
type Who = 'alex' | 'sam' | 'robin';

async function app(o: { currency?: string | null } = {}) {
  const db: Db = withM4(household());
  if (o.currency !== null) db.insert(t.setting).values({ key: 'currency', value: o.currency ?? 'CHF' }).run();
  built = await buildApp(standalone(), db);
  const cookies = Object.fromEntries(['alex', 'sam', 'robin'].map((p) => [p, sessionCookie(db, `p_${p}`)]));
  const send = (who: Who, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) =>
    built!.app.inject({ method, url, ...(payload ? { payload } : {}), headers: { cookie: cookies[who]!, origin: ORIGIN } });
  const row = (id: string) => db.select({ priceMinor: t.wish.priceMinor, priceCurrency: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.id, id)).get();
  return { db, send, row };
}

describe('a wish\'s price in its own currency', () => {
  it('is kept in the currency it is typed in, and answered with it, in a household that uses another', async () => {
    const { send, row } = await app();
    const r = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A shawl', celebrationId: null, priceMinor: 129900, priceCurrency: 'INR' });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json()).toMatchObject({ priceMinor: 129900, priceCurrency: 'INR' });
    expect(row(r.json().id)).toEqual({ priceMinor: 129900, priceCurrency: 'INR' });
    // whoever reads it reads rupees: a giver as its person does
    expect((await send('robin', 'GET', `/api/people/p_sam`)).json().wishes.find((w: { id: string }) => w.id === r.json().id)).toMatchObject({ priceMinor: 129900, priceCurrency: 'INR' });
    // and the household's currency changing later changes nothing of it
    await send('alex', 'PATCH', '/api/household', { currency: 'EUR' });
    expect(row(r.json().id)).toEqual({ priceMinor: 129900, priceCurrency: 'INR' });
  });

  it('is in the household\'s currency when none is said; with no price there is no currency, whatever is sent', async () => {
    const { send } = await app();
    const plain = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A lamp', celebrationId: null, priceMinor: 4500 });
    expect(plain.json()).toMatchObject({ priceMinor: 4500, priceCurrency: 'CHF' });
    const none = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A hug', celebrationId: null, priceMinor: null, priceCurrency: 'JPY' });
    expect(none.json()).toMatchObject({ priceMinor: null, priceCurrency: null });
    const nulls = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A pen', celebrationId: null, priceMinor: 1200, priceCurrency: null });
    expect(nulls.json()).toMatchObject({ priceMinor: 1200, priceCurrency: 'CHF' });
  });

  it('refuses a code the server does not know, and says which field', async () => {
    const { send } = await app();
    for (const priceCurrency of ['XYZ', 'chf', 'EURO', 'Rs', 5, true]) {
      const r = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A shawl', celebrationId: null, priceMinor: 1000, priceCurrency });
      expect([r.statusCode, r.json().code, r.json().params?.field], String(priceCurrency)).toEqual([400, 'field_currency_or_null', 'priceCurrency']);
    }
  });

  it('needs a household currency only when the writer says none', async () => {
    const { send } = await app({ currency: null });
    const said = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A kite', celebrationId: null, priceMinor: 2000, priceCurrency: 'EUR' });
    expect(said.json()).toMatchObject({ priceMinor: 2000, priceCurrency: 'EUR' });
    const unsaid = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A kite', celebrationId: null, priceMinor: 2000 });
    expect([unsaid.statusCode, unsaid.json().code]).toEqual([409, 'no_currency_yet']);
    // the same figure again, as a form sends it, keeps its euros without a household currency
    const again = await send('sam', 'PATCH', `/api/wishes/${said.json().id}`, { note: 'Blue', priceMinor: 2000 });
    expect(again.json()).toMatchObject({ priceMinor: 2000, priceCurrency: 'EUR' });
  });

  it('is relabelled by a change that says another currency, with or without the figure, and kept by one that says none', async () => {
    const { send, row } = await app();
    const id = (await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A shawl', celebrationId: null, priceMinor: 129900 })).json().id as string;
    expect(row(id)).toEqual({ priceMinor: 129900, priceCurrency: 'CHF' });
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: 129900, priceCurrency: 'INR' });
    expect(row(id)).toEqual({ priceMinor: 129900, priceCurrency: 'INR' });
    await send('sam', 'PATCH', `/api/wishes/${id}`, { note: 'Silk', priceMinor: 129900 });
    expect(row(id)).toEqual({ priceMinor: 129900, priceCurrency: 'INR' });
    // alone, the figure as written stays: ₹1,299.00 is Rs 1,299, the rupee of Pakistan written with no fraction
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'PKR' });
    expect(row(id)).toEqual({ priceMinor: 1299, priceCurrency: 'PKR' });
    // a new figure without a currency is typed in the household's, as the form shows it
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: 9900 });
    expect(row(id)).toEqual({ priceMinor: 9900, priceCurrency: 'CHF' });
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: null, priceCurrency: 'EUR' });
    expect(row(id)).toEqual({ priceMinor: null, priceCurrency: null });
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'EUR' });
    expect(row(id)).toEqual({ priceMinor: null, priceCurrency: null });
  });

  it('relabelled by a currency alone keeps the figure as written, whatever digits the currencies use (review of 3.1)', async () => {
    const { send, row } = await app();
    const id = (await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A teapot', celebrationId: null, priceMinor: 1200 })).json().id as string;
    expect(row(id)).toEqual({ priceMinor: 1200, priceCurrency: 'CHF' });
    // CHF 12.00 is ¥12, not the ¥1,200 its minor units would read as in yen
    const yen = await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'JPY' });
    expect(yen.json()).toMatchObject({ priceMinor: 12, priceCurrency: 'JPY' });
    // ¥12 is 12.000 dinars (three digits), and back in francs CHF 12.00 again
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'KWD' });
    expect(row(id)).toEqual({ priceMinor: 12000, priceCurrency: 'KWD' });
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'CHF' });
    expect(row(id)).toEqual({ priceMinor: 1200, priceCurrency: 'CHF' });
    // CHF 12.50 has a fraction yen does not write: refused, never rounded, and the price stays as it was
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: 1250 });
    const odd = await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'JPY' });
    expect([odd.statusCode, odd.json().code]).toEqual([409, 'price_not_in_currency']);
    expect(row(id)).toEqual({ priceMinor: 1250, priceCurrency: 'CHF' });
    // with the figure, the figure sent is the price in that currency, as the form sends it
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: 1250, priceCurrency: 'JPY' });
    expect(row(id)).toEqual({ priceMinor: 1250, priceCurrency: 'JPY' });
  });

  it('sent with the figure, a currency takes its minor units as sent, as the contract says; only alone does it relabel (review of 3.1)', async () => {
    const { send, row } = await app();
    // a new wish: 1250 with JPY is ¥1,250, never rescaled from anything
    const id = (await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A kettle', celebrationId: null, priceMinor: 1250, priceCurrency: 'JPY' })).json().id as string;
    expect(row(id)).toEqual({ priceMinor: 1250, priceCurrency: 'JPY' });
    const answered = await send('alex', 'POST', '/api/questions/q_wish/wish', { name: 'A lamp', celebrationId: null, priceMinor: 1250, priceCurrency: 'KWD' });
    expect(answered.json()).toMatchObject({ priceMinor: 1250, priceCurrency: 'KWD' });
    // a change with the same minor units and another currency: as sent (¥1,250 becomes 1.250 dinars), no 409
    const same = await send('sam', 'PATCH', `/api/wishes/${id}`, { priceMinor: 1250, priceCurrency: 'KWD' });
    expect(same.statusCode, same.body).toBe(200);
    expect(row(id)).toEqual({ priceMinor: 1250, priceCurrency: 'KWD' });
    // what the contract says of it: a figure with a currency is taken as sent, a relabel is a currency sent alone in a
    // change, and creating a wish never relabels (there is no price before it)
    const said = (schema: string) => spec.components.schemas[schema].properties.priceCurrency.description as string;
    for (const schema of ['WishInput', 'AnswerWishInput']) {
      expect(said(schema)).toContain('minor units are taken as sent');
      expect(said(schema)).not.toMatch(/relabel/i);
    }
    expect(said('WishPatch')).toContain('Sent with `priceMinor`, it is the currency of that figure, its minor units taken as sent');
    expect(said('WishPatch')).toContain('Sent alone, it relabels the price there is');
    expect(said('WishPatch')).not.toMatch(/with the same figure/i);
  });

  it('may be said when a wish answers a question', async () => {
    const { send } = await app();
    const r = await send('alex', 'POST', '/api/questions/q_wish/wish', { name: 'A reading lamp', celebrationId: null, priceMinor: 4900, priceCurrency: 'GBP' });
    expect(r.statusCode, r.body).toBeLessThan(300);
    expect(r.json()).toMatchObject({ priceMinor: 4900, priceCurrency: 'GBP' });
  });

  it('a group gift starts in its wish\'s currency and says it, for good', async () => {
    const { send } = await app();
    const id = (await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A sitar', celebrationId: null, priceMinor: 2500000, priceCurrency: 'INR' })).json().id as string;
    const g = await send('robin', 'POST', `/api/wishes/${id}/group`, { targetMinor: 2500000, myShareMinor: 500000 });
    expect(g.statusCode, g.body).toBeLessThan(300);
    expect(g.json().gift.group).toMatchObject({ targetMinor: 2500000, currency: 'INR', myShareMinor: 500000 });
    // its wish relabelled afterwards leaves the gift's currency as it was
    await send('sam', 'PATCH', `/api/wishes/${id}`, { priceCurrency: 'EUR' });
    expect((await send('robin', 'GET', '/api/people/p_sam')).json().wishes.find((w: { id: string }) => w.id === id).gift.group.currency).toBe('INR');
  });
});

describe('"Prices that look like another currency" (admins, once)', () => {
  /** Prices written before this slice (BEFORE, ahead of `prices_own_from`) and one after; only the big early ones list. */
  function seed(db: Db) {
    const wish = (id: string, personId: string, priceMinor: number | null, priceCurrency: string | null, createdAt = BEFORE) =>
      db.insert(t.wish).values({ id, personId, name: id, priceMinor, priceCurrency, state: 'listed', position: 20, addedBy: personId, createdAt, updatedAt: createdAt }).run();
    wish('w_odd_shawl', 'p_sam', 129900_00, 'CHF'); // ₹1,29,900 saved as 129,900 francs
    wish('w_odd_yen', 'p_robin', 4500000, 'CHF'); // ¥45,000 saved as 45,000 francs
    wish('w_fine_bike', 'p_robin', 180000, 'CHF'); // 1,800 francs: under the 2,000 a typist is asked about
    wish('w_fine_rupees', 'p_sam', 1500000, 'INR'); // ₹15,000: under ₹200,000
    wish('w_no_price', 'p_sam', null, null);
    wish('w_after', 'p_sam', 999900, 'CHF', '2999-01-01T00:00:00.000Z'); // typed after this slice, with its currency shown
  }
  const rows = (r: { json: () => { prices: { wishId: string; relabelled: boolean; priceCurrency: string }[] } }) =>
    r.json().prices.map((p) => [p.wishId, p.priceCurrency, p.relabelled]);

  it('lists the early prices that look like another currency, the earliest first, to admins only', async () => {
    const { db, send } = await app();
    seed(db);
    const list = await send('alex', 'GET', '/api/household/odd-prices');
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json()).toEqual({
      open: true, total: 2,
      prices: [
        { wishId: 'w_odd_shawl', name: 'w_odd_shawl', person: { id: 'p_sam', name: 'Sam' }, priceMinor: 12990000, priceCurrency: 'CHF', relabelled: false },
        { wishId: 'w_odd_yen', name: 'w_odd_yen', person: { id: 'p_robin', name: 'Robin' }, priceMinor: 4500000, priceCurrency: 'CHF', relabelled: false },
      ],
    });
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBe(2);
    for (const who of ['sam', 'robin'] as const) {
      expect((await send(who, 'GET', '/api/household/odd-prices')).statusCode).toBe(403);
      expect((await send(who, 'PUT', '/api/household/odd-prices/w_odd_shawl', { currency: 'INR' })).statusCode).toBe(403);
      expect((await send(who, 'DELETE', '/api/household/odd-prices')).statusCode).toBe(403);
      expect((await send(who, 'GET', '/api/household')).json().oddPrices).toBeNull();
    }
  });

  it('an admin relabels one: its currency, never its figure as written, audited; it stays on the list, marked, to be put right', async () => {
    const { db, send, row } = await app();
    seed(db);
    const r = await send('alex', 'PUT', '/api/household/odd-prices/w_odd_shawl', { currency: 'INR' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ open: true, total: 2 });
    expect(rows(r)).toEqual([['w_odd_shawl', 'INR', true], ['w_odd_yen', 'CHF', false]]);
    expect(row('w_odd_shawl')).toEqual({ priceMinor: 12990000, priceCurrency: 'INR' });
    expect(db.select().from(t.audit).where(eq(t.audit.action, 'price_relabelled')).all()).toMatchObject([{ actorId: 'p_alex', subjectId: 'w_odd_shawl' }]);
    // a wrong choice (the next code down the list, with three digits) is chosen again, audited again; the list still
    // counts it; the figure as written stays through both: 45,000.000 dinars, then ¥45,000 (review of 3.1: not ¥4,500,000)
    const wrong = await send('alex', 'PUT', '/api/household/odd-prices/w_odd_yen', { currency: 'JOD' });
    expect(wrong.json().prices[1]).toMatchObject({ wishId: 'w_odd_yen', priceMinor: 45000000, priceCurrency: 'JOD' });
    expect(row('w_odd_yen')).toEqual({ priceMinor: 45000000, priceCurrency: 'JOD' });
    const fixed = await send('alex', 'PUT', '/api/household/odd-prices/w_odd_yen', { currency: 'JPY' });
    expect(rows(fixed)).toEqual([['w_odd_shawl', 'INR', true], ['w_odd_yen', 'JPY', true]]);
    expect(fixed.json().prices[1]).toMatchObject({ priceMinor: 45000, priceCurrency: 'JPY' });
    expect(row('w_odd_yen')).toEqual({ priceMinor: 45000, priceCurrency: 'JPY' });
    expect(db.select().from(t.audit).where(eq(t.audit.action, 'price_relabelled')).all()).toHaveLength(3);
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBe(2);
    // a price not on the list is not relabelled from it, whether it exists or not
    for (const id of ['w_fine_bike', 'w_fine_rupees', 'w_no_price', 'w_after', 'w_nope']) expect((await send('alex', 'PUT', `/api/household/odd-prices/${id}`, { currency: 'INR' })).statusCode, id).toBe(404);
    expect(row('w_fine_bike')).toEqual({ priceMinor: 180000, priceCurrency: 'CHF' });
    for (const currency of ['XYZ', 'inr', null, undefined]) {
      const bad = await send('alex', 'PUT', '/api/household/odd-prices/w_odd_shawl', currency === undefined ? {} : { currency });
      expect([bad.statusCode, bad.json().code], String(currency)).toEqual([400, 'field_currency']);
    }
  });

  it('a relabel comes back to the figure typed, and refuses a currency that cannot write it rather than round it', async () => {
    const { db, send, row } = await app();
    seed(db);
    const wish = (id: string, priceMinor: number) =>
      db.insert(t.wish).values({ id, personId: 'p_robin', name: id, priceMinor, priceCurrency: 'CHF', state: 'listed', position: 40, addedBy: 'p_robin', createdAt: BEFORE, updatedAt: BEFORE }).run();
    wish('w_cents', 4500050); // CHF 45,000.50: yen has no fraction for the 50
    wish('w_huge', 50_000_000_000); // CHF 500,000,000.00: 500,000,000.000 dinars is over the largest amount kept
    const relabel = (id: string, currency: string) => send('alex', 'PUT', `/api/household/odd-prices/${id}`, { currency });
    // ¥45,000 to francs and back: the minor units follow each currency's digits, the figure stays 45,000
    await relabel('w_odd_yen', 'JPY');
    expect(row('w_odd_yen')).toEqual({ priceMinor: 45000, priceCurrency: 'JPY' });
    await relabel('w_odd_yen', 'CHF');
    expect(row('w_odd_yen')).toEqual({ priceMinor: 4500000, priceCurrency: 'CHF' });
    // three digits: 129,900 francs are 129,900.000 dinars, and back in rupees ₹1,29,900.00
    await relabel('w_odd_shawl', 'KWD');
    expect(row('w_odd_shawl')).toEqual({ priceMinor: 129900000, priceCurrency: 'KWD' });
    await relabel('w_odd_shawl', 'INR');
    expect(row('w_odd_shawl')).toEqual({ priceMinor: 12990000, priceCurrency: 'INR' });
    const audited = () => db.select().from(t.audit).where(eq(t.audit.action, 'price_relabelled')).all().length;
    expect(audited()).toBe(4);
    for (const [id, currency] of [['w_cents', 'JPY'], ['w_huge', 'KWD']] as const) {
      const r = await relabel(id, currency);
      expect([r.statusCode, r.json().code], id).toEqual([409, 'price_not_in_currency']);
    }
    expect([row('w_cents'), row('w_huge')]).toEqual([{ priceMinor: 4500050, priceCurrency: 'CHF' }, { priceMinor: 50_000_000_000, priceCurrency: 'CHF' }]);
    expect(audited()).toBe(4);
    // a currency with the same digits or more still writes it
    expect((await relabel('w_cents', 'INR')).statusCode).toBe(200);
    expect(row('w_cents')).toEqual({ priceMinor: 4500050, priceCurrency: 'INR' });
  });

  it('also lists a price over 20 times a budget its list\'s draw had in that currency, as ₹1,299 saved as francs for a 30-franc draw', async () => {
    const { db, send } = await app();
    seed(db);
    const draw = (id: string, celebrationId: string, year: number, budgetMinor: number | null, budgetCurrency: string | null) =>
      db.insert(t.draw).values({ id, celebrationId, year, rulesVersion: 1, budgetMinor, budgetCurrency, createdAt: BEFORE, updatedAt: BEFORE }).run();
    draw('d_xmas_then', 'c_xmas', 2025, 3000, 'CHF'); // 30 francs once
    draw('d_xmas_now', 'c_xmas', 2026, 5000, 'CHF'); // 50 now: the smallest counts
    draw('d_mia', 'c_mia', 2026, 3000, 'EUR'); // a budget in euros says nothing of a price in francs
    const w = (id: string, priceMinor: number, priceCurrency: string, celebrationId: string | null) =>
      db.insert(t.wish).values({ id, personId: 'p_robin', name: id, priceMinor, priceCurrency, celebrationId, state: 'listed', position: 30, addedBy: 'p_robin', createdAt: BEFORE, updatedAt: BEFORE }).run();
    w('w_rupee_shawl', 129900, 'CHF', 'c_xmas'); // CHF 1,299: under 2,000, over 20 × 30
    w('w_fair_boots', 60000, 'CHF', 'c_xmas'); // CHF 600: exactly 20 × 30, not over
    w('w_mia_franc', 129900, 'CHF', 'c_mia'); // its draw's budget is in euros
    w('w_any_time', 129900, 'CHF', null); // on no list
    const list = await send('alex', 'GET', '/api/household/odd-prices');
    expect(rows(list).map(([id]) => id)).toEqual(['w_odd_shawl', 'w_odd_yen', 'w_rupee_shawl']);
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBe(3);
  });

  it('counts and relabels only the prices the admin sees (removed first, then counted)', async () => {
    const { db, send, row } = await app();
    seed(db);
    // Mia's slime kit waits for Sam, her parent: Alex, an admin but not her parent, does not see it (ADR 0003)
    db.update(t.wish).set({ priceMinor: 2500000, priceCurrency: 'CHF' }).where(eq(t.wish.id, 'w_mia_slime')).run();
    expect(rows(await send('alex', 'GET', '/api/household/odd-prices')).map(([id]) => id)).toEqual(['w_odd_shawl', 'w_odd_yen']);
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBe(2);
    expect((await send('alex', 'PUT', '/api/household/odd-prices/w_mia_slime', { currency: 'INR' })).statusCode).toBe(404);
    expect(row('w_mia_slime')).toEqual({ priceMinor: 2500000, priceCurrency: 'CHF' });
    // Sam, made an admin, sees it on the list (the sample household's wishes were written before the release)
    db.update(t.person).set({ role: 'admin', adminSince: BEFORE }).where(eq(t.person.id, 'p_sam')).run();
    expect(rows(await send('sam', 'GET', '/api/household/odd-prices')).map(([id]) => id)).toContain('w_mia_slime');
    expect((await send('sam', 'GET', '/api/household')).json().oddPrices).toBe(3);
  });

  it('leaves out what a test writes: the tests\' release is their first moment, not the real clock\'s', async () => {
    const { db, send } = await app();
    expect(db.select().from(t.setting).where(eq(t.setting.key, 'prices_own_from')).get()?.value).toBe(TEST_START);
    const big = await send('sam', 'POST', '/api/wishes', { personId: 'p_sam', name: 'A piano', celebrationId: null, priceMinor: 500000 });
    expect(big.statusCode, big.body).toBe(201);
    expect((await send('alex', 'GET', '/api/household/odd-prices')).json()).toEqual({ open: true, total: 0, prices: [] });
  });

  it('"the rest are right" ends the list for every admin, for good', async () => {
    const { db, send, row } = await app();
    seed(db);
    const done = await send('alex', 'DELETE', '/api/household/odd-prices');
    expect(done.json()).toEqual({ open: false, total: 0, prices: [] });
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBeNull();
    expect(row('w_odd_shawl')).toEqual({ priceMinor: 12990000, priceCurrency: 'CHF' });
    expect((await send('alex', 'PUT', '/api/household/odd-prices/w_odd_shawl', { currency: 'INR' })).statusCode).toBe(404);
    expect(db.select().from(t.audit).where(eq(t.audit.action, 'odd_prices_checked')).all()).toHaveLength(1);
    // said twice, nothing more happens
    await send('alex', 'DELETE', '/api/household/odd-prices');
    expect(db.select().from(t.audit).where(eq(t.audit.action, 'odd_prices_checked')).all()).toHaveLength(1);
  });

  it('is empty where nothing looks odd (a database begun with this slice too: its prices are all typed after it)', async () => {
    const { send } = await app();
    expect((await send('alex', 'GET', '/api/household/odd-prices')).json()).toEqual({ open: true, total: 0, prices: [] });
    expect((await send('alex', 'GET', '/api/household')).json().oddPrices).toBe(0);
  });
});
