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
import { parse, pathOf } from '../src/router';
import { currentToast, dismissToast } from '../src/toast';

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
  ({ id: 'n1', kind, on: '2026-11-26', read: false, celebration: null, person: null, question: null, by: null, guest: null, opensAt: null, ...over }) as Notice;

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
    expect(remind('2026-12-10', { id: 'p_leo', name: 'Léo' })!.text).toBe('Christmas est dans 14 jours : les souhaits de Léo');
    expect(remind('2026-11-27', { id: 'p_anne', name: 'Anne' })!.text).toBe('Christmas est demain : les souhaits d’Anne');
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
    expect(noticeText(n('draw', { celebration: { id: 'c_x', name: 'Noël' } }), isMe)!.text).toBe('Les noms sont tirés pour Noël : ouvre le tien');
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
});
