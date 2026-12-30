// @vitest-environment happy-dom
// Year and draw copy (slice 1.9): a same-day label names the other birthday, never the row's own (Family bug 2), and
// "your birthday" where the other is the reader's; one's own birthday is said to them, and on the day it is a happy
// birthday; one's draw reads "Tap to see who you drew" and "Hidden again. Only you know."; a celebration without a
// draw is not asked for one (no 404 in the console). In English and French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, SameDay } from '../src/api';
import { AddingProvider } from '../src/adding';
import { ageToday, isBirthdayToday, nameFor, turnsText } from '../src/blocks';
import { DrawCard } from '../src/draw';
import { budgetAbout, setTimeZone } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { CelebrationView, JustMade, sameDayLine } from '../src/pages/Celebrations';
import { MyWishes } from '../src/pages/MyWishes';
import { otherDay } from '../src/same-day';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const text = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: false };
const household = (me = anne) => ({ me, people: [anne, leo, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;

const birthday = (id: string, of: string, name: string, over: Partial<Celebration> = {}) => ({
  id, name, autoName: true, date: '2000-03-04', nextDate: '2027-03-04', ownDate: '2027-03-04', time: null, canPlan: false, plans: [], daysUntil: 68,
  upcoming: true, place: null, poster: null, recurrence: 'yearly', birthdays: [{ personId: of, turns: 27 }], sameDay: [], canSplit: false, host: null,
  people: [of], toApprove: 0, canEdit: false, draw: null, ...over,
}) as unknown as Celebration;
const together = (mine: string, ours: string[], id: string, theirs: string[], name: string): SameDay =>
  ({ mine, ours, id, theirs, name, date: '2027-03-04', ask: 'none', both: false });

let root: Root;
let routes: Record<string, unknown>;
let asked: string[];
beforeEach(async () => {
  // "today" is the household's day (UTC here): 26 December 2026, whenever the tests run
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
  await setLocale('en'); setReader({ kid: false });
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  asked = [];
  routes = {};
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    asked.push(path);
    if (path.endsWith('/draw')) return { status: 404, ok: false, json: async () => ({ error: 'No draw', code: 'not_found' }) };
    const body = path in routes ? routes[path] : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, json: async () => body };
  });
});
afterEach(async () => { vi.useRealTimers(); act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); await setLocale('en'); setReader({ kid: false }); });
const show = async (el: ReturnType<typeof h>, hh = household()) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } }, h(AddingProvider, null, el))));
  await wait(30);
  return text();
};

describe('a same-day label names the other birthday', () => {
  const names = new Map([['c_anne', 'Anne’s birthday'], ['c_leo', 'Léo’s birthday'], ['c_ada', 'Ada’s birthday']]);
  const nameOf = (id: string) => names.get(id);

  it('on the other one\'s row, read by someone who speaks only for theirs: the reader\'s, not the row\'s own name', () => {
    // Anne speaks for her birthday only; on Léo's row the server's `mine` is hers and `id` is Léo's row itself
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday', { sameDay: [together('c_anne', ['p_anne'], 'c_leo', ['p_leo'], 'Léo’s birthday')] });
    expect(sameDayLine(leos, 'p_anne', nameOf)).toBe('Same day as your birthday');
  });
  it('on a kid\'s row, read by a parent whose own is the other: "your birthday"', () => {
    const adas = birthday('c_ada', 'p_ada', 'Ada’s birthday', { sameDay: [together('c_ada', ['p_ada'], 'c_anne', ['p_anne'], 'Anne’s birthday')] });
    expect(sameDayLine(adas, 'p_anne', nameOf)).toBe('Same day as your birthday');
  });
  it('on the reader\'s own row: the other one, by its name', () => {
    const annes = birthday('c_anne', 'p_anne', 'Anne’s birthday', { sameDay: [together('c_anne', ['p_anne'], 'c_leo', ['p_leo'], 'Léo’s birthday')] });
    expect(sameDayLine(annes, 'p_anne', nameOf)).toBe('Same day as Léo’s birthday');
  });
  it('on Léo\'s row, read by Ada\'s parent: Ada\'s birthday, from the year\'s names; nothing where that name is not known', () => {
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday', { sameDay: [together('c_ada', ['p_ada'], 'c_leo', ['p_leo'], 'Léo’s birthday')] });
    expect(sameDayLine(leos, 'p_anne', nameOf)).toBe('Same day as Ada’s birthday');
    expect(sameDayLine(leos, 'p_anne', () => undefined)).toBeNull();
    expect(otherDay(leos.sameDay[0]!, 'c_leo', 'p_anne', () => undefined)).toBeNull();
  });
  it('in French', async () => {
    await setLocale('fr');
    const leos = birthday('c_leo', 'p_leo', 'L’anniversaire de Léo', { sameDay: [together('c_anne', ['p_anne'], 'c_leo', ['p_leo'], 'L’anniversaire de Léo')] });
    expect(sameDayLine(leos, 'p_anne', nameOf)).toBe('Le même jour que votre anniversaire');
    const annes = birthday('c_anne', 'p_anne', 'L’anniversaire d’Anne', { sameDay: [together('c_anne', ['p_anne'], 'c_leo', ['p_leo'], 'L’anniversaire de Léo')] });
    expect(sameDayLine(annes, 'p_anne', nameOf)).toBe('Même jour\u00a0: L’anniversaire de Léo');
  });
  it('the card on the other one\'s page says it is your birthday, not the page\'s own', async () => {
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday', { sameDay: [together('c_anne', ['p_anne'], 'c_leo', ['p_leo'], 'Léo’s birthday')] });
    routes = { '/celebrations/c_leo': { celebration: leos, lists: [] }, '/celebrations': { upcoming: [leos, birthday('c_anne', 'p_anne', 'Anne’s birthday')], past: [] } };
    const page = await show(h(CelebrationView, { id: 'c_leo' }));
    expect(page).toContain('Your birthday is the same day');
    expect(page).not.toContain('Léo’s birthday is the same day');
  });
});

describe('one\'s own birthday is said to them', () => {
  it('"Your birthday" for one\'s own that Keepsake names; a given name, a shared one and someone else\'s stay', () => {
    expect(nameFor(birthday('c_anne', 'p_anne', 'Anne’s birthday'), 'p_anne')).toBe('Your birthday');
    expect(nameFor(birthday('c_anne', 'p_anne', 'Anne’s 40th', { autoName: false }), 'p_anne')).toBe('Anne’s 40th');
    expect(nameFor(birthday('c_leo', 'p_leo', 'Léo’s birthday'), 'p_anne')).toBe('Léo’s birthday');
    const shared = birthday('c_two', 'p_anne', 'Anne and Léo’s birthday', { birthdays: [{ personId: 'p_anne', turns: 27 }, { personId: 'p_leo', turns: 30 }] });
    expect(nameFor(shared, 'p_anne')).toBe('Anne and Léo’s birthday');
  });
  it('"You turn 27" on one\'s own, "Turns 30" on someone else\'s; in French, "tu" for a kid', async () => {
    const who = (id: string) => ({ me: id === 'p_anne', name: id });
    expect(turnsText(birthday('c_anne', 'p_anne', 'x'), who)).toBe('You turn 27');
    expect(turnsText(birthday('c_leo', 'p_leo', 'x', { birthdays: [{ personId: 'p_leo', turns: 30 }] }), who)).toBe('Turns 30');
    await setLocale('fr');
    // no tense: it reads true before the day and on it (no "Vous aurez" under "Joyeux anniversaire")
    expect(turnsText(birthday('c_anne', 'p_anne', 'x'), who)).toBe('Vous fêtez vos 27 ans');
    setReader({ kid: true });
    expect(turnsText(birthday('c_anne', 'p_anne', 'x', { birthdays: [{ personId: 'p_anne', turns: 9 }] }), who)).toBe('Tu fêtes tes 9 ans');
  });
  it('someone else\'s age and a shared birthday\'s ages in the page\'s language, not English beside French', async () => {
    const who = (id: string) => ({ me: id === 'p_anne', name: id === 'p_anne' ? 'Anne' : 'Léo' });
    const shared = (...b: [string, number][]) => birthday('c_two', 'p_anne', 'x', { birthdays: b.map(([personId, turns]) => ({ personId, turns })) });
    expect(turnsText(shared(['p_leo', 30], ['p_anne', 27]), who)).toBe('Léo turns 30, you 27');
    await setLocale('fr');
    expect(turnsText(birthday('c_leo', 'p_leo', 'x', { birthdays: [{ personId: 'p_leo', turns: 30 }] }), who)).toBe('Fête ses 30 ans');
    expect(turnsText(shared(['p_anne', 27], ['p_leo', 30]), who)).toBe('Vous fêtez vos 27 ans, Léo ses 30 ans');
    expect(turnsText(shared(['p_leo', 30], ['p_anne', 27]), who)).toBe('Léo fête ses 30 ans, vous vos 27 ans');
    setReader({ kid: true });
    expect(turnsText(shared(['p_leo', 30], ['p_anne', 9]), who)).toBe('Léo fête ses 30 ans, toi tes 9 ans');
  });
  const home = (next: Celebration) => ({ together: [], thanked: [], questions: [], next, celebrations: [next], wishes: [], suggestions: [], toApprove: [], suggested: [], thanks: [], gave: [] });
  it('home: "Your birthday is in" before the day; on the day, a happy birthday with the age', async () => {
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 14 })) };
    let page = await show(h(MyWishes, {}));
    expect(page).toContain('Your birthday is in');
    expect(page).toContain('See your birthday');
    expect(page).not.toContain('Anne’s birthday is');
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26' })) };
    page = await show(h(MyWishes, {}));
    expect(page).toContain('You turn 27 today');
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).not.toContain('Anne’s birthday is');
  });
  it('home on one\'s own day while the household\'s is still the day before (slice 3.5): happy birthday, and whose day it is there', async () => {
    // 01:00 on the 27th in Tokyo, 17:00 on the 26th in Zurich: the server counts the reader's own day
    vi.setSystemTime(new Date('2026-12-26T16:00:00Z'));
    setTimeZone('Europe/Zurich', null, 'Asia/Tokyo');
    try {
      routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 0, nextDate: '2026-12-27', ownDate: '2026-12-27' })) };
      const page = await show(h(MyWishes, {}));
      expect(page).toContain('Happy birthday, Anne!');
      expect(document.querySelector('.ks-next .ks-reel-zone')?.textContent).toBe('It is still the 26th in Zurich.');
    } finally { setTimeZone(null); }
  });
  it('home on a kid\'s day, in French: "tu"', async () => {
    await setLocale('fr'); setReader({ kid: true });
    routes = { '/home': home(birthday('c_ada', 'p_ada', 'L’anniversaire d’Ada', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26', birthdays: [{ personId: 'p_ada', turns: 9 }] })) };
    const page = await show(h(MyWishes, {}), household(ada as typeof anne));
    expect(page).toContain('Tu as 9 ans aujourd’hui');
    expect(page).toContain('Joyeux anniversaire, Ada !');
  });
  it('someone else\'s birthday today is not one\'s own: no happy birthday', async () => {
    routes = { '/home': home(birthday('c_leo', 'p_leo', 'Léo’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26' })) };
    const page = await show(h(MyWishes, {}));
    expect(page).toContain('Léo’s birthday is');
    expect(page).not.toContain('Happy birthday');
  });
  const fresh = () => { act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div'))); };
  it('home: a happy birthday on the birthday itself, not on another day chosen to celebrate it', async () => {
    // celebrated today, its own day in three days: no happy birthday, "Celebrating your birthday / today"
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-29', birthdays: [{ personId: 'p_anne', turns: null }] })) };
    let page = await show(h(MyWishes, {}));
    expect(page).not.toContain('Happy birthday');
    expect(page).not.toContain('It is your birthday');
    expect(page).toContain('Celebrating your birthday');
    fresh();
    // its own day today, celebrated in two days: happy birthday with the age, though the celebration is still ahead
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 2, nextDate: '2026-12-28', ownDate: '2026-12-26' })) };
    page = await show(h(MyWishes, {}));
    expect(page).toContain('You turn 27 today');
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).not.toContain('Your birthday is in');
    expect(document.querySelector('.ks-next')?.className).toContain('tone-deep');
  });
  // Celebrated two days early: once that day has passed, the server's next own day is next year's on the birthday itself
  // (celebrations/dates.ts `occurrence`), and the age it sends is next year's; the birthday's date still says today.
  const early = (over: Partial<Celebration> = {}) => birthday('c_anne', 'p_anne', 'Anne’s birthday',
    { date: '2025-12-26', daysUntil: 365, nextDate: '2027-12-26', ownDate: '2027-12-26', birthdays: [{ personId: 'p_anne', turns: 28 }], ...over });
  it('a birthday celebrated earlier is still its own day on the day itself, with this year\'s age', () => {
    expect(isBirthdayToday(early(), 'p_anne')).toBe(true);
    expect(ageToday(early(), 'p_anne')).toBe(27);
    expect(isBirthdayToday(early(), 'p_leo')).toBe(false);
    expect(isBirthdayToday(early({ date: '2025-12-27', nextDate: '2026-12-27', ownDate: '2026-12-27', daysUntil: 1 }), 'p_anne')).toBe(false);
    expect(ageToday(early({ birthdays: [{ personId: 'p_anne', turns: null }] }), 'p_anne')).toBe(null);
  });
  it('home: a happy birthday on the day itself when the family celebrated it earlier', async () => {
    routes = { '/home': home(early()) };
    const page = await show(h(MyWishes, {}));
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('You turn 27 today');
    expect(page).not.toContain('Your birthday is in');
    expect(page).not.toContain('28');
    expect(document.querySelector('.ks-next')?.className).toContain('tone-deep');
  });
  it('the birthday page: a happy birthday on the day itself when it was celebrated earlier', async () => {
    const annes = early();
    routes = { '/celebrations/c_anne': { celebration: annes, lists: [] }, '/celebrations': { upcoming: [annes], past: [] } };
    let page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Happy birthday, Anne!');
    // under it this year's age, as home says it, not next year's that is sent
    expect(page).toContain('You turn 27 today');
    expect(page).not.toContain('turn 28');
    fresh();
    const shared = early({ name: 'Anne and Léo’s birthday', people: ['p_anne', 'p_leo'], birthdays: [{ personId: 'p_leo', turns: 30 }, { personId: 'p_anne', turns: 28 }] });
    routes = { '/celebrations/c_anne': { celebration: shared, lists: [] }, '/celebrations': { upcoming: [shared], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('Léo turns 29, you 27');
    expect(page).not.toContain('30');
    fresh();
    await setLocale('fr');
    const fr = early({ name: 'L’anniversaire d’Anne' });
    routes = { '/celebrations/c_anne': { celebration: fr, lists: [] }, '/celebrations': { upcoming: [fr], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Joyeux anniversaire, Anne !');
    expect(page).toContain('Vous avez 27 ans aujourd’hui');
    expect(page).not.toContain('28');
  });
  // Second review of 4.3: shared with someone who hides their age, the birthday's first date reaches the reader as the
  // last time its day came (view.ts `firstDate`), today on the birthday itself, so it is still found when celebrated earlier.
  it('celebrated earlier and shared with someone who hides their age: still a happy birthday on the day itself', async () => {
    const shared = early({ name: 'Anne and Léo’s birthday', date: '2026-12-26', people: ['p_anne', 'p_leo'], birthdays: [{ personId: 'p_leo', turns: null }, { personId: 'p_anne', turns: 28 }] });
    expect(isBirthdayToday(shared, 'p_anne')).toBe(true);
    expect(isBirthdayToday(shared, 'p_leo')).toBe(true);
    // the next return as the first date (what the server sent before) loses it
    expect(isBirthdayToday({ ...shared, date: '2027-12-26' }, 'p_anne')).toBe(false);
    routes = { '/home': home(shared) };
    let page = await show(h(MyWishes, {}));
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('You turn 27 today');
    fresh();
    routes = { '/celebrations/c_anne': { celebration: shared, lists: [] }, '/celebrations': { upcoming: [shared], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('You turn 27');
    expect(page).not.toContain('turn 28');
    expect(page).not.toContain('Léo turns');
  });
  it('one\'s own list page adds "a wish for your birthday"; someone else\'s keeps its name; in French too', async () => {
    const annes = birthday('c_anne', 'p_anne', 'Anne’s birthday');
    // Anne and Léo made theirs one: Keepsake names it, and it is not "your birthday" (it is two people's)
    const ours = birthday('c_leo', 'p_leo', 'Anne and Léo’s birthday', { daysUntil: 100, nextDate: '2027-04-05', ownDate: '2027-04-05', people: ['p_leo', 'p_anne'], celebrated: ['p_leo', 'p_anne'], birthdays: [{ personId: 'p_leo', turns: 30 }, { personId: 'p_anne', turns: 27 }] });
    routes = { '/home': { ...home(annes), celebrations: [annes, ours] } };
    let page = await show(h(MyWishes, { list: 'c_anne' }));
    expect(page).toContain('Your birthday, ');
    expect(page).toContain('Add a wish for your birthday');
    expect(page).not.toContain('Add a wish for Anne’s birthday');
    fresh();
    page = await show(h(MyWishes, { list: 'c_leo' }));
    expect(page).toContain('Add a wish for Anne and Léo’s birthday');
    fresh();
    // someone else's birthday Anne only joins in (its draw kept her on it, slice 6.1): no list of hers for it
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday', { daysUntil: 100, nextDate: '2027-04-05', ownDate: '2027-04-05', people: ['p_leo', 'p_anne'], celebrated: ['p_leo'] });
    routes = { '/home': { ...home(annes), celebrations: [annes, leos] } };
    page = await show(h(MyWishes, { list: 'c_leo' }));
    expect(page).not.toContain('Léo’s birthday');
    fresh();
    await setLocale('fr');
    const fr = birthday('c_anne', 'p_anne', 'L’anniversaire d’Anne');
    routes = { '/home': home(fr) };
    page = await show(h(MyWishes, { list: 'c_anne' }));
    expect(page).toContain('Ajouter un souhait pour votre anniversaire');
    // the any-time list and what is left of earlier celebrations are in French too, not English beside it
    fresh();
    const kite = { id: 'w1', name: 'Cerf-volant', personId: 'p_anne', celebrationId: 'c_gone', state: 'listed' };
    routes = { '/home': { ...home(fr), wishes: [kite] } };
    page = await show(h(MyWishes, { list: 'any' }));
    expect(page).toContain('Toute occasion');
    expect(page).toContain('Ajouter un souhait pour toute occasion');
    expect(page).toContain('Des fêtes passées');
    expect(page).not.toMatch(/Any time|any time|From earlier/);
  });
  it('home: a shared birthday is festive on the day too, with the reader\'s own age; its name stays', async () => {
    const shared = birthday('c_two', 'p_anne', 'Anne and Léo’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26', people: ['p_anne', 'p_leo'],
      birthdays: [{ personId: 'p_leo', turns: 30 }, { personId: 'p_anne', turns: 27 }] });
    routes = { '/home': home(shared) };
    const page = await show(h(MyWishes, {}));
    expect(page).toContain('You turn 27 today');
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('Anne and Léo’s birthday, ');
  });
  it('home: the line over the countdown is one sentence in the page\'s language, and one\'s own list block is "Your birthday"', async () => {
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 15, nextDate: '2027-01-10', ownDate: '2027-01-10' })) };
    let page = await show(h(MyWishes, {}));
    expect(page).toContain('Your birthday is in15 days');
    expect(page).toContain('Your birthday, ');
    expect(page).not.toContain('Anne’s birthday, ');
    fresh();
    await setLocale('fr');
    routes = { '/home': home(birthday('c_anne', 'p_anne', 'L’anniversaire d’Anne', { daysUntil: 15, nextDate: '2027-01-10', ownDate: '2027-01-10' })) };
    page = await show(h(MyWishes, {}));
    expect(page).toContain('Votre anniversaire est dans15 jours');
    expect(page).not.toContain(' is ');
    fresh();
    routes = { '/home': home(birthday('c_leo', 'p_leo', 'L’anniversaire de Léo', { daysUntil: 1, nextDate: '2026-12-27', ownDate: '2026-12-27' })) };
    page = await show(h(MyWishes, {}));
    // (the reel rolls over from yesterday's "2 jours" once a day)
    expect(page).toMatch(/L’anniversaire de Léo, c’est(2 jours)?demain/);
  });
  it('one\'s own birthday page says "your birthday" inside its sentences too; someone else\'s keeps its name', async () => {
    const annes = birthday('c_anne', 'p_anne', 'Anne’s birthday');
    routes = { '/celebrations/c_anne': { celebration: annes, lists: [{ person: anne, wishes: [] }] }, '/celebrations': { upcoming: [annes], past: [] } };
    let page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Add a wish for your birthday');
    expect(page).not.toContain('Anne’s birthday');
    fresh();
    const withWish = { person: anne, wishes: [{ id: 'w1', name: 'Kite', celebrationId: 'c_anne', state: 'listed' }, { id: 'w2', name: 'Book', celebrationId: null, state: 'listed' }] };
    routes = { '/celebrations/c_anne': { celebration: annes, lists: [withWish] }, '/celebrations': { upcoming: [annes], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('1 for your birthday');
    fresh();
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday', { people: ['p_leo', 'p_anne'] });
    routes = { '/celebrations/c_leo': { celebration: leos, lists: [{ person: anne, wishes: [] }] }, '/celebrations': { upcoming: [leos], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_leo' }));
    expect(page).toContain('Add a wish for Léo’s birthday');
    expect(page).not.toContain('your birthday');
  });
  it('the birthday page: no happy birthday on a day chosen to celebrate it; one on its own day with the celebration still ahead', async () => {
    const moved = birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-29' });
    routes = { '/celebrations/c_anne': { celebration: moved, lists: [] }, '/celebrations': { upcoming: [moved], past: [] } };
    let page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).not.toContain('Happy birthday');
    fresh();
    const later = birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 2, nextDate: '2026-12-28', ownDate: '2026-12-26' });
    routes = { '/celebrations/c_anne': { celebration: later, lists: [] }, '/celebrations': { upcoming: [later], past: [] } };
    page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Happy birthday, Anne!');
  });
  it('the birthday page in French on the day: the age without a future tense', async () => {
    await setLocale('fr');
    const annes = birthday('c_anne', 'p_anne', 'L’anniversaire d’Anne', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26' });
    routes = { '/celebrations/c_anne': { celebration: annes, lists: [] }, '/celebrations': { upcoming: [annes], past: [] } };
    const page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(page).toContain('Joyeux anniversaire, Anne !');
    expect(page).toContain('Vous fêtez vos 27 ans');
    expect(page).not.toContain('aurez');
  });
  it('one\'s own birthday page: titled "Your birthday", and a happy birthday on the day', async () => {
    const annes = birthday('c_anne', 'p_anne', 'Anne’s birthday', { daysUntil: 0, nextDate: '2026-12-26', ownDate: '2026-12-26' });
    routes = { '/celebrations/c_anne': { celebration: annes, lists: [] }, '/celebrations': { upcoming: [annes], past: [] } };
    const page = await show(h(CelebrationView, { id: 'c_anne' }));
    expect(document.querySelector('h1')?.textContent).toBe('Your birthday');
    expect(page).toContain('Happy birthday, Anne!');
    expect(page).toContain('You turn 27');
  });
});

describe('the draw', () => {
  const xmas = { ...birthday('c_xmas', 'p_anne', 'Christmas'), autoName: false, birthdays: [], people: ['p_anne', 'p_leo'] } as Celebration;
  const card = (mine: Record<string, unknown>) => h(DrawCard, {
    draw: { drawn: true, redrawnAt: null, drawTogetherAt: null, budgetMinor: null, mine: { opened: false, canOpen: true, sealed: false, unreadable: false, receiverGuest: false, receiver: null, ...mine } },
    setDraw: () => undefined, setError: () => undefined, error: null, load: async () => undefined, celebration: xmas, onChanged: () => undefined, url: '/celebrations/c_xmas/draw',
  } as unknown as Parameters<typeof DrawCard>[0]);
  it('ready: "Tap to see who you drew"', async () => {
    const page = await show(card({}));
    expect(page).toContain('Tap to see who you drew');
    expect(page).not.toContain('Hold to');
  });
  it('seen and hidden again: "Hidden again. Only you know."; in French too', async () => {
    let page = await show(card({ opened: true, receiver: { id: 'p_leo', name: 'Léo' } }));
    expect(page).toContain('Hidden again');
    expect(page).toContain('Only you know.');
    expect(page).not.toContain('Sealed again');
    await act(async () => { await setLocale('fr'); });
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    page = await show(card({ opened: true, receiver: { id: 'p_leo', name: 'Léo' } }));
    expect(page).toContain('De nouveau caché');
    expect(page).toContain('Touchez pour voir qui vous avez tiré');
  });
  it('the budget, and about what it is in the reader\'s currency (slice 3.3b): dated when the rate is old, for a kid in French with "toi"', async () => {
    const budgeted = (budgetApprox?: object) => h(DrawCard, {
      draw: { drawn: true, redrawnAt: null, drawTogetherAt: null, budgetMinor: 5000, budgetCurrency: 'CHF', ...(budgetApprox ? { budgetApprox } : {}),
        mine: { opened: false, canOpen: true, sealed: false, unreadable: false, receiverGuest: false, receiver: null } },
      setDraw: () => undefined, setError: () => undefined, error: null, load: async () => undefined, celebration: xmas, onChanged: () => undefined, url: '/celebrations/c_xmas/draw',
    } as unknown as Parameters<typeof DrawCard>[0]);
    const again = () => { act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div'))); };
    const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
    expect(plain(await show(budgeted()))).toContain('About CHF 50. Only you will know.');
    again();
    expect(plain(await show(budgeted({ amountMinor: 537000, currency: 'INR', rateOf: null })))).toContain('About CHF 50 (about ₹5,370 for you). Only you will know.');
    again();
    expect(plain(await show(budgeted({ amountMinor: 537000, currency: 'INR', rateOf: '2026-12-12' })))).toContain('About CHF 50 (about ₹5,370 for you, rate of 12 Dec).');
    // a guest's page reads its own words, the same in English
    expect(plain(budgetAbout(5000, 'CHF', { amountMinor: 9360, currency: 'JPY', rateOf: null }, true))).toBe('About CHF 50 (about JP¥9,360 for you).');
    await act(async () => { await setLocale('fr'); setReader({ kid: true }); });
    again();
    expect(plain(await show(budgeted({ amountMinor: 537000, currency: 'INR', rateOf: null })))).toMatch(/Environ 50 CHF \(environ 5 ?370 ₹ pour toi\)\./);
    act(() => setReader({ kid: false }));
    expect(plain(budgetAbout(5000, 'CHF', { amountMinor: 5400, currency: 'EUR', rateOf: '2026-12-12' }, true))).toMatch(/^Environ 50 CHF \(environ 54 € pour vous, taux du 12 déc\.?\)\.$/);
  });
  it('a celebration with no draw is not asked for one; one with a draw is', async () => {
    routes = { '/celebrations/c_xmas': { celebration: xmas, lists: [] }, '/celebrations': { upcoming: [xmas], past: [] } };
    await show(h(CelebrationView, { id: 'c_xmas' }));
    expect(asked).toContain('/celebrations/c_xmas');
    expect(asked.filter((p) => p.endsWith('/draw'))).toEqual([]);
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    const drawn = { ...xmas, draw: { year: 2026, on: '2026-12-25', drawn: false, opened: 0, total: 2, mine: 'waiting' } } as Celebration;
    routes = { '/celebrations/c_xmas': { celebration: drawn, lists: [] }, '/celebrations': { upcoming: [drawn], past: [] } };
    await show(h(CelebrationView, { id: 'c_xmas' }));
    expect(asked.filter((p) => p.endsWith('/draw'))).toEqual(['/celebrations/c_xmas/draw']);
  });
});

// the page's line under the title joins weekday and date as the language does: German puts a comma between them
describe('the day under a celebration\'s title', () => {
  it('reads "Thursday 4 March" in English and "Donnerstag, 4. März" in German', async () => {
    const leos = birthday('c_leo', 'p_leo', 'Léo’s birthday');
    routes = { '/celebrations/c_leo': { celebration: leos, lists: [] }, '/celebrations': { upcoming: [leos], past: [] } };
    expect(await show(h(CelebrationView, { id: 'c_leo' }))).toContain('Thursday 4 March, ');
    act(() => root.unmount()); document.body.innerHTML = '';
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await setLocale('de');
    expect(await show(h(CelebrationView, { id: 'c_leo' }))).toContain('Donnerstag, 4. März, ');
  });
});

describe('who is celebrated on home and a new celebration\'s page (slice 6.1)', () => {
  const mum = (over: Partial<Celebration> = {}) => birthday('c_mum', 'p_leo', 'Mother’s Day', { autoName: false, birthdays: [], people: ['p_leo', 'p_anne', 'p_ada'], celebrated: ['p_leo'], ...over });
  const home = (cs: Celebration[]) => ({ together: [], thanked: [], questions: [], next: cs[0] ?? null, celebrations: cs, wishes: [], suggestions: [], toApprove: [], suggested: [], thanks: [], gave: [] });

  it('home: a Mother\'s Day Anne only joins in is planned together, so no "Nothing planned together yet"', async () => {
    routes = { '/home': home([mum()]) };
    expect(await show(h(MyWishes, {}))).not.toContain('Nothing planned together yet');
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    // nor to Léo, who alone is celebrated on it
    expect(await show(h(MyWishes, {}), household(leo as typeof anne))).not.toContain('Nothing planned together yet');
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    // a birthday alone still asks
    routes = { '/home': home([birthday('c_anne', 'p_anne', 'Anne’s birthday')]) };
    expect(await show(h(MyWishes, {}))).toContain('Nothing planned together yet');
  });

  it('just made: "Whoever is celebrated has a list" where someone joins in, "Everyone in it" where nobody does', async () => {
    const open = () => undefined;
    expect(await show(h(JustMade, { c: mum({ celebrated: ['p_leo'] }), inIt: false, canDraw: false, open }))).toContain('Whoever is celebrated has a list for it now, on their Wishes page.');
    expect(text()).not.toContain('Everyone in it');
    expect(await show(h(JustMade, { c: mum({ celebrated: ['p_leo', 'p_anne', 'p_ada'] }), inIt: true, canDraw: false, open }))).toContain('Everyone in it has a list for it now, on their Wishes page.');
    await setLocale('fr');
    expect(await show(h(JustMade, { c: mum(), inIt: false, canDraw: false, open }))).toContain('Chaque personne fêtée a maintenant une liste pour cette fête');
  });
});
