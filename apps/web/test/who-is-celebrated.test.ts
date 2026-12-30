// @vitest-environment happy-dom
// Who is celebrated (slice 6.1): a celebration's form groups "Who is celebrated" and "Who joins in", a person in one at
// most; switching someone celebrated before to "joins in" asks first and sends nothing until the answer is yes. Only the
// celebrated have a list for it: whose lists it has, whose own day it is, and which lists "Which list is it for?" offers
// follow them; a server from before 6.1 (no `celebrated`) had everyone on it celebrated. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household } from '../src/api';
import { celebratedOn, isOwnDay, isOwnDayOf, listsWords } from '../src/blocks';
import { CelebrationForm } from '../src/celebration-form';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { listsOf } from '../src/pages/MyWishes';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_leo'], signsIn: false };
const household = { me: anne, people: [anne, leo, robin, ada], currency: 'CHF', amounts: 0, addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null } as unknown as Household;
const celebration = (over: Partial<Celebration> = {}) => ({
  id: 'c_mum', name: 'Mother’s Day', autoName: false, date: '2027-05-09', nextDate: '2027-05-09', houseDate: '2027-05-09', ownDate: '2027-05-09', time: null,
  canPlan: false, plans: [], daysUntil: 130, upcoming: true, place: null, timeZone: null, poster: 'gold', recurrence: 'yearly', birthdays: [], sameDay: [],
  canSplit: false, host: { id: 'p_anne', name: 'Anne' }, people: ['p_robin', 'p_anne', 'p_leo'], celebrated: ['p_robin'], toApprove: 0, canEdit: true, draw: null, ...over,
}) as Celebration;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(async () => {
  await setLocale('en');
  document.body.innerHTML = '';
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
    return { status: 200, ok: true, type: 'basic', json: async () => celebration() };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const render = (el: ReturnType<typeof h>) => act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(ConfirmHost, null, el))));
const sent = () => calls.filter((c) => c.method !== 'GET');
/** The tick box of a person in one of the two groups, found by the group's heading. */
const box = (group: string, name: string) => {
  const set = [...document.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')?.textContent === group);
  if (!set) throw new Error(`no group ${group}`);
  const label = [...set.querySelectorAll<HTMLLabelElement>('label')].find((l) => l.textContent?.trim() === name || l.textContent?.trim().startsWith(`${name} `));
  if (!label) throw new Error(`no ${name} in ${group}`);
  return document.getElementById(label.htmlFor) as HTMLInputElement;
};
const tick = async (group: string, name: string) => { await act(async () => { box(group, name).click(); }); await wait(5); };
const press = async (label: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  await act(async () => { b.click(); }); await wait(5);
};
const submit = async () => { await act(async () => { document.querySelector('form')!.requestSubmit(); }); await wait(5); };

describe('the form: who is celebrated, who joins in', () => {
  it('shows the two groups; someone ticked in one leaves the other; it sends who joins in', async () => {
    render(h(CelebrationForm, { celebration: celebration({ celebrated: ['p_robin', 'p_leo'] }), onDone: () => undefined }));
    expect(page()).toContain('Who is celebrated');
    expect(page()).toContain('They have a list for it: each can put their own wishes on it.');
    expect(page()).toContain('Who joins in');
    expect(page()).toContain('They give, and can be in its draw, with no list of their own for it.');
    expect(box('Who is celebrated', 'Robin').checked).toBe(true);
    expect(box('Who joins in', 'Anne').checked).toBe(true);
    expect(box('Who is celebrated', 'Anne').checked).toBe(false);
    // Anne, joining in, becomes celebrated: no question, as nothing of hers turns into any time
    await tick('Who is celebrated', 'Anne');
    expect(box('Who joins in', 'Anne').checked).toBe(false);
    // Ada joins in, new to it
    await tick('Who joins in', 'Ada');
    expect(box('Who is celebrated', 'Ada').checked).toBe(false);
    await submit();
    expect(sent()).toHaveLength(1);
    const body = sent()[0]!.body as { people: string[]; joins: string[] };
    expect(body.people.sort()).toEqual(['p_ada', 'p_anne', 'p_leo', 'p_robin']);
    expect(body.joins).toEqual(['p_ada']);
  });

  it('switching someone celebrated to "joins in" asks first; keeping them changes nothing, yes moves them', async () => {
    render(h(CelebrationForm, { celebration: celebration(), onDone: () => undefined }));
    await tick('Who joins in', 'Robin');
    expect(page()).toContain('Robin joins in?');
    expect(page()).toContain('Robin will have no list for it: their wishes for it stay, for any time.');
    await press('Keep celebrated');
    expect(box('Who is celebrated', 'Robin').checked).toBe(true);
    expect(sent()).toEqual([]);
    // nobody would be celebrated any more: the form says so and cannot be saved
    await tick('Who joins in', 'Robin');
    await press('Yes, joins in');
    expect(box('Who joins in', 'Robin').checked).toBe(true);
    expect(page()).toContain('Tick at least one person who is celebrated.');
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    await tick('Who is celebrated', 'Léo');
    await submit();
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/celebrations/c_mum', body: expect.objectContaining({ joins: ['p_anne', 'p_robin'] }) }]);
  });

  it('asks too when someone celebrated is unticked under "Who is celebrated" first, then ticked under "Who joins in"', async () => {
    render(h(CelebrationForm, { celebration: celebration({ celebrated: ['p_robin', 'p_leo'] }), onDone: () => undefined }));
    await tick('Who is celebrated', 'Léo');
    expect(box('Who is celebrated', 'Léo').checked).toBe(false);
    await tick('Who joins in', 'Léo');
    expect(page()).toContain('Léo joins in?');
    await press('Keep celebrated');
    expect(box('Who joins in', 'Léo').checked).toBe(false);
    expect(box('Who is celebrated', 'Léo').checked).toBe(true);
    await tick('Who is celebrated', 'Léo');
    await tick('Who joins in', 'Léo');
    await press('Yes, joins in');
    await submit();
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/celebrations/c_mum', body: expect.objectContaining({ joins: ['p_anne', 'p_leo'] }) }]);
  });

  it('a new celebration: the group chips tick who is celebrated; someone new joining in is not asked about', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    await press('Everyone');
    expect(['Anne', 'Léo', 'Robin', 'Ada'].map((n) => box('Who is celebrated', n).checked)).toEqual([true, true, true, true]);
    await tick('Who joins in', 'Léo');
    expect(page()).not.toContain('Léo joins in?');
    expect(box('Who is celebrated', 'Léo').checked).toBe(false);
  });

  it('"Only you for now" counts only the celebrated: the reader alone, joining in, is told to tick someone celebrated instead', async () => {
    render(h(CelebrationForm, { onDone: () => undefined }));
    expect(box('Who is celebrated', 'Anne').checked).toBe(true);
    expect(page()).toContain('Only you for now: nobody else can put wishes on it.');
    await tick('Who joins in', 'Anne');
    expect(page()).toContain('Tick at least one person who is celebrated.');
    expect(page()).not.toContain('Only you for now');
    // celebrated alone with someone joining in: still the only one who can put wishes on it
    await tick('Who is celebrated', 'Anne');
    await tick('Who joins in', 'Léo');
    expect(page()).toContain('Only you for now: nobody else can put wishes on it.');
    expect(page()).not.toContain('Tick at least one person who is celebrated.');
  });

  it('reads in French', async () => {
    await setLocale('fr');
    render(h(CelebrationForm, { celebration: celebration(), onDone: () => undefined }));
    expect(page()).toContain('Qui est fêté');
    expect(page()).toContain('Qui se joint à la fête');
    await tick('Qui se joint à la fête', 'Robin');
    expect(page()).toContain('Robin se joint à la fête ?');
  });
});

describe('only the celebrated have a list', () => {
  it('whose own day it is, and whose lists it has, follow the celebrated; a server from before had everyone celebrated', () => {
    const mum = celebration();
    expect(isOwnDay(mum)).toBe(true);
    expect(isOwnDayOf(mum, 'p_robin')).toBe(true);
    expect(isOwnDayOf(mum, 'p_anne')).toBe(false);
    const names = (id: string) => ({ p_robin: 'Robin', p_anne: 'Anne', p_leo: 'Léo' } as Record<string, string>)[id]!;
    expect(listsWords(mum, 'p_anne', names).title).toBe('What Robin would like');
    expect(listsWords(mum, 'p_robin', names).title).toBe('What you would like');
    const before = { ...mum, celebrated: undefined } as unknown as Celebration;
    expect(celebratedOn(before)).toEqual(['p_robin', 'p_anne', 'p_leo']);
    expect(isOwnDay(before)).toBe(false);
  });

  it('home lists one\'s own lists: none for a celebration one joins in', () => {
    const mum = celebration();
    const lists = listsOf({ celebrations: [mum], wishes: [] }, 'p_anne').map((l) => l.id);
    expect(lists).toEqual(['any']);
    expect(listsOf({ celebrations: [mum], wishes: [] }, 'p_robin').map((l) => l.id)).toEqual(['c_mum', 'any']);
  });
});
