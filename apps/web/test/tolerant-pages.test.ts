// @vitest-environment happy-dom
// The tolerant shell (slice 0.8) on whole pages: whatever counts, names or heads wishes outside WishRow, a person's and
// a guest's questions, and an import's reasons leave out a value this release does not know, rather than counting it,
// heading an empty group with it, or writing "undefined". The server's answers here hold one such value next to known
// ones (or alone), as a newer server's would.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedQuestion, Celebration, Household, Wish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { counted } from '../src/import';
import { HouseholdContext } from '../src/household';
import { CelebrationView } from '../src/pages/Celebrations';
import { Family } from '../src/pages/Family';
import { Guest, GuestQuestions } from '../src/pages/Guest';
import { MyWishes } from '../src/pages/MyWishes';
import { Person } from '../src/pages/Person';
import { knownQuestions, QuestionsGroup } from '../src/questions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const me = { id: 'p_alex', name: 'Alex', role: 'adult', managers: [], signsIn: true };
const robin = { ...me, id: 'p_robin', name: 'Robin' };
const household = { me, people: [me, robin], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const wish = (id: string, state: string, name: string, extra: Partial<Wish> = {}) =>
  ({ id, personId: 'p_robin', celebrationId: null, name, link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
    picture: null, state, addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: false, gift: null,
    ...extra }) as unknown as Wish;
const question = (id: string, state: string, text: string) =>
  ({ id, text, on: '2026-12-20', state, answer: state === 'answered' ? 'Blue' : null, wish: null, mine: true, arrivesAt: null }) as unknown as AskedQuestion;
const xmas = { id: 'c_xmas', name: 'Christmas', autoName: false, date: '2026-12-25', nextDate: '2027-12-25', ownDate: '2026-12-25', time: null, canPlan: false,
  plans: [], daysUntil: 365, upcoming: true, place: null, poster: null, recurrence: 'yearly', birthdays: [], sameDay: [], canSplit: false, host: null,
  people: ['p_alex', 'p_robin'], toApprove: 0, canEdit: false, draw: null } as unknown as Celebration;
const home = (over: Record<string, unknown> = {}) => ({ together: [], thanked: [], questions: [], next: null, celebrations: [], wishes: [],
  suggestions: [], toApprove: [], suggested: [], thanks: [], gave: [], ...over });
const personPage = (over: Record<string, unknown> = {}) => ({ shareUntil: null, reminder: null, questions: [], ideas: [], person: robin,
  profile: { sizes: {}, likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, ...over });

let root: Root;
let routes: Record<string, unknown>;
const errors: unknown[] = [];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    if (path.endsWith('/draw')) return { status: 404, ok: false, json: async () => ({ error: 'No draw', code: 'not_found' }) };
    const body = path in routes ? routes[path] : path === '/notices' ? { notices: [], unread: 0 } : path === '/links' ? { links: [] } : {};
    return { status: 200, ok: true, json: async () => body };
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(a); });
  errors.length = 0;
  routes = { '/celebrations': { upcoming: [], past: [] } };
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const show = async (el: ReturnType<typeof h>) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(AddingProvider, null, el))));
  await wait(30);
  return document.body.textContent ?? '';
};

describe('My wishes', () => {
  it('heads no group that holds only wishes of a state this release does not know', async () => {
    const x = (id: string) => wish(id, 'x', `Gone ${id}`);
    routes['/home'] = home({ suggestions: [x('s1')], toApprove: [x('a1')], suggested: [x('g1')] });
    const text = await show(h(MyWishes, {}));
    expect(text).not.toContain('Suggested for you');
    expect(text).not.toContain('Waiting for your yes');
    expect(text).not.toContain('Your suggestions');
    expect(text).not.toContain('Gone');
    expect(errors).toEqual([]);
  });

  it('still heads a group with a known wish in it, and leaves the unknown one out', async () => {
    routes['/home'] = home({ suggestions: [wish('s1', 'x', 'A tombstone'), wish('s2', 'suggested', 'A red kite')] });
    const text = await show(h(MyWishes, {}));
    expect(text).toContain('Suggested for you');
    expect(text).toContain('A red kite');
    expect(text).not.toContain('A tombstone');
    expect(errors).toEqual([]);
  });
});

describe('a person’s page', () => {
  it('with only a wish of an unknown state, says there are none, and counts none', async () => {
    routes['/people/p_robin'] = personPage({ wishes: [wish('w1', 'x', 'A tombstone')] });
    const text = await show(h(Person, { id: 'p_robin' }));
    expect(text).toContain('No wishes yet.Suggest one for Robin');
    expect(text).not.toContain('A tombstone');
    expect(text).not.toContain('1\u00a0wish');
    // the header leaves out a count of none, which the list right below says (slice 1.8: nothing twice)
    expect(document.querySelector('.ks-hero .ks-block-title')?.textContent ?? '').not.toMatch(/wish/);
    expect(errors).toEqual([]);
  });

  it('counts and shows only the known wishes, and only the questions of a known state', async () => {
    routes['/people/p_robin'] = personPage({
      wishes: [wish('w1', 'x', 'A tombstone'), wish('w2', 'listed', 'A red kite')],
      questions: [question('q1', 'x', 'ZZ question?'), question('q2', 'answered', 'Favourite colour?')],
    });
    const text = await show(h(Person, { id: 'p_robin' }));
    expect(text).toContain('A red kite');
    expect(text).toContain('1\u00a0wish');
    expect(text).not.toContain('2\u00a0wishes');
    expect(text).not.toContain('A tombstone');
    expect(text).toContain('Favourite colour?');
    expect(text).not.toContain('ZZ question?');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('Cannot read');
    expect(errors).toEqual([]);
  });
});

describe('the family page', () => {
  // Its counts are the server's (slice 5.2, `GET /family`), counted from the wishes the server shows, so no state this
  // release does not know reaches them; the page no longer reads anyone's list or home to count.
  it('says what GET /family counts, and nothing it does not', async () => {
    routes['/family'] = { people: [{ personId: 'p_robin', next: null, counts: { total: 0, free: 0, mine: 0 }, wishes: 0, waiting: 2, together: false, joinedWith: [] }] };
    routes['/home'] = home({ toApprove: [wish('a1', 'x', 'Gone'), wish('a2', 'awaiting_parent', 'A drum'), wish('a3', 'awaiting_parent', 'A kite')] });
    routes['/people/p_robin'] = personPage({ wishes: [wish('w1', 'x', 'Gone')] });
    const text = await show(h(Family));
    expect(text).toContain('2 waiting');
    expect(text).not.toContain('3 waiting');
    // no day coming: none for "it" (review of 5.2, 5)
    expect(text).toContain('No\u00a0wishes\u00a0yet');
    expect(text).not.toContain('for it yet');
    expect(errors).toEqual([]);
  });

  it('says when each day is, and nothing it cannot count, with a server from before GET /family', async () => {
    routes['/celebrations'] = { upcoming: [xmas], past: [] };
    const text = await show(h(Family));
    expect(text).toContain('Robin');
    expect(text).not.toContain('waiting');
    expect(text).not.toContain('free');
    expect(text).not.toContain('undefined');
    expect(errors).toEqual([]);
  });
});

describe('a celebration’s page', () => {
  it('counts and names only the known wishes on each list', async () => {
    routes['/celebrations/c_xmas'] = { celebration: xmas, lists: [
      { person: { id: 'p_robin', name: 'Robin' }, wishes: [wish('w1', 'x', 'A tombstone', { celebrationId: 'c_xmas' }), wish('w2', 'listed', 'A red kite', { celebrationId: 'c_xmas' })] },
    ] };
    routes['/celebrations'] = { upcoming: [xmas], past: [] };
    const text = await show(h(CelebrationView, { id: 'c_xmas' }));
    expect(text).toContain('1 for Christmas');
    expect(text).toContain('A red kite');
    expect(text).not.toContain('2 for Christmas');
    expect(text).not.toContain('A tombstone');
    expect(errors).toEqual([]);
  });
});

describe('a guest’s page', () => {
  afterEach(() => history.replaceState(null, '', '/'));

  it('shows and counts only the known wishes; with none known, says the list is empty', async () => {
    const guestPage = (wishes: Wish[]) => ({ endsAt: null, opensLeft: null, sharedBy: 'Alex', timeZone: 'UTC', link: 'l_1', kind: 'share', name: 'Sam',
      currency: 'CHF', person: { id: 'p_robin', name: 'Robin' }, profile: null, celebration: null, draw: null, wishes,
      questions: [question('q1', 'x', 'ZZ question?')], lastDay: null, secondDeviceOn: null, reissued: null, occasions: [], answeredBy: null });
    const open = async (wishes: Wish[]) => {
      history.replaceState(null, '', `/guest#${'a'.repeat(43)}`);
      routes['/guest/session'] = guestPage(wishes);
      await show(h(Guest));
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
      await act(async () => { button.click(); });
      await wait(30);
      return document.body.textContent ?? '';
    };
    let text = await open([wish('w1', 'x', 'A tombstone'), wish('w2', 'listed', 'A red kite')]);
    expect(text).toContain('A red kite');
    expect(text).not.toContain('A tombstone');
    expect(text).not.toContain('Nothing on the list yet.');
    expect(text).not.toContain('ZZ question?');
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    text = await open([wish('w1', 'x', 'A tombstone')]);
    expect(text).toContain('Nothing on the list yet.');
    expect(text).not.toContain('A tombstone');
    expect(errors).toEqual([]);
  });
});

describe('questions of a state this release does not know', () => {
  const qs = [question('q1', 'x', 'ZZ question?'), question('q2', 'open', 'Favourite colour?')];

  it('are left out of the known questions', () => {
    expect(knownQuestions(qs).map((q) => q.id)).toEqual(['q2']);
    expect(knownQuestions([question('q3', 'toString', 'Odd?')])).toEqual([]);
  });

  it('render no row in a person’s questions; alone, the group says there are none', async () => {
    let text = await show(h(QuestionsGroup, { name: 'Robin', questions: qs, onChanged: () => undefined }));
    expect(text).not.toContain('ZZ question?');
    expect(text).toContain('Favourite colour?');
    expect(document.querySelectorAll('li[data-row]')).toHaveLength(1);
    text = await show(h(QuestionsGroup, { name: 'Robin', questions: [qs[0]!], onChanged: () => undefined }));
    expect(text).toContain('No questions yet.');
    expect(errors).toEqual([]);
  });

  it('render no row in a guest’s questions, as on a person’s page', async () => {
    const text = await show(h(GuestQuestions, { name: 'Robin', questions: qs, onAsk: () => undefined }));
    expect(text).not.toContain('ZZ question?');
    expect(text).toContain('Favourite colour?');
    expect(text).toContain('No answer yet');
    expect(errors).toEqual([]);
  });
});

describe('an import reason this release has no words for', () => {
  it('is left out, not written as "undefined"', () => {
    const words = { link_dropped: 'import.linkDropped' } as Record<string, 'import.linkDropped'>;
    expect(counted(['link_dropped', 'x', 'link_dropped', 'x'], words)).toEqual(['2 with a link that is not a web address (left out)']);
    expect(counted(['toString'], words)).toEqual([]);
  });
});

