// @vitest-environment happy-dom
// A kid's language, on the kid's page (slice 2.5, ADR 0015: a parent sets a kept child's language): only whoever keeps
// the kid sees the box, never on their own page or an adult's; a choice is saved at once ("unset" as null), and a failed
// save says why and puts the box back to what is saved.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { Person } from '../src/pages/Person';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true, setsBirthday: false, letsPhotos: false, canRemove: false, canInvite: false, birthday: null };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: true, letsPhotos: false, ownPhotos: false, setsBirthday: false, canRemove: false, canInvite: false, birthday: null, language: 'fr' };
const people = [anne, leo, ada];
const household = (me: { id: string }) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const page = (person: object, keeps: boolean) => ({ shareUntil: null, reminder: null, person, keeps, celebrations: [], wishes: [],
  profile: { sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null } });

let root: Root;
let pages: Record<string, unknown>;
let sent: { url: string; method: string; body: unknown }[];
let refuse: boolean;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  sent = []; refuse = false;
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    sent.push({ url, method, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    if (method === 'PATCH' && refuse) return { status: 503, ok: false, type: 'basic', json: async () => ({ error: 'down', code: 'unavailable' }) };
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = path in pages ? pages[path] : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); await setLocale('en'); });

const show = async (me: { id: string }, id: string) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id })))));
  await wait();
};
const box = () => document.querySelector<HTMLSelectElement>('.ks-kid-language select');
const choose = async (value: string) => {
  await act(async () => { const s = box()!; s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait();
};
const patches = () => sent.filter((x) => x.method === 'PATCH');

describe('a kid\'s language, set by whoever keeps the kid', () => {
  it('shows the kid\'s saved language, and a choice is saved at once; "unset" is null', async () => {
    pages = { '/people/p_ada': page(ada, true) };
    await show(anne, 'p_ada');
    expect(box()!.value).toBe('fr');
    expect(document.body.textContent).toContain('Ada');
    await choose('de');
    expect(patches()).toEqual([{ url: '/api/people/p_ada/settings', method: 'PATCH', body: { language: 'de' } }]);
    // the page is read again: what the server saved is what the box shows
    pages = { '/people/p_ada': page({ ...ada, language: 'de' }, true) };
    await wait();
    await choose('');
    expect(patches().at(-1)).toEqual({ url: '/api/people/p_ada/settings', method: 'PATCH', body: { language: null } });
  });

  it('a failed save says why, and the box goes back to what is saved', async () => {
    pages = { '/people/p_ada': page(ada, true) };
    await show(anne, 'p_ada');
    refuse = true;
    await choose('hi');
    expect(patches()).toHaveLength(1);
    const alert = box()!.closest('ul')!.querySelector('[role="alert"]')!;
    expect(alert.textContent).not.toBe('');
    expect(box()!.getAttribute('aria-describedby')).toBe(alert.id);
    expect(box()!.value).toBe('fr');
  });

  it('is absent for someone who does not keep the kid, on an adult\'s page, and on one\'s own', async () => {
    pages = { '/people/p_ada': page(ada, false), '/people/p_leo': page(leo, true) };
    await show(leo, 'p_ada');
    expect(box()).toBeNull();
    await show(anne, 'p_leo');
    expect(box()).toBeNull();
    // the kid's own page: kept, but theirs, so the language is in their account sheet instead
    await show(ada, 'p_ada');
    expect(box()).toBeNull();
  });
});
