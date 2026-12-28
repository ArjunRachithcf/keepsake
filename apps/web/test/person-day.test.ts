// @vitest-environment happy-dom
// A time zone per person on the web (slice 3.5, ADR 0017): the person's saved zone follows this device while it is
// automatic (sent only while the settings still say so, never over a zone chosen by hand), and the days the page counts
// itself (the countdown's day, "today" on a birthday, how far off a reminder's day is) are the reader's own, as the
// server's `daysUntil` is; the household's day stays every rule's, and a guest's.
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Notice, Settings, SettingsPatch } from '../src/api';
import { followDeviceZone } from '../src/account';
import { App } from '../src/App';
import { isBirthdayToday } from '../src/blocks';
import { countedIn } from '../src/countdown';
import { houseToday, myToday, myZone, setDeviceZone, setTimeZone, timeZone } from '../src/format';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// 18:30 on 24 December in Zurich, 02:30 on the 25th in Tokyo
const EVE = new Date('2026-12-24T17:30:00.000Z');
const AUTO: Settings = { language: null, timeZone: null, timeZoneAuto: true, currency: null, nightPush: false, kidNotices: true };

afterEach(async () => { vi.useRealTimers(); vi.unstubAllGlobals(); setTimeZone(null); setDeviceZone(undefined); await setLocale('en'); });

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

describe('the app, signed in on a device in another zone', () => {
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
