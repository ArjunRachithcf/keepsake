// @vitest-environment happy-dom
// Adding a wish from a link (nobody waits for the shop, nothing typed is replaced) and "When will you give it?".
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Wish } from '../src/api';
import { addDays, longDay, monthDays, setTimeZone, houseToday } from '../src/format';
import { HouseholdContext } from '../src/household';
import { linkIn, nameInLink } from '../src/shop-link';
import { Sheet } from '../src/ui';
import { currentToast, dismissToast } from '../src/toast';
import { startDay, WhenSheet } from '../src/when';
import { WishForm } from '../src/wish-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const LINK = 'https://www.motelamiio.com/products/cordoama-azur-24-teiliges-set?variant=46646558949689';

describe('what a pasted link says by itself', () => {
  it('finds the link among the words a phone shares with it', () => {
    expect(linkIn(`Look at this ${LINK}`)).toBe(LINK);
    expect(linkIn('(https://shop.example/a-red-kite).')).toBe('https://shop.example/a-red-kite');
    expect(linkIn('a red kite')).toBeNull();
    expect(linkIn('https://localhost')).toBeNull();
  });
  it('reads the name in the address, without its article numbers', () => {
    expect(nameInLink(LINK)).toBe('Cordoama azur 24 teiliges set');
    expect(nameInLink('https://shop.example/de/p/wool-socks-12345678.html')).toBe('Wool socks');
    expect(nameInLink('https://shop.example/s1/product/lego-technic-crane-21234567')).toBe('Lego technic crane');
    expect(nameInLink('https://shop.example/A-Kite/dp/B07XJ8C8F5/ref=sr_1_1')).toBe('A Kite');
  });
  it('reads Galaxus and Transa addresses', () => {
    expect(nameInLink('https://www.galaxus.ch/en/s5/product/lego-bugatti-chiron-pur-sport-hypercar-771-parts-9-years-lego-technic-lego-60263437?utm_source=x')).toBe('Lego bugatti chiron pur sport hypercar 771 parts 9 years lego technic lego');
    expect(nameInLink('https://www.transa.ch/en/p/patagonia-mens-r2-techface-jacket-310929-007/')).toBe('Patagonia mens r2 techface jacket');
  });
  it('says nothing rather than an id', () => {
    for (const l of ['https://shop.example/', 'https://shop.example/p/12345678', 'https://shop.example/products/x', 'https://shop.example/%E0%A4%A']) expect(nameInLink(l), l).toBeNull();
  });
});

describe('the calendar', () => {
  it('starts weeks on Monday and knows how long a month is', () => {
    expect(monthDays('2027-01')[0]).toEqual({ date: '2027-01-01', column: 5 });
    expect(monthDays('2027-01')).toHaveLength(31);
    expect(monthDays('2028-02')).toHaveLength(29);
  });
  it('is the household\'s day, not the device\'s', () => {
    setTimeZone('Europe/Zurich');
    try { expect(houseToday(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01'); } finally { setTimeZone(null); }
  });
  it('writes a far day with its year', () => {
    expect(longDay('2027-01-02', '2026-12-24')).toBe('2 January');
    expect(longDay('2027-12-20', '2026-12-24')).toBe('20 December 2027');
  });
  it('starts at the day said before, else the occasion, never a day that cannot be chosen', () => {
    const xmas = { name: 'Christmas', date: '2026-12-24' };
    expect(startDay('2026-12-20', xmas, '2026-12-01')).toBe('2026-12-20');
    expect(startDay(null, xmas, '2026-12-01')).toBe('2026-12-24');
    expect(startDay(null, xmas, '2026-12-25')).toBeNull();
    expect(startDay(null, { name: 'x', date: '2028-06-01' }, '2026-12-01')).toBeNull();
    expect(startDay(null, null, '2026-12-01')).toBeNull();
  });
});

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
let answer: (url: string) => Promise<{ status: number; body?: unknown }>;
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined });
    const a = await answer(url);
    return { status: a.status, ok: a.status < 300, json: async () => a.body ?? {} };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const me = { id: 'p_alex', name: 'Alex', role: 'adult', managers: [], signsIn: true };
const household = { me, people: [me, { ...me, id: 'p_robin', name: 'Robin' }], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', converts: [] } as unknown as Household;
const xmas = { id: 'c_xmas', name: 'Christmas', people: ['p_alex'], nextDate: '2026-12-24' } as unknown as Celebration;
const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')) as HTMLButtonElement;
const field = (label: RegExp) => {
  const l = [...document.querySelectorAll('label')].find((x) => label.test(x.textContent ?? ''));
  return (l ? document.getElementById(l.htmlFor) : [...document.querySelectorAll('[aria-label]')].find((x) => label.test(x.getAttribute('aria-label')!) && /INPUT|TEXTAREA/.test(x.tagName))) as HTMLInputElement;
};
const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const show = (onDone = () => undefined) => act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
  h(Sheet, { full: true, title: 'New wish', open: true, onClose: () => undefined, children: h(WishForm, { personId: 'p_alex', celebrations: [xmas], initialFor: 'c_xmas', onDone }) }))));

describe('adding from a link', () => {
  it('is filled in from the address at once, from the page when it answers, and saved with the link', async () => {
    let page!: (v: { status: number; body: unknown }) => void;
    answer = (url) => (url.endsWith('/link-preview') ? new Promise((r) => { page = r; }) : Promise.resolve({ status: 201 }));
    show(); await wait(20);
    type(field(/Paste a link/), LINK);
    expect(document.body.textContent).toContain('Cordoama azur 24 teiliges set');
    await wait(400);
    expect(calls.map((c) => c.body)).toEqual([{ url: LINK }]);
    // on to the next step before the shop has answered; the answer still fills what nobody touched
    act(() => button(/^Next/).click());
    type(field(/^What it is/), 'The blue tableware');
    await act(async () => { page({ status: 200, body: { link: LINK, name: 'Cordoama Azur', priceMinor: 12900, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 12900 } } }); await Promise.resolve(); });
    await wait(10);
    expect(field(/^What it is/).value).toBe('The blue tableware');
    expect(field(/^Price, if you know it/).value).toBe('129');
    expect(document.querySelector('.ks-cur')!.textContent).toBe('CHF');
    act(() => button(/^Add to Christmas/).click());
    await wait(10);
    expect(calls.at(-1)).toEqual({ method: 'POST', url: '/api/wishes', body: { name: 'The blue tableware', link: LINK, quantity: 1, note: null, mostWanted: false, celebrationId: 'c_xmas', priceMinor: 12900, priceCurrency: 'CHF', personId: 'p_alex' } });
  });

  it('never stops at a shop that does not answer, and fills in a price in another currency in that currency (slice 3.1)', async () => {
    answer = async (url) => (url.endsWith('/link-preview') ? { status: 502, body: { error: 'the page could not be read' } } : { status: 201 });
    show(); await wait(20);
    type(field(/Paste a link/), 'https://shop.example/p/12345678');
    await wait(400);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(button(/^Next/).disabled).toBe(false);
    answer = async (url) => (url.endsWith('/link-preview') ? { status: 200, body: { link: LINK, name: 'A set', priceMinor: 9900, priceCurrency: 'EUR', pagePrice: { currency: 'EUR', amountMinor: 9900 } } } : { status: 201 });
    type(field(/Paste a link/), LINK);
    await wait(400);
    // a round price without its ".00" (slice 1.1), in the page's euros, never converted
    expect(document.body.textContent).toMatch(/(€|EUR.?)99/);
    act(() => button(/^Next/).click());
    expect(field(/^Price, if you know it/).value).toBe('99');
    expect(document.querySelector('.ks-cur')!.textContent).toBe('EUR');
    // changing the figure keeps the page's currency
    type(field(/^Price, if you know it/), '95');
    expect(document.querySelector('.ks-cur')!.textContent).toBe('EUR');
    act(() => button(/^Add to Christmas/).click());
    await wait(10);
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/wishes', body: { link: LINK, priceMinor: 9500, priceCurrency: 'EUR' } });
  });

  it('takes a wish in plain words too, and asks no shop', async () => {
    answer = async () => ({ status: 201 });
    show(); await wait(20);
    type(field(/Paste a link/), 'A red kite');
    await wait(400);
    expect(calls).toEqual([]);
    act(() => button(/^Next/).click());
    expect(field(/^What it is/).value).toBe('A red kite');
    // Back goes a step back, with what was said still there
    act(() => button(/^Back/).click());
    expect(field(/Paste a link/).value).toBe('A red kite');
  });
});

describe('a new wish says where it went (slice 0.6)', () => {
  afterEach(() => { act(() => dismissToast()); });
  it('in a toast with See once it is saved, after its sheet is told to close', async () => {
    answer = async (url) => (url === '/api/wishes' ? { status: 201, body: { id: 'w_kite' } } : { status: 201 });
    const done = vi.fn(() => { expect(currentToast()).toBeNull(); });
    show(done); await wait(20);
    type(field(/Paste a link/), 'A red kite');
    act(() => button(/^Next/).click());
    act(() => button(/^Add to Christmas/).click());
    await wait(10);
    expect(done).toHaveBeenCalledOnce();
    expect(currentToast()?.text).toBe('Added to Christmas.');
    expect(currentToast()?.action?.label).toBe('See');
  });

  it('says nothing when the save fails', async () => {
    answer = async (url) => (url === '/api/wishes' ? { status: 500, body: { error: 'no' } } : { status: 201 });
    show(); await wait(20);
    type(field(/Paste a link/), 'A green kite');
    act(() => button(/^Next/).click());
    act(() => button(/^Add to Christmas/).click());
    await wait(10);
    expect(currentToast()).toBeNull();
  });
});

describe('saving on an expired session (ADR 0014)', () => {
  it('stays, with what they typed, and says they were signed out, instead of leaving for the front door', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    answer = async () => ({ status: 201 });
    const done = vi.fn();
    show(done); await wait(20);
    type(field(/Paste a link/), 'A red kite');
    await wait(400);
    act(() => button(/^Next/).click());
    // the edge's 302, as a fetch that never follows redirects sees it
    vi.stubGlobal('fetch', async (url: string, init: { method: string }) => { calls.push({ method: init.method, url, body: undefined }); return { type: 'opaqueredirect', status: 0, ok: false, json: async () => ({}) }; });
    act(() => button(/^Add to Christmas/).click());
    await wait(10);
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/wishes' });
    expect(assign).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('You’ve been signed out. Sign in again in a new tab, then try this again.');
    expect(field(/^What it is/).value).toBe('A red kite');
    assign.mockRestore();
  });
});

describe('When will you give it?', () => {
  const wish = (gift: object) => ({ id: 'w_kite', personId: 'p_robin', name: 'A kite', gift: { claims: [], mine: null, ...gift } }) as unknown as Wish;
  const open = (w: Wish, guest = false) => act(() => root.render(h(WhenSheet, { open: true, onClose: () => undefined, onDone: () => { calls.push({ method: 'done', url: '', body: null }); }, wish: w, to: 'Robin', occasion: { name: 'Christmas', date: addDays(houseToday(), 3) }, guest })));

  it('takes the gift, then says the day it starts at', async () => {
    answer = async () => ({ status: 200 });
    open(wish({})); await wait(20);
    act(() => button(/^Give it on/).click()); await wait(10);
    expect(calls).toEqual([
      { method: 'PUT', url: '/api/wishes/w_kite/claim', body: { quantity: 1 } },
      { method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { giveOn: addDays(houseToday(), 3) } },
      { method: 'done', url: '', body: null },
    ]);
  });
  it('only takes it when the day is not known yet; a guest\'s goes to the guest\'s address', async () => {
    answer = async () => ({ status: 200 });
    open(wish({}), true); await wait(20);
    act(() => button(/know the day yet/).click()); await wait(10);
    expect(calls).toEqual([{ method: 'PUT', url: '/api/guest/wishes/w_kite/claim', body: { quantity: 1 } }, { method: 'done', url: '', body: null }]);
  });
  it('changes or clears the day of a gift that is mine, without taking it again', async () => {
    answer = async () => ({ status: 200 });
    open(wish({ claims: [{ mine: true, acting: true, state: 'claimed' }], mine: { giveOn: addDays(houseToday(), 5) } })); await wait(20);
    act(() => button(/know the day yet/).click()); await wait(10);
    expect(calls[0]).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { giveOn: null } });
  });
  it('says why when someone was faster, and stays open', async () => {
    answer = async () => ({ status: 409, body: { error: 'someone is getting it already' } });
    open(wish({})); await wait(20);
    act(() => button(/^Give it on/).click()); await wait(10);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Someone is getting it already');
    expect(calls).toHaveLength(1);
  });
  it('offers no day that has passed', async () => {
    answer = async () => ({ status: 200 });
    open(wish({})); await wait(20);
    expect(button(/^The month before/).disabled).toBe(addDays(houseToday(), 3).slice(0, 7) === houseToday().slice(0, 7));
    for (const b of document.querySelectorAll<HTMLButtonElement>('.ks-cal-grid button')) {
      const past = Number(b.textContent) < Number(houseToday().slice(8)) && addDays(houseToday(), 3).slice(0, 7) === houseToday().slice(0, 7);
      if (past) expect(b.disabled, b.getAttribute('aria-label')!).toBe(true);
    }
  });
});
