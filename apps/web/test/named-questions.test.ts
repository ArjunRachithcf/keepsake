// @vitest-environment happy-dom
// Slice 5.6 (ADR 0019): a question asked with one's name, delivered at once; whoever answers it reads who asked and
// chooses who reads the answer; an answer can be changed or deleted; an answer that looks like an address gets a
// one-time hint, "Move this to “Where parcels go”?", whose first offer takes the address out; an answer told at once reads "{name} answered a question".
// Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerGiven, AskedQuestion, Household, Notice, QuestionToAnswer } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale } from '../src/i18n';
import { noticeText } from '../src/notify';
import { AskSheet, HomeAnswers, HomeQuestions, QuestionsGroup, looksLikeAddress } from '../src/questions';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true, kept: false };
const leo = { ...anne, id: 'p_leo', name: 'Léo' };
const ada = { ...anne, id: 'p_ada', name: 'Ada', role: 'admin' };
const household = (me: typeof anne) => ({ me, people: [anne, leo, ada], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC', parcels: [] }) as unknown as Household;

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
let reply: unknown = {};
beforeEach(async () => {
  await setLocale('en');
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  reply = {};
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
    return { status: method === 'POST' && url.endsWith('/questions') ? 201 : 200, ok: true, json: async () => reply };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const render = (el: ReturnType<typeof h>, me = anne) =>
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h(ConfirmHost, null, el))));
const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
const click = async (b: HTMLButtonElement | undefined) => { expect(b).toBeDefined(); act(() => b!.click()); await wait(10); };
const type = async (value: string) => {
  const area = document.querySelector('textarea') as HTMLTextAreaElement;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { set.call(area, value); area.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(5);
};
const submit = async () => { act(() => (document.querySelector('form') as HTMLFormElement).requestSubmit()); await wait(20); };
const text = () => document.body.textContent ?? '';

describe('what looks like an address', () => {
  it.each([
    'Rue des Lilas 12, 1201 Reykjavík', 'Musterstrasse 5\n1000 Tokyo', '221B Baker Street', '10 Downing St. London SW1A 2AA', 'PO Box 77',
    '12 Sakura Road, Tokyo, PIN 100001', 'Hauptstraße 3', '4 Chemin du Lac', 'Via dei Fiori 12, 00184 Tokyo', 'avenue d’Islande 4', 'Hlíð 4, 1010 Reykjavík', '12 कमल मार्ग',
    'Flat 2, 14 Abbey Mill Road', '3/12 Sakura Lane', '45, Lotus Nagar', 'Send it to 7 Harbour St',
  ])('"%s" does', (s) => { expect(looksLikeAddress(s)).toBe(true); });
  // one signal alone is not an address (5.6 review): a model number, a year, "via" the shop, a road with no name
  it.each([
    'Wool, please', 'Size 38, in blue', 'Big or small? Small', 'The red one from 2024', 'No, I have one already', 'Any colour but green',
    'Lego 75192 Millennium Falcon', 'The 2027 Edition please', 'Size 38, via the shop', 'A road bike, 2 sizes up', 'The Road 2 DVD', 'Size 4, street style',
    // a capitalised name before a street word and a number after it is a title, not an address (5.6 review)
    'Abbey Road 2', 'Sesame Street 3 box set', 'The Abbey Road 2 LP',
  ])('"%s" does not', (s) => {
    expect(looksLikeAddress(s)).toBe(false);
  });
});

describe('the Ask sheet', () => {
  it('anonymous by default: "Don’t sign it" and when the answer appears; with my name it is sent signed, and arrives now', async () => {
    render(h(AskSheet, { name: 'Léo', url: '/people/p_leo/questions', open: true, canSign: true, onClose: () => undefined, onSent: () => undefined }));
    await wait(10);
    expect(text()).toContain('Don’t sign it: it stays anonymous.');
    expect(text()).toContain('The answer appears on Léo’s page as soon as it is given.');
    await click(button(/^With my name$/));
    expect(text()).not.toContain('Don’t sign it');
    expect(text()).toContain('Léo sees it is from you. Nobody else does.');
    expect(text()).toContain('Arrives now.');
    await type('Which size?');
    reply = { id: 'q1', text: 'Which size?', on: '2026-12-01', state: 'open', answer: null, wish: null, mine: true, arrivesAt: null, named: true, from: null, to: null, edited: false };
    await submit();
    expect(calls).toEqual([{ method: 'POST', url: '/api/people/p_leo/questions', body: { text: 'Which size?', named: true } }]);
    expect(text()).toContain('Sent with your name');
    expect(text()).toContain('Léo has it now.');
  });

  it('in a draw (no canSign) there is no choice: always anonymous', async () => {
    render(h(AskSheet, { name: 'Léo', url: '/people/p_leo/questions', open: true, onClose: () => undefined, onSent: () => undefined }));
    await wait(10);
    expect(button(/^With my name$/)).toBeUndefined();
  });
});

const named: QuestionToAnswer = { id: 'q1', text: 'Which shop?', on: '2026-12-01', for: { id: 'p_anne', name: 'Anne' }, named: true, from: { id: 'p_leo', name: 'Léo' } };

describe('answering a named question', () => {
  it('reads who asked, and the answer is for them alone unless everyone giving is chosen', async () => {
    render(h(HomeQuestions, { questions: [named], meId: 'p_anne', celebrations: [], onChanged: () => undefined }));
    expect(text()).toContain('From Léo · arrived');
    await click(button(/^Answer$/));
    expect(button(/^Only Léo$/)?.getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('One answer: only Léo reads it.');
    await type('The bookshop by the station');
    await click(button(/^Everyone giving to you$/));
    await submit();
    expect(calls).toEqual([{ method: 'POST', url: '/api/questions/q1/answer', body: { text: 'The bookshop by the station', to: 'givers' } }]);
  });

  it('an answer that looks like an address gets the hint once; a grown-up is told an admin sets it', async () => {
    let done = 0;
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => { done++; } }));
    await click(button(/^Answer$/));
    await type('Rue des Lilas 12, 1201 Reykjavík');
    await submit();
    expect(calls.map((c) => c.body)).toEqual([{ text: 'Rue des Lilas 12, 1201 Reykjavík' }]);
    expect(text()).toContain('Move this to “Where parcels go”?');
    expect(text()).toContain('An admin sets it in Family settings.');
    expect([...document.querySelectorAll('a')].map((a) => a.getAttribute('href'))).not.toContain('/household');
    expect(done).toBe(0);
    await click(button(/^Keep it here$/));
    expect(done).toBe(1);
  });

  // the hint's first offer, to everyone, takes the address out of the answer that everyone it is for reads (5.6 review)
  it('a grown-up can take the address out: the answer opens prefilled and the change is sent as a PATCH', async () => {
    let done = 0;
    render(h(HomeQuestions, { questions: [named], meId: 'p_anne', celebrations: [], onChanged: () => { done++; } }));
    await click(button(/^Answer$/));
    await click(button(/^Everyone giving to you$/));
    await type('Size 38, send it to Rue des Lilas 12, 1201 Reykjavík');
    await submit();
    expect(document.activeElement?.textContent).toBe('Take it out of the answer');
    await click(button(/^Take it out of the answer$/));
    expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Size 38, send it to Rue des Lilas 12, 1201 Reykjavík');
    expect(text()).toContain('Take the address out, then save.');
    // whom it is for was chosen when it was sent: taking the address out changes the words only
    expect(button(/^Only Léo$/)).toBeUndefined();
    await type('Size 38');
    await submit();
    expect(calls).toEqual([
      { method: 'POST', url: '/api/questions/q1/answer', body: { text: 'Size 38, send it to Rue des Lilas 12, 1201 Reykjavík', to: 'givers' } },
      { method: 'PATCH', url: '/api/questions/q1/answer', body: { text: 'Size 38' } },
    ]);
    expect(done).toBe(1);
  });

  it('or delete the answer instead, asked first', async () => {
    let done = 0;
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => { done++; } }));
    await click(button(/^Answer$/));
    await type('221B Baker Street');
    await submit();
    await click(button(/^Take it out of the answer$/));
    await click(button(/^Delete the answer instead$/));
    expect(text()).toContain('“221B Baker Street” goes from every page.');
    const yes = [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Delete the answer').at(-1) as HTMLButtonElement;
    await click(yes);
    await wait(20);
    expect(calls.at(-1)).toEqual({ method: 'DELETE', url: '/api/questions/q1/answer', body: undefined });
    expect(done).toBe(1);
  });

  it('an admin is offered taking it out first, then Family settings, told the answer still shows the address', async () => {
    render(h(HomeQuestions, { questions: [{ ...named, for: { id: 'p_ada', name: 'Ada' } }], meId: 'p_ada', celebrations: [], onChanged: () => undefined }), ada);
    await click(button(/^Answer$/));
    await type('221B Baker Street');
    await submit();
    expect([...document.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent])).toContainEqual(['/household', 'Open Family settings']);
    expect(text()).toContain('The answer shows the address until you take it out.');
    const actions = [...document.querySelectorAll('.ks-wish-actions')].at(-1)!.children; // the hint's, after the row's
    expect([...actions].map((e) => e.textContent)).toEqual(['Take it out of the answer', 'Open Family settings', 'Keep it here']);
  });

  it('changing an answer into an address offers the same, and a second save compares with what was saved', async () => {
    const given: AnswerGiven = { id: 'q2', text: 'Where to?', on: '2026-12-02', for: { id: 'p_anne', name: 'Anne' }, named: false, from: null, answer: 'Wool', wish: null, to: 'givers', edited: false };
    render(h(HomeAnswers, { answers: [given], meId: 'p_anne', onChanged: () => undefined }));
    await click(button(/^Change/));
    await type('Wool, PO Box 77');
    await submit();
    await click(button(/^Take it out of the answer$/));
    expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Wool, PO Box 77');
    expect(button(/^Save the answer$/)?.disabled).toBe(true);
    await type('Wool');
    await submit();
    expect(calls.map((c) => c.body)).toEqual([{ text: 'Wool, PO Box 77' }, { text: 'Wool' }]);
  });
});

// once the answer is sent (or changed), the hint is a last step: closing the sheet there with X, Escape or the scrim
// reloads as "Keep it here" does, so the question no longer waits on the page while its answer is live (5.6 review)
describe('closing the sheet after the answer is sent', () => {
  const closeX = async () => { await click(document.querySelector('.sheet-close') as HTMLButtonElement); };
  const escape = async () => {
    act(() => { document.querySelector('dialog')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await wait(10);
  };

  it.each([['X', closeX], ['Escape', escape]] as const)('with %s at the address hint reloads the page', async (_, close) => {
    let reloads = 0;
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => { reloads++; } }));
    await click(button(/^Answer$/));
    await type('Rue des Lilas 12, 1201 Reykjavík');
    await submit();
    expect(text()).toContain('Move this to “Where parcels go”?');
    expect(reloads).toBe(0);
    await close();
    expect(reloads).toBe(1);
    expect(calls).toEqual([{ method: 'POST', url: '/api/questions/q1/answer', body: { text: 'Rue des Lilas 12, 1201 Reykjavík' } }]);
  });

  it('from the take-out form, before saving, reloads too; a sheet closed with nothing sent does not', async () => {
    let reloads = 0;
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => { reloads++; } }));
    await click(button(/^Answer$/));
    await closeX();
    expect(reloads).toBe(0);
    await click(button(/^Answer$/));
    await type('221B Baker Street');
    await submit();
    await click(button(/^Take it out of the answer$/));
    await closeX();
    expect(reloads).toBe(1);
    // the next sheet starts afresh: closed unsent, it does not reload again
    await click(button(/^Answer$/));
    await closeX();
    expect(reloads).toBe(1);
  });

  it('a failed send closes without reloading', async () => {
    let reloads = 0;
    vi.stubGlobal('fetch', async () => ({ status: 409, ok: false, json: async () => ({ error: 'answered_already', message: 'Answered already' }) }));
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => { reloads++; } }));
    await click(button(/^Answer$/));
    await type('221B Baker Street');
    await submit();
    expect(text()).not.toContain('Move this to');
    await closeX();
    expect(reloads).toBe(0);
  });

  it('after changing an answer into an address, under Your answers and on a person\'s page', async () => {
    const given: AnswerGiven = { id: 'q2', text: 'Where to?', on: '2026-12-02', for: { id: 'p_anne', name: 'Anne' }, named: false, from: null, answer: 'Wool', wish: null, to: 'givers', edited: false };
    let reloads = 0;
    render(h(HomeAnswers, { answers: [given], meId: 'p_anne', onChanged: () => { reloads++; } }));
    await click(button(/^Change/));
    await type('Wool, PO Box 77');
    await submit();
    await escape();
    expect(reloads).toBe(1);
    const shown: AskedQuestion = { id: 'q3', text: 'Leather or wool?', on: '2026-12-02', state: 'answered', answer: 'Wool', wish: null, mine: false, arrivesAt: null, named: false, from: null, to: 'givers', edited: false, mayEdit: true };
    render(h(QuestionsGroup, { name: 'Anne', questions: [shown], onChanged: () => { reloads++; } }), ada);
    await click(button(/^Change/));
    await closeX();
    expect(reloads).toBe(1);
    await click(button(/^Change/));
    await type('Wool, 7 Harbour St');
    await submit();
    expect(text()).toContain('Move this to “Where parcels go”?');
    await closeX();
    expect(reloads).toBe(2);
  });
});

// the note names whose home it is when the reader answers or moderates for someone else (5.6 review)
describe('whose circle the hint speaks of', () => {
  it('a parent answering for a kid reads the kid\'s name; an admin on a person\'s page reads theirs; one\'s own, "you"', async () => {
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null, for: { id: 'p_leo', name: 'Léo' } }], meId: 'p_anne', celebrations: [], onChanged: () => undefined }));
    await click(button(/^Answer$/));
    await type('221B Baker Street');
    await submit();
    expect(text()).toContain('grown-ups who share a circle with Léo, never kids');
    act(() => root.unmount());
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    const shown: AskedQuestion = { id: 'q3', text: 'Leather or wool?', on: '2026-12-02', state: 'answered', answer: 'Wool', wish: null, mine: false, arrivesAt: null, named: false, from: null, to: 'givers', edited: false, mayEdit: true };
    render(h(QuestionsGroup, { name: 'Anne', questions: [shown], onChanged: () => undefined }), ada);
    await click(button(/^Change/));
    await type('PO Box 77');
    await submit();
    expect(text()).toContain('share a circle with Anne, never');
    act(() => root.unmount());
    const host2 = document.createElement('div'); document.body.append(host2); root = createRoot(host2);
    render(h(HomeQuestions, { questions: [{ ...named, named: false, from: null }], meId: 'p_anne', celebrations: [], onChanged: () => undefined }));
    await click(button(/^Answer$/));
    await type('PO Box 77');
    await submit();
    expect(text()).toContain('share a circle with you, never');
  });
});

describe('your answers', () => {
  const given: AnswerGiven = { id: 'q2', text: 'Leather or wool?', on: '2026-12-02', for: { id: 'p_anne', name: 'Anne' }, named: true, from: { id: 'p_leo', name: 'Léo' }, answer: 'Wool', wish: null, to: 'asker', edited: false };

  it('lists them with whom each is for; changing one sends only what changed', async () => {
    render(h(HomeAnswers, { answers: [given], meId: 'p_anne', onChanged: () => undefined }));
    expect(text()).toContain('Your answers');
    expect(text()).toContain('For Léo only');
    await click(button(/^Change/));
    await click(button(/^Everyone giving to you$/));
    await submit();
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/questions/q2/answer', body: { to: 'givers' } }]);
  });

  it('deleting one asks first, then the question waits again', async () => {
    let changed = 0;
    render(h(HomeAnswers, { answers: [given], meId: 'p_anne', onChanged: () => { changed++; } }));
    await click(button(/^Delete the answer/));
    expect(text()).toContain('“Wool” goes from every page. The question waits for an answer again.');
    expect(calls).toEqual([]);
    const yes = [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Delete the answer').at(-1) as HTMLButtonElement;
    await click(yes);
    await wait(20);
    expect(calls).toEqual([{ method: 'DELETE', url: '/api/questions/q2/answer', body: undefined }]);
    expect(changed).toBe(1);
  });
});

describe('an admin moderating an answer on a person\'s page (5.6 review)', () => {
  // Ada (admin) reads Anne's answer to Léo's named question, opened to everyone giving: she does not answer for Anne,
  // so she reads no `from` and may change the words only, never whom the answer is for.
  const shown: AskedQuestion = { id: 'q3', text: 'Leather or wool?', on: '2026-12-02', state: 'answered', answer: 'Wool', wish: null, mine: false, arrivesAt: null, named: true, from: null, to: 'givers', edited: false, mayEdit: true };

  it('changes its words, with no choice of whom it is for', async () => {
    render(h(QuestionsGroup, { name: 'Anne', questions: [shown], onChanged: () => undefined }), ada);
    await click(button(/^Change/));
    expect(button(/^Everyone giving/)).toBeUndefined();
    expect(button(/^Only/)).toBeUndefined();
    await type('Wool, size M');
    await submit();
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/questions/q3/answer', body: { text: 'Wool, size M' } }]);
  });

  it('whoever answers chooses whom it is for even when they no longer read who asked (`choosesTo`, `from` null)', async () => {
    render(h(QuestionsGroup, { name: 'Anne', questions: [{ ...shown, choosesTo: true }], onChanged: () => undefined }), leo);
    await click(button(/^Change/));
    await click(button(/^Only whoever asked/));
    await submit();
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/questions/q3/answer', body: { to: 'asker' } }]);
  });

  it('a named answer that is a wish: nothing to change, only delete', () => {
    render(h(QuestionsGroup, { name: 'Anne', questions: [{ ...shown, answer: null, wish: { id: 'w1', name: 'Blue mittens' } }], onChanged: () => undefined }), ada);
    expect(button(/^Change/)).toBeUndefined();
    expect(button(/^Delete the answer/)).toBeDefined();
  });
});

describe('an answer told at once', () => {
  const n = (person: { id: string; name: string } | null) => ({ id: 'n1', kind: 'answer_posted', on: '2026-12-02', read: false, celebration: null, person, question: 'q1', by: null, guest: null, opensAt: null, wish: null, did: null, was: null, word: null }) as unknown as Notice;
  it('names the person whose question it was, never who asked, and leads to their page', () => {
    expect(noticeText(n({ id: 'p_leo', name: 'Léo' }), () => false)).toEqual({ text: 'Léo answered a question', to: '/family/p_leo' });
    expect(noticeText(n({ id: 'p_kid', name: 'Noor' }), () => false, (id) => id === 'p_kid')).toEqual({ text: 'A question about Noor’s wishes has an answer', to: '/family/p_kid' });
  });
  it('for a kept grown-up, whose keeper answered, it does not say they did (5.6 review)', () => {
    expect(noticeText(n({ id: 'p_kept', name: 'Ines' }), () => false, () => false, (id) => id === 'p_kept')).toEqual({ text: 'A question about Ines’s wishes has an answer', to: '/family/p_kept' });
    const answered = { ...n({ id: 'p_kept', name: 'Ines' }), kind: 'answered' } as Notice;
    expect(noticeText(answered, () => false, () => false, (id) => id === 'p_kept')?.text).toBe('Your question for Ines has an answer');
  });
});
