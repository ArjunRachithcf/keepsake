// @vitest-environment happy-dom
// Slice 5.4 (ADR 0019): giving together. Whoever claimed it chooses up to three grown-ups ("Give together"); a claim
// reads "Anne and Ada are getting this"; a co-giver reads "Together with …" and may step off; in a live draw adding
// someone asks first "This tells {partner} you are giving to {name}."; the notice leads to the person's page. Fictional
// names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Notice, Wish } from '../src/api';
import { GiftLine } from '../src/gift';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { ConfirmHost } from '../src/ui';
import { noticeText } from '../src/notify';
import { dismissToast } from '../src/toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true, kept: false };
const ada = { ...anne, id: 'p_ada', name: 'Ada' };
const leo = { ...anne, id: 'p_leo', name: 'Léo' };
const noor = { ...anne, id: 'p_kid', name: 'Noor', role: 'kid' };
const kept = { ...anne, id: 'p_kept', name: 'Gran', kept: true };
const household = { me: anne, people: [anne, ada, leo, noor, kept], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', parcels: [] } as unknown as Household;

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
type Ref = { id: string; name: string };
type Together = { coGiver?: boolean; with?: Ref[]; canAddWith?: boolean; withTells?: boolean };
const claim = (o: { giver?: Ref; mine?: boolean; with?: Ref[]; state?: string } = {}) =>
  ({ giver: o.giver ?? { id: 'p_anne', name: 'Anne' }, guest: null, imported: false, quantity: 1, state: o.state ?? 'claimed', mine: o.mine ?? true, with: o.with ?? [], how: null, arrived: false });
const wish = (claims: ReturnType<typeof claim>[], mine: Together | null) => ({
  id: 'w_kite', personId: 'p_leo', celebrationId: 'c_xmas', name: 'A kite', link: null, priceMinor: null, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: false, canApprove: false,
  gift: { claimed: claims.length, left: claims.length ? 0 : 1, given: false, claims, group: null, shareOffered: false, canSayArrived: false,
    mine: mine && { state: 'claimed', named: false, over: false, celebrationId: 'c_xmas', forDate: '2026-12-24', giveOn: null, how: null, arrivedAt: null, ask: null,
      coGiver: false, with: [], canAddWith: true, withTells: false, ...mine } },
}) as unknown as Wish;
const show = async (w: Wish) => {
  act(() => root.render(h(ConfirmHost, null, h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
    h('ul', null, h('li', null, h(GiftLine, { wish: w, onChanged: () => undefined, to: 'Léo', occasion: { name: 'Christmas', date: '2026-12-24' } })))))));
  await wait(10);
  return document.body.textContent ?? '';
};
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.ks-together-pick input[type=checkbox]')]
  .map((i) => ({ label: document.querySelector(`label[for="${i.id}"]`)?.textContent, checked: i.checked, disabled: i.disabled, el: i }));

describe('whoever claimed it chooses who gives it with them', () => {
  it('offers the grown-ups but its person, a kid and someone kept; a tick adds, an untick takes off', async () => {
    await show(wish([claim({ with: [ada] })], { with: [ada] }));
    expect(document.body.textContent).toContain('Together with Ada');
    await click(button(/^Give together/));
    expect(boxes().map((b) => [b.label, b.checked])).toEqual([['Ada', true]]);
    act(() => boxes()[0]!.el.click());
    await wait(10);
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/wishes/w_kite/claim/with/p_ada', body: undefined }]);
  });

  it('adds someone with one tick when no draw keeps the claim unnamed', async () => {
    household.people.push({ ...anne, id: 'p_ben', name: 'Ben' } as never);
    try {
      await show(wish([claim()], {}));
      await click(button(/^Give together/));
      const ben = boxes().find((b) => b.label === 'Ben')!;
      act(() => ben.el.click());
      await wait(10);
      expect(calls).toEqual([{ method: 'POST', url: '/api/wishes/w_kite/claim/with', body: { personId: 'p_ben' } }]);
    } finally { household.people.pop(); }
  });

  it('in a live draw asks first, saying what it tells; "Not now" adds nobody', async () => {
    household.people.push({ ...anne, id: 'p_ben', name: 'Ben' } as never);
    try {
      await show(wish([claim()], { withTells: true }));
      await click(button(/^Give together/));
      act(() => boxes().find((b) => b.label === 'Ben')!.el.click());
      await wait(50);
      expect(document.body.textContent).toContain('This tells Ben you are giving to Léo.');
      await act(async () => button(/^Not now$/)!.click());
      await wait(500);
      expect(calls).toEqual([]);
      act(() => boxes().find((b) => b.label === 'Ben')!.el.click());
      await wait(50);
      await act(async () => button(/^Add Ben$/)!.click());
      await wait(50);
      expect(calls).toEqual([{ method: 'POST', url: '/api/wishes/w_kite/claim/with', body: { personId: 'p_ben' } }]);
    } finally { household.people.pop(); }
  });

  it('with three on it, the others cannot be ticked, and those on it can still be taken off', async () => {
    household.people.push({ ...anne, id: 'p_ben', name: 'Ben' } as never, { ...anne, id: 'p_cleo', name: 'Cléo' } as never);
    try {
      const three = [ada, { id: 'p_ben', name: 'Ben' }, { id: 'p_cleo', name: 'Cléo' }];
      await show(wish([claim({ with: three })], { with: three, canAddWith: false }));
      await click(button(/^Give together/));
      expect(boxes().map((b) => [b.label, b.checked, b.disabled])).toEqual([['Ada', true, false], ['Ben', true, false], ['Cléo', true, false]]);
    } finally { household.people.splice(-2); }
  });
});

describe('a co-giver', () => {
  it('reads with whom, gets no "Give together", and steps off', async () => {
    await show(wish([claim({ giver: { id: 'p_ada', name: 'Ada' }, with: [{ id: 'p_anne', name: 'Anne' }] })], { coGiver: true, with: [ada], canAddWith: false }));
    expect(document.body.textContent).toContain('Together with Ada');
    expect(button(/^Give together/)).toBeUndefined();
    expect(button(/^Not me after all/)).toBeUndefined();
    await click(button(/^Step off/));
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/wishes/w_kite/claim', body: undefined }]);
  });
});

describe('others read everyone giving a claim', () => {
  it('"Ada and Léo are getting this"', async () => {
    const text = await show(wish([claim({ giver: { id: 'p_ada', name: 'Ada' }, mine: false, with: [{ id: 'p_x', name: 'Ben' }] })], null));
    expect(text).toContain('Ada and Ben are getting this');
  });
});

describe('the notice', () => {
  it('names who added the reader and leads to the person\'s page, in English and French', async () => {
    const n = { id: 'n1', kind: 'giving_with', on: '2026-12-10', read: false, celebration: null, person: { id: 'p_leo', name: 'Léo' }, question: null,
      by: { id: 'p_ada', name: 'Ada' }, guest: null, opensAt: null, wish: { id: 'w_kite', name: 'A kite' }, did: null, was: null, word: null } as unknown as Notice;
    expect(noticeText(n)).toMatchObject({ text: 'Ada added you to “A kite” for Léo: you’re giving it together', to: '/family/p_leo' });
    await setLocale('fr');
    expect(noticeText(n)?.text).toBe('Ada offre «\u00a0A kite\u00a0» à Léo avec vous\u00a0: vous l’offrez ensemble');
  });
});
