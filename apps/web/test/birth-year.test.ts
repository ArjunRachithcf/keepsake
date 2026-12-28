// @vitest-environment happy-dom
// Slice 4.3: the year of a birthday is optional, and with one a switch says whether the family reads the age (on by
// default). Its form hides the age before it saves the birthday and shows it only after, so a year meant to stay hidden
// is never shown, not even when a save fails; without a year there is no switch and only the day and month are sent.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Person } from '../src/api';
import { BirthdayForm } from '../src/birthday';
import { HouseholdContext } from '../src/household';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let root: Root;
let sent: { method: string; url: string; body: unknown }[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  sent = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    sent.push({ method: init.method ?? 'GET', url, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return { status: 200, ok: true, type: 'basic', json: async () => ({}) };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const person = (over: Partial<Person>) => ({ id: 'p_ada', name: 'Ada', role: 'adult', birthday: null, managers: [], signsIn: true, setsBirthday: true, ...over }) as unknown as Person;
const sam = person({ id: 'p_sam', name: 'Sam' });
const form = (me: Person, of: Person) => {
  const household = { me, people: [me, of], mode: 'standalone' } as unknown as Household;
  return h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(BirthdayForm, { person: of, onDone: () => undefined }));
};
const text = () => document.body.textContent ?? '';
const toggle = () => document.querySelector<HTMLInputElement>('[role="switch"]');
async function fill(day: string, month: string, year: string) {
  const [d, m] = [...document.querySelectorAll('select')];
  const y = document.querySelector<HTMLInputElement>('.ks-birthday input')!;
  const set = (el: HTMLSelectElement | HTMLInputElement, v: string, kind: 'change' | 'input') => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event(kind, { bubbles: true }));
  };
  await act(async () => { set(d!, day, 'change'); set(m!, month, 'change'); set(y, year, 'input'); });
}
const submit = async () => { await act(async () => { document.querySelector<HTMLFormElement>('.ks-birthday-form')!.requestSubmit(); }); await wait(10); };
const writes = () => sent.filter((s) => s.method !== 'GET').map((s) => [s.method, s.url, s.body]);

describe('a birthday without its year', () => {
  it('says the year is optional, offers no switch, and sends the day and the month', async () => {
    const ada = person({ showAge: true });
    await act(async () => { root.render(form(ada, ada)); });
    expect(text()).toContain('The year is optional.');
    await fill('9', '5', '');
    expect(toggle()).toBeNull();
    await submit();
    expect(writes()).toEqual([['PUT', '/api/people/p_ada/birthday', { birthday: '05-09' }]]);
  });

  it('one kept without its year opens with the year box empty', async () => {
    const ada = person({ birthday: '03-12', showAge: true });
    await act(async () => { root.render(form(ada, ada)); });
    expect(document.querySelector<HTMLInputElement>('.ks-birthday input')!.value).toBe('');
    expect([...document.querySelectorAll('select')].map((s) => s.value)).toEqual(['12', '3']);
  });
});

describe('whether the family reads the age', () => {
  it('on by default; turned off, it is saved before the birthday', async () => {
    const ada = person({ showAge: true });
    await act(async () => { root.render(form(ada, ada)); });
    await fill('9', '5', '1985');
    expect(toggle()?.checked).toBe(true);
    expect(text()).toContain('Show my age');
    expect(text()).toContain('The family sees the age you turn.');
    await act(async () => { toggle()!.click(); });
    expect(text()).toContain('The family sees the day only. Only you see the year.');
    await submit();
    expect(writes()).toEqual([
      ['PATCH', '/api/me/settings', { showAge: false }],
      ['PUT', '/api/people/p_ada/birthday', { birthday: '1985-05-09' }],
    ]);
  });

  it('left as it was, only the birthday is sent', async () => {
    const ada = person({ birthday: '1985-05-09', showAge: false });
    await act(async () => { root.render(form(ada, ada)); });
    expect(toggle()?.checked).toBe(false);
    await submit();
    expect(writes()).toEqual([['PUT', '/api/people/p_ada/birthday', { birthday: '1985-05-09' }]]);
  });

  it('a parent sets it for their kid, by the kid\'s settings', async () => {
    const mia = person({ id: 'p_mia', name: 'Mia', role: 'kid', birthday: '2016-05-09', showAge: false });
    await act(async () => { root.render(form(sam, mia)); });
    expect(text()).toContain('Show Mia’s age');
    // whoever keeps the kid, parents or (with none set) the admins: no wording that says parents (review of 4.3)
    expect(text()).toContain('Only Mia and the grown-ups who look after Mia’s list see the year.');
    await act(async () => { toggle()!.click(); });
    expect(text()).toContain('The family sees the age Mia turns.');
    await submit();
    // shown only once the birthday is saved (review of 4.3)
    expect(writes()).toEqual([
      ['PUT', '/api/people/p_mia/birthday', { birthday: '2016-05-09' }],
      ['PATCH', '/api/people/p_mia/settings', { showAge: true }],
    ]);
  });

  it('turned on, a birthday that fails to save leaves the year hidden: the switch is not sent', async () => {
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      sent.push({ method: init.method ?? 'GET', url, body: init.body === undefined ? undefined : JSON.parse(init.body) });
      return init.method === 'PUT'
        ? { status: 409, ok: false, type: 'basic', json: async () => ({ error: 'changed', code: 'version_conflict' }) }
        : { status: 200, ok: true, type: 'basic', json: async () => ({}) };
    });
    const ada = person({ birthday: '1985-05-09', showAge: false });
    await act(async () => { root.render(form(ada, ada)); });
    await act(async () => { toggle()!.click(); });
    await submit();
    expect(writes()).toEqual([['PUT', '/api/people/p_ada/birthday', { birthday: '1985-05-09' }]]);
    expect(document.querySelector('.ks-birthday-form [role="alert"]')).not.toBeNull();
  });

  it('the year emptied: no switch, nothing sent for it, the year dropped', async () => {
    const ada = person({ birthday: '1985-05-09', showAge: true });
    await act(async () => { root.render(form(ada, ada)); });
    await act(async () => { toggle()!.click(); });
    await fill('9', '5', '');
    expect(toggle()).toBeNull();
    await submit();
    expect(writes()).toEqual([['PUT', '/api/people/p_ada/birthday', { birthday: '05-09' }]]);
  });
});
