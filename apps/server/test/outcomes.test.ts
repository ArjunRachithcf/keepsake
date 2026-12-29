// Suggestion outcomes, b (slice 5.1b, ADR 0019): nothing happens silently any more. Whoever suggested a wish hears of
// the no (`suggestion_declined`, with the word said with it) and of the yes that lists it (`suggestion_approved`), both
// at the morning batch only, so no phone lights up just after the tap; a no is told only once it is two minutes old,
// and not at all once brought back. A kid hears of a parent's yes or no to a wish that waited for one (`wish_approved`,
// `wish_declined`) at the next tick. The word may follow the no, from the one who said it. A listed wish its person or a
// keeper removes is kept for whoever has a gift on it, who hears of it at the batch (`claim_lost`); its person and
// keepers read the same whether or not anyone gave it. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { PEOPLE, as, makeHome, ok, pin, reads, setNow, type Home, type Who } from './m4';
import { sessionCookie } from './helpers';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const BATCH = new Date('2026-12-02T08:00:00.000Z');
const NEXT_BATCH = new Date('2026-12-03T08:00:00.000Z');
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

const KINDS = ['suggestion_declined', 'suggestion_approved', 'wish_declined', 'wish_approved', 'claim_lost', 'kid_did'];
type N = { kind: string; person: { id: string } | null; wish: { id: string; name: string } | null; by: { id: string } | null; word: string | null; did: string | null; read: boolean };
const notices = async (h: Home, who: Who) => {
  await h.built.pusher.idle();
  return ((await ok(as(h, who).get('/api/notices'))).json().notices as N[]).filter((n) => KINDS.includes(n.kind));
};
const kinds = async (h: Home, who: Who) => (await notices(h, who)).map((n) => n.kind);
const pushed = async (h: Home, who: Who) => { await h.built.pusher.idle(); return h.pushes.get(`p_${who}`) ?? 0; };
const at = (h: Home, when: Date) => { setNow(when); for (const p of PEOPLE) h.cookies[p] = sessionCookie(h.db, `p_${p}`); };
const morning = async (h: Home, when: Date) => { at(h, when); h.built.morning(when); await h.built.pusher.idle(); };
const decline = (h: Home, who: Who, wish: string, word?: string | null) => ok(as(h, who).send('POST', `/api/wishes/${wish}/decline`, word === undefined ? undefined : { word }));
const approve = (h: Home, who: Who, wish: string) => ok(as(h, who).send('POST', `/api/wishes/${wish}/approve`));
const restore = (h: Home, who: Who, wish: string) => ok(as(h, who).send('POST', `/api/wishes/${wish}/restore`));
const remove = (h: Home, who: Who, wish: string) => ok(as(h, who).send('DELETE', `/api/wishes/${wish}`));
const claim = (h: Home, who: Who, wish: string) => ok(as(h, who).send('PUT', `/api/wishes/${wish}/claim`, { quantity: 1 }));
const ALEX = { id: 'p_alex', name: 'Alex' };
const MIA = { id: 'p_mia', name: 'Mia' };
const SAM = { id: 'p_sam', name: 'Sam' };

describe('a no to a suggestion tells whoever suggested it, at the morning batch only', () => {
  it('Robin hears of Alex\'s no to the bread course, with the word, only at the batch; never who said no; nobody else', async () => {
    const h = await home();
    await decline(h, 'alex', 'w_sug_for_alex', 'I bake already');
    at(h, minutes(5));
    expect(await notices(h, 'robin')).toEqual([]);
    expect(await pushed(h, 'robin')).toBe(0);
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([expect.objectContaining({
      kind: 'suggestion_declined', person: ALEX, wish: { id: 'w_sug_for_alex', name: 'A bread course' }, by: null, word: 'I bake already', read: false,
    })]);
    for (const who of PEOPLE.filter((p) => p !== 'robin')) expect(await notices(h, who), who).toEqual([]);
  });

  it('brought back before the batch, or brought back after it, it tells nothing and the notice goes', async () => {
    const h = await home();
    await decline(h, 'alex', 'w_sug_for_alex');
    await restore(h, 'alex', 'w_sug_for_alex');
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([]);
    expect(h.db.select().from(t.notice).where(eq(t.notice.personId, 'p_robin')).all()).toEqual([]);
    // said no again, told at the next batch, then brought back: the notice points at nothing
    at(h, new Date(BATCH.getTime() + 3600_000));
    await decline(h, 'alex', 'w_sug_for_alex');
    await morning(h, NEXT_BATCH);
    expect(await kinds(h, 'robin')).toEqual(['suggestion_declined']);
    await restore(h, 'alex', 'w_sug_for_alex');
    expect(await notices(h, 'robin')).toEqual([]);
  });

  it('a no under two minutes old at the batch waits for the next one', async () => {
    const h = await home();
    at(h, new Date(BATCH.getTime() - 60_000));
    await decline(h, 'alex', 'w_sug_for_alex');
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([]);
    expect(h.db.select().from(t.pendingNotice).where(eq(t.pendingNotice.kind, 'suggestion_declined')).all()).toHaveLength(1);
    await morning(h, NEXT_BATCH);
    expect(await kinds(h, 'robin')).toEqual(['suggestion_declined']);
  });

  it('a kid\'s no alone: the parent hears at the next tick (kid_did), the suggester only at the batch', async () => {
    const h = await home();
    await decline(h, 'mia', 'w_sug_for_mia', 'Got one');
    at(h, minutes(5));
    expect(await kinds(h, 'sam')).toEqual(['kid_did']);
    expect(await notices(h, 'robin')).toEqual([]);
    expect(await pushed(h, 'robin')).toBe(0);
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([expect.objectContaining({ kind: 'suggestion_declined', person: MIA, by: null, word: 'Got one' })]);
    expect(await notices(h, 'mia')).toEqual([]);
  });

  it('a parent\'s no to a suggestion the kid never said yes to tells the suggester, never the kid', async () => {
    const h = await home();
    await decline(h, 'sam', 'w_sug_for_mia');
    await morning(h, BATCH);
    expect(await kinds(h, 'robin')).toEqual(['suggestion_declined']);
    expect(await notices(h, 'mia')).toEqual([]);
  });

  it('the word may follow the no, from whoever said it, and the notice reads it as it is now; nobody else may write it', async () => {
    const h = await home();
    await decline(h, 'alex', 'w_sug_for_alex');
    let said = (await ok(as(h, 'alex').get('/api/home'))).json().saidNo;
    expect(said).toEqual([expect.objectContaining({ id: 'w_sug_for_alex', word: null })]);
    await decline(h, 'alex', 'w_sug_for_alex', '  Not my thing ');
    said = (await ok(as(h, 'alex').get('/api/home'))).json().saidNo;
    expect(said).toEqual([expect.objectContaining({ id: 'w_sug_for_alex', word: 'Not my thing' })]);
    // still declined, by the same no: no second notice, no new time
    expect(h.db.select().from(t.audit).where(eq(t.audit.action, 'wish_said_no')).all()).toHaveLength(1);
    for (const who of ['sam', 'robin', 'mia'] as const) expect((await as(h, who).send('POST', '/api/wishes/w_sug_for_alex/decline', { word: 'x' })).statusCode, who).toBe(404);
    await morning(h, BATCH);
    expect((await notices(h, 'robin')).map((n) => n.word)).toEqual(['Not my thing']);
    await decline(h, 'alex', 'w_sug_for_alex', null);
    expect((await notices(h, 'robin')).map((n) => n.word)).toEqual([null]);
  });

  it('the word is read only by whoever said it on "Said no", never by the kid\'s other readers', async () => {
    const h = await home();
    await decline(h, 'mia', 'w_sug_for_mia', 'Got one');
    expect((await ok(as(h, 'mia').get('/api/home'))).json().saidNo).toEqual([expect.objectContaining({ word: 'Got one' })]);
    expect((await ok(as(h, 'sam').get('/api/home'))).json().saidNo).toEqual([expect.objectContaining({ word: null })]);
    expect((await ok(as(h, 'sam').get('/api/people/p_mia'))).json().saidNo).toEqual([expect.objectContaining({ word: null })]);
  });
});

describe('a yes that lists a suggestion tells whoever suggested it, at the morning batch only', () => {
  it('Robin hears that the bread course is on Alex\'s list at the batch, and can get it', async () => {
    const h = await home();
    await approve(h, 'alex', 'w_sug_for_alex');
    expect(await notices(h, 'robin')).toEqual([]);
    expect(await pushed(h, 'robin')).toBe(0);
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([expect.objectContaining({ kind: 'suggestion_approved', person: ALEX, wish: { id: 'w_sug_for_alex', name: 'A bread course' } })]);
    await claim(h, 'robin', 'w_sug_for_alex');
    expect(await kinds(h, 'robin')).toEqual(['suggestion_approved']);
    // once it is off the list (its person removed it, and nobody else has a gift on it), it points at nothing
    await remove(h, 'alex', 'w_sug_for_alex');
    expect(await kinds(h, 'robin')).toEqual([]);
  });

  it('a kid\'s yes lists nothing and tells nobody; the parent\'s yes then tells the suggester at the batch and the kid at the tick', async () => {
    const h = await home();
    await approve(h, 'mia', 'w_sug_for_mia');
    await morning(h, BATCH);
    for (const who of PEOPLE) expect(await notices(h, who), who).toEqual([]);
    at(h, new Date(BATCH.getTime() + 3600_000));
    await approve(h, 'sam', 'w_sug_for_mia');
    expect(await notices(h, 'mia')).toEqual([expect.objectContaining({ kind: 'wish_approved', person: MIA, wish: { id: 'w_sug_for_mia', name: 'A paint set' } })]);
    expect(await notices(h, 'robin')).toEqual([]);
    await morning(h, NEXT_BATCH);
    expect(await kinds(h, 'robin')).toEqual(['suggestion_approved']);
  });
});

describe('a kid hears of a parent\'s yes or no to a wish that waited for one, at the next tick', () => {
  it('yes: Mia is told, with a push, that the slime kit is on her list', async () => {
    const h = await home();
    await approve(h, 'sam', 'w_mia_slime');
    expect(await notices(h, 'mia')).toEqual([expect.objectContaining({ kind: 'wish_approved', wish: { id: 'w_mia_slime', name: 'Glitter slime kit' } })]);
    expect(await pushed(h, 'mia')).toBe(1);
    for (const who of PEOPLE.filter((p) => p !== 'mia')) expect(await notices(h, who), who).toEqual([]);
  });

  it('no: Leo is told who said no and the word, once it is two minutes old; an Undo before that tells him nothing', async () => {
    const h = await home();
    await decline(h, 'alex', 'w_leo_kite');
    await restore(h, 'alex', 'w_leo_kite');
    at(h, minutes(5));
    expect(await notices(h, 'leo')).toEqual([]);
    expect(await pushed(h, 'leo')).toBe(0);
    await decline(h, 'alex', 'w_leo_kite', 'Too windy here');
    at(h, minutes(6));
    expect(await notices(h, 'leo')).toEqual([]);
    at(h, minutes(8));
    expect(await notices(h, 'leo')).toEqual([expect.objectContaining({ kind: 'wish_declined', person: { id: 'p_leo', name: 'Leo' }, by: ALEX, word: 'Too windy here', wish: { id: 'w_leo_kite', name: 'A dragon kite' } })]);
    expect(await pushed(h, 'leo')).toBe(1);
    await restore(h, 'alex', 'w_leo_kite');
    expect(await notices(h, 'leo')).toEqual([]);
  });

  it('a kid\'s waiting wish a parent says no to tells no suggester: there is none', async () => {
    const h = await home();
    await decline(h, 'sam', 'w_mia_slime');
    await morning(h, BATCH);
    expect(await kinds(h, 'mia')).toEqual(['wish_declined']);
    for (const who of PEOPLE.filter((p) => p !== 'mia')) expect(await notices(h, who), who).toEqual([]);
  });
});

describe('a listed wish its person or a keeper removes is kept for its givers, who hear of it at the batch', () => {
  it('Robin\'s claim on Sam\'s cookbook: still seen and still his, told only at the batch; Sam reads nothing of it', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_sam_book');
    await remove(h, 'sam', 'w_sam_book');
    const page = (await ok(as(h, 'robin').get('/api/people/p_sam'))).json();
    expect(JSON.stringify(page)).toContain('w_sam_book');
    expect(await notices(h, 'robin')).toEqual([]);
    expect(await pushed(h, 'robin')).toBe(0);
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([expect.objectContaining({ kind: 'claim_lost', person: SAM, by: null, wish: { id: 'w_sam_book', name: 'A cookbook' } })]);
    expect(await notices(h, 'sam')).toEqual([]);
    expect((await ok(as(h, 'sam').get('/api/people/p_sam'))).json().removed).toBeUndefined();
    // nobody may put it back or claim it anew
    expect((await as(h, 'sam').send('POST', '/api/wishes/w_sam_book/restore')).statusCode).toBe(404);
    expect((await as(h, 'alex').send('PUT', '/api/wishes/w_sam_book/claim', { quantity: 1 })).statusCode).toBe(404);
    // released, it points at nothing, and the next batch purges it
    await ok(as(h, 'robin').send('DELETE', '/api/wishes/w_sam_book/claim'));
    expect(await notices(h, 'robin')).toEqual([]);
    await morning(h, NEXT_BATCH);
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, 'w_sam_book')).get()).toBeUndefined();
  });

  it('a wish nobody gives is gone at once, and its pending row tells nobody', async () => {
    const h = await home();
    await remove(h, 'sam', 'w_sam_book');
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, 'w_sam_book')).get()).toBeUndefined();
    await morning(h, BATCH);
    for (const who of PEOPLE) expect(await notices(h, who), who).toEqual([]);
  });

  it('a parent removing the kid\'s claimed wish: the giver is told who removed it, and the parent sees it under no "Removed by"', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_mia_bike');
    await remove(h, 'sam', 'w_mia_bike');
    await morning(h, BATCH);
    expect(await notices(h, 'robin')).toEqual([expect.objectContaining({ kind: 'claim_lost', person: MIA, by: SAM })]);
    expect((await ok(as(h, 'sam').get('/api/people/p_mia'))).json().removed).toBeUndefined();
    expect(await notices(h, 'sam')).toEqual([]);
  });

  it('whoever removed it is not told, though they gave it (a parent with a claim on their kid\'s wish)', async () => {
    const h = await home();
    await claim(h, 'sam', 'w_mia_bike');
    await remove(h, 'sam', 'w_mia_bike');
    await morning(h, BATCH);
    expect(await notices(h, 'sam')).toEqual([]);
  });
});

describe('the person and their keepers read the same whether or not anyone gave a wish they removed', () => {
  it('twin households, Robin\'s claim in one: every answer of everyone but Robin is byte-identical after Sam\'s removal and the batch', async () => {
    const [a, b] = [await home(), await home()];
    await claim(a, 'robin', 'w_sam_book');
    await remove(a, 'sam', 'w_sam_book');
    await remove(b, 'sam', 'w_sam_book');
    at(a, BATCH); at(b, BATCH);
    for (const who of PEOPLE.filter((p) => p !== 'robin')) expect(await reads(a, who), who).toEqual(await reads(b, who));
    expect(a.db.select().from(t.wish).where(and(eq(t.wish.id, 'w_sam_book'), eq(t.wish.state, 'removed'))).get()).toBeDefined();
    expect(b.db.select().from(t.wish).where(eq(t.wish.id, 'w_sam_book')).get()).toBeUndefined();
  });
});
