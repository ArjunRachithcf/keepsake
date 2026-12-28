// @vitest-environment happy-dom
// Circles on screen (slice 4.2, ADR 0018): Family settings › Circles (a row per circle, a sheet that makes or changes
// one, the first-run home, who is in no circle); the chip row on Family for someone in two or more circles; a steward's
// row under "Manage"; "In: … · Change" on a person's page for admins; where parcels go on a person's page for a
// grown-up the server sends it to, with Copy, never for a kid; and the empty state of someone in no circle. The plan's
// e2e, here on the screens: a relative abroad sees four blocks and the note, a kid does not. Fictional names only.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household } from '../src/api';
import { AddingProvider } from '../src/adding';
import { circleLine, homeDraft, parcelFor, unplaced } from '../src/circles';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Family } from '../src/pages/Family';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { Person } from '../src/pages/Person';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').trim();

const HOME = 'ci_home';
const ABROAD = 'ci_abroad';
const NOTE = 'Anne Example, 1 Harbour Lane, Reykjavík';
const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', circles: string[], over: Record<string, unknown> = {}) =>
  ({ id, name, role, circles, livesIn: circles.includes(HOME) ? 'Reykjavík' : null, managers: [], signsIn: true, invite: null, birthday: null, setsBirthday: false,
    letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, opened: 'recently', ...over });
type P = ReturnType<typeof person>;
const anne = person('p_anne', 'Anne', 'admin', [HOME, ABROAD]);
const robin = person('p_robin', 'Robin', 'adult', [HOME, ABROAD]);
const ada = person('p_ada', 'Ada', 'kid', [HOME, ABROAD], { managers: ['p_anne', 'p_robin'], signsIn: false });
const mia = person('p_mia', 'Mia', 'adult', [ABROAD]);
const leo = person('p_leo', 'Léo', 'adult', [ABROAD]);
const uma = person('p_uma', 'Uma', 'adult', []);
const member = (personId: string, steward = false) => ({ personId, steward });
const home = { id: HOME, name: 'Home', kind: 'home', autoJoin: false, place: 'Reykjavík', members: [member('p_anne'), member('p_robin'), member('p_ada')], canChange: true, canSetMembers: true };
const abroad = { id: ABROAD, name: 'Relatives abroad', kind: 'kin', autoJoin: false, place: null, members: [member('p_anne'), member('p_robin'), member('p_ada'), member('p_mia', true), member('p_leo')], canChange: true, canSetMembers: true };
const parcel = { circle: HOME, place: 'Reykjavík', note: NOTE, people: ['p_anne', 'p_robin', 'p_ada'] };
const household = (me: P, people: P[], over: Record<string, unknown> = {}) =>
  ({ me, people, currency: 'CHF', amounts: 0, addFromLink: false, mode: 'homerslab', timeZone: 'UTC', placeName: null, edgeName: 'Home', circles: [home, abroad], parcels: [], converts: [], ...over }) as unknown as Household;
/** Mia, a relative abroad: the server sends her the people she sees, her one circle, and where the home's parcels go. */
const asMia = () => household(mia, [anne, robin, ada, mia, leo], { circles: [{ ...abroad, canChange: false }], parcels: [parcel] });

let root: Root;
let calls: { method: string; path: string; body: unknown }[];
let routes: Record<string, unknown>;
let reloads: number;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls = []; reloads = 0;
  routes = {};
  localStorage.clear();
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, path, body: init?.body ? JSON.parse(init.body) : null });
    const body = path in routes ? routes[path]
      : method === 'POST' && path === '/circles' ? { ...abroad, id: 'ci_new', members: [] }
      : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [] } : path === '/links' ? { links: [] }
      : path === '/notices' ? { notices: [], unread: 0 } : path.startsWith('/people/') ? { wishes: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (hh: Household, el: ReactElement) => {
  setReader({ kid: hh.me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => { reloads++; } } }, h(AddingProvider, null, h(ConfirmHost, null, el)))));
  await wait(30);
  return plain(document.body.textContent);
};
const press = async (label: string, within: ParentNode = document) => {
  const b = [...within.querySelectorAll('button')].find((x) => plain(x.textContent) === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`no button ${label}: ${[...within.querySelectorAll('button')].map((x) => plain(x.textContent)).join(' | ')}`);
  await act(async () => { b.click(); });
  await wait(20);
};
const openCircle = async (id: string) => {
  await act(async () => { document.querySelector<HTMLButtonElement>(`.ks-circles > li[data-circle="${id}"] button`)!.click(); });
  await wait(20);
};
const dialog = () => document.querySelector('dialog[open]') ?? document.querySelector('dialog')!;
const checks = (within: ParentNode) => [...within.querySelectorAll('.ks-check')].map((c) => ({ label: plain(c.querySelector('label')?.textContent), on: c.querySelector('input')!.checked }));
const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
};

describe('the helpers', () => {
  it('say what a circle is in one line, who is in no circle, and whose home a parcel is for', () => {
    const hh = household(anne, [anne, robin, ada, mia, leo, uma]);
    expect(circleLine(home as never, hh)).toBe('Home · Reykjavík · 3 people');
    expect(circleLine({ ...abroad, autoJoin: true } as never, hh)).toBe('Circle · 5 people · New people join · Kept by Mia');
    expect(circleLine({ ...abroad, members: [] } as never, hh)).toBe('Circle · Nobody yet');
    // an admin sees everyone, so is never "in no circle" to anyone; someone whose answer lists no circles is left alone
    expect(unplaced(household(anne, [{ ...anne, circles: [] }, robin, uma]))).toEqual([uma]);
    expect(unplaced({ people: [uma], circles: undefined } as never)).toEqual([]);
    expect(parcelFor('p_ada', asMia())?.note).toBe(NOTE);
    expect(parcelFor('p_leo', asMia())).toBeUndefined();
    // the first-run home: the admin and the kids they are a parent of, at the household's place
    expect(homeDraft(household(anne, [anne, robin, ada], { placeName: 'Reykjavík' }))).toEqual({ name: 'Home', kind: 'home', place: 'Reykjavík', note: '', autoJoin: false,
      members: [member('p_anne'), member('p_ada')] });
  });
});

describe('Family settings › Circles', () => {
  it('lists each circle with what it is, offers a new one, and names who is in no circle, on their row too', async () => {
    const text = await show(household(anne, [anne, robin, ada, mia, leo, uma]), h(HouseholdPage));
    const rows = [...document.querySelectorAll('.ks-circles > li[data-circle]')].map((li) => [plain(li.querySelector('.row-title')?.textContent), plain(li.querySelector('.row-sub')?.textContent)]);
    expect(rows).toEqual([['Home', 'Home · Reykjavík · 3 people'], ['Relatives abroad', 'Circle · 5 people · Kept by Mia']]);
    expect(text).toContain('New circle');
    expect(plain(document.querySelector('.ks-unplaced')?.textContent)).toBe('In no circle: Uma. Until you place them, they see only themselves.');
    const umaRow = document.querySelector('.ks-people > li[data-row="p_uma"]')!;
    expect(plain(umaRow.textContent)).toContain('In no circle, so Uma sees only themselves');
    expect(plain(document.querySelector('.ks-people > li[data-row="p_mia"]')!.textContent)).not.toContain('In no circle');
    // a home exists: no first-run offer
    expect(text).not.toContain('Make a home for the people who live with you?');
  });

  it('offers once to make a home for the people who live with the admin, filled in; "Not now" puts it off on this device', async () => {
    const hh = household(anne, [anne, robin, ada, mia], { circles: [abroad], placeName: 'Reykjavík' });
    let text = await show(hh, h(HouseholdPage));
    expect(text).toContain('Make a home for the people who live with you?');
    await press('Make a home');
    const d = dialog();
    expect((d.querySelector('input.input') as HTMLInputElement).value).toBe('Home');
    expect([...d.querySelectorAll<HTMLInputElement>('input[type=radio]')].map((r) => r.checked)).toEqual([true, false]);
    expect((d.querySelectorAll('input.input')[1] as HTMLInputElement).value).toBe('Reykjavík');
    expect(checks(d.querySelectorAll('.ks-circle-people')[0]!).filter((c) => c.on).map((c) => c.label)).toEqual(['Anne (you)', 'Ada']);
    await press('Make the circle', d);
    expect(calls.map((c) => [c.method, c.path])).toEqual([['POST', '/circles'], ['PUT', '/circles/ci_new/members']]);
    expect(calls[0]!.body).toEqual({ name: 'Home', kind: 'home', autoJoin: false, place: 'Reykjavík', parcelNote: null });
    expect(calls[1]!.body).toEqual({ members: [member('p_anne'), member('p_ada')] });
    expect(reloads).toBeGreaterThan(0);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(hh, h(HouseholdPage));
    await press('Not now');
    expect(plain(document.body.textContent)).not.toContain('Make a home for the people who live with you?');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(hh, h(HouseholdPage));
    expect(text).not.toContain('Make a home for the people who live with you?');
  });

  it('changes a circle with only what changed, and a note the admin reads is filled in', async () => {
    // Anne shares a circle with the home's people, so the household sends her its note
    await show(household(anne, [anne, robin, ada, mia, leo], { parcels: [parcel] }), h(HouseholdPage));
    await openCircle(HOME);
    const d = dialog();
    const note = d.querySelector('textarea')!;
    expect(note.value).toBe(NOTE);
    expect(plain(d.textContent)).not.toContain('you don’t read its note');
    await type(d.querySelectorAll<HTMLInputElement>('input.input')[1]!, 'Akureyri');
    await press('Save', d);
    expect(calls).toEqual([{ method: 'PATCH', path: `/circles/${HOME}`, body: { place: 'Akureyri' } }]);
  });

  it('a home whose note the admin may not read says so, and sends a note only when one is typed', async () => {
    // an admin in no circle with anyone of the home reads no note (being an admin is not enough)
    const lone = { ...anne, circles: [] };
    const far = { ...home, members: [member('p_robin'), member('p_ada')] };
    await show(household(lone, [lone, robin, ada], { circles: [far, { ...abroad, members: [member('p_mia')] }] }), h(HouseholdPage));
    await openCircle(HOME);
    let d = dialog();
    expect(plain(d.textContent)).toContain('You share no circle with anyone of this home, so you don’t read its note');
    await type(d.querySelector<HTMLInputElement>('input.input')!, 'Our home');
    await press('Save', d);
    expect(calls).toEqual([{ method: 'PATCH', path: `/circles/${HOME}`, body: { name: 'Our home' } }]);
    calls = [];
    await openCircle(HOME);
    d = dialog();
    await type(d.querySelector('textarea')!, 'Post office box 7');
    await press('Save', d);
    expect(calls).toEqual([{ method: 'PATCH', path: `/circles/${HOME}`, body: { parcelNote: 'Post office box 7' } }]);
  });

  it('sets who is in a circle and who keeps it; a home made a circle first loses its place, then takes its people', async () => {
    await show(household(anne, [anne, robin, ada, mia, leo]), h(HouseholdPage));
    await openCircle(ABROAD);
    let d = dialog();
    const [who, keep] = [...d.querySelectorAll('.ks-circle-people')];
    // kids can be in a circle but never keep one
    expect(checks(keep!).map((c) => c.label)).toEqual(['Anne (you)', 'Robin', 'Mia', 'Léo']);
    await act(async () => { [...who!.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Léo')!.querySelector('input')!.click(); });
    await press('Save', d);
    expect(calls).toEqual([{ method: 'PUT', path: `/circles/${ABROAD}/members`, body: { members: [member('p_anne'), member('p_robin'), member('p_ada'), member('p_mia', true)] } }]);
    calls = [];
    await openCircle(HOME);
    d = dialog();
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click(); });
    expect(d.querySelector('textarea')).toBeNull();
    await act(async () => { [...d.querySelectorAll('.ks-circle-people')[0]!.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Mia')!.querySelector('input')!.click(); });
    await press('Save', d);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ['PATCH', `/circles/${HOME}`, { kind: 'kin' }],
      ['PUT', `/circles/${HOME}/members`, { members: [member('p_anne'), member('p_robin'), member('p_ada'), member('p_mia')] }],
    ]);
  });

  it('removes a circle once asked, saying its people stay', async () => {
    await show(household(anne, [anne, robin, ada, mia, leo]), h(HouseholdPage));
    await openCircle(ABROAD);
    await press('Remove this circle', dialog());
    expect(plain(document.body.textContent)).toContain('Its people stay in Keepsake and in their other circles.');
    await press('Remove');
    expect(calls).toEqual([{ method: 'DELETE', path: `/circles/${ABROAD}`, body: null }]);
  });

  it('reads in French', async () => {
    await setLocale('fr');
    const text = await show(household(anne, [anne, robin, ada, mia, leo, uma]), h(HouseholdPage));
    expect(text).toContain('Cercles');
    expect(text).toContain('Foyer · Reykjavík · 3 personnes');
    expect(text).toContain('Dans aucun cercle : Uma. Tant que vous ne la placez pas, cette personne ne voit qu’elle-même.');
  });
});

describe('Family', () => {
  it('a relative abroad sees four blocks and no chip row with one circle; where parcels go is on the home\'s people\'s pages', async () => {
    await show(asMia(), h(Family));
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(4);
    expect(document.querySelector('.ks-chips')).toBeNull();
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_ada'] = { person: ada, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null };
    const text = await show(asMia(), h(Person, { id: 'p_ada' }));
    expect(text).toContain('Where parcels go');
    expect(text).toContain(NOTE);
    expect(text).toContain('For posting a gift to Ada. Only grown-ups who share a circle with someone of Ada’s home read this, never kids or guests.');
    // no circles group for someone who is no admin
    expect(text).not.toContain('In: ');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_leo'] = { person: leo, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null };
    expect(await show(asMia(), h(Person, { id: 'p_leo' }))).not.toContain('Where parcels go');
  });

  it('a kid reads no parcel note, even one sent by mistake', async () => {
    routes['/people/p_robin'] = { person: robin, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null };
    const text = await show(household(ada, [anne, robin, ada], { circles: [home], parcels: [parcel] }), h(Person, { id: 'p_robin' }));
    expect(text).not.toContain(NOTE);
    expect(text).not.toContain('Where parcels go');
  });

  it('in two or more circles, a chip row shows one circle at a time, the next of those shown the biggest', async () => {
    await show(household(anne, [anne, robin, ada, mia, leo]), h(Family));
    expect([...document.querySelectorAll('.ks-chips .chip')].map((c) => plain(c.textContent))).toEqual(['All', 'Home', 'Relatives abroad']);
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(4);
    await press('Home');
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(2);
    expect(document.querySelector('.ks-blocks.is-people')!.getAttribute('aria-label')).toBe('The family: Home');
    expect(document.querySelector('.ks-blocks.is-people .ks-block')!.className).toContain('is-size-0');
    await press('All');
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(4);
  });

  it('someone in no circle is told why they see only themselves', async () => {
    const text = await show(household(uma, [uma], { circles: [] }), h(Family));
    expect(text).toContain('You’re in no circle yet, so you see only yourself here. An admin places people in circles.');
    expect(text).not.toContain('Nobody else is here yet.');
  });

  it('a steward who is no admin changes who is in their circle from "Manage", and only that', async () => {
    const steward = { ...abroad, canChange: false, canSetMembers: true };
    await show(household(mia, [anne, robin, ada, mia, leo], { circles: [steward] }), h(Family));
    expect(plain(document.body.textContent)).toContain('Who is in “Relatives abroad”');
    await press('Who is in “Relatives abroad”You keep this circle. 5 people in it.');
    const d = dialog();
    expect(d.querySelector('input.input')).toBeNull();
    expect(d.querySelectorAll('.ks-circle-people')).toHaveLength(1);
    expect(plain(d.textContent)).not.toContain('Remove this circle');
    await act(async () => { [...d.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Léo')!.querySelector('input')!.click(); });
    await press('Save', d);
    // the stewards go back as they were
    expect(calls).toEqual([{ method: 'PUT', path: `/circles/${ABROAD}/members`, body: { members: [member('p_anne'), member('p_robin'), member('p_ada'), member('p_mia', true)] } }]);
  });
});

describe('a person\'s circles, for admins', () => {
  const pageOf = (p: P) => ({ person: p, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null });
  it('reads "In: Home, Relatives abroad" with Change, which ticks circles one at a time', async () => {
    routes['/people/p_robin'] = pageOf(robin);
    const text = await show(household(anne, [anne, robin, ada, mia, leo]), h(Person, { id: 'p_robin' }));
    expect(text).toContain('In: Home and Relatives abroad');
    await press('Change Robin’s circles');
    const d = dialog();
    expect(checks(d)).toEqual([{ label: 'Home (home)', on: true }, { label: 'Relatives abroad', on: true }]);
    await act(async () => { d.querySelectorAll<HTMLInputElement>('.ks-check input')[1]!.click(); });
    await wait(20);
    expect(calls).toEqual([{ method: 'PUT', path: `/circles/${ABROAD}/members`, body: { members: [member('p_anne'), member('p_ada'), member('p_mia', true), member('p_leo')] } }]);
  });

  it('says when someone is in no circle; nobody but an admin sees the group', async () => {
    routes['/people/p_uma'] = pageOf(uma);
    expect(await show(household(anne, [anne, uma]), h(Person, { id: 'p_uma' }))).toContain('In no circle yet');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_robin'] = pageOf(robin);
    expect(await show(household(leo, [anne, robin, leo]), h(Person, { id: 'p_robin' }))).not.toContain('Change Robin’s circles');
  });
});
