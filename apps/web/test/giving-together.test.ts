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
const household = { me: anne, people: [anne, ada, leo, noor, kept, { ...anne, id: 'p_ben', name: 'Ben' }], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', parcels: [] } as unknown as Household;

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
type Together = { coGiver?: boolean; with?: Ref[]; canAddWith?: boolean; withTells?: boolean; withShows?: Ref[]; canAdd?: { id: string; tells: boolean }[]; alsoWith?: Ref | null };
const ben = { id: 'p_ben', tells: false };
/** `acting`: the claim `gift.mine` describes and the routes act on (as many may be `mine`); by default any of one's own. */
const claim = (o: { giver?: Ref; mine?: boolean; acting?: boolean; with?: Ref[]; state?: string; quantity?: number } = {}) =>
  ({ giver: o.giver ?? { id: 'p_anne', name: 'Anne' }, guest: null, imported: false, quantity: o.quantity ?? 1, state: o.state ?? 'claimed', mine: o.mine ?? true,
    acting: o.acting ?? o.mine ?? true, with: o.with ?? [], how: null, arrived: false });
const wish = (claims: ReturnType<typeof claim>[], mine: Together | null) => ({
  id: 'w_kite', personId: 'p_leo', celebrationId: 'c_xmas', name: 'A kite', link: null, priceMinor: null, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: false, canApprove: false,
  gift: { claimed: claims.length, left: claims.length ? 0 : 1, given: false, claims, group: null, shareOffered: false, canSayArrived: false,
    mine: mine && { state: 'claimed', named: false, over: false, celebrationId: 'c_xmas', forDate: '2026-12-24', giveOn: null, how: null, arrivedAt: null, ask: null,
      coGiver: false, with: [], canAddWith: true, withTells: false, withShows: [], canAdd: [], alsoWith: null, ...mine } },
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
  it('offers those on it and whom the server offers (canAdd), never anyone else of the household; a tick adds, an untick takes off', async () => {
    await show(wish([claim({ with: [ada] })], { with: [ada], canAdd: [ben] }));
    expect(document.body.textContent).toContain('Together with Ada');
    await click(button(/^Give together/));
    expect(boxes().map((b) => [b.label, b.checked])).toEqual([['Ada', true], ['Ben', false]]);
    act(() => boxes()[0]!.el.click());
    await wait(10);
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/wishes/w_kite/claim/with/p_ada', body: undefined }]);
  });

  it('adds someone with one tick when no draw keeps anyone on it unnamed', async () => {
    await show(wish([claim()], { canAdd: [ben] }));
    await click(button(/^Give together/));
    act(() => boxes().find((b) => b.label === 'Ben')!.el.click());
    await wait(10);
    expect(calls).toEqual([{ method: 'POST', url: '/api/wishes/w_kite/claim/with', body: { personId: 'p_ben' } }]);
  });

  it('in a live draw asks first, saying what it tells; "Not now" adds nobody', async () => {
    await show(wish([claim()], { withTells: true, canAdd: [ben] }));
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
  });

  it('says whom else it names: a co-giver a draw keeps unnamed to the newcomer, a newcomer of the draw to the co-givers', async () => {
    await show(wish([claim({ with: [ada] })], { with: [ada], withShows: [ada], canAdd: [{ ...ben, tells: true }] }));
    await click(button(/^Give together/));
    act(() => boxes().find((b) => b.label === 'Ben')!.el.click());
    await wait(50);
    expect(document.body.textContent).toContain('This tells Ben that Ada gives to Léo with you. This tells Ada that Ben gives to Léo.');
    expect(document.body.textContent).not.toContain('you are giving');
    await act(async () => button(/^Not now$/)!.click());
    await wait(500);
    expect(calls).toEqual([]);
  });

  it('with three on it, only those on it are listed, and they can still be taken off', async () => {
    const three = [ada, { id: 'p_ben', name: 'Ben' }, { id: 'p_cleo', name: 'Cléo' }];
    await show(wish([claim({ with: three })], { with: three, canAddWith: false }));
    await click(button(/^Give together/));
    expect(boxes().map((b) => [b.label, b.checked, b.disabled])).toEqual([['Ada', true, false], ['Ben', true, false], ['Cléo', true, false]]);
  });

  it('with a claim of one\'s own, reads the one given with someone else and steps off it, keeping their own', async () => {
    await show(wish([claim(), claim({ giver: { id: 'p_ada', name: 'Ada' }, acting: false, with: [{ id: 'p_anne', name: 'Anne' }] })], { alsoWith: { id: 'p_ada', name: 'Ada' } }));
    expect(document.body.textContent).toContain('You also give one with Ada');
    await click(button(/^Step off/));
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/wishes/w_kite/claim/with/p_anne', body: undefined }]);
  });

  it('reads and acts on their own claim when the one given with someone else comes first (review of 5.4 g48, 1)', async () => {
    // The server lists claims by time: Ada's, which Anne gives with her, before Anne's own, which she has bought.
    await show(wish([claim({ giver: { id: 'p_ada', name: 'Ada' }, acting: false, with: [{ id: 'p_anne', name: 'Anne' }] }), claim({ state: 'bought' })],
      { state: 'bought', alsoWith: { id: 'p_ada', name: 'Ada' } } as Together));
    const text = document.body.textContent ?? '';
    expect(text).toContain('You bought this');
    expect(text).not.toContain('You’re getting this');
    expect(button(/^Not me after all/)).toBeUndefined();
    expect(button(/^Mark bought/)).toBeUndefined();
    expect(button(/^Bought/)?.getAttribute('aria-pressed')).toBe('true');
    await click(button(/^Given/));
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { state: 'given' } }]);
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

  it('added to two claims, reads and acts on the one the server acts on, not the first in the list (review of 5.4 g48b, 1)', async () => {
    // The server's order (its test "3:"): Léo claimed first and bought his; Ada claimed second and added Anne first.
    // Anne also gives Léo's with him, so both read `mine`; `gift.mine` and every route are Ada's.
    const w = wish([claim({ giver: { id: 'p_leo', name: 'Léo' }, acting: false, state: 'bought', with: [{ id: 'p_anne', name: 'Anne' }] }),
      claim({ giver: { id: 'p_ada', name: 'Ada' }, with: [{ id: 'p_anne', name: 'Anne' }] })],
    { coGiver: true, with: [ada], canAddWith: false, alsoWith: { id: 'p_leo', name: 'Léo' } });
    const text = await show(w);
    expect(text).toContain('You’re getting this');
    expect(text).toContain('Together with Ada');
    expect(text).not.toContain('You bought this');
    expect(button(/^Given/)).toBeUndefined();
    await click(button(/^Mark bought/));
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/wishes/w_kite/claim', body: { state: 'bought' } }]);
  });

  it('is not offered "One more": how many is the giver\'s to say (review of 5.4 g48b, 2)', async () => {
    const shared = (coGiver: boolean) => {
      const w = wish([claim(coGiver ? { giver: { id: 'p_ada', name: 'Ada' }, with: [{ id: 'p_anne', name: 'Anne' }] } : {})],
        coGiver ? { coGiver: true, with: [ada], canAddWith: false } : {});
      return { ...w, quantity: 3, gift: { ...w.gift!, claimed: 1, left: 2 } } as Wish;
    };
    await show(shared(true));
    expect(button(/^One more/)).toBeUndefined();
    await show(shared(false));
    await click(button(/^One more/));
    expect(calls).toEqual([{ method: 'PUT', url: '/api/wishes/w_kite/claim', body: { quantity: 2 } }]);
  });
});

describe('others read everyone giving a claim', () => {
  it('"Ada and Léo are getting this"', async () => {
    const text = await show(wish([claim({ giver: { id: 'p_ada', name: 'Ada' }, mine: false, with: [{ id: 'p_x', name: 'Ben' }] })], null));
    expect(text).toContain('Ada and Ben are getting this');
  });

  it('names each person once: one with a claim of their own who also gives another with its giver', async () => {
    const ben2 = { id: 'p_ben', name: 'Ben' };
    const text = await show(wish([claim({ giver: { id: 'p_ada', name: 'Ada' }, mine: false, with: [ben2] }), claim({ giver: ben2, mine: false })], null));
    expect(text).toContain('Ada and Ben are getting this');
    expect(text).not.toContain('Ben and Ben');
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
