// @vitest-environment happy-dom
// Movable dates (slice 6.2a): the celebration form's "Once · Every year on this date · Every year, the date moves", what
// a date typed in the past becomes, a movable one edited from its date next time, and the notice asking for it.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Notice } from '../src/api';
import { CelebrationForm } from '../src/celebration-form';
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
    expect(page()).toContain('Like Easter or Diwali');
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

describe('the notice', () => {
  it('asks its host for the next date, and leads to its page', () => {
    const n = { id: 'n1', kind: 'date_needed', on: '2027-01-02', read: false, celebration: { id: 'c_holi', name: 'Holi' }, person: null, question: null, by: null, guest: null, opensAt: null, wish: null, did: null, was: null, word: null } as Notice;
    expect(noticeText(n, () => false)).toMatchObject({ text: 'When is Holi next? Add its date.', to: '/celebrations/c_holi' });
  });
});
