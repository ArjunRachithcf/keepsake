// @vitest-environment happy-dom
// Kept people (slice 4.5): "Someone without an account" from "Add someone", who keeps them on their page and on Family
// settings, "the same person?" on the kept person's page (yes, no, and an admin's by hand), its news, and the birthday
// gate that waits for the answer. Fictional names only.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Notice } from '../src/api';
import { AddingProvider } from '../src/adding';
import { needsBirthday } from '../src/birthday';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { seenByPerson, keepsWhom } from '../src/circles';
import { Nav } from '../src/router';
import { addedNote, suggestionAbout, WishForm } from '../src/wish-form';
import { Family } from '../src/pages/Family';
import { personSummary } from '../src/pages/HouseholdPage';
import { Person } from '../src/pages/Person';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').trim();

const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', over: Record<string, unknown> = {}) =>
  ({ id, name, role, kept: false, circles: ['family'], livesIn: null, managers: [], signsIn: true, invite: null, birthday: null, setsBirthday: false,
    letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, ...over });
type P = ReturnType<typeof person>;
const anne = person('p_anne', 'Anne', 'admin');
const robin = person('p_robin', 'Robin', 'adult');
const gran = person('p_gran', 'Ada', 'adult', { kept: true, signsIn: false, managers: ['p_robin'], birthday: '05-03' });
const newcomer = person('p_new', 'Ada Lovelace', 'adult');
const everyone = [anne, robin, gran, newcomer];
const family = { id: 'family', name: 'Family', kind: 'kin', autoJoin: true, place: null, members: everyone.map((p) => ({ personId: p.id, steward: false })), canChange: true, canSetMembers: true };
const abroad = { id: 'ci_abroad', name: 'Relatives abroad', kind: 'kin', autoJoin: false, place: null, members: [{ personId: 'p_anne', steward: false }], canChange: true, canSetMembers: true };
const household = (me: P, over: Record<string, unknown> = {}) =>
  ({ me, people: everyone, currency: 'CHF', amounts: 0, addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', placeName: null, edgeName: null, inviteUrl: null,
    circles: [family, abroad], parcels: [], converts: [], ...over }) as unknown as Household;
const page = (over: Record<string, unknown> = {}) => ({ person: gran, shareUntil: null, reminder: null, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true, ...over });

let root: Root;
let calls: { method: string; path: string; body: unknown }[];
let routes: Record<string, unknown>;
let reloads: number;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  calls = []; routes = {}; reloads = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, path, body: init?.body ? JSON.parse(init.body) : null });
    const body = path in routes ? routes[path]
      : method === 'POST' && path === '/people/kept' ? { ...gran, id: 'p_elin', name: 'Elin' }
      : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [] } : path === '/links' ? { links: [] }
      : path === '/notices' ? { notices: [], unread: 0 } : path.startsWith('/people/') ? { wishes: [] } : {};
    return { status: method === 'DELETE' ? 204 : 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); await setLocale('en'); });

const show = async (hh: Household, el: ReactElement) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => { reloads++; } } }, h(ConfirmHost, null, h(AddingProvider, null, el)))));
  await wait(30);
  return plain(document.body.textContent);
};
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); await wait(10); };
const type = (el: HTMLInputElement, v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
const pick = (el: HTMLSelectElement, v: string) => act(() => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); });
const sheet = (title: string) => [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('h2')?.textContent === title)!;

describe('someone without an account, from "Add someone"', () => {
  it('any grown-up adds them: name, birthday (the year optional), who else keeps them and, for an admin, other circles', async () => {
    await show(household(anne), h(Family));
    await click([...document.querySelectorAll('.ks-family-more button.row')].find((b) => b.textContent?.includes('Add someone')));
    await click(document.querySelector('.ks-someone button.is-kept'));
    await wait(450);
    const f = sheet('Someone without an account');
    expect(plain(f.textContent)).toContain('If they join Keepsake one day with this name, you are asked whether it is them.');
    type(f.querySelector<HTMLInputElement>('input.ks-box')!, 'Elin');
    const [d, m] = [...f.querySelectorAll<HTMLSelectElement>('select')];
    pick(d!, '3'); pick(m!, '5');
    // keepers: you (always), and the grown-ups with an account; the kept are not offered
    const labels = [...f.querySelectorAll('.ks-child-yes label')].map((l) => plain(l.textContent));
    expect(labels).toEqual(['You', 'Robin', 'Ada Lovelace', 'Relatives abroad']);
    const box = (label: string) => [...f.querySelectorAll('.ks-child-yes .ks-check')].find((c) => c.textContent === label)!.querySelector('input');
    await click(box('Robin'));
    await click(box('Relatives abroad'));
    expect(plain(f.querySelector('button[type="submit"]')!.textContent)).toBe('Add Elin');
    await act(async () => { f.querySelector('form')!.requestSubmit(); });
    await wait(20);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([['POST', '/people/kept', { name: 'Elin', birthday: '05-03', keeperIds: ['p_robin'], circleIds: ['ci_abroad'] }]]);
    expect(reloads).toBe(1);
  });

  it('a grown-up who is no admin offers only circles they steward, not those they are merely in', async () => {
    const cousins = { ...abroad, id: 'ci_cousins', name: 'Cousins', members: [{ personId: 'p_robin', steward: false }] };
    const walkers = { ...abroad, id: 'ci_walkers', name: 'Walkers', members: [{ personId: 'p_robin', steward: true }] };
    await show(household(robin, { circles: [family, abroad, cousins, walkers] }), h(Family));
    await click([...document.querySelectorAll('.ks-family-more button.row')].find((b) => b.textContent?.includes('Add someone')));
    await click(document.querySelector('.ks-someone button.is-kept'));
    await wait(450);
    expect([...sheet('Someone without an account').querySelectorAll('.ks-child-yes label')].map((l) => plain(l.textContent))).toEqual(['You', 'Anne', 'Ada Lovelace', 'Walkers']);
  });
});

describe('a kept person\'s page', () => {
  it('says who keeps them, and asks their keeper "the same person?": No leaves them apart', async () => {
    routes['/people/p_gran'] = page({ samePerson: [{ id: 'p_new', name: 'Ada Lovelace' }] });
    const text = await show(household(robin), h(Person, { id: 'p_gran' }));
    expect(text).toContain('Kept by');
    expect(text).toContain('Ada has no account: whoever keeps their list adds their wishes, birthday, sizes and likes.');
    expect(text).toContain('The same person?');
    expect(text).toContain('Ada Lovelace joined with this name. Are they Ada?');
    // only an admin joins by hand
    expect(text).not.toContain('Join Ada with someone who has an account');
    await click([...document.querySelectorAll('.ks-same button')].find((b) => b.textContent === 'No, someone else'));
    await wait(20);
    expect(calls.map((c) => [c.method, c.path])).toEqual([['DELETE', '/people/p_gran/join/p_new']]);
  });

  it('Yes asks once more, then makes them one', async () => {
    routes['/people/p_gran'] = page({ samePerson: [{ id: 'p_new', name: 'Ada Lovelace' }] });
    await show(household(robin), h(Person, { id: 'p_gran' }));
    await click([...document.querySelectorAll('.ks-same button')].find((b) => b.textContent === 'Yes, the same'));
    await wait(20);
    expect(plain(document.body.textContent)).toContain('Make Ada Lovelace and Ada one?');
    expect(calls).toEqual([]);
    await click([...document.querySelectorAll('dialog[open] button.btn-primary')].find((b) => b.textContent === 'Make them one'));
    await wait(20);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([['POST', '/people/p_gran/join', { accountId: 'p_new' }]]);
    expect(reloads).toBe(1);
  });

  it('a keeper who no longer sees them after the yes goes back to Family, with no error', async () => {
    routes['/people/p_gran'] = page({ samePerson: [{ id: 'p_new', name: 'Ada Lovelace' }] });
    const gone = { joined: false };
    const stub = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === 'POST' && url.endsWith('/join')) gone.joined = true;
      if (gone.joined && (init?.method ?? 'GET') === 'GET' && url.replace(/\?.*$/, '').endsWith('/people/p_gran')) {
        return { status: 404, ok: false, type: 'basic', json: async () => ({ code: 'no_such_person', message: 'no such person' }) };
      }
      return stub(url, init);
    });
    const went: string[] = [];
    act(() => root.render(h(Nav.Provider, { value: (to: string) => went.push(to) }, h(HouseholdContext.Provider, { value: { household: household(robin), reload: async () => { reloads++; } } },
      h(ConfirmHost, null, h(AddingProvider, null, h(Person, { id: 'p_gran' })))))));
    await wait(30);
    await click([...document.querySelectorAll('.ks-same button')].find((b) => b.textContent === 'Yes, the same'));
    await wait(20);
    await click([...document.querySelectorAll('dialog[open] button.btn-primary')].find((b) => b.textContent === 'Make them one'));
    await wait(30);
    expect(went).toEqual(['/family']);
    expect(reloads).toBe(1);
    expect(document.querySelector('.ks-body .notice-error, [role="alert"]')?.textContent ?? '').not.toContain('no such person');
    expect(plain(document.body.textContent)).not.toContain('no such person');
  });

  it('each Yes and No says which account it answers about', async () => {
    routes['/people/p_gran'] = page({ samePerson: [{ id: 'p_new', name: 'Ada Lovelace' }, { id: 'p_other', name: 'Ada King' }] });
    await show(household(robin), h(Person, { id: 'p_gran' }));
    const described = [...document.querySelectorAll('.ks-same button')].map((b) => [b.textContent, plain(document.getElementById(b.getAttribute('aria-describedby')!)?.textContent)]);
    expect(described).toEqual([
      ['Yes, the same', 'Ada Lovelace joined with this name. Are they Ada?'], ['No, someone else', 'Ada Lovelace joined with this name. Are they Ada?'],
      ['Yes, the same', 'Ada King joined with this name. Are they Ada?'], ['No, someone else', 'Ada King joined with this name. Are they Ada?'],
    ]);
  });

  it('to someone who does not keep them, their keepers answer questions, never the person', async () => {
    routes['/people/p_gran'] = page({ keeps: false, questions: [] });
    const text = await show(household(anne), h(Person, { id: 'p_gran' }));
    expect(text).toContain('The one who keeps Ada’s list answers for Ada');
    expect(text).not.toContain('Ada’s parent');
  });

  it('an admin joins them by hand with someone who has an account', async () => {
    routes['/people/p_gran'] = page({ keeps: false });
    await show(household(anne), h(Person, { id: 'p_gran' }));
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'Join Ada with someone who has an account'));
    await wait(450);
    const s = sheet('Who is Ada?');
    expect([...s.querySelectorAll('.ks-same-pick button')].map((b) => b.textContent)).toEqual(['Robin', 'Ada Lovelace']);
    await click([...s.querySelectorAll('.ks-same-pick button')].find((b) => b.textContent === 'Ada Lovelace'));
    await wait(20);
    await click([...document.querySelectorAll('dialog[open] button.btn-primary')].find((b) => b.textContent === 'Make them one'));
    await wait(20);
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([['POST', '/people/p_gran/join', { accountId: 'p_new' }]]);
  });

  it('in French', async () => {
    await setLocale('fr');
    routes['/people/p_gran'] = page({ samePerson: [{ id: 'p_new', name: 'Ada Lovelace' }] });
    const text = await show(household(robin), h(Person, { id: 'p_gran' }));
    expect(text).toContain('Liste tenue par');
    expect(text).toContain('Ada Lovelace a rejoint Keepsake sous ce nom. Est-ce Ada ?');
  });
});

describe('around it', () => {
  it('Family settings names who keeps a kept grown-up', () => {
    expect(personSummary(gran as never, household(anne))).toBe('Grown-up · no account · Kept by Robin · birthday 3 May');
    expect(personSummary({ ...gran, managers: [] } as never, household(robin))).toBe('Grown-up · no account · Kept by the admins · birthday 3 May');
  });

  it('the news says "a keeper of" for a kept grown-up, and "a parent of" for a kid', () => {
    const n = { id: 'n1', kind: 'parent_made', on: '2026-11-26', read: false, celebration: null, question: null, guest: null, opensAt: null,
      person: { id: 'p_gran', name: 'Ada' }, by: { id: 'p_anne', name: 'Anne' } } as Notice;
    expect(noticeText(n, () => false, () => false, (id) => id === 'p_gran')!.text).toBe('Anne made you a keeper of Ada’s list: you add their wishes and birthday, and answer questions for them');
    expect(noticeText(n, () => false, () => true)!.text).toBe('Anne made you a parent of Ada: you say yes before a wish joins Ada’s list');
  });

  it('a suggestion for a kept grown-up names their keepers, never the person; their keeper adds', () => {
    const who = (id: string) => ({ ...everyone.find((p) => p.id === id)!, me: false }) as never;
    const people = everyone;
    expect(suggestionAbout(gran, 'p_gran', people, 'p_anne', who, anne)).toBe('A suggestion: the one who keeps Ada’s list, Robin, says yes before it joins Ada’s list.');
    expect(addedNote({ personId: 'p_gran', me: anne, owner: gran, keeps: false, forId: '', forName: '', people, who })!.text).toBe('Suggested. Robin says yes or no.');
    // kept by nobody yet: the admins keep them
    const nobody = { ...gran, managers: [] };
    expect(suggestionAbout(nobody, 'p_gran', people, 'p_robin', who, anne)).toBe('A suggestion: the admin, Anne, says yes before it joins Ada’s list.');
    // someone with an account says yes to their own
    expect(suggestionAbout(newcomer, 'p_new', people, 'p_anne', who, anne)).toBe('A suggestion: Ada Lovelace says yes or no before it is on their list.');
  });

  it('the wish form: their keeper adds at once; anyone else suggests, and reads that the keepers say yes', async () => {
    await show(household(robin), h(WishForm, { personId: 'p_gran', celebrations: [], onDone: () => undefined }));
    expect(document.querySelector('.ks-step-sub')?.textContent ?? '').not.toContain('A suggestion');
    expect(plain(document.body.textContent)).not.toContain('Suggest it');
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(household(anne), h(WishForm, { personId: 'p_gran', celebrations: [], onDone: () => undefined }));
    expect(document.querySelector('.ks-step-sub')!.textContent).toBe('A suggestion: the one who keeps Ada’s list, Robin, says yes before it joins Ada’s list.');
  });

  it('"What {name} sees" counts the people they keep, and an unplaced keeper sees them', () => {
    const lone = { ...robin, circles: [] };
    const hh = household(anne, { people: [anne, lone, gran, newcomer], circles: [{ ...abroad, members: [{ personId: 'p_anne', steward: false }, { personId: 'p_new', steward: false }] }] });
    expect((seenByPerson(lone, hh) as P[]).map((p) => p.name)).toEqual(['Ada']);
    expect(keepsWhom('p_robin', hh)).toBe('kept');
    expect(keepsWhom('p_new', hh)).toBe('no');
  });

  it('the news asks, and leads to the kept person\'s page', () => {
    const n = { id: 'n1', kind: 'same_person', on: '2026-11-26', read: false, celebration: null, question: null, guest: null, opensAt: null,
      person: { id: 'p_gran', name: 'Ada' }, by: { id: 'p_new', name: 'Ada Lovelace' } } as Notice;
    expect(noticeText(n, () => false)).toEqual({ text: 'Ada Lovelace joined with a name like Ada’s: are they the same person?', to: '/family/p_gran' });
  });

  it('the birthday gate waits while "the same person?" does', () => {
    expect(needsBirthday({ ...newcomer, birthday: null } as never)).toBe(true);
    expect(needsBirthday({ ...newcomer, birthday: null, joining: true } as never)).toBe(false);
  });
});
