// @vitest-environment happy-dom
// Home for givers (slice 5.2): home says what the reader is giving and what of others comes up, with how much is free;
// a celebration's lists say it too; a person's page shows first what waits for the reader's yes, once. The counts are
// the server's (`GiftCounts`): the page only words them. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Household, Wish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { CelebrationView } from '../src/pages/Celebrations';
import { MyWishes } from '../src/pages/MyWishes';
import { Person } from '../src/pages/Person';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const me = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { ...me, id: 'p_leo', name: 'Léo' };
const ada = { ...me, id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'] };
const household = { me, people: [me, leo, ada], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const mine = (state: string) => ({ state, named: false, over: false, celebrationId: 'c_tea', forDate: '2026-12-24', giveOn: null });
const wish = (id: string, state: string, name: string, extra: Partial<Wish> = {}) =>
  ({ id, personId: 'p_leo', celebrationId: null, name, link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
    picture: null, state, addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: false,
    ...extra }) as unknown as Wish;
const tea = { id: 'c_tea', name: 'Tea in Reykjavík', autoName: false, date: '2026-12-24', nextDate: '2026-12-24', ownDate: '2026-12-24', time: null, canPlan: false,
  plans: [], daysUntil: 14, upcoming: true, place: null, poster: null, recurrence: 'none', birthdays: [], sameDay: [], canSplit: false, host: null,
  people: ['p_anne', 'p_leo'], toApprove: 0, canEdit: false, draw: null } as unknown as Celebration;
const home = (over: Record<string, unknown> = {}) => ({ together: [], thanked: [], questions: [], next: null, celebrations: [], wishes: [],
  suggestions: [], toApprove: [], suggested: [], thanks: [], gave: [], giving: [], comingUp: [], ...over });
const personPage = (over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, person: ada,
  profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true, ...over });

let root: Root;
let routes: Record<string, unknown>;
const errors: unknown[] = [];
beforeEach(async () => {
  await setLocale('en');
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (path.endsWith('/draw')) return { status: 404, ok: false, json: async () => ({ error: 'No draw', code: 'not_found' }) };
    const body = path in routes ? routes[path] : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, json: async () => body };
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(a); });
  errors.length = 0;
  routes = { '/celebrations': { upcoming: [tea], past: [] } };
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const show = async (el: ReturnType<typeof h>) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(AddingProvider, null, el))));
  await wait(30);
  return document.body.textContent ?? '';
};

describe('home', () => {
  it('says what the reader is giving, for whom, and what of others comes up with what is free', async () => {
    routes['/home'] = home({
      giving: [{ wish: wish('w1', 'listed', 'A red kite', { gift: { mine: mine('bought') } as unknown as Wish['gift'] }), person: { id: 'p_leo', name: 'Léo' } }],
      comingUp: [{ celebration: tea, counts: { total: 3, free: 2, mine: 1 } }],
    });
    const text = await show(h(MyWishes, {}));
    expect(text).toContain('You’re giving');
    expect(text).toContain('A red kite');
    expect(text).toContain('For Léo');
    expect(text).toContain('Bought');
    expect(text).toContain('Coming up');
    expect(text).toContain('Tea in Reykjavík');
    expect(text).toContain('2 of 3 free');
    expect(text).toContain('You’re getting 1');
    expect(document.querySelector('a[href="/family/p_leo"]')).not.toBeNull();
    expect(document.querySelector('a[href="/celebrations/c_tea"]')).not.toBeNull();
    expect(errors).toEqual([]);
  });

  it('heads neither group with nothing in them, nor with a server from before them; a kid reads no counts', async () => {
    routes['/home'] = home();
    let text = await show(h(MyWishes, {}));
    expect(text).not.toContain('You’re giving');
    expect(text).not.toContain('Coming up');
    routes['/home'] = { ...home(), giving: undefined, comingUp: undefined };
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(h(MyWishes, {}));
    expect(text).not.toContain('You’re giving');
    routes['/home'] = home({ comingUp: [{ celebration: tea, counts: null }] });
    act(() => root.unmount()); root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await show(h(MyWishes, {}));
    expect(text).toContain('Tea in Reykjavík');
    expect(text).not.toContain('free');
    expect(errors).toEqual([]);
  });

  it('words it in French', async () => {
    await setLocale('fr');
    routes['/home'] = home({ comingUp: [{ celebration: tea, counts: { total: 3, free: 1, mine: 0 } }, { celebration: { ...tea, id: 'c_b' }, counts: { total: 2, free: 0, mine: 2 } }] });
    const text = await show(h(MyWishes, {}));
    expect(text).toContain('Bientôt');
    expect(text).toContain('1 sur 3 libre');
    expect(text).toContain('Tout est pris');
    expect(text).toContain('Vous en offrez 2');
  });
});

describe('a celebration’s lists', () => {
  it('say what is free on each, as the server counted it; nothing on a list without counts', async () => {
    routes['/celebrations/c_tea'] = { celebration: tea, lists: [
      { person: { id: 'p_leo', name: 'Léo' }, wishes: [wish('w1', 'listed', 'A red kite', { celebrationId: 'c_tea' }), wish('w2', 'listed', 'A scarf')], counts: { total: 2, free: 0, mine: 1 } },
      { person: { id: 'p_anne', name: 'Anne' }, wishes: [wish('w3', 'listed', 'A lamp', { personId: 'p_anne' })], counts: null },
    ] };
    const text = await show(h(CelebrationView, { id: 'c_tea' }));
    expect(text).toContain('All taken');
    expect(text).toContain('You’re getting 1');
    expect(text.match(/All taken/g)).toHaveLength(1);
    expect(errors).toEqual([]);
  });
});

describe('a person’s page', () => {
  it('shows first what waits for the reader’s yes, with Approve and Decline, and not again on the list', async () => {
    const drum = wish('w_drum', 'awaiting_parent', 'A toy drum', { personId: 'p_ada', canApprove: true });
    const paint = wish('w_paint', 'suggested', 'A paint set', { personId: 'p_ada', canApprove: true });
    routes['/people/p_ada'] = personPage({ wishes: [drum, wish('w_bike', 'listed', 'A red bike', { personId: 'p_ada' })], toApprove: [drum, paint] });
    const text = await show(h(Person, { id: 'p_ada' }));
    expect(text).toContain('Waiting for your yes');
    expect(text).toContain('Wishes and suggestions for Ada.');
    expect(document.querySelectorAll('[data-row="w_drum"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-row="w_bike"]')).toHaveLength(1);
    expect(text).toContain('A paint set');
    expect(document.querySelectorAll('.ks-wish-no').length).toBe(2);
    // first on the page: before the list
    expect(text.indexOf('A toy drum')).toBeLessThan(text.indexOf('A red bike'));
    expect(errors).toEqual([]);
  });
});
