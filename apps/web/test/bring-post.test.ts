// @vitest-environment happy-dom
// Slice 5.3 (ADR 0019): "Bought ✓" with Undo; how it gets there, chosen in the claim sheet, with where parcels for its
// person go when "I post it" is chosen; after its day "Still giving it?" (Yes, given · It's late: move the day · Not me
// after all) and, of a posted gift, "Did it reach {name}?" (It arrived · Not yet); a kid's parent says a parcel
// arrived; a notice leads to the person's page. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Notice, Wish } from '../src/api';
import { GiftLine } from '../src/gift';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { currentToast, dismissToast } from '../src/toast';
import { WhenSheet } from '../src/when';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { ...anne, id: 'p_leo', name: 'Léo' };
const household = {
  me: anne, people: [anne, leo], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC',
  parcels: [{ circle: 'ci_home', place: 'Reykjavík', note: 'Leo Example\nHafnarstræti 1\n101 Reykjavík', people: ['p_leo'] }],
} as unknown as Household;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(async () => {
  await setLocale('en');
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
    return { status: 200, ok: true, json: async () => ({}) };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); dismissToast(); });

const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
const click = async (b: HTMLButtonElement | undefined) => { expect(b).toBeDefined(); act(() => b!.click()); await wait(10); };
type Mine = { state: string; how?: string | null; arrivedAt?: string | null; ask?: { kind: string; on: string } | null };
const claim = (state: string, o: { how?: string | null; arrived?: boolean; mine?: boolean; name?: string } = {}) =>
  ({ giver: { id: 'p_x', name: o.name ?? 'Anne' }, guest: null, imported: false, quantity: 1, state, mine: o.mine ?? true, acting: o.mine ?? true, how: o.how ?? null, arrived: o.arrived ?? false });
const wish = (claims: ReturnType<typeof claim>[], mine: Mine | null, over: Record<string, unknown> = {}) => ({
  id: 'w_kite', personId: 'p_leo', celebrationId: 'c_xmas', name: 'A kite', link: null, priceMinor: null, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: false, canApprove: false,
  gift: { claimed: claims.length, left: claims.length ? 0 : 1, given: false, claims, group: null, shareOffered: false, canSayArrived: false,
    mine: mine && { named: false, over: false, celebrationId: 'c_xmas', forDate: '2026-12-24', giveOn: null, how: null, arrivedAt: null, ask: null, ...mine }, ...over },
}) as unknown as Wish;
const show = async (w: Wish, guest = false) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
    h('ul', null, h('li', null, h(GiftLine, { wish: w, onChanged: () => undefined, to: 'Léo', occasion: { name: 'Christmas', date: '2026-12-24' }, guest }))))));
  await wait(10);
  return document.body.textContent ?? '';
};

describe('bought', () => {
  it('says "Bought ✓" with Undo, which makes it only claimed again', async () => {
    await show(wish([claim('claimed')], { state: 'claimed' }));
    await click(button(/^Mark bought/));
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { state: 'bought' } }]);
    expect(currentToast()).toMatchObject({ text: 'Bought ✓' });
    act(() => currentToast()!.undo!());
    await wait(10);
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { state: 'claimed' } });
  });

  it('says how it gets there under the reader\'s own line, and a posted gift on its way', async () => {
    expect(await show(wish([claim('bought', { how: 'bring' })], { state: 'bought', how: 'bring' }))).toContain('You’ll bring it');
    const text = await show(wish([claim('given', { how: 'post' })], { state: 'given', how: 'post' }));
    expect(text).toContain('Posted: on its way to Léo');
    await click(button(/^It arrived/));
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { arrived: true } });
    expect(currentToast()).toMatchObject({ text: 'Noted: it reached Léo.' });
    expect(await show(wish([claim('given', { how: 'post', mine: false, name: 'Ada' })], null))).toContain('Ada posted this: on its way');
  });
});

describe('after the day', () => {
  it('"Still giving it?" in place of the usual actions: yes, given; a new day; not me after all', async () => {
    const text = await show(wish([claim('bought')], { state: 'bought', ask: { kind: 'still_giving', on: '2026-12-24' } }));
    expect(text).toContain('It was for');
    expect(text).toContain('Still giving it?');
    expect(button(/^Mark bought|^Bought/)).toBeUndefined();
    await click(button(/^Yes, given/));
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { state: 'given' } });
    await click(button(/^Not me after all/));
    expect(calls.at(-1)).toEqual({ method: 'DELETE', url: '/api/wishes/w_kite/claim', body: undefined });
    await click(button(/^It’s late: move the day/));
    expect(document.querySelector('dialog[open], [role="dialog"]')?.textContent).toContain('When will you give it?');
  });

  it('"Did it reach Léo?": it arrived, or not yet', async () => {
    const text = await show(wish([claim('given', { how: 'post' })], { state: 'given', how: 'post', ask: { kind: 'arrived', on: '2026-12-20' } }));
    expect(text).toContain('Did it reach Léo?');
    await click(button(/^Not yet/));
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { arrived: false } });
    await click(button(/^It arrived/));
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { arrived: true } });
  });

  it('a refused "It arrived" or "Not yet" shows its error, and no toast', async () => {
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      if ((init.method ?? 'GET') !== 'GET') calls.push({ method: init.method!, url, body: init.body ? JSON.parse(init.body) : undefined });
      return { status: 409, ok: false, json: async () => ({ error: 'given_and_over', message: 'given_and_over' }) };
    });
    await show(wish([claim('given', { how: 'post' })], { state: 'given', how: 'post', ask: { kind: 'arrived', on: '2026-12-20' } }));
    for (const name of [/^It arrived/, /^Not yet/]) {
      await click(button(name));
      expect(calls.at(-1)?.method, String(name)).toBe('PATCH');
      expect(currentToast(), String(name)).toBeFalsy();
    }
    expect(document.querySelector('.row-error[role="alert"]')).not.toBeNull();
  });

  it('a keeper who posted the gift themselves gets one "It arrived", not two', async () => {
    const arrivedButtons = () => [...document.querySelectorAll('button')].filter((b) => /^It arrived/.test(b.textContent ?? ''));
    await show(wish([claim('given', { how: 'post' })], { state: 'given', how: 'post' }, { canSayArrived: true }));
    expect(arrivedButtons()).toHaveLength(1);
    await show(wish([claim('given', { how: 'post' })], { state: 'given', how: 'post', ask: { kind: 'arrived', on: '2026-12-20' } }, { canSayArrived: true }));
    expect(arrivedButtons()).toHaveLength(1);
    await click(arrivedButtons()[0]);
    expect(calls.at(-1)).toEqual({ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { arrived: true } });
  });

  it('a kid\'s parent says a parcel arrived; a guest never is offered it', async () => {
    await show(wish([claim('given', { how: 'post', mine: false, name: 'Ada' })], null, { canSayArrived: true }));
    await click(button(/^It arrived/));
    expect(calls.at(-1)).toEqual({ method: 'PUT', url: '/api/wishes/w_kite/arrived', body: undefined });
    await show(wish([claim('given', { how: 'post', mine: false })], null, { canSayArrived: true }), true);
    expect(button(/^It arrived/)).toBeUndefined();
  });
});

describe('the claim sheet', () => {
  it('asks how it gets there; "I post it" shows where parcels for its person go, sent with the day', async () => {
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
      h(WhenSheet, { open: true, onClose: () => undefined, onDone: () => undefined, wish: wish([], null), to: 'Léo', occasion: { name: 'Christmas', date: '2099-12-24' } }))));
    await wait(10);
    expect(document.body.textContent).toContain('How will it get there?');
    expect(document.body.textContent).not.toContain('Hafnarstræti');
    await click(button(/^I post it/));
    expect(button(/^I post it/)!.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toContain('Where parcels for Léo go');
    expect(document.body.textContent).toContain('Hafnarstræti 1');
    await click(button(/^I don’t know the day yet/));
    expect(calls).toEqual([
      { method: 'PUT', url: '/api/wishes/w_kite/claim', body: { quantity: 1 } },
      { method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { how: 'post' } },
    ]);
  });
});

describe('the notice', () => {
  it('asks in a sentence and leads to the person\'s page', () => {
    const n = (ask: 'still_giving' | 'arrived') => ({ id: 'n1', kind: 'give_check', on: '2026-12-25', read: false, celebration: null, person: { id: 'p_leo', name: 'Léo' },
      question: null, by: null, guest: null, opensAt: null, wish: { id: 'w_kite', name: 'A kite' }, did: null, was: null, word: null, ask }) as unknown as Notice;
    expect(noticeText(n('still_giving'), () => false)).toEqual({ text: 'Still giving Léo “A kite”? Its day has passed', to: '/family/p_leo' });
    expect(noticeText(n('arrived'), () => false)).toEqual({ text: 'Did “A kite” reach Léo?', to: '/family/p_leo' });
  });
});
