// @vitest-environment happy-dom
// "Add someone", parents and "What {name} sees" (slice 4.4): the chooser (a child; a grown-up who signs in, standalone
// with their one-time link, under HomersLab through the edge's invitation, or a reason and whom to ask), under "Manage"
// and the plus on Family and on Family settings; "lives in" on Family settings; and, on someone's page for an admin,
// whom they see and the language, time zone and currency they read Keepsake in. Fictional names only.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household } from '../src/api';
import { AddingProvider, PlusButton, useAdding } from '../src/adding';
import { seenByPerson } from '../src/circles';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Family } from '../src/pages/Family';
import { HouseholdPage, personSummary } from '../src/pages/HouseholdPage';
import { Person } from '../src/pages/Person';
import { grownUpWay } from '../src/someone';
import { ConfirmHost } from '../src/ui';
import { all } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').trim();

const HOME = 'ci_home';
const ABROAD = 'ci_abroad';
const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', circles: string[], over: Record<string, unknown> = {}) =>
  ({ id, name, role, circles, livesIn: circles.includes(HOME) ? 'Reykjavík' : null, managers: [], signsIn: true, invite: null, birthday: null, setsBirthday: false,
    letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, ...over });
type P = ReturnType<typeof person>;
const anne = person('p_anne', 'Anne', 'admin', [HOME, ABROAD], { language: 'en', timeZone: null, currency: null });
const robin = person('p_robin', 'Robin', 'adult', [HOME], { language: null, timeZone: null, currency: null });
const ada = person('p_ada', 'Ada', 'kid', [HOME], { managers: ['p_anne', 'p_robin'], signsIn: false, language: null, timeZone: null, currency: null });
const mia = person('p_mia', 'Mia', 'adult', [ABROAD], { language: 'fr', timeZone: 'Asia/Tokyo', currency: 'JPY' });
const leo = person('p_leo', 'Léo', 'adult', [ABROAD], { language: null, timeZone: null, currency: null });
const uma = person('p_uma', 'Uma', 'adult', [], { language: null, timeZone: null, currency: null });
const tom = person('p_tom', 'Tom', 'kid', [], { managers: ['p_uma'], signsIn: false, language: null, timeZone: null, currency: null });
const everyone = [anne, robin, ada, mia, leo, uma, tom];
const member = (personId: string) => ({ personId, steward: false });
const home = { id: HOME, name: 'Home', kind: 'home', autoJoin: false, place: 'Reykjavík', members: ['p_anne', 'p_robin', 'p_ada'].map(member), canChange: true, canSetMembers: true };
const abroad = { id: ABROAD, name: 'Relatives abroad', kind: 'kin', autoJoin: false, place: null, members: ['p_anne', 'p_mia', 'p_leo'].map(member), canChange: true, canSetMembers: true };
const household = (me: P, people: P[] = everyone, over: Record<string, unknown> = {}) =>
  ({ me, people, currency: 'CHF', amounts: 0, addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', placeName: null, edgeName: null, inviteUrl: null,
    circles: [home, abroad], parcels: [], converts: [], ...over }) as unknown as Household;

let root: Root;
let calls: { method: string; path: string; body: unknown }[];
let routes: Record<string, unknown>;
let refusals: Record<string, [number, string][]>;
let reloads: number;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls = []; routes = {}; refusals = {}; reloads = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, path, body: init?.body ? JSON.parse(init.body) : null });
    const no = refusals[`${method} ${path}`]?.shift();
    if (no) return { status: no[0], ok: false, type: 'basic', json: async () => ({ error: no[1], code: no[1] }) };
    const body = path in routes ? routes[path]
      : method === 'POST' && path === '/people' ? person('p_new', (JSON.parse(init!.body!) as { name: string }).name, 'adult', [])
      : method === 'POST' && path === '/people/p_new/invites' ? { url: 'http://localhost/enrol#token', createdAt: '2026-11-26T10:00:00Z', expiresAt: '2026-12-03T10:00:00Z' }
      : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [] } : path === '/links' ? { links: [] }
      : path === '/notices' ? { notices: [], unread: 0 } : path.startsWith('/people/') ? { wishes: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });

/** The shell's plus, as the bar draws it. */
function Plus() { return h(PlusButton, { plus: useAdding().plus }); }
const show = async (hh: Household, el: ReactElement) => {
  setReader({ kid: hh.me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => { reloads++; } } }, h(ConfirmHost, null, h(AddingProvider, null, h(Plus), el)))));
  await wait(30);
  return plain(document.body.textContent);
};
// a closing sheet stays in the page while it leaves (ui.tsx), so a sheet counts as open while it is shown
const openSheets = () => [...document.querySelectorAll('dialog[open]')].filter((d) => d.querySelector('.sheet:not(.is-leaving)')).map((d) => d.querySelector('h2')?.textContent);
const settle = () => wait(450);
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); await wait(10); };
const chooser = () => document.querySelector('.ks-someone');
const choices = () => [...chooser()?.children ?? []].map((c) => ({ tag: c.tagName, title: c.querySelector('b')?.textContent, sub: plain(c.querySelector('span')?.textContent?.slice(c.querySelector('b')?.textContent?.length ?? 0)) }));
const openFromManage = async () => click([...document.querySelectorAll('.ks-family-more button.row')].find((b) => b.textContent?.includes('Add someone')));
const type = (el: HTMLInputElement, v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });

describe('the chooser', () => {
  it('offers a child to every grown-up, and to a standalone admin a grown-up with their link', async () => {
    await show(household(anne), h(Family));
    await openFromManage();
    expect(openSheets()).toEqual(['Add someone']);
    expect(choices()).toEqual([
      { tag: 'BUTTON', title: 'A child', sub: 'Only their parent or legal guardian adds them. Signing in can wait.' },
      { tag: 'BUTTON', title: 'A grown-up who signs in', sub: 'You get a one-time link to send them, to set up their passkey.' },
      { tag: 'BUTTON', title: 'Someone without an account', sub: 'An older relative, say. You keep their list and birthday for them.' },
    ]);
  });

  it('to a grown-up who is no admin, says only admins add grown-ups and whom to ask; a child is still theirs to add', async () => {
    await show(household(robin), h(Family));
    await openFromManage();
    expect(choices()).toEqual([
      { tag: 'BUTTON', title: 'A child', sub: 'Only their parent or legal guardian adds them. Signing in can wait.' },
      { tag: 'DIV', title: 'A grown-up who signs in', sub: 'Only admins add grown-ups. Ask Anne.' },
      { tag: 'BUTTON', title: 'Someone without an account', sub: 'An older relative, say. You keep their list and birthday for them.' },
    ]);
    expect(chooser()!.querySelector('.is-off button, .is-off a')).toBeNull();
  });

  it('a choice without a press does not look like one: no key\'s fill, a hairline, the reason muted', () => {
    const off = all.filter((r) => !r.at.length && r.sel === '.ks-ask .is-off').map((r) => r.body).join(';');
    expect(off).toMatch(/background:\s*none/);
    expect(off).toMatch(/border:\s*1px solid var\(--k-rule\)/);
    expect(off).toMatch(/color:\s*var\(--k-mute\)/);
    // the same size as the pressable choices: the hairline comes out of the padding
    expect(off).toMatch(/padding:\s*13px 15px/);
    expect(all.find((r) => r.sel === '.ks-ask .is-off b')?.body).toMatch(/color:\s*var\(--k-ink\)/);
  });

  it('under HomersLab: the edge\'s invitation in a new tab for an admin, in their language; else why, naming the edge', async () => {
    const url = 'https://auth.home.example/if/flow/family-invite/';
    await show(household(anne, everyone, { mode: 'homerslab', edgeName: 'Hearth', inviteUrl: url }), h(Family));
    await openFromManage();
    const a = chooser()!.querySelector('a')!;
    expect(a.getAttribute('href')).toBe(`${url}?locale=en`);
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
    // a kid added in Keepsake never signs in under HomersLab, so the child's choice does not promise it
    expect(choices()[0]).toEqual({ tag: 'BUTTON', title: 'A child', sub: 'Only their parent or legal guardian adds them.' });
    expect(choices()[1]).toEqual({ tag: 'A', title: 'A grown-up who signs in', sub: 'In Hearth, in a new tab. They appear here once they open Keepsake.' });
    // choosing it leaves the chooser: the invitation goes on in the other tab (the test's page goes nowhere)
    a.addEventListener('click', (e) => e.preventDefault());
    await click(a);
    await settle();
    expect(openSheets()).toEqual([]);
    expect(grownUpWay({ mode: 'homerslab', edgeName: 'Hearth', inviteUrl: null, me: anne, people: everyone })).toEqual({ why: 'Grown-ups appear here once they sign in with Hearth.' });
    expect(grownUpWay({ mode: 'homerslab', edgeName: null, inviteUrl: null, me: robin, people: everyone })).toEqual({ why: 'Grown-ups join the family with Homeward, invited by an admin. Ask Anne.' });
    // nobody to name: no "Ask" at all
    expect(grownUpWay({ mode: 'standalone', me: robin, people: [robin] })).toEqual({ why: 'Only admins add grown-ups.' });
    expect(grownUpWay({ mode: 'standalone', me: robin, people: [anne, robin, { ...leo, role: 'admin' }] })).toEqual({ why: 'Only admins add grown-ups. Ask Anne or Léo.' });
  });

  it('a child opens the add-child form; a new child lands on their page', async () => {
    routes['/children'] = { ...ada, id: 'p_nora', name: 'Nora' };
    await show(household(robin), h(Family));
    await openFromManage();
    await click(chooser()!.querySelector('button.is-child'));
    await settle();
    expect(openSheets()).toEqual(['Add a child']);
  });

  it('in French', async () => {
    await setLocale('fr');
    await show(household(robin), h(Family));
    await click([...document.querySelectorAll('.ks-family-more button.row')][0]);
    expect(openSheets()).toEqual(['Ajouter quelqu’un']);
    expect(choices().map((c) => [c.title, c.sub])).toEqual([
      ['Un enfant', 'Seul un de ses parents ou représentants légaux l’ajoute. La connexion peut attendre.'],
      ['Un adulte qui se connecte', 'Seuls les admins ajoutent des adultes. Demandez à Anne.'],
      ['Quelqu’un sans compte', 'Un parent âgé, par exemple. Vous tenez sa liste et son anniversaire à sa place.'],
    ]);
  });

  it('in French under HomersLab, the child\'s choice says nothing of signing in and grown-ups join the family', async () => {
    await setLocale('fr');
    await show(household(robin, everyone, { mode: 'homerslab', edgeName: 'Hearth' }), h(Family));
    await click([...document.querySelectorAll('.ks-family-more button.row')][0]);
    expect(choices().map((c) => [c.title, c.sub])).toEqual([
      ['Un enfant', 'Seul un de ses parents ou représentants légaux l’ajoute.'],
      ['Un adulte qui se connecte', 'Les adultes rejoignent la famille avec Hearth, invités par un admin. Demandez à Anne.'],
      ['Quelqu’un sans compte', 'Un parent âgé, par exemple. Vous tenez sa liste et son anniversaire à sa place.'],
    ]);
  });
});

describe('under the plus on Family', () => {
  const askSheet = () => [...document.querySelectorAll('dialog[open] .ks-ask:not(.ks-someone) button')].map((b) => b.querySelector('b')?.textContent);
  it('a grown-up is asked "a wish, a celebration or someone?"; someone opens the chooser', async () => {
    await show(household(robin), h(Family));
    await click(document.querySelector('.ks-plus'));
    expect(askSheet()).toEqual(['A wish', 'A celebration', 'Someone']);
    expect(plain([...document.querySelectorAll('dialog[open] .ks-ask button')][2]!.textContent)).toBe('SomeoneA child, or a grown-up who signs in');
    await click([...document.querySelectorAll('dialog[open] .ks-ask button')][2]);
    await settle();
    expect(openSheets()).toEqual(['Add someone']);
  });

  it('elsewhere the plus asks as before; a kid\'s plus is a wish, never someone', async () => {
    await show(household(robin), h('p', null, 'Year'));
    await click(document.querySelector('.ks-plus'));
    expect(askSheet()).toEqual(['A wish', 'A celebration']);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(household(ada), h(Family));
    await click(document.querySelector('.ks-plus'));
    expect(askSheet()).toEqual([]);
    expect(document.body.textContent).not.toContain('Someone');
  });
});

describe('a grown-up who signs in (standalone, an admin)', () => {
  const form = () => [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('h2')?.textContent === 'A grown-up who signs in')!;
  const start = async () => {
    await show(household(anne), h(Family));
    await openFromManage();
    await click(chooser()!.querySelector('button.is-grown'));
  };

  it('adds them by name, an admin only when ticked, then shows their one-time link to send', async () => {
    await start();
    const f = form();
    await act(async () => { f.querySelector('form')!.requestSubmit(); });
    await wait(10);
    expect(plain(f.querySelector('.notice-error')?.textContent)).toBe('Write their name.');
    expect(calls).toEqual([]);
    type(f.querySelector<HTMLInputElement>('input.ks-box')!, 'Kim');
    expect(plain(f.querySelector('button[type="submit"]')!.textContent)).toBe('Add Kim');
    await act(async () => { f.querySelector('form')!.requestSubmit(); });
    await wait(20);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([['POST', '/people', { name: 'Kim', role: 'adult' }], ['POST', '/people/p_new/invites', null]]);
    expect(reloads).toBe(1);
    expect(plain(f.textContent)).toContain('Kim is in the family');
    expect(plain(f.textContent)).toContain('Send it to Kim yourself. It works once, until');
    expect(f.querySelector('.ks-made')).not.toBeNull();
  });

  it('a name like someone\'s here is asked about first; ticked, they are an admin', async () => {
    refusals['POST /people'] = [[409, 'member_name_like']];
    await start();
    const f = form();
    type(f.querySelector<HTMLInputElement>('input.ks-box')!, 'anne');
    await click(f.querySelector('.ks-step-row.is-switch input'));
    await act(async () => { f.querySelector('form')!.requestSubmit(); });
    await wait(20);
    expect(plain(document.body.textContent)).toContain('Add anne anyway?');
    // the question's yes (the form's own button reads the same, so the question's is found by its look)
    await click([...document.querySelectorAll('dialog[open] button.btn-primary')].find((b) => b.textContent === 'Add anne'));
    await wait(20);
    expect(calls.map((c) => c.body)).toEqual([{ name: 'anne', role: 'admin' }, { name: 'anne', role: 'admin', confirmName: true }, null]);
  });

  it('kept even without a link: it says where to make one', async () => {
    refusals['POST /people/p_new/invites'] = [[400, 'invite_refused']];
    await start();
    const f = form();
    type(f.querySelector<HTMLInputElement>('input.ks-box')!, 'Kim');
    await act(async () => { f.querySelector('form')!.requestSubmit(); });
    await wait(20);
    expect(plain(f.textContent)).toContain('Kim has no sign-in link yet. Make one in Family settings.');
    expect(f.querySelector('.ks-made')).toBeNull();
  });
});

describe('on Family settings', () => {
  it('one "Add someone" row in place of the add form and "Add a child"; the edge\'s invitation keeps its row', async () => {
    await show(household(anne), h(HouseholdPage));
    const labels = [...document.querySelectorAll('.row-label')].map((x) => x.textContent);
    expect(labels).toContain('Add someone');
    expect(labels).not.toContain('Add a child');
    expect(document.querySelector('.row-form input[placeholder="Name"]')).toBeNull();
    await click([...document.querySelectorAll('button.row')].find((b) => b.textContent === 'Add someone'));
    expect(openSheets()).toEqual(['Add someone']);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(household(anne, everyone, { mode: 'homerslab', edgeName: 'Hearth', inviteUrl: 'https://auth.home.example/invite' }), h(HouseholdPage));
    expect([...document.querySelectorAll('.row-label')].map((x) => x.textContent)).toEqual(expect.arrayContaining(['Add someone', 'Invite someone']));
  });

  it('a row says where someone lives, from their home\'s place', () => {
    const hh = household(anne);
    expect(personSummary(robin as never, hh)).toBe('Grown-up · signs in with a passkey · lives in Reykjavík');
    expect(personSummary(mia as never, hh)).toBe('Grown-up · signs in with a passkey');
    expect(personSummary(ada as never, hh)).toBe('Kid · no account · Parents: you and Robin · lives in Reykjavík');
  });
});

describe('What {name} sees', () => {
  // under "Manage {name}" on the person's page (slice 4.9), its heading one level below the part's
  const group = () => document.querySelector('.ks-sees')?.closest('.ks-section') ?? [...document.querySelectorAll('.ks-section')].find((s) => s.querySelector('h2, h3')?.textContent?.startsWith('What '));
  const rowsOf = () => [...group()?.querySelectorAll('.row') ?? []].map((r) => plain(r.textContent));

  it('whom someone sees: those they share a circle with and the kids they keep; an admin, everyone', () => {
    const hh = household(anne);
    expect((seenByPerson(robin, hh) as P[]).map((p) => p.name)).toEqual(['Anne', 'Ada']);
    expect((seenByPerson(mia, hh) as P[]).map((p) => p.name)).toEqual(['Anne', 'Léo']);
    expect((seenByPerson(uma, hh) as P[]).map((p) => p.name)).toEqual(['Tom']);
    expect(seenByPerson(anne, hh)).toBe('everyone');
    // a kid keeps no one, even one chosen as a parent before they became a kid
    expect(seenByPerson({ id: 'p_uma', role: 'kid' }, hh)).toEqual([]);
  });

  it('on someone\'s page for an admin: whom they see, where they live, and their language, time zone and currency', async () => {
    routes['/people/p_mia'] = { person: mia, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false };
    await show(household(anne), h(Person, { id: 'p_mia' }));
    expect(group()!.querySelector('h3')!.textContent).toBe('What Mia sees');
    expect(group()!.closest('.ks-manage')!.querySelector('h2')!.textContent).toBe('Manage Mia');
    expect(rowsOf()).toEqual(['Sees2 people: Anne and Léo', 'LanguageFrançais', 'Time zoneTokyo', 'Prices inJPY']);
    // the language's own name is marked as that language, so a screen reader says it as written
    expect([...group()!.querySelectorAll('[lang]')].map((x) => [x.getAttribute('lang'), x.textContent])).toEqual([['fr', 'Français']]);
    expect(plain(group()!.querySelector('.group-foot')!.textContent)).toBe('A summary in words, not Mia’s screen. Around a celebration they share with people outside their circles, they also read those people’s wishes for it.');
  });

  it('unset ones are the family\'s; someone in no circle sees nobody else but the kids they keep', async () => {
    routes['/people/p_robin'] = { person: robin, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false };
    await show(household(anne), h(Person, { id: 'p_robin' }));
    expect(rowsOf()).toEqual(['Sees2 people: Anne and Ada', 'Lives inReykjavík', 'LanguageNot chosen yet', 'Time zoneThe family’s: Zurich', 'Prices inThe family’s: CHF']);
    // "Not chosen yet" is the page's own language: no lang of its own
    expect(group()!.querySelector('[lang]')).toBeNull();
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_leo'] = { person: { ...leo, role: 'admin' }, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false };
    await show(household(anne, everyone.map((p) => (p.id === 'p_leo' ? { ...leo, role: 'admin' } : p)), { currency: null }), h(Person, { id: 'p_leo' }));
    expect(rowsOf()[0]).toBe('SeesEveryone: admins see the whole family.');
    expect(rowsOf()[3]).toBe('Prices inNot set yet');
  });

  it('only for an admin, and not on their own page', async () => {
    routes['/people/p_mia'] = { person: { ...mia, language: undefined, timeZone: undefined, currency: undefined }, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false };
    await show(household(leo), h(Person, { id: 'p_mia' }));
    expect(group()).toBeUndefined();
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_anne'] = { person: anne, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true };
    await show(household(anne), h(Person, { id: 'p_anne' }));
    expect(group()).toBeUndefined();
  });

  it('in French', async () => {
    await setLocale('fr');
    routes['/people/p_mia'] = { person: mia, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false };
    await show(household(anne), h(Person, { id: 'p_mia' }));
    expect(group()!.querySelector('h3')!.textContent).toBe('Ce que voit Mia');
    expect(rowsOf()).toEqual(['Voit2 personnes : Anne et Léo', 'LangueFrançais', 'Fuseau horaireTokyo', 'DeviseJPY']);
  });
});
