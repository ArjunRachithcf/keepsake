// @vitest-environment happy-dom
// "I'm making or buying something for {name}" (slice 4.6c): on someone else's page a kid reads their own notes for
// that person and writes one (posted, the page read again, a toast that the person won't see it); on their own page
// they read what they noted for others and remove it; on a kid's page whoever keeps the kid reads the kid's notes,
// read-only. A grown-up on someone else's page gets no box. In English and in French, a kid's in "tu".
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, KidGift } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Person } from '../src/pages/Person';
import { currentToast, dismissToast } from '../src/toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: true, letsPhotos: false, ownPhotos: false };
const people = [anne, robin, ada];
const household = (me: { id: string }) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const note = (id: string, text: string, forWho: { id: string; name: string }, on: string, mine = true): KidGift => ({ id, text, for: { id: forWho.id, name: forWho.name }, on, mine });
const page = (person: object, over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person,
  profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, ...over });

let root: Root;
let routes: Record<string, unknown>;
const calls: { url: string; method: string; body?: unknown }[] = [];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls.length = 0;
  routes = { '/celebrations': { upcoming: [], past: [] } };
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(init.body) : undefined });
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (method === 'POST' && path === '/people/p_robin/kid-gifts') {
      const made = note('kg_new', 'A drawing of the lake', robin, '2026-11-26');
      routes['/people/p_robin'] = page(robin, { making: [made] });
      return { status: 201, ok: true, type: 'basic', json: async () => made };
    }
    if (method === 'DELETE') return { status: 204, ok: true, type: 'basic', json: async () => ({}) };
    const body = path in routes ? routes[path] : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); act(() => dismissToast()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (me: { id: string; role: string }, id: string) => {
  setReader({ kid: me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id })))));
  await wait(30);
};
const group = (title: string) => [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === title);
const rows = (g: Element) => [...g.querySelectorAll('li[data-row]')].map((li) => `${li.querySelector('.row-title')?.textContent} | ${li.querySelector('.row-sub')?.textContent}`);
const type = async (box: HTMLInputElement, text: string) => {
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, text); box.dispatchEvent(new Event('input', { bubbles: true })); });
};

describe('a kid on someone else\'s page', () => {
  it('writes what they make or buy for them: posted, read again, and told the person won\'t see it', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(ada, 'p_robin');
    const g = group('Making or buying for Robin')!;
    expect(g.querySelector('.group-foot')!.textContent).toBe('Only you and the grown-ups who look after you see this. Robin never does.');
    const box = g.querySelector('input')!;
    expect(box.placeholder).toBe('What is it?');
    expect(g.querySelector('label')!.textContent).toBe('I’m making or buying something for Robin');
    expect(g.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    await type(box, '  A drawing of the lake ');
    await act(async () => { g.querySelector('form')!.requestSubmit(); });
    await wait(30);
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ url: '/api/people/p_robin/kid-gifts', method: 'POST', body: { text: 'A drawing of the lake' } }]);
    expect(rows(group('Making or buying for Robin')!)).toEqual(['A drawing of the lake | Noted today']);
    expect(group('Making or buying for Robin')!.querySelector('input')!.value).toBe('');
    expect(currentToast()?.text).toBe('Noted. Robin won’t see it.');
    // its Remove names the note to a screen reader
    expect(group('Making or buying for Robin')!.querySelector('li[data-row] button')!.textContent).toBe('Remove A drawing of the lake');
  });

  it('removes one of theirs', async () => {
    routes['/people/p_robin'] = page(robin, { making: [note('kg_1', 'A clay bowl', robin, '2026-12-01')] });
    await show(ada, 'p_robin');
    await act(async () => { group('Making or buying for Robin')!.querySelector<HTMLButtonElement>('li[data-row] button')!.click(); });
    await wait(30);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual(['/api/kid-gifts/kg_1']);
  });

  it('in French, said to a kid', async () => {
    await setLocale('fr');
    routes['/people/p_robin'] = page(robin, { making: [note('kg_1', 'Un bol en argile', robin, '2026-11-02')] });
    await show(ada, 'p_robin');
    const g = group('Ce que tu fabriques ou achètes pour Robin')!;
    expect(g.querySelector('.group-foot')!.textContent).toBe('Seuls toi et les grands qui s’occupent de toi le voient. Robin ne le voit jamais.');
    expect(rows(g)).toEqual(['Un bol en argile | Noté le 2 nov.']);
    expect(document.querySelector('.ks-privacy')!.textContent).toBe('Voici ce qui ferait plaisir à Robin. Tu fabriques ou tu achètes quelque chose\u00a0? Note-le plus bas, pour que les grands qui s’occupent de toi le sachent. Robin ne le voit jamais.');
  });
});

describe('what a kid noted, elsewhere', () => {
  it('on the kid\'s own page: each with whom it is for, to remove', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true, making: [note('kg_1', 'A clay bowl', robin, '2026-12-01'), note('kg_2', 'A card', anne, '2026-11-02')] });
    await show(ada, 'p_ada');
    const g = group('What you’re making or buying')!;
    expect(rows(g)).toEqual(['A clay bowl | For Robin, noted on 1 Dec', 'A card | For Anne, noted on 2 Nov']);
    expect(g.querySelector('.group-foot')!.textContent).toBe('Only you and the grown-ups who look after you see these, never the person each one is for.');
    await act(async () => { g.querySelector<HTMLButtonElement>('li[data-row] button')!.click(); });
    await wait(30);
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual(['/api/kid-gifts/kg_1']);
    // no box on one's own page
    expect(document.body.textContent).not.toContain('Making or buying for');
  });

  it('on the kid\'s page, to a parent: read-only, in English and French', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true, making: [note('kg_1', 'A clay bowl', robin, '2026-12-01', false)] });
    await show(anne, 'p_ada');
    const g = group('What Ada is making or buying')!;
    expect(rows(g)).toEqual(['A clay bowl | For Robin, noted on 1 Dec']);
    expect(g.querySelector('.group-foot')!.textContent).toMatch(/^Ada’s own notes of gifts for others\. Only Ada and the grown-ups who look after Ada see them, never the person each one is for\./);
    expect(g.querySelector('li[data-row] button')).toBeNull();
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { await setLocale('fr'); });
    await show(anne, 'p_ada');
    expect(rows(group('Ce que fabrique ou achète Ada')!)).toEqual(['A clay bowl | Pour Robin, noté le 1 déc.']);
  });

  it('a grown-up on someone else\'s page gets no box, and no group without notes', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(anne, 'p_robin');
    expect(document.body.textContent).not.toMatch(/Making or buying|making or buying/);
    routes['/people/p_ada'] = page(ada, { keeps: true });
    await show(anne, 'p_ada');
    expect(document.body.textContent).not.toContain('What Ada is making or buying');
  });
});
