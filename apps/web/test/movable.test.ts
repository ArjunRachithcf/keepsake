// @vitest-environment happy-dom
// Movable dates (slice 6.2a): the celebration form's "Once · Every year on this date · Every year, the date moves", what
// a date typed in the past becomes, a movable one edited from its date next time, and the notice asking for it. Slice
// 6.2b: the festival it follows (chosen by its name, or picked), the date it fills in, and the offer to let one move.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Notice } from '../src/api';
import { CelebrationForm, festivalHint } from '../src/celebration-form';
import { setLocale } from '../src/i18n';
import { moreLine } from '../src/pages/Celebrations';
import { HouseholdContext } from '../src/household';
import { noticeText } from '../src/notify';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const household = { me: anne, people: [anne, leo], currency: 'CHF', amounts: 0, addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null } as unknown as Household;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
  document.body.innerHTML = '';
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
    return { status: 200, ok: true, type: 'basic', json: async () => ({ id: 'c_new', name: 'Lantern walk' }) };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.useRealTimers(); });

const render = (el: ReturnType<typeof h>) =>
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(ConfirmHost, null, el))));
const set = (el: HTMLInputElement, v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
const press = async (label: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  await act(async () => { b.click(); });
  await wait(5);
};
const pressed = () => [...document.querySelectorAll('.ks-chips button[aria-pressed="true"]')].map((b) => b.textContent?.trim());
const dateField = () => document.querySelector<HTMLInputElement>('input[type="date"]')!;

describe('the celebration form', () => {
  it('chooses how often it comes, says what a past date becomes, and sends a movable one', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    expect(pressed()).toEqual(['Every year on this date']);
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Lantern walk');
    // a name that does not say it comes back: once
    expect(pressed()).toEqual(['Once']);
    await press('Every year, the date moves');
    expect(page()).toContain('Like Easter or Diwali: you give each year’s date, and Keepsake asks you for the next one about two months before.');
    set(dateField(), '2026-03-03');
    expect(page()).toContain('This date has passed: Keepsake will ask you for the next one in time.');
    await press('Every year on this date');
    expect(page()).toContain('Next on 3 Mar 2027.');
    await press('Once');
    expect(page()).not.toContain('Next on');
    await press('Every year, the date moves');
    await act(async () => { dateField().closest('form')!.requestSubmit(); });
    await wait(5);
    expect(calls.filter((c) => c.method === 'POST')).toMatchObject([{ url: '/api/celebrations', body: { name: 'Lantern walk', date: '2026-03-03', recurrence: 'movable' } }]);
  });

  it('its own Easter chip chooses "the date moves", Christmas "on this date", and a choice made by hand stays (review of 6.2a)', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    await press('Easter');
    expect(pressed()).toEqual(['Every year, the date moves']);
    // its festival too (slice 6.2b): Keepsake works out its date, and fills in the next
    expect(page()).toContain('Keepsake works out the date of Easter each year');
    expect(dateField().value).toBe('2027-03-28');
    await press('Christmas');
    expect(pressed()).toEqual(['Every year on this date']);
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Diwali at home');
    expect(pressed()).toEqual(['Every year, the date moves']);
    await press('Once');
    await press('Easter');
    expect(pressed()).toEqual(['Once']);
  });

  it('edits a movable one from its date next time, empty while it is not in', async () => {
    const holi = { id: 'c_holi', name: 'Holi', date: '2026-03-03', ownDate: '2027-03-22', nextDate: '2027-03-22', recurrence: 'movable', dateNeeded: false, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    render(h(CelebrationForm, { celebration: holi, onDone: () => undefined }));
    expect(pressed()).toEqual(['Every year, the date moves']);
    expect(dateField().value).toBe('2027-03-22');
    act(() => root.unmount());
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    render(h(CelebrationForm, { celebration: { ...holi, ownDate: '2026-03-03', nextDate: '2026-03-03', dateNeeded: true }, onDone: () => undefined }));
    expect(dateField().value).toBe('');
    // its other changes are saved without a date (review of 6.2a): the date stays missing, and is never sent empty
    const save = [...document.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].at(-1)!;
    expect(save.disabled).toBe(false);
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Holi with everyone');
    await act(async () => { dateField().closest('form')!.requestSubmit(); });
    await wait(5);
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch).toMatchObject({ url: '/api/celebrations/c_holi', body: { name: 'Holi with everyone', recurrence: 'movable' } });
    expect(patch.body).not.toHaveProperty('date');
    // made a one-off, it needs a date again
    await press('Once');
    expect(save.disabled).toBe(true);
  });

  it('sends the date its date next time corrects, and leaves its first date out when it becomes a one-off on it (review of 6.2a)', async () => {
    const lantern = { id: 'c_lw', name: 'Lantern walk', date: '2027-12-20', ownDate: '2027-12-20', nextDate: '2027-12-20', recurrence: 'movable', dateNeeded: false, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    const submit = async () => { await act(async () => { dateField().closest('form')!.requestSubmit(); }); await wait(5); };
    render(h(CelebrationForm, { celebration: lantern, onDone: () => undefined }));
    // a year typed wrong, corrected: the server drops that year's date
    set(dateField(), '2026-12-28');
    await submit();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toMatchObject({ date: '2026-12-28', replacesDate: '2027-12-20', recurrence: 'movable' });
    // unchanged: no date it corrects
    set(dateField(), '2027-12-20');
    await submit();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).not.toHaveProperty('replacesDate');
    // a one-off on its first date: that date is left out, as only a page from before 6.2a sends it with `none`
    await press('Once');
    await submit();
    const once = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    expect(once).toMatchObject({ name: 'Lantern walk', recurrence: 'none' });
    expect(once).not.toHaveProperty('date');
    expect(once).not.toHaveProperty('replacesDate');
    // a one-off on another day: sent
    set(dateField(), '2027-01-09');
    await submit();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toMatchObject({ date: '2027-01-09', recurrence: 'none' });
  });

  it('on a movable one\'s own day, adds next year\'s date typed over it and never sends today\'s to drop (review of 6.2a, second round)', async () => {
    // the household's today is 26 December 2026: the festival is today
    const today = { id: 'c_lw', name: 'Lantern walk', date: '2025-12-14', ownDate: '2026-12-26', nextDate: '2026-12-26', recurrence: 'movable', dateNeeded: false, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    render(h(CelebrationForm, { celebration: today, onDone: () => undefined }));
    expect(dateField().value).toBe('2026-12-26');
    set(dateField(), '2027-12-15');
    await act(async () => { dateField().closest('form')!.requestSubmit(); });
    await wait(5);
    const patch = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    expect(patch).toMatchObject({ date: '2027-12-15', recurrence: 'movable' });
    expect(patch).not.toHaveProperty('replacesDate');
  });

  it('names how often it comes by its visible label and hint', () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    const group = document.querySelector<HTMLElement>('.ks-chips[role="group"]')!;
    expect(group.hasAttribute('aria-label')).toBe(false);
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent).toBe('How often');
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toBe('It comes back on this date each year, and its wishes follow.');
  });
});

const festivalPick = () => document.getElementById([...document.querySelectorAll('label')].find((l) => l.textContent === 'Which festival')!.htmlFor) as HTMLSelectElement;
const choose = (el: HTMLSelectElement, v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); });
const submit = async () => { await act(async () => { dateField().closest('form')!.requestSubmit(); }); await wait(5); };

describe('the festival it follows (slice 6.2b)', () => {
  it('comes from its name, the date typed choosing between two that share one, and is sent', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    set(dateField(), '2027-05-09');
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Fête des mères');
    expect(pressed()).toEqual(['Every year, the date moves']);
    // the second Sunday of May, as typed: the Swiss one, not France's
    expect(festivalPick().value).toBe('mothers_day');
    expect(dateField().value).toBe('2027-05-09');
    await submit();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toMatchObject({ name: 'Fête des mères', date: '2027-05-09', recurrence: 'movable', festival: 'mothers_day' });
  });

  it('picked by hand fills in its next date, says until when Keepsake knows a table\'s, and none chosen gives each year\'s', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Lights at grandma’s');
    await press('Every year, the date moves');
    expect(festivalPick().value).toBe('');
    expect(page()).toContain('Like Easter or Diwali');
    choose(festivalPick(), 'diwali');
    expect(dateField().value).toBe('2027-10-29');
    expect(page()).toContain('Keepsake knows the dates of Diwali until 2031, then asks you for each one.');
    // a date typed stays when another festival is picked
    set(dateField(), '2027-10-28');
    choose(festivalPick(), 'onam');
    expect(dateField().value).toBe('2027-10-28');
    choose(festivalPick(), '');
    await submit();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toMatchObject({ date: '2027-10-28', recurrence: 'movable', festival: null });
  });

  it('a past date typed says its festival\'s next one, and a one-off sends no festival', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Easter');
    set(dateField(), '2026-04-05');
    expect(page()).toContain('Next on 28 Mar 2027.');
    await press('Once');
    await submit();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toMatchObject({ recurrence: 'none', festival: null });
  });

  it('edited, keeps a date Keepsake works out its festival\'s: nothing sent for it, nor when another festival fills in its own', async () => {
    const easter = { id: 'c_e', name: 'Easter', date: '2026-04-05', ownDate: '2027-03-28', nextDate: '2027-03-28', recurrence: 'movable', festival: 'easter', dateSource: 'rule', dateNeeded: false, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    render(h(CelebrationForm, { celebration: easter, onDone: () => undefined }));
    expect(festivalPick().value).toBe('easter');
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Easter at the lake');
    await submit();
    let patch = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    // its festival not picked here: left out, so the server keeps it (review of 6.2b)
    expect(patch).toMatchObject({ name: 'Easter at the lake' });
    expect(patch).not.toHaveProperty('date');
    expect(patch).not.toHaveProperty('festival');
    choose(festivalPick(), 'orthodox_easter');
    expect(dateField().value).toBe('2027-05-02');
    await submit();
    patch = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    expect(patch).toMatchObject({ festival: 'orthodox_easter' });
    expect(patch).not.toHaveProperty('date');
    // a date typed for one year is its host's own
    set(dateField(), '2027-04-04');
    await submit();
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toMatchObject({ date: '2027-04-04', replacesDate: '2027-03-28', festival: 'orthodox_easter' });
  });

  it('edited, leaves out a festival this page does not know, so a rename keeps it (review of 6.2b)', async () => {
    const later = { id: 'c_f', name: 'Fasnacht', date: '2026-02-23', ownDate: '2027-02-15', nextDate: '2027-02-15', recurrence: 'movable', festival: 'carnival_basel', dateSource: 'calendar', dateNeeded: false, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    render(h(CelebrationForm, { celebration: later, onDone: () => undefined }));
    expect(festivalPick().value).toBe('');
    set(document.querySelector<HTMLInputElement>('input.input')!, 'Fasnacht in town');
    await submit();
    const patch = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    expect(patch).toMatchObject({ name: 'Fasnacht in town' });
    expect(patch).not.toHaveProperty('festival');
    expect(patch).not.toHaveProperty('date');
  });

  it('edited with no next date, sends none for the date a festival picked fills in (review of 6.2b)', async () => {
    const lights = { id: 'c_l', name: 'Lights', date: '2026-11-08', ownDate: '2026-11-08', nextDate: '2026-11-08', recurrence: 'movable', festival: null, dateSource: null, dateNeeded: true, people: ['p_anne'], birthdays: [], timeZone: null, place: null, poster: 'gold' } as unknown as Celebration;
    render(h(CelebrationForm, { celebration: lights, onDone: () => undefined }));
    expect(dateField().value).toBe('');
    choose(festivalPick(), 'diwali');
    expect(dateField().value).toBe('2027-10-29');
    await submit();
    const patch = calls.filter((c) => c.method === 'PATCH').at(-1)!.body;
    expect(patch).toMatchObject({ festival: 'diwali' });
    expect(patch).not.toHaveProperty('date');
  });

  it('is named in a sentence without the picker\'s brackets, and in French with its article (review of 6.2b)', async () => {
    const c = { place: null, recurrence: 'movable', host: null, festival: 'mothers_day', dateSource: 'rule' } as unknown as Celebration;
    expect(moreLine(c, '', 'p_anne')).toBe('Every year on Mother’s Day, its date worked out by Keepsake');
    expect(festivalHint('thanksgiving_ca')).toMatch(/^Keepsake works out the date of Thanksgiving in Canada each year/);
    try {
      await setLocale('fr');
      expect(moreLine({ ...c, festival: 'ascension' }, '', 'p_anne')).toBe('Chaque année à la date de l’Ascension, date calculée par Keepsake');
      expect(moreLine({ ...c, festival: 'onam', dateSource: 'host' }, '', 'p_anne')).toBe('Chaque année à la date d’Onam');
      expect(festivalHint('lunar_new_year')).toMatch(/^Keepsake connaît les dates du Nouvel An lunaire jusqu’en 2031/);
    } finally { await setLocale('en'); }
  });

  it('is named under its day, with where its date comes from', () => {
    const c = { place: null, recurrence: 'movable', host: null, festival: 'easter', dateSource: 'rule' } as unknown as Celebration;
    expect(moreLine(c, '', 'p_anne')).toBe('Every year on Easter, its date worked out by Keepsake');
    expect(moreLine({ ...c, festival: 'diwali', dateSource: 'table' }, '', 'p_anne')).toBe('Every year on Diwali, its date from Keepsake’s festival table');
    expect(moreLine({ ...c, dateSource: 'host' }, '', 'p_anne')).toBe('Every year on Easter');
    // a festival this page does not know reads as none
    expect(moreLine({ ...c, festival: 'carnival_basel' }, '', 'p_anne')).toBe('Every year, on a date that moves');
  });

  it('says whose public holiday calendar its date is from, the country named in the reader\'s language (slice 6.2c)', async () => {
    const c = { place: null, recurrence: 'movable', host: null, festival: 'diwali', dateSource: 'calendar', dateCountry: 'SG' } as unknown as Celebration;
    expect(moreLine(c, '', 'p_anne')).toBe('Every year on Diwali, its date from the public holiday calendar (Singapore)');
    // a calendar whose country it does not say, or a festival it does not know: no source named
    expect(moreLine({ ...c, dateCountry: null }, '', 'p_anne')).toBe('Every year on Diwali');
    try {
      await setLocale('fr');
      expect(moreLine({ ...c, festival: 'easter', dateCountry: 'IS' }, '', 'p_anne')).toBe('Chaque année à la date de Pâques, date tirée du calendrier public des jours fériés (Islande)');
      await setLocale('de');
      expect(moreLine({ ...c, festival: 'mothers_day_fr', dateCountry: 'FR' }, '', 'p_anne')).toMatch(/Datum aus dem öffentlichen Feiertagskalender \(Frankreich\)$/);
    } finally { await setLocale('en'); }
  });

  it('a draw made with it takes its reveal day from the day it starts on, a public calendar\'s, unless one was typed (review of 6.2c)', async () => {
    const draws: unknown[] = [];
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      if (url.endsWith('/draw')) draws.push(JSON.parse(init.body!));
      // the server starts it on the calendar's 30 October, a day after the table's the form filled in
      return { status: 200, ok: true, type: 'basic', json: async () => ({ id: 'c_new', name: 'Diwali', nextDate: '2027-10-30', dateNeeded: false }) };
    });
    const switchFor = (label: string) => document.getElementById([...document.querySelectorAll('label')].find((l) => l.textContent === label)!.htmlFor) as HTMLInputElement;
    const make = async (reveal?: string) => {
      render(h(CelebrationForm, { onDone: () => undefined }));
      set(document.querySelector<HTMLInputElement>('input.input')!, 'Diwali');
      expect(dateField().value).toBe('2027-10-29');
      await act(async () => { switchFor('Draw names').click(); });
      await act(async () => { switchFor('Show who drew whom').click(); });
      if (reveal) set([...document.querySelectorAll<HTMLInputElement>('input[type="date"]')].at(-1)!, reveal);
      await act(async () => { dateField().closest('form')!.requestSubmit(); });
      await wait(5);
    };
    await make();
    expect(draws).toMatchObject([{ revealOn: '2027-10-31' }]);
    act(() => root.unmount());
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await make('2027-11-05');
    expect(draws).toMatchObject([{ revealOn: '2027-10-31' }, { revealOn: '2027-11-05' }]);
  });
});

describe('the notice', () => {
  it('offers to let a yearly one that looks like a festival move (slice 6.2b)', () => {
    const n = { id: 'n2', kind: 'festival_offer', on: '2027-01-02', read: false, celebration: { id: 'c_e', name: 'Easter' }, person: null, question: null, by: null, guest: null, opensAt: null, wish: null, did: null, was: null, word: null } as Notice;
    expect(noticeText(n, () => false)).toMatchObject({ text: 'Easter looks like a festival whose date moves. Let it move?', to: '/celebrations/c_e' });
  });

  it('asks its host for the next date, and leads to its page', () => {
    const n = { id: 'n1', kind: 'date_needed', on: '2027-01-02', read: false, celebration: { id: 'c_holi', name: 'Holi' }, person: null, question: null, by: null, guest: null, opensAt: null, wish: null, did: null, was: null, word: null } as Notice;
    expect(noticeText(n, () => false)).toMatchObject({ text: 'When is Holi next? Add its date.', to: '/celebrations/c_holi' });
  });
});
