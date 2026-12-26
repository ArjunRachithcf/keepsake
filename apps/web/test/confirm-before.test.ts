// @vitest-environment happy-dom
// Confirm before (slice 1.4): a decline, the first draw of the names, a tick that makes someone a kid's parent and a
// change of the household's currency each ask first, in whole sentences, and nothing is sent until the answer is yes;
// a tick and a currency say "Saved" after. The day to show who drew whom is checked in the form, as the server checks
// it, so its refusal is never read raw. The notice to someone made a parent, in English and French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Draw, Household, Notice, Wish } from '../src/api';
import { DrawForm, DrawRest, drawInput, defaultDrawOptions, revealProblem } from '../src/draw';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { currentToast, dismissToast } from '../src/toast';
import { ConfirmHost } from '../src/ui';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Intl writes some spaces as no-break ones: compared as plain spaces. */
const page = () => (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_leo'], signsIn: false };
const household = (over: Record<string, unknown> = {}) => ({
  me: anne, people: [anne, leo, robin, ada], currency: 'CHF', prices: 37, addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null, ...over,
}) as unknown as Household;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(() => {
  document.body.innerHTML = '';
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
    const body = url.endsWith('/links') ? { links: [] } : url.endsWith('/celebrations') ? { upcoming: [], past: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); dismissToast(); });

const render = (el: ReturnType<typeof h>, hh = household()) =>
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload: async () => undefined } }, h(ConfirmHost, null, el))));
const button = (label: string | RegExp) => {
  const b = [...document.querySelectorAll('button')].find((x) => (typeof label === 'string' ? x.textContent?.trim() === label : label.test(x.textContent ?? '')));
  if (!b) throw new Error(`no button ${label}`);
  return b;
};
const press = async (label: string | RegExp) => { await act(async () => { button(label).click(); }); await wait(5); };
const sent = () => calls.filter((c) => c.method !== 'GET');

describe('a decline asks first', () => {
  const wish = (over: Partial<Wish> = {}) => ({
    id: 'w1', personId: 'p_anne', name: 'A paint set', state: 'suggested', canApprove: true, canEdit: false, quantity: 1, mostWanted: false,
    priceMinor: null, link: null, note: null, celebrationId: null, addedBy: { id: 'p_robin', name: 'Robin' }, gift: null, ...over,
  }) as unknown as Wish;
  const row = (w: Wish) => render(h('ul', null, h(WishRow, { wish: w, celebrations: [], onChanged: () => undefined })));

  it('a suggestion: says who suggested it and that nobody is told; Keep it sends nothing, Decline sends the decline', async () => {
    row(wish());
    await press(/^Decline/);
    expect(page()).toContain('Decline “A paint set”?');
    expect(page()).toContain('Robin suggested it. It is deleted for good, and nobody is told.');
    await press('Keep it');
    expect(sent()).toEqual([]);
    await press(/^Decline/);
    await press('Decline');
    expect(sent()).toEqual([{ method: 'POST', url: '/api/wishes/w1/decline', body: undefined }]);
  });

  it('a kid\'s waiting wish says it does not join the kid\'s list', async () => {
    row(wish({ personId: 'p_ada', state: 'awaiting_parent', addedBy: { id: 'p_ada', name: 'Ada' } } as Partial<Wish>));
    await press(/^Decline/);
    expect(page()).toContain('It is deleted for good and does not join Ada’s list. Nobody is told.');
  });

  it('approving asks nothing', async () => {
    row(wish());
    await press(/^Approve/);
    expect(sent()).toEqual([{ method: 'POST', url: '/api/wishes/w1/approve', body: undefined }]);
  });

  it('in French', async () => {
    await setLocale('fr');
    try {
      row(wish());
      await press(/^Decline/);
      expect(page()).toContain('Refuser « A paint set » ?');
      expect(page()).toContain('Suggestion de Robin. Elle est supprimée pour de bon, et personne n’est prévenu.');
    } finally { await setLocale('en'); }
  });
});

describe('drawing the names asks first', () => {
  const celebration = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne', 'p_leo', 'p_robin'], nextDate: '2026-12-24', upcoming: true, host: { id: 'p_anne', name: 'Anne' }, recurrence: 'once' } as unknown as Celebration;
  const draw = (over: Partial<Draw> = {}) => ({
    celebrationId: 'c_santa', year: 2026, on: '2026-12-24', budgetMinor: null, kidsDraw: false, notLastYear: false, drawTogetherAt: null, revealOn: null,
    people: [anne, leo, robin, { id: 'p_x', name: 'Mo' }].map((p) => ({ id: p.id, name: p.name })), guests: [], exclusions: [], drawn: false, drawnAt: null, redrawnAt: null,
    opened: 0, total: 4, over: false, revealed: false, canManage: true, canRedraw: true, mine: null, pairs: null, ...over,
  }) as unknown as Draw;
  const rest = (d: Draw) => render(h(DrawRest, {
    draw: d, setDraw: () => undefined, error: null, setError: () => undefined, load: async () => undefined, url: '/celebrations/c_santa/draw', celebration, onChanged: () => undefined,
  }));

  it('"Draw the names for 4 people? Everyone is told."; Not yet draws nothing', async () => {
    rest(draw());
    await press('Draw the names');
    expect(page()).toContain('Draw the names for 4 people?');
    expect(page()).toContain('Everyone is told.');
    await press('Not yet');
    expect(sent()).toEqual([]);
    await press('Draw the names');
    const buttons = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Draw the names');
    await act(async () => { buttons.at(-1)!.click(); });
    await wait(5);
    expect(sent()).toEqual([{ method: 'POST', url: '/api/celebrations/c_santa/draw/run', body: undefined }]);
  });

  it('with guests by link, says when they see it', async () => {
    rest(draw({ guests: ['Cousin Ada'], total: 5 }));
    await press('Draw the names');
    expect(page()).toContain('Draw the names for 5 people?');
    expect(page()).toContain('Everyone is told. Guests by link see it when they next open their link.');
  });

  it('in French', async () => {
    await setLocale('fr');
    try {
      rest(draw());
      await press('Draw the names');
      expect(page()).toContain('Tirer les noms pour 4 personnes ?');
      expect(page()).toContain('Tout le monde est prévenu.');
    } finally { await setLocale('en'); }
  });
});

describe('the day to show who drew whom, checked in the form', () => {
  const o = (reveal: boolean, revealOn: string) => ({ ...defaultDrawOptions(['p_a', 'p_b'], new Set(), '2026-12-24'), reveal, revealOn });

  it('from the day after the draw\'s day, or never', () => {
    expect(revealProblem(o(false, ''), { on: '2026-12-24' })).toBeNull();
    expect(revealProblem(o(true, '2026-12-25'), { on: '2026-12-24' })).toBeNull();
    expect(revealProblem(o(true, '2026-12-24'), { on: '2026-12-24' })).toBe('Who drew whom can be shown from 25 Dec 2026, the day after the celebration, or kept secret for good.');
    expect(revealProblem(o(true, ''), { on: '2026-12-24' })).toBe('Choose the day to show who drew whom, or keep it secret for good.');
  });

  it('once drawn: only later, and a draw kept secret for good stays so', () => {
    expect(revealProblem(o(true, '2027-01-02'), { on: '2026-12-24', drawn: true, revealOn: '2027-01-05' })).toBe('The names are drawn: the day to show who drew whom cannot be before 5 Jan 2027.');
    expect(revealProblem(o(true, '2027-01-06'), { on: '2026-12-24', drawn: true, revealOn: '2027-01-05' })).toBeNull();
    expect(revealProblem(o(true, '2027-01-06'), { on: '2026-12-24', drawn: true, revealOn: null })).toBe('The names were drawn to stay secret for good: who drew whom cannot be shown now.');
    expect(revealProblem(o(true, '2027-01-06'), { on: '2026-12-24', drawn: false, revealOn: null })).toBeNull();
  });

  it('the input is refused with the sentence; without a check only an empty day is', () => {
    expect(drawInput(o(true, '2026-12-20'), 'CHF', { on: '2026-12-24' })).toMatch(/^Who drew whom can be shown from/);
    expect(drawInput(o(true, '2026-12-20'), 'CHF')).toMatchObject({ revealOn: '2026-12-20' });
    expect(drawInput(o(true, ''), 'CHF')).toBe('Choose the day to show who drew whom, or keep it secret for good.');
  });

  it('the draw\'s sheet says it and sends nothing; its date field starts the day after', async () => {
    const c = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne', 'p_leo'], nextDate: '2026-12-24', recurrence: 'once' } as unknown as Celebration;
    render(h(DrawForm, { celebration: c, onDone: () => undefined }));
    const sw = document.getElementById([...document.querySelectorAll('label')].find((l) => l.textContent === 'Show who drew whom')!.htmlFor) as HTMLInputElement;
    await act(async () => { sw.click(); });
    const field = document.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(field.min).toBe('2026-12-25');
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '2026-12-01'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait(5);
    expect(sent()).toEqual([]);
    expect(page()).toContain('Who drew whom can be shown from 25 Dec 2026, the day after the celebration, or kept secret for good.');
  });
});

describe('Family settings: a kid\'s parents', () => {
  const tick = async (label: string) => {
    const box = document.getElementById([...document.querySelectorAll<HTMLLabelElement>('.ks-check label')].find((l) => l.textContent?.trim() === label)!.htmlFor) as HTMLInputElement;
    await act(async () => { box.click(); });
    await wait(5);
  };

  it('making Robin a parent asks, says what a parent does and that Robin is told; Not now sends nothing; yes sends it and says Saved', async () => {
    render(h(HouseholdPage));
    await wait(0);
    await tick('Robin');
    expect(page()).toContain('Make Robin a parent of Ada?');
    expect(page()).toContain('Robin says yes before a wish joins Ada’s list, answers questions for Ada and can change Ada’s list. Robin is told.');
    await press('Not now');
    expect(sent()).toEqual([]);
    await tick('Robin');
    await press('Make Robin a parent');
    expect(sent()).toEqual([{ method: 'PUT', url: '/api/people/p_ada/managers', body: { managerIds: ['p_leo', 'p_robin'] } }]);
    expect(currentToast()?.text).toBe('Saved.');
  });

  it('taking the only parent off says the admins then do it', async () => {
    render(h(HouseholdPage));
    await wait(0);
    await tick('Léo');
    expect(page()).toContain('Take Léo off Ada’s parents?');
    expect(page()).toContain('Léo no longer says yes to Ada’s wishes or answers questions for Ada. With no parent ticked, the admins do it.');
    await press('Take off');
    expect(sent()).toEqual([{ method: 'PUT', url: '/api/people/p_ada/managers', body: { managerIds: [] } }]);
  });

  it('ticking yourself where no parent is chosen reads "yourself" and says the admins did it until now', async () => {
    render(h(HouseholdPage), household({ people: [anne, leo, robin, { ...ada, managers: [] }] }));
    await wait(0);
    await tick('Anne (you)');
    expect(page()).toContain('Make yourself a parent of Ada?');
    expect(page()).toContain('You say yes before a wish joins Ada’s list, answer questions for Ada and can change Ada’s list. Until now the admins did this.');
    await press('Make me a parent');
    expect(sent()).toEqual([{ method: 'PUT', url: '/api/people/p_ada/managers', body: { managerIds: ['p_anne'] } }]);
  });
});

describe('Family settings: the currency', () => {
  const select = () => document.querySelector<HTMLSelectElement>('select[id$="-cur"]')!;
  const choose = (code: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select(), code);
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
  const save = async () => { await act(async () => { select().closest('form')!.requestSubmit(); }); await wait(5); };

  it('is a list of currencies by name, with codes only the browser knows', async () => {
    render(h(HouseholdPage));
    await wait(0);
    const options = [...select().options].map((x) => x.value);
    expect(options).toContain('CHF');
    expect(options).toContain('INR');
    expect(options).not.toContain('XYZ');
    expect(select().value).toBe('CHF');
    expect([...select().options].find((x) => x.value === 'CHF')?.textContent).toBe('Swiss Franc (CHF)');
  });

  it('a change says the prices keep their numbers; Keep CHF sends nothing and puts the list back; yes saves it', async () => {
    render(h(HouseholdPage));
    await wait(0);
    choose('EUR');
    await save();
    expect(page()).toContain('Change the currency to EUR?');
    expect(page()).toContain('The 37 prices keep their numbers. Nothing is converted.');
    await press('Keep CHF');
    expect(sent()).toEqual([]);
    expect(select().value).toBe('CHF');
    choose('EUR');
    await save();
    await press('Change to EUR');
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/household', body: { currency: 'EUR' } }]);
    expect(currentToast()?.text).toBe('Currency saved.');
  });

  it('the first currency, or one with no price yet, asks nothing', async () => {
    render(h(HouseholdPage), household({ currency: null, prices: 0 }));
    await wait(0);
    expect(select().value).toBe('');
    choose('INR');
    await save();
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/household', body: { currency: 'INR' } }]);
  });

  it('one price in the singular, and in French', async () => {
    render(h(HouseholdPage), household({ prices: 1 }));
    await wait(0);
    choose('EUR');
    await save();
    expect(page()).toContain('The 1 price keeps its number. Nothing is converted.');
    await press('Keep CHF');
    await setLocale('fr');
    try {
      render(h(HouseholdPage));
      await wait(0);
      choose('EUR');
      await save();
      expect(page()).toContain('Passer la devise en EUR ?');
      expect(page()).toContain('Les 37 prix gardent leur nombre. Rien n’est converti.');
    } finally { await setLocale('en'); }
  });
});

describe('the notice to someone made a parent', () => {
  const n = { id: 'n1', kind: 'parent_made', on: '2026-12-24', read: false, celebration: null, person: { id: 'p_ada', name: 'Ada' }, question: null, by: { id: 'p_anne', name: 'Anne' }, guest: null } as unknown as Notice;
  it('says who did it, for which kid, and leads to the kid\'s page', async () => {
    expect(noticeText(n, () => false)).toEqual({ text: 'Anne made you a parent of Ada: you say yes before a wish joins Ada’s list', to: '/family/p_ada' });
    await setLocale('fr');
    try { expect(noticeText(n, () => false)?.text).toBe('Anne a fait de vous un parent d’Ada : vous dites oui avant qu’un souhait rejoigne sa liste'); } finally { await setLocale('en'); }
  });
});
