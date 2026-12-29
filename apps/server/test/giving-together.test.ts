// Giving together (slice 5.4, ADR 0019). A claim's giver adds up to three grown-ups who see its person and the wish;
// each acts on the claim as its giver does (bought, given, the day, how), may step off, and is among its givers once
// its person has it, so all are thanked. Whoever may not give it with them is refused as someone who is not there.
// In a live draw the claim names its givers to each other and to nobody else, and nothing reads who drew whom. Its
// person's and a kid's answers are byte for byte a twin household's without the co-givers. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refusal } from '../src/errors';
import { startGuestSession } from '../src/guests/guests';
import { GUEST_TOKEN, ORIGIN, household, sessionCookie, standalone, withDraws, withM4 } from './helpers';

/** 09:00 UTC on a day (the household is on UTC). */
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-10') }); });
afterAll(() => { vi.useRealTimers(); });

const NOW = '2026-11-01T10:00:00.000Z';
/** The sample household, with three more grown-ups who see everyone (the one circle takes them as they come). */
const home = (): Db => {
  const db = withM4(household());
  for (const [id, name] of [['p_anne', 'Anne'], ['p_leon', 'Léo'], ['p_ada', 'Ada']] as const) db.insert(t.person).values({ id, name, role: 'adult', createdAt: NOW }).run();
  return db;
};

let db: Db;
let built: BuiltApp;
const open = async (d: Db) => { db = d; built = await buildApp(standalone(), db); };
beforeEach(async () => { vi.setSystemTime(at('2026-12-10')); await open(home()); });
afterEach(async () => { await built.app.close(); });

const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const ok = async (p: ReturnType<typeof send>) => { const r = await p; expect(r.statusCode, r.body).toBeLessThan(300); return r; };
const get = async (who: string, url: string) => (await ok(send(who, 'GET', url))).json();
type Ref = { id: string; name: string };
type Mine = { state: string; named: boolean; over: boolean; how: string | null; giveOn: string | null; coGiver: boolean; with: Ref[]; canAddWith: boolean; withTells: boolean;
  withShows: Ref[]; canAdd: { id: string; tells: boolean }[]; alsoWith: Ref | null };
type C = { giver: Ref | null; mine: boolean; acting: boolean; with: Ref[]; how: string | null; state: string };
type W = { id: string; gift?: { mine: Mine | null; claims: C[]; left: number } };
const wishOf = async (who: string, person: string, wish: string): Promise<W | undefined> =>
  ((await get(who, `/people/${person}`)).wishes as W[]).find((w) => w.id === wish);
const gift = async (who: string, wish = 'w_sam_book', person = 'p_sam') => (await wishOf(who, person, wish))?.gift;
const claim = (who: string, wish = 'w_sam_book') => ok(send(who, 'PUT', `/wishes/${wish}/claim`, { quantity: 1 }));
const add = (who: string, personId: string, wish = 'w_sam_book') => send(who, 'POST', `/wishes/${wish}/claim/with`, { personId });
const off = (who: string, personId: string, wish = 'w_sam_book') => send(who, 'DELETE', `/wishes/${wish}/claim/with/${personId}`);
/** A second later: who was added first decides who takes a claim over, and rows added in one moment tie. */
const later = () => vi.setSystemTime(new Date(Date.now() + 1000));
const claimRow = (wish = 'w_sam_book') => db.select().from(t.claim).where(eq(t.claim.wishId, wish)).get();
const withRows = () => db.select().from(t.claimWith).all();
const ANNE = { id: 'p_anne', name: 'Anne' };
const ROBIN = { id: 'p_robin', name: 'Robin' };
const LEON = { id: 'p_leon', name: 'Léo' };
const ALEX = { id: 'p_alex', name: 'Alex' };
/** Only these circles: each a kin circle of the people given. */
const circles = (...groups: string[][]) => {
  db.delete(t.circleMember).run();
  groups.forEach((people, i) => {
    db.insert(t.circle).values({ id: `ci_t${i}`, name: `Circle ${i}`, kind: 'kin', autoJoin: 0, createdAt: NOW }).run();
    db.insert(t.circleMember).values(people.map((personId) => ({ circleId: `ci_t${i}`, personId, steward: 0 }))).run();
  });
};

describe('who may give it with its giver', () => {
  it('its giver adds grown-ups who see its person and the wish, up to three; anyone else is refused as someone not there', async () => {
    await claim('p_robin');
    const added = await ok(add('p_robin', 'p_anne'));
    expect(added.json().gift.mine).toMatchObject({ coGiver: false, with: [ANNE], canAddWith: true, withTells: false });
    expect(added.json().gift.claims).toEqual([expect.objectContaining({ giver: ROBIN, mine: true, with: [ANNE] })]);
    // adding someone already on it changes nothing
    await ok(add('p_robin', 'p_anne'));
    expect(withRows()).toHaveLength(1);
    // the wish's person, a kid, someone not in the household: one answer, the 404 of someone who is not there
    for (const who of ['p_sam', 'p_mia', 'p_leo', 'p_nobody']) expect((await add('p_robin', who)).json(), who).toEqual(refusal('no_such_person'));
    expect((await add('p_robin', 'p_robin')).json()).toEqual(refusal('with_yourself'));
    // a co-giver does not choose who else gives it
    expect((await add('p_anne', 'p_leon')).json()).toEqual(refusal('with_giver_adds'));
    expect((await off('p_anne', 'p_robin')).json()).toEqual(refusal('with_giver_adds'));
    // someone without a claim on it has nothing to add anyone to; its person and a kid as for any gift
    expect((await add('p_alex', 'p_leon')).json()).toEqual(refusal('not_claimed'));
    expect((await add('p_sam', 'p_leon')).json()).toEqual(refusal('own_wish_give'));
    expect((await add('p_mia', 'p_leon')).json()).toEqual(refusal('claims_grown_up'));
    // three at most
    later();
    await ok(add('p_robin', 'p_leon'));
    later();
    expect((await ok(add('p_robin', 'p_ada'))).json().gift.mine).toMatchObject({ with: [ANNE, LEON, { id: 'p_ada', name: 'Ada' }], canAddWith: false });
    expect((await add('p_robin', 'p_alex')).json()).toEqual(refusal('with_three'));
    for (const bad of [{}, { personId: 1 }, { personId: 'p_alex', other: 1 }]) {
      expect((await send('p_robin', 'POST', '/wishes/w_sam_book/claim/with', bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it('a grown-up who shares a circle with the giver but not with its person is refused as someone not there', async () => {
    // Anne is only in a circle with Robin
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_anne')).run();
    db.insert(t.circle).values({ id: 'ci_robin', name: 'Robin and Anne', kind: 'kin', autoJoin: 0, createdAt: NOW }).run();
    db.insert(t.circleMember).values([{ circleId: 'ci_robin', personId: 'p_robin', steward: 0 }, { circleId: 'ci_robin', personId: 'p_anne', steward: 0 }]).run();
    await claim('p_robin');
    expect((await add('p_robin', 'p_anne')).json()).toEqual(refusal('no_such_person'));
    expect(withRows()).toEqual([]);
  });

  it('someone with a claim of their own on it may be added (a refusal would tell its giver), and acts on their own first', async () => {
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_robin');
    await claim('p_anne');
    await ok(add('p_robin', 'p_anne'));
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    const rows = db.select().from(t.claim).where(eq(t.claim.wishId, 'w_sam_book')).all();
    expect(rows.find((c) => c.giverId === 'p_anne')!.state).toBe('bought');
    expect(rows.find((c) => c.giverId === 'p_robin')!.state).toBe('claimed');
  });
});

describe('a co-giver acts on the claim as its giver does', () => {
  it('marks it bought or given, says the day and how; steps off; the claim stays its giver\'s', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    const mine = (await gift('p_anne'))!.mine!;
    expect(mine).toMatchObject({ state: 'claimed', coGiver: true, with: [ROBIN], canAddWith: false, withTells: false });
    expect((await gift('p_anne'))!.claims).toEqual([expect.objectContaining({ giver: ROBIN, mine: true, with: [ANNE] })]);
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { how: 'post', giveOn: '2026-12-20', state: 'bought' }));
    expect(claimRow()).toMatchObject({ giverId: 'p_robin', how: 'post', giveOn: '2026-12-20', state: 'bought' });
    expect((await gift('p_robin'))!.mine).toMatchObject({ state: 'bought', how: 'post', giveOn: '2026-12-20' });
    // a co-giver's "Not me after all" steps them off; the giver keeps it
    await ok(send('p_anne', 'DELETE', '/wishes/w_sam_book/claim'));
    expect(withRows()).toEqual([]);
    expect(claimRow()).toMatchObject({ giverId: 'p_robin', state: 'bought' });
    expect((await gift('p_anne'))!.mine).toBeNull();
    // and its giver takes someone off
    await ok(add('p_robin', 'p_leon'));
    await ok(off('p_robin', 'p_leon'));
    expect((await off('p_robin', 'p_leon')).json()).toEqual(refusal('not_with'));
  });

  it('its giver letting go passes it to the first co-giver, who keeps it as it was; so does its giver leaving the household', async () => {
    await claim('p_robin');
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought', how: 'bring' }));
    await ok(add('p_robin', 'p_anne'));
    later();
    await ok(add('p_robin', 'p_leon'));
    await ok(send('p_robin', 'DELETE', '/wishes/w_sam_book/claim'));
    expect(claimRow()).toMatchObject({ giverId: 'p_anne', state: 'bought', how: 'bring' });
    expect(withRows().map((x) => x.personId)).toEqual(['p_leon']);
    expect((await gift('p_anne'))!.mine).toMatchObject({ coGiver: false, with: [LEON], canAddWith: true });
    expect((await gift('p_robin'))!.mine).toBeNull();
    // Alex removes Anne from the household: Léo has it now
    await ok(send('p_alex', 'DELETE', '/people/p_anne'));
    expect(claimRow()).toMatchObject({ giverId: 'p_leon', state: 'bought' });
    expect(withRows()).toEqual([]);
    // with nobody left to pass it to, letting go of it ends it, as before
    await ok(send('p_leon', 'PATCH', '/wishes/w_sam_book/claim', { state: 'claimed' }));
    await ok(send('p_leon', 'DELETE', '/wishes/w_sam_book/claim'));
    expect(claimRow()).toBeUndefined();
  });

  it('a co-giver who leaves the household goes from it; the claim stays', async () => {
    await claim('p_robin');
    db.insert(t.person).values({ id: 'p_vic', name: 'Vic', role: 'adult', createdAt: NOW }).run();
    await ok(add('p_robin', 'p_vic'));
    await ok(send('p_alex', 'DELETE', '/people/p_vic'));
    expect(withRows()).toEqual([]);
    expect(claimRow()).toMatchObject({ giverId: 'p_robin' });
  });
});

describe('both are givers once its person has it', () => {
  const given = async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    vi.setSystemTime(at('2026-12-26'));
  };

  it('each puts their own name on it; the person reads both; a thank-you reaches both; each finds it among what they gave', async () => {
    await given();
    // gone from its givers' lists once given and over
    expect(await wishOf('p_anne', 'p_sam', 'w_sam_book')).toBeUndefined();
    const gave = async (who: string) => ((await get(who, '/home')).gave as { wish: { id: string }; named: boolean }[]).find((g) => g.wish.id === 'w_sam_book');
    expect(await gave('p_robin')).toMatchObject({ named: false });
    expect(await gave('p_anne')).toMatchObject({ named: false });
    await ok(send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: true }));
    expect(db.select().from(t.claimWith).get()!.named).toBe(1);
    expect(claimRow()!.named).toBe(0);
    expect(await gave('p_anne')).toMatchObject({ named: true });
    const from = async () => ((await get('p_sam', '/home')).thanks as { wish: { id: string }; from: Ref[] }[]).find((x) => x.wish.id === 'w_sam_book')!.from;
    expect(await from()).toEqual([ANNE]);
    await ok(send('p_robin', 'PUT', '/wishes/w_sam_book/named', { named: true }));
    expect((await from()).map((r) => r.id).sort()).toEqual(['p_anne', 'p_robin']);
    // a co-giver who steps off now would change the thank-you's givers: it stays as it is
    expect((await send('p_anne', 'DELETE', '/wishes/w_sam_book/claim')).json()).toEqual(refusal('received_stays'));
    expect((await add('p_robin', 'p_leon')).json()).toEqual(refusal('given_and_over'));
    // Sam thanks them: both are told, at the morning batch (a thank-you is a batch kind)
    await ok(send('p_sam', 'PUT', '/wishes/w_sam_book/thanks', { text: 'Thank you both' }));
    vi.setSystemTime(at('2026-12-27'));
    built.morning(new Date());
    await built.pusher.idle();
    for (const who of ['p_robin', 'p_anne']) {
      expect(((await get(who, '/notices')).notices as { kind: string }[]).map((n) => n.kind), who).toContain('thanked');
      expect(((await get(who, '/home')).thanked as { text: string }[]).map((x) => x.text), who).toContain('Thank you both');
    }
  });

  it('marking it not given and given again takes every name off it, the co-givers\' too', async () => {
    await given();
    await ok(send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: true }));
    vi.setSystemTime(at('2026-12-12'));
    db.update(t.claim).set({ revealedOn: null }).run();
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    expect(db.select().from(t.claimWith).get()!.named).toBe(0);
  });
});

describe('home, counts and the notice', () => {
  it('a co-giver finds it under "You\'re giving" and in their count, and is told at the next tick, while they give it', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    const giving = async (who: string) => ((await get(who, '/home')).giving as { wish: { id: string } }[]).map((x) => x.wish.id);
    expect(await giving('p_anne')).toContain('w_sam_book');
    expect(((await get('p_anne', '/family')).people as { personId: string; counts: unknown }[]).find((p) => p.personId === 'p_sam')!.counts).toMatchObject({ mine: 1 });
    await built.pusher.idle();
    type N = { kind: string; person: Ref | null; wish: Ref | null; by: Ref | null };
    const told = async (who: string) => ((await get(who, '/notices')).notices as N[]).filter((n) => n.kind === 'giving_with');
    expect(await told('p_anne')).toEqual([expect.objectContaining({ person: { id: 'p_sam', name: 'Sam' }, wish: { id: 'w_sam_book', name: expect.any(String) }, by: ROBIN })]);
    for (const who of ['p_robin', 'p_sam', 'p_alex', 'p_mia', 'p_leon']) expect(await told(who), who).toEqual([]);
    // stepped off, it points at nothing
    await ok(send('p_anne', 'DELETE', '/wishes/w_sam_book/claim'));
    expect(await told('p_anne')).toEqual([]);
    expect(await giving('p_anne')).not.toContain('w_sam_book');
  });

  it('a co-giver keeps seeing a wish taken off its list, as its giver does, and is told it left', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    await ok(send('p_sam', 'DELETE', '/wishes/w_sam_book'));
    expect(await wishOf('p_anne', 'p_sam', 'w_sam_book')).toBeDefined();
    vi.setSystemTime(at('2026-12-11'));
    built.morning(new Date());
    await built.pusher.idle();
    expect(((await get('p_anne', '/notices')).notices as { kind: string }[]).map((n) => n.kind)).toContain('claim_lost');
  });
});

describe('in a live draw (Q5)', () => {
  /** Christmas's draw is drawn: Alex, Sam, Robin, Mia and Ada are its people; nothing is sealed, so nothing reads pairs. */
  const live = async () => {
    await built.app.close();
    const d = withDraws(home());
    d.insert(t.drawParticipant).values({ id: 'dp_ada', drawId: 'd_xmas', kind: 'person', personId: 'p_ada', createdAt: NOW }).run();
    d.update(t.draw).set({ drawnAt: NOW }).where(eq(t.draw.id, 'd_xmas')).run();
    await open(d);
  };

  it('the giver is told adding names them; the claim names its givers to each other and to nobody else; partners stay unnamed', async () => {
    await live();
    await claim('p_robin');
    expect((await gift('p_robin'))!.mine).toMatchObject({ withTells: true });
    // Anne is in no draw: once added she reads Robin's name; the draw's other people read none, nor Alex once he is on it
    await ok(add('p_robin', 'p_anne'));
    expect((await gift('p_anne'))!.claims).toEqual([expect.objectContaining({ giver: ROBIN, mine: true, with: [ANNE] })]);
    // nor Anne's: "Someone and Anne" would name Anne's partner (review of 5.4, 1)
    expect((await gift('p_ada'))!.claims).toEqual([expect.objectContaining({ giver: null, mine: false, with: [], how: null })]);
    later();
    await ok(add('p_robin', 'p_alex'));
    expect((await gift('p_alex'))!.claims).toEqual([expect.objectContaining({ giver: ROBIN, mine: true, with: [ANNE, { id: 'p_alex', name: 'Alex' }] })]);
    // Alex is a draw person: his name on it is kept from the draw's others, as Robin's is
    expect((await gift('p_ada'))!.claims).toEqual([expect.objectContaining({ giver: null, mine: false, with: [] })]);
    expect((await gift('p_leon'))!.claims).toEqual([expect.objectContaining({ giver: null, with: [] })]);
    // a co-giver is never told adding names anyone: only its giver adds
    expect((await gift('p_anne'))!.mine).toMatchObject({ withTells: false, canAddWith: false });
    // after the reveal every name comes back
    const year = db.select().from(t.draw).get()!.year;
    db.update(t.draw).set({ year: year - 1, revealOn: '2026-12-09' }).where(eq(t.draw.id, 'd_xmas')).run();
    expect((await gift('p_ada'))!.claims).toEqual([expect.objectContaining({ giver: ROBIN, with: [ANNE, { id: 'p_alex', name: 'Alex' }] })]);
  });

  it('a claim by someone in no draw is not unnamed: adding someone tells nothing new', async () => {
    await live();
    await claim('p_anne');
    expect((await gift('p_anne'))!.mine).toMatchObject({ withTells: false, canAddWith: true });
    expect((await gift('p_ada'))!.claims).toEqual([expect.objectContaining({ giver: ANNE })]);
  });

  it('the answer to adding someone is the same whoever drew whom', async () => {
    const answers: unknown[] = [];
    for (const pairs of [['dp_robin', 'dp_sam'], ['dp_robin', 'dp_ada']]) {
      await live();
      db.insert(t.drawAssignment).values({ drawId: 'd_xmas', giverId: pairs[0]!, sealed: Buffer.from([1]), keyId: 'k' }).run();
      await claim('p_robin');
      const r = await add('p_robin', 'p_alex');
      answers.push([r.statusCode, (await gift('p_robin'))!.mine]);
    }
    expect(answers[0]).toEqual(answers[1]);
  });
});

describe('the surprise holds', () => {
  /** Every reading answer of its person and a kid, in a household with the claim and one with co-givers on it too. */
  const reads = async (withCo: boolean, drawn = false) => {
    await built.app.close();
    const d = home();
    if (drawn) {
      // Christmas's draw is drawn (Alex, Sam, Robin and Mia are its people): the plan's "with a live draw"
      withDraws(d);
      d.update(t.draw).set({ drawnAt: NOW }).where(eq(t.draw.id, 'd_xmas')).run();
    }
    await open(d);
    await claim('p_robin');
    await claim('p_robin', 'w_alex_tent');
    if (withCo) { await ok(add('p_robin', 'p_anne')); await ok(add('p_robin', 'p_leon', 'w_alex_tent')); await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' })); }
    else await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    await built.pusher.idle();
    const out: Record<string, unknown> = {};
    for (const who of ['p_sam', 'p_mia', 'p_alex']) {
      for (const url of ['/home', '/people/p_sam', '/people/p_alex', '/notices', '/family']) {
        // each reads their own list: on the other's, as a giver, the co-givers are theirs to read
        if ((who === 'p_alex' && url === '/people/p_sam') || (who === 'p_sam' && url === '/people/p_alex')) continue;
        out[`${who} ${url}`] = (await send(who, 'GET', url)).body.replace(/"(id|createdAt|updatedAt)":"[^"]*"/g, '');
      }
    }
    return out;
  };

  it('its person, a kid and the other wish\'s person read the same with or without co-givers', async () => {
    const plain = await reads(false);
    const together = await reads(true);
    for (const k of Object.keys(plain)) expect(together[k], k).toBe(plain[k]);
  });

  it('the same in a live draw', async () => {
    const plain = await reads(false, true);
    const together = await reads(true, true);
    expect(db.select().from(t.draw).where(eq(t.draw.id, 'd_xmas')).get()?.drawnAt).toBe(NOW);
    for (const k of Object.keys(plain)) expect(together[k], k).toBe(plain[k]);
  });

  it('a guest reads nobody giving with anyone', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    const device = startGuestSession(db, GUEST_TOKEN, '2026-12-10').device;
    const page = (await built.app.inject({ method: 'GET', url: '/api/guest', headers: { cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam', origin: ORIGIN } })).json();
    const g = page.wishes.find((w: { id: string }) => w.id === 'w_sam_book').gift;
    expect(g.claims).toEqual([expect.objectContaining({ giver: null, with: [], mine: false })]);
  });

  it('a kid and the person get the refusals of any gift, before any co-giver is read', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    for (const [who, code] of [['p_sam', 'own_wish_give'], ['p_mia', 'claims_grown_up']] as const) {
      expect((await off(who, 'p_anne')).json(), who).toEqual(refusal(code));
    }
    expect(db.select().from(t.claimWith).where(and(eq(t.claimWith.personId, 'p_anne'))).all()).toHaveLength(1);
  });
});

describe('review of 5.4', () => {
  /** Christmas's draw is drawn: Alex, Sam, Robin, Mia and Ada are its people; Anne and Léo are in no draw. */
  const live = async () => {
    await built.app.close();
    const d = withDraws(home());
    d.insert(t.drawParticipant).values({ id: 'dp_ada', drawId: 'd_xmas', kind: 'person', personId: 'p_ada', createdAt: NOW }).run();
    d.update(t.draw).set({ drawnAt: NOW }).where(eq(t.draw.id, 'd_xmas')).run();
    await open(d);
  };

  it('1: while its giver is unnamed, nobody else reads any co-giver on it, and it counts as one giver', async () => {
    await live();
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    for (const who of ['p_ada', 'p_leon', 'p_alex']) expect((await gift(who))!.claims, who).toEqual([expect.objectContaining({ giver: null, with: [] })]);
    // a giver in no draw is named, and a co-giver in no draw with them; one in the draw is left out
    await built.app.close();
    await live();
    await claim('p_anne');
    await ok(add('p_anne', 'p_leon'));
    later();
    await ok(add('p_anne', 'p_alex'));
    expect((await gift('p_ada'))!.claims).toEqual([expect.objectContaining({ giver: ANNE, with: [LEON] })]);
  });

  it('2: whom adding someone names to whom in a live draw is said first: a co-giver of the draw to the newcomer, a newcomer of the draw to the co-givers', async () => {
    await live();
    await claim('p_anne');
    let mine = (await gift('p_anne'))!.mine!;
    expect(mine).toMatchObject({ withTells: false, withShows: [] });
    // with nobody on it yet, adding Alex names him to nobody but Anne, who adds him
    expect(mine.canAdd.find((p) => p.id === 'p_alex')).toEqual({ id: 'p_alex', tells: false });
    await ok(add('p_anne', 'p_alex'));
    mine = (await gift('p_anne'))!.mine!;
    // adding anyone now names Alex to them; adding Ada, a draw person, names her to Alex too
    expect(mine.withShows).toEqual([ALEX]);
    expect(mine.canAdd.find((p) => p.id === 'p_leon')).toEqual({ id: 'p_leon', tells: false });
    expect(mine.canAdd.find((p) => p.id === 'p_ada')).toEqual({ id: 'p_ada', tells: true });
    later();
    await ok(add('p_anne', 'p_leon'));
    expect((await gift('p_leon'))!.mine).toMatchObject({ coGiver: true, with: [ANNE, ALEX] });
    // to a co-giver none of it is said: only its giver adds
    expect((await gift('p_alex'))!.mine).toMatchObject({ withTells: false, withShows: [], canAdd: [] });
    // after the reveal nothing is named that is not already
    const year = db.select().from(t.draw).get()!.year;
    db.update(t.draw).set({ year: year - 1, revealOn: '2026-12-09' }).where(eq(t.draw.id, 'd_xmas')).run();
    mine = (await gift('p_anne'))!.mine!;
    expect(mine.withShows).toEqual([]);
    expect(mine.canAdd.every((p) => !p.tells)).toBe(true);
  });

  it('3: co-givers see each other: nobody is added whom the giver or a co-giver does not see both ways, an admin giver too', async () => {
    // Robin is with Anne and Sam in one circle and with Léo and Sam in another; Anne and Léo share none
    circles(['p_robin', 'p_anne', 'p_sam'], ['p_robin', 'p_leon', 'p_sam'], ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo']);
    await claim('p_robin');
    expect((await gift('p_robin'))!.mine!.canAdd.map((p) => p.id).sort()).toEqual(['p_alex', 'p_anne', 'p_leon']);
    await ok(add('p_robin', 'p_anne'));
    // neither Léo nor Alex (an admin, whom Anne in no circle with him does not see) is offered now
    expect((await gift('p_robin'))!.mine!.canAdd).toEqual([]);
    expect((await add('p_robin', 'p_leon')).json()).toEqual(refusal('no_such_person'));
    expect(withRows().map((x) => x.personId)).toEqual(['p_anne']);
    // Alex, an admin, sees Anne; Anne, in no circle with him, does not see him: refused
    await built.app.close();
    await open(home());
    circles(['p_anne', 'p_sam'], ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo']);
    await claim('p_alex');
    expect((await gift('p_alex'))!.mine!.canAdd.map((p) => p.id)).not.toContain('p_anne');
    expect((await add('p_alex', 'p_anne')).json()).toEqual(refusal('no_such_person'));
  });

  it('4: someone with a claim of their own steps off the one they give with, which they are shown; their own stays', async () => {
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_robin');
    await claim('p_anne');
    await ok(add('p_robin', 'p_anne'));
    expect((await gift('p_anne'))!.mine).toMatchObject({ coGiver: false, alsoWith: ROBIN });
    expect((await gift('p_robin'))!.mine).toMatchObject({ alsoWith: null });
    expect((await off('p_anne', 'p_anne')).statusCode).toBe(204);
    expect(withRows()).toEqual([]);
    expect(db.select().from(t.claim).where(eq(t.claim.wishId, 'w_sam_book')).all().map((c) => c.giverId).sort()).toEqual(['p_anne', 'p_robin']);
    expect((await gift('p_anne'))!.mine).toMatchObject({ alsoWith: null });
    expect((await off('p_anne', 'p_anne')).json()).toEqual(refusal('not_with'));
  });

  it('5: the notice names who added them, also once the claim passed to someone else', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    later();
    await ok(add('p_robin', 'p_leon'));
    expect(withRows().map((x) => x.addedBy)).toEqual(['p_robin', 'p_robin']);
    await ok(send('p_robin', 'DELETE', '/wishes/w_sam_book/claim'));
    expect(claimRow()).toMatchObject({ giverId: 'p_anne' });
    await built.pusher.idle();
    const told = ((await get('p_leon', '/notices')).notices as { kind: string; by: Ref | null }[]).filter((n) => n.kind === 'giving_with');
    expect(told).toEqual([expect.objectContaining({ by: ROBIN })]);
  });

  it('6: whom the giver may add comes from the server: no kid, nobody kept, not its person, nobody who does not see its person', async () => {
    db.insert(t.person).values({ id: 'p_kept', name: 'Kim', role: 'adult', kept: 1, createdAt: NOW }).run();
    await claim('p_robin');
    const ids = (await gift('p_robin'))!.mine!.canAdd.map((p) => p.id);
    for (const no of ['p_robin', 'p_sam', 'p_mia', 'p_leo', 'p_kept']) expect(ids, no).not.toContain(no);
    expect(ids).toEqual(expect.arrayContaining(['p_alex', 'p_anne', 'p_leon', 'p_ada']));
    // everyone it offers may be added
    for (const id of ids.slice(0, 3)) { later(); await ok(add('p_robin', id)); }
    expect((await gift('p_robin'))!.mine).toMatchObject({ canAddWith: false, canAdd: [] });
  });
});

describe('review of 5.4 (g48)', () => {
  /** Christmas's draw is drawn: Alex, Sam, Robin, Mia and Ada are its people; Anne and Léo are in no draw. */
  const live = async () => {
    await built.app.close();
    const d = withDraws(home());
    d.insert(t.drawParticipant).values({ id: 'dp_ada', drawId: 'd_xmas', kind: 'person', personId: 'p_ada', createdAt: NOW }).run();
    d.update(t.draw).set({ drawnAt: NOW }).where(eq(t.draw.id, 'd_xmas')).run();
    await open(d);
  };
  const ADA = { id: 'p_ada', name: 'Ada' };

  it('1: with a claim of their own after the one they give with someone, their gift reads their own claim', async () => {
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_ada');
    await ok(add('p_ada', 'p_anne'));
    later();
    await claim('p_anne');
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    const g = (await gift('p_anne'))!;
    // both are marked mine, the shared one first: the one the routes act on is marked so (`acting`, review of 5.4 g48b, 1)
    expect(g.claims.map((c) => [c.giver?.id, c.mine, c.acting, c.state])).toEqual([['p_ada', true, false, 'claimed'], ['p_anne', true, true, 'bought']]);
    expect(g.mine).toMatchObject({ state: 'bought', coGiver: false, alsoWith: ADA });
  });

  it('3: added to two claims, one acts on, reads and steps off the one added to first, whichever was claimed first', async () => {
    db.update(t.wish).set({ quantity: 3 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_leon');
    later();
    await claim('p_robin');
    later();
    await ok(add('p_robin', 'p_anne'));
    later();
    await ok(add('p_leon', 'p_anne'));
    expect((await gift('p_anne'))!.mine).toMatchObject({ coGiver: true, with: [ROBIN], alsoWith: LEON });
    // Léo's comes first in `claims`; the one she acts on is marked (review of 5.4 g48b, 1), for her alone
    const acting = async (who: string) => (await gift(who))!.claims.map((c) => [c.giver?.id, c.mine, c.acting]);
    expect(await acting('p_anne')).toEqual([['p_leon', true, false], ['p_robin', true, true]]);
    expect(await acting('p_robin')).toEqual([['p_leon', false, false], ['p_robin', true, true]]);
    expect(await acting('p_ada')).toEqual([['p_leon', false, false], ['p_robin', false, false]]);
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    const state = () => Object.fromEntries(db.select().from(t.claim).where(eq(t.claim.wishId, 'w_sam_book')).all().map((c) => [c.giverId, c.state]));
    expect(state()).toEqual({ p_leon: 'claimed', p_robin: 'bought' });
    expect((await gift('p_anne'))!.mine).toMatchObject({ state: 'bought', with: [ROBIN] });
    // stepping off leaves Robin's; Léo's is the one left
    expect((await off('p_anne', 'p_anne')).statusCode).toBe(204);
    const left = withRows();
    expect(left.map((x) => [db.select().from(t.claim).where(eq(t.claim.id, x.claimId)).get()!.giverId, x.personId])).toEqual([['p_leon', 'p_anne']]);
    expect((await gift('p_anne'))!.mine).toMatchObject({ coGiver: true, state: 'claimed', with: [LEON], alsoWith: null });
  });

  /** Whether `who` finds the wish among what they gave, and named. */
  const gaveNamed = async (who: string) => ((await get(who, '/home')).gave as { wish: { id: string }; named: boolean }[]).find((g) => g.wish.id === 'w_sam_book')?.named;
  const thankedFrom = async () => ((await get('p_sam', '/home')).thanks as { wish: { id: string }; from: Ref[] }[]).find((x) => x.wish.id === 'w_sam_book')?.from.map((r) => r.id).sort();
  const namedOn = (giverId: string) => {
    const c = db.select().from(t.claim).where(and(eq(t.claim.wishId, 'w_sam_book'), eq(t.claim.giverId, giverId))).get()!;
    return db.select().from(t.claimWith).where(and(eq(t.claimWith.claimId, c.id), eq(t.claimWith.personId, 'p_anne'))).get()?.named ?? c.named;
  };

  it('4: a co-giver puts their name on a shared claim that is over while their own is still to give', async () => {
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    later();
    await claim('p_anne');
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    vi.setSystemTime(at('2026-12-26'));
    expect(await gaveNamed('p_anne')).toBe(false);
    await ok(send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: true }));
    expect(await gaveNamed('p_anne')).toBe(true);
    expect(await thankedFrom()).toEqual(['p_anne']);
    // her own claim, not given, keeps no name; the shared one carries hers, not Robin's
    expect(db.select().from(t.claim).where(eq(t.claim.giverId, 'p_anne')).get()!.named).toBe(0);
    expect(claimRow()!.named).toBe(0);
    await ok(send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: false }));
    expect(await gaveNamed('p_anne')).toBe(false);
    expect(await thankedFrom()).toEqual([]);
  });

  it('4: added to two claims, a co-giver puts their name on the one that is over, though the first they were added to is not', async () => {
    db.update(t.wish).set({ quantity: 3 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_leon');
    later();
    await claim('p_robin');
    later();
    await ok(add('p_robin', 'p_anne'));
    later();
    await ok(add('p_leon', 'p_anne'));
    await ok(send('p_leon', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    vi.setSystemTime(at('2026-12-26'));
    expect(await gaveNamed('p_anne')).toBe(false);
    await ok(send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: true }));
    expect([namedOn('p_leon'), namedOn('p_robin')]).toEqual([1, 0]);
    expect(await gaveNamed('p_anne')).toBe(true);
    expect(await thankedFrom()).toEqual(['p_anne']);
  });

  it('4: nothing of theirs over is still refused', async () => {
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_sam_book')).run();
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    later();
    await claim('p_anne');
    vi.setSystemTime(at('2026-12-26'));
    expect((await send('p_anne', 'PUT', '/wishes/w_sam_book/named', { named: true })).json()).toEqual(refusal('thanks_after'));
  });

  /** Each event of a calendar file as "name start". */
  const events = (ics: string) => ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).map((e) => `${/SUMMARY:(.*)\r/.exec(e)![1]} ${/DTSTART[^:]*:(.*)\r/.exec(e)![1]}`);
  const feed = async (who: string) => {
    const r = await send(who, 'POST', '/calendar', { celebrations: false, birthdays: false, giftDays: true });
    expect(r.statusCode, r.body).toBe(201);
    const path = (r.json().url as string).replace(`${ORIGIN}/api`, '');
    return async () => events((await built.app.inject({ method: 'GET', url: `/api${path}` })).body);
  };

  it('2: a co-giver\'s calendar link has the claim\'s gift day, until they step off; nobody else\'s does', async () => {
    await claim('p_robin');
    await ok(add('p_robin', 'p_anne'));
    await ok(send('p_anne', 'PATCH', '/wishes/w_sam_book/claim', { giveOn: '2026-12-20' }));
    const anne = await feed('p_anne');
    const leon = await feed('p_leon');
    const robin = await feed('p_robin');
    expect(await anne()).toEqual(['Gift day 20261220']);
    expect(await robin()).toEqual(['Gift day 20261220']);
    expect(await leon()).toEqual([]);
    expect((await off('p_anne', 'p_anne')).statusCode).toBe(204);
    expect(await anne()).toEqual([]);
  });

  it('2: a drawn draw no longer changes once someone of it gives a claim with its giver and marks it bought', async () => {
    await live();
    // drawn after the sample household's own gifts, and Sam opened theirs
    db.update(t.draw).set({ drawnAt: '2026-12-01T09:00:00.000Z' }).where(eq(t.draw.id, 'd_xmas')).run();
    db.update(t.drawParticipant).set({ openedAt: '2026-12-01T10:00:00.000Z' }).where(eq(t.drawParticipant.id, 'dp_sam')).run();
    const DRAW = '/celebrations/c_xmas/draw';
    const canRedraw = async () => (await get('p_alex', DRAW)).canRedraw as boolean;
    // Anne, in no draw, gives Sam's book with Ada, who is in it
    await claim('p_anne');
    await ok(add('p_anne', 'p_ada'));
    expect(await canRedraw()).toBe(true);
    await ok(send('p_ada', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    expect(await canRedraw()).toBe(false);
    expect((await send('p_alex', 'DELETE', DRAW)).json()).toEqual(refusal('draw_gift_bought'));
    // once Ada steps off, it is Anne's alone, and Anne is in no draw
    expect((await off('p_ada', 'p_ada')).statusCode).toBe(204);
    expect(await canRedraw()).toBe(true);
  });

  it('2: an account is not joined with a kept person while it gives one of their wishes with its giver', async () => {
    db.insert(t.person).values({ id: 'p_kept', name: 'Kim', role: 'adult', kept: 1, createdAt: NOW }).run();
    db.insert(t.wish).values({ id: 'w_kim_scarf', personId: 'p_kept', name: 'A scarf', state: 'listed', position: 1, addedBy: 'p_alex', createdAt: NOW, updatedAt: NOW }).run();
    db.insert(t.claim).values({ id: 'cl_kim', wishId: 'w_kim_scarf', giverId: 'p_robin', quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW }).run();
    db.insert(t.claimWith).values({ id: 'cw_kim', claimId: 'cl_kim', personId: 'p_anne', addedAt: NOW, addedBy: 'p_robin' }).run();
    const join = () => send('p_alex', 'POST', '/people/p_kept/join', { accountId: 'p_anne' });
    expect((await join()).json()).toEqual(refusal('join_own_gift'));
    db.delete(t.claimWith).where(eq(t.claimWith.id, 'cw_kim')).run();
    expect((await join()).statusCode).toBe(204);
  });
});
