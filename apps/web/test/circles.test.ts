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
/** Requests the server refuses, as "METHOD /path": a status and a refusal code. */
let refused: Record<string, [number, string]>;
let made: number;
let reloads: number;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls = []; reloads = 0;
  routes = {}; refused = {}; made = 0;
  localStorage.clear();
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, path, body: init?.body ? JSON.parse(init.body) : null });
    const no = refused[`${method} ${path}`];
    if (no) return { status: no[0], ok: false, type: 'basic', json: async () => ({ error: no[1], code: no[1] }) };
    // each circle made gets an id of its own, so a second one would show
    const body = path in routes ? routes[path]
      : method === 'POST' && path === '/circles' ? { ...abroad, id: made++ ? `ci_new${made}` : 'ci_new', members: [] }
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

  it('a home takes nobody who lives in another: said before anything is sent, for a new home or a circle made one', async () => {
    await show(household(anne, [anne, robin, ada, mia, leo]), h(HouseholdPage));
    await press('New circle');
    let d = dialog();
    await type(d.querySelector<HTMLInputElement>('input.input')!, 'Second home');
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click(); });
    await act(async () => { [...d.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Robin')!.querySelector('input')!.click(); });
    await press('Make the circle', d);
    expect(calls).toEqual([]);
    expect(plain(d.querySelector('.notice-error')?.textContent)).toBe('Robin already lives in another home. A person lives in one home: take them out of it first.');
    // Relatives abroad holds the home's people: made a home, it is refused before its people are set (no half save)
    await act(async () => { d.querySelector<HTMLButtonElement>('.sheet-close')!.click(); }); await wait(20);
    await openCircle(ABROAD);
    d = dialog();
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click(); });
    await press('Save', d);
    expect(calls).toEqual([]);
    expect(plain(d.querySelector('.notice-error')?.textContent)).toBe('Anne, Robin and Ada already live in another home. A person lives in one home: take them out of it first.');
  });

  it('a new circle whose people are refused goes again, so Save once more makes one circle, not two', async () => {
    // someone placed in another home meanwhile: the sheet could not know, the server refuses
    refused['PUT /circles/ci_new/members'] = [409, 'circle_one_home'];
    await show(household(anne, [anne, robin, ada, mia, leo], { circles: [abroad] }), h(HouseholdPage));
    await press('New circle');
    const d = dialog();
    await type(d.querySelector<HTMLInputElement>('input.input')!, 'Second home');
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click(); });
    await act(async () => { [...d.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Mia')!.querySelector('input')!.click(); });
    await press('Make the circle', d);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /circles', 'PUT /circles/ci_new/members', 'DELETE /circles/ci_new']);
    expect(plain(d.querySelector('.notice-error')?.textContent)).toBe('Someone here already lives in another home. A person lives in one home.');
    calls = [];
    await press('Make the circle', d);
    // the second try makes ci_new2, and its people go in: one circle in all
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /circles', 'PUT /circles/ci_new2/members']);
  });

  it('a circle made a home whose kind is refused after its people were set gets its people back', async () => {
    const pair = { ...abroad, members: [member('p_mia'), member('p_leo')] };
    refused[`PATCH /circles/${ABROAD}`] = [409, 'circle_one_home'];
    await show(household(anne, [anne, robin, ada, mia, leo, uma], { circles: [home, pair] }), h(HouseholdPage));
    await openCircle(ABROAD);
    const d = dialog();
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click(); });
    await act(async () => { [...d.querySelectorAll('.ks-circle-people')[0]!.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === 'Uma')!.querySelector('input')!.click(); });
    await press('Save', d);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ['PUT', `/circles/${ABROAD}/members`, { members: [member('p_mia'), member('p_leo'), member('p_uma')] }],
      ['PATCH', `/circles/${ABROAD}`, { kind: 'home' }],
      ['PUT', `/circles/${ABROAD}/members`, { members: [member('p_mia'), member('p_leo')] }],
    ]);
    expect(d.querySelector('.notice-error')).not.toBeNull();
  });

  it('a home made a circle, or removed, says its place and where parcels go go with it', async () => {
    await show(household(anne, [anne, robin, ada, mia, leo], { parcels: [parcel] }), h(HouseholdPage));
    await openCircle(HOME);
    const d = dialog();
    expect(plain(d.textContent)).not.toContain('saving removes them');
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[1]!.click(); });
    expect(plain(d.textContent)).toContain('A circle that is not a home keeps no place and no “Where parcels go”: saving removes them.');
    await act(async () => { d.querySelectorAll<HTMLInputElement>('input[type=radio]')[0]!.click(); });
    await press('Remove this circle', d);
    expect(plain(document.body.textContent)).toContain('Its place and where parcels go are removed with it.');
    await press('Keep it');
    await act(async () => { d.querySelector<HTMLButtonElement>('.sheet-close')!.click(); }); await wait(20);
    await openCircle(ABROAD);
    await press('Remove this circle', dialog());
    expect(plain(document.body.textContent)).not.toContain('Its place and where parcels go are removed with it.');
  });

  it('the first-run offer and the people in no circle are plain notices, and "Not now" is this admin\'s own', async () => {
    const hh = household(anne, [anne, robin, ada, mia, uma], { circles: [abroad] });
    await show(hh, h(HouseholdPage));
    expect(document.querySelector('.ks-home-offer')!.getAttribute('role')).toBeNull();
    expect(document.querySelector('.ks-unplaced')!.getAttribute('role')).toBeNull();
    await press('Not now');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    // another admin on the same device is still offered it
    const robinAdmin = { ...robin, role: 'admin' as const };
    expect(await show(household(robinAdmin, [anne, robinAdmin, ada, mia, uma], { circles: [abroad] }), h(HouseholdPage))).toContain('Make a home for the people who live with you?');
  });

  it('someone in no circle who is a kid\'s parent sees only themselves and that kid, and the admin is told so', async () => {
    const kit = person('p_kit', 'Kit', 'kid', [], { managers: ['p_uma'], signsIn: false });
    await show(household(anne, [anne, uma, kit, leo], { circles: [{ ...abroad, members: [member('p_anne'), member('p_leo')] }] }), h(HouseholdPage));
    expect(plain(document.querySelector('.ks-people > li[data-row="p_uma"]')!.textContent)).toContain('In no circle, so Uma sees only themselves and the kids they look after');
    expect(plain(document.querySelector('.ks-unplaced')?.textContent)).toBe('In no circle: Uma and Kit. Until you place them, they see only themselves and the kids they look after.');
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

  it('a parcel note keeps its line breaks and blank lines as typed', async () => {
    const note = 'Anne Example\n1 Harbour Lane\n\nReykjavík';
    routes['/people/p_ada'] = { person: ada, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null };
    await show(household(mia, [anne, robin, ada, mia, leo], { circles: [{ ...abroad, canChange: false }], parcels: [{ ...parcel, note }] }), h(Person, { id: 'p_ada' }));
    const el = document.querySelector('.ks-parcel-note')!;
    expect(el.textContent).toBe(note);
    expect(el.children).toHaveLength(0);
  });

  it('a kid reads no parcel note, even one sent by mistake', async () => {
    routes['/people/p_robin'] = { person: robin, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null };
    const text = await show(household(ada, [anne, robin, ada], { circles: [home], parcels: [parcel] }), h(Person, { id: 'p_robin' }));
    expect(text).not.toContain(NOTE);
    expect(text).not.toContain('Where parcels go');
  });

  it('in two or more circles, a chip row shows one circle at a time, the next of those shown the biggest', async () => {
    // Mia's birthday is next of everyone's, Ada's next of Home's (slice 4.8: sizes follow the days, ties by date)
    const day = (id: string, days: number) => ({ id: `c_${id}`, name: 'A birthday', autoName: true, date: '2027-01-01', nextDate: `2027-01-${String(days).padStart(2, '0')}`,
      ownDate: `2027-01-${String(days).padStart(2, '0')}`, daysUntil: days, upcoming: true, recurrence: 'yearly', birthdays: [{ personId: id, turns: null }], sameDay: [], people: [id],
      plans: [], toApprove: 0, draw: null });
    routes['/celebrations'] = { upcoming: [day('p_mia', 3), day('p_ada', 9), day('p_robin', 20)], past: [] };
    await show(household(anne, [anne, robin, ada, mia, leo]), h(Family));
    expect(document.querySelector('.ks-blocks.is-people .ks-block.is-size-0 .ks-large')!.textContent).toBe('Mia');
    expect([...document.querySelectorAll('.ks-chips .chip')].map((c) => plain(c.textContent))).toEqual(['All', 'Home', 'Relatives abroad']);
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(4);
    await press('Home');
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(2);
    expect(document.querySelector('.ks-blocks.is-people')!.getAttribute('aria-label')).toBe('The family: Home');
    expect(document.querySelector('.ks-blocks.is-people .ks-block')!.className).toContain('is-size-0');
    expect(document.querySelector('.ks-blocks.is-people .ks-block .ks-large')!.textContent).toBe('Ada');
    await press('All');
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(4);
  });

  it('someone in no circle is told why they see only themselves', async () => {
    const text = await show(household(uma, [uma], { circles: [] }), h(Family));
    expect(text).toContain('You’re in no circle yet, so you see only yourself here. An admin places people in circles.');
    expect(text).not.toContain('Nobody else is here yet.');
  });

  it('someone in no circle who keeps a kid is told they see that kid too, not "only yourself"', async () => {
    const kit = person('p_kit', 'Kit', 'kid', [], { managers: ['p_uma'], signsIn: false });
    const text = await show(household(uma, [uma, kit], { circles: [] }), h(Family));
    expect(text).toContain('You’re in no circle yet, so you see only yourself and the kids you look after here. An admin places people in circles.');
    expect(document.querySelectorAll('.ks-blocks.is-people .ks-block')).toHaveLength(1);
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
    // the stewards, herself included, stay: their ticks are fixed, and the hint says why
    const tickOf = (name: string) => [...d.querySelectorAll('.ks-check')].find((c) => plain(c.textContent) === name)!.querySelector('input')!;
    expect(tickOf('Mia (you)').disabled).toBe(true);
    expect(tickOf('Léo').disabled).toBe(false);
    expect(plain(d.textContent)).toContain('Those who keep it stay in it: an admin changes who keeps it.');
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
