// @vitest-environment happy-dom
// Names (slice 4.7): running copy says what the reader calls someone, else their first name (their whole name when
// two people share it); the header keeps the whole name. On a person's page, the name they go by (theirs, or their
// keepers'), what the reader calls them, and what a kid the reader decides for calls them, each saved from a sheet.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Notice } from '../src/api';
import { AddingProvider } from '../src/adding';
import { calledIn, firstWord, HouseholdContext, whoIn } from '../src/household';
import { setLocale, t } from '../src/i18n';
import { inWords, noticeText } from '../src/notify';
import { moreLine } from '../src/pages/Celebrations';
import { Person } from '../src/pages/Person';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms = 30) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const base = { managers: [], signsIn: true, setsBirthday: false, letsPhotos: false, ownPhotos: true, canRemove: false, canInvite: false, birthday: null, kept: false, circles: [], livesIn: null, invite: null };
const anne = { ...base, id: 'p_anne', name: 'Anne Rao', role: 'adult', displayName: null };
const leo = { ...base, id: 'p_leo', name: 'Léo Martin', role: 'adult', callName: 'Tonton' };
const ada = { ...base, id: 'p_ada', name: 'Ada Rao', role: 'kid', managers: ['p_anne'] };
const anna = { ...base, id: 'p_anna', name: 'Anne Okafor', role: 'adult' };
let people: object[];
const household = (me: { id: string }) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const page = (person: object, keeps: boolean, more: object = {}) => ({ shareUntil: null, reminder: null, person, keeps, celebrations: [], wishes: [],
  profile: { sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null }, ...more });

let root: Root;
let pages: Record<string, unknown>;
let sent: { url: string; method: string; body: unknown }[];
let reloads: number;
beforeEach(() => {
  people = [anne, leo, ada];
  root = createRoot(document.body.appendChild(document.createElement('div')));
  sent = []; reloads = 0;
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    sent.push({ url, method, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = method !== 'GET' ? {} : path in pages ? pages[path] : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); await setLocale('en'); });

const show = async (me: { id: string; role?: string }, id: string) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => { reloads++; } } }, h(AddingProvider, null, h(Person, { id })))));
  await wait();
};
const names = () => [...document.querySelectorAll('section.ks-section')].find((g) => g.querySelector('h2')?.textContent === 'Names');
const rows = () => [...(names()?.querySelectorAll('li.row') ?? [])].map((r) => r.querySelector('.row-label')?.textContent);
const press = async (label: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === label || x.textContent === label);
  if (!b) throw new Error(`no button ${label}`);
  await act(async () => { b.click(); });
  await wait();
};
const type = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>('dialog input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const writes = () => sent.filter((x) => x.method !== 'GET').map(({ url, method, body }) => ({ url, method, body }));

describe('the word for someone in a sentence', () => {
  it('is what the reader calls them, else their first name, else their whole name where two share it', () => {
    const hh = { people: [anne, leo, ada] } as unknown as Household;
    expect(calledIn(hh, leo)).toBe('Tonton');
    expect(calledIn(hh, anne)).toBe('Anne');
    // a ref carries the reader's word too, and wins
    expect(calledIn(hh, { id: 'p_anne', name: 'Anne Rao', callName: 'Maman' })).toBe('Maman');
    // two Annes stay apart
    const two = { people: [anne, anna, ada] } as unknown as Household;
    expect(calledIn(two, anne)).toBe('Anne Rao');
    expect(calledIn(two, anna)).toBe('Anne Okafor');
    expect(calledIn(two, ada)).toBe('Ada');
    // someone the household does not list is read as it comes; a name of one word stays whole
    expect(calledIn(hh, { id: 'p_far', name: 'Noor Haddad' })).toBe('Noor');
    expect(firstWord('  Anaïs-Lakshmi லக்ஷ்மி ')).toBe('Anaïs-Lakshmi');
    expect(whoIn({ me: anne, people: [anne, leo] } as unknown as Household, 'p_leo')).toEqual({ me: false, name: 'Tonton' });
    expect(whoIn({ me: anne, people: [anne, leo] } as unknown as Household, 'p_nobody')).toEqual({ me: false, name: 'Someone' });
  });

  it('notices and the line under a celebration say it too; "the same person?" names the account as it signed up', () => {
    const called = (r: { id: string; name: string; callName?: string }) => calledIn({ people: [anne, leo, ada] } as unknown as Household, r);
    const thanked = { id: 'n1', kind: 'thanked', person: { id: 'p_leo', name: 'Léo Martin' }, read: false } as unknown as Notice;
    expect(noticeText(inWords(thanked, called), () => false)?.text).toBe('Tonton thanked you');
    const same = { id: 'n2', kind: 'same_person', person: { id: 'p_anne', name: 'Anne Rao' }, by: { id: 'p_new', name: 'Anne Rao-Smith' }, read: false } as unknown as Notice;
    expect(inWords(same, called).by?.name).toBe('Anne Rao-Smith');
    expect(moreLine({ place: null, recurrence: 'once', host: { id: 'p_leo', name: 'Léo Martin' } } as never, '', 'p_anne', called)).toBe(t('year.hosts', { name: 'Tonton' }));
  });
});

describe('names on a person\'s page', () => {
  it('someone else\'s: the header keeps the whole name, sentences say the reader\'s word, and "What you call" saves it', async () => {
    pages = { '/people/p_leo': page(leo, false) };
    await show(anne, 'p_leo');
    expect(document.querySelector('h1')!.textContent).toContain('Léo Martin');
    expect(document.querySelector('.ks-privacy')!.textContent).toContain('Tonton never does');
    expect(rows()).toEqual(['What you call Léo']);
    expect(names()!.querySelector('.row-sub')!.textContent).toBe('Tonton');
    await press('Change: What you call Léo');
    expect(document.querySelector<HTMLInputElement>('dialog input')!.value).toBe('Tonton');
    await type('  Uncle Léo ');
    await press('Save');
    expect(writes()).toEqual([{ url: '/api/people/p_leo/nickname', method: 'PUT', body: { name: 'Uncle Léo' } }]);
    expect(reloads).toBe(1);
  });

  it('"Remove it" forgets what the reader calls them', async () => {
    pages = { '/people/p_leo': page(leo, false) };
    await show(anne, 'p_leo');
    await press('Change: What you call Léo');
    await press('Remove it');
    expect(writes()).toEqual([{ url: '/api/people/p_leo/nickname', method: 'PUT', body: { name: null } }]);
  });

  it('one\'s own: the name one goes by, saved to one\'s settings, and what a kid one decides for calls one', async () => {
    pages = { '/people/p_anne': page(anne, true, { kidsCall: [{ kidId: 'p_ada', name: 'Maman' }] }) };
    await show(anne, 'p_anne');
    expect(rows()).toEqual(['Your name in Keepsake', 'What Ada calls you']);
    await press('Change: Your name in Keepsake');
    // nothing chosen yet: the field is empty, and there is nothing to go back from
    expect(document.querySelector<HTMLInputElement>('dialog input')!.value).toBe('');
    expect([...document.querySelectorAll('dialog button')].map((b) => b.textContent)).not.toContain('Use the name from your account');
    await type('Annie Rao');
    await press('Save');
    await press('Change: What Ada calls you');
    expect(document.querySelector<HTMLInputElement>('dialog input')!.value).toBe('Maman');
    await type('Mama');
    await press('Save');
    expect(writes()).toEqual([
      { url: '/api/me/settings', method: 'PATCH', body: { displayName: 'Annie Rao' } },
      { url: '/api/people/p_anne/nickname', method: 'PUT', body: { name: 'Mama', kidId: 'p_ada' } },
    ]);
  });

  it('a kid\'s, to a parent: the kid\'s name is the parent\'s to choose, sent to the kid\'s settings', async () => {
    pages = { '/people/p_ada': page({ ...ada, displayName: 'Ada R.' }, true) };
    await show(anne, 'p_ada');
    expect(rows()).toEqual(['Name in Keepsake', 'What you call Ada']);
    await press('Change: Name in Keepsake');
    expect(document.querySelector<HTMLInputElement>('dialog input')!.value).toBe('Ada R.');
    await press('Use Ada’s own name');
    expect(writes()).toEqual([{ url: '/api/people/p_ada/settings', method: 'PATCH', body: { displayName: null } }]);
  });

  it('a row\'s button is named by the word it shows, Add or Change, then what it is for (review of 4.7, 3)', async () => {
    pages = { '/people/p_anne': page(anne, true, { kidsCall: [{ kidId: 'p_ada', name: null }] }) };
    await show(anne, 'p_anne');
    const buttons = [...names()!.querySelectorAll('li.row button')];
    // the visible word starts the name a screen reader or a voice reads (WCAG 2.5.3): no aria-label replaces it
    expect(buttons.map((b) => [b.getAttribute('aria-label'), b.textContent, b.querySelector('.sr-only')?.textContent])).toEqual([
      [null, 'Change: Your name in Keepsake', ': Your name in Keepsake'],
      [null, 'Add: What Ada calls you', ': What Ada calls you'],
    ]);
  });

  it('Remove and Sign out name the person whole, never the reader\'s word for them (review of 4.7, 4)', async () => {
    pages = { '/people/p_leo': page({ ...leo, canRemove: true }, false), '/people/p_ada': page({ ...ada, callName: 'Pumpkin' }, true) };
    const at = async (id: string) => {
      act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(anne), reload: async () => { reloads++; } } },
        h(ConfirmHost, null, h(AddingProvider, null, h(Person, { id }))))));
      await wait();
    };
    await at('p_leo');
    const remove = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Remove '))!;
    expect(remove.textContent).toBe('Remove Léo Martin from the family');
    await act(async () => { remove.click(); });
    await wait();
    const asked = document.querySelector('dialog[open]')!.textContent!;
    expect(asked).toContain('Remove Léo Martin?');
    expect(asked).not.toContain('Tonton');
    await at('p_ada');
    expect([...document.querySelectorAll('button')].map((b) => b.textContent)).toContain('Sign Ada Rao out on every device');
  });

  it('a kid on their own page sets no name of their own; on someone else\'s they say what they call them', async () => {
    pages = { '/people/p_ada': page(ada, true), '/people/p_anne': page(anne, false) };
    await show({ ...ada }, 'p_ada');
    expect(names()).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await show({ ...ada }, 'p_anne');
    expect(rows()).toEqual(['What you call Anne']);
  });
});
