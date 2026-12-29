// Suggestion outcomes, c (slice 5.1c, ADR 0019): "I'll get it myself if it's a yes". A grown-up who suggests a wish may
// say they will get it themselves (`holdForMe`); the yes that lists it claims it for them in the same transaction, and
// the hold is never shown to the list's person, their keepers or a guest: their answers are the same whether or not a
// suggestion is held. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { GUESTS, PEOPLE, as, makeHome, ok, pin, reads, setNow, type Guest, type Home, type Who } from './m4';
import { sessionCookie } from './helpers';
import { joinPeople } from '../src/household/kept';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const BATCH = new Date('2026-12-02T08:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

const at = (h: Home, when: Date) => { setNow(when); for (const p of PEOPLE) h.cookies[p] = sessionCookie(h.db, `p_${p}`); };
type W = { id: string; state: string; holdForMe?: boolean; gift?: { mine: { state: string } | null; claims: { mine: boolean }[] } };
const suggest = async (h: Home, who: Who, personId: string, hold?: boolean) => {
  const r = await as(h, who).send('POST', '/api/wishes', { personId, name: 'A kite', celebrationId: null, ...(hold === undefined ? {} : { holdForMe: hold }) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as W;
};
const approve = (h: Home, who: Who, wish: string) => ok(as(h, who).send('POST', `/api/wishes/${wish}/approve`));
const decline = (h: Home, who: Who, wish: string) => ok(as(h, who).send('POST', `/api/wishes/${wish}/decline`));
const restore = (h: Home, who: Who, wish: string) => ok(as(h, who).send('POST', `/api/wishes/${wish}/restore`));
const claimsOn = (h: Home, wish: string) => h.db.select({ giverId: t.claim.giverId, quantity: t.claim.quantity, state: t.claim.state }).from(t.claim).where(eq(t.claim.wishId, wish)).all();
const holdOf = (h: Home, wish: string) => h.db.select({ holdFor: t.wish.holdFor }).from(t.wish).where(eq(t.wish.id, wish)).get()?.holdFor;
/** Every wish in an answer, wherever it sits. */
const wishesIn = (v: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] => {
  if (Array.isArray(v)) v.forEach((x) => wishesIn(x, out));
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('canApprove' in o && 'mostWanted' in o) out.push(o);
    Object.values(o).forEach((x) => wishesIn(x, out));
  }
  return out;
};

describe('the suggester says so, and only they read it', () => {
  it('Robin suggests a kite for Alex and will get it: Robin reads holdForMe; Alex never does; the yes claims it for Robin', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_alex', true);
    expect(w).toMatchObject({ state: 'suggested', holdForMe: true });
    expect(holdOf(h, w.id)).toBe('p_robin');
    // Alex's suggestion, on Alex's home, carries no holdForMe key at all
    const mine = wishesIn((await ok(as(h, 'alex').get('/api/home'))).json()).find((x) => x.id === w.id);
    expect(mine).toBeDefined();
    expect(mine).not.toHaveProperty('holdForMe');
    // the yes lists it, and Alex's answer to it is a wish without a gift or a hold
    const yes = (await approve(h, 'alex', w.id)).json();
    expect(yes.state).toBe('listed');
    expect(yes).not.toHaveProperty('holdForMe');
    expect(yes).not.toHaveProperty('gift');
    expect(claimsOn(h, w.id)).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
    expect(holdOf(h, w.id)).toBeNull();
    // Robin now reads it as theirs to give, with no hold left to read
    const robin = (await ok(as(h, 'robin').get('/api/people/p_alex'))).json();
    const kite = wishesIn(robin).find((x) => x.id === w.id) as W;
    expect(kite.gift?.mine?.state).toBe('claimed');
    expect(kite).not.toHaveProperty('holdForMe');
  });

  it('the yes is told at the batch as "and you\'re getting it"; without a hold it asks, as before', async () => {
    const h = await home();
    const held = await suggest(h, 'robin', 'p_alex', true);
    const plain = (await ok(as(h, 'quinn').send('POST', '/api/wishes', { personId: 'p_alex', name: 'A ball', celebrationId: null }))).json() as W;
    await approve(h, 'alex', held.id);
    await approve(h, 'alex', plain.id);
    at(h, BATCH); h.built.morning(BATCH); await h.built.pusher.idle();
    const told = async (who: Who) => ((await ok(as(h, who).get('/api/notices'))).json().notices as Record<string, unknown>[]).filter((n) => n.kind === 'suggestion_approved');
    expect(await told('robin')).toEqual([expect.objectContaining({ wish: { id: held.id, name: 'A kite' }, gettingIt: true })]);
    const quinn = await told('quinn');
    expect(quinn).toEqual([expect.objectContaining({ wish: { id: plain.id, name: 'A ball' } })]);
    expect(quinn[0]).not.toHaveProperty('gettingIt');
    // Quinn says "I'll get it" afterwards: the notice reads so too
    await ok(as(h, 'quinn').send('PUT', `/api/wishes/${plain.id}/claim`, { quantity: 1 }));
    expect((await told('quinn'))[0]).toMatchObject({ gettingIt: true });
  });

  it('a kid\'s yes keeps the hold while it waits; the parent\'s yes claims it; Mia never reads the hold', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_mia', true);
    const seen = async (who: Who) => wishesIn((await ok(as(h, who).get('/api/home'))).json()).concat(wishesIn((await ok(as(h, who).get('/api/people/p_mia'))).json())).filter((x) => x.id === w.id);
    for (const who of ['mia', 'sam'] as const) {
      const xs = await seen(who);
      expect(xs.length, who).toBeGreaterThan(0);
      for (const x of xs) expect(x, who).not.toHaveProperty('holdForMe');
    }
    await approve(h, 'mia', w.id);
    expect(h.db.select({ state: t.wish.state }).from(t.wish).where(eq(t.wish.id, w.id)).get()?.state).toBe('awaiting_parent');
    expect(claimsOn(h, w.id)).toEqual([]);
    expect(holdOf(h, w.id)).toBe('p_robin');
    for (const x of await seen('mia')) expect(x).not.toHaveProperty('holdForMe');
    await approve(h, 'sam', w.id);
    expect(claimsOn(h, w.id)).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
    for (const x of await seen('mia')) { expect(x).not.toHaveProperty('holdForMe'); expect(x).not.toHaveProperty('gift'); }
  });

  it('a no keeps the hold, so "Bring back" brings the whole suggestion back, and a later yes claims it', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_alex', true);
    await decline(h, 'alex', w.id);
    expect(holdOf(h, w.id)).toBe('p_robin');
    expect(claimsOn(h, w.id)).toEqual([]);
    await restore(h, 'alex', w.id);
    await approve(h, 'alex', w.id);
    expect(claimsOn(h, w.id)).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
  });

  it('the suggester changes their mind while it waits; nobody else may say it for them', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_alex');
    expect(w).not.toHaveProperty('holdForMe');
    expect((await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { holdForMe: true }))).json()).toMatchObject({ holdForMe: true });
    const off = (await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { holdForMe: false, name: 'A blue kite' }))).json();
    expect(off).toMatchObject({ name: 'A blue kite' });
    expect(off).not.toHaveProperty('holdForMe');
    expect(holdOf(h, w.id)).toBeNull();
    // the list's person (who decides on it) and anyone else
    const r = await as(h, 'alex').send('PATCH', `/api/wishes/${w.id}`, { holdForMe: true });
    expect([r.statusCode, r.json().code]).toEqual([403, 'wish_change_not_yours']);
    expect((await as(h, 'quinn').send('PATCH', `/api/wishes/${w.id}`, { holdForMe: true })).statusCode).toBe(404);
    await approve(h, 'alex', w.id);
    expect(claimsOn(h, w.id)).toEqual([]);
  });
});

describe('only a grown-up, only on a suggestion, never dropped without a word', () => {
  it('a kid\'s suggestion, one\'s own wish, a parent\'s wish for their kid: refused, and nothing is added', async () => {
    const h = await home();
    const before = h.db.select().from(t.wish).all().length;
    const tries: [Who, string, number, string][] = [
      ['mia', 'p_robin', 403, 'claims_grown_up'],
      ['alex', 'p_alex', 400, 'hold_for_suggestion'],
      ['sam', 'p_mia', 400, 'hold_for_suggestion'],
    ];
    for (const [who, personId, status, code] of tries) {
      const r = await as(h, who).send('POST', '/api/wishes', { personId, name: 'A kite', celebrationId: null, holdForMe: true });
      expect([r.statusCode, r.json().code], who).toEqual([status, code]);
    }
    expect(h.db.select().from(t.wish).all()).toHaveLength(before);
    expect((await as(h, 'robin').send('POST', '/api/wishes', { personId: 'p_alex', name: 'A kite', celebrationId: null, holdForMe: 'yes' })).statusCode).toBe(400);
  });

  it('on a listed wish or one waiting for a parent: 400, and the rest of the change is not made either', async () => {
    const h = await home();
    const r = await as(h, 'sam').send('PATCH', '/api/wishes/w_mia_bike', { holdForMe: true, name: 'A blue bike' });
    expect([r.statusCode, r.json().code]).toEqual([400, 'hold_for_suggestion']);
    expect(h.db.select({ name: t.wish.name }).from(t.wish).where(eq(t.wish.id, 'w_mia_bike')).get()?.name).toBe('A red bike');
    const w = await suggest(h, 'robin', 'p_mia', true);
    await approve(h, 'mia', w.id);
    // waiting for a parent, it is no longer Robin's to change
    expect((await as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { holdForMe: false })).statusCode).toBe(404);
    expect(holdOf(h, w.id)).toBe('p_robin');
  });
});

describe('a yes that cannot claim it for them lists it unclaimed', () => {
  it('Robin no longer shares a circle with Alex at the yes: listed, nobody claims it, the hold goes', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_alex', true);
    h.db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_robin')).run();
    await approve(h, 'alex', w.id);
    expect(claimsOn(h, w.id)).toEqual([]);
    expect(holdOf(h, w.id)).toBeNull();
  });

  it('a kid who grows up with a held suggestion waiting: listed and claimed for its suggester at once', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_mia', true);
    await approve(h, 'mia', w.id);
    await ok(as(h, 'alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    expect(h.db.select({ state: t.wish.state, holdFor: t.wish.holdFor }).from(t.wish).where(eq(t.wish.id, w.id)).get()).toEqual({ state: 'listed', holdFor: null });
    expect(claimsOn(h, w.id)).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
  });

  it('removing the suggester keeps the suggestion, held for nobody', async () => {
    const h = await home();
    const w = await suggest(h, 'quinn', 'p_alex', true);
    await ok(as(h, 'alex').send('DELETE', '/api/people/p_quinn'));
    expect(h.db.select({ state: t.wish.state, holdFor: t.wish.holdFor }).from(t.wish).where(and(eq(t.wish.id, w.id))).get()).toEqual({ state: 'suggested', holdFor: null });
  });
});

describe('a held wish never shows in the answers of its person, their keepers or a guest', () => {
  it('twin households, Robin\'s suggestion for Mia held in one: while it waits, everyone but Robin reads the same, guests too', async () => {
    const [a, b] = [await home(), await home()];
    await suggest(a, 'robin', 'p_mia', true);
    await suggest(b, 'robin', 'p_mia', false);
    // the ids differ (ulid): one id for both, so the answers can be compared byte for byte
    b.db.update(t.wish).set({ id: a.db.select({ id: t.wish.id }).from(t.wish).where(eq(t.wish.name, 'A kite')).get()!.id }).where(eq(t.wish.name, 'A kite')).run();
    for (const h of [a, b]) h.db.update(t.wish).set({ createdAt: T0.toISOString(), updatedAt: T0.toISOString() }).where(eq(t.wish.name, 'A kite')).run();
    for (const who of [...PEOPLE.filter((p) => p !== 'robin'), ...Object.keys(GUESTS) as Guest[]]) expect(await reads(a, who), who).toEqual(await reads(b, who));
  }, 60_000);

  it('twin households, Robin\'s suggestion for Alex held in one: after Alex\'s yes and the batch, Alex reads the same', async () => {
    const [a, b] = [await home(), await home()];
    const yes: string[] = [];
    for (const [h, hold] of [[a, true], [b, false]] as const) {
      const w = await suggest(h, 'robin', 'p_alex', hold);
      h.db.update(t.wish).set({ id: 'w_kite', createdAt: T0.toISOString(), updatedAt: T0.toISOString() }).where(eq(t.wish.id, w.id)).run();
      // the yes's own answer too (its time stamps aside, which the clock sets)
      yes.push((await approve(h, 'alex', 'w_kite')).body.replace(/"updatedAt":"[^"]*"/, ''));
      h.db.update(t.wish).set({ updatedAt: T0.toISOString(), decidedAt: T0.toISOString() }).where(eq(t.wish.id, 'w_kite')).run();
    }
    expect(yes[0]).toBe(yes[1]);
    at(a, BATCH); at(b, BATCH);
    expect(await reads(a, 'alex')).toEqual(await reads(b, 'alex'));
    expect(claimsOn(a, 'w_kite')).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
    expect(claimsOn(b, 'w_kite')).toEqual([]);
  }, 60_000);
});

describe('every way onto the list claims it, and a hold left elsewhere is never read (review of 5.1c)', () => {
  it('a held suggestion Mia removed while it waited, put back after she grew up: listed and claimed for Robin, no hold left', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_mia', true);
    await approve(h, 'mia', w.id);
    await ok(as(h, 'mia').send('DELETE', `/api/wishes/${w.id}`));
    await ok(as(h, 'alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    expect(holdOf(h, w.id)).toBe('p_robin');
    await restore(h, 'mia', w.id);
    expect(h.db.select({ state: t.wish.state, holdFor: t.wish.holdFor }).from(t.wish).where(eq(t.wish.id, w.id)).get()).toEqual({ state: 'listed', holdFor: null });
    expect(claimsOn(h, w.id)).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed' }]);
    const kite = wishesIn((await ok(as(h, 'robin').get('/api/people/p_mia'))).json()).find((x) => x.id === w.id) as W;
    expect(kite.gift?.mine?.state).toBe('claimed');
    expect(kite).not.toHaveProperty('holdForMe');
  });

  it('a hold left on a listed wish is not read as one, even by its holder', async () => {
    const h = await home();
    h.db.update(t.wish).set({ holdFor: 'p_robin' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    const bike = wishesIn((await ok(as(h, 'robin').get('/api/people/p_mia'))).json()).find((x) => x.id === 'w_mia_bike');
    expect(bike).toBeDefined();
    expect(bike).not.toHaveProperty('holdForMe');
  });

  it('a grown-up who is a kid now does not read their hold, which no yes would claim for them', async () => {
    const h = await home();
    const w = await suggest(h, 'robin', 'p_alex', true);
    h.db.update(t.person).set({ role: 'kid' }).where(eq(t.person.id, 'p_robin')).run();
    const xs = wishesIn((await ok(as(h, 'robin').get('/api/home'))).json()).concat(wishesIn((await ok(as(h, 'robin').get('/api/people/p_alex'))).json())).filter((x) => x.id === w.id);
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) expect(x).not.toHaveProperty('holdForMe');
    await approve(h, 'alex', w.id);
    expect(claimsOn(h, w.id)).toEqual([]);
    expect(holdOf(h, w.id)).toBeNull();
  });

  it('"the same person?": the account\'s holds move to the kept person, except on the kept person\'s own list; others\' stay', async () => {
    const h = await home();
    const at = '2026-11-01T10:00:00.000Z';
    h.db.insert(t.person).values([
      { id: 'p_kept', name: 'Ada', role: 'adult', kept: 1, createdAt: at },
      { id: 'p_acct', name: 'Ada', role: 'adult', joinCandidateOf: 'p_kept', createdAt: at },
    ]).run();
    const wish = (id: string, personId: string, addedBy: string, state: 'suggested' | 'declined', position: number) =>
      ({ id, personId, addedBy, holdFor: addedBy, name: 'A kite', state, position, createdAt: at, updatedAt: at, ...(state === 'declined' ? { declinedFrom: 'suggested' as const, decidedAt: at, decidedBy: personId } : {}) });
    h.db.insert(t.wish).values([
      wish('w_own_waiting', 'p_kept', 'p_acct', 'suggested', 1),
      wish('w_own_declined', 'p_kept', 'p_acct', 'declined', 2),
      wish('w_for_alex', 'p_alex', 'p_acct', 'suggested', 100),
      wish('w_by_robin', 'p_kept', 'p_robin', 'suggested', 3),
    ]).run();
    joinPeople(h.db, 'p_kept', 'p_acct');
    const rows = h.db.select({ id: t.wish.id, state: t.wish.state, holdFor: t.wish.holdFor }).from(t.wish)
      .where(eq(t.wish.name, 'A kite')).all().sort((x, y) => x.id.localeCompare(y.id));
    expect(rows).toEqual([
      { id: 'w_by_robin', state: 'suggested', holdFor: 'p_robin' },
      { id: 'w_for_alex', state: 'suggested', holdFor: 'p_kept' },
      { id: 'w_own_declined', state: 'declined', holdFor: null },
      { id: 'w_own_waiting', state: 'listed', holdFor: null },
    ]);
    expect(h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_own_waiting')).all()).toEqual([]);
  });
});
