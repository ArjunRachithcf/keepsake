// @vitest-environment happy-dom
// Who decides for a kid, and the words about a child (slice 1.3): a suggestion for a kid waits for one of the kid's
// parents (the admins while the kid has none), a question to a kid reaches the parents, who answer it, and a parent
// who reads about a kid reads the kid's name, never "you" or the kid as the one deciding. A sweep of every string a
// giver or a keeper sees about a kid, in English and in French.
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedQuestion, Household, Notice, QuestionToAnswer, Wish } from '../src/api';
import { AddingProvider } from '../src/adding';
import { setDeviceZone, setTimeZone } from '../src/format';
import { decidersOf, HouseholdContext, whoIn } from '../src/household';
import { setLocale, setReader, t } from '../src/i18n';
import { DrawCard } from '../src/draw';
import { noticeText, NoticesGroup } from '../src/notify';
import { GuestQuestions, kidAnswers } from '../src/pages/Guest';
import { MyWishes, receivedTitle } from '../src/pages/MyWishes';
import { Person } from '../src/pages/Person';
import { AskSheet, HomeQuestions, QuestionsGroup } from '../src/questions';
import { ConfirmHost } from '../src/ui';
import { suggestionAbout, WishForm } from '../src/wish-form';
import { waitingFor, WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
const robin = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne', 'p_robin'], signsIn: false, letsPhotos: false, ownPhotos: false, setsBirthday: false, canRemove: false, canInvite: false };
const people = [anne, robin, leo, ada];
const household = (me: typeof anne, over: Record<string, unknown> = {}) => ({ me, people, currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null, ...over }) as unknown as Household;

// what a sentence about a kid must never say: the kid deciding, the kid getting or answering a question
const WRONG = [/Ada says yes/, /Ada gets it/, /Ada never learns/, /Ada answered/, /reached Ada/, /They’d rather not say/, /Ada dit oui/, /Ada la reçoit/, /Ada ne saura/];
const sweep = (text: string) => { for (const w of WRONG) expect(text, String(w)).not.toMatch(w); };

let root: Root;
let host: HTMLDivElement;
let answers: Record<string, unknown>;
beforeEach(() => {
  setTimeZone(null); setDeviceZone('UTC');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  answers = {};
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(/^\/api/, '').split('?')[0]!;
    const body = answers[path] ?? (path === '/celebrations' ? { upcoming: [], past: [] } : path === '/links' ? { links: [] } : path === '/notices' ? { notices: [] } : {});
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); });
const render = async (me: typeof anne, el: ReactElement, over: Record<string, unknown> = {}) => {
  act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me, over), reload: async () => undefined } }, h(AddingProvider, null, el, h(ConfirmHost)))));
  await wait(30);
  return document.body.textContent ?? '';
};

describe('who says yes to a suggestion for a kid', () => {
  const who = (id: string) => whoIn(household(leo), id);
  it('names the kid\'s parents, one of them, or the admins while the kid has none; never the kid', () => {
    expect(suggestionAbout(robin, 'p_robin', people, 'p_leo', who)).toBe('A suggestion: Robin says yes or no before it is on their list.');
    expect(suggestionAbout(ada, 'p_ada', people, 'p_leo', who)).toBe('A suggestion: one of Ada’s parents (Anne or Robin) says yes before it joins Ada’s list.');
    expect(suggestionAbout({ ...ada, managers: ['p_anne'] }, 'p_ada', people, 'p_leo', who)).toBe('A suggestion: Ada’s parent, Anne, says yes before it joins Ada’s list.');
    expect(suggestionAbout({ ...ada, managers: [] }, 'p_ada', people, 'p_leo', who)).toBe('A suggestion: the admin, Anne, says yes before it joins Ada’s list.');
    const twoAdmins = [...people.filter((p) => p.id !== 'p_robin'), { ...robin, role: 'admin' }];
    expect(suggestionAbout({ ...ada, managers: [] }, 'p_ada', twoAdmins, 'p_leo', who)).toBe('A suggestion: one of the admins (Anne or Robin) says yes before it joins Ada’s list.');
  });

  it('follows the server: managers when set (once each), else every admin', () => {
    expect(decidersOf(ada, people)).toEqual({ ids: ['p_anne', 'p_robin'], who: 'parents' });
    expect(decidersOf({ managers: ['p_robin', 'p_robin'] }, people)).toEqual({ ids: ['p_robin'], who: 'parent' });
    expect(decidersOf({ managers: [] }, people)).toEqual({ ids: ['p_anne'], who: 'admin' });
  });

  // slice 4.2 (ADR 0018, 4.1b): `managers` holds only the parents the reader sees, so to a reader who is no admin an
  // empty list names nobody; an admin sees everyone, so to them it still means the admins decide
  it('to a reader who is no admin, a kid with no parent they see names nobody, and still has someone to answer', () => {
    expect(decidersOf({ managers: [] }, people, { role: 'adult' })).toEqual({ ids: [], who: 'anyone', unnamed: true });
    expect(decidersOf({ managers: [] }, people, { role: 'kid' })).toEqual({ ids: [], who: 'anyone', unnamed: true });
    expect(decidersOf({ managers: [] }, people, { role: 'admin' })).toEqual({ ids: ['p_anne'], who: 'admin' });
    expect(decidersOf(ada, people, { role: 'adult' })).toEqual({ ids: ['p_anne', 'p_robin'], who: 'parents' });
    expect(suggestionAbout({ ...ada, managers: [] }, 'p_ada', people, 'p_leo', who, { role: 'adult' })).toBe('A suggestion: a grown-up who looks after Ada’s list says yes before it joins it.');
    expect(waitingFor({ managers: [] }, people, { role: 'adult' })).toBe('Waiting for a grown-up');
    expect(waitingFor({ managers: [] }, people, { role: 'admin' })).toBe('Waiting for an admin');
  });

  it('leaves out a manager who is a kid, as the server does, and names no one when nobody is left', () => {
    const tom = { ...ada, id: 'p_tom', name: 'Tom', managers: [] };
    const all = [...people, tom];
    expect(decidersOf({ managers: ['p_anne', 'p_tom'] }, all)).toEqual({ ids: ['p_anne'], who: 'parent' });
    expect(decidersOf({ managers: ['p_tom'] }, all)).toEqual({ ids: [], who: 'anyone' });
    const noAdmin = people.filter((p) => p.role !== 'admin');
    expect(decidersOf({ managers: [] }, noAdmin)).toEqual({ ids: [], who: 'anyone' });
    const say = suggestionAbout({ ...ada, managers: [] }, 'p_ada', noAdmin, 'p_leo', who);
    expect(say).toBe('A suggestion: a grown-up who looks after Ada’s list says yes before it joins it.');
    expect(say).not.toMatch(/\(\)|, ,/);
    expect(suggestionAbout({ ...ada, managers: ['p_tom'] }, 'p_ada', all, 'p_leo', who)).toBe('A suggestion: a grown-up who looks after Ada’s list says yes before it joins it.');
  });

  it('in French', async () => {
    await setLocale('fr');
    expect(suggestionAbout(ada, 'p_ada', people, 'p_leo', who)).toBe('Une suggestion\u00a0: il faut le oui d’un des parents d’Ada (Anne ou Robin) avant qu’elle rejoigne la liste d’Ada.');
    expect(suggestionAbout({ ...ada, managers: [] }, 'p_ada', people, 'p_leo', who)).toBe('Une suggestion\u00a0: il faut le oui de l’admin, Anne, avant qu’elle rejoigne la liste d’Ada.');
    expect(suggestionAbout({ ...ada, managers: [] }, 'p_ada', people.filter((p) => p.role !== 'admin'), 'p_leo', who)).toBe('Une suggestion\u00a0: il faut le oui d’un adulte qui s’occupe de la liste d’Ada avant qu’elle la rejoigne.');
  });

  it('the wish form says it to a giver suggesting for a kid', async () => {
    const text = await render(leo, h(WishForm, { personId: 'p_ada', celebrations: [], onDone: () => undefined }));
    expect(document.querySelector('.ks-step-sub')!.textContent).toBe('A suggestion: one of Ada’s parents (Anne or Robin) says yes before it joins Ada’s list.');
    sweep(text);
  });

  it('a kid reading the suggestions for them learns their yes is not the last one', () => {
    expect(t('suggested.foot')).toBe('Say yes and it joins your list.');
    setReader({ kid: true });
    expect(t('suggested.foot')).toBe('Say yes, and a grown-up who looks after your list says yes too. Then it joins your list.');
  });
});

describe('a question to a kid reaches the kid\'s parents', () => {
  const q = (over: Partial<AskedQuestion>) => ({ id: 'q1', text: 'Wool or cotton?', on: '2026-12-25', state: 'waiting', answer: null, wish: null, mine: false, arrivesAt: null, ...over }) as AskedQuestion;

  it('the Ask sheet promises it to them, and says so once sent', async () => {
    answers['/people/p_ada/questions'] = q({ mine: true });
    let text = await render(leo, h(AskSheet, { name: 'Ada', kid: 'parents', url: '/people/p_ada/questions', open: true, onClose: () => undefined, onSent: () => undefined }));
    expect(text).toContain('Nobody learns it was you, Ada’s parents included.');
    expect(text).toContain('No chat: Ada’s parents answer for Ada, and everyone giving to Ada sees it.');
    sweep(text);
    const field = document.querySelector('textarea')!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Wool or cotton?'); field.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { document.querySelector('form')!.requestSubmit(); });
    await wait(0);
    text = document.body.textContent ?? '';
    expect(text).toMatch(/Ada’s parents get it 25 Dec at \d\d:\d\d, with the morning’s other questions\. You’ll see the answer on Ada’s page\./);
    sweep(text);
  });

  // slice 2.1, the follow-up of 1.3: a guest holding a link to a kid's list reads the same (the server says who answers,
  // by kind and number: GuestPage.answeredBy)
  it('on a guest\'s page of a kid\'s list: who it reaches, who turned it down, who answers; a newer server\'s word names nobody', async () => {
    const mine = q({ mine: true, arrivesAt: '2026-12-25T08:00:00.000Z' });
    let text = await render(leo, h(GuestQuestions, { name: 'Ada', kid: kidAnswers('parent'), questions: [mine, q({ id: 'q2', state: 'declined', mine: true })], onAsk: () => undefined }));
    expect([...document.querySelectorAll('.row-sub')].map((s) => s.textContent)).toEqual([
      expect.stringMatching(/^Ada’s parent gets it 25 Dec at \d\d:\d\d, with the morning’s other questions$/),
      'Ada’s parent would rather not say',
    ]);
    expect(document.querySelector('.group-foot')!.textContent).toBe('Anonymous: nobody learns who asked. Ada’s parent answers for Ada. Questions arrive with the next morning’s batch at 08:00.');
    sweep(text);
    expect([kidAnswers(null), kidAnswers('admins'), kidAnswers('someone new' as never)]).toEqual([undefined, 'admins', 'anyone']);
    text = await render(leo, h(GuestQuestions, { name: 'Robin', questions: [q({ state: 'declined', mine: true })], onAsk: () => undefined }));
    expect(document.querySelector('.group-foot')!.textContent).toBe('Anonymous: Robin never learns who asked. Questions arrive with the next morning’s batch at 08:00.');
    expect(text).toContain('They’d rather not say');
  });

  it('a grown-up\'s Ask sheet is as it was', async () => {
    const text = await render(anne, h(AskSheet, { name: 'Léo', url: '/people/p_leo/questions', open: true, onClose: () => undefined, onSent: () => undefined }));
    expect(text).toContain('Léo never learns it was you. Nobody else does either.');
    expect(text).toContain('No chat: everyone giving to Léo sees it.');
  });

  it('on the kid\'s page: who it reaches, who turned it down, who answers', async () => {
    const text = await render(leo, h(QuestionsGroup, { name: 'Ada', kid: 'parents', questions: [q({}), q({ id: 'q2', state: 'declined' })], onChanged: () => undefined }));
    expect([...document.querySelectorAll('.row-sub')].map((s) => s.textContent)).toEqual([
      expect.stringMatching(/^Ada’s parents get it 25 Dec at \d\d:\d\d, with the morning’s other questions$/),
      'Ada’s parents would rather not say',
    ]);
    expect(document.querySelector('.group-foot')!.textContent).toBe('Asked anonymously: nobody learns who asked. Ada’s parents answer for Ada, and everyone giving to Ada sees the answers.');
    sweep(text);
  });

  it('one parent, or one admin, in the singular: never "parents" for one person', async () => {
    let text = await render(leo, h(QuestionsGroup, { name: 'Ada', kid: 'parent', questions: [q({}), q({ id: 'q2', state: 'declined' })], onChanged: () => undefined }));
    expect([...document.querySelectorAll('.row-sub')].map((s) => s.textContent)).toEqual([
      expect.stringMatching(/^Ada’s parent gets it 25 Dec at \d\d:\d\d, with the morning’s other questions$/),
      'Ada’s parent would rather not say',
    ]);
    expect(document.querySelector('.group-foot')!.textContent).toBe('Asked anonymously: nobody learns who asked. Ada’s parent answers for Ada, and everyone giving to Ada sees the answers.');
    expect(text).not.toMatch(/parents/);
    act(() => root.render(h('div')));
    text = await render(leo, h(QuestionsGroup, { name: 'Ada', kid: 'admin', questions: [q({ state: 'declined' })], onChanged: () => undefined }));
    expect(text).toContain('The admin would rather not say');
    expect(text).toContain('The admin answers for Ada');
    expect(text).not.toMatch(/admins/);
    act(() => root.render(h('div')));
    text = await render(leo, h(AskSheet, { name: 'Ada', kid: 'parent', url: '/people/p_ada/questions', open: true, onClose: () => undefined, onSent: () => undefined }));
    expect(text).toContain('Nobody learns it was you, Ada’s parent included.');
    expect(text).toContain('No chat: Ada’s parent answers for Ada, and everyone giving to Ada sees it.');
    act(() => root.render(h('div')));
    text = await render(leo, h(AskSheet, { name: 'Ada', kid: 'admin', url: '/people/p_ada/questions', open: true, onClose: () => undefined, onSent: () => undefined }));
    expect(text).toContain('Nobody learns it was you, the admin included.');
    expect(text).toContain('No chat: the admin answers for Ada, and everyone giving to Ada sees it.');
  });

  it('the page and the draw pass the singular on, from the household', async () => {
    const solo = { ...ada, managers: ['p_anne'] };
    answers['/people/p_ada'] = { person: solo, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null, questions: [q({ state: 'declined' })], ideas: [] };
    const text = await render(leo, h(Person, { id: 'p_ada' }), { people: [anne, robin, leo, solo] });
    expect(text).toContain('Ada’s parent would rather not say');
    expect(text).toContain('Ada’s parent answers for Ada');
  });

  it('in French, one parent and one admin', async () => {
    await setLocale('fr');
    expect(t('question.reachesKid', { kid: 'Ada', who: 'parent', when: 'demain' })).toBe('Arrive chez le parent d’Ada demain, avec les autres questions du matin');
    expect(t('ask.sentSubKid', { kid: 'Ada', who: 'parent', when: 'demain' })).toMatch(/^Le parent d’Ada la reçoit demain/);
    expect(t('ask.sentSubKid', { kid: 'Ada', who: 'admin', when: 'demain' })).toMatch(/^L’admin la reçoit demain/);
    expect(t('question.declinedKid', { kid: 'Ada', who: 'admin' })).toBe('L’admin préfère ne pas répondre');
    expect(t('question.takeBackBodyKid', { question: 'Laine ?', kid: 'Ada', who: 'parent' })).toBe('«\u00a0Laine ?\u00a0» n’arrivera jamais au parent d’Ada.');
    expect(t('question.takeBackBodyKid', { question: 'Laine ?', kid: 'Ada', who: 'admin' })).toBe('«\u00a0Laine ?\u00a0» n’arrivera jamais à l’admin.');
    expect(t('question.footKid', { kid: 'Ada', who: 'parent' })).toContain('Le parent d’Ada répond pour Ada');
  });

  it('while the kid has no parents chosen, the admins', async () => {
    const text = await render(leo, h(QuestionsGroup, { name: 'Ada', kid: 'admins', questions: [q({ state: 'declined' })], onChanged: () => undefined }));
    expect(text).toContain('The admins would rather not say');
    expect(text).toContain('The admins answer for Ada');
  });

  it('the kid\'s page passes it on: a giver of a kid reads the parents in every question line', async () => {
    answers['/people/p_ada'] = { person: ada, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null, questions: [q({ state: 'declined' })], ideas: [] };
    const text = await render(leo, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Ada’s parents would rather not say');
    expect(text).toContain('Ada’s parents answer for Ada');
    sweep(text);
    // the page's own Ask sheet (closed, it renders nothing): open it and read its promises
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Ask Ada something'))!.click(); });
    await wait(30);
    const sheet = [...document.querySelectorAll('dialog')].map((x) => x.textContent).join(' ') ?? '';
    expect(sheet).toContain('Nobody learns it was you, Ada’s parents included.');
    expect(sheet).toContain('No chat: Ada’s parents answer for Ada, and everyone giving to Ada sees it.');
    sweep(sheet);
  });

  it('after a draw of a kid, the Ask sheet names the kid\'s parents', async () => {
    const celebration = { id: 'c1', name: 'Christmas', host: null };
    const draw = { drawn: true, redrawnAt: null, drawTogetherAt: null, budgetMinor: null, mine: { opened: true, canOpen: true, sealed: false, unreadable: false, receiverGuest: false, receiver: { id: 'p_ada', name: 'Ada' } } };
    await render(leo, h(DrawCard, { draw: draw, setDraw: () => undefined, setError: () => undefined, celebration, onChanged: () => undefined, url: '/celebrations/c1/draw' } as unknown as Parameters<typeof DrawCard>[0]));
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tap to see who you drew')!.click(); });
    await wait(0);
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Ask Ada something')!.click(); });
    await wait(30);
    const sheet = [...document.querySelectorAll('dialog')].map((x) => x.textContent).join(' ') ?? '';
    expect(sheet).toContain('Nobody learns it was you, Ada’s parents included.');
    expect(sheet).toContain('No chat: Ada’s parents answer for Ada, and everyone giving to Ada sees it.');
    sweep(sheet);
  });

  it('a parent of the kid reads "you" in the foot: alone, or beside the other parent', async () => {
    const page = (kid: typeof ada) => ({ person: kid, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true, reminder: null, shareUntil: null, questions: [q({ state: 'open' })], ideas: [] });
    answers['/people/p_ada'] = page(ada);
    let text = await render(anne, h(Person, { id: 'p_ada' }));
    // the questions' own foot, under "More for givers" (slice 4.9), not the first foot on the page
    const foot = () => [...document.querySelectorAll('.ks-section')].find((g) => g.querySelector('h2, h3')?.textContent === 'Questions and answers')?.querySelector('.group-foot')?.textContent;
    expect(foot() ?? text).toContain('Asked anonymously: nobody learns who asked, you included. You or Robin answer for Ada, and everyone giving to Ada sees the answers.');
    expect(text).not.toMatch(/Ada’s parents? answers?/);
    const solo = { ...ada, managers: ['p_anne'] };
    answers['/people/p_ada'] = page(solo);
    act(() => root.render(h('div')));
    text = await render(anne, h(Person, { id: 'p_ada' }), { people: [anne, robin, leo, solo] });
    expect(text).toContain('Asked anonymously: nobody learns who asked, you included. You answer for Ada, and everyone giving to Ada sees the answers.');
    expect(text).not.toMatch(/Ada’s parents? answers?/);
  });

  it('in French', async () => {
    await setLocale('fr');
    const text = await render(leo, h(QuestionsGroup, { name: 'Ada', kid: 'parents', questions: [q({ state: 'declined' })], onChanged: () => undefined }));
    expect(text).toContain('Les parents d’Ada préfèrent ne pas répondre');
    expect(text).toContain('Les parents d’Ada répondent pour Ada');
    sweep(text);
  });
});

describe('the questions a parent answers on My wishes', () => {
  const q = (forId: string, name: string) => ({ id: `q_${forId}`, text: 'Which size?', on: '2026-12-24', for: { id: forId, name } }) as QuestionToAnswer;
  const foot = async (qs: QuestionToAnswer[]) => {
    await render(anne, h(HomeQuestions, { questions: qs, meId: 'p_anne', celebrations: [], onChanged: () => undefined }));
    return document.querySelector('.group-foot')!.textContent;
  };
  it('says whose they are: yours, your kid\'s, or both', async () => {
    expect(await foot([q('p_anne', 'Anne')])).toBe('Someone giving to you asked. You never learn who, and nobody else does. Everyone giving to you sees your answer.');
    expect(await foot([q('p_ada', 'Ada')])).toBe('Someone giving to Ada asked, and you answer for Ada. You never learn who asked, and nobody else does. Everyone giving to Ada sees your answer.');
    expect(await foot([q('p_anne', 'Anne'), q('p_ada', 'Ada')])).toBe('Questions for you and Ada, each from someone giving to the one it is about. You never learn who asked, and nobody else does. Everyone giving to the one a question is about sees your answer.');
  });
  it('with two kids: one list, and never "you are the one who answers" (another parent may)', async () => {
    const both = [q('p_anne', 'Anne'), q('p_ada', 'Ada'), { ...q('p_tom', 'Tom'), id: 'q_tom2' }, q('p_tom', 'Tom')];
    expect(await foot(both)).toBe('Questions for you, Ada and Tom, each from someone giving to the one it is about. You never learn who asked, and nobody else does. Everyone giving to the one a question is about sees your answer.');
    act(() => root.render(h('div')));
    const kidsOnly = await foot([q('p_ada', 'Ada'), q('p_tom', 'Tom')]);
    expect(kidsOnly).toBe('Questions for Ada and Tom, each from someone giving to the one it is about, and you answer for them. You never learn who asked, and nobody else does. Everyone giving to the one a question is about sees your answer.');
    expect(kidsOnly).not.toMatch(/the one who answers| or Tom/);
    // two kids of one name are two kids: by id, not by name
    act(() => root.render(h('div')));
    expect(await foot([q('p_ada', 'Ada'), q('p_ada2', 'Ada')])).toMatch(/^Questions for Ada and Ada, /);
  });
  it('in French', async () => {
    await setLocale('fr');
    expect(await foot([q('p_anne', 'Anne'), q('p_ada', 'Ada'), q('p_tom', 'Tom')])).toMatch(/^Des questions pour vous, Ada et Tom, chacune posée/);
  });
  it('answering for a kid says the kid never sees it', async () => {
    await render(anne, h(HomeQuestions, { questions: [q('p_ada', 'Ada')], meId: 'p_anne', celebrations: [], onChanged: () => undefined }));
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Answer')!.click(); });
    await wait(0);
    expect(document.body.textContent).toContain('One answer, for Ada: everyone giving to Ada sees it. Ada does not.');
  });
});

describe('notices about a kid', () => {
  const isMe = (id: string | undefined) => id === 'p_anne';
  const isKid = (id: string) => id === 'p_ada';
  const n = (kind: Notice['kind'], over: Partial<Notice> = {}) => ({ id: 'n1', kind, on: '2026-12-24', read: false, celebration: null, person: null, question: null, by: null, guest: null, ...over }) as Notice;
  it('a question for a kid reached the parent; an answer to one is the parent\'s', () => {
    expect(noticeText(n('question', { person: { id: 'p_ada', name: 'Ada' } }), isMe, isKid)?.text).toBe('A question for Ada reached you');
    expect(noticeText(n('question', { person: { id: 'p_anne', name: 'Anne' } }), isMe, isKid)?.text).toBe('A question reached you');
    expect(noticeText(n('answered', { person: { id: 'p_ada', name: 'Ada' } }), isMe, isKid)?.text).toBe('Your question for Ada has an answer');
    expect(noticeText(n('answered', { person: { id: 'p_leo', name: 'Léo' } }), isMe, isKid)?.text).toBe('Léo answered your question');
  });
  it('gifts to thank for, and two birthdays on one day, without saying whose', () => {
    const c = { id: 'c1', name: 'Ada’s birthday' };
    expect(noticeText(n('say_thanks', { celebration: c }), isMe, isKid)?.text).toBe('The gifts for Ada’s birthday are here: say thank you');
    expect(noticeText(n('birthday_asked', { celebration: c, person: { id: 'p_leo', name: 'Léo' } }), isMe, isKid)?.text).toBe('Ada’s birthday and Léo’s birthday fall on the same day: celebrate them together?');
    // the server's name for a shared birthday starts the sentence, never mid-sentence with its capital
    expect(noticeText(n('birthday_asked', { celebration: { id: 'c2', name: 'Our shared birthday' }, person: { id: 'p_leo', name: 'Léo' } }), isMe, isKid)?.text).toBe('Our shared birthday and Léo’s birthday fall on the same day: celebrate them together?');
    for (const k of ['question', 'answered', 'say_thanks', 'birthday_asked'] as const) sweep(noticeText(n(k, { celebration: c, person: { id: 'p_ada', name: 'Ada' } }), isMe, isKid)!.text);
  });
  it('in French', async () => {
    await setLocale('fr');
    expect(noticeText(n('question', { person: { id: 'p_ada', name: 'Ada' } }), isMe, isKid)?.text).toBe('Une question pour Ada vous est arrivée');
    expect(noticeText(n('answered', { person: { id: 'p_ada', name: 'Ada' } }), isMe, isKid)?.text).toBe('Votre question pour Ada a une réponse');
    // the server names a birthday "L’anniversaire d’Ada" (words.ts): it starts the sentence, so its capital is right
    const text = noticeText(n('birthday_asked', { celebration: { id: 'c1', name: 'L’anniversaire d’Ada' }, person: { id: 'p_leo', name: 'Léo' } }), isMe, isKid)?.text;
    expect(text).toBe('L’anniversaire d’Ada et l’anniversaire de Léo tombent le même jour\u00a0: les fêter ensemble\u00a0?');
    expect(text!.slice(1)).not.toMatch(/L’anniversaire/);
  });
  it('the notices on My wishes pass on who is a kid: an answer to a question for Ada is the reader\'s, not Ada\'s', async () => {
    answers['/notices'] = { notices: [n('answered', { person: { id: 'p_ada', name: 'Ada' } })] };
    const text = await render(leo, h(NoticesGroup, { refresh: 0 }));
    expect(text).toContain('Your question for Ada has an answer');
    sweep(text);
  });
});

describe('gifts received, a parent\'s with their kids\'', () => {
  const g = (personId: string) => ({ wish: { personId } }) as Parameters<typeof receivedTitle>[0][number];
  const name = (id: string) => people.find((p) => p.id === id)!.name;
  it('"You received" only when every gift is the reader\'s', () => {
    expect(receivedTitle([g('p_anne')], 'p_anne', name)).toBe('You received');
    expect(receivedTitle([g('p_anne'), g('p_ada'), g('p_ada')], 'p_anne', name)).toBe('You and Ada received');
    expect(receivedTitle([g('p_ada')], 'p_anne', name)).toBe('Received by Ada');
  });
  it('with two kids, one list with the reader at its head', async () => {
    const all = [...people, { ...ada, id: 'p_tom', name: 'Tom' }];
    const nameAll = (id: string) => all.find((p) => p.id === id)!.name;
    const gifts = [g('p_anne'), g('p_ada'), g('p_tom')];
    expect(receivedTitle(gifts, 'p_anne', nameAll)).toBe('You, Ada and Tom received');
    expect(receivedTitle([g('p_ada'), g('p_tom')], 'p_anne', nameAll)).toBe('Received by Ada and Tom');
    await setLocale('fr');
    expect(receivedTitle(gifts, 'p_anne', nameAll)).toBe('Vous, Ada et Tom avez reçu');
    expect(receivedTitle([g('p_anne'), g('p_ada')], 'p_anne', nameAll)).toBe('Vous et Ada avez reçu');
  });
  it('on My wishes, opened', async () => {
    answers['/home'] = { next: null, celebrations: [], wishes: [], suggestions: [], toApprove: [], suggested: [], thanked: [], gave: [], questions: [], together: [],
      thanks: [{ wish: { id: 'w1', personId: 'p_ada', name: 'A red kite', celebrationId: null }, celebration: null, on: '2026-12-20', from: [], sent: null }] };
    await render(anne, h(MyWishes, { list: 'received' }));
    expect(document.querySelector('h1')!.textContent).toMatch(/^Received by Ada/);
  });
});

describe('a kid nobody can be named for: no admin, or only kids chosen as parents', () => {
  const q = (over: Partial<AskedQuestion>) => ({ id: 'q1', text: 'Wool or cotton?', on: '2026-12-25', state: 'declined', answer: null, wish: null, mine: false, arrivesAt: null, ...over }) as AskedQuestion;
  const pageOf = (kid: typeof ada, questions: AskedQuestion[] = []) => ({ person: kid, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: false, reminder: null, shareUntil: null, questions, ideas: [] });
  const orphan = { ...ada, managers: [] };
  const noAdmin = [robin, leo, orphan];
  const tom = { ...ada, id: 'p_tom', name: 'Tom', managers: [] };
  const kidsOnly = { ...ada, managers: ['p_tom'] };
  const withKidParent = [anne, robin, leo, tom, kidsOnly];
  // what the page must not say when nobody answers for Ada or keeps Ada's list
  const NOBODY = [/The admins? (answers?|get|would)/, /the admins? keeps?/i, /Ada’s parents? (answers?|get|would)/, /Ask Ada something/];
  const none = (text: string) => { for (const w of NOBODY) expect(text, String(w)).not.toMatch(w); };

  // Slice 4.2 (ADR 0018, 4.1b): a kid's `managers` lists only the parents the reader sees, and the admins a reader sees
  // are only those they share a circle with. So with no parent and no admin in sight, a reader who is no admin cannot
  // tell "nobody keeps Ada's list" from "her parents are in another circle": the page names no one, says nothing of
  // who keeps the list (no Parents group), and still offers Ask, as someone may answer.
  it('with no parent or admin in sight: the page names no one, says nothing of who keeps the list, and still offers Ask', async () => {
    answers['/people/p_ada'] = pageOf(orphan, [q({})]);
    const text = await render(leo, h(Person, { id: 'p_ada' }), { people: noAdmin });
    expect(text).toContain('A grown-up who looks after Ada’s list would rather not say');
    expect(text).toContain('A grown-up who looks after Ada’s list answers for Ada');
    expect(text).not.toContain('nobody keeps');
    expect(text).not.toContain('No parents chosen');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Ask Ada'))).toBe(true);
    for (const w of NOBODY.slice(0, 3)) expect(text, String(w)).not.toMatch(w);
    sweep(text);
  });

  it('Ada on her own page, with no parent or admin in sight, is told nothing of who keeps her list', async () => {
    answers['/people/p_ada'] = { ...pageOf(orphan), keeps: true };
    const text = await render(orphan, h(Person, { id: 'p_ada' }), { people: noAdmin });
    expect(text).not.toMatch(/nobody keeps|No parents chosen|the admins? keeps?/i);
  });

  it('with only kids chosen as parents: no Ask either, the question lines name no one, and the Parents block says none is left', async () => {
    answers['/people/p_ada'] = pageOf(kidsOnly, [q({})]);
    const text = await render(leo, h(Person, { id: 'p_ada' }), { people: withKidParent });
    expect(text).toContain('A grown-up who looks after Ada’s list would rather not say');
    expect(text).toContain('A grown-up who looks after Ada’s list answers for Ada');
    expect(text).toContain('No parents at the moment');
    none(text); sweep(text);
  });

  it('a draw of a kid with only kids chosen as parents offers no Ask; one with no parent in sight still does', async () => {
    const celebration = { id: 'c1', name: 'Christmas', host: null };
    const draw = { drawn: true, redrawnAt: null, drawTogetherAt: null, budgetMinor: null, mine: { opened: true, canOpen: true, sealed: false, unreadable: false, receiverGuest: false, receiver: { id: 'p_ada', name: 'Ada' } } };
    const asks = async (people: typeof noAdmin) => {
      act(() => root.unmount()); host.remove();
      host = document.createElement('div'); document.body.append(host); root = createRoot(host);
      await render(leo, h(DrawCard, { draw, setDraw: () => undefined, setError: () => undefined, celebration, onChanged: () => undefined, url: '/celebrations/c1/draw' } as unknown as Parameters<typeof DrawCard>[0]), { people });
      await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Tap to see who you drew')!.click(); });
      await wait(0);
      expect(document.body.textContent).toContain('See Ada’s wishes');
      return [...document.querySelectorAll('button')].some((b) => b.textContent === 'Ask Ada something');
    };
    expect(await asks(withKidParent)).toBe(false);
    expect(await asks(noAdmin)).toBe(true);
  });

  it('every question and Ask sentence has a branch that names no one, in English and in French', async () => {
    const say = (lang: string) => [
      t('ask.sentSubKid', { kid: 'Ada', who: 'anyone', when: 'tomorrow' }), t('ask.anonymousKid', { kid: 'Ada', who: 'anyone' }),
      t('ask.oneAnswerKid', { kid: 'Ada', who: 'anyone' }), t('question.reachesKid', { kid: 'Ada', who: 'anyone', when: 'tomorrow' }),
      t('question.declinedKid', { kid: 'Ada', who: 'anyone' }), t('question.footKid', { kid: 'Ada', who: 'anyone' }),
      t('question.takeBackBodyKid', { question: 'Wool?', kid: 'Ada', who: 'anyone' }),
    ].map((x) => (expect(x, lang).not.toMatch(/parent|admin/), x));
    const en = say('en');
    expect(en[1]).toBe('Nobody learns it was you, a grown-up who looks after Ada’s list included.');
    expect(en[5]).toContain('A grown-up who looks after Ada’s list answers for Ada');
    await setLocale('fr');
    const fr = say('fr');
    expect(fr[1]).toBe('Personne ne saura que c’était vous, pas même un adulte qui s’occupe de la liste d’Ada.');
    expect(fr[3]).toBe('Arrive chez un adulte qui s’occupe de la liste d’Ada tomorrow, avec les autres questions du matin');
    expect(fr[6]).toBe('«\u00a0Wool?\u00a0» n’arrivera jamais à un adulte qui s’occupe de la liste d’Ada.');
    expect(t('parents.footNone', { kid: 'Ada', who: 'anyone' })).toBe('Aucun parent n’est choisi et la famille n’a pas encore d’admin\u00a0: personne ne s’occupe de la liste d’Ada ni ne dit oui aux souhaits que d’autres suggèrent.');
    expect(t('parents.footNoneOwn', { who: 'anyone' })).toContain('personne ne s’occupe de ta liste');
  });
});

describe('a kid\'s own photos, for the kid\'s parents', () => {
  const pageFor = (kid: typeof ada) => ({ person: kid, profile: { sizes: [], likes: [], pleaseNo: [] }, celebrations: [], wishes: [], keeps: true, reminder: null, shareUntil: null });
  it('names the other parent beside "you", and only "you" where there is none', async () => {
    answers['/people/p_ada'] = pageFor({ ...ada, letsPhotos: true, ownPhotos: true });
    let text = await render(anne, h(Person, { id: 'p_ada' }));
    expect(text).toContain('Ada may add their own photos');
    expect(text).toContain('You or Robin still say yes to each of Ada’s wishes, with its photo.');
    const solo = { ...ada, managers: ['p_anne'], letsPhotos: true, ownPhotos: true };
    answers['/people/p_ada'] = pageFor(solo);
    act(() => root.render(h('div')));
    text = await render(anne, h(Person, { id: 'p_ada' }), { people: [anne, robin, leo, solo] });
    expect(text).toContain('You still say yes to each of Ada’s wishes, with its photo.');
  });
});

describe('the tag on a kid\'s wish waiting for a yes', () => {
  const drum = (personId: string) => ({ id: 'w_drum', personId, celebrationId: null, name: 'A drum', link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null,
    mostWanted: false, picture: null, state: 'awaiting_parent', addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: true }) as unknown as Wish;
  const tag = async (me: typeof anne, kid: typeof ada, all: unknown[] = [anne, robin, leo, kid]) => {
    await render(me, h('ul', null, h(WishRow, { wish: drum(kid.id), celebrations: [], onChanged: () => undefined })), { people: all });
    return document.querySelector('.badge')!.textContent;
  };
  it('waits for a parent, for an admin while the kid has none, and for a grown-up when nobody can be named', async () => {
    expect(await tag(anne, ada)).toBe('Waiting for a parent');
    expect(await tag(anne, { ...ada, managers: [] })).toBe('Waiting for an admin');
    const noAdmin = { ...ada, managers: [] };
    expect(await tag(robin, noAdmin, [robin, leo, noAdmin])).toBe('Waiting for a grown-up');
    // only kids chosen as parents: they decide nothing on the server, so nobody is named
    const tom = { ...ada, id: 'p_tom', name: 'Tom', managers: [] };
    expect(await tag(anne, { ...ada, managers: ['p_tom'] }, [anne, robin, tom, { ...ada, managers: ['p_tom'] }])).toBe('Waiting for a grown-up');
  });
  it('two admins and no parents: an admin; one parent chosen: a parent; a kid nobody here knows: a parent', async () => {
    const orphan = { ...ada, managers: [] };
    expect(await tag(anne, orphan, [anne, { ...robin, role: 'admin' }, leo, orphan])).toBe('Waiting for an admin');
    const solo = { ...ada, managers: ['p_robin'] };
    expect(await tag(robin, solo)).toBe('Waiting for a parent');
    const stranger = { ...ada, id: 'p_gone' };
    expect(await tag(anne, stranger, [anne, robin, leo])).toBe('Waiting for a parent');
  });
  it('in French', async () => {
    await setLocale('fr');
    expect(await tag(anne, ada)).toBe('En attente d’un parent');
    expect(await tag(anne, { ...ada, managers: [] })).toBe('En attente d’un admin');
    const twoAdmins = { ...ada, managers: [] };
    expect(await tag(anne, twoAdmins, [anne, { ...robin, role: 'admin' }, leo, twoAdmins])).toBe('En attente d’un admin');
    const noAdmin = { ...ada, managers: [] };
    expect(await tag(robin, noAdmin, [robin, leo, noAdmin])).toBe('En attente d’un adulte');
  });
});
