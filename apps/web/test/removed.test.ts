// @vitest-environment happy-dom
// "Removed by {kid}" (slice 1.13): on a kid's page, whoever keeps the kid sees what the kid removed, with "Put it
// back", which posts to the wish's restore, reloads the page and says so in a toast (waiting for the keeper's yes when
// it was removed while it waited); nothing shows when the answer has no `removed` (anyone else, the kid included). In
// English and in French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, RemovedWish, Wish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { ConfirmHost, Sheet } from '../src/ui';
import { WishForm } from '../src/wish-form';
import { en, translator } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import { de } from '@keepsake/i18n/locales/de';
import { hi } from '@keepsake/i18n/locales/hi';
import { ml } from '@keepsake/i18n/locales/ml';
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
let restored: Record<string, unknown>;
const calls: { url: string; method: string }[] = [];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls.length = 0;
  restored = { state: 'listed' };
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string }) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (path === '/wishes/w_kite/restore') {
      answer = page({ removed: [removed[1]] });
      return { status: 200, ok: true, json: async () => restored };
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
      ['Put it back', 'Put it back: A red kite, on Ada’s list'], ['Put it back', 'Put it back: A puzzle book, on Ada’s list'],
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

  it('one removed while it waited comes back waiting for the keeper\'s yes, and says so, in English and French', async () => {
    restored = { state: 'awaiting_parent' };
    answer = page({ removed });
    await show();
    await act(async () => { group()!.querySelector('button')!.click(); });
    await wait(30);
    expect(currentToast()?.text).toBe('A red kite is back, waiting for your yes.');
    act(() => dismissToast());
    act(() => root.unmount());
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => { await setLocale('fr'); });
    answer = page({ removed });
    await show();
    await act(async () => { group()!.querySelector('button')!.click(); });
    await wait(30);
    expect(currentToast()?.text).toBe('«\u00a0A red kite\u00a0» est de retour et attend votre accord.');
  });

  it('is not there when the answer has none: anyone who does not keep the kid, the kid herself, or nothing removed', async () => {
    answer = page({ keeps: false });
    await show();
    expect(group()).toBeUndefined();
    expect(document.body.textContent).not.toContain('Put it back');
  });

  it('on one\'s own page, once a kid who removed them has grown up: "Removed by you", in English and French', async () => {
    const grown = { ...ada, role: 'adult', managers: [] };
    const own = { ...household, me: grown, people: [me, grown] } as unknown as Household;
    const showOwn = async () => {
      act(() => root.render(h(HouseholdContext.Provider, { value: { household: own, reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id: 'p_ada' })))));
      await wait(30);
    };
    const mine = () => [...document.querySelectorAll('section')].find((x) => ['Removed by you', 'Retirés par vous'].includes(x.querySelector('h2')?.textContent ?? ''));
    answer = page({ person: grown, removed });
    await showOwn();
    expect(mine()!.querySelector('.group-foot')!.textContent).toBe('You took these off your list. Put one back and it is on your list again, as it was.');
    expect(mine()!.querySelector('button')!.getAttribute('aria-label')).toBe('Put it back: A red kite, on your list');
    await act(async () => { mine()!.querySelector('button')!.click(); });
    await wait(30);
    expect(currentToast()?.text).toBe('A red kite is back on your list.');
    await act(async () => { await setLocale('fr'); });
    answer = page({ person: grown, removed: [removed[1]] });
    await showOwn();
    expect(mine()!.querySelector('h2')!.textContent).toBe('Retirés par vous');
    expect(mine()!.querySelector('button')!.getAttribute('aria-label')).toBe('Remettre «\u00a0A puzzle book\u00a0» sur votre liste');
  });

  it('in French', async () => {
    await act(async () => { await setLocale('fr'); });
    answer = page({ removed: [removed[1]] });
    await show();
    const g = group()!;
    expect(g.querySelector('h2')!.textContent).toBe('Retirés par Ada');
    expect(g.querySelector('.row-sub')!.textContent).toBe('Retiré le 2 nov., pour toute occasion.');
    expect(g.querySelector('button')!.getAttribute('aria-label')).toBe('Remettre «\u00a0A puzzle book\u00a0» sur la liste d’Ada');
  });
});

describe('"Put it back" is named with the words it shows (WCAG 2.5.3 Label in Name)', () => {
  it('in English, French, German, Hindi and Malayalam', () => {
    for (const cat of [en, fr, de, hi, ml]) {
      const tr = translator(cat, en, { kid: false });
      for (const key of ['removed.putBackLabel', 'removed.putBackLabelSelf'] as const) {
        const label = tr.text(key, { wish: 'A red kite', name: 'Ada' }), words = tr.text('removed.putBack');
        expect(label, cat.code).toContain('A red kite');
        expect(label.toLowerCase().startsWith(words.toLowerCase()), `${cat.code}: "${label}" starts with "${words}"`).toBe(true);
      }
    }
  });
});

describe('a kid removing her own wish', () => {
  const kidHome = { ...household, me: ada } as unknown as Household;
  const wish = (state: string) => ({ id: 'w_kite', personId: 'p_ada', celebrationId: null, name: 'A red kite', link: null, priceMinor: null, quantity: 1,
    note: null, mostWanted: false, picture: null, state, addedBy: null, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', canEdit: true, canApprove: false }) as unknown as Wish;
  const confirmFor = async (w: Wish) => {
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: kidHome, reload: async () => undefined } },
      h(ConfirmHost, null, h(Sheet, { full: true, title: 'Wish', open: true, onClose: () => undefined, children: h(WishForm, { personId: 'p_ada', wish: w, celebrations: [], onDone: () => undefined }) })))));
    await wait(20);
    const remove = document.querySelector<HTMLButtonElement>('.ks-remove')!;
    await act(async () => { remove.click(); });
    await wait(20);
    const sheet = [...document.querySelectorAll('.sheet')].find((x) => x.querySelector('.sheet-foot'))!;
    const title = sheet.querySelector('.sheet-title')!.textContent;
    const body = sheet.textContent ?? '';
    const names = [...sheet.querySelectorAll('.sheet-foot button')].map((b) => b.textContent);
    return { title, body, names };
  };
  afterEach(() => { setReader({ kid: false }); });

  it('is told in her language, in the words for kids, that the grown-ups can put a listed wish back', async () => {
    await act(async () => { await setLocale('fr'); });
    setReader({ kid: true });
    const c = await confirmFor(wish('listed'));
    expect(c.title).toBe('Retirer «\u00a0A red kite\u00a0»\u00a0?');
    expect(c.body).toContain('Il disparaît de ta liste. Les adultes qui s’occupent de ta liste peuvent le remettre.');
    expect(c.names).toEqual(['Le garder', 'Retirer']);
    expect(c.body).not.toMatch(/Remove|Keep it/);
  });

  it('is told the same of one still waiting for a parent: it is kept too, for the grown-ups to put back', async () => {
    const c = await confirmFor(wish('awaiting_parent'));
    expect(c.title).toBe('Remove “A red kite”?');
    expect(c.body).toContain('It goes from your list. The grown-ups who look after your list can put it back.');
    expect(c.body).not.toContain('cannot be undone');
  });
});
