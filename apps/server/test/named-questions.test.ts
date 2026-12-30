// Named questions and answers told at once (slice 5.6, ADR 0019). A grown-up may sign a question: it reaches whoever
// answers for the person at once (told at the next tick), they read the asker's name and nobody else does, and they
// choose whom the answer is for. Any answer is told at the next tick to everyone who reads it but those who answer
// for the person, and that set is the same whoever asked. Those who answer, and admins, change or delete an answer
// (audited); a deleted answer is in no answer afterwards.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { GUESTS, PEOPLE, as, makeHome, ok, pin, reads, setNow, type Guest, type Home, type Who } from './m4';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const BATCH = new Date('2026-12-02T08:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

const ALL: (Who | Guest)[] = [...PEOPLE, ...(Object.keys(GUESTS) as Guest[])];
type Asker = Who | Guest;

async function askIn(h: Home, asker: Asker, person: string, o: { named?: boolean; text?: string } = {}) {
  const url = asker.startsWith('g') ? '/api/guest/questions' : `/api/people/${person}/questions`;
  const r = await ok(as(h, asker).send('POST', url, { text: o.text ?? 'Leather or wool gloves?', ...(o.named ? { named: true } : {}) }));
  return r.json().id as string;
}
/** Everyone the queue told of an answer (`answer_posted`), after the tick. */
async function toldOf(h: Home, questionId: string): Promise<string[]> {
  await h.built.pusher.idle();
  return h.db.select({ personId: t.notice.personId }).from(t.notice)
    .where(and(eq(t.notice.kind, 'answer_posted'), eq(t.notice.subjectId, questionId))).all().map((n) => n.personId).sort();
}
const questionsOn = async (h: Home, who: Who, person: string) => (await as(h, who).get(`/api/people/${person}`)).json().questions as { id: string; [k: string]: unknown }[] | undefined;

describe('a named question', () => {
  it('reaches whoever answers at once, told at the next tick, with the asker\'s name; nobody else sees it until it is answered for everyone giving', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin', { named: true });
    const sent = (await as(h, 'quinn').get('/api/people/p_robin')).json().questions;
    expect(sent).toEqual([expect.objectContaining({ id: q, state: 'open', mine: true, named: true, from: null, arrivesAt: null })]);
    expect((await as(h, 'robin').get('/api/home')).json().questions)
      .toEqual([{ id: q, text: 'Leather or wool gloves?', on: '2026-12-01', for: { id: 'p_robin', name: 'Robin' }, named: true, from: { id: 'p_quinn', name: 'Quinn' } }]);
    await h.built.pusher.idle();
    const notices = (await as(h, 'robin').get('/api/notices')).json().notices;
    expect(notices).toEqual([expect.objectContaining({ kind: 'question', question: q, person: expect.objectContaining({ id: 'p_robin' }) })]);
    expect(h.pushes.get('p_robin')).toBe(1);
    // the others giving to Robin, and Robin's guests, see nothing of it yet
    for (const v of ['alex', 'sam', 'uma'] as const) expect(await questionsOn(h, v, 'p_robin'), v).toEqual([]);
    expect((await as(h, 'gR').get('/api/guest')).json().questions).toEqual([]);
    // the morning batch does not tell it again
    setNow(BATCH);
    h.built.morning(new Date());
    await h.built.pusher.idle();
    expect(h.db.select().from(t.notice).where(and(eq(t.notice.kind, 'question'), eq(t.notice.subjectId, q))).all()).toHaveLength(1);
  });

  it('answered for its asker only: Quinn reads it and is told; nobody else; opened later to everyone giving, they read it and are told', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin', { named: true });
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool, please', to: 'asker' }));
    expect(await toldOf(h, q)).toEqual(['p_quinn']);
    expect(await questionsOn(h, 'quinn', 'p_robin')).toEqual([expect.objectContaining({ id: q, state: 'answered', answer: 'Wool, please', to: 'asker', mine: true, from: null })]);
    for (const v of ['alex', 'sam', 'uma'] as const) expect(await questionsOn(h, v, 'p_robin'), v).toEqual([]);
    expect((await as(h, 'gR').get('/api/guest')).json().questions).toEqual([]);
    const notice = (await as(h, 'quinn').get('/api/notices')).json().notices.find((n: { kind: string }) => n.kind === 'answer_posted');
    expect(notice).toMatchObject({ question: q, person: { id: 'p_robin' } });

    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { to: 'givers' }));
    expect(await toldOf(h, q)).toEqual(['p_alex', 'p_gone', 'p_quinn', 'p_sam', 'p_uma']);
    for (const v of ['alex', 'sam', 'uma'] as const) {
      // never read before by them, so not "Changed" for them (5.6 review)
      expect(await questionsOn(h, v, 'p_robin'), v).toEqual([expect.objectContaining({ id: q, answer: 'Wool, please', to: 'givers', named: true, from: null, edited: false })]);
    }
    expect((await as(h, 'gR').get('/api/guest')).json().questions).toEqual([expect.objectContaining({ id: q, answer: 'Wool, please', from: null })]);
  });

  it('a kid\'s: her parent reads the asker\'s name and answers; an admin who does not answer for her does not read the name', async () => {
    const h = await home();
    const q = await askIn(h, 'robin', 'p_mia', { named: true });
    expect((await as(h, 'sam').get('/api/home')).json().questions).toEqual([expect.objectContaining({ id: q, named: true, from: { id: 'p_robin', name: 'Robin' } })]);
    expect(await questionsOn(h, 'sam', 'p_mia')).toEqual([expect.objectContaining({ id: q, from: { id: 'p_robin', name: 'Robin' } })]);
    expect(await questionsOn(h, 'alex', 'p_mia')).toEqual([]);
    await ok(as(h, 'sam').send('POST', `/api/questions/${q}/answer`, { text: 'Red', to: 'givers' }));
    expect(await questionsOn(h, 'alex', 'p_mia')).toEqual([expect.objectContaining({ id: q, answer: 'Red', from: null, mayEdit: true })]);
    expect((await as(h, 'mia').get('/api/home')).json().questions).toEqual([]);
    expect(await toldOf(h, q)).toEqual(['p_alex', 'p_gone', 'p_quinn', 'p_robin', 'p_uma']);
  });

  it('whoever answers for the person is told they choose whom it is for, also once its asker left; an admin is not (`choosesTo`, 5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'robin', 'p_mia', { named: true });
    await ok(as(h, 'sam').send('POST', `/api/questions/${q}/answer`, { text: 'Red', to: 'givers' }));
    expect(await questionsOn(h, 'sam', 'p_mia')).toEqual([expect.objectContaining({ id: q, from: { id: 'p_robin', name: 'Robin' }, mayEdit: true, choosesTo: true })]);
    expect(await questionsOn(h, 'alex', 'p_mia')).toEqual([expect.objectContaining({ id: q, mayEdit: true })]);
    expect(await questionsOn(h, 'alex', 'p_mia')).toEqual([expect.not.objectContaining({ choosesTo: true })]);
    await ok(as(h, 'alex').send('DELETE', '/api/people/p_robin'));
    expect(await questionsOn(h, 'sam', 'p_mia')).toEqual([expect.objectContaining({ id: q, named: true, from: null, mayEdit: true, choosesTo: true })]);
    // an anonymous answer has no `to` to choose
    const anon = await askIn(h, 'quinn', 'p_mia', { text: 'Which colour?' });
    setNow(BATCH);
    await ok(as(h, 'sam').send('POST', `/api/questions/${anon}/answer`, { text: 'Green' }));
    expect((await questionsOn(h, 'sam', 'p_mia'))!.find((x) => x.id === anon)).not.toHaveProperty('choosesTo');
  });

  it('who asked a named question is sent to nobody but those who answer for its person', async () => {
    const [a, b] = [await home(), await home()];
    const qa = await askIn(a, 'quinn', 'p_robin', { named: true });
    const qb = await askIn(b, 'uma', 'p_robin', { named: true });
    b.db.update(t.question).set({ id: qa }).where(eq(t.question.id, qb)).run();
    const viewers = ALL.filter((v) => !['quinn', 'uma', 'robin'].includes(v));
    const same = async (stage: string) => {
      for (const v of viewers) expect(await reads(a, v), `${stage}: ${v}`).toEqual(await reads(b, v));
    };
    await same('asked');
    for (const h of [a, b]) await ok(as(h, 'robin').send('POST', `/api/questions/${qa}/answer`, { text: 'Wool, please', to: 'givers' }));
    await same('answered for everyone giving');
  }, 60_000);

  it('is not counted toward the person\'s limit of open questions, which only those everyone giving sees count toward (5.6 review)', async () => {
    const h = await home();
    await askIn(h, 'quinn', 'p_robin', { named: true });
    const at = new Date(T0.getTime() - 86_400_000).toISOString();
    h.db.insert(t.question).values(Array.from({ length: 29 }, (_, i) => ({
      id: `q_full_${i}`, personId: 'p_robin', askerId: null, askerGuestId: 'l_gR', text: `Question ${i}?`, askedAt: at, deliverAt: at, state: 'open' as const, kind: 'anonymous' as const,
    }))).run();
    expect(await questionsOn(h, 'sam', 'p_robin')).toHaveLength(29);
    // Sam sees 29 open questions, so his own may be the 30th: the hidden named one changes nothing
    await askIn(h, 'sam', 'p_robin', { text: 'The 30th?' });
    setNow(BATCH);
    h.built.morning(new Date());
    const r = await as(h, 'uma').send('POST', '/api/people/p_robin/questions', { text: 'One more?' });
    expect([r.statusCode, r.json().code]).toEqual([409, 'questions_waiting_many']);
  });

  it('refusals: a guest cannot sign; `to: asker` only on a named question; a named one reached them at once, so its asker cannot take it back', async () => {
    const h = await home();
    expect((await as(h, 'gR').send('POST', '/api/guest/questions', { text: 'x?', named: true })).statusCode).toBe(400);
    const anon = await askIn(h, 'quinn', 'p_robin');
    setNow(BATCH);
    const r = await as(h, 'robin').send('POST', `/api/questions/${anon}/answer`, { text: 'Wool', to: 'asker' });
    expect([r.statusCode, r.json().code]).toEqual([400, 'answer_to_named']);
    await ok(as(h, 'robin').send('POST', `/api/questions/${anon}/answer`, { text: 'Wool', to: 'givers' }));
    expect((await as(h, 'robin').send('PATCH', `/api/questions/${anon}/answer`, { to: 'asker' })).json().code).toBe('answer_to_named');
    const named = await askIn(h, 'uma', 'p_robin', { named: true });
    expect((await as(h, 'uma').send('DELETE', `/api/questions/${named}`)).json().code).toBe('question_reached');
    expect((await as(h, 'robin').send('PATCH', `/api/questions/${named}/answer`, { text: 'Red' })).json().code).toBe('no_answer_yet');
    expect((await as(h, 'robin').send('PATCH', `/api/questions/${named}/answer`, {})).statusCode).toBe(400);
    // an answer by default is for its asker only
    await ok(as(h, 'robin').send('POST', `/api/questions/${named}/answer`, { text: 'Red' }));
    expect(h.db.select({ to: t.question.answerTo }).from(t.question).where(eq(t.question.id, named)).get()).toEqual({ to: 'asker' });
  });
});

describe('answers told at once', () => {
  it.each([
    { askers: ['quinn', 'uma'] as Asker[], person: 'p_robin', answerer: 'robin' as Who, title: 'by one grown-up or another' },
    { askers: ['gR', 'quinn'] as Asker[], person: 'p_robin', answerer: 'robin' as Who, title: 'by a guest or a grown-up' },
    { askers: ['quinn', 'alex'] as Asker[], person: 'p_mia', answerer: 'sam' as Who, title: 'a kid\'s, by a grown-up or an admin' },
  ])('the people told about an answer are the same whoever asked ($title), at the next tick, not at the batch', async ({ askers, person, answerer }) => {
    const [a, b] = [await home(), await home()];
    const qa = await askIn(a, askers[0]!, person);
    const qb = await askIn(b, askers[1]!, person);
    setNow(BATCH);
    for (const [h, q] of [[a, qa], [b, qb]] as const) {
      h.built.morning(new Date());
      await h.built.pusher.idle();
      await ok(as(h, answerer).send('POST', `/api/questions/${q}/answer`, { text: 'Wool, please' }));
    }
    const [ta, tb] = [await toldOf(a, qa), await toldOf(b, qb)];
    expect(ta).toEqual(tb);
    // everyone giving to the person, the askers among them, but those who answer for the person, and no kid
    expect(ta).toEqual(['p_alex', 'p_gone', 'p_quinn', 'p_robin', 'p_sam', 'p_uma'].filter((p) => p !== `p_${answerer}` && p !== person));
  });

  it('a "rather not" still reaches only its asker, at the morning batch', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin');
    setNow(BATCH);
    h.built.morning(new Date());
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/decline`));
    expect(await toldOf(h, q)).toEqual([]);
    expect(h.db.select().from(t.notice).where(eq(t.notice.kind, 'answered')).all()).toEqual([]);
    setNow(new Date('2026-12-03T08:00:00.000Z'));
    h.built.morning(new Date());
    h.built.pusher.batch();
    expect(h.db.select({ personId: t.notice.personId }).from(t.notice).where(eq(t.notice.kind, 'answered')).all()).toEqual([{ personId: 'p_quinn' }]);
  });
});

describe('changing and deleting an answer', () => {
  it('its answerer and admins change it (audited); anyone else who reads it 403, a kid 404', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin');
    setNow(BATCH);
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool, please' }));
    expect((await as(h, 'robin').get('/api/home')).json().answers)
      .toEqual([{ id: q, text: 'Leather or wool gloves?', on: '2026-12-02', for: { id: 'p_robin', name: 'Robin' }, named: false, from: null, answer: 'Wool, please', wish: null, to: 'givers', edited: false }]);
    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { text: 'Merino wool' }));
    await ok(as(h, 'alex').send('PATCH', `/api/questions/${q}/answer`, { text: 'Merino wool, size M' }));
    expect((await as(h, 'sam').send('PATCH', `/api/questions/${q}/answer`, { text: 'x' })).statusCode).toBe(403);
    expect((await as(h, 'sam').send('DELETE', `/api/questions/${q}/answer`)).statusCode).toBe(403);
    expect((await as(h, 'mia').send('PATCH', `/api/questions/${q}/answer`, { text: 'x' })).statusCode).toBe(404);
    expect(await questionsOn(h, 'uma', 'p_robin')).toEqual([expect.objectContaining({ answer: 'Merino wool, size M', edited: true })]);
    expect(await questionsOn(h, 'uma', 'p_robin')).toEqual([expect.not.objectContaining({ mayEdit: true })]);
    const audit = h.db.select().from(t.audit).where(eq(t.audit.action, 'answer_edited')).all();
    expect(audit.map((x) => [x.actorId, x.subjectId])).toEqual([['p_robin', q], ['p_alex', q]]);
    // an edit is not news again
    expect(await toldOf(h, q)).toEqual(['p_alex', 'p_gone', 'p_quinn', 'p_sam', 'p_uma']);
    expect(h.db.select().from(t.notice).where(eq(t.notice.kind, 'answer_posted')).all()).toHaveLength(5);
  });

  it('a deleted answer is in no answer afterwards: the question is open again, its notices gone', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin');
    const named = await askIn(h, 'uma', 'p_robin', { named: true, text: 'Which shop?' });
    setNow(BATCH);
    const ADDRESS = 'Rue des Lilas 12, 1201 Reykjavík';
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: ADDRESS }));
    await ok(as(h, 'robin').send('POST', `/api/questions/${named}/answer`, { text: `${ADDRESS} too`, to: 'givers' }));
    await h.built.pusher.idle();
    expect((await as(h, 'uma').get('/api/notices')).body).toContain('answer_posted');
    await ok(as(h, 'robin').send('DELETE', `/api/questions/${q}/answer`));
    expect((await as(h, 'alex').send('DELETE', `/api/questions/${named}/answer`)).statusCode).toBe(204);
    for (const v of ALL) {
      const all = await reads(h, v);
      for (const [u, body] of Object.entries(all)) expect(body, `${v} ${u}`).not.toContain('Rue des Lilas');
      expect(all['/api/notices'] ?? '', v).not.toContain('answer_posted');
    }
    // Sam (not its asker) reads the anonymous one open again, and the named one not at all: it is for Robin to answer
    expect(await questionsOn(h, 'sam', 'p_robin')).toEqual([expect.objectContaining({ id: q, state: 'open', answer: null, to: null })]);
    expect((await as(h, 'robin').get('/api/home')).json().questions.map((x: { id: string }) => x.id).sort()).toEqual([q, named].sort());
    expect((await as(h, 'robin').get('/api/home')).json().answers).toEqual([]);
    expect(h.db.select({ a: t.audit.actorId }).from(t.audit).where(eq(t.audit.action, 'answer_removed')).all()).toEqual([{ a: 'p_robin' }, { a: 'p_alex' }]);
    // answered again, it is told again as any answer is (unread and pushed again: the next test)
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Ask Alex for the address' }));
    expect(await questionsOn(h, 'uma', 'p_robin')).toEqual(expect.arrayContaining([expect.objectContaining({ id: q, answer: 'Ask Alex for the address', edited: false })]));
  }, 60_000);

  it('an admin never rewrites, deletes or widens an answer given to a question they asked (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'alex', 'p_robin', { named: true });
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Rue des Lilas 12', to: 'asker' }));
    expect(await questionsOn(h, 'alex', 'p_robin')).toEqual([expect.not.objectContaining({ mayEdit: true })]);
    for (const [method, body] of [['PATCH', { to: 'givers' }], ['PATCH', { text: 'something Robin never said' }], ['DELETE', undefined]] as const) {
      const r = await as(h, 'alex').send(method, `/api/questions/${q}/answer`, body);
      expect([r.statusCode, r.json().code], `${method} ${JSON.stringify(body)}`).toEqual([403, 'answer_theirs']);
    }
    expect(h.db.select({ answer: t.question.answer, to: t.question.answerTo }).from(t.question).where(eq(t.question.id, q)).get())
      .toEqual({ answer: 'Rue des Lilas 12', to: 'asker' });
    for (const v of ['sam', 'uma'] as const) expect(await questionsOn(h, v, 'p_robin'), v).toEqual([]);
    expect(h.db.select().from(t.audit).where(eq(t.audit.action, 'answer_edited')).all()).toEqual([]);
    // the same for an anonymous one they asked: its answer is not theirs to rewrite
    const anon = await askIn(h, 'alex', 'p_robin', { text: 'Which colour?' });
    setNow(BATCH);
    await ok(as(h, 'robin').send('POST', `/api/questions/${anon}/answer`, { text: 'Green' }));
    expect((await as(h, 'alex').send('PATCH', `/api/questions/${anon}/answer`, { text: 'Purple' })).statusCode).toBe(403);
    // they may still remove the whole question (abuse), as before
    expect((await as(h, 'alex').send('DELETE', `/api/questions/${anon}`)).statusCode).toBe(204);
  });

  it('only whoever answers chooses whom a named answer is for: an admin changes its words, never its `to` (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin', { named: true });
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool', to: 'givers' }));
    expect(await questionsOn(h, 'alex', 'p_robin')).toEqual([expect.objectContaining({ id: q, mayEdit: true, from: null })]);
    const r = await as(h, 'alex').send('PATCH', `/api/questions/${q}/answer`, { to: 'asker' });
    expect([r.statusCode, r.json().code]).toEqual([403, 'answer_theirs']);
    expect((await as(h, 'alex').send('PATCH', `/api/questions/${q}/answer`, { text: 'Wool', to: 'givers' })).statusCode).toBe(403);
    await ok(as(h, 'alex').send('PATCH', `/api/questions/${q}/answer`, { text: 'Wool (moderated)' }));
    expect(h.db.select({ answer: t.question.answer, to: t.question.answerTo }).from(t.question).where(eq(t.question.id, q)).get())
      .toEqual({ answer: 'Wool (moderated)', to: 'givers' });
    // Robin, who answered, still may
    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { to: 'asker' }));
  });

  it('an answer deleted and given again the same day is news again: unread, and a push (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin');
    setNow(BATCH);
    h.built.morning(new Date());
    await h.built.pusher.idle();
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool' }));
    await h.built.pusher.idle();
    const before = h.pushes.get('p_sam') ?? 0;
    const posted = async () => (await as(h, 'sam').get('/api/notices')).json().notices.filter((n: { kind: string }) => n.kind === 'answer_posted');
    expect(await posted()).toEqual([expect.objectContaining({ question: q, read: false })]);
    await ok(as(h, 'sam').send('POST', '/api/notices/read'));
    expect(await posted()).toEqual([expect.objectContaining({ read: true })]);
    await ok(as(h, 'robin').send('DELETE', `/api/questions/${q}/answer`));
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Merino, size M' }));
    await h.built.pusher.idle();
    expect(await posted()).toEqual([expect.objectContaining({ question: q, read: false })]);
    expect(h.pushes.get('p_sam')).toBe(before + 1);
  });

  it('a patch that changes nothing writes nothing: no "Changed", no audit row (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin', { named: true });
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool', to: 'givers' }));
    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { text: ' Wool ', to: 'givers' }));
    expect((await as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, {})).statusCode).toBe(400);
    await ok(as(h, 'alex').send('PATCH', `/api/questions/${q}/answer`, { text: 'Wool' }));
    expect(await questionsOn(h, 'uma', 'p_robin')).toEqual([expect.objectContaining({ id: q, answer: 'Wool', edited: false })]);
    expect(h.db.select().from(t.audit).where(eq(t.audit.action, 'answer_edited')).all()).toEqual([]);
    // whom it is for changing is audited, but its words did not change
    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { to: 'asker' }));
    expect(h.db.select({ a: t.audit.actorId }).from(t.audit).where(eq(t.audit.action, 'answer_edited')).all()).toEqual([{ a: 'p_robin' }]);
    expect(await questionsOn(h, 'quinn', 'p_robin')).toEqual([expect.objectContaining({ id: q, edited: false })]);
  });

  it('a named answer opened to everyone giving on a later day is news for them, never again for its asker (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin', { named: true });
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool, please', to: 'asker' }));
    expect(await toldOf(h, q)).toEqual(['p_quinn']);
    const pushed = h.pushes.get('p_quinn') ?? 0;
    setNow(new Date('2026-12-03T10:00:00.000Z'));
    await ok(as(h, 'robin').send('PATCH', `/api/questions/${q}/answer`, { to: 'givers' }));
    expect(await toldOf(h, q)).toEqual(['p_alex', 'p_gone', 'p_quinn', 'p_sam', 'p_uma']);
    expect(h.db.select().from(t.notice).where(and(eq(t.notice.kind, 'answer_posted'), eq(t.notice.personId, 'p_quinn'))).all()).toHaveLength(1);
    expect(h.pushes.get('p_quinn') ?? 0).toBe(pushed);
    expect((await as(h, 'sam').get('/api/notices')).json().notices.filter((n: { kind: string }) => n.kind === 'answer_posted'))
      .toEqual([expect.objectContaining({ question: q, on: '2026-12-03', read: false })]);
  });

  it('an answer deleted and given again on a later day is one notice, not the old one beside the new (5.6 review)', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_robin');
    setNow(BATCH);
    h.built.morning(new Date());
    await h.built.pusher.idle();
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Wool' }));
    await h.built.pusher.idle();
    setNow(new Date('2026-12-03T10:00:00.000Z'));
    await ok(as(h, 'robin').send('DELETE', `/api/questions/${q}/answer`));
    await ok(as(h, 'robin').send('POST', `/api/questions/${q}/answer`, { text: 'Merino, size M' }));
    await h.built.pusher.idle();
    for (const v of ['sam', 'quinn'] as const) {
      expect((await as(h, v).get('/api/notices')).json().notices.filter((n: { kind: string }) => n.kind === 'answer_posted'), v)
        .toEqual([expect.objectContaining({ question: q, on: '2026-12-03' })]);
    }
  });

  it('an answer that is a wish: deleted, the wish stays on the list; its words are not changed', async () => {
    const h = await home();
    const q = await askIn(h, 'quinn', 'p_mia');
    setNow(BATCH);
    const w = (await ok(as(h, 'sam').send('POST', `/api/questions/${q}/wish`, { name: 'Blue mittens', celebrationId: null }))).json();
    expect((await as(h, 'sam').send('PATCH', `/api/questions/${q}/answer`, { text: 'x' })).json().code).toBe('answer_is_wish');
    await ok(as(h, 'sam').send('DELETE', `/api/questions/${q}/answer`));
    expect(h.db.select({ id: t.wish.id }).from(t.wish).where(eq(t.wish.id, w.id)).get()).toEqual({ id: w.id });
    expect(await questionsOn(h, 'uma', 'p_mia')).toEqual([expect.objectContaining({ state: 'open', wish: null })]);
  });
});
