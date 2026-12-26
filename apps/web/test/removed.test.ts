// @vitest-environment happy-dom
// "Removed by {kid}" (slice 1.13): on a kid's page, whoever keeps the kid sees what the kid removed, with "Put it
// back", which posts to the wish's restore, reloads the page and says so in a toast; nothing shows when the answer has
// no `removed` (anyone else, the kid included). In English and in French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, RemovedWish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { Person } from '../src/pages/Person';
import { currentToast, dismissToast } from '../src/toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const me = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const ada = { ...me, id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], letsPhotos: false, ownPhotos: false, setsBirthday: true };
const household = { me, people: [me, ada], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const removed: RemovedWish[] = [
  { id: 'w_kite', name: 'A red kite', celebration: { id: 'c_bday', name: 'Ada’s birthday' }, removedBy: { id: 'p_ada', name: 'Ada' }, removedOn: '2026-12-20' },
  { id: 'w_book', name: 'A puzzle book', celebration: null, removedBy: { id: 'p_ada', name: 'Ada' }, removedOn: '2026-11-02' },
];
const page = (over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person: ada,
  profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true, ...over });

let root: Root;
let answer: Record<string, unknown>;
const calls: { url: string; method: string }[] = [];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string }) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (path === '/wishes/w_kite/restore') {
      answer = page({ removed: [removed[1]] });
      return { status: 200, ok: true, json: async () => ({}) };
    }
    const body = path === '/people/p_ada' ? answer : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, json: async () => body };
  });
});
afterEach(() => { act(() => root.unmount()); act(() => dismissToast()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });
afterEach(async () => { await setLocale('en'); });
const show = async () => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id: 'p_ada' })))));
  await wait(30);
};
const group = () => [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent?.startsWith('Removed by') || s.querySelector('h2')?.textContent?.startsWith('Retirés par'));

describe('"Removed by {kid}"', () => {
  it('lists what the kid removed, what each was for and when, each with Put it back', async () => {
    answer = page({ removed });
    await show();
    const g = group()!;
    expect(g.querySelector('h2')!.textContent).toBe('Removed by Ada');
    const rows = [...g.querySelectorAll('li')].map((li) => li.querySelector('.row-title')?.textContent + ' | ' + li.querySelector('.row-sub')?.textContent);
    expect(rows).toEqual(['A red kite | Removed on 20 Dec, for Ada’s birthday.', 'A puzzle book | Removed on 2 Nov, for any time.']);
    const buttons = [...g.querySelectorAll('button')];
    expect(buttons.map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
      ['Put it back', 'Put A red kite back on Ada’s list'], ['Put it back', 'Put A puzzle book back on Ada’s list'],
    ]);
    expect(g.querySelector('.group-foot')!.textContent).toMatch(/^Ada took these off their list\. Nothing anyone is getting for them is lost/);
  });

  it('Put it back restores the wish, reloads the page and says so', async () => {
    answer = page({ removed });
    await show();
    await act(async () => { group()!.querySelector('button')!.click(); });
    await wait(30);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/wishes/w_kite/restore']);
    expect([...group()!.querySelectorAll('.row-title')].map((x) => x.textContent)).toEqual(['A puzzle book']);
    expect(currentToast()?.text).toBe('A red kite is back on Ada’s list.');
  });

  it('is not there when the answer has none: anyone who does not keep the kid, the kid herself, or nothing removed', async () => {
    answer = page({ keeps: false });
    await show();
    expect(group()).toBeUndefined();
    expect(document.body.textContent).not.toContain('Put it back');
  });

  it('in French', async () => {
    await act(async () => { await setLocale('fr'); });
    answer = page({ removed: [removed[1]] });
    await show();
    const g = group()!;
    expect(g.querySelector('h2')!.textContent).toBe('Retirés par Ada');
    expect(g.querySelector('.row-sub')!.textContent).toBe('Retiré le 2 nov., pour toute occasion.');
    expect(g.querySelector('button')!.getAttribute('aria-label')).toBe('Remettre « A puzzle book » sur la liste d’Ada');
  });
});
