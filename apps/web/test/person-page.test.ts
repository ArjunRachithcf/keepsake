// @vitest-environment happy-dom
// The person page's quick wins (slice 1.8): who sees what is getting given, said above the list (to a giver, to a kid,
// on one's own page; a kid's points at their "I'm making or buying something", slice 4.6c); one way to ask and one place for sizes and likes; no empty Questions group for a keeper, who
// cannot ask; "No wishes yet. Suggest one for Robin."; chips only for lists with a wish in them, in "Which list is it
// for?" too, with the any-time wishes tagged and counted apart under a chip; a kid's parents on the kid's page and
// block, read-only; and "Change birthday".
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedQuestion, Celebration, Household, Wish } from '../src/api';
import { AddingProvider, useAdding } from '../src/adding';
import { HouseholdContext, parentNames } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { Family } from '../src/pages/Family';
import { Person } from '../src/pages/Person';
import { Nav } from '../src/router';
import { ConfirmHost } from '../src/ui';
import { WishForm } from '../src/wish-form';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const typeName = async (text: string) => {
  await act(async () => { const box = document.querySelector('textarea')!; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!; set.call(box, text); box.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => { document.querySelector('form')!.requestSubmit(); });
  await wait(10);
};
// the plus button's action, as the shell would run it
let plusRun: (() => void) | null = null;
function Plus() { plusRun = useAdding().plus.run; return null; }

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true, setsBirthday: false, letsPhotos: false, canRemove: false, canInvite: false, birthday: null };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne', 'p_robin'], signsIn: false, letsPhotos: false, ownPhotos: false, setsBirthday: false, canRemove: false, canInvite: false, birthday: null };
const tom = { ...ada, id: 'p_tom', name: 'Tom', managers: [] };
const people = [anne, robin, leo, ada, tom];
const household = (me: { id: string }) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;

const wish = (id: string, name: string, celebrationId: string | null, personId = 'p_robin') =>
  ({ id, personId, celebrationId, name, link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
    picture: null, state: 'listed', addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: false }) as unknown as Wish;
const celebration = (id: string, name: string, over: Partial<Celebration> = {}) => ({ id, name, autoName: false, date: '2026-12-25', nextDate: '2027-12-25',
  ownDate: '2026-12-25', time: null, canPlan: false, plans: [], daysUntil: 300, upcoming: true, place: null, poster: null, recurrence: 'yearly', birthdays: [],
  sameDay: [], canSplit: false, host: null, people: ['p_anne', 'p_robin', 'p_leo', 'p_ada'], toApprove: 0, canEdit: false, draw: null, ...over }) as unknown as Celebration;
const xmas = celebration('c_xmas', 'Christmas');
const mothers = celebration('c_mothers', 'Mother’s Day');
const diwali = celebration('c_diwali', 'Diwali');
const birthday = celebration('c_bday', 'Robin’s birthday', { people: ['p_robin'], birthdays: [{ personId: 'p_robin', turns: 40 }] } as Partial<Celebration>);
const question = (id: string) => ({ id, text: 'Which size?', on: '2026-12-20', state: 'open', answer: null, wish: null, mine: false, arrivesAt: null }) as unknown as AskedQuestion;
const page = (person: object, over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person,
  profile: { sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null }, celebrations: [], wishes: [], keeps: false, ...over });

let root: Root;
let routes: Record<string, unknown>;
let asked: string[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = path in routes ? routes[path] : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : path === '/home' ? { toApprove: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
  routes = { '/celebrations': { upcoming: [xmas, mothers, diwali, birthday], past: [] } };
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const show = async (me: { id: string; role: string }, el: ReactElement) => {
  setReader({ kid: me.role === 'kid' });
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(AddingProvider, null, el))));
  await wait(30);
  return document.body.textContent ?? '';
};
const privacy = () => document.querySelector('.ks-privacy')?.textContent;
const chips = () => [...document.querySelectorAll('.ks-chips .chip')].map((c) => c.textContent);
const press = async (label: string) => {
  await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click(); });
  await wait(10);
};

describe('the line above the list', () => {
  it('tells a giver the person never sees who is getting what', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(privacy()).toBe('Only givers see who’s getting what. Robin never does, and a wish given once is gone from every list.');
  });

  it('tells a kid to note below what they make or buy, for the grown-ups who look after them (slice 4.6c)', async () => {
    routes['/people/p_robin'] = page(robin);
    await show(ada, h(Person, { id: 'p_robin' }));
    expect(privacy()).toBe('This is what Robin would like. Making or buying something? Note it below, so the grown-ups who look after you know. Robin never sees it.');
  });

  it('on one’s own page, says the surprise is kept', async () => {
    routes['/people/p_robin'] = page(robin, { keeps: true });
    await show(robin, h(Person, { id: 'p_robin' }));
    expect(privacy()).toBe('You never see who’s getting what, so every gift stays a surprise.');
  });

  it('comes before the list, and in French', async () => {
    await setLocale('fr');
    routes['/people/p_robin'] = page(robin, { wishes: [wish('w1', 'A kite', null)] });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(privacy()).toBe('Seuls ceux qui offrent voient qui offre quoi. Robin ne le voit jamais, et un souhait offert une fois disparaît de toutes les listes.');
    const p = document.querySelector('.ks-privacy')!, list = document.querySelector('.ks-wish')!;
    expect(p.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('nothing twice', () => {
  it('one way to ask, in the questions, and no Sizes and likes button beside the section', async () => {
    routes['/people/p_robin'] = page(robin, { questions: [], ideas: [] });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect([...document.querySelectorAll('button')].filter((b) => b.textContent?.includes('Ask Robin something'))).toHaveLength(1);
    routes['/people/p_ada'] = page(ada, { keeps: true, questions: [] });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(anne, h(Person, { id: 'p_ada' }));
    expect([...document.querySelectorAll('button')].filter((b) => b.textContent === 'Sizes and likes')).toHaveLength(0);
    expect(document.querySelectorAll('.ks-quick')).toHaveLength(0);
  });

  it('a keeper, who cannot ask, sees no empty Questions group, and sees one with a question in it', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true, questions: [] });
    let text = await show(anne, h(Person, { id: 'p_ada' }));
    expect(text).not.toContain('Questions and answers');
    expect(text).not.toContain('No questions yet.');
    routes['/people/p_ada'] = page(ada, { keeps: true, questions: [question('q1')] });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(anne, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Questions and answers');
    expect(text).toContain('Which size?');
  });

  it('a giver still sees the empty group, where they can ask', async () => {
    routes['/people/p_robin'] = page(robin, { questions: [] });
    const text = await show(leo, h(Person, { id: 'p_robin' }));
    expect(text).toContain('No questions yet.');
  });
});

describe('an empty list', () => {
  it('reads “No wishes yet. Suggest one for Robin.” to a giver, “Add one” to a keeper, and offers neither on one’s own page', async () => {
    routes['/people/p_robin'] = page(robin);
    let text = await show(leo, h(Person, { id: 'p_robin' }));
    expect(text).toContain('No wishes yet.Suggest one for Robin');
    routes['/people/p_ada'] = page(ada, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(anne, h(Person, { id: 'p_ada' }));
    expect(text).toContain('No wishes yet.Add one for Ada');
    routes['/people/p_robin'] = page(robin, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(robin, h(Person, { id: 'p_robin' }));
    expect(text).toContain('No wishes yet.');
    expect(text).not.toContain('Suggest one');
    expect(text).not.toContain('Add one');
  });

  it('on one’s own page, “Add a wish” opens the new wish there, on the chosen chip’s list, and the page stays', async () => {
    const went: string[] = [];
    const robinsXmas = celebration('c_xmas', 'Christmas', { people: ['p_anne', 'p_robin'] });
    routes['/celebrations'] = { upcoming: [robinsXmas, mothers], past: [] };
    routes['/people/p_robin'] = page(robin, { keeps: true, celebrations: [robinsXmas, mothers], wishes: [wish('w1', 'A kite', 'c_xmas'), wish('w2', 'A scarf', 'c_mothers')] });
    history.pushState({}, '', '/family/p_robin');
    setReader({ kid: false });
    act(() => root.render(h(Nav.Provider, { value: (to: string) => { went.push(to); } },
      h(HouseholdContext.Provider, { value: { household: household(robin), reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id: 'p_robin' }))))));
    await wait(30);
    expect(document.body.textContent).not.toContain('Wishes tab');
    await press('Christmas');
    await press('Add a wish');
    await wait(30);
    expect([...document.querySelectorAll('dialog[open]')].map((d) => d.textContent).join('')).toContain('New wish');
    await typeName('A tent');
    const pressed = [...document.querySelectorAll('.ks-pick button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
    expect(pressed).toEqual(['Christmas']);
    const before = asked.filter((u) => u.startsWith('/api/people/p_robin')).length;
    await act(async () => { document.querySelector('dialog[open] form')!.requestSubmit(); });
    await wait(30);
    expect(asked).toContain('/api/wishes');
    // the wish is added from here, the page reloads its list, and nobody is sent to Wishes
    expect(asked.filter((u) => u.startsWith('/api/people/p_robin')).length).toBeGreaterThan(before);
    expect(went).toEqual([]);
    history.pushState({}, '', '/');
  });

  it('on one’s own page with nothing in the list, reads “No wishes yet.” then “Add a wish”, and in French for a kid', async () => {
    routes['/people/p_robin'] = page(robin, { keeps: true });
    let text = await show(robin, h(Person, { id: 'p_robin' }));
    expect(text).toContain('No wishes yet.Add a wish');
    // a giver's page keeps its own add row
    routes['/people/p_anne'] = page(anne);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(robin, h(Person, { id: 'p_anne' }));
    expect(text).toContain('No wishes yet.Suggest one for Anne');
    expect(text).not.toContain('Add a wish');
    await setLocale('fr');
    routes['/people/p_ada'] = page(ada, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(ada, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Pas encore de souhait.Ajoute un souhait');
  });

  it('says “No wishes yet” once: the header leaves the count of none out, and the Family block says it from GET /family, in French too', async () => {
    routes['/people/p_anne'] = page(anne);
    const text = await show(leo, h(Person, { id: 'p_anne' }));
    const hero = () => document.querySelector('.ks-hero .ks-block-title')?.textContent ?? '';
    expect(hero()).not.toContain('No\u00a0wishes\u00a0yet');
    expect(hero()).not.toContain('0\u00a0wishes');
    expect(text.match(/No.wishes.yet/g)).toHaveLength(1);
    for (const who of [anne, robin, ada, tom]) routes[`/people/${who.id}`] = page(who, who === robin ? { wishes: [wish('w1', 'A kite', null)] } : {});
    routes['/people/p_leo'] = page(leo);
    // the blocks' counts are the server's (slice 5.2): for each person's next day and their any-time wishes
    const line = (personId: string, total: number, free: number, next: string | null = 'c_xmas') => ({ personId, next, counts: { total, free, mine: 0 }, wishes: total, waiting: 0, together: false, joinedWith: [] });
    routes['/family'] = { people: [line('p_anne', 0, 0), line('p_robin', 1, 1), line('p_ada', 2, 0), line('p_tom', 0, 0, null)] };
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await setLocale('fr');
    await show(leo, h(Family));
    const sub = (name: string) => [...document.querySelectorAll('.ks-block')].find((b) => b.querySelector('.ks-large')?.textContent === name)!.querySelector('.ks-block-sub')?.textContent ?? '';
    expect(sub('Anne')).toContain('Pas encore de souhait pour cette fête');
    expect(sub('Robin')).toContain('1 sur 1 libre');
    expect(sub('Ada')).toContain('Tout est pris');
    expect(sub('Robin')).not.toContain('wish');
    expect(sub('Robin')).not.toContain('free');
    // with no day coming, the any-time list has no "it" to be for (review of 5.2, 5)
    expect(sub('Tom')).toContain('Pas\u00a0encore\u00a0de\u00a0souhait');
    expect(sub('Tom')).not.toContain('cette fête');
  });

  it('tells a kid how many wishes each block has, with no counts of what is free (review of 5.2, 4)', async () => {
    const line = (personId: string, wishes: number, next: string | null) => ({ personId, next, counts: null, wishes, waiting: 0, together: false, joinedWith: [] });
    routes['/family'] = { people: [line('p_anne', 3, 'c_xmas'), line('p_robin', 0, 'c_xmas'), line('p_ada', 0, null)] };
    await show(tom, h(Family));
    const sub = (name: string) => [...document.querySelectorAll('.ks-block')].find((b) => b.querySelector('.ks-large')?.textContent === name)!.querySelector('.ks-block-sub')?.textContent ?? '';
    expect(sub('Anne')).toContain('3\u00a0wishes');
    expect(sub('Robin')).toContain('No wishes for it yet');
    expect(sub('Ada')).toContain('No\u00a0wishes\u00a0yet');
    for (const n of ['Anne', 'Robin', 'Ada']) expect(sub(n)).not.toContain('free');
  });

  it('a list with wishes keeps the usual add row', async () => {
    routes['/people/p_robin'] = page(robin, { wishes: [wish('w1', 'A kite', null)] });
    const text = await show(leo, h(Person, { id: 'p_robin' }));
    expect(text).toContain('Suggest a wish for Robin');
    expect(text).not.toContain('No wishes yet.');
  });
});

describe('the chips', () => {
  const wishes = [wish('w1', 'A kite', 'c_xmas'), wish('w2', 'A scarf', null), wish('w3', 'A book', 'c_xmas')];

  it('leave out the lists with no wish for them; ask the server once, whatever the chip', async () => {
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, mothers, diwali, birthday], wishes });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(chips()).toEqual(['All', 'Christmas', 'Any time']);
    await press('Christmas');
    expect(asked.filter((u) => u.includes('/people/p_robin'))).toEqual(['/api/people/p_robin']);
  });

  it('under a list’s chip, count its wishes and the any-time ones apart, and tag the any-time ones', async () => {
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, birthday], wishes });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('3 wishes');
    await press('Christmas');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('2 for Christmas · 1 any time');
    const rows = [...document.querySelectorAll('.ks-wish')];
    expect(rows.map((r) => r.querySelector('.row-title')!.textContent)).toEqual(['A kite', 'A scarf', 'A book']);
    expect(rows.map((r) => r.querySelector('.row-sub')?.textContent ?? '')).toEqual(['', 'Any time', '']);
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Robin’s list for Christmas');
    await press('Any time');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('1 any time');
    expect([...document.querySelectorAll('.ks-wish .row-title')].map((r) => r.textContent)).toEqual(['A scarf']);
  });

  it('count one message with both numbers, which French reorders as it needs; with no any-time wish, just the list’s', async () => {
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, diwali, birthday], wishes: [wish('w1', 'A kite', 'c_xmas'), wish('w3', 'A book', 'c_diwali')] });
    await show(leo, h(Person, { id: 'p_robin' }));
    await press('Christmas');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toMatch(/1 for Christmas$/);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await setLocale('fr');
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, birthday], wishes });
    await show(leo, h(Person, { id: 'p_robin' }));
    await press('Christmas');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('2 pour Christmas · 1 pour toute occasion');
  });

  it('in French, tag an any-time wish under a chip as the chip reads, and a wish for a list the page was not sent as a celebration', async () => {
    await setLocale('fr');
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, mothers], wishes: [wish('w1', 'Un cerf-volant', 'c_xmas'), wish('w2', 'Une écharpe', 'c_mothers'), wish('w3', 'Un livre', null), wish('w4', 'Une tente', 'c_gone')] });
    routes['/celebrations'] = { upcoming: [xmas, mothers], past: [] };
    await show(leo, h(Person, { id: 'p_robin' }));
    const tags = () => Object.fromEntries([...document.querySelectorAll('.ks-wish')].map((r) => [r.querySelector('.row-title')?.textContent, r.querySelector('.row-sub')?.textContent ?? '']));
    expect(tags()).toMatchObject({ 'Un livre': 'Toute occasion', 'Une tente': 'Une fête' });
    await press('Christmas');
    expect(chips()).toContain('Toute occasion');
    expect(tags()).toEqual({ 'Un cerf-volant': '', 'Un livre': 'Toute occasion' });
  });

  it('go back to All once the chosen list has no wish left, and the plus then files a new one under no list', async () => {
    const mug = { ...(wish('w9', 'A mug', null) as object), canApprove: true } as unknown as Wish;
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, diwali, birthday], wishes: [wish('w1', 'A kite', 'c_xmas'), mug, wish('w3', 'A book', 'c_diwali')] });
    setReader({ kid: false });
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(leo), reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id: 'p_robin' }), h(Plus)))));
    await wait(30);
    await press('Christmas');
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Robin’s list for Christmas');
    // the only Christmas wish goes; approving the mug reloads the page
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, diwali, birthday], wishes: [mug, wish('w3', 'A book', 'c_diwali')] });
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Approve'))!.click(); });
    await wait(30);
    expect(chips()).toEqual(['All', 'Diwali', 'Any time']);
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Robin’s wishes');
    await act(async () => { plusRun!(); });
    await wait(30);
    await typeName('A kite');
    const pressed = [...document.querySelectorAll('.ks-pick button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
    expect(pressed).toEqual(['Any time']);
    // a Christmas wish coming back does not bring the Christmas chip back by itself
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(leo), reload: async () => undefined } }, h(AddingProvider, null, h(Person, { id: 'p_robin' }), h(Plus)))));
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, diwali, birthday], wishes: [wish('w1', 'A kite', 'c_xmas'), mug, wish('w3', 'A book', 'c_diwali')] });
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Approve'))!.click(); });
    await wait(30);
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Robin’s wishes');
  });

  it('on one’s own page, name one’s own birthday “Your birthday” in the chip, the count, the tag and the list; a giver reads the name', async () => {
    const own = celebration('c_own', 'Robin’s birthday', { autoName: true, people: ['p_robin'], birthdays: [{ personId: 'p_robin', turns: 40 }] } as Partial<Celebration>);
    routes['/celebrations'] = { upcoming: [xmas, own], past: [] };
    const list = [wish('w1', 'A tent', 'c_own'), wish('w2', 'A scarf', null), wish('w3', 'A kite', 'c_xmas')];
    routes['/people/p_robin'] = page(robin, { keeps: true, celebrations: [xmas, own], wishes: list });
    await show(robin, h(Person, { id: 'p_robin' }));
    expect(chips()).toEqual(['All', 'Christmas', 'Your birthday', 'Any time']);
    const tags = () => [...document.querySelectorAll('.ks-wish')].map((r) => r.querySelector('.row-sub')?.textContent ?? '');
    expect(tags()).toEqual(['Your birthday', 'Any time', 'Christmas']);
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Your wishes');
    expect(document.querySelector('.ks-chips')!.getAttribute('aria-label')).toBe('Show your wishes for');
    await press('Your birthday');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('1 for your birthday · 1 any time');
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Your list for your birthday');
    await press('Christmas');
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Your list for Christmas');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, own], wishes: list });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(chips()).toEqual(['All', 'Christmas', 'Robin’s birthday', 'Any time']);
    expect(document.querySelector('.ks-chips')!.getAttribute('aria-label')).toBe('Show Robin’s wishes for');
    await press('Robin’s birthday');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('1 for Robin’s birthday · 1 any time');
    // French, for a kid on their own page: "ton anniversaire"
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await setLocale('fr');
    const adaOwn = celebration('c_ada', 'Ada’s birthday', { autoName: true, people: ['p_ada'], birthdays: [{ personId: 'p_ada', turns: 11 }] } as Partial<Celebration>);
    routes['/celebrations'] = { upcoming: [xmas, adaOwn], past: [] };
    routes['/people/p_ada'] = page(ada, { keeps: true, celebrations: [xmas, adaOwn], wishes: [wish('w4', 'Un cerf-volant', 'c_ada', 'p_ada'), wish('w5', 'Un livre', 'c_xmas', 'p_ada')] });
    await show(ada, h(Person, { id: 'p_ada' }));
    expect(chips()).toEqual(['Tous', 'Christmas', 'Ton anniversaire']);
    await press('Ton anniversaire');
    expect(document.querySelector('.ks-hero .ks-block-title')!.textContent).toContain('1 pour ton anniversaire');
    expect(document.querySelector('section[aria-label]')!.getAttribute('aria-label')).toBe('Ta liste pour ton anniversaire');
    expect(document.querySelector('.ks-chips')!.getAttribute('aria-label')).toBe('Afficher tes souhaits pour');
  });

  it('show no row when there is nothing to choose between', async () => {
    routes['/people/p_robin'] = page(robin, { celebrations: [xmas, mothers], wishes: [wish('w1', 'A kite', 'c_xmas')] });
    await show(leo, h(Person, { id: 'p_robin' }));
    expect(chips()).toEqual([]);
  });

  it('“Which list is it for?” offers the lists with a wish, the person’s own day and any time, the rest behind “More lists…”', async () => {
    await show(leo, h(WishForm, { personId: 'p_robin', celebrations: [xmas, mothers, diwali, birthday], used: ['c_xmas'], onDone: () => undefined }));
    await act(async () => { const box = document.querySelector('textarea')!; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!; set.call(box, 'A kite'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await wait(10);
    const picks = () => [...document.querySelectorAll('.ks-pick button')].map((b) => b.textContent);
    expect(picks()).toEqual(['Christmas', 'Robin’s birthday', 'Any time', 'More lists…']);
    const more = document.querySelector('.ks-pick button.is-more')!;
    // pressing it removes it, so it claims no expanded state; the focus moving to the first list says what happened
    expect([more.textContent, more.hasAttribute('aria-expanded'), more.hasAttribute('aria-pressed')]).toEqual(['More lists…', false, false]);
    await press('More lists…');
    expect(picks()).toEqual(['Christmas', 'Mother’s Day', 'Diwali', 'Robin’s birthday', 'Any time']);
    expect(document.activeElement?.textContent).toBe('Christmas');
    expect(document.querySelector('.ks-pick')!.classList.contains('is-many')).toBe(true);
  });

  it('“Which list is it for?” keeps the person’s own birthday, not someone else’s they are part of', async () => {
    const annes = celebration('c_anne', 'Anne’s birthday', { people: ['p_anne', 'p_robin'], birthdays: [{ personId: 'p_anne', turns: 50 }] } as Partial<Celebration>);
    const solo = celebration('c_solo', 'Anne’s day', { people: ['p_anne'] });
    await show(leo, h(WishForm, { personId: 'p_robin', celebrations: [xmas, annes, solo, birthday], used: [], onDone: () => undefined }));
    await typeName('A kite');
    expect([...document.querySelectorAll('.ks-pick button')].map((b) => b.textContent)).toEqual(['Robin’s birthday', 'Any time', 'More lists…']);
  });

  it('“Which list is it for?” offers every list where the page does not say which have a wish', async () => {
    await show(leo, h(WishForm, { personId: 'p_robin', celebrations: [xmas, mothers], onDone: () => undefined }));
    await act(async () => { const box = document.querySelector('textarea')!; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!; set.call(box, 'A kite'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await wait(10);
    expect([...document.querySelectorAll('.ks-pick button')].map((b) => b.textContent)).toEqual(['Christmas', 'Mother’s Day', 'Any time']);
  });
});

describe('a kid’s parents', () => {
  it('are named on the kid’s page for everyone, the reader first as “You”', async () => {
    routes['/people/p_ada'] = page(ada);
    let text = await show(leo, h(Person, { id: 'p_ada' }));
    expect(text).toContain('ParentsAnne and Robin');
    expect(text).toContain('They keep Ada’s list and say yes to the wishes others suggest. Admins choose parents.');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.startsWith('Change'))).toBe(false);
    routes['/people/p_ada'] = page(ada, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(robin, h(Person, { id: 'p_ada' }));
    expect(text).toContain('ParentsYou and Anne');
  });

  it('say “you” to a parent reading their kid’s page, alone or beside another', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true });
    let text = await show(robin, h(Person, { id: 'p_ada' }));
    expect(text).toContain('You and Anne keep Ada’s list and say yes to the wishes others suggest. Admins choose parents.');
    expect(text).not.toContain('They keep');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_ada'] = page({ ...ada, managers: ['p_robin'] }, { keeps: true });
    people[3] = { ...ada, managers: ['p_robin'] };
    try {
      text = await show(robin, h(Person, { id: 'p_ada' }));
      expect(text).toContain('ParentsYou');
      expect(text).toContain('You keep Ada’s list and say yes to the wishes others suggest. Admins choose parents.');
      expect(text).not.toContain('This parent');
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      await setLocale('fr');
      text = await show(robin, h(Person, { id: 'p_ada' }));
      expect(text).toContain('Vous vous occupez de la liste d’Ada et dites oui aux souhaits que d’autres suggèrent. Les admins choisissent les parents.');
    } finally { people[3] = ada; }
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    routes['/people/p_ada'] = page(ada, { keeps: true });
    text = await show(robin, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Vous et Anne vous occupez de la liste d’Ada et dites oui aux souhaits que d’autres suggèrent.');
  });

  it('with none the reader sees, say nothing of who keeps the list unless the reader is an admin, who is offered to choose them', async () => {
    routes['/people/p_tom'] = page(tom);
    // the kid's parents may be in a circle Léo is not in (ADR 0018, slice 4.2): no Parents group, no admin named
    let text = await show(leo, h(Person, { id: 'p_tom' }));
    expect(text).not.toContain('No parents chosen yet');
    expect(text).not.toMatch(/the admins? keeps?|Until parents are chosen/);
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    // the admin reading it keeps the list themselves
    text = await show(anne, h(Person, { id: 'p_tom' }));
    expect(text).toContain('Until parents are chosen, you keep Tom’s list and say yes to the wishes others suggest.');
    expect(text).not.toContain('the admin keeps');
    // the row names the kid (slice 4.4), and choosing them is right here
    expect(text).toContain('No parents chosen for Tom yet');
    const choose = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Choose')!;
    expect(choose.getAttribute('aria-label')).toBe('Choose Tom’s parents');
  });

  it('an admin’s button is named as one whole sentence, “Change” where parents are chosen, in French too', async () => {
    routes['/people/p_ada'] = page(ada);
    await show(anne, h(Person, { id: 'p_ada' }));
    let change = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Change')!;
    expect(change.getAttribute('aria-label')).toBe('Change Ada’s parents');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await setLocale('fr');
    await show(anne, h(Person, { id: 'p_ada' }));
    change = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Changer')!;
    expect(change.getAttribute('aria-label')).toBe('Changer les parents d’Ada');
  });

  it('an admin changes them right on the kid’s page (slice 4.4): a tick per grown-up, asked first, then saved and read again', async () => {
    routes['/people/p_ada'] = page(ada);
    const sent: { url: string; body: unknown }[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') { sent.push({ url, body: JSON.parse(String(init.body)) }); return { status: 200, ok: true, type: 'basic', json: async () => ({}) }; }
      return before(url, init);
    });
    let reloads = 0;
    setReader({ kid: false });
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(anne), reload: async () => { reloads++; } } }, h(ConfirmHost, null, h(AddingProvider, null, h(Person, { id: 'p_ada' }))))));
    await wait(30);
    const pages = () => asked.filter((u) => u.startsWith('/api/people/p_ada')).length;
    const pagesBefore = pages();
    // on every screen: a desktop too, where `ks-narrow` would hide it
    expect([...document.querySelectorAll('button')].find((b) => b.textContent === 'Change' && b.getAttribute('aria-label') === 'Change Ada’s parents')!.classList.contains('ks-narrow')).toBe(false);
    await press('Change');
    const sheet = [...document.querySelectorAll('dialog')].find((d) => d.querySelector('h2')?.textContent === 'Ada’s parents')!;
    expect(sheet).toBeTruthy();
    const boxes = [...sheet.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes.map((b) => [b.labels?.[0]?.textContent, b.checked])).toEqual([['Anne (you)', true], ['Robin', true], ['Léo', false]]);
    await act(async () => { boxes[2]!.click(); });
    await wait(10);
    expect(document.body.textContent).toContain('Make Léo a parent of Ada?');
    expect(sent).toEqual([]);
    await press('Make Léo a parent');
    await wait(10);
    expect(sent).toEqual([{ url: '/api/people/p_ada/managers', body: { managerIds: ['p_anne', 'p_robin', 'p_leo'] } }]);
    expect(reloads).toBe(1);
    expect(pages()).toBeGreaterThan(pagesBefore);
  });

  it('a grown-up who is no admin reads them only: no button, no sheet', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: true });
    await show(robin, h(Person, { id: 'p_ada' }));
    // (the name Ada goes by is a keeper's to change, slice 4.7: its own row, "Change: Name in Keepsake")
    expect([...document.querySelectorAll('button')].some((b) => (b.textContent === 'Change' || b.textContent === 'Choose') && !b.getAttribute('aria-label')?.startsWith('Change: '))).toBe(false);
    expect([...document.querySelectorAll('dialog h2')].map((x) => x.textContent)).not.toContain('Ada’s parents');
  });

  it('on the kid’s own page, are said to the kid, about their list', async () => {
    routes['/people/p_ada'] = page(ada, { keeps: false });
    let text = await show(ada, h(Person, { id: 'p_ada' }));
    expect(text).toContain('ParentsAnne and Robin');
    expect(text).toContain('Anne and Robin keep your list and say yes to the wishes others suggest.');
    expect(text).not.toContain('Ada’s list');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    // a kid with no parent they see is told nothing of who keeps their list (slice 4.2): they may be in another circle
    routes['/people/p_tom'] = page(tom, { keeps: false });
    text = await show(tom, h(Person, { id: 'p_tom' }));
    expect(text).not.toMatch(/the admins? keeps?|Until parents are chosen|No parents chosen/);
  });

  it('on the kid’s own page, read in the singular with one parent, in French too', async () => {
    const solo = { ...ada, managers: ['p_anne'] };
    people[3] = solo;
    try {
      routes['/people/p_ada'] = page(solo, { keeps: false });
      let text = await show(solo, h(Person, { id: 'p_ada' }));
      expect(text).toContain('ParentsAnne');
      expect(text).toContain('Anne keeps your list and says yes to the wishes others suggest.');
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      await setLocale('fr');
      text = await show(solo, h(Person, { id: 'p_ada' }));
      expect(text).toContain('Anne s’occupe de ta liste et dit oui aux souhaits que d’autres suggèrent.');
    } finally { people[3] = ada; }
  });

  it('with the chosen parents no longer grown-ups, name nobody as keeping the list', async () => {
    // Robin chosen as a parent, then made a kid: on the server nobody keeps Ada's list now, admins included
    const kidRobin = { ...robin, role: 'kid' };
    people[1] = kidRobin;
    people[3] = { ...ada, managers: ['p_robin'] };
    try {
      routes['/people/p_ada'] = page(people[3]);
      let text = await show(anne, h(Person, { id: 'p_ada' }));
      expect(text).toContain('No parents at the moment');
      // the admin reads it under a Change on this page, so it no longer sends them to Family settings (slice 4.4 review)
      expect(text).toContain('Admins choose parents.');
      expect(text).not.toContain('Family settings');
      expect(text).not.toContain('No parents chosen yet');
      expect(text).not.toContain('keep');
      expect([...document.querySelectorAll('button')].some((b) => b.textContent === 'Change')).toBe(true);
      act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
      text = await show(people[3], h(Person, { id: 'p_ada' }));
      expect(text).toContain('No parents at the moment');
      expect(text).not.toContain('Until parents are chosen');
    } finally { people[1] = robin; people[3] = ada; }
  });

  it('are on the kid’s block on Family, and not on a grown-up’s', async () => {
    routes['/people/p_ada'] = page(ada);
    routes['/people/p_robin'] = page(robin);
    routes['/people/p_tom'] = page(tom);
    routes['/people/p_anne'] = page(anne);
    routes['/people/p_leo'] = page(leo);
    await show(leo, h(Family));
    const sub = (name: string) => [...document.querySelectorAll('.ks-block')].find((b) => b.querySelector('.ks-large')?.textContent === name)!.querySelector('.ks-block-sub')?.textContent ?? '';
    expect(sub('Ada')).toContain('Parents: Anne and Robin');
    expect(sub('Robin')).not.toContain('Parents');
    expect(sub('Tom')).not.toContain('Parents');
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    await show(anne, h(Family));
    expect(sub('Ada')).toContain('Parents: you and Robin');
  });

  it('read in French', async () => {
    await setLocale('fr');
    expect(parentNames(['p_anne', 'p_robin'], 'p_robin', household(robin), 'vous')).toBe('vous et Anne');
    routes['/people/p_ada'] = page(ada);
    const text = await show(leo, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Ils s’occupent de la liste d’Ada et disent oui aux souhaits que d’autres suggèrent.');
  });
});

describe('the birthday button', () => {
  it('reads “Change birthday” once there is one, else asks for it', async () => {
    routes['/people/p_robin'] = page({ ...robin, setsBirthday: true, birthday: '1986-05-03' }, { keeps: true });
    let text = await show(robin, h(Person, { id: 'p_robin' }));
    expect(text).toContain('Change birthday');
    routes['/people/p_ada'] = page({ ...ada, setsBirthday: true }, { keeps: true });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(anne, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Add Ada’s birthday');
  });
});
