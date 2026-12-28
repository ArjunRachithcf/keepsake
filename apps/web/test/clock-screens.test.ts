// @vitest-environment happy-dom
// Name the clock on the screens (slice 1.2, ADR 0017): with the household in Zurich and this device in Los Angeles,
// every screen that shows a clock time names whose it is, in whole sentences: the days asked about and their times,
// the questions' morning batch, the end of a giving day, the countdown and Family settings' time zone and place name.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedQuestion, Celebration, DayPlan, GuestLink, Household, Wish } from '../src/api';
import { Countdown } from '../src/countdown';
import { DaySection } from '../src/days';
import { setDeviceZone, setTimeZone } from '../src/format';
import { HouseholdContext } from '../src/household';
import { GuestQuestions } from '../src/pages/Guest';
import { HouseholdPage } from '../src/pages/HouseholdPage';
import { setLocale } from '../src/i18n';
import { LinksList, ShareLinks } from '../src/links';
import { AskSheet, QuestionsGroup } from '../src/questions';
import { WhenSheet } from '../src/when';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

// 11:00 on 24 December in Zurich, 02:00 in Los Angeles
const NOW = new Date('2026-12-24T10:00:00.000Z');
const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const household = (over: Record<string, unknown> = {}) => ({ me: anne, people: [anne, leo], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', placeName: null, ...over }) as unknown as Household;

let root: Root;
let host: HTMLDivElement;
let calls: { method: string; url: string; body: unknown }[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  setTimeZone('Europe/Zurich');
  setDeviceZone('America/Los_Angeles');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    calls.push({ method: init.method ?? 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
    const body = url.endsWith('/links') ? { links: [] } : url.endsWith('/celebrations') ? { upcoming: [], past: [] } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); setTimeZone(null); setDeviceZone(undefined); await setLocale('en'); });

const inHousehold = (el: ReturnType<typeof h>, hh = household(), reload = async () => undefined) =>
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: hh, reload } }, el)));
const press = (label: string) => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === label);
  if (!b) throw new Error(`no button ${label}`);
  act(() => b.click());
};

describe('the days asked about', () => {
  const option = (id: string, date: string, from: string | null, to: string | null) => ({ id, date, from, to, yes: [], maybe: [], no: [] });
  const plan = { id: 'd1', hidden: false, kids: true, open: true, askedBy: leo, canManage: true, chosen: null, asked: ['p_anne', 'p_leo'], waiting: ['p_anne'], reminded: false, answersFor: ['p_anne'],
    options: [option('o1', '2026-12-27', '15:00', '18:00'), option('o2', '2026-12-28', '19:00', '21:00')] } as unknown as DayPlan;
  const c = { id: 'c1', name: 'New Year', plans: [plan], canPlan: true, birthdays: [], ownDate: '2026-12-31', recurrence: 'once', people: ['p_anne', 'p_leo'], draw: null } as unknown as Celebration;

  it('"Which days can you come?" says each time on both clocks, read aloud too', async () => {
    inHousehold(h(DaySection, { c, onChanged: async () => undefined }));
    press('Say when you can come');
    await wait(0);
    const rows = [...document.querySelectorAll('.ks-days-answer')];
    expect(rows.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Sunday 27 December, Afternoon, 06:00 to 09:00 for you (15:00 to 18:00 in Zurich)',
      'Monday 28 December, 10:00 to 12:00 for you (19:00 to 21:00 in Zurich)',
    ]);
    expect(rows[0]!.textContent).toContain('Afternoon, 06:00 to 09:00 for you (15:00 to 18:00 in Zurich). No answers yet');
  });

  it('the planner\'s rows per day name both clocks, and the hint under the times is read with each field', async () => {
    inHousehold(h(DaySection, { c, onChanged: async () => undefined }));
    press('See the answers');
    await wait(0);
    press('Change what you ask');
    await wait(0);
    press('Next: the time');
    await wait(0);
    const rows = [...document.querySelectorAll('.ks-days-time .ks-step-main')].map((r) => r.textContent);
    expect(rows).toEqual([
      'Sunday 27 DecemberAfternoon, 06:00 to 09:00 for you (15:00 to 18:00 in Zurich)',
      'Monday 28 December10:00 to 12:00 for you (19:00 to 21:00 in Zurich)',
    ]);
    act(() => (document.querySelector('.ks-days-time .ks-step-row') as HTMLButtonElement).click());
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.ks-days-times input[type="time"]')];
    expect(inputs).toHaveLength(2);
    const hint = document.getElementById(inputs[0]!.getAttribute('aria-describedby')!);
    expect(hint?.textContent).toBe('Times in Zurich.');
    expect(inputs[1]!.getAttribute('aria-describedby')).toBe(hint!.id);
  });
});

describe('the morning batch, in its sentences', () => {
  const q = (over: Partial<AskedQuestion>) => ({ id: 'q1', text: 'Wool or cotton?', on: '2026-12-25', state: 'waiting', answer: null, wish: null, mine: false, arrivesAt: null, ...over }) as AskedQuestion;

  it('a question waiting says its day and time on each clock, never "25 Dec at 24 Dec"', () => {
    inHousehold(h(QuestionsGroup, { name: 'Léo', questions: [q({}), q({ id: 'q2', mine: true, arrivesAt: '2026-12-25T07:00:00.000Z' })], onChanged: () => undefined }));
    const subs = [...document.querySelectorAll('.row-sub')].map((s) => s.textContent);
    expect(subs).toEqual([
      'Gets it 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich), with the morning’s other questions',
      'Arrives 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich), with the morning’s other questions',
    ]);
  });

  it('a guest\'s list says it the same way, and its foot says the daily time with no day', () => {
    act(() => root.render(h(GuestQuestions, { questions: [q({})], name: 'Léo', onAsk: () => undefined })));
    const text = host.textContent ?? '';
    expect(text).toContain('Léo gets it 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich)');
    expect(text).toContain('Questions arrive with the next morning’s batch at 23:00 for you, the day before (08:00 in Zurich).');
  });

  // slice 1.2 review: these sentences were English around a French time ("Léo gets it 24 déc. à 23:00 pour vous …")
  it('in French, each is a whole French sentence, on a person\'s page and a guest\'s', async () => {
    await setLocale('fr');
    inHousehold(h(QuestionsGroup, { name: 'Léo', questions: [q({ mine: true, arrivesAt: '2026-12-25T07:00:00.000Z' })], onChanged: () => undefined }));
    expect(document.querySelector('.row-sub')!.textContent).toBe('Arrive 24 déc. à 23:00 pour vous (25 déc. à 08:00 à Zurich), avec les autres questions du matin');
    act(() => root.render(h(GuestQuestions, { questions: [q({})], name: 'Léo', onAsk: () => undefined })));
    const text = host.textContent ?? '';
    expect(text).toContain('Léo la reçoit 24 déc. à 23:00 pour vous (25 déc. à 08:00 à Zurich)');
    expect(text).toContain('Anonyme\u00a0: Léo ne sait jamais qui a demandé. Les questions arrivent avec l’envoi du lendemain matin, à 23:00 pour vous, la veille (08:00 à Zurich).');
  });

  it('the ask sheet promises this evening here, not "tomorrow", and once sent says when it arrives', async () => {
    let sent = false;
    vi.stubGlobal('fetch', async () => ({ status: 200, ok: true, type: 'basic', json: async () => q({ mine: true, arrivesAt: '2026-12-25T07:00:00.000Z' }) }));
    act(() => root.render(h(AskSheet, { name: 'Léo', url: '/people/p_leo/questions', open: true, onClose: () => undefined, onSent: () => { sent = true; } })));
    expect(document.body.textContent).toContain('On 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich).');
    expect(document.body.textContent).not.toContain('Tomorrow at');
    const field = document.querySelector('textarea')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Wool or cotton?'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await wait(0);
    expect(sent).toBe(true);
    expect(document.body.textContent).toContain('Léo gets it 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich), with the morning’s other questions.');
  });
});

// slice 1.2 review: a link's end is the household's midnight, which a row said as a bare day
describe('the links a maker sees', () => {
  const link = (over: Partial<GuestLink>) => ({ id: 'l1', kind: 'share', label: 'The neighbours', guestName: null, person: { id: 'p_leo', name: 'Léo' }, celebration: null, lastDay: null, endsAt: null, maxOpens: null, opensUsed: 0, ended: null, askedOn: null, until: null, holds: 0, createdAt: '2026-12-20T10:00:00.000Z', openedAt: null, secondOpenedAt: null, revokedAt: null, reissuedAt: null, reissueCount: 0, ...over }) as GuestLink;
  it('a share link\'s end and a draw link\'s last day say whose midnight it is and when that is here', async () => {
    const links = [link({ endsAt: '2026-12-26T23:00:00.000Z', maxOpens: 5 }), link({ id: 'l2', kind: 'draw', label: 'Ada', person: null, celebration: { id: 'c1', name: 'Christmas' }, lastDay: '2026-12-25' } as Partial<GuestLink>)];
    vi.stubGlobal('fetch', async () => ({ status: 200, ok: true, type: 'basic', json: async () => ({ links }) }));
    inHousehold(h(LinksList, { title: 'Links' }));
    await wait(0);
    expect([...document.querySelectorAll('.ks-link .row-sub')].map((x) => x.textContent)).toEqual([
      'Léo’s wishes', 'Until 26 December in Zurich (15:00 for you) · 5 of 5 opens left',
      'The draw for Christmas', 'Until 25 Dec 2026 in Zurich (15:00 for you)',
    ]);
    setDeviceZone('Europe/Zurich');
    act(() => root.unmount()); root = createRoot(host);
    inHousehold(h(LinksList, { title: 'Links' }));
    await wait(0);
    expect([...document.querySelectorAll('.ks-link .row-sub')].map((x) => x.textContent)).toEqual(['Léo’s wishes', 'Until 26 December · 5 of 5 opens left', 'The draw for Christmas', 'Until 25 Dec 2026']);
  });

  // slice 1.5 after 1.2: the make-link sheet's end is the household's midnight too
  it('the make-link sheet says whose midnight its end is and when that is here', async () => {
    inHousehold(h(ShareLinks, { personId: 'p_leo', name: 'Léo', usual: { day: '2026-12-31', celebration: 'Christmas', soon: [] } }));
    await wait(0);
    press('Make a link');
    await wait(0);
    expect(document.body.textContent).toContain('Until 31 December in Zurich (15:00 for you), a week after Christmas. Opens 20 times.');
    const own = [...document.querySelectorAll('label.ks-choice')].find((l) => l.textContent?.startsWith('Your own'))!;
    act(() => own.querySelector('input')!.click());
    // 7 days from the 24th in Zurich
    expect(document.body.textContent).toContain('It works until 31 December in Zurich (15:00 for you).');
  });

  // slice 1.5 review, finding 1: a 24-hour link ends 24 hours after it is made (the server's endsAtFor), not at the
  // household's midnight after tomorrow, and a celebration tomorrow comes after that end
  it('a link of your own for 24 hours says the hour it ends, and warns about a celebration tomorrow', async () => {
    inHousehold(h(ShareLinks, { personId: 'p_leo', name: 'Léo', usual: { day: '2026-12-31', celebration: 'Christmas', soon: [{ name: 'Christmas', day: '2026-12-25' }] } }));
    await wait(0);
    press('Make a link');
    await wait(0);
    expect(document.body.textContent).not.toContain('This ends before');
    const own = [...document.querySelectorAll('label.ks-choice')].find((l) => l.textContent?.startsWith('Your own'))!;
    act(() => own.querySelector('input')!.click());
    press('24 hours');
    const text = (document.body.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
    // made at 11:00 on the 24th in Zurich (02:00 in Los Angeles): it ends at 11:00 on the 25th there, 02:00 here
    expect(text).toContain('It works until 25 December, 02:00 for you (11:00 in Zurich).');
    expect(text).not.toContain('It works until 25 December in Zurich');
    expect(text).toContain('This ends before Christmas on 25 December. Choose a later end?');
  });
});

describe('the days the household counts', () => {
  it('"When will you give it?" says when its day ends on this device', async () => {
    const wish = { id: 'w_kite', personId: 'p_leo', name: 'A kite', gift: { claims: [], mine: null } } as unknown as Wish;
    act(() => root.render(h(WhenSheet, { open: true, onClose: () => undefined, onDone: () => undefined, wish, to: 'Léo', occasion: null })));
    await wait(0);
    // midnight ending the 24th in Zurich is 15:00 on the 24th in Los Angeles
    expect(document.body.textContent).toContain('Days here end at midnight in Zurich: 15:00 for you.');
  });

  it('the countdown says which day it is there, under the number', () => {
    vi.setSystemTime(new Date('2026-12-25T07:30:00.000Z')); // the 25th in Zurich, still the 24th in Los Angeles
    // the reader's own zone is Los Angeles (their saved one, slice 3.5), so the count is theirs
    setTimeZone('Europe/Zurich', null, 'America/Los_Angeles');
    act(() => root.render(h(Countdown, { id: 'c1', days: 6 })));
    expect(host.querySelector('.ks-reel-zone')?.textContent).toBe('It is already the 25th in Zurich.');
    setTimeZone('Europe/Zurich', null, 'Europe/Zurich');
    act(() => root.render(h(Countdown, { id: 'c1', days: 5 })));
    expect(host.querySelector('.ks-reel-zone')).toBeNull();
  });
});

describe('Family settings: the household\'s clock', () => {
  it('shows the server\'s zone and the batch hour, and saves the place name, which then names the clock', async () => {
    let hh = household();
    const reload = async () => { hh = household({ placeName: 'Lakeside' }); setTimeZone(hh.timeZone, hh.placeName, 'America/Los_Angeles'); };
    inHousehold(h(HouseholdPage), hh, reload);
    await wait(0);
    const text = host.textContent ?? '';
    expect(text).toContain('Time zone: Europe/Zurich (set on the server)');
    expect(text).toContain('the morning news comes at 08:00 in it.');
    expect(text).toContain('“15:30 in Zurich”');
    const field = host.querySelector<HTMLInputElement>('input[placeholder="Zurich"]')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, ' Lakeside '); field.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(host.textContent).toContain('“15:30 in Lakeside”');
    await act(async () => { field.closest('form')!.requestSubmit(); });
    await wait(0);
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([{ method: 'PATCH', url: '/api/household', body: { placeName: 'Lakeside' } }]);
    expect(hh.placeName).toBe('Lakeside');
    act(() => root.render(h(Countdown, { id: 'c1', days: 6 })));
    vi.setSystemTime(new Date('2026-12-25T07:30:00.000Z'));
    act(() => root.render(h(Countdown, { id: 'c1', days: 5 })));
    expect(host.querySelector('.ks-reel-zone')?.textContent).toBe('It is already the 25th in Lakeside.');
  });
});
