// @vitest-environment happy-dom
// "I'll get it myself if it's a yes" (slice 5.1c, ADR 0019): offered on a suggestion a grown-up makes or changes, sent as
// `holdForMe`; never on one's own wish, a kid's suggestion, or a wish that is no suggestion. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { Sheet } from '../src/ui';
import { WishForm } from '../src/wish-form';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method: string; body?: string }) => {
    calls.push({ method: init.method, url, body: init.body ? JSON.parse(init.body) : undefined });
    return { status: 201, ok: true, json: async () => ({ id: 'w_new' }) };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: true };
const householdOf = (me: typeof anne) => ({ me, people: [anne, leo, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', converts: [] }) as unknown as Household;
const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.getAttribute('aria-label') ?? b.textContent ?? '')) as HTMLButtonElement;
const holdSwitch = () => [...document.querySelectorAll('label')].find((l) => /get it myself/.test(l.textContent ?? '')) ;
const type = (el: HTMLTextAreaElement, v: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const show = (me: typeof anne, personId: string, wish?: Wish) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: householdOf(me), reload: async () => undefined } },
  h(Sheet, { full: true, title: 'Wish', open: true, onClose: () => undefined, children: h(WishForm, { personId, wish, celebrations: [], onDone: () => undefined }) }))));
const toStep2 = async () => { type(document.querySelector('textarea')!, 'A kite'); act(() => button(/^Next/).click()); await wait(5); };

describe('"I\'ll get it myself if it\'s a yes"', () => {
  it('is offered when a grown-up suggests a wish, says the person never sees it, and is sent with the suggestion', async () => {
    show(anne, 'p_leo'); await wait(5); await toStep2();
    const label = holdSwitch()!;
    expect(label).toBeDefined();
    expect(document.body.textContent).toContain('Léo never sees this. Once it joins their list, it’s yours to give.');
    act(() => (document.getElementById(label.htmlFor) as HTMLInputElement).click());
    act(() => button(/^Suggest it/).click()); await wait(10);
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/wishes', body: { personId: 'p_leo', name: 'A kite', holdForMe: true } });
  });

  it('left alone, it is sent as false on a suggestion', async () => {
    show(anne, 'p_leo'); await wait(5); await toStep2();
    act(() => button(/^Suggest it/).click()); await wait(10);
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: '/api/wishes', body: { holdForMe: false } });
  });

  it('is not offered on one\'s own wish, a parent\'s wish for their kid, or to a kid suggesting; nothing is sent', async () => {
    for (const [me, personId] of [[anne, 'p_anne'], [anne, 'p_ada'], [ada, 'p_leo']] as const) {
      show(me, personId); await wait(5); await toStep2();
      expect(holdSwitch(), `${me.id} → ${personId}`).toBeUndefined();
      act(() => document.querySelector<HTMLButtonElement>('button.ks-cta')!.click()); await wait(10);
      expect(calls.at(-1)!.body, `${me.id} → ${personId}`).not.toHaveProperty('holdForMe');
      act(() => root.render(null)); calls = [];
    }
  });

  it('changing one\'s own suggestion shows the hold as it is, and saves it', async () => {
    const wish = { id: 'w_kite', personId: 'p_leo', celebrationId: null, name: 'A kite', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false, picture: null,
      state: 'suggested', addedBy: { id: 'p_anne', name: 'Anne' }, createdAt: '', updatedAt: '', canEdit: true, canApprove: false, holdForMe: true } as unknown as Wish;
    show(anne, 'p_leo', wish); await wait(5);
    const box = document.getElementById(holdSwitch()!.htmlFor) as HTMLInputElement;
    expect(box.checked).toBe(true);
    act(() => box.click());
    act(() => button(/^Save/).click()); await wait(10);
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', url: '/api/wishes/w_kite', body: { holdForMe: false } });
  });

  it('the suggester\'s row says it; a row without the hold does not', () => {
    const wish = { id: 'w_kite', personId: 'p_leo', celebrationId: null, name: 'A kite', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false, picture: null,
      state: 'suggested', addedBy: { id: 'p_anne', name: 'Anne' }, createdAt: '', updatedAt: '', canEdit: true, canApprove: false, holdForMe: true } as unknown as Wish;
    const row = (w: Wish) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: householdOf(anne), reload: async () => undefined } },
      h('ul', null, h(WishRow, { wish: w, celebrations: [], onChanged: () => undefined })))));
    row(wish);
    expect(document.body.textContent).toContain('You suggested it for Léo · You’ll get it if it’s a yes');
    const { holdForMe: _, ...plain } = wish;
    row(plain as Wish);
    expect(document.body.textContent).not.toContain('if it’s a yes');
  });
});
