// @vitest-environment happy-dom
// Confirm before (slice 1.4): a decline, the first draw of the names, a tick that makes someone a kid's parent and a
// change of the household's currency each ask first, in whole sentences, and nothing is sent until the answer is yes;
// a tick and a currency say "Saved" after. The day to show who drew whom is checked in the form, as the server checks
// it, so its refusal is never read raw. The notice to someone made a parent, in English and French.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Celebration, Draw, Household, Notice, Wish } from '../src/api';
import { CelebrationForm } from '../src/celebration-form';
import { DrawCard, DrawForm, DrawRest, bigBudgetOk, budgetCurrencyOf, drawInput, defaultDrawOptions, revealProblem } from '../src/draw';
import { nextOn } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { HouseholdPage, currencyChange } from '../src/pages/HouseholdPage';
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
  me: anne, people: [anne, leo, robin, ada], currency: 'CHF', amounts: 37, addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null, ...over,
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
      await press(/^Refuser/);
      expect(page()).toContain('Refuser « A paint set » ?');
      expect(page()).toContain('Suggestion de Robin. Elle est supprimée pour de bon, et personne n’est prévenu.');
    } finally { await setLocale('en'); }
  });
});

describe('drawing the names asks first', () => {
  const celebration = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne', 'p_leo', 'p_robin'], nextDate: '2026-12-24', houseDate: '2026-12-24', upcoming: true, host: { id: 'p_anne', name: 'Anne' }, recurrence: 'once' } as unknown as Celebration;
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
      await press('Tirer les noms');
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
    const c = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne', 'p_leo'], nextDate: '2026-12-24', houseDate: '2026-12-24', recurrence: 'once' } as unknown as Celebration;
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

describe('a new celebration\'s draw, for a yearly day typed in the past', () => {
  it('works out the next return as the server does: this year\'s day, or next year\'s once passed; 29 February on the 28th', () => {
    expect(nextOn('2025-12-25', true, '2026-12-26')).toBe('2027-12-25');
    expect(nextOn('2025-12-28', true, '2026-12-26')).toBe('2026-12-28');
    expect(nextOn('2024-02-29', true, '2026-12-26')).toBe('2027-02-28');
    expect(nextOn('2024-02-29', true, '2027-12-26')).toBe('2028-02-29');
    expect(nextOn('2025-12-25', false, '2026-12-26')).toBe('2025-12-25');
    expect(nextOn('2027-01-05', true, '2026-12-26')).toBe('2027-01-05');
  });

  it('checks the reveal day against that next return, starts the date field the day after it, and sends nothing', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
    try {
      render(h(CelebrationForm, { onDone: () => undefined }));
      const set = (el: HTMLInputElement, v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
      const switchFor = (label: string) => document.getElementById([...document.querySelectorAll('label')].find((l) => l.textContent === label)!.htmlFor) as HTMLInputElement;
      await press('Christmas');
      set(document.querySelector<HTMLInputElement>('input[type="date"]')!, '2025-12-25');
      if (!switchFor('Draw names').checked) await act(async () => { switchFor('Draw names').click(); });
      await act(async () => { switchFor('Show who drew whom').click(); });
      const reveal = [...document.querySelectorAll<HTMLInputElement>('input[type="date"]')].at(-1)!;
      expect(reveal.min).toBe('2027-12-26');
      expect(reveal.value).toBe('2027-12-26');
      set(reveal, '2026-12-30');
      await act(async () => { reveal.closest('form')!.requestSubmit(); });
      await wait(5);
      expect(sent()).toEqual([]);
      expect(page()).toContain('Who drew whom can be shown from 26 Dec 2027, the day after the celebration, or kept secret for good.');
    } finally { vi.useRealTimers(); }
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

  it('a change says the prices and budgets already here stay in CHF and new ones start in EUR (slice 3.4); Keep CHF sends nothing and puts the list back; yes saves it', async () => {
    render(h(HouseholdPage));
    await wait(0);
    choose('EUR');
    await save();
    expect(page()).toContain('Change the currency to EUR?');
    expect(page()).toContain('The 37 prices and budgets already here stay in CHF. New prices and draw budgets start in EUR.');
    expect(page()).not.toContain('keep their numbers');
    expect(page()).not.toContain('converted');
    await press('Keep CHF');
    expect(sent()).toEqual([]);
    expect(select().value).toBe('CHF');
    choose('EUR');
    await save();
    await press('Change to EUR');
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/household', body: { currency: 'EUR' } }]);
    expect(currentToast()?.text).toBe('Currency saved.');
  });

  it('the first currency asks nothing', async () => {
    render(h(HouseholdPage), household({ currency: null, amounts: 0 }));
    await wait(0);
    expect(select().value).toBe('');
    choose('INR');
    await save();
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/household', body: { currency: 'INR' } }]);
  });

  it('with no amount the admin sees it still asks, with no number: amounts hidden from them (a group gift for their own wish), or in other currencies, keep theirs', async () => {
    render(h(HouseholdPage), household({ amounts: 0 }));
    await wait(0);
    choose('EUR');
    await save();
    expect(page()).toContain('Change the currency to EUR?');
    expect(page()).toContain('Amounts already here keep their currency. New prices and draw budgets start in EUR.');
    expect(document.querySelector('dialog.ks-dialog')?.textContent).not.toMatch(/\d/);
    await press('Keep CHF');
    expect(sent()).toEqual([]);
    choose('EUR');
    await save();
    await press('Change to EUR');
    expect(sent()).toEqual([{ method: 'PATCH', url: '/api/household', body: { currency: 'EUR' } }]);
    await setLocale('fr');
    try {
      expect(currencyChange(0, 'CHF', 'EUR')).toBe('Les montants déjà saisis gardent leur devise. Les nouveaux prix et budgets de tirage commencent en EUR.');
    } finally { await setLocale('en'); }
  });

  it('between currencies with other cents it says the same: nothing is relabelled, so CHF 25.00 never reads as ¥2,500', async () => {
    render(h(HouseholdPage));
    await wait(0);
    choose('JPY');
    await save();
    expect(page()).toContain('The 37 prices and budgets already here stay in CHF. New prices and draw budgets start in JPY.');
    expect(page()).not.toContain('read differently');
    await press('Keep CHF');
    expect(sent()).toEqual([]);
    expect(currencyChange(2, 'CHF', 'KWD')).toBe('The 2 prices and budgets already here stay in CHF. New prices and draw budgets start in KWD.');
    expect(currencyChange(2, 'JPY', 'CHF')).toBe('The 2 prices and budgets already here stay in JPY. New prices and draw budgets start in CHF.');
    await setLocale('fr');
    try { expect(currencyChange(2, 'CHF', 'JPY').replace(/[\u00a0\u202f]/g, ' ')).toBe('Les 2 prix et budgets déjà saisis restent en CHF. Les nouveaux prix et budgets de tirage commencent en JPY.'); } finally { await setLocale('en'); }
  });

  it('one price in the singular, and in French', async () => {
    render(h(HouseholdPage), household({ amounts: 1 }));
    await wait(0);
    choose('EUR');
    await save();
    expect(page()).toContain('The one price or budget already here stays in CHF. New prices and draw budgets start in EUR.');
    await press('Keep CHF');
    await setLocale('fr');
    try {
      expect(currencyChange(1, 'CHF', 'EUR')).toBe('Le prix ou budget déjà saisi reste en CHF. Les nouveaux prix et budgets de tirage commencent en EUR.');
      render(h(HouseholdPage));
      await wait(0);
      choose('EUR');
      await save();
      expect(page()).toContain('Passer la devise en EUR ?');
      expect(page()).toContain('Les 37 prix et budgets déjà saisis restent en CHF. Les nouveaux prix et budgets de tirage commencent en EUR.');
    } finally { await setLocale('en'); }
  });
});

describe('a draw\'s budget from before the family\'s currency changed (slice 3.4)', () => {
  const celebration = { id: 'c_santa', name: 'Secret Santa', people: ['p_anne', 'p_leo', 'p_robin'], nextDate: '2026-12-24', houseDate: '2026-12-24', upcoming: true, host: { id: 'p_anne', name: 'Anne' }, recurrence: 'once' } as unknown as Celebration;
  const draw = { celebrationId: 'c_santa', year: 2026, on: '2026-12-24', budgetMinor: 3000, budgetCurrency: 'EUR', kidsDraw: false, notLastYear: false, drawTogetherAt: null, revealOn: null,
    people: [anne, leo, robin].map((p) => ({ id: p.id, name: p.name })), guests: [], exclusions: [], drawn: false, drawnAt: null, redrawnAt: null,
    opened: 0, total: 3, over: false, revealed: false, canManage: true, canRedraw: true, mine: null, pairs: null } as unknown as Draw;
  const box = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
  const label = () => document.querySelector(`label[for="${box().id}"]`)?.textContent;
  const type = (v: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), v);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
  const submit = async () => { await act(async () => { box().closest('form')!.requestSubmit(); }); await wait(5); };

  it('stays in its own currency while its figure does, and says a new figure is in the family\'s', async () => {
    render(h(DrawForm, { celebration, draw, onDone: () => undefined }));
    await wait(0);
    expect(box().value).toBe('30');
    expect(label()).toBe('Budget (EUR)');
    expect(page()).toContain('This budget stays in EUR; a new figure is in CHF.');
    await submit();
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', url: '/api/celebrations/c_santa/draw', body: expect.objectContaining({ budgetMinor: 3000, budgetCurrency: 'EUR' }) })]);
  });

  it('a new figure is read in the family\'s currency, as the server stamps it', async () => {
    render(h(DrawForm, { celebration, draw, onDone: () => undefined }));
    await wait(0);
    type('40');
    expect(label()).toBe('Budget (CHF)');
    type('30.00');
    expect(label()).toBe('Budget (EUR)');
    type('40');
    await submit();
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ budgetMinor: 4000, budgetCurrency: 'CHF' }) })]);
  });

  it('one in the family\'s currency says nothing more, and in French', async () => {
    render(h(DrawForm, { celebration, draw: { ...draw, budgetCurrency: 'CHF' }, onDone: () => undefined }));
    await wait(0);
    expect(label()).toBe('Budget (CHF)');
    expect(page()).not.toContain('stays in');
    act(() => root.render(h('div')));
    await setLocale('fr');
    try {
      render(h(DrawForm, { celebration, draw, onDone: () => undefined }));
      await wait(0);
      expect(page()).toContain('Ce budget reste en EUR ; un nouveau montant sera en CHF.');
    } finally { await setLocale('en'); }
  });

  // review of 3.4: the form sends the currency it labels the figure in, and compares the figure as read in the kept
  // currency, never by minor units alone, which are the same for CHF 30.00 and ¥3,000
  it('between currencies with other cents, "3000" under "Budget (JPY)" is sent as yen, not as the CHF 30.00 kept', async () => {
    render(h(DrawForm, { celebration, draw: { ...draw, budgetCurrency: 'CHF' }, onDone: () => undefined }), household({ currency: 'JPY' }));
    await wait(0);
    expect(label()).toBe('Budget (CHF)');
    expect(page()).toContain('This budget stays in CHF; a new figure is in JPY.');
    type('3000');
    expect(label()).toBe('Budget (JPY)');
    await submit();
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ budgetMinor: 3000, budgetCurrency: 'JPY' }) })]);
  });

  it('and the other way: "30" under "Budget (CHF)" is sent as francs, not as the ¥3,000 kept', async () => {
    render(h(DrawForm, { celebration, draw: { ...draw, budgetCurrency: 'JPY' }, onDone: () => undefined }));
    await wait(0);
    expect(box().value).toBe('3000');
    expect(label()).toBe('Budget (JPY)');
    type('30');
    expect(label()).toBe('Budget (CHF)');
    await submit();
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ budgetMinor: 3000, budgetCurrency: 'CHF' }) })]);
  });

  it('the same figure typed with the family\'s sign is a new budget in the family\'s currency, not refused in the old one', async () => {
    render(h(DrawForm, { celebration, draw, onDone: () => undefined }));
    await wait(0);
    type('CHF 30');
    expect(label()).toBe('Budget (CHF)');
    await submit();
    expect(page()).not.toContain('Budgets here are in');
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ budgetMinor: 3000, budgetCurrency: 'CHF' }) })]);
    expect(budgetCurrencyOf('€30', { minor: 3000, currency: 'CHF' }, 'EUR')).toBe('EUR');
    expect(budgetCurrencyOf('Fr. 30', { minor: 3000, currency: 'CHF' }, 'EUR')).toBe('CHF');
    expect(budgetCurrencyOf('30', { minor: 3000, currency: 'CHF' }, 'EUR')).toBe('CHF');
  });

  it('with no household currency the box stays, in the budget\'s own, whatever the figure', async () => {
    render(h(DrawForm, { celebration, draw, onDone: () => undefined }), household({ currency: null }));
    await wait(0);
    expect(label()).toBe('Budget (EUR)');
    type('45');
    expect(label()).toBe('Budget (EUR)');
    await submit();
    expect(sent()).toEqual([expect.objectContaining({ method: 'PATCH', body: expect.objectContaining({ budgetMinor: 4500, budgetCurrency: 'EUR' }) })]);
  });

  it('a big figure is asked about when only its minor units are the budget\'s, not its currency', async () => {
    const ask = vi.fn(async () => true);
    const input = { people: [], budgetMinor: 400000 } as unknown as Parameters<typeof bigBudgetOk>[1];
    await bigBudgetOk(ask, input, { minor: 400000, currency: 'CHF' }, 'JPY');
    expect(ask).toHaveBeenCalledTimes(1);
    await bigBudgetOk(ask, input, { minor: 400000, currency: 'CHF' }, 'CHF');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('a participant reads it in its own currency: "About EUR 30."', async () => {
    const mine = { opened: true, canOpen: false, receiver: { id: 'p_leo', name: 'Léo' }, receiverGuest: false, unreadable: false, sealed: false };
    render(h(DrawCard, { draw: { ...draw, drawn: true, drawnAt: '2026-12-01T08:00:00Z', mine } as unknown as Draw, setDraw: () => undefined, error: null, setError: () => undefined,
      load: async () => undefined, url: '/celebrations/c_santa/draw', celebration, onChanged: () => undefined }));
    await wait(0);
    await act(async () => { document.querySelector<HTMLButtonElement>('button.ks-hold')?.click(); });
    await wait(5);
    expect(page()).toMatch(/About €30\.|About EUR 30\./);
    expect(page()).not.toContain('CHF 30');
  });
});

describe('the notice to someone made a parent', () => {
  const n = { id: 'n1', kind: 'parent_made', on: '2026-12-24', read: false, celebration: null, person: { id: 'p_ada', name: 'Ada' }, question: null, by: { id: 'p_anne', name: 'Anne' }, guest: null } as unknown as Notice;
  it('says who did it, for which kid, and leads to the kid\'s page', async () => {
    expect(noticeText(n, () => false)).toEqual({ text: 'Anne made you a parent of Ada: you say yes before a wish joins Ada’s list', to: '/family/p_ada' });
    await setLocale('fr');
    try { expect(noticeText(n, () => false)?.text).toBe('Anne a fait de vous un parent d’Ada\u00a0: vous dites oui avant qu’un souhait rejoigne sa liste'); } finally { await setLocale('en'); }
  });
});
