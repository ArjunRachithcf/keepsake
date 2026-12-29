// @vitest-environment happy-dom
// Notices lead somewhere and reminders say when (slice 1.6). Every kind of notice contracts/openapi.yaml lets the server
// send has a sentence and a destination in this release: a page of the app (one the router knows) or, for one's own
// sign-in, the account sheet; a test fails for a kind added without one. A reminder names its celebration and how far
// off it is; a draw's notice says when everyone opens theirs; following a notice marks it read. "Remind me" says when
// its next reminder comes, with the celebration to put in one's calendar, and its footer says how it comes. Fictional
// names only.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Notice } from '../src/api';
import { AccountContext } from '../src/account';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { ACCOUNT, NoticesGroup, noticeText, RemindMe } from '../src/notify';
import { Unwrap } from '../src/unwrap';
import { parse, pathOf } from '../src/router';
import { currentToast, dismissToast } from '../src/toast';
import { fromZoned, setTimeZone } from '../src/format';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

// a path, not a URL: happy-dom's URL is not the one node:fs takes
const spec = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../contracts/openapi.yaml'), 'utf8');
/** The kinds the server may send, as the contract lists them. */
const KINDS = /\n {4}Notice:\n[^]*?\n {8}kind: \{ type: string, enum: \[([^\]]+)\]/.exec(spec)![1]!.split(',').map((k) => k.trim()) as Notice['kind'][];

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { ...anne, id: 'p_leo', name: 'Léo' };
const household = { me: anne, people: [anne, leo], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const isMe = (id: string | undefined) => id === 'p_anne';
const xmas = { id: 'c_x', name: 'Christmas' };
const n = (kind: Notice['kind'], over: Partial<Notice> = {}) =>
  ({ id: 'n1', kind, on: '2026-11-26', read: false, celebration: null, person: null, question: null, by: null, guest: null, opensAt: null, wish: null, did: kind === 'kid_did' ? 'removed' : null, was: null, word: null, ...over }) as Notice;
/** What a kid may do alone, as the contract lists it (`Notice.did`, slices 4.6a and 4.6b). */
const DIDS = /\n {8}did: \{ type: \[string, 'null'\], enum: \[([^\]]+)\]/.exec(spec)![1]!.split(',').map((k) => k.trim()).filter((d) => d !== 'null') as NonNullable<Notice['did']>[];

let root: Root;
let calls: { url: string; method: string; body: unknown }[];
let answers: Record<string, unknown>;
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = []; answers = {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const path = url.replace(/^\/api/, '');
    return { status: 200, ok: true, json: async () => answers[path] ?? null };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); dismissToast(); setReader({ kid: false }); await setLocale('en'); });
const show = (el: ReturnType<typeof h>, account = () => undefined) => act(() => root.render(
  h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(AccountContext.Provider, { value: account }, el))));

describe('every kind of notice leads somewhere', () => {
  it('the contract lists the kinds', () => expect(KINDS).toEqual(expect.arrayContaining(['remind', 'draw', 'say_thanks', 'thanked', 'sessions_ended'])));

  it.each(KINDS)('%s: a sentence and a page (or, for one\'s own sign-in, the account), with or without what it is about', (kind) => {
    for (const person of [anne, leo, null]) {
      for (const celebration of [xmas, null]) {
        const x = noticeText(n(kind, { person: person && { id: person.id, name: person.name }, celebration, by: { id: 'p_leo', name: 'Léo' }, guest: 'Ada' }), isMe);
        expect(x, `${kind} ${person?.id} ${celebration?.id}`).not.toBeNull();
        expect(x!.text.length).toBeGreaterThan(0);
        if (x!.to === ACCOUNT) expect(['reset_asked', 'signin_reset', 'sessions_ended'].includes(kind) && person === anne, `${kind} to the account`).toBe(true);
        else expect(pathOf(parse(x!.to)), `${kind} ${x!.to}`).toBe(x!.to);
      }
    }
  });

  it('gifts to thank for lead to what you received; a thank-you, to what you gave', () => {
    expect(noticeText(n('say_thanks', { celebration: xmas }), isMe)).toEqual({ text: 'The gifts for Christmas are here: say thank you', to: '/wishes/received' });
    expect(noticeText(n('thanked', { person: { id: 'p_leo', name: 'Léo' } }), isMe)).toEqual({ text: 'Léo thanked you', to: '/wishes/given' });
  });
});

describe('every notice is in the reader\'s language (review: the catalogue, EN and FR)', () => {
  const by = { id: 'p_leo', name: 'Léo' };
  it('English, as before; an unnamed admin', () => {
    expect(noticeText(n('reveal', { celebration: xmas }), isMe)!.text).toBe('Christmas: everyone’s draw is shown now');
    expect(noticeText(n('reset_asked', { person: anne, by }), isMe)!.text).toBe('Léo asked to reset your sign-in: if you did not lose your devices, call it off');
    expect(noticeText(n('signin_reset', { person: anne }), isMe)!.text).toBe('Your sign-in was reset by an admin: confirm it was you to open your draws');
    expect(noticeText(n('sessions_ended', { person: leo }), isMe)!.text).toBe('Someone signed Léo out everywhere');
    expect(noticeText(n('link_asked', { celebration: xmas, guest: 'Ada' }), isMe)!.text).toBe('Ada asked for a new link to Christmas’s draw');
  });
  it('every kind\'s sentence is French in French, with no English left', async () => {
    await setLocale('fr');
    const fr = (kind: Notice['kind'], over: Partial<Notice>) => noticeText(n(kind, over), isMe)!.text;
    expect(fr('reveal', { celebration: { id: 'c_x', name: 'Noël' } })).toBe('Noël\u00a0: le tirage de chacun est visible maintenant');
    expect(fr('reset_asked', { person: anne, by })).toBe('Léo a demandé de réinitialiser votre connexion\u00a0: si vous n’avez pas perdu vos appareils, annulez-la');
    expect(fr('signin_reset', { person: leo })).toBe('La connexion de Léo a été réinitialisée par un admin');
    expect(fr('sessions_ended', { person: anne, by })).toBe('Léo a fermé toutes vos connexions');
    expect(fr('link_asked', { person: anne, guest: 'Ada' })).toBe('Ada a demandé un nouveau lien vers les souhaits d’Anne');
    for (const kind of KINDS) {
      for (const person of [anne, leo, null]) {
        const text = fr(kind, { person, celebration: { id: 'c_x', name: 'Noël' }, by, guest: 'Ada' });
        expect(text, `${kind} ${person?.id}`).not.toMatch(/\b(the|is|was|asked|your|signed|draw|wishes|new link|went up|chosen|suits|thanked)\b/i);
      }
    }
    setReader({ kid: true });
    expect(fr('day_asked', { celebration: { id: 'c_x', name: 'Noël' } })).toBe('Quel jour te convient pour Noël\u00a0?');
  });
});

describe('a reminder names its celebration and how far off it is', () => {
  const remind = (on: string, person: Notice['person'] = null) => noticeText(n('remind', { celebration: xmas, person, on }), isMe);
  it('in days, tomorrow, today, or behind; a "Remind me" leads to its person\'s page, one\'s own to the celebration', () => {
    expect(remind('2026-11-29')).toEqual({ text: 'Christmas is in 3 days', to: '/celebrations/c_x' });
    expect(remind('2026-11-27')!.text).toBe('Christmas is tomorrow');
    expect(remind('2026-11-26')!.text).toBe('Christmas is today');
    expect(remind('2026-11-24')!.text).toBe('Christmas was 2 days ago');
    expect(remind('2026-12-10', { id: 'p_leo', name: 'Léo' })).toEqual({ text: 'Christmas is in 14 days: Léo’s wishes', to: '/family/p_leo' });
  });
  it('in French', async () => {
    await setLocale('fr');
    expect(remind('2026-12-10', { id: 'p_leo', name: 'Léo' })!.text).toBe('Christmas est dans 14 jours\u00a0: les souhaits de Léo');
    expect(remind('2026-11-27', { id: 'p_anne', name: 'Anne' })!.text).toBe('Christmas est demain\u00a0: les souhaits d’Anne');
    expect(remind('2026-11-25')!.text).toBe('Christmas était hier');
  });
});

describe('a draw\'s notice says when everyone opens theirs', () => {
  it('while that is to come; else "open yours"', () => {
    const at = noticeText(n('draw', { celebration: xmas, opensAt: '2026-12-20T18:00:00.000Z' }), isMe)!.text;
    expect(at).toMatch(/^Names are drawn for Christmas\. Everyone opens theirs at once: .*20 Dec 2026.*\.$/);
    expect(at).not.toMatch(/open yours/);
    expect(noticeText(n('draw', { celebration: xmas }), isMe)!.text).toBe('Names are drawn for Christmas: open yours');
  });
  it('a kid reads French in the familiar form', async () => {
    await setLocale('fr');
    setReader({ kid: true });
    expect(noticeText(n('draw', { celebration: { id: 'c_x', name: 'Noël' } }), isMe)!.text).toBe('Les noms sont tirés pour Noël\u00a0: ouvre le tien');
  });
});

describe('following a notice marks it read', () => {
  it('a link marks only its own notice; one already read sends nothing; one\'s own sign-in opens the account sheet', async () => {
    answers['/notices'] = { notices: [n('say_thanks', { id: 'n_thanks', celebration: xmas }), n('sessions_ended', { id: 'n_out', person: { id: 'p_anne', name: 'Anne' }, by: { id: 'p_leo', name: 'Léo' } }), n('thanked', { id: 'n_old', read: true, person: { id: 'p_leo', name: 'Léo' } })], unread: 2 };
    const account = vi.fn();
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })), account);
    await wait(10);
    const link = document.querySelector<HTMLAnchorElement>('a[href="/wishes/received"]')!;
    expect(link.textContent).toContain('The gifts for Christmas are here: say thank you');
    await act(async () => link.click());
    expect(calls.filter((c) => c.url === '/api/notices/read')).toEqual([{ url: '/api/notices/read', method: 'POST', body: { id: 'n_thanks' } }]);
    const out = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('signed you out everywhere'))!;
    await act(async () => out.click());
    expect(account).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.url === '/api/notices/read').map((c) => c.body)).toEqual([{ id: 'n_thanks' }, { id: 'n_out' }]);
  });
  it('one that leads to My wishes, where the group is, is no longer new there at once (PR #58 review)', async () => {
    answers['/notices'] = { notices: [n('birthday_asked', { id: 'n_asked', person: { id: 'p_leo', name: 'Léo' } }), n('say_thanks', { id: 'n_thanks', celebration: xmas })], unread: 2 };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    expect(document.body.textContent).toContain('New · 2');
    const home = document.querySelector<HTMLAnchorElement>('a[href="/"]')!;
    await act(async () => home.click());
    expect(calls.filter((c) => c.url === '/api/notices/read').map((c) => c.body)).toEqual([{ id: 'n_asked' }]);
    expect(document.querySelector('a[href="/"]')).toBeNull();
    expect(document.body.textContent).toContain('New · 1');
    expect(document.querySelector('a[href="/wishes/received"]')).not.toBeNull();
  });
});

describe('what became of a suggestion, or of a kid\'s waiting wish (slice 5.1b)', () => {
  const kid = { id: 'p_leo', name: 'Léo' };
  const kite = { id: 'w_kite', name: 'A dragon kite' };
  it('to whoever suggested it: the no with its word, never who said it, and the yes, on its person\'s page; in French too', async () => {
    expect(noticeText(n('suggestion_declined', { person: kid, wish: kite }), isMe)).toEqual({ text: 'A dragon kite won’t go on Léo’s list', to: '/family/p_leo' });
    expect(noticeText(n('suggestion_declined', { person: kid, wish: kite, word: 'Too windy' }), isMe)!.text).toBe('A dragon kite won’t go on Léo’s list: “Too windy”');
    expect(noticeText(n('suggestion_approved', { person: kid, wish: kite }), isMe)).toEqual({ text: 'A dragon kite is on Léo’s list now: will you get it?', to: '/family/p_leo' });
    await setLocale('fr');
    expect(noticeText(n('suggestion_declined', { person: anne, wish: kite, word: 'Trop de vent' }), isMe)!.text).toBe('«\u00a0A dragon kite\u00a0» n’ira pas sur la liste d’Anne\u00a0: «\u00a0Trop de vent\u00a0»');
    expect(noticeText(n('suggestion_approved', { person: kid, wish: kite }), isMe)!.text).toBe('«\u00a0A dragon kite\u00a0» est sur la liste de Léo\u00a0: vous l’offrez\u00a0?');
  });
  it('to a suggester who gives it already (slice 5.1c: "I\'ll get it myself if it\'s a yes"), it says so instead of asking', async () => {
    expect(noticeText(n('suggestion_approved', { person: kid, wish: kite, gettingIt: true }), isMe)).toEqual({ text: 'A dragon kite is on Léo’s list now, and you’re getting it', to: '/family/p_leo' });
    await setLocale('fr');
    expect(noticeText(n('suggestion_approved', { person: anne, wish: kite, gettingIt: true }), isMe)!.text).toBe('«\u00a0A dragon kite\u00a0» est sur la liste d’Anne, et c’est vous qui l’offrez');
  });
  it('a kid who suggested it is not asked to get it: kids make no claims', async () => {
    setReader({ kid: true });
    expect(noticeText(n('suggestion_approved', { person: kid, wish: kite }), isMe)!.text).toBe('A dragon kite is on Léo’s list now');
    await setLocale('fr');
    expect(noticeText(n('suggestion_approved', { person: kid, wish: kite }), isMe)!.text).toBe('«\u00a0A dragon kite\u00a0» est sur la liste de Léo');
  });
  it('to a kid: a parent\'s yes, or no with who said it and the word, leading home; "tu" in French', async () => {
    setReader({ kid: true });
    expect(noticeText(n('wish_approved', { person: kid, wish: kite }), isMe)).toEqual({ text: 'A dragon kite is on your list now', to: '/' });
    expect(noticeText(n('wish_declined', { person: kid, wish: kite, by: anne, word: 'We have one' }), isMe)).toEqual({ text: 'Anne said no to A dragon kite: “We have one”', to: '/' });
    expect(noticeText(n('wish_declined', { person: kid, wish: kite }), isMe)!.text).toBe('A grown-up said no to A dragon kite');
    await setLocale('fr');
    expect(noticeText(n('wish_approved', { person: kid, wish: kite }), isMe)!.text).toBe('«\u00a0A dragon kite\u00a0» est sur ta liste maintenant');
    expect(noticeText(n('wish_declined', { person: kid, by: anne }), isMe)!.text).toBe('Anne a dit non à un de tes souhaits');
  });
  it('a giver hears who took a wish off a kid\'s list when it was a parent', async () => {
    expect(noticeText(n('claim_lost', { person: kid, wish: kite, by: anne }), isMe)).toEqual({ text: 'Anne took A dragon kite off Léo’s list: give it anyway, or let it go', to: '/family/p_leo' });
    await setLocale('fr');
    expect(noticeText(n('claim_lost', { person: kid, wish: kite, by: anne }), isMe)!.text).toBe('Anne a retiré «\u00a0A dragon kite\u00a0» de la liste de Léo\u00a0: offrez-le quand même, ou laissez tomber');
  });
});

describe('a kid acted alone (slice 4.6a)', () => {
  const kid = { id: 'p_leo', name: 'Léo' };
  const kite = { id: 'w_kite', name: 'A dragon kite' };
  it('to a parent: what the kid removed, on the kid\'s page; to a giver: give it anyway or let it go; a `did` this release does not know says nothing', async () => {
    expect(noticeText(n('kid_did', { person: kid, wish: kite }), isMe)).toEqual({ text: 'Léo removed A dragon kite from their list', to: '/family/p_leo' });
    expect(noticeText(n('claim_lost', { person: kid, wish: kite }), isMe)).toEqual({ text: 'Léo took A dragon kite off their list: give it anyway, or let it go', to: '/family/p_leo' });
    expect(noticeText(n('kid_did', { person: kid, wish: kite, did: 'juggled' as unknown as Notice['did'] }), isMe)).toBeNull();
    await setLocale('fr');
    expect(noticeText(n('kid_did', { person: kid, wish: kite }), isMe)!.text).toBe('Léo a retiré «\u00a0A dragon kite\u00a0» de sa liste');
    expect(noticeText(n('claim_lost', { person: kid, wish: kite }), isMe)!.text).toBe('Léo a retiré «\u00a0A dragon kite\u00a0» de sa liste\u00a0: offrez-le quand même, ou laissez tomber');
  });
  it('"Put it back" lists it again and marks the notice seen; "Fine" only marks it seen', async () => {
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_kite', person: kid, wish: kite }), n('kid_did', { id: 'n_ball', person: kid, wish: { id: 'w_ball', name: 'A ball' } })], unread: 2 };
    answers['/wishes/w_kite/restore'] = { id: 'w_kite', state: 'listed' };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    await act(async () => button('Put it back: A dragon kite, on Léo’s list').click());
    await wait(10);
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.url, c.body])).toEqual([['/api/wishes/w_kite/restore', undefined], ['/api/notices/read', { id: 'n_kite' }]]);
    expect(currentToast()?.text).toBe('A dragon kite is back on Léo’s list.');
    await act(async () => button('Fine: A ball stays off Léo’s list').click());
    await wait(10);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/wishes/w_kite/restore', '/api/notices/read', '/api/notices/read']);
    expect(calls.filter((c) => c.method === 'POST').at(-1)?.body).toEqual({ id: 'n_ball' });
  });
  const ball = { id: 'w_ball', name: 'A ball' };
  const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  it('a second tap on "Put it back" sends nothing while the first waits (4.6a review, finding 3)', async () => {
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_kite', person: kid, wish: kite })], unread: 1 };
    answers['/wishes/w_kite/restore'] = { id: 'w_kite', state: 'listed' };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    await act(async () => { button('Put it back: A dragon kite, on Léo’s list').click(); button('Put it back: A dragon kite, on Léo’s list').click(); });
    await wait(10);
    expect(calls.filter((c) => c.url === '/api/wishes/w_kite/restore')).toHaveLength(1);
    expect(currentToast()?.text).toBe('A dragon kite is back on Léo’s list.');
  });
  it('"Fine" asks for no list again, which could answer before the mark is in and bring the row back (finding 4)', async () => {
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_ball', person: kid, wish: ball })], unread: 1 };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    const gets = calls.filter((c) => c.url === '/api/notices' && c.method === 'GET').length;
    await act(async () => button('Fine: A ball stays off Léo’s list').click());
    await wait(10);
    expect(calls.filter((c) => c.url === '/api/notices' && c.method === 'GET')).toHaveLength(gets);
    expect(button('Fine: A ball stays off Léo’s list')).toBeNull();
  });
  it('the focus goes on to the next row once a row is done with, then to "Earlier news" (finding 6)', async () => {
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_kite', person: kid, wish: kite }), n('kid_did', { id: 'n_ball', person: kid, wish: ball })], unread: 2 };
    answers['/wishes/w_kite/restore'] = { id: 'w_kite', state: 'listed' };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    // put back, the kite's notice points at nothing: the server no longer sends it
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_ball', person: kid, wish: ball })], unread: 1 };
    await act(async () => button('Put it back: A dragon kite, on Léo’s list').click());
    await wait(10);
    expect(document.activeElement).toBe(button('Put it back: A ball, on Léo’s list'));
    await act(async () => button('Fine: A ball stays off Léo’s list').click());
    await wait(10);
    expect(document.activeElement?.textContent).toBe('Earlier news');
  });
});

describe('a kid acted alone, b (slice 4.6b)', () => {
  const kid = { id: 'p_leo', name: 'Léo' };
  const kite = { id: 'w_kite', name: 'A dragon kite' };
  const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  it('the contract lists what a kid does alone', () => expect(DIDS).toEqual(['removed', 'edited', 'declined', 'birthday', 'profile', 'show_age', 'thanked', 'signed_out']));
  it.each(DIDS)('%s: a sentence that leads to the kid\'s page, with or without the wish, in English and in French with no English left', async (did) => {
    for (const wish of [kite, null]) {
      expect(noticeText(n('kid_did', { did, person: kid, wish }), isMe), `${did} ${wish?.id}`).toEqual({ text: expect.stringContaining('Léo'), to: '/family/p_leo' });
    }
    await setLocale('fr');
    for (const wish of [kite, null]) {
      expect(noticeText(n('kid_did', { did, person: kid, wish, was: 'A kite' }), isMe)!.text, did).not.toMatch(/\b(the|their|changed|removed|said|wrote|signed|list|age)\b/i);
    }
  });
  it('in English: a change names the earlier name when it renamed the wish', () => {
    const say = (over: Partial<Notice>) => noticeText(n('kid_did', { person: kid, ...over }), isMe)!.text;
    expect(say({ did: 'edited', wish: kite })).toBe('Léo changed A dragon kite on their list');
    expect(say({ did: 'edited', wish: kite, was: 'A kite' })).toBe('Léo changed A kite to A dragon kite on their list');
    expect(say({ did: 'declined', wish: kite })).toBe('Léo said no to A dragon kite, a suggestion for them');
    expect(say({ did: 'birthday' })).toBe('Léo changed their birthday');
    expect(say({ did: 'profile' })).toBe('Léo changed their sizes, likes or “Please no”');
    expect(say({ did: 'show_age' })).toBe('Léo changed whether others see their age');
    expect(say({ did: 'thanked', wish: kite })).toBe('Léo wrote a thank-you for A dragon kite');
    expect(say({ did: 'signed_out' })).toBe('Léo signed out of Keepsake on a device');
  });
  it('"Undo the change" on a changed wish and on the profile undoes it from the notice and marks it seen; "Fine" only marks it seen', async () => {
    answers['/notices'] = { notices: [
      n('kid_did', { id: 'n_edit', did: 'edited', person: kid, wish: kite, was: 'A kite' }),
      n('kid_did', { id: 'n_prof', did: 'profile', person: kid }),
      n('kid_did', { id: 'n_bday', did: 'birthday', person: kid }),
    ], unread: 3 };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    // the birthday has nothing to take back: it is a link to the kid's page, where it can be corrected
    expect(document.querySelector('a[href="/family/p_leo"]')?.textContent).toContain('Léo changed their birthday');
    await act(async () => button('Undo Léo’s change to A dragon kite').click());
    await wait(10);
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.url, c.body])).toEqual([['/api/notices/n_edit/undo', undefined], ['/api/notices/read', { id: 'n_edit' }]]);
    expect(currentToast()?.text).toBe('A kite reads as before on Léo’s list.');
    await act(async () => button('Undo Léo’s change to their sizes, likes and “Please no”').click());
    await wait(10);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url).slice(2)).toEqual(['/api/notices/n_prof/undo', '/api/notices/read']);
    expect(currentToast()?.text).toBe('Léo’s sizes, likes and “Please no” read as before.');
  });
  it('a declined suggestion is brought back as on the kid\'s page; a refused undo leaves the notice new, with the refusal said', async () => {
    answers['/notices'] = { notices: [n('kid_did', { id: 'n_no', did: 'declined', person: kid, wish: kite }), n('kid_did', { id: 'n_edit', did: 'edited', person: kid, wish: kite })], unread: 2 };
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(10);
    await act(async () => button('Bring back: A dragon kite').click());
    await wait(10);
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/wishes/w_kite/restore', '/api/notices/read']);
    expect(currentToast()?.text).toBe('A dragon kite is back, waiting for a yes.');
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: undefined });
      return url.endsWith('/undo') ? { status: 409, ok: false, json: async () => ({ error: 'there is nothing to undo any more: it was undone or changed again', code: 'undo_gone' }) }
        : { status: 200, ok: true, json: async () => (url.endsWith('/notices') ? answers['/notices'] : null) };
    });
    await act(async () => button('Undo Léo’s change to A dragon kite').click());
    await wait(10);
    expect(currentToast()?.text).toBe('There is nothing to undo any more: it was undone, or changed again since.');
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url).slice(2)).toEqual(['/api/notices/n_edit/undo']);
    expect(button('Undo Léo’s change to A dragon kite')).not.toBeNull();
  });
});

describe('"Remind me" says when, and how it comes', () => {
  const party = { id: 'c_x', name: 'Christmas', nextDate: '2026-12-24', time: null, place: null } as unknown as Celebration;
  const remindMe = () => show(h('ul', null, h(RemindMe, { personId: 'p_leo', name: 'Léo', days: null, celebrations: [party], onChanged: () => undefined })));
  const choose = async (v: string) => {
    const select = document.querySelector('select')!;
    await act(async () => { select.value = v; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(0);
  };

  it('saved: a toast, the next reminder\'s day and celebration, and that celebration for one\'s calendar', async () => {
    answers['/push'] = { available: true, publicKey: 'k' };
    answers['/people/p_leo/reminder'] = { days: 7, next: { celebration: { id: 'c_x', name: 'Christmas' }, date: '2026-12-24', on: '2026-12-17', at: '2026-12-17T08:00:00.000Z' } };
    remindMe();
    await wait(10);
    expect(document.body.textContent).toContain('At 08:00, a notification on your devices that have them turned on, and a note on My wishes, before each of Léo’s celebrations. Nobody else sees it.');
    expect(document.body.textContent).not.toContain('does not send notifications');
    await choose('7');
    expect(calls.find((c) => c.method === 'PUT')).toEqual({ url: '/api/people/p_leo/reminder', method: 'PUT', body: { days: 7 } });
    expect(currentToast()?.text).toBe('Reminder saved.');
    expect(document.body.textContent).toContain('The next reminder comes on 17 Dec at 08:00, for Christmas on 24 December.');
    expect([...document.querySelectorAll('button')].map((b) => b.textContent)).toContain('To my calendar');
  });

  it('"To my calendar" offers the celebration as its page does: one day, the same in the file and at Google, also when the next reminder is a year on (review)', async () => {
    answers['/push'] = { available: false, publicKey: null };
    answers['/people/p_leo/reminder'] = { days: 7, next: { celebration: { id: 'c_x', name: 'Christmas' }, date: '2027-12-24', on: '2027-12-17', at: '2027-12-17T08:00:00.000Z' } };
    const timed = { ...party, time: { from: '18:00', to: '22:00' } } as unknown as Celebration;
    show(h('ul', null, h(RemindMe, { personId: 'p_leo', name: 'Léo', days: null, celebrations: [timed], onChanged: () => undefined })));
    await wait(10);
    await choose('7');
    const add = [...document.querySelectorAll('button')].find((b) => b.textContent === 'To my calendar')!;
    await act(async () => add.click());
    await wait(10);
    const google = new URL([...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.href.startsWith('https://calendar.google.com'))!.href);
    expect(google.searchParams.get('dates')).toBe('20261224T180000/20261224T220000');
    expect([...document.querySelectorAll<HTMLAnchorElement>('a')].map((a) => a.getAttribute('href'))).toContain('/api/celebrations/c_x/event.ics');
    expect(document.body.textContent).toContain('Add Christmas');
  });

  it('the sheet is in French in French', async () => {
    await setLocale('fr');
    answers['/push'] = { available: false, publicKey: null };
    answers['/people/p_leo/reminder'] = { days: 7, next: { celebration: { id: 'c_x', name: 'Noël' }, date: '2026-12-24', on: '2026-12-17', at: '2026-12-17T08:00:00.000Z' } };
    remindMe();
    await wait(10);
    await choose('7');
    await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Dans mon agenda')!.click());
    await wait(10);
    for (const s of ['Ajouter «\u00a0Christmas\u00a0»', 'Fichier d’agenda', 'Google Agenda', 'Ajouté une fois, il reste tel quel']) expect(document.body.textContent).toContain(s);
    expect(document.body.textContent).not.toMatch(/Calendar file|Added once|Opens filled in/);
  });

  it('off: a toast and no line; without notifications here, the footer says so', async () => {
    answers['/push'] = { available: false, publicKey: null };
    answers['/people/p_leo/reminder'] = { days: null, next: null };
    remindMe();
    await wait(10);
    expect(document.body.textContent).toContain('At 08:00, a note on My wishes before each of Léo’s celebrations. Nobody else sees it. This Keepsake does not send notifications.');
    await choose('');
    expect(currentToast()?.text).toBe('Reminder off.');
    expect(document.body.textContent).not.toContain('next reminder');
  });

  it('nothing coming: it says so', async () => {
    answers['/push'] = { available: true, publicKey: 'k' };
    answers['/people/p_leo/reminder'] = { days: 3, next: null };
    remindMe();
    await wait(10);
    await choose('3');
    expect(document.body.textContent).toContain('Léo has no celebration coming, so no reminder is due yet.');
  });

  it('today\'s batch due and not run yet (the server says it comes now): "shortly", never 08:00 already past (PR #58 review)', async () => {
    answers['/push'] = { available: true, publicKey: 'k' };
    // The household's zone known, and this device's own (one clock in the line, wherever the tests run).
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    setTimeZone(here);
    const batch = fromZoned('2026-12-17T08:00', here);
    try {
      answers['/people/p_leo/reminder'] = { days: 14, next: { celebration: { id: 'c_x', name: 'Christmas' }, date: '2026-12-24', on: '2026-12-17', at: new Date(Date.parse(batch) + 2 * 3_600_000).toISOString() } };
      remindMe();
      await wait(10);
      await choose('14');
      expect(document.body.textContent).toContain('The next reminder comes shortly, for Christmas on 24 December.');
      expect(document.body.textContent).not.toContain('08:00, for');
      // At the hour itself, as the server says when the batch is still to come: the hour.
      answers['/people/p_leo/reminder'] = { days: 7, next: { celebration: { id: 'c_x', name: 'Christmas' }, date: '2026-12-24', on: '2026-12-17', at: batch } };
      await choose('7');
      expect(document.body.textContent).toContain('The next reminder comes on 17 Dec at 08:00, for Christmas on 24 December.');
    } finally { setTimeZone(null); }
  });
});

describe('the wrapped gift\'s name holds the words it shows (PR #58 review: WCAG 2.5.3 Label in Name)', () => {
  const gift = (id: string) => ({ wish: { id, name: 'A kite', personId: 'p_anne' }, from: [], on: '2026-11-26', sent: null }) as never;
  const unwrap = (gifts: never[]) => show(h(Unwrap, { gifts, current: null, onOpen: () => undefined, onNext: () => undefined, onAll: () => undefined, onChanged: () => undefined }));
  /** The button's visible words and its accessible name: the name must begin with the words, so "tap Tap to unwrap" finds it. */
  const tap = () => {
    const b = document.querySelector<HTMLButtonElement>('.ks-gift-tap')!;
    const name = b.getAttribute('aria-label')!;
    expect(name.startsWith(b.textContent!), `"${name}" begins with "${b.textContent}"`).toBe(true);
    return name;
  };
  it('one: the caption; more: and how many are still wrapped', async () => {
    unwrap([gift('w1')]);
    expect(document.querySelector('.ks-gift-tap')!.textContent).toBe('Tap to unwrap');
    expect(tap()).toBe('Tap to unwrap');
    unwrap([gift('w1'), gift('w2'), gift('w3')]);
    expect(tap()).toBe('Tap to unwrap, 3 still wrapped');
    expect(document.querySelector('section')!.getAttribute('aria-label')).toBe('Gifts to unwrap');
  });
  it('in French, and in the familiar form a kid reads', async () => {
    await setLocale('fr');
    unwrap([gift('w1'), gift('w2')]);
    expect(tap()).toBe('Touchez pour ouvrir, 2 encore emballés');
    expect(document.body.textContent).toContain('Tout ouvrir');
    setReader({ kid: true });
    unwrap([gift('w1')]);
    expect(tap()).toBe('Touche pour ouvrir');
    unwrap([gift('w1'), gift('w2')]);
    expect(tap()).toBe('Touche pour ouvrir, 2 encore emballés');
  });
});
