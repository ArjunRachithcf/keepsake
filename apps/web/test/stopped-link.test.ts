// @vitest-environment happy-dom
// A stopped link and the end a new one gets (slice 1.5): a stopped link reads as stopped, names who stopped it and has
// no actions; each row says whose wishes it shares (where the list does not) and who made it; "Shared by link" is
// hidden while guests cannot come in, unless a link there still stands; the make-link sheet says the day a link of
// your own ends and warns when the end comes before one of the person's celebrations in the next 30 days.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuestLink, Household, ShareUntil } from '../src/api';
import { addDays, houseToday } from '../src/format';
import { HouseholdContext } from '../src/household';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { setLocale } from '../src/i18n';
import { DrawGuests, LinksList, ShareLinks } from '../src/links';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms = 0) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'adult', managers: [], signsIn: true };
const household = (over: Record<string, unknown> = {}) => ({
  me: anne, people: [anne, leo, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null, guestLinks: true, ...over,
}) as unknown as Household;

const NOW = new Date().toISOString();
const usual = (over: Partial<ShareUntil> = {}): ShareUntil => ({ day: addDays(houseToday(), 7), celebration: 'Ada’s birthday', soon: [], ...over });
const link = (over: Partial<GuestLink> = {}): GuestLink => ({
  id: 'l_1', kind: 'share', label: 'Godmother', guestName: null, person: { id: 'p_ada', name: 'Ada' }, celebration: null, lastDay: null,
  createdAt: NOW, openedAt: null, secondOpenedAt: null, revokedAt: null, reissuedAt: null, reissueCount: 0, endsAt: null, maxOpens: 20,
  opensUsed: 0, ended: null, askedOn: null, until: usual(), holds: 0, madeBy: { id: 'p_leo', name: 'Léo' }, revokedBy: null, language: null, currency: null, ...over,
});

let root: Root;
let links: GuestLink[];
/** What the page sent, a POST's body read back. */
let sent: { url: string; method: string; body: unknown }[];
beforeEach(() => {
  document.body.innerHTML = '';
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  links = []; sent = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    sent.push({ url, method: init.method ?? 'GET', body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const made = init.method === 'POST' ? { link: link({ id: 'l_new', label: 'Neighbours' }), url: 'https://example.test/g/l_new#t' } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => ({ links, ...made }) };
  });
});
afterEach(async () => { act(() => root.unmount()); vi.unstubAllGlobals(); await setLocale('en'); });
const render = async (el: React.ReactElement, over: Record<string, unknown> = {}) => {
  await act(async () => { root.render(h(HouseholdContext.Provider, { value: { household: household(over), reload: async () => undefined } }, el)); });
  await wait();
};
const buttons = () => [...document.querySelectorAll('button')].map((b) => b.textContent ?? '');

describe('a stopped link', () => {
  it('reads as stopped, says by whom, sits below the links that stand and has no actions', async () => {
    links = [link({ id: 'l_stop', label: 'Neighbours', revokedAt: NOW, revokedBy: { id: 'p_leo', name: 'Léo' } }), link({ id: 'l_live' })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Stopped today by Léo: it opens nothing now.');
    const rows = [...document.querySelectorAll('li.ks-link')].map((r) => r.getAttribute('data-row'));
    expect(rows).toEqual(['l_live', 'l_stop']);
    const stopped = document.querySelector('li[data-row="l_stop"]')!;
    await act(async () => { stopped.querySelector<HTMLButtonElement>('.ks-link-row')!.click(); });
    expect(stopped.textContent).toContain('not opened yet');
    expect(stopped.querySelector('.ks-link-actions')).toBeNull();
    expect([...stopped.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Stop the link for Neighbours');
  });

  // slice 1.5 review, finding 2: the Stop button the question hands the focus back to is gone once the row is stopped
  it('once stopped, the keyboard focus is on that row, below the links that stand, never lost to the page', async () => {
    links = [link({ id: 'l_stop', label: 'Neighbours' }), link({ id: 'l_live' })];
    vi.stubGlobal('fetch', async (url: string, init: { method?: string } = {}) => {
      if (init.method === 'DELETE') links = links.map((l) => (url.endsWith(`/links/${l.id}`) ? { ...l, revokedAt: new Date().toISOString(), revokedBy: anne } : l));
      return { status: 200, ok: true, type: 'basic', json: async () => ({ links }) };
    });
    await render(h(ConfirmHost, null, h(LinksList, { plain: true, title: 'Guest links' })));
    const row = () => document.querySelector<HTMLElement>('li[data-row="l_stop"] .ks-link-row')!;
    await act(async () => { row().click(); });
    const stop = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop the link for Neighbours')!;
    await act(async () => { stop.focus(); stop.click(); });
    await wait();
    const yes = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop it')!;
    await act(async () => { yes.focus(); yes.click(); });
    for (let i = 0; i < 30 && !document.querySelector('li[data-row="l_stop"].is-stopped'); i++) await wait(50);
    await wait(600);
    expect([...document.querySelectorAll('li.ks-link')].map((r) => r.getAttribute('data-row'))).toEqual(['l_live', 'l_stop']);
    expect(page()).toContain('Stopped today by you');
    expect(document.activeElement).toBe(row());
  });

  // slice 1.5 review, finding 4: a claim a draw still covers stays the guest's after the link stops
  it('says what its guest still holds, as an ended link does', async () => {
    links = [link({ id: 'l_a', revokedAt: NOW, revokedBy: null, holds: 2 }), link({ id: 'l_b', label: 'Uncle', revokedAt: NOW, revokedBy: null, holds: 0 })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(document.querySelector('li[data-row="l_a"]')!.textContent).toContain('Stopped today: it opens nothing now. · 2 gifts still taken');
    expect(document.querySelector('li[data-row="l_b"]')!.textContent).not.toContain('still taken');
    await setLocale('fr');
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Arrêté aujourd’hui : il n’ouvre plus rien. · 2 cadeaux toujours réservés');
  });

  // slice 1.5 review, finding 3: the Household page's count is of the links that still stand, as the list shows them
  it('the Household page counts the links that still stand, not the stopped ones', async () => {
    links = [link({ id: 'l_1' }), link({ id: 'l_2' }), link({ id: 'l_3', revokedAt: NOW }), link({ id: 'l_4', revokedAt: NOW })];
    await render(h(HouseholdPage));
    expect(page()).toContain('3 people, 2 guest links. Only admins see this page.');
  });

  it('stopped by the reader, or with its draw (nobody named)', async () => {
    links = [link({ id: 'l_a', revokedAt: NOW, revokedBy: { id: 'p_anne', name: 'Anne' } }), link({ id: 'l_b', kind: 'draw', person: null, celebration: { id: 'c_x', name: 'Christmas' }, revokedAt: NOW, revokedBy: null })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Stopped today by you: it opens nothing now.');
    expect(page()).toContain('Stopped today: it opens nothing now.');
  });

  it('in French', async () => {
    await setLocale('fr');
    links = [link({ revokedAt: NOW, revokedBy: { id: 'p_leo', name: 'Léo' } })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Arrêté aujourd’hui par Léo : il n’ouvre plus rien.');
    expect(page()).toContain('Souhaits d’Ada · par Léo');
  });
});

describe('whose link it is', () => {
  it('in the household\'s list: whose wishes, and by whom ("by you" for one\'s own)', async () => {
    links = [link({ id: 'l_1' }), link({ id: 'l_2', label: 'Uncle', madeBy: { id: 'p_anne', name: 'Anne' } }), link({ id: 'l_3', kind: 'draw', person: null, celebration: { id: 'c_x', name: 'Christmas' }, label: 'Cousin' })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Ada’s wishes · by Léo');
    expect(page()).toContain('Ada’s wishes · by you');
    expect(page()).toContain('The draw for Christmas · by Léo');
  });

  it('a draw link without its celebration says so in a word, never an empty name', async () => {
    links = [link({ id: 'l_3', kind: 'draw', person: null, celebration: null, label: 'Cousin' })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('A celebration’s draw · by Léo');
    expect(page()).not.toContain('The draw for');
    await setLocale('fr');
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    expect(page()).toContain('Le tirage d’une fête · par Léo');
    expect(page()).not.toContain('«  »');
  });

  it('on the person\'s page the list names them already: only who made it', async () => {
    links = [link()];
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }));
    const row = document.querySelector('li.ks-link')!.textContent ?? '';
    expect(row).toContain('by Léo');
    expect(row).not.toContain('Ada’s wishes');
  });
});

describe('"Shared by link" while guests cannot come in', () => {
  it('is hidden when no link there stands', async () => {
    links = [link({ revokedAt: NOW })];
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }), { guestLinks: false });
    expect(page()).not.toContain('Shared by link');
    expect(page()).not.toContain('lets guests in');
  });

  it('shows a link that still stands, to stop it, and says why no new one is made', async () => {
    links = [link()];
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }), { guestLinks: false });
    expect(page()).toContain('Shared by link');
    expect(page()).toContain('lets guests in');
    expect(buttons()).not.toContain('Make a link');
  });

  // slice 1.5 final review, nit 1: stopping the last link that stands must not take the section, and the focus, away
  it('stopping the last link that stands keeps the section until the page is left, the focus on the stopped row', async () => {
    links = [link({ id: 'l_stop', label: 'Neighbours' })];
    vi.stubGlobal('fetch', async (url: string, init: { method?: string } = {}) => {
      if (init.method === 'DELETE') links = links.map((l) => (url.endsWith(`/links/${l.id}`) ? { ...l, revokedAt: new Date().toISOString(), revokedBy: anne } : l));
      return { status: 200, ok: true, type: 'basic', json: async () => ({ links }) };
    });
    await render(h(ConfirmHost, null, h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() })), { guestLinks: false });
    const row = () => document.querySelector<HTMLElement>('li[data-row="l_stop"] .ks-link-row');
    await act(async () => { row()!.click(); });
    const stop = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop the link for Neighbours')!;
    await act(async () => { stop.focus(); stop.click(); });
    await wait();
    const yes = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop it')!;
    await act(async () => { yes.focus(); yes.click(); });
    for (let i = 0; i < 30 && !document.querySelector('li[data-row="l_stop"].is-stopped'); i++) await wait(50);
    await wait(600);
    expect(page()).toContain('Shared by link');
    expect(page()).toContain('Stopped today by you');
    expect(row()).not.toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it('says so when the list cannot be read, never hiding the error', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 500, ok: false, type: 'basic', json: async () => ({ error: 'internal', message: 'Something went wrong' }) }));
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }), { guestLinks: false });
    expect(document.querySelector('.notice')).not.toBeNull();
    expect(page()).toContain('Shared by link');
  });

  it('shows as before while guests can come in', async () => {
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }));
    expect(page()).toContain('Shared by link');
    expect(buttons().some((b) => b.includes('Make a link'))).toBe(true);
  });
});

describe('the end a new link gets', () => {
  const open = async (u: ShareUntil) => {
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: u }));
    const make = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Make a link'))!;
    await act(async () => { make.click(); });
    await wait();
  };
  const choose = async (title: string) => {
    const label = [...document.querySelectorAll('label.ks-choice')].find((l) => l.textContent?.startsWith(title))!;
    await act(async () => { label.querySelector('input')!.click(); });
  };

  it('warns when the usual end comes before a celebration in the next 30 days, and 30 days puts it right', async () => {
    const xmas = addDays(houseToday(), 20);
    await open(usual({ soon: [{ name: 'Ada’s birthday', day: addDays(houseToday(), 0) }, { name: 'Christmas', day: xmas }] }));
    expect(page()).toMatch(/This ends before Christmas on \d+ \w+\. Choose a later end\?/);
    const later = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Make it 30 days')!;
    await act(async () => { later.click(); });
    expect(page()).not.toContain('This ends before');
    expect(page()).toMatch(/It works until \d+ \w+\./);
    const checked = document.querySelector<HTMLInputElement>('label.ks-choice input:checked')!;
    expect(checked.closest('label')!.textContent).toContain('Your own');
    // The pressed button is gone: the focus is on the 30 days it chose, not lost to the page.
    expect(document.activeElement?.textContent).toBe('30 days');
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
    // And the link is made with that end, the opens as they were (20, the usual's).
    const field = document.querySelector<HTMLInputElement>('input[placeholder="Godmother, the neighbours"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Neighbours'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait();
    const post = sent.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/people/p_ada/links');
    // its page opens in the maker's own language, its prices in the household's currency, unless the maker says (slice 2.5)
    expect(post.body).toEqual({ label: 'Neighbours', lasts: '30d', opens: 20, language: 'en', currency: null });
  });

  it('30 days from a link of your own keeps the number of opens chosen', async () => {
    await open(usual({ day: addDays(houseToday(), 40), soon: [{ name: 'Christmas', day: addDays(houseToday(), 10) }] }));
    await choose('Your own');
    const once = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Once')!;
    await act(async () => { once.click(); });
    const later = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Make it 30 days')!;
    await act(async () => { later.click(); });
    expect(page()).not.toContain('This ends before');
    const field = document.querySelector<HTMLInputElement>('input[placeholder="Godmother, the neighbours"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Neighbours'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait();
    expect(sent.find((c) => c.method === 'POST')!.body).toEqual({ label: 'Neighbours', lasts: '30d', opens: 1, language: 'en', currency: null });
  });

  it('says nothing when no celebration comes after the end, nor for a quick look', async () => {
    await open(usual({ soon: [{ name: 'Ada’s birthday', day: addDays(houseToday(), 0) }] }));
    expect(page()).not.toContain('This ends before');
    await act(async () => { root.unmount(); });
    const host = document.createElement('div'); document.body.innerHTML = ''; document.body.append(host); root = createRoot(host);
    await open(usual({ soon: [{ name: 'Christmas', day: addDays(houseToday(), 3) }], day: addDays(houseToday(), 1) }));
    expect(page()).toContain('This ends before Christmas');
    await choose('A quick look');
    expect(page()).not.toContain('This ends before');
  });

  it('a link of your own for 7 days, with a celebration in 10: the day it ends and the warning', async () => {
    await open(usual({ day: addDays(houseToday(), 40), celebration: 'Ada’s birthday', soon: [{ name: 'Christmas', day: addDays(houseToday(), 10) }] }));
    expect(page()).not.toContain('This ends before');
    await choose('Your own');
    expect(page()).toContain('This ends before Christmas');
    expect(page()).toMatch(/It works until \d+ \w+\./);
  });
});

describe('a link\'s language and currency (slice 2.5)', () => {
  const pick = async (s: HTMLSelectElement, value: string) => {
    await act(async () => { s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait();
  };
  const box = (label: string, within: ParentNode = document) => {
    const l = [...within.querySelectorAll('label')].find((x) => x.textContent === label)!;
    return document.getElementById(l.htmlFor) as HTMLSelectElement;
  };

  it('is chosen when it is made: by default the maker\'s own language and the household\'s currency', async () => {
    await render(h(ShareLinks, { personId: 'p_ada', name: 'Ada', usual: usual() }));
    const make = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Make a link'))!;
    await act(async () => { make.click(); });
    await wait();
    expect(box('Its page opens in').value).toBe('en');
    expect(box('Show prices in').value).toBe('');
    expect(box('Show prices in').options[0]!.textContent).toBe('The family’s currency (CHF)');
    await pick(box('Its page opens in'), 'fr');
    await pick(box('Show prices in'), 'EUR');
    const field = document.querySelector<HTMLInputElement>('input[placeholder="Godmother, the neighbours"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Neighbours'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait();
    expect(sent.find((c) => c.method === 'POST')!.body).toEqual({ label: 'Neighbours', lasts: 'celebration', opens: 20, language: 'fr', currency: 'EUR' });
  });

  it('is changed on its row, saved as soon as it is chosen', async () => {
    links = [link({ id: 'l_1', language: 'fr', currency: null })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    const row = document.querySelector('li[data-row="l_1"]')!;
    await act(async () => { row.querySelector<HTMLButtonElement>('.ks-link-row')!.click(); });
    expect(box('Its page opens in', row).value).toBe('fr');
    await pick(box('Its page opens in', row), 'de');
    expect(sent.filter((c) => c.method === 'PATCH')).toEqual([{ url: '/api/links/l_1', method: 'PATCH', body: { language: 'de' } }]);
    await pick(box('Show prices in', row), 'INR');
    expect(sent.filter((c) => c.method === 'PATCH').at(-1)).toEqual({ url: '/api/links/l_1', method: 'PATCH', body: { currency: 'INR' } });
  });

  // slice 2.5 review, finding 6: a draw invite opens in its maker's own language too, as a share link does, not only
  // in a language the maker saved
  it('a draw invite is made in the maker\'s own language', async () => {
    await setLocale('fr');
    await render(h(DrawGuests, { celebrationId: 'c_xmas' }));
    const field = document.querySelector<HTMLInputElement>('input[placeholder="Nom de la personne"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Bea'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait();
    expect(sent.find((c) => c.method === 'POST')).toEqual({ url: '/api/celebrations/c_xmas/guests', method: 'POST', body: { name: 'Bea', language: 'fr' } });
  });

  it('a stopped link has no boxes', async () => {
    links = [link({ id: 'l_1', revokedAt: NOW })];
    await render(h(LinksList, { plain: true, title: 'Guest links' }));
    const row = document.querySelector('li[data-row="l_1"]')!;
    await act(async () => { row.querySelector<HTMLButtonElement>('.ks-link-row')!.click(); });
    expect(row.querySelector('select')).toBeNull();
  });
});
