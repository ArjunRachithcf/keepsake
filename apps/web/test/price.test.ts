// @vitest-environment happy-dom
// Typing a price (slice 1.1, ADR 0016): what the box reads, the currency a typed price names, a price that looks typed
// in another currency asked about before it is saved, round amounts without ".00", and a measure's decimal kept in a
// name read from a link. The amounts the server reads alike are in contracts/amounts.json (amounts.contract.test.ts).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household } from '../src/api';
import { drawInput, defaultDrawOptions } from '../src/draw';
import { isBigAmount, namesOther, parseMoney, shortMoney, toMoneyText } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { nameInLink } from '../src/shop-link';
import { ConfirmHost, Sheet } from '../src/ui';
import { WishForm } from '../src/wish-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
/** Intl writes some spaces as no-break ones: compared as plain spaces. */
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('what the price box reads', () => {
  it('names the currency a price is typed in, if it says one', () => {
    expect(parseMoney('24', 'CHF')).toEqual({ minor: 2400, names: null });
    expect(parseMoney('Fr. 50.-', 'CHF')).toEqual({ minor: 5000, names: 'CHF' });
    expect(parseMoney('50.- CHF', 'CHF')).toEqual({ minor: 5000, names: 'CHF' });
    expect(parseMoney('20 francs', 'CHF')).toEqual({ minor: 2000, names: 'CHF' });
    expect(parseMoney('₹1,299', 'CHF')).toEqual({ minor: 129900, names: 'INR' });
    expect(parseMoney('Rs. 1,29,900', 'INR')).toEqual({ minor: 12990000, names: 'INR' });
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

  it('calls a price big over 2,000 of the currency\'s units', () => {
    expect(isBigAmount(200000, 'CHF')).toBe(false);
    expect(isBigAmount(200001, 'CHF')).toBe(true);
    expect(isBigAmount(2001, 'JPY')).toBe(true);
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
});

describe('a name read from a link', () => {
  it('keeps a measure\'s decimal', () => {
    expect(nameInLink('https://shop.example/p/stanley-thermos-1-18-l-12345678')).toBe('Stanley thermos 1.18 l');
    expect(nameInLink('https://shop.example/p/olive-oil-0-75-l')).toBe('Olive oil 0.75 l');
    expect(nameInLink('https://shop.example/p/lego-set-24-12-pieces')).toBe('Lego set 24 12 pieces');
  });
});

describe('the price field', () => {
  let root: Root;
  let calls: { method: string; url: string; body: unknown }[];
  let budget: number | null;
  beforeEach(() => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    calls = []; budget = null;
    vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
      calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined });
      const body = url.endsWith('/draw') ? { budgetMinor: budget } : { id: 'w_new' };
      return { status: url.endsWith('/draw') ? 200 : 201, ok: true, json: async () => body };
    });
  });
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

  const me = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
  const household = { me, people: [me], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
  const santa = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne'], nextDate: '2026-12-24', draw: { year: 2026 } } as unknown as Celebration;
  const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement;
  const input = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
  const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const open = async (initialFor: string | null = null) => {
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
      h(ConfirmHost, null, h(Sheet, { full: true, title: 'New wish', open: true, onClose: () => undefined, children: h(WishForm, { personId: 'p_anne', celebrations: [santa], initialFor, onDone: () => undefined }) })))));
    await wait(20);
    type(document.querySelector('textarea')!, 'A lamp');
    act(() => button(/^Next/).click());
  };
  const save = async () => { await act(async () => { button(/^Add (the wish|to)/).click(); }); await wait(10); };
  const posted = () => calls.filter((c) => c.method === 'POST');
  const alert = () => document.querySelector('[role="alert"]')?.textContent ?? '';

  it('is labelled where anyone can see it, and says the currency before anything is typed', async () => {
    await open();
    const label = document.querySelector<HTMLLabelElement>(`label[for="${input().id}"]`)!;
    expect(label.className).not.toContain('sr-only');
    expect(label.textContent).toBe('Price, if you know it');
    expect(input().placeholder).toBe('Price in CHF');
    type(input(), '129');
    expect([...document.querySelectorAll(`label[for="${input().id}"]`)].map((l) => l.textContent)).toEqual(['Price, if you know it', 'CHF']);
  });

  it('saves "50.-" as francs', async () => {
    await open();
    type(input(), '50.-');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 5000 });
  });

  it('names the currency instead of saving another one as francs', async () => {
    await open();
    type(input(), '₹1,299');
    await save();
    expect(posted()).toEqual([]);
    expect(alert()).toContain('Prices here are in CHF. Type the price in CHF, or leave it empty and write “₹1,299” in the note.');
    expect(input().value).toBe('₹1,299');
    // the price says its own currency: the household's code is not put before it as well
    expect([...document.querySelectorAll(`label[for="${input().id}"]`)].map((l) => l.textContent)).toEqual(['Price, if you know it']);
    // and the message goes once the price changes
    type(input(), '24');
    expect(alert()).toBe('');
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

  it('does not ask below both', async () => {
    budget = 5000;
    await open('c_santa');
    type(input(), '900');
    await save();
    expect(posted().at(-1)?.body).toMatchObject({ priceMinor: 90000 });
  });
});
