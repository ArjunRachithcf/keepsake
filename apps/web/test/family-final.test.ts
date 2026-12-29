// @vitest-environment happy-dom
// The Family tab's final structure and "About you" (slice 4.8): the poster blocks and "next is biggest" kept, two whose
// own day is the same date the same size (answer 1); what waits for the reader as pills on a block, not running text,
// and a birthday celebrated together marked on each of its people's blocks (answer 7); a pending "celebrate together"
// ask also first on the asker's page; "You" one row, "About you", with how much givers know, opening a profile-only
// page at /you (answer 2) where the birthday, the age switch and the name live, the own list being on Wishes and linked;
// /family/{own id} is /you; kids see everything but "Manage".
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, SameDay } from '../src/api';
import { App } from '../src/App';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Family, sizesOf } from '../src/pages/Family';
import { Person } from '../src/pages/Person';
import { You } from '../src/pages/You';
import { profileStatus } from '../src/profile';
import { move, parse, place } from '../src/router';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', over: Record<string, unknown> = {}) =>
  ({ id, name, role, managers: [], signsIn: true, birthday: '1990-05-03', setsBirthday: false, letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, ...over });
const anne = person('p_anne', 'Anne', 'admin');
const robin = person('p_robin', 'Robin', 'adult', { setsBirthday: true, showAge: true });
const leo = person('p_leo', 'Léo', 'adult');
const ida = person('p_ida', 'Ida', 'adult');
const ada = person('p_ada', 'Ada', 'kid', { managers: ['p_anne', 'p_robin'], signsIn: true });
type P = ReturnType<typeof person>;
const everyone = [anne, robin, leo, ida, ada];
const household = (me: P, people: P[] = everyone) =>
  ({ me, people, currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'UTC', placeName: null }) as unknown as Household;
const birthday = (ids: string[], days: number, on = '2027-01-01', sameDay: SameDay[] = []) => ({ id: `c_${ids.join('_')}`, name: 'A birthday', autoName: true, date: on,
  nextDate: on, ownDate: on, time: null, canPlan: false, plans: [], daysUntil: days, upcoming: true, place: null, poster: null, recurrence: 'yearly',
  birthdays: ids.map((personId) => ({ personId, turns: null })), sameDay, canSplit: false, host: null, people: ids, toApprove: 0, canEdit: false, draw: null }) as unknown as Celebration;
const profile = (over: Record<string, unknown> = {}) => ({ sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null, ...over });
const line = (personId: string, over: Record<string, unknown> = {}) => ({ personId, next: null, counts: null, wishes: 0, waiting: 0, together: false, joinedWith: [], ...over });
const page = (p: P, over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person: p, profile: profile(), celebrations: [], wishes: [], keeps: true, ...over });

let root: Root;
let routes: Record<string, unknown>;
let posts: string[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  posts = [];
  routes = { '/celebrations': { upcoming: [], past: [] }, '/family': { people: [] } };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (init?.method && init.method !== 'GET') posts.push(`${init.method} ${path}`);
    const body = path in routes ? routes[path] : path === '/home' ? { toApprove: [] } : path === '/links' ? { links: [] } : path === '/notices' ? { notices: [], unread: 0 } : path.startsWith('/people/') ? page(robin) : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (me: P, el: ReactElement = h(Family), people: P[] = everyone) => {
  setReader({ kid: me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me, people), reload: async () => undefined } }, h(AddingProvider, null, el, h(ConfirmHost)))));
  await wait(30);
  return document.body.textContent ?? '';
};
const blocks = () => [...document.querySelectorAll<HTMLAnchorElement>('.ks-blocks .ks-block')].map((b) => ({
  name: b.querySelector('.ks-large')!.textContent, size: [...b.classList].find((c) => c.startsWith('is-size-')), orbs: b.classList.contains('has-orbs'),
  sub: b.querySelector('.ks-block-sub')?.textContent ?? '', pills: [...b.querySelectorAll('.ks-block-pill')].map((x) => x.textContent!.replace(/^\. /, '')),
}));

describe('how large each block is (answer 1)', () => {
  it('whoever is next is the largest; two on the same date are the same size; no day coming is never the largest', () => {
    const up = [birthday(['p_robin'], 3, '2027-01-04'), birthday(['p_leo'], 3, '2027-01-04'), birthday(['p_ida'], 20, '2027-01-21')];
    expect(sizesOf([robin, leo, ida, ada], up)).toEqual([0, 0, 1, 2]);
    // nobody has a day coming (no birthdays yet): the poster look stays, the first block largest, the rest one smaller
    expect(sizesOf([robin, leo, ida], [])).toEqual([0, 1, 1]);
    expect(sizesOf([], [])).toEqual([]);
    // past the fourth size, the smallest
    const many = ['a', 'b', 'c', 'd', 'e'].map((x) => person(`p_${x}`, x, 'adult'));
    expect(sizesOf(many, many.map((p, i) => birthday([p.id], i, `2027-01-0${i + 1}`)))).toEqual([0, 1, 2, 3, 3]);
  });

  it('a birthday celebrated together shows two blocks of one size, each marked, and the next after them smaller', async () => {
    routes['/celebrations'] = { upcoming: [birthday(['p_robin', 'p_leo'], 5, '2027-01-06'), birthday(['p_ida'], 40, '2027-02-10')], past: [] };
    routes['/family'] = { people: [line('p_robin', { joinedWith: ['p_leo'] }), line('p_leo', { joinedWith: ['p_robin'] }), line('p_ida')] };
    await show(anne);
    const b = blocks();
    expect(b.map((x) => [x.name, x.size, x.orbs])).toEqual([['Robin', 'is-size-0', true], ['Léo', 'is-size-0', true], ['Ida', 'is-size-1', false], ['Ada', 'is-size-2', false]]);
    expect(b[0]!.pills).toEqual(['Together with Léo']);
    expect(b[1]!.pills).toEqual(['Together with Robin']);
  });

  it('a family with no birthdays yet keeps one large first block with the orbs', async () => {
    routes['/celebrations'] = { upcoming: [], past: [] };
    routes['/family'] = { people: [] };
    await show(anne);
    const b = blocks();
    expect(b[0]).toMatchObject({ size: 'is-size-0', orbs: true });
    expect(b.slice(1).every((x) => x.size === 'is-size-1' && !x.orbs)).toBe(true);
    expect(b.length).toBeGreaterThan(1);
  });
});

describe('pills on a block (Family tab row 3)', () => {
  it('what waits for the reader is a pill, not running text; a birthday shared with the reader says “you”', async () => {
    routes['/celebrations'] = { upcoming: [birthday(['p_anne', 'p_leo'], 5), birthday(['p_ada'], 9, '2027-01-10')], past: [] };
    routes['/family'] = { people: [line('p_leo', { joinedWith: ['p_anne'] }), line('p_ada', { waiting: 2, wishes: 3 }), line('p_ida', { together: true }), line('p_robin', { joinedWith: ['p_anne', 'p_ida'] })] };
    await show(anne);
    const by = Object.fromEntries(blocks().map((x) => [x.name, x]));
    expect(by['Ada']!.pills).toEqual(['2 waiting for your yes']);
    expect(by['Ada']!.sub).not.toContain('waiting');
    expect(by['Ida']!.pills).toEqual(['Asks to celebrate together']);
    expect(by['Ida']!.sub).not.toContain('celebrate');
    expect(by['Léo']!.pills).toEqual(['Together with you']);
    expect(by['Robin']!.pills).toEqual(['Together with you and Ida']);
    // read out as sentences after the line, a block's link says them all
    const ada$ = [...document.querySelectorAll('.ks-block')].find((x) => x.querySelector('.ks-large')!.textContent === 'Ada')!;
    expect(ada$.querySelector('.ks-block-pill .sr-only')!.textContent).toBe('. ');
  });

  it('in French, said as “vous” to a grown-up and “toi” to a kid', async () => {
    await setLocale('fr');
    routes['/family'] = { people: [line('p_leo', { joinedWith: ['p_anne'] }), line('p_ida', { together: true })] };
    await show(anne);
    const by = Object.fromEntries(blocks().map((x) => [x.name, x]));
    expect(by['Léo']!.pills).toEqual(['Anniversaire commun avec vous']);
    expect(by['Ida']!.pills).toEqual(['Propose de fêter ensemble']);
    routes['/family'] = { people: [line('p_leo', { joinedWith: ['p_ada', 'p_ida'] })] };
    await show(ada);
    expect(blocks().find((x) => x.name === 'Léo')!.pills).toEqual(['Anniversaire commun avec toi et Ida']);
  });
});

describe('"You": one row, with a status (Family tab row 4)', () => {
  it('opens /you and says how much givers know, or that they are guessing', async () => {
    routes['/people/p_anne'] = page(anne, { profile: profile({ sizes: [{ label: 'Shoes', value: 'EU 38' }], likes: ['tea', 'kites', 'jazz'] }) });
    await show(anne);
    const row = document.querySelector<HTMLAnchorElement>('.ks-family-more a.row')!;
    expect(row.getAttribute('href')).toBe('/you');
    expect(row.querySelector('.row-title')!.textContent).toBe('About you');
    expect(row.querySelector('.row-sub')!.textContent).toBe('Sizes, likes and birthday');
    expect(row.querySelector('.ks-you-status')!.textContent).toBe('Shoes EU 38 · 3 likes');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_anne'] = page(anne);
    await show(anne);
    expect(document.querySelector('.ks-you-status')!.textContent).toBe('Nothing yet, so givers are guessing');
  });

  it('counts sizes when there are more than one, and the “please no”s', () => {
    expect(profileStatus(profile({ sizes: [{ label: 'Shoes', value: 'EU 38' }, { label: 'Shirt', value: 'M' }], likes: ['tea'], pleaseNo: ['socks', 'mugs'] }) as never))
      .toBe('2 sizes · 1 like · 2 to avoid');
  });

  it('a kid sees the people and “You”, never “Manage”', async () => {
    routes['/family'] = { people: [line('p_robin')] };
    await show(ada);
    expect([...document.querySelectorAll('.ks-family-more h2')].map((x) => x.textContent)).toEqual(['You']);
    expect(document.querySelector('.ks-family-more a.row')!.getAttribute('href')).toBe('/you');
    expect(blocks().length).toBe(4);
  });
});

describe('"About you" at /you (answer 2)', () => {
  it('is one step into Family: it pushes from Family and pops back, under the Family tab', () => {
    expect(parse('/you')).toEqual({ tab: 'you' });
    expect(place('/you')).toEqual({ section: 'family', depth: 1 });
    expect(move('/family', '/you')).toBe('push');
    expect(move('/you', '/family')).toBe('pop');
  });

  it('holds the birthday with whether the family reads the age, sizes and likes, the name, and a link to the list on Wishes', async () => {
    routes['/people/p_robin'] = page({ ...robin, birthday: '1986-03-12' }, { wishes: [{ id: 'w1', personId: 'p_robin', celebrationId: null, name: 'A kite', state: 'listed' }], profile: profile({ likes: ['tea'] }) });
    const text = await show(robin, h(You));
    expect(document.querySelector('h1')!.textContent).toBe('About you');
    // says what the page holds, not that givers read it all: names and (for a kid) making notes are not theirs to read
    expect(text).toContain('Your birthday, your sizes and likes, and your names.');
    expect(text).not.toMatch(/givers read/i);
    expect(document.querySelector('.ks-back')!.getAttribute('href')).toBe('/family');
    const titles = [...document.querySelectorAll('.ks-you h2')].map((x) => x.textContent);
    expect(titles).toEqual(['Your birthday', 'Sizes and likes', 'Names', 'Your wishes']);
    expect(text).toContain('12 March 1986');
    expect(text).toContain('The family sees the age you turn.');
    const list = document.querySelector<HTMLAnchorElement>('.ks-you a.row')!;
    expect(list.getAttribute('href')).toBe('/');
    expect(list.textContent).toContain('Your list is on Wishes');
    expect(list.textContent).toContain('1\u00a0wish');
    // no list here, so nothing of who is getting what, and no add row
    expect(document.querySelector('.ks-privacy')).toBeNull();
    expect(text).not.toContain('Add a wish');
    // the birthday changes here, in its sheet with the age switch
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.ks-you button')].find((b) => b.textContent === 'Change birthday')!.click(); });
    await wait(10);
    const sheet = document.querySelector('dialog[open]')!;
    expect(sheet.querySelector('h2')!.textContent).toBe('Your birthday');
    expect(sheet.querySelector('.ks-birthday')).not.toBeNull();
  });

  it('a hidden age says so; a kid reads who their parents are, in French with “tu”', async () => {
    routes['/people/p_robin'] = page({ ...robin, birthday: '1986-03-12', showAge: false });
    let text = await show(robin, h(You));
    expect(text).toContain('The family sees the day only. Only you see the year.');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await setLocale('fr');
    routes['/people/p_ada'] = page(ada);
    text = await show(ada, h(You));
    expect(document.querySelector('h1')!.textContent).toBe('À propos de toi');
    expect(text).toContain('Tes souhaits');
    expect(text).toContain('Ta liste est dans Souhaits');
    expect(text).toContain('Ton anniversaire, tes tailles et tes goûts, et tes noms.');
    expect([...document.querySelectorAll('.ks-you h2')].map((x) => x.textContent)).toContain('Parents');
    expect(text).not.toMatch(/(^|[^\p{L}])(vous|votre|vos)([^\p{L}]|$)/iu);
  });

  it('one’s own page asked for by id shows it too', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(robin, h(Person, { id: 'p_robin' }));
    expect(document.querySelector('h1')!.textContent).toBe('About you');
  });

  it('the app moves /family/{own id} to /you in its place, under the Family tab', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.replace(/^\/api/, '').split('?')[0]!;
      const body = path === '/auth/session' ? { mode: 'homerslab', signedIn: true, setupNeeded: false, person: robin }
        : path === '/household' ? household(robin) : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [] }
        : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : path.startsWith('/people/') ? page(robin) : {};
      return { status: 200, ok: true, type: 'basic', json: async () => body };
    });
    history.replaceState(null, '', '/');
    history.pushState(null, '', '/family/p_robin');
    const before = history.length;
    await act(async () => { root.render(h(App)); });
    await wait(60);
    expect(location.pathname).toBe('/you');
    expect(history.length).toBe(before);
    expect(document.querySelector('h1')!.textContent).toBe('About you');
    expect(document.querySelector('#main')!.classList.contains('is-plain')).toBe(true);
    expect(document.querySelector('.ks-bar')!.classList.contains('is-deep')).toBe(true);
    expect(document.querySelector('.ks-tabbar a[aria-current="page"]')!.getAttribute('href')).toBe('/family');
    history.replaceState(null, '', '/');
  });
});

describe('a pending "celebrate together" ask on the asker’s page ("What moves" row 4)', () => {
  it('is first on their page, with Yes, together', async () => {
    // Léo's birthday asks to be one with Anne's: seen from Léo's, Anne's side is `mine` and `id` is Léo's own
    const ask: SameDay = { mine: 'c_p_anne', id: 'c_p_leo', name: 'Léo’s birthday', date: '2027-01-06', ask: 'received', both: false, ours: ['p_anne'], theirs: ['p_leo'] };
    const leos = birthday(['p_leo'], 5, '2027-01-06', [ask]);
    routes['/celebrations'] = { upcoming: [leos, birthday(['p_anne'], 5, '2027-01-06')], past: [] };
    routes['/people/p_leo'] = page(leo, { keeps: false });
    await show(anne, h(Person, { id: 'p_leo' }));
    const body = document.querySelector('.ks-body')!;
    const card = body.querySelector('.ks-days-card')!;
    expect(body.firstElementChild).toBe(card);
    expect(card.querySelector('h2')!.textContent).toBe('Léo would like to celebrate together');
    await act(async () => { [...card.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Yes, together')!.click(); });
    await wait(20);
    expect(posts).toContain('POST /celebrations/c_p_anne/merge');
  });

  it('is not there once answered, nor for an ask the reader sent', async () => {
    const sent: SameDay = { mine: 'c_p_anne', id: 'c_p_leo', name: 'Léo’s birthday', date: '2027-01-06', ask: 'sent', both: false, ours: ['p_anne'], theirs: ['p_leo'] };
    routes['/celebrations'] = { upcoming: [birthday(['p_leo'], 5, '2027-01-06', [sent])], past: [] };
    routes['/people/p_leo'] = page(leo, { keeps: false });
    await show(anne, h(Person, { id: 'p_leo' }));
    expect(document.querySelector('.ks-days-card')).toBeNull();
  });
});
