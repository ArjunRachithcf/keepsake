// @vitest-environment happy-dom
// Family settings' rows and small confirms (slice 1.12): the page is called Family settings (its path stays
// /household); each person's row opens their page and sums them up in one line ("Kid · no account · Parents: Anne ·
// birthday 12 December 2018"), says when they last opened Keepsake (never the day), and, where an action is missing,
// why, in words that stay true once kids act alone; a kid's parents are a "Parents" group with what parents do said
// apart; and a kid is asked before signing out, standalone and under HomersLab.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household } from '../src/api';
import { EdgeSignOut, You } from '../src/account';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Intl writes some spaces as no-break ones: compared as plain spaces. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ').trim();

const person = (id: string, name: string, role: 'admin' | 'adult' | 'kid', over: Record<string, unknown> = {}) =>
  ({ id, name, role, managers: [], signsIn: true, invite: null, birthday: null, setsBirthday: false, letsPhotos: false, ownPhotos: false, canRemove: false, canInvite: false, opened: 'recently', ...over });
const anne = person('p_anne', 'Anne', 'admin', { birthday: '1985-03-14', setsBirthday: true });
const robin = person('p_robin', 'Robin', 'adult', { birthday: '1984-12-20', opened: 'longAgo' });
const leo = person('p_leo', 'Léo', 'adult', { opened: 'never' });
const ada = person('p_ada', 'Ada', 'kid', { managers: ['p_anne'], signsIn: false, birthday: '2018-12-12', setsBirthday: true, canRemove: true, opened: 'never' });
const tom = person('p_tom', 'Tom', 'kid', { managers: ['p_robin', 'p_leo'], birthday: '2016-06-01' });
type P = ReturnType<typeof person>;
const household = (me: P, people: P[], over: Record<string, unknown> = {}) =>
  ({ me, people, currency: 'CHF', amounts: 0, addFromLink: false, mode: 'homerslab', timeZone: 'UTC', placeName: null, edgeName: 'Home', ...over }) as unknown as Household;

let root: Root;
beforeEach(() => {
  document.body.innerHTML = '';
  root = createRoot(document.body.appendChild(document.createElement('div')));
  vi.stubGlobal('fetch', async (url: string) => {
    const body = url.endsWith('/links') ? { links: [] } : url.endsWith('/me/passkeys') ? { passkeys: [] } : url.endsWith('/celebrations') ? { upcoming: [], past: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (hh: Household, el: ReactElement = h(HouseholdPage)) => {
  setReader({ kid: hh.me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } }, h(ConfirmHost, null, el))));
  await wait(10);
};
/** Each person's row: where it goes, its title and its lines. */
const rows = () => [...document.querySelectorAll<HTMLElement>('.ks-people > li[data-row]')].map((li) => {
  const a = li.querySelector('a.row')!;
  return { href: a.getAttribute('href'), title: plain(a.querySelector('.row-title')?.textContent), lines: [...a.querySelectorAll('.row-sub')].map((x) => plain(x.textContent)) };
});
const row = (name: string) => rows().find((r) => r.title.startsWith(name))!;
const tools = (id: string) => document.querySelector<HTMLElement>(`.ks-people > li[data-row="${id}"] .ks-row-tools`);
const buttons = (id: string) => [...tools(id)?.querySelectorAll('button') ?? []].map((b) => plain(b.textContent));

describe('the page', () => {
  it('is called Family settings, in the browser tab too, under Family, with how many people and guest links', async () => {
    await show(household(anne, [anne, robin, leo, ada, tom]));
    expect(document.querySelector('h1')?.textContent).toBe('Family settings');
    expect(document.title).toContain('Family settings');
    expect(document.querySelector('.ks-back')?.textContent).toBe('Family');
    expect(plain(document.querySelector('.ks-plain-head p, header p')?.textContent)).toBe('5 people, 0 guest links. Only admins see this page.');
    expect(document.body.textContent).not.toContain('Household');
    await setLocale('fr');
    await show(household(anne, [anne, robin, leo, ada, tom]));
    expect(document.querySelector('h1')?.textContent).toBe('Réglages de la famille');
    expect(document.querySelector('.ks-back')?.textContent).toBe('Famille');
  });
});

describe('a person\'s row', () => {
  it('opens their page and reads as one line: role, account, parents and birthday', async () => {
    await show(household(anne, [anne, robin, leo, ada, tom]));
    expect(rows().map((r) => [r.href, r.title, r.lines[0]])).toEqual([
      ['/family/p_anne', 'Anne (you)', 'Admin · birthday 14 March 1985'],
      ['/family/p_robin', 'Robin', 'Grown-up · birthday 20 December 1984'],
      ['/family/p_leo', 'Léo', 'Grown-up'],
      // under HomersLab, a kid added here has no account (the edge does not know her); one from the edge has
      ['/family/p_ada', 'Ada', 'Kid · no account · Parents: you · birthday 12 December 2018'],
      ['/family/p_tom', 'Tom', 'Kid · Parents: Robin and Léo · birthday 1 June 2016'],
    ]);
    // nothing to press inside the link: the ticks and buttons sit under it
    expect(document.querySelectorAll('.ks-people a.row :is(button, input, a)').length).toBe(0);
  });

  it('standalone, says who signs in with a passkey and who has no account yet', async () => {
    await show(household(anne, [anne, robin, { ...leo, signsIn: false }, ada], { mode: 'standalone' }));
    expect(rows().map((r) => r.lines[0])).toEqual([
      'Admin · signs in with a passkey · birthday 14 March 1985',
      'Grown-up · signs in with a passkey · birthday 20 December 1984',
      'Grown-up · no account',
      'Kid · no account · Parents: you · birthday 12 December 2018',
    ]);
  });

  it('says when they last opened Keepsake as the server says it, never for the reader, and nothing for never', async () => {
    await show(household(anne, [anne, robin, leo, ada, { ...tom, opened: 'recently' }]));
    expect(row('Robin').lines).toContain('Had not opened Keepsake in the month before this week');
    expect(row('Tom').lines).toContain('Opened Keepsake in the last month');
    for (const name of ['Anne', 'Léo', 'Ada']) expect(row(name).lines.filter((l) => /opened/i.test(l)), name).toEqual([]);
  });

  it('says nothing for a span it does not know (a later server may add one), never "Never opened"', async () => {
    await show(household(anne, [anne, { ...robin, opened: 'lastWeek' }, { ...leo, opened: '' }]));
    for (const name of ['Robin', 'Léo']) expect(row(name).lines.filter((l) => /opened|jamais/i.test(l)), name).toEqual([]);
    await setLocale('fr');
    await show(household(anne, [anne, { ...robin, opened: 'lastWeek' }, { ...robin, id: 'p_ida', name: 'Ida', opened: 'longAgo' }]));
    expect(row('Robin').lines.filter((l) => /Keepsake/.test(l) && !l.includes('anniversaire'))).toEqual([]);
    expect(row('Ida').lines).toContain('N’avait pas ouvert Keepsake dans le mois avant cette semaine');
  });

  it('where the birthday button is missing, says why, in words that stay true when kids act alone', async () => {
    await show(household(anne, [anne, robin, leo, ada, tom]));
    expect(row('Robin').lines).toContain('Robin sets their own birthday.');
    expect(row('Léo').lines).toContain('Léo adds their birthday when they next open Keepsake.');
    // someone without an account has never opened it: "once they sign in", not "next"
    await show(household(anne, [anne, { ...leo, signsIn: false }], { mode: 'standalone' }));
    expect(row('Léo').lines).toContain('Léo adds their birthday once they sign in.');
    await show(household(anne, [anne, robin, leo, ada, tom]));
    // names no one who changes it: the kid may too (maySetBirthday), and the parents are on the line before it
    expect(row('Tom').lines).toContain('Tom’s birthday is changed on Tom’s page.');
    expect(row('Tom').lines.filter((l) => /\b(sets?|by) /.test(l) && l.includes('Tom’s birthday'))).toEqual([]);
    expect(document.body.textContent).not.toMatch(/only (she|he|they) can/i);
    // where the reader sets it, the button, and no reason
    expect(buttons('p_ada')).toEqual(['Change birthday (Ada)']);
    // your own is changed on "About you" alone (slice 4.8, one home), which your row opens: no button and no reason here
    expect(tools('p_anne')).toBeNull();
    expect(row('Anne').lines.filter((l) => /birthday is|sets? (their|your) own/.test(l))).toEqual([]);
    expect(document.querySelector('.ks-people > li[data-row="p_anne"] a')?.getAttribute('href')).toBe('/family/p_anne');
    await show(household({ ...anne, birthday: null }, [{ ...anne, birthday: null }, ada]));
    expect(tools('p_anne')).toBeNull();
    expect(document.body.textContent).not.toContain('Add your birthday');
    expect(row('Ada').lines.filter((l) => l.includes('birthday on'))).toEqual([]);
    expect(buttons('p_robin')).toEqual([]);
    expect(tools('p_robin')).toBeNull();
    await show(household(anne, [anne, { ...tom, managers: ['p_robin'] }, robin]));
    expect(row('Tom').lines).toContain('Tom’s birthday is changed on Tom’s page.');
    await setLocale('fr');
    await show(household(anne, [anne, robin, leo, ada, tom]));
    expect(row('Tom').lines).toContain('L’anniversaire de Tom se change sur sa page.');
    expect(row('Robin').lines).toContain('Robin règle son anniversaire.');
    // someone without an account adds it at their first sign-in, not "when they open Keepsake" (birthdayLater)
    await show(household(anne, [anne, { ...leo, signsIn: false }, { ...robin, birthday: null }], { mode: 'standalone' }));
    expect(row('Léo').lines).toContain('Léo ajoutera son anniversaire après sa première connexion.');
    expect(row('Robin').lines).toContain('Robin ajoutera son anniversaire en ouvrant Keepsake.');
  });

  it('a kid whose parents chosen have all since become kids has no parents, and no grown-up can change the birthday', async () => {
    // Léo was ticked as Tom's parent and is a kid now: managesKid refuses him, and the admin too while his row stays
    const leoKid = { ...leo, role: 'kid' as const };
    await show(household(anne, [anne, robin, leoKid, { ...tom, managers: ['p_leo'] }]));
    expect(row('Tom').lines[0]).toBe('Kid · No parents at the moment · birthday 1 June 2016');
    expect(row('Tom').lines).toContain('No grown-up can change Tom’s birthday until parents are chosen again.');
    expect(row('Tom').lines.filter((l) => l.includes('Léo'))).toEqual([]);
    // one of them still a grown-up: only that one is named, and the birthday is changed on Tom's page as usual
    await show(household(anne, [anne, robin, leoKid, { ...tom, managers: ['p_leo', 'p_robin'] }]));
    expect(row('Tom').lines[0]).toBe('Kid · Parents: Robin · birthday 1 June 2016');
    expect(row('Tom').lines).toContain('Tom’s birthday is changed on Tom’s page.');
    await setLocale('fr');
    await show(household(anne, [anne, robin, leoKid, { ...tom, managers: ['p_leo'] }]));
    expect(row('Tom').lines[0]).toBe('Enfant · Pas de parents pour le moment · anniversaire le 1 juin 2016');
    expect(row('Tom').lines).toContain('Aucun adulte ne peut changer l’anniversaire de Tom tant que des parents ne sont pas choisis à nouveau.');
  });

  it('standalone, says why an admin has no Reset passkeys', async () => {
    await show(household(anne, [anne, person('p_ida', 'Ida', 'admin'), robin], { mode: 'standalone' }));
    expect(row('Ida').lines).toContain('An admin who loses every device gets back in on the server, with keepsake recover.');
    expect(buttons('p_ida')).toEqual(['Sign out their devices (Ida)']);
    expect(buttons('p_robin')).toEqual(['Sign out their devices (Robin)', 'Reset passkeys (Robin)']);
    expect(row('Robin').lines.filter((l) => l.includes('keepsake recover'))).toEqual([]);
  });

  it('a kid\'s parents are a "Parents" group, with what parents do said apart and read with it', async () => {
    await show(household(anne, [anne, robin, leo, ada, tom]));
    const set = tools('p_tom')!.querySelector('fieldset')!;
    expect(set.querySelector('legend')?.textContent).toBe('Parents');
    const hint = document.getElementById(set.getAttribute('aria-describedby')!)!;
    expect(hint.textContent).toBe('They keep Tom’s list and say yes to the wishes others suggest. With none ticked, the admins do.');
    expect([...set.querySelectorAll('.ks-check label')].map((l) => l.textContent)).toEqual(['Anne (you)', 'Robin', 'Léo']);
    expect(document.body.textContent).not.toContain('none ticked: the admins');
  });

  it('the line under the people says removing is on their own page, which the row opens', async () => {
    await show(household(anne, [anne, robin], { mode: 'standalone' }));
    expect(document.body.textContent).toContain('Open someone to remove them: it is on their own page.');
    await show(household(anne, [anne, robin]));
    expect(document.body.textContent).toContain('Someone leaves the family in Home. Open a child added here to remove them.');
  });

  it('in French', async () => {
    await setLocale('fr');
    await show(household(anne, [anne, robin, ada]));
    expect(row('Ada').lines[0]).toBe('Enfant · pas de compte · Parents : vous · anniversaire le 12 décembre 2018');
    expect(row('Robin').lines).toContain('N’avait pas ouvert Keepsake dans le mois avant cette semaine');
    expect(row('Anne').title).toBe('Anne (vous)');
  });
});

describe('a kid is asked before signing out', () => {
  const press = async (label: string) => {
    const b = [...document.querySelectorAll('button, a')].find((x) => x.textContent?.trim() === label) as HTMLElement | undefined;
    if (!b) throw new Error(`no ${label}`);
    await act(async () => { b.click(); });
    await wait(5);
  };
  const dialog = () => plain(document.querySelector('dialog[open]')?.textContent);

  it('standalone: coming back takes their passkey; Stay signed in keeps them, Sign out signs them out', async () => {
    const out = vi.fn();
    await show(household(ada, [anne, ada], { mode: 'standalone' }), h(You, { onSignOut: out }));
    await press('Sign out');
    expect(dialog()).toContain('Sign out of Keepsake?');
    expect(dialog()).toContain('To come back, you need your passkey. A parent can help you sign in again.');
    await press('Stay signed in');
    expect(out).not.toHaveBeenCalled();
    await press('Sign out');
    const yes = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Sign out') as HTMLElement;
    await act(async () => { yes.click(); });
    await wait(5);
    expect(out).toHaveBeenCalledTimes(1);
  });

  it('on a kid\'s yes their parents are told first (slice 4.6b), and only then they sign out; Stay signed in tells nobody', async () => {
    const posts: string[] = [];
    const out = vi.fn(() => { posts.push('signed out'); });
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'POST') posts.push(url);
      return { status: 200, ok: true, type: 'basic', json: async () => (url.endsWith('/me/passkeys') ? { passkeys: [] } : {}) };
    });
    await show(household(ada, [anne, ada], { mode: 'standalone' }), h(You, { onSignOut: out }));
    await press('Sign out');
    expect(dialog()).toContain('Your parents are told that you signed out.');
    await press('Stay signed in');
    expect(posts).toEqual([]);
    await press('Sign out');
    const yes = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Sign out') as HTMLElement;
    await act(async () => { yes.click(); });
    await wait(5);
    expect(posts).toEqual(['/api/me/signing-out', 'signed out']);
  });

  it('Sign out everywhere tells a kid their parents are told (the server tells them, 4.6b review, finding 3), and not a grown-up', async () => {
    await show(household(ada, [anne, ada], { mode: 'standalone' }), h(You, { onSignOut: () => undefined }));
    await press('Sign out everywhere');
    expect(dialog()).toContain('Every device you are signed in on, this one too. Your passkeys stay: sign in again with one. Your parents are told that you signed out.');
    await press('Stay signed in');
    await show(household(robin, [anne, robin], { mode: 'standalone' }), h(You, { onSignOut: () => undefined }));
    await press('Sign out everywhere');
    expect(dialog()).toContain('Your passkeys stay: sign in again with one.');
    expect(dialog()).not.toContain('Your parents are told');
  });

  it('a grown-up signs out at once', async () => {
    const out = vi.fn();
    await show(household(robin, [anne, robin], { mode: 'standalone' }), h(You, { onSignOut: out }));
    const posts: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => { if (init.method === 'POST') posts.push(url); return { status: 200, ok: true, type: 'basic', json: async () => (url.endsWith('/me/passkeys') ? { passkeys: [] } : {}) }; });
    await press('Sign out');
    expect(document.querySelector('dialog[open]')).toBeNull();
    expect(out).toHaveBeenCalledTimes(1);
    expect(posts).toEqual([]);
  });

  it('under HomersLab: coming back is with the edge; Stay signed in stays', async () => {
    await show(household({ ...tom, managers: ['p_robin'] }, [robin, tom]), h(EdgeSignOut, { url: '/outpost.goauthentik.io/sign_out' }));
    await press('Sign out');
    expect(dialog()).toContain('To come back, you sign in with Home again. A parent can help you.');
    await press('Stay signed in');
    expect(document.querySelector('.ks-buttons a')?.textContent).toBe('Sign out');
  });

  it('in French, in the kid register', async () => {
    await setLocale('fr');
    await show(household(ada, [anne, ada], { mode: 'standalone' }), h(You, { onSignOut: () => undefined }));
    // the button too speaks to the kid (slice 2.3)
    await press('Me déconnecter');
    expect(dialog()).toContain('Te déconnecter de Keepsake ?');
    expect(dialog()).toContain('Pour revenir, il te faudra ta clé d’accès. Un parent peut t’aider à te reconnecter.');
  });
});

describe('public holidays (slice 6.2c)', () => {
  const calls: { method: string; url: string; body: unknown }[] = [];
  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const body = url.endsWith('/links') ? { links: [] } : url.endsWith('/celebrations') ? { upcoming: [], past: [] } : {};
      return { status: 200, ok: true, type: 'basic', json: async () => body };
    });
  });
  const section = () => [...document.querySelectorAll<HTMLElement>('section.sec')].find((x) => x.querySelector('h2')?.textContent === 'Public holidays')!;
  const lines = () => [...section().querySelectorAll('.row')].map((r) => plain(r.textContent));

  it('lists the server\'s country first, then the countries added, each removable, and adds one from a list by name', async () => {
    await show(household(anne, [anne, robin], { holidays: { on: true, country: 'IS', countries: ['SG'] } }));
    expect(lines().slice(0, 2)).toEqual(['IcelandWhere this server is (set on the server)', 'SingaporeRemove Singapore']);
    const select = section().querySelector('select')!;
    const names = [...select.options].map((o) => o.textContent);
    expect(names[0]).toBe('Choose a country');
    // neither the server's nor one added is offered again; the rest by name
    expect(names).not.toContain('Iceland');
    expect(names).not.toContain('Singapore');
    expect(names.slice(1, 4)).toEqual(['Afghanistan', 'Åland Islands', 'Albania']);
    const add = [...section().querySelectorAll('button')].find((b) => b.textContent === 'Add')!;
    expect(add.disabled).toBe(true);
    act(() => { select.value = 'FR'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { add.click(); });
    await wait(10);
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([{ method: 'PATCH', url: '/api/household', body: { holidayCountries: ['SG', 'FR'] } }]);
    const remove = [...section().querySelectorAll('button')].find((b) => plain(b.textContent) === 'Remove Singapore')!;
    await act(async () => { remove.click(); });
    await wait(10);
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toEqual({ holidayCountries: [] });
    expect(plain(section().querySelector('.group-foot')?.textContent)).toMatch(/^Read from Google about once a month/);
  });

  it('says when there is no country yet, offers no more than ten, and only says so when calendars are off', async () => {
    await show(household(anne, [anne], { holidays: { on: true, country: null, countries: [] } }));
    expect(lines()[0]).toBe('No country yet: Keepsake works festivals’ dates out itself until one is added.');
    await show(household(anne, [anne], { holidays: { on: true, country: 'JP', countries: ['IS', 'SG', 'FR', 'DE', 'AT', 'IT', 'ES', 'PT', 'NL', 'BE'] } }));
    expect(section().querySelector('select')).toBeNull();
    expect(plain(section().querySelector('.group-foot')?.textContent)).toMatch(/^At most 10 countries besides this server’s\. Read from Google/);
    await show(household(anne, [anne], { holidays: { on: false, country: null, countries: [] } }));
    expect(lines()).toEqual(['Public holiday calendars are off on this server: Keepsake works festivals’ dates out itself, or asks whoever hosts them.']);
    expect(section().querySelector('button, select')).toBeNull();
  });
});
