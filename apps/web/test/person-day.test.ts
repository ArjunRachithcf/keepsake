// @vitest-environment happy-dom
// A time zone per person on the web (slice 3.5, ADR 0017): the person's saved zone follows this device while it is
// automatic (sent only while the settings still say so, never over a zone chosen by hand), and the days the page counts
// itself (the countdown's day, "today" on a birthday, how far off a reminder's day is) are the reader's own, as the
// server's `daysUntil` is; the household's day stays every rule's, and a guest's.
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Notice, Settings, SettingsPatch, Wish } from '../src/api';
import { followDeviceZone } from '../src/account';
import { App } from '../src/App';
import { isBirthdayToday } from '../src/blocks';
import { countedIn } from '../src/countdown';
import { drawMayStart } from '../src/draw';
import { houseToday, myToday, myZone, setDeviceZone, setTimeZone, timeZone } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 18:30 on 24 December in Zurich, 02:30 on the 25th in Tokyo
const EVE = new Date('2026-12-24T17:30:00.000Z');
const AUTO: Settings = { language: null, timeZone: null, timeZoneAuto: true, currency: null, nightPush: false, kidNotices: true };

afterEach(async () => { vi.useRealTimers(); vi.unstubAllGlobals(); setTimeZone(null); setDeviceZone(undefined); localStorage.clear(); await setLocale('en'); });

describe('the saved zone follows this device while it is automatic', () => {
  const run = (me: { id: string; timeZone?: string | null }, saved: Settings | Error, here = 'Asia/Tokyo') => {
    const sent: SettingsPatch[] = [];
    let reads = 0;
    const done = followDeviceZone(me, async () => { reads += 1; if (saved instanceof Error) throw saved; return saved; }, async (p) => { sent.push(p); }, here);
    return done.then((moved) => ({ moved, sent, reads }));
  };

  it('sends this device\'s zone, saying automatic, when the settings still say automatic', async () => {
    expect(await run({ id: 'p_a', timeZone: null }, AUTO)).toEqual({ moved: true, sent: [{ timeZone: 'Asia/Tokyo', timeZoneAuto: true }], reads: 1 });
    // a zone from another device, still automatic: this device's now
    expect(await run({ id: 'p_b', timeZone: 'Europe/Zurich' }, { ...AUTO, timeZone: 'Europe/Zurich' })).toMatchObject({ moved: true, sent: [{ timeZone: 'Asia/Tokyo', timeZoneAuto: true }] });
  });

  it('never over a zone chosen by hand (the settings are read again first), and asks nothing when the zone is this device\'s', async () => {
    expect(await run({ id: 'p_c', timeZone: 'Europe/Zurich' }, { ...AUTO, timeZone: 'Europe/Zurich', timeZoneAuto: false })).toEqual({ moved: false, sent: [], reads: 1 });
    // the household's answer is older than a choice made since on another device: the settings say so
    expect(await run({ id: 'p_d', timeZone: null }, { ...AUTO, timeZone: 'Atlantic/Reykjavik', timeZoneAuto: false })).toEqual({ moved: false, sent: [], reads: 1 });
    expect(await run({ id: 'p_e', timeZone: 'Asia/Tokyo' }, AUTO)).toEqual({ moved: false, sent: [], reads: 0 });
  });

  it('a zone chosen by hand is read once, not at every reload; a failure is tried again', async () => {
    const chosen = { ...AUTO, timeZone: 'Europe/Zurich', timeZoneAuto: false };
    expect((await run({ id: 'p_f', timeZone: 'Europe/Zurich' }, chosen)).reads).toBe(1);
    expect((await run({ id: 'p_f', timeZone: 'Europe/Zurich' }, chosen)).reads).toBe(0);
    expect(await run({ id: 'p_g', timeZone: null }, new Error('offline'))).toEqual({ moved: false, sent: [], reads: 1 });
    expect(await run({ id: 'p_g', timeZone: null }, AUTO)).toMatchObject({ moved: true, reads: 1 });
  });
});

describe('a zone chosen by hand, across starts', () => {
  it('is read once a day, not at every start: the next day it is read again', async () => {
    const chosen = { ...AUTO, timeZone: 'Europe/Zurich', timeZoneAuto: false };
    let reads = 0;
    const start = async (on: string) => {
      // a new start of the page: nothing kept in memory, only what this device stored
      vi.resetModules();
      const { followDeviceZone: follow } = await import('../src/account');
      return follow({ id: 'p_h', timeZone: 'Europe/Zurich' }, async () => { reads += 1; return chosen; }, async () => undefined, 'Asia/Tokyo', on);
    };
    expect(await start('2026-12-24')).toBe(false);
    expect(await start('2026-12-24')).toBe(false);
    expect(reads).toBe(1);
    expect(await start('2026-12-25')).toBe(false);
    expect(reads).toBe(2);
  });

  it('an automatic zone is not remembered: a start on a device elsewhere still sends its zone', async () => {
    vi.resetModules();
    const { followDeviceZone: follow } = await import('../src/account');
    const sent: SettingsPatch[] = [];
    expect(await follow({ id: 'p_i', timeZone: 'Europe/Zurich' }, async () => ({ ...AUTO, timeZone: 'Asia/Tokyo' }), async (p) => { sent.push(p); }, 'Asia/Tokyo', '2026-12-24')).toBe(false);
    vi.resetModules();
    const again = await import('../src/account');
    expect(await again.followDeviceZone({ id: 'p_i', timeZone: 'Europe/Zurich' }, async () => ({ ...AUTO, timeZone: 'Europe/Zurich' }), async (p) => { sent.push(p); }, 'Asia/Tokyo', '2026-12-24')).toBe(true);
    expect(sent).toEqual([{ timeZone: 'Asia/Tokyo', timeZoneAuto: true }]);
  });
});

describe('the app, signed in on a device in another zone', () => {
  it('draws the page first, and does not wait on reading the settings', async () => {
    setDeviceZone('Asia/Tokyo');
    const me = { id: 'p_ada', name: 'Ada', role: 'admin', managers: [], signsIn: true, birthday: '1990-05-03', timeZone: 'Europe/Zurich' };
    const calls: string[] = [];
    let release = () => undefined as void;
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      const path = url.replace(/^\/api/, '').split('?')[0]!;
      calls.push(`${init.method ?? 'GET'} ${path}`);
      if (path === '/me/settings') await held;
      const body = path === '/auth/session' ? { mode: 'homerslab', signedIn: true, setupNeeded: false, person: me }
        : path === '/household' ? { me, people: [me], currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'Europe/Zurich', placeName: null } as unknown as Household
        : path === '/me/settings' ? { ...AUTO, timeZone: 'Europe/Zurich', timeZoneAuto: false }
        : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [], celebrations: [], wishes: [], together: [], suggestions: [], suggested: [], thanks: [], thanked: [], gave: [], questions: [], next: null }
        : path === '/notices' ? { notices: [], unread: 0 } : {};
      return { status: 200, ok: true, type: 'basic', json: async () => body };
    });
    history.replaceState(null, '', '/family');
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { root.render(h(App)); });
    for (let i = 0; i < 10 && !calls.includes('GET /me/settings'); i++) await act(() => new Promise<void>((r) => setTimeout(r, 10)));
    await act(() => new Promise<void>((r) => setTimeout(r, 20)));
    // the settings are still being read, and the page is there
    expect(calls).toContain('GET /me/settings');
    expect(calls).toContain('GET /celebrations');
    expect(document.querySelector('main')).not.toBeNull();
    release();
    await act(() => new Promise<void>((r) => setTimeout(r, 20)));
    // chosen by hand: nothing sent, the household not read again
    expect(calls.filter((c) => c.includes('/household') || c.includes('/me/settings'))).toEqual(['GET /household', 'GET /me/settings']);
    act(() => root.unmount());
    document.body.innerHTML = '';
  });


  it('sends the device\'s zone, reads the household again, and counts the reader\'s days from then', async () => {
    setDeviceZone('Asia/Tokyo');
    const me = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true, birthday: '1990-05-03', timeZone: null as string | null };
    let saved = { ...AUTO };
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      const path = url.replace(/^\/api/, '').split('?')[0]!;
      calls.push(`${init.method ?? 'GET'} ${path}`);
      if (path === '/me/settings' && init.method === 'PATCH') { saved = { ...saved, ...JSON.parse(init.body!) }; me.timeZone = saved.timeZone; }
      const body = path === '/auth/session' ? { mode: 'homerslab', signedIn: true, setupNeeded: false, person: me }
        : path === '/household' ? { me: { ...me }, people: [me], currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'Europe/Zurich', placeName: null } as unknown as Household
        : path === '/me/settings' ? saved
        : path === '/celebrations' ? { upcoming: [], past: [] } : path === '/home' ? { toApprove: [], celebrations: [], wishes: [], together: [], suggestions: [], suggested: [], thanks: [], thanked: [], gave: [], questions: [], next: null }
        : path === '/notices' ? { notices: [], unread: 0 } : {};
      return { status: 200, ok: true, type: 'basic', json: async () => body };
    });
    history.replaceState(null, '', '/family');
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { root.render(h(App)); });
    for (let i = 0; i < 10 && !calls.includes('PATCH /me/settings'); i++) await act(() => new Promise<void>((r) => setTimeout(r, 10)));
    await act(() => new Promise<void>((r) => setTimeout(r, 20)));
    expect(calls.filter((c) => c.includes('/household') || c.includes('/me/settings'))).toEqual(['GET /household', 'GET /me/settings', 'PATCH /me/settings', 'GET /household']);
    expect(saved).toMatchObject({ timeZone: 'Asia/Tokyo', timeZoneAuto: true });
    expect([timeZone(), myZone()]).toEqual(['Europe/Zurich', 'Asia/Tokyo']);
    act(() => root.unmount());
    document.body.innerHTML = '';
  });
});

describe('the page on screen, once the reader\'s zone is sent', () => {
  // 15:30 on 24 December in Los Angeles, 00:30 on the 25th in Zurich
  const LATE_EVE = new Date('2026-12-24T23:30:00.000Z');
  const xmas = (mine: boolean) => ({ id: 'c_xmas', name: 'Christmas Eve', people: ['p_anne', 'p_leo'], date: '2020-12-24', recurrence: 'yearly', birthdays: [], host: null,
    nextDate: mine ? '2026-12-24' : '2027-12-24', ownDate: mine ? '2026-12-24' : '2027-12-24', houseDate: '2027-12-24', daysUntil: mine ? 0 : 364, lists: [], draw: null, sameDay: [] }) as unknown as Celebration;
  const homeOf = (mine: boolean) => ({ toApprove: [], celebrations: [xmas(mine)], wishes: [], together: [], suggestions: [], suggested: [], thanks: [], thanked: [], gave: [], questions: [], next: xmas(mine) });

  // `id`: each test its own person, as a zone already asked about on this page is not asked again (account.tsx)
  const start = (id: string, hold: (n: number) => Promise<void> | undefined = () => undefined, at = '/') => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LATE_EVE);
    setDeviceZone('America/Los_Angeles');
    const me = { id, name: 'Anne', role: 'admin', managers: [], signsIn: true, birthday: '1990-05-03', timeZone: 'Europe/Zurich' as string | null };
    let saved: Settings = { ...AUTO, timeZone: 'Europe/Zurich' };
    const calls: string[] = [];
    let homes = 0;
    let asked = () => undefined as void;
    const homeAsked = new Promise<void>((r) => { asked = r; });
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      const path = url.replace(/^\/api/, '').split('?')[0]!;
      calls.push(`${init.method ?? 'GET'} ${path}`);
      if (path === '/home' || path === '/celebrations') asked();
      // as on a network: the settings come back after the page has asked for its own answer
      if (path === '/me/settings' && (init.method ?? 'GET') === 'GET') await homeAsked;
      if (path === '/me/settings' && init.method === 'PATCH') { saved = { ...saved, ...JSON.parse(init.body!) }; me.timeZone = saved.timeZone; }
      // the server counts on the zone saved when the question arrives
      const mine = me.timeZone === 'America/Los_Angeles';
      if (path === '/home') await hold(++homes);
      const body = path === '/auth/session' ? { mode: 'homerslab', signedIn: true, setupNeeded: false, person: me }
        : path === '/household' ? { me: { ...me }, people: [me], currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'Europe/Zurich', placeName: null } as unknown as Household
        : path === '/me/settings' ? saved
        : path === '/celebrations' ? { upcoming: [xmas(mine)], past: [] } : path === '/home' ? homeOf(mine)
        : path === '/notices' ? { notices: [], unread: 0 } : {};
      return { status: 200, ok: true, type: 'basic', json: async () => body };
    });
    history.replaceState(null, '', at);
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    return { calls, root };
  };
  const settle = async (calls: string[], page = 'GET /home') => {
    for (let i = 0; i < 20 && calls.filter((c) => c === page).length < 2; i++) await act(() => new Promise<void>((r) => setTimeout(r, 10)));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
  };
  const shown = () => ({
    count: document.querySelector('.ks-reel > p')?.textContent,
    line: document.querySelector('.ks-reel-zone')?.textContent,
  });

  it('Home reads /home again after the zone is sent: the countdown is the reader\'s day, as its line under it is', async () => {
    const { calls, root } = start('p_anne');
    await act(async () => { root.render(h(App)); });
    await settle(calls);
    const patched = calls.indexOf('PATCH /me/settings');
    expect(patched).toBeGreaterThan(-1);
    expect(calls.indexOf('GET /home')).toBeLessThan(patched);
    expect(calls.lastIndexOf('GET /home')).toBeGreaterThan(patched);
    expect([timeZone(), myZone()]).toEqual(['Europe/Zurich', 'America/Los_Angeles']);
    // today for Anne in Los Angeles, already the 25th in Zurich: never "364 days" over that line
    expect(shown()).toEqual({ count: 'today', line: 'It is already the 25th in Zurich.' });
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('Year, too, is read again: its days are the reader\'s', async () => {
    const { calls, root } = start('p_ada', undefined, '/celebrations');
    await act(async () => { root.render(h(App)); });
    await settle(calls, 'GET /celebrations');
    const patched = calls.indexOf('PATCH /me/settings');
    expect(patched).toBeGreaterThan(-1);
    expect(calls.indexOf('GET /celebrations')).toBeLessThan(patched);
    expect(calls.lastIndexOf('GET /celebrations')).toBeGreaterThan(patched);
    // this year's Christmas Eve (today in Los Angeles, as the server now counts it), not next year's under 2027
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text.indexOf('Christmas Eve')).toBeGreaterThan(-1);
    expect(text.indexOf('Christmas Eve')).toBeLessThan(text.indexOf('2027'));
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('an answer asked on the old zone that comes after the new one is dropped', async () => {
    let releaseFirst = () => undefined as void;
    const first = new Promise<void>((r) => { releaseFirst = r; });
    const { calls, root } = start('p_leo', (n) => (n === 1 ? first : undefined));
    await act(async () => { root.render(h(App)); });
    await settle(calls);
    expect(shown().count).toBe('today');
    // the first /home (counted on Zurich's day) only now comes back
    releaseFirst();
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    expect(shown().count).toBe('today');
    act(() => root.unmount());
    document.body.innerHTML = '';
  });
});

describe('two days on the page', () => {
  it('the reader\'s own today and the household\'s; a guest (no zone of their own) and a reader not yet known read the household\'s', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(EVE);
    setTimeZone('Europe/Zurich', null, 'Asia/Tokyo');
    expect([houseToday(), myToday()]).toEqual(['2026-12-24', '2026-12-25']);
    expect(countedIn()).toBe('It is still the 24th in Zurich.');
    setTimeZone('Europe/Zurich');
    expect([houseToday(), myToday()]).toEqual(['2026-12-24', '2026-12-24']);
    expect(countedIn()).toBeNull();
  });

  it('a birthday is "today" on the reader\'s own day, and a reminder\'s day is counted from it', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(EVE);
    // Léo's birthday on the 25th: still tomorrow in Zurich, already today in Tokyo
    const c = { ownDate: '2026-12-25', date: '1990-12-25', recurrence: 'yearly', birthdays: [{ personId: 'p_leo', turns: 37 }] } as unknown as Celebration;
    const remind = { id: 'n1', kind: 'remind', on: '2026-12-25', read: false, celebration: { id: 'c_leo', name: 'Léo’s birthday' }, person: null, question: null, by: null, guest: null, opensAt: null } as unknown as Notice;
    setTimeZone('Europe/Zurich');
    expect(isBirthdayToday(c, 'p_leo')).toBe(false);
    expect(noticeText(remind, () => false)!.text).toBe('Léo’s birthday is tomorrow');
    setTimeZone('Europe/Zurich', null, 'Asia/Tokyo');
    expect(isBirthdayToday(c, 'p_leo')).toBe(true);
    expect(noticeText(remind, () => false)!.text).toBe('Léo’s birthday is today');
  });
});

describe('rules on the household\'s day, read on a reader\'s own', () => {
  it('a draw may be set up until its day on the household\'s day, whatever the reader\'s', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(EVE);
    setTimeZone('Europe/Zurich', null, 'America/Los_Angeles');
    expect(drawMayStart({ houseDate: '2026-12-25' })).toBe(true);
    // the day itself: refused by the server (draws.ts), so not offered
    expect(drawMayStart({ houseDate: '2026-12-24' })).toBe(false);
    // after midnight in Zurich, a reader in Los Angeles is still on the 24th: the household's next time is next year's
    vi.setSystemTime(new Date('2026-12-24T23:30:00.000Z'));
    expect(drawMayStart({ houseDate: '2026-12-24' })).toBe(false);
  });

  it('"I\'ll get it" starts at the household\'s next time, for a reader whose own day is already past it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(EVE);
    setTimeZone('Europe/Zurich', null, 'Asia/Tokyo');
    const me = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true, timeZone: 'Asia/Tokyo' };
    const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
    const household = { me, people: [me, anne], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', converts: [] } as unknown as Household;
    // Christmas Eve has gone in Tokyo (next year's for Léo), and is today in Zurich, where the days to give on are counted
    const xmas = { id: 'c_xmas', name: 'Christmas', people: ['p_anne', 'p_leo'], date: '2020-12-24', nextDate: '2027-12-24', houseDate: '2026-12-24', recurrence: 'yearly', birthdays: [] } as unknown as Celebration;
    const wish = { id: 'w_scarf', personId: 'p_anne', name: 'A scarf', link: null, quantity: 1, note: null, mostWanted: false, celebrationId: 'c_xmas', priceMinor: null, priceCurrency: null, state: 'listed', canEdit: false, canApprove: false, addedBy: null, picture: null,
      gift: { claimed: 0, left: 1, given: false, claims: [], group: null, mine: null } } as unknown as Wish;
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h('ul', null, h(WishRow, { wish, celebrations: [xmas], onChanged: () => undefined })))));
    act(() => ([...document.querySelectorAll('button')].find((b) => /I’ll get it/.test(b.textContent ?? '')) as HTMLButtonElement).click());
    const chosen = document.querySelector<HTMLButtonElement>('button[aria-pressed="true"][aria-label]');
    expect(chosen?.getAttribute('aria-label')).toBe('Thursday 24 December, today');
    act(() => root.unmount());
    document.body.innerHTML = '';
  });
});
