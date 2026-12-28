// @vitest-environment happy-dom
// Typing a price (slice 1.1, ADR 0016): what the box reads, the currency a typed price names, a price that looks typed
// in another currency asked about before it is saved, round amounts without ".00", and a measure's decimal kept in a
// name read from a link. The amounts the server reads alike are in contracts/amounts.json (amounts.contract.test.ts).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Wish } from '../src/api';
import { CelebrationForm } from '../src/celebration-form';
import { DrawForm, bigBudgetOk, drawInput, defaultDrawOptions } from '../src/draw';
import { GiftLine } from '../src/gift';
import { isBigAmount, namesOther, parseMoney, shortMoney, toMoneyText } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { nameInLink } from '../src/shop-link';
import { ConfirmHost, Sheet } from '../src/ui';
import { WishForm } from '../src/wish-form';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
/** Intl writes some spaces as no-break ones: compared as plain spaces. */
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('what the price box reads', () => {
  it('names the currency a price is typed in, if it says one', () => {
    expect(parseMoney('24', 'CHF')).toEqual({ minor: 2400, names: null });
    expect(parseMoney('Fr. 50.-', 'CHF')).toEqual({ minor: 5000, names: 'fr' });
    expect(parseMoney('50.- CHF', 'CHF')).toEqual({ minor: 5000, names: 'CHF' });
    expect(parseMoney('20 francs', 'CHF')).toEqual({ minor: 2000, names: 'fr' });
    expect(parseMoney('₹1,299', 'CHF')).toEqual({ minor: 129900, names: 'INR' });
    expect(parseMoney('Rs. 1,29,900', 'INR')).toEqual({ minor: 12990000, names: 'rs' });
    expect(parseMoney('45 €', 'CHF')).toEqual({ minor: 4500, names: 'EUR' });
    expect(parseMoney('usd 20', 'CHF')).toEqual({ minor: 2000, names: 'USD' });
    expect(parseMoney('$20', 'CHF')).toEqual({ minor: 2000, names: '$' });
  });

  it('is nothing when empty, and no price when its words are not a currency', () => {
    expect(parseMoney('  ', 'CHF')).toBeNull();
    for (const s of ['about 20', 'CHF 20 CHF', '20 apples', 'XYZ 20', '.50', 'twenty']) expect(parseMoney(s, 'CHF'), s).toBeUndefined();
  });

  it('tells another currency from the household\'s, a shared sign included', () => {
    const named = (s: string, c: string) => namesOther(parseMoney(s, c)!, c);
    expect(named('20', 'CHF')).toBe(false);
    expect(named('CHF 20', 'CHF')).toBe(false);
    expect(named('₹1,299', 'CHF')).toBe(true);
    expect(named('$20', 'CHF')).toBe(true);
    expect(named('$20', 'CAD')).toBe(false);
    expect(named('20 kr', 'SEK')).toBe(false);
    expect(named('20 kr', 'EUR')).toBe(true);
    expect(named('¥1500', 'JPY')).toBe(false);
  });

  it('takes a rupee, franc or dollar sign as the household\'s own where it shares the sign', () => {
    const named = (s: string, c: string) => namesOther(parseMoney(s, c)!, c);
    for (const [s, c] of [['Rs. 500', 'PKR'], ['₨ 500', 'LKR'], ['Rs 500', 'NPR'], ['500 rupees', 'INR'], ['$20000', 'CLP'], ['$500', 'ARS'],
      ['20 francs', 'XOF'], ['Fr. 50.-', 'CHF'], ['20 fr', 'XAF']] as const) expect(named(s, c), `${s} in ${c}`).toBe(false);
    for (const [s, c] of [['Rs. 500', 'CHF'], ['20 francs', 'EUR'], ['₹500', 'PKR'], ['CHF 20', 'XOF'], ['$20', 'EUR']] as const) expect(named(s, c), `${s} in ${c}`).toBe(true);
  });

  it('reads a code with a full stop after it, as the server does', () => {
    expect(parseMoney('20 CHF.', 'CHF')).toEqual({ minor: 2000, names: 'CHF' });
    expect(parseMoney('EUR. 20', 'CHF')).toEqual({ minor: 2000, names: 'EUR' });
    expect(parseMoney('20 CHF..', 'CHF')).toBeUndefined();
  });

  it('refuses a fraction in a currency with no minor units, but takes ".00" and thousands', () => {
    for (const s of ['1.5', '1500,5', '1.05', '¥1500.50']) expect(parseMoney(s, 'JPY'), s).toBeUndefined();
    expect(parseMoney('1500.00', 'JPY')).toEqual({ minor: 1500, names: null });
    expect(parseMoney('1,005', 'JPY')).toEqual({ minor: 1005, names: null });
    expect(parseMoney('3,000,000', 'KRW')).toEqual({ minor: 3000000, names: null });
    expect(parseMoney('1.5', 'CHF')).toEqual({ minor: 150, names: null });
  });

  it('calls a price big over 2,000 of the currency\'s units', () => {
    expect(isBigAmount(200000, 'CHF')).toBe(false);
    expect(isBigAmount(200001, 'CHF')).toBe(true);
    expect(isBigAmount(200001, 'EUR')).toBe(true);
  });

  it('where 2,000 units buys little, waits for about as much as 2,000 francs', () => {
    expect(isBigAmount(250_000, 'JPY')).toBe(false);
    expect(isBigAmount(300_001, 'JPY')).toBe(true);
    expect(isBigAmount(129_900_00, 'INR')).toBe(false);
    expect(isBigAmount(200_000_01, 'INR')).toBe(true);
    expect(isBigAmount(2_500_000, 'KRW')).toBe(false);
  });

  it('writes a round amount without ".00", in the box and on the page', async () => {
    expect(toMoneyText(12900, 'CHF')).toBe('129');
    expect(toMoneyText(12950, 'CHF')).toBe('129.50');
    expect(toMoneyText(1500, 'JPY')).toBe('1500');
    expect(toMoneyText(12000, 'KWD')).toBe('12');
    await setLocale('fr');
    try { expect(shortMoney(8900, 'CHF').replace(/\s/g, ' ')).toBe('89 CHF'); } finally { await setLocale('en'); }
  });
});

describe('a draw\'s budget', () => {
  const o = (budget: string) => ({ ...defaultDrawOptions(['p_a', 'p_b'], new Set(), '2026-12-24'), budget });
  it('takes "50.-" and names another currency', () => {
    expect(drawInput(o('50.-'), 'CHF')).toMatchObject({ budgetMinor: 5000 });
    expect(drawInput(o(''), 'CHF')).toMatchObject({ budgetMinor: null });
    expect(drawInput(o('₹2000'), 'CHF')).toBe('Budgets here are in CHF. Type the budget in CHF.');
    expect(drawInput(o('lots'), 'CHF')).toBe('The budget is a number, like 30 or 30.50.');
  });

  it('is asked about over 2,000 units, and not again when it has not changed', async () => {
    const asked: string[] = [];
    const ask = (async (q: { title: string }) => { asked.push(q.title); return false; }) as unknown as Parameters<typeof bigBudgetOk>[0];
    const input = (b: number | null) => ({ ...(drawInput(o(''), 'CHF') as object), budgetMinor: b }) as Parameters<typeof bigBudgetOk>[1];
    expect(await bigBudgetOk(ask, input(5000), null, 'CHF')).toBe(true);
    expect(await bigBudgetOk(ask, input(250000), { minor: 250000, currency: 'CHF' }, 'CHF')).toBe(true);
    expect(asked).toEqual([]);
    expect(await bigBudgetOk(ask, input(250000), null, 'CHF')).toBe(false);
    expect(asked.map((x) => x.replace(/\s/g, ' '))).toEqual(['A budget of CHF 2,500 for each gift?']);
  });
});

describe('a name read from a link', () => {
  it('keeps a measure\'s decimal', () => {
    expect(nameInLink('https://shop.example/p/stanley-thermos-1-18-l-12345678')).toBe('Stanley thermos 1.18 l');
    expect(nameInLink('https://shop.example/p/olive-oil-0-75-l')).toBe('Olive oil 0.75 l');
    expect(nameInLink('https://shop.example/p/lego-set-24-12-pieces')).toBe('Lego set 24 12 pieces');
    expect(nameInLink('https://shop.example/p/water-1-5-l')).toBe('Water 1.5 l');
  });

  it('leaves packs and sets as they are', () => {
    expect(nameInLink('https://shop.example/p/coca-cola-24-33-cl')).toBe('Coca cola 24 33 cl');
    expect(nameInLink('https://shop.example/p/evian-6-50-cl')).toBe('Evian 6 50 cl');
    expect(nameInLink('https://shop.example/p/hantel-set-2-10-kg')).toBe('Hantel set 2 10 kg');
    expect(nameInLink('https://shop.example/p/serum-2-30-ml')).toBe('Serum 2 30 ml');
    expect(nameInLink('https://shop.example/p/lego-set-10-12-l-box')).toBe('Lego set 10 12 l box');
  });
});

describe('the price field', () => {
  let root: Root;
  let calls: { method: string; url: string; body: unknown }[];
  let budget: number | null;
  /** The draw budget's own currency (slice 3.4). */
  let budgetIn: string;
  /** Holds the draw's answer back until it is let go. */
  let gate: Promise<void> | null;
  let preview: unknown;
  beforeEach(() => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    calls = []; budget = null; budgetIn = 'CHF'; gate = null; preview = null;
    vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
      calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined });
      if (url.endsWith('/draw') && init.method === 'GET') { if (gate) await gate; return { status: 200, ok: true, json: async () => ({ budgetMinor: budget, budgetCurrency: budget === null ? null : budgetIn }) }; }
      if (url.endsWith('/link-preview')) return { status: 200, ok: true, json: async () => preview };
      return { status: 201, ok: true, json: async () => ({ id: 'w_new' }) };
    });
  });
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

  const me = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
  const household = { me, people: [me], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', converts: [] } as unknown as Household;
  const santa = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne'], nextDate: '2026-12-24', draw: { year: 2026 } } as unknown as Celebration;
  const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement;
  const input = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
  const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const render = (child: React.ReactElement, hh: Household = household) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } },
    h(ConfirmHost, null, h(Sheet, { full: true, title: 'A sheet', open: true, onClose: () => undefined, children: child })))));
  const open = async (initialFor: string | null = null, { onDone = () => undefined, hh = household, said = 'A lamp' }: { onDone?: () => void; hh?: Household; said?: string } = {}) => {
    render(h(WishForm, { personId: 'p_anne', celebrations: [santa], initialFor, onDone }), hh);
    await wait(20);
    type(document.querySelector('textarea')!, said);
    if (said.startsWith('https:')) await wait(400);
    act(() => button(/^Next/).click());
  };
  const save = async () => { await act(async () => { button(/^Add (the wish|to)/).click(); }); await wait(10); };
  const posted = () => calls.filter((c) => c.method === 'POST');
  const alert = () => document.querySelector('[role="alert"]')?.textContent ?? '';

  const chip = () => document.querySelector<HTMLButtonElement>('.ks-cur')!;
  it('is labelled where anyone can see it, and says the currency before anything is typed, on a chip that changes it', async () => {
    await open();
    const label = document.querySelector<HTMLLabelElement>(`label[for="${input().id}"]`)!;
    expect(label.className).not.toContain('sr-only');
    expect(label.textContent).toBe('Price, if you know it');
    expect(input().placeholder).toBe('Price in CHF');
    expect(chip().textContent).toBe('CHF');
    // its name starts with what it shows, so "click CHF" finds it by voice
    expect(chip().getAttribute('aria-label')).toMatch(/^CHF: price in Swiss [Ff]ranc\. Change the currency$/);
    expect(chip().getAttribute('aria-expanded')).toBe('false');
    type(input(), '129');
    expect([...document.querySelectorAll(`label[for="${input().id}"]`)].map((l) => l.textContent)).toEqual(['Price, if you know it']);
  });

  it('saves "50.-" as francs', async () => {
    await open();
    type(input(), '50.-');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 5000 });
  });

  it('saves "₹1,299" as rupees in a household of francs, and the price is shown as rupees (slice 3.1)', async () => {
    await open();
    type(input(), '₹1,299');
    expect(chip().textContent).toBe('INR');
    await save();
    expect(alert()).toBe('');
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 129900, priceCurrency: 'INR' });
    // as the list shows it to a giver
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h('ul', null, h(WishRow, {
      wish: { id: 'w_new', personId: 'p_bo', name: 'A shawl', link: null, quantity: 1, note: null, mostWanted: false, celebrationId: null, priceMinor: 129900, priceCurrency: 'INR', state: 'listed', canEdit: false, canApprove: false, addedBy: null, picture: null,
        gift: { claimed: 0, left: 1, given: false, claims: [], group: null, mine: null } } as unknown as Wish,
      celebrations: [], onChanged: () => undefined,
    })))));
    expect(page()).toContain('₹1,299');
    expect(page()).not.toContain('CHF');
  });

  it('takes the currency a code or a sign names, "45 €", "usd 20", "20 kr" in a household of krona', async () => {
    for (const [typed, minor, code, hh] of [['45 €', 4500, 'EUR', household], ['usd 20', 2000, 'USD', household], ['20 kr', 2000, 'SEK', { ...household, currency: 'SEK' }], ['¥1500', 1500, 'JPY', { ...household, currency: 'JPY' }]] as const) {
      calls = [];
      await open(null, { hh: hh as Household });
      type(input(), typed);
      expect(chip().textContent, typed).toBe(code);
      await save();
      expect(posted().at(-1)?.body, typed).toMatchObject({ priceMinor: minor, priceCurrency: code });
      act(() => root.render(h('div')));
    }
  });

  it('asks which dollars "$" are, unless the household or the typist has one, and the answer replaces the sign', async () => {
    await open();
    type(input(), '$20');
    expect(page()).toContain('Which currency is “$”?');
    expect(chip().textContent).toBe('Currency');
    await save();
    expect(posted()).toEqual([]);
    expect(alert()).toBe('Say which currency “$” is first.');
    // each answer is named by the code it shows, its currency's name its description
    expect([...document.querySelectorAll<HTMLButtonElement>('.ks-which button')].every((b) => !b.hasAttribute('aria-label') && b.title.length > 3)).toBe(true);
    expect(button(/^CAD$/).title).toMatch(/^Canadian [Dd]ollar$/);
    act(() => button(/^CAD$/).click());
    // the answer gone, the focus is back in the price box rather than at the top of the sheet
    expect(document.activeElement).toBe(input());
    expect(input().value).toBe('20');
    expect(chip().textContent).toBe('CAD');
    expect(page()).not.toContain('Which currency');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 2000, priceCurrency: 'CAD' });
    act(() => root.render(h('div')));
    // the typist reads prices in US dollars: their "$" is theirs, asked nothing
    calls = [];
    await open(null, { hh: { ...household, me: { ...me, currency: 'USD' } } as unknown as Household });
    type(input(), '$20');
    expect(page()).not.toContain('Which currency');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 2000, priceCurrency: 'USD' });
    act(() => root.render(h('div')));
    // a household in Australian dollars: its own
    calls = [];
    await open(null, { hh: { ...household, currency: 'AUD' } as Household });
    type(input(), '$20');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 2000, priceCurrency: 'AUD' });
  });

  it('opens a list of currencies from the chip, searched by name, the likely ones first', async () => {
    await open(null, { hh: { ...household, me: { ...me, currency: 'INR' } } as unknown as Household });
    act(() => chip().click());
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    const items = () => [...document.querySelectorAll('.ks-curs-list button')].map((b) => b.textContent);
    expect(items().slice(0, 2)).toEqual([expect.stringContaining('(CHF)'), expect.stringContaining('(INR)')]);
    expect(document.activeElement).toBe(document.querySelector('.ks-curs-search'));
    type(document.querySelector<HTMLInputElement>('.ks-curs-search')!, 'yen');
    expect(items()).toEqual([expect.stringMatching(/Japanese [Yy]en \(JPY\)/)]);
    // a word's start, not anywhere in it: "ru" is the rupee and the rouble, not Aruba's florin
    type(document.querySelector<HTMLInputElement>('.ks-curs-search')!, 'ru');
    expect(items().some((x) => /\(INR\)/.test(x ?? ''))).toBe(true);
    expect(items().some((x) => /\(AWG\)/.test(x ?? ''))).toBe(false);
    type(document.querySelector<HTMLInputElement>('.ks-curs-search')!, 'zzzz');
    expect(page()).toContain('No currency called “zzzz”.');
    type(document.querySelector<HTMLInputElement>('.ks-curs-search')!, 'jpy');
    act(() => (document.querySelector('.ks-curs-list button') as HTMLButtonElement).click());
    expect(document.querySelector('.ks-curs')).toBeNull();
    expect(chip().textContent).toBe('JPY');
    // the list gone, the focus is back on the chip; Escape closes it the same way
    expect(document.activeElement).toBe(chip());
    act(() => chip().click());
    act(() => { document.querySelector('.ks-curs-search')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('.ks-curs')).toBeNull();
    expect(document.activeElement).toBe(chip());
    expect(input().placeholder).toBe('Price in JPY');
    type(input(), '1500');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 1500, priceCurrency: 'JPY' });
  });

  describe('with exchange rates (slice 3.3a)', () => {
    const rated = { ...household, converts: ['CHF', 'EUR', 'INR', 'JPY', 'USD'] } as unknown as Household;
    beforeEach(() => { localStorage.clear(); });
    const offer = () => document.querySelector('.ks-offer');

    it('marks in the currency list the currencies that convert, and says what the mark means; none without rates', async () => {
      await open(null, { hh: rated });
      act(() => chip().click());
      expect(page()).toContain('Marked ≈: others see about what it is in their own currency.');
      const item = (code: string) => [...document.querySelectorAll<HTMLButtonElement>('.ks-curs-list button')].find((b) => b.textContent?.includes(`(${code})`))!;
      expect(item('INR').classList.contains('is-converting')).toBe(true);
      expect(item('INR').textContent).toContain('(others see about what it is in theirs)');
      expect(item('GBP').classList.contains('is-converting')).toBe(false);
      act(() => root.render(h('div')));
      await open();
      act(() => chip().click());
      expect(page()).not.toContain('Marked ≈');
      expect(document.querySelectorAll('.ks-curs-list .is-converting')).toHaveLength(0);
    });

    it('offers the currency a price is first typed in as the typist\'s own, once, and saves it when taken', async () => {
      await open(null, { hh: rated });
      expect(offer()).toBeNull();
      type(input(), '₹1,299');
      expect(offer()?.textContent).toContain('Is INR your currency? Prices in other currencies can show about what they are in INR, just for you.');
      await act(async () => { button(/^Show me INR$/).click(); });
      expect(calls.find((c) => c.url.endsWith('/me/settings'))).toMatchObject({ method: 'PATCH', body: { currency: 'INR' } });
      expect(offer()).toBeNull();
      expect(document.activeElement).toBe(input());
      await save();
      expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 129900, priceCurrency: 'INR' });
      // asked once on this device: not again
      act(() => root.render(h('div')));
      await open(null, { hh: rated });
      type(input(), '45 €');
      expect(offer()).toBeNull();
    });

    it('is not offered again once declined, or seen and passed by with Save', async () => {
      await open(null, { hh: rated });
      type(input(), '₹1,299');
      act(() => button(/^No, thanks$/).click());
      expect(offer()).toBeNull();
      expect(calls.some((c) => c.url.endsWith('/me/settings'))).toBe(false);
      localStorage.clear();
      act(() => root.render(h('div')));
      await open(null, { hh: rated });
      type(input(), '₹1,299');
      expect(offer()).not.toBeNull();
      await save();
      act(() => root.render(h('div')));
      await open(null, { hh: rated });
      type(input(), '₹1,299');
      expect(offer()).toBeNull();
    });

    it('is not offered to someone who chose a currency, for the one they read, for one that does not convert, or for a shop\'s price', async () => {
      for (const [hh, typed] of [
        [{ ...rated, me: { ...me, currency: 'EUR' } }, '₹1,299'],
        [rated, '1,299'],
        [rated, 'CHF 20'],
        [rated, '£20'],
        [household, '₹1,299'],
      ] as const) {
        await open(null, { hh: hh as unknown as Household });
        type(input(), typed);
        expect(offer(), typed).toBeNull();
        act(() => root.render(h('div')));
      }
      // a shop's own price in rupees was typed by nobody
      const link = 'https://shop.example/p/a-shawl-12345678';
      preview = { link, name: 'A shawl', priceMinor: 129900, priceCurrency: 'INR', pagePrice: { currency: 'INR', amountMinor: 129900 } };
      await open(null, { hh: { ...rated, addFromLink: true } as unknown as Household, said: link });
      expect(input().value).toBe('1299');
      expect(chip().textContent).toBe('INR');
      expect(offer()).toBeNull();
    });

    it('is not offered when a wish priced in another currency is opened to change something else, and is once its price is changed', async () => {
      const wish = { id: 'w_shawl', personId: 'p_anne', name: 'A shawl', link: null, quantity: 1, note: null, mostWanted: false, celebrationId: null, priceMinor: 129900, priceCurrency: 'INR', state: 'listed' } as unknown as Wish;
      const edit = async () => { render(h(WishForm, { personId: 'p_anne', wish, celebrations: [santa], onDone: () => undefined }), rated); await wait(20); };
      await edit();
      expect(input().value).toBe('1299');
      expect(offer()).toBeNull();
      type(document.querySelector<HTMLTextAreaElement>('textarea.is-name')!, 'A red shawl');
      expect(offer()).toBeNull();
      await act(async () => { button(/^Save$/).click(); });
      await wait(10);
      expect(calls.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/wishes/w_shawl', body: { name: 'A red shawl', priceMinor: 129900, priceCurrency: 'INR' } });
      // saving it did not use up the one time it is asked on this device
      act(() => root.render(h('div')));
      await edit();
      type(input(), '1,499');
      expect(offer()?.textContent).toContain('Is INR your currency?');
    });

    it('does not break the form when the household answer has no list of converting currencies', async () => {
      const { converts: _, ...older } = rated as unknown as Record<string, unknown>;
      await open(null, { hh: older as unknown as Household });
      type(input(), '₹1,299');
      expect(input().value).toBe('₹1,299');
      expect(offer()).toBeNull();
    });

    it('shows a price in another currency with about what it is in the reader\'s, and the rate\'s day when it is old', async () => {
      const row = (approx: unknown, gift = true) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: rated, reload: async () => undefined } }, h('ul', null, h(WishRow, {
        wish: { id: 'w_new', personId: gift ? 'p_bo' : 'p_anne', name: 'A shawl', link: null, quantity: 1, note: null, mostWanted: false, celebrationId: null, priceMinor: 129900, priceCurrency: 'INR', state: 'listed', canEdit: false, canApprove: false, addedBy: null, picture: null,
          ...(gift ? { gift: { claimed: 0, left: 1, given: false, claims: [], group: null, mine: null } } : {}), ...(approx ? { approx } : {}) } as unknown as Wish,
        celebrations: [], onChanged: () => undefined,
      })))));
      row({ amountMinor: 1200, currency: 'CHF', rateOf: null });
      expect(document.querySelector('.row-sub')?.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toBe('₹1,299 · about CHF 12 · Any time');
      row({ amountMinor: 1200, currency: 'CHF', rateOf: '2026-12-12' });
      expect(page()).toContain('₹1,299 · about CHF 12 (rate of 12 Dec)');
      // its own person reads the price at the side, and the "about" under the name
      row({ amountMinor: 1200, currency: 'CHF', rateOf: null }, false);
      expect(document.querySelector('.ks-wish-price')?.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toBe('₹1,299');
      expect(document.querySelector('.row-sub')?.textContent?.replace(/[\u00a0\u202f]/g, ' ')).toBe('about CHF 12 · Any time');
      row(null);
      expect(page()).not.toContain('about');
      await setLocale('fr');
      try {
        row({ amountMinor: 1200, currency: 'CHF', rateOf: '2026-12-12' });
        expect(page()).toContain('environ 12 CHF (taux du 12 déc.)');
      } finally { await setLocale('en'); }
    });
  });

  it('a price in another currency is asked about against that currency, never the draw\'s budget in francs', async () => {
    budget = 5000;
    await open('c_santa');
    type(input(), '₹1,50,000');
    await save();
    expect(page()).not.toContain('draw’s budget');
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 15000000, priceCurrency: 'INR' });
    act(() => root.render(h('div')));
    calls = [];
    await open();
    type(input(), '₹3,00,000');
    await save();
    expect(page()).toContain('Is it the price in INR?');
  });

  it('asks before a price over 2,000 francs, and keeps it for changing when told to', async () => {
    await open();
    type(input(), '12990');
    await save();
    expect(page()).toContain('Save CHF 12,990?');
    expect(page()).toContain('That is more than most presents cost. Is it the price in CHF?');
    await act(async () => { button(/^Change it$/).click(); });
    await wait(10);
    expect(posted()).toEqual([]);
    expect(input().value).toBe('12990');
    await save();
    await act(async () => { button(/^Yes, save it$/).click(); });
    await wait(10);
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 1299000 });
  });

  it('asks before a price over 20 times the budget of the draw on its list', async () => {
    budget = 5000;
    await open('c_santa');
    type(input(), '1200');
    await save();
    expect(calls.some((c) => c.method === 'GET' && c.url.endsWith('/celebrations/c_santa/draw'))).toBe(true);
    expect(page()).toContain('That is more than 20 times the draw’s budget of CHF 50. Is it the price in CHF?');
    await act(async () => { button(/^Yes, save it$/).click(); });
    await wait(10);
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 120000, celebrationId: 'c_santa' });
  });

  it('does not hold a price against a budget left in the currency the family had before (slice 3.4)', async () => {
    budget = 5000;
    budgetIn = 'EUR';
    await open('c_santa');
    type(input(), '1200');
    await save();
    expect(calls.some((c) => c.method === 'GET' && c.url.endsWith('/celebrations/c_santa/draw'))).toBe(true);
    expect(page()).not.toContain('draw’s budget');
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 120000, celebrationId: 'c_santa' });
  });

  it('holds a price against a budget in the price\'s currency, even when that is no longer the family\'s (review of 3.4)', async () => {
    budget = 5000;
    await open('c_santa', { hh: { ...household, currency: 'EUR' } as Household });
    type(input(), 'CHF 1200');
    await save();
    expect(calls.some((c) => c.method === 'GET' && c.url.endsWith('/celebrations/c_santa/draw'))).toBe(true);
    expect(page()).toContain('That is more than 20 times the draw’s budget of CHF 50. Is it the price in CHF?');
    expect(posted()).toEqual([]);
  });

  it('does not ask below both', async () => {
    budget = 5000;
    await open('c_santa');
    type(input(), '900');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 90000 });
  });
  it('saves once when Save is tapped twice while the draw\'s budget is fetched', async () => {
    budget = 5000;
    let letGo!: () => void;
    gate = new Promise((r) => { letGo = r; });
    const done = vi.fn();
    await open('c_santa', { onDone: done });
    type(input(), '40');
    await act(async () => { button(/^Add to/).click(); button(/^Add to/).click(); });
    await act(async () => { letGo(); });
    await wait(20);
    expect(calls.filter((c) => c.url.endsWith('/draw')).length).toBe(1);
    expect(calls.filter((c) => c.method === 'POST' || c.method === 'PATCH').map((c) => c.url)).toEqual(['/api/wishes']);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('does not ask about a shop\'s own price in the household currency', async () => {
    const link = 'https://shop.example/p/a-laptop-12345678';
    preview = { link, name: 'A laptop', priceMinor: 249900, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 249900 } };
    await open(null, { hh: { ...household, addFromLink: true } as Household, said: link });
    expect(input().value).toBe('2499');
    await save();
    expect(page()).not.toContain('Save CHF');
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 249900, link });
  });

  it('does not ask again about a price that was not changed', async () => {
    const wish = { id: 'w_bike', personId: 'p_anne', name: 'A bike', link: null, quantity: 1, note: null, mostWanted: false, celebrationId: null, priceMinor: 300000, priceCurrency: 'CHF', state: 'listed' } as unknown as Wish;
    render(h(WishForm, { personId: 'p_anne', wish, celebrations: [santa], onDone: () => undefined }));
    await wait(20);
    type(document.querySelector<HTMLTextAreaElement>('textarea.is-name')!, 'A red bike');
    await act(async () => { button(/^Save$/).click(); });
    await wait(10);
    expect(page()).not.toContain('Save CHF');
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/wishes/w_bike', body: { name: 'A red bike', priceMinor: 300000 } });
  });

  const budgetBox = () => document.querySelector<HTMLInputElement>(`#${CSS.escape([...document.querySelectorAll('label')].find((l) => /^Budget/.test(l.textContent ?? ''))!.htmlFor)}`)!;
  const refused = async (submit: RegExp) => {
    type(budgetBox(), '2500');
    await act(async () => { button(submit).click(); });
    await wait(10);
    expect(page()).toContain('A budget of CHF 2,500 for each gift?');
    await act(async () => { button(/^Change it$/).click(); });
    await wait(10);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(budgetBox().value).toBe('2500');
  };

  it('asks before a draw\'s budget over 2,000 francs, on the draw\'s own sheet', async () => {
    render(h(DrawForm, { celebration: santa, onDone: () => undefined }));
    await wait(20);
    await refused(/^Set up the draw$/);
  });

  it('asks before a draw\'s budget over 2,000 francs, on a new celebration', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    await wait(20);
    act(() => button(/^Secret Santa$/).click());
    type(document.querySelector<HTMLInputElement>('input[type="date"]')!, '2026-12-24');
    await refused(/^Add the celebration$/);
  });

  it('names another currency in a share instead of taking it as francs', async () => {
    const wish = { id: 'w_bike', personId: 'p_bo', name: 'A bike', priceMinor: 30000, quantity: 1, state: 'listed',
      gift: { claims: [], claimed: 0, left: 1, group: { state: 'open', myShareMinor: null, enough: false, givers: [], canManage: false } } } as unknown as Wish;
    render(h(GiftLine, { wish, currency: 'CHF', onChanged: () => undefined, to: 'p_bo', occasion: null }));
    act(() => button(/^Chip in/).click());
    await wait(20);
    const box = [...document.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')].at(-1)!;
    type(box, '₹500');
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].at(-1)!.click(); });
    await wait(10);
    expect(page()).toContain('Amounts here are in CHF. Type the amount in CHF.');
    expect(calls).toEqual([]);
  });
});
