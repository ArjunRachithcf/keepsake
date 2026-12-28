// @vitest-environment happy-dom
// "Prices that look like another currency" on Family settings (slice 3.1, ADR 0016): admins see the one-time list of
// prices saved before prices kept their own currency; choosing a currency relabels one (never its figure) and says it,
// "The rest are right" asks first and ends the list; with nothing on it, or for anyone else, there is no section.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, OddPrices } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { currentToast, dismissToast } from '../src/toast';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').trim();

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true, invite: null, birthday: null, opened: 'recently' };
const household = (oddPrices: number | null) =>
  ({ me: anne, people: [anne], currency: 'CHF', amounts: 2, oddPrices, addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const LIST: OddPrices = {
  open: true, total: 2,
  prices: [
    { wishId: 'w_shawl', name: 'A shawl', person: { id: 'p_ada', name: 'Ada' }, priceMinor: 12_990_000, priceCurrency: 'CHF' },
    { wishId: 'w_lamp', name: 'A lamp', person: { id: 'p_leo', name: 'Léo' }, priceMinor: 4_500_000, priceCurrency: 'CHF' },
  ],
};

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
let list: OddPrices;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls = []; list = LIST;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url.endsWith('/household/odd-prices') && method === 'DELETE') list = { open: false, total: 0, prices: [] };
    else if (url.includes('/household/odd-prices/') && method === 'PUT') list = { ...list, total: list.total - 1, prices: list.prices.filter((p) => !url.endsWith(p.wishId)) };
    const body = url.includes('/household/odd-prices') ? list : url.endsWith('/links') ? { links: [] } : url.endsWith('/celebrations') ? { upcoming: [], past: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); act(() => dismissToast()); document.body.innerHTML = ''; vi.unstubAllGlobals(); await setLocale('en'); });

const show = async (hh: Household) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } }, h(ConfirmHost, null, h(HouseholdPage)))));
  await wait(20);
};
const section = () => [...document.querySelectorAll('section.sec')].find((s) => s.querySelector('h2')?.textContent === 'Prices that look like another currency');
const choose = async (el: HTMLSelectElement, v: string) => {
  await act(async () => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(20);
};

describe('"Prices that look like another currency"', () => {
  it('lists each price with whose wish it is and what it reads now, and a currency to choose for it', async () => {
    await show(household(2));
    const s = section()!;
    expect(plain(s.querySelector('.sec-head p')?.textContent)).toMatch(/^Before prices kept their own currency, a price typed as “₹1,299” was saved/);
    expect([...s.querySelectorAll('.ks-odd')].map((li) => [plain(li.querySelector('.row-title')?.textContent), plain(li.querySelector('.row-sub')?.textContent)]))
      .toEqual([['A shawl', 'Ada · CHF 129,900'], ['A lamp', 'Léo · CHF 45,000']]);
    expect([...s.querySelectorAll('select')].map((x) => [x.getAttribute('aria-label'), x.value])).toEqual([['Currency of A shawl', 'CHF'], ['Currency of A lamp', 'CHF']]);
  });

  it('relabels one when its currency is chosen, says what it reads now, and drops it from the list', async () => {
    await show(household(2));
    await choose(section()!.querySelector('select')!, 'INR');
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', url: '/api/household/odd-prices/w_shawl', body: { currency: 'INR' } }]);
    expect(plain(currentToast()?.text)).toBe('Now ₹129,900.');
    expect([...section()!.querySelectorAll('.row-title')].map((x) => x.textContent)).toEqual(['A lamp']);
  });

  it('"The rest are right" asks first, then ends the list for good', async () => {
    await show(household(2));
    const done = [...section()!.querySelectorAll('button')].find((b) => b.textContent === 'The rest are right')!;
    await act(async () => { done.click(); });
    await wait(10);
    expect(plain(document.body.textContent)).toContain('Their prices stay in the currency shown. This list does not come back.');
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Keep them')!.click(); });
    await wait(20);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual(['/api/household/odd-prices']);
    expect(section()).toBeUndefined();
    expect(currentToast()?.text).toBe('Done. Every price keeps its currency.');
  });

  it('is not there when nothing is on it, or once it is done, nor asked for', async () => {
    for (const n of [0, null]) {
      calls = [];
      await show(household(n));
      expect(section()).toBeUndefined();
      expect(calls.some((c) => c.url.includes('odd-prices'))).toBe(false);
    }
  });

  it('reads in French', async () => {
    await setLocale('fr');
    await show(household(2));
    const s = [...document.querySelectorAll('section.sec')].find((x) => x.querySelector('h2')?.textContent === 'Des prix qui semblent dans une autre devise')!;
    expect([...s.querySelectorAll('select')].map((x) => x.getAttribute('aria-label'))).toEqual(['Devise de A shawl', 'Devise de A lamp']);
    expect([...s.querySelectorAll('button')].map((b) => b.textContent)).toContain('Les autres sont justes');
  });
});
