// @vitest-environment happy-dom
// Slice 5.5 (ADR 0019): "I'm bringing something else". On someone else's page a grown-up adds something that is not on
// the list, for one of their days or any time; it shows in its own group, tagged, with its giver's gift line; only its
// giver may change it; it is never one of the person's wishes in a count or a list. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { isOffList, offersOffList, OffListGroup } from '../src/off-list';
import { ConfirmHost } from '../src/ui';
import { knownState, knownWishes } from '../src/wish';
import { currentToast, dismissToast } from '../src/toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true, kept: false };
const leo = { ...anne, id: 'p_leo', name: 'Léo' };
const ada = { ...anne, id: 'p_ada', name: 'Ada' };
const household = { me: anne, people: [anne, leo, ada], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', parcels: [] } as unknown as Household;
const xmas = { id: 'c_xmas', name: 'Christmas', people: ['p_leo', 'p_anne'], birthdays: [], upcoming: true, nextDate: '2026-12-24', houseDate: '2026-12-24', daysUntil: 20 } as unknown as Celebration;
const old = { ...xmas, id: 'c_old', name: 'Old party', upcoming: false } as unknown as Celebration;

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
const click = async (b: HTMLButtonElement | undefined) => { expect(b).toBeDefined(); act(() => b!.click()); await wait(20); };
const type = async (value: string) => {
  const box = document.querySelector<HTMLTextAreaElement>('textarea.ks-box')!;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { set.call(box, value); box.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(10);
};
/** An off-list gift on Léo's page: `mine`, the reader's own (theirs to change); else Ada's. */
const gift = (mine: boolean) => ({
  id: 'w_honey', personId: 'p_leo', celebrationId: 'c_xmas', name: 'A jar of honey', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'offlist', addedBy: mine ? { id: 'p_anne', name: 'Anne' } : null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: mine, canApprove: false,
  gift: { claimed: 1, left: 0, given: false, group: null, shareOffered: false, canSayArrived: false,
    claims: [{ giver: mine ? { id: 'p_anne', name: 'Anne' } : { id: 'p_ada', name: 'Ada' }, guest: null, imported: false, quantity: 1, state: 'claimed', mine, acting: mine, with: [], how: null, arrived: false }],
    mine: mine ? { state: 'claimed', named: false, over: false, celebrationId: 'c_xmas', forDate: '2026-12-24', giveOn: null, how: null, arrivedAt: null, ask: null,
      coGiver: false, with: [], canAddWith: false, withTells: false, withShows: [], canAdd: [], alsoWith: null } : null },
}) as unknown as Wish;
const show = async (wishes: Wish[]) => {
  act(() => root.render(h(ConfirmHost, null, h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } },
    h(OffListGroup, { personId: 'p_leo', name: 'Léo', wishes, celebrations: [xmas, old], all: [xmas, old], onChanged: () => undefined })))));
  await wait(20);
  return document.body.textContent ?? '';
};

describe('"I\'m bringing something else"', () => {
  it('says what it is for and that Léo only sees it after the day', async () => {
    const text = await show([]);
    expect(text).toContain('Off the list');
    expect(text).toContain('What the grown-ups are bringing that isn’t on the list. They all see it, so nobody brings the same; Léo only sees it after the day.');
    expect(button(/^I’m bringing something else$/)).toBeDefined();
  });

  it('adds it for one of Léo\'s days still to come, the first by default, or for any time', async () => {
    await show([]);
    await click(button(/^I’m bringing something else$/));
    expect(document.body.textContent).toContain('What are you bringing for Léo?');
    // the days to come and "Any time": not a day that has gone
    const picks = [...document.querySelectorAll('.ks-pick button')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]);
    expect(picks).toEqual([['Christmas', 'true'], ['Any time', 'false']]);
    expect(button(/^Add$/)!.disabled).toBe(true);
    await type('A jar of honey');
    await click(button(/^Add$/));
    expect(calls).toEqual([{ method: 'POST', url: '/api/people/p_leo/offlist', body: { text: 'A jar of honey', celebrationId: 'c_xmas' } }]);
    expect(currentToast()?.text).toBe('Added. Léo won’t see it before the day.');
    calls = [];
    await click(button(/^I’m bringing something else$/));
    await type('Flowers');
    await click(button(/^Any time$/));
    await click(button(/^Add$/));
    expect(calls).toEqual([{ method: 'POST', url: '/api/people/p_leo/offlist', body: { text: 'Flowers', celebrationId: null } }]);
  });

  it('one\'s own reads as one\'s claim, tagged, and opens to be changed; never "Added by"', async () => {
    const text = await show([gift(true)]);
    expect(text).toContain('A jar of honey');
    expect(text).toContain('Not on the list');
    expect(text).not.toContain('Added by');
    await click(button(/A jar of honey/));
    expect(document.body.textContent).toContain('Change what you bring');
    await type('Two jars of honey');
    await click(button(/^Save$/));
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/wishes/w_honey', body: { name: 'Two jars of honey', celebrationId: 'c_xmas' } }]);
  });

  it('someone else\'s says who brings it, and cannot be changed or claimed', async () => {
    const text = await show([gift(false)]);
    expect(text).toContain('Ada');
    expect(text).toContain('Not on the list');
    expect(button(/A jar of honey/)).toBeUndefined();
    expect(button(/I’ll get/)).toBeUndefined();
  });
});

describe('never one of the person\'s wishes', () => {
  it('is known, but on no list and in no count', () => {
    const w = gift(false);
    expect(isOffList(w)).toBe(true);
    expect(knownState('offlist')).toBe(false);
    expect(knownWishes([w])).toEqual([]);
  });
});

describe('offered where the server takes one (review of 5.5, 4)', () => {
  it('to a grown-up on someone else\'s page who reads their ideas; never on one\'s own, to a kid, or to an account still asked whether it is them', () => {
    const page = (ideas: boolean) => ({ person: { id: 'p_leo' }, ...(ideas ? { ideas: [] } : {}) });
    expect(offersOffList(anne, page(true))).toBe(true);
    // an account asked whether it is Léo reads no ideas of his: the server would refuse it (own_wish_give)
    expect(offersOffList(anne, page(false))).toBe(false);
    expect(offersOffList({ id: 'p_leo', role: 'adult' }, page(false))).toBe(false);
    expect(offersOffList({ id: 'p_mia', role: 'kid' }, page(false))).toBe(false);
  });
});
