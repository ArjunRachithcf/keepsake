// @vitest-environment happy-dom
// Suggestion outcomes, a (slice 5.1a): a no is sent at once, with no question first, and a toast says so with an Undo
// that brings the wish back; No sits at the far end of the row, away from Yes; a kid says it in their own words. "Said
// no" lists what was said no to, whose it was where it is not the reader's, who said no, when and what it was for,
// each with "Bring back", which brings it back, reloads and says so. In English and in French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeclinedWish, Household, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { SaidNoGroup } from '../src/said-no';
import { currentToast, dismissToast } from '../src/toast';
import { ConfirmHost } from '../src/ui';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: true };
const household = (me = anne) => ({ me, people: [anne, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
let refuse: string | null;
beforeEach(() => {
  document.body.innerHTML = '';
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  refuse = null;
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
    if (refuse && url === refuse) return { status: 409, ok: false, type: 'basic', json: async () => ({ code: 'list_full', error: 'this list is full', params: {} }) };
    return { status: url.endsWith('/decline') ? 204 : 200, ok: true, type: 'basic', json: async () => ({ state: 'suggested' }) };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); act(() => dismissToast()); setReader({ kid: false }); await setLocale('en'); });

const render = (el: ReturnType<typeof h>, me = anne) =>
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(ConfirmHost, null, el))));
const press = async (b: Element) => { await act(async () => { (b as HTMLButtonElement).click(); }); await wait(10); };
/** The catalogue's words for a full list, as the page writes a refusal (api.ts `message`). */
const LIST_FULL = 'This list is full';
const posts = () => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`);

const wish = (over: Partial<Wish> = {}) => ({
  id: 'w1', personId: 'p_anne', name: 'A paint set', state: 'suggested', canApprove: true, canEdit: false, quantity: 1, mostWanted: false,
  priceMinor: null, link: 'https://shop.example/paint', note: null, celebrationId: null, addedBy: { id: 'p_robin', name: 'Robin' }, gift: null, ...over,
}) as unknown as Wish;

describe('saying no', () => {
  it('is sent at once, with nothing asked first; the toast says so, and Undo brings it back and reloads', async () => {
    const changed = vi.fn();
    render(h('ul', null, h(WishRow, { wish: wish(), celebrations: [], onChanged: changed })));
    const no = [...document.querySelectorAll('.ks-wish-actions button')].at(-1)!;
    expect(text(no)).toBe('Decline A paint set');
    await press(no);
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(posts()).toEqual(['POST /api/wishes/w1/decline']);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(currentToast()).toMatchObject({ text: 'Said no to A paint set.', ms: 10_000 });
    await act(async () => { currentToast()!.undo!(); });
    await wait(10);
    expect(posts()).toEqual(['POST /api/wishes/w1/decline', 'POST /api/wishes/w1/restore']);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('an Undo that cannot bring it back says why in a toast', async () => {
    render(h('ul', null, h(WishRow, { wish: wish({ personId: 'p_ada', state: 'awaiting_parent', addedBy: null }), celebrations: [], onChanged: () => undefined })));
    refuse = '/api/wishes/w1/restore';
    await press([...document.querySelectorAll('.ks-wish-actions button')].at(-1)!);
    await act(async () => { currentToast()!.undo!(); });
    await wait(10);
    expect(currentToast()?.text).toBe(LIST_FULL);
    expect(currentToast()?.undo).toBeUndefined();
  });

  it('sits at the far end of the actions, away from Yes, which leads, with the shop link between them', async () => {
    render(h('ul', null, h(WishRow, { wish: wish(), celebrations: [], onChanged: () => undefined })));
    const acts = [...document.querySelector('.ks-wish-actions')!.children];
    expect(acts.map((a) => a.className)).toEqual(['btn btn-sm btn-primary', 'btn btn-sm', 'btn btn-sm ks-wish-no']);
    expect(acts.map((a) => text(a))).toEqual(['Approve A paint set', 'Open A paint set at shop.example', 'Decline A paint set']);
  });

  it('a kid says it in their own words', async () => {
    setReader({ kid: true });
    render(h('ul', null, h(WishRow, { wish: wish({ personId: 'p_ada' }), celebrations: [], onChanged: () => undefined })), ada);
    expect(text([...document.querySelectorAll('.ks-wish-actions button')].at(-1))).toBe('Not really my thing: A paint set');
    await setLocale('fr');
    render(h('ul', null, h(WishRow, { wish: wish({ personId: 'p_ada' }), celebrations: [], onChanged: () => undefined })), ada);
    expect(text([...document.querySelectorAll('.ks-wish-actions button')].at(-1))).toBe('Pas trop mon truc : « A paint set »');
  });
});

describe('"Said no"', () => {
  const today = new Date().toISOString().slice(0, 10);
  const saidNo: DeclinedWish[] = [
    { id: 'w_kite', name: 'A red kite', person: { id: 'p_ada', name: 'Ada' }, celebration: { id: 'c_bday', name: 'Ada’s birthday' }, suggestion: false, declinedBy: { id: 'p_anne', name: 'Anne' }, declinedOn: today, word: null },
    { id: 'w_paint', name: 'A paint set', person: { id: 'p_ada', name: 'Ada' }, celebration: null, suggestion: true, declinedBy: { id: 'p_ada', name: 'Ada' }, declinedOn: '2026-11-02', word: null },
    { id: 'w_bread', name: 'A bread course', person: { id: 'p_anne', name: 'Anne' }, celebration: null, suggestion: true, declinedBy: null, declinedOn: '2026-11-02', word: null },
  ];
  const group = () => [...document.querySelectorAll('section')].find((s) => ['Said no', 'Refusés'].includes(text(s.querySelector('h2'))))!;
  const rows = () => [...group().querySelectorAll('li')].map((li) => `${text(li.querySelector('.row-title'))} | ${text(li.querySelector('.row-sub'))}`);

  it('lists each with whose it was (where not the reader\'s), who said no, when and what for; never who suggested it', async () => {
    render(h(SaidNoGroup, { wishes: saidNo, onChanged: () => undefined }));
    expect(rows()).toEqual([
      'A red kite | Ada’s own wish · You said no today, for Ada’s birthday.',
      'A paint set | A suggestion for Ada · Ada said no on 2 Nov, for any time.',
      'A bread course | Said no on 2 Nov, for any time.',
    ]);
    expect(text(group().querySelector('.group-foot'))).toBe('Kept for 30 days. Bring one back and it waits for a yes again.');
    expect([...group().querySelectorAll('.row-trail button')].map((b) => [text(b), b.getAttribute('aria-label')])).toEqual([
      ['Bring back', 'Bring back: A red kite'], ['Bring back', 'Bring back: A paint set'], ['Bring back', 'Bring back: A bread course'],
    ]);
    // only the no the reader said may take a word (slice 5.1b)
    expect([...group().querySelectorAll('.row-main button')].map((b) => text(b))).toEqual(['Add a word: A red kite']);
  });

  it('whoever said no adds a word, sent with the no already said, and reads it back; Cancel closes it (slice 5.1b)', async () => {
    const changed = vi.fn(async () => undefined);
    render(h(SaidNoGroup, { wishes: saidNo, onChanged: changed }));
    await press(group().querySelector('.row-main button')!);
    const box = group().querySelector('textarea')!;
    // the form takes the button's place, and focus goes to its text box, not to the page (5.1b review)
    expect(document.activeElement).toBe(box);
    expect(group().querySelector('.row-main')!.tagName).toBe('DIV');
    expect(text(group().querySelector('label'))).toBe('A word for Ada');
    expect(text(group().querySelector('.hint'))).toBe('Optional. Ada reads it with the no.');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, '  We have one at Grandma’s ');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(group().querySelector('button[type="submit"]')!);
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([{ method: 'POST', url: '/api/wishes/w_kite/decline', body: { word: 'We have one at Grandma’s' } }]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(currentToast()?.text).toBe('Saved. It goes with the no.');
    expect(group().querySelector('textarea')).toBeNull();
    // closed, focus goes back to the row's button
    expect(document.activeElement).toBe(group().querySelector('[data-row="w_kite"] .row-main button'));
    // the reader's own word shows, and can be changed; a suggestion's word goes to whoever suggested it
    render(h(SaidNoGroup, { wishes: [{ ...saidNo[0]!, word: 'We have one' }, { ...saidNo[2]!, declinedBy: { id: 'p_anne', name: 'Anne' } }], onChanged: changed }));
    expect(text(group().querySelector('.row-note'))).toBe('Your word: “We have one”');
    expect([...group().querySelectorAll('.row-main button')].map((b) => text(b))).toEqual(['Change the word: A red kite', 'Add a word: A bread course']);
    await press(group().querySelectorAll('.row-main button')[1]!);
    expect(text(group().querySelector('label'))).toBe('A word for whoever suggested it');
    await press([...group().querySelectorAll('button')].find((b) => text(b) === 'Cancel')!);
    expect(group().querySelector('textarea')).toBeNull();
    expect(text(document.activeElement)).toBe('Add a word: A bread course');
  });

  it('Bring back brings it back, reloads and says so', async () => {
    const changed = vi.fn(async () => undefined);
    render(h(SaidNoGroup, { wishes: saidNo, onChanged: changed }));
    await press(group().querySelectorAll('.row-trail button')[1]!);
    expect(posts()).toEqual(['POST /api/wishes/w_paint/restore']);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(currentToast()?.text).toBe('A paint set is back, waiting for a yes.');
  });

  it('a refusal shows under the list', async () => {
    refuse = '/api/wishes/w_kite/restore';
    render(h(SaidNoGroup, { wishes: saidNo, onChanged: () => undefined }));
    await press(group().querySelector('.row-trail button')!);
    expect(text(group().querySelector('[role="alert"]'))).toBe(LIST_FULL);
  });

  it('in French, a kid reading "tu"', async () => {
    await setLocale('fr');
    render(h(SaidNoGroup, { wishes: saidNo, onChanged: () => undefined }));
    expect(rows()).toEqual([
      'A red kite | Un souhait d’Ada · Vous avez dit non aujourd’hui, pour Ada’s birthday.',
      'A paint set | Une suggestion pour Ada · Ada a dit non le 2 nov., pour toute occasion.',
      'A bread course | Refusé le 2 nov., pour toute occasion.',
    ]);
    expect(text(group().querySelector('.group-foot'))).toBe('Gardés 30 jours. Faites-en revenir un et il attend de nouveau un oui.');
    setReader({ kid: true });
    render(h(SaidNoGroup, { wishes: [{ ...saidNo[1]!, person: { id: 'p_ada', name: 'Ada' } }], onChanged: () => undefined }), ada);
    expect(rows()).toEqual(['A paint set | Tu as dit non le 2 nov., pour toute occasion.']);
    expect(text(group().querySelector('.group-foot'))).toBe('Gardés 30 jours. Fais-en revenir un et il attend de nouveau un oui.');
  });
});
