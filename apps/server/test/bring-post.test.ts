// Bought, still giving, bring or post, did it arrive (slice 5.3, ADR 0019). A claim says how it reaches its person
// (`how`), read by givers only. After its day, a claim bought by then and brought is given on that day (`settleDue`, the
// first request of the next day finds it so, through the `REVEALED` cache); anything else is asked about once ("Still
// giving it?", `give_check` at the batch) and stays not given until its giver answers. A posted gift reaches its person
// only once someone marks it arrived (its giver, or a keeper of its person); "Not yet" asks again 7 days on, three
// times at most. The byte-for-byte answers of the person and kids with and without these gifts are in
// test/gifts.test.ts (the bring-or-post states of its matrix). Fictional names only.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refusal } from '../src/errors';
import { refreshRevealed } from '../src/gifts/gifts';
import { startGuestSession } from '../src/guests/guests';
import { GUEST_TOKEN, ORIGIN, household, sessionCookie, standalone, withM4 } from './helpers';

/** 09:00 UTC on a day (the household is on UTC): after the morning batch's hour. */
const at = (day: string) => new Date(`${day}T09:00:00.000Z`);
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: at('2026-12-10') }); });
afterAll(() => { vi.useRealTimers(); });

let db: Db;
let built: BuiltApp;
beforeEach(async () => { vi.setSystemTime(at('2026-12-10')); db = withM4(household()); built = await buildApp(standalone(), db); });
afterEach(async () => { await built.app.close(); });

const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const ok = async (p: ReturnType<typeof send>) => { const r = await p; expect(r.statusCode, r.body).toBeLessThan(300); return r; };
const get = async (who: string, url: string) => (await ok(send(who, 'GET', url))).json();
type Mine = { state: string; how: string | null; arrivedAt: string | null; ask: { kind: string; on: string } | null; giveOn: string | null };
type W = { id: string; gift?: { mine: Mine | null; claims: { how: string | null; arrived: boolean }[]; canSayArrived: boolean; given: boolean } };
const wishOf = async (who: string, person: string, wish: string): Promise<W | undefined> =>
  ((await get(who, `/people/${person}`)).wishes as W[]).find((w) => w.id === wish);
const mine = async (who: string, person: string, wish: string) => (await wishOf(who, person, wish))?.gift?.mine ?? null;
const claim = (who: string, wish: string, patch?: object) => ok(send(who, 'PUT', `/wishes/${wish}/claim`, { quantity: 1 }))
  .then(() => (patch ? ok(send(who, 'PATCH', `/wishes/${wish}/claim`, patch)) : undefined));
const row = (wish: string) => db.select().from(t.claim).where(eq(t.claim.wishId, wish)).get()!;
const thanked = async (who: string) => ((await get(who, '/home')).thanks as { wish: { id: string } }[]).map((x) => x.wish.id);
const notices = async (who: string) => ((await get(who, '/notices')).notices as { kind: string; wish: { id: string } | null; ask?: string; on: string }[]);
const checks = async (who: string) => (await notices(who)).filter((n) => n.kind === 'give_check');
/** The morning batch at 09:00 on `day` (the clock moved there first). */
const morning = (day: string) => { vi.setSystemTime(at(day)); built.morning(new Date()); };
/** Alex adds a wish for Christmas, so that each test has its own. */
const alexWish = async (name: string) => (await ok(send('p_alex', 'POST', '/wishes', { personId: 'p_alex', name, celebrationId: 'c_xmas' }))).json().id as string;

describe('how it goes', () => {
  it('is said by its giver, read by givers only, and refused to its person and kids before any gift is read', async () => {
    await claim('p_robin', 'w_sam_book', { how: 'post' });
    expect(await mine('p_robin', 'p_sam', 'w_sam_book')).toMatchObject({ how: 'post', arrivedAt: null, ask: null });
    expect((await wishOf('p_alex', 'p_sam', 'w_sam_book'))!.gift!.claims).toEqual([expect.objectContaining({ how: 'post', arrived: false })]);
    expect(row('w_sam_book')).toMatchObject({ how: 'post', boughtOn: null });
    for (const how of ['bring', 'someone', null]) {
      expect((await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { how }))).json().gift.mine.how).toBe(how);
    }
    for (const bad of [{ how: 'carry' }, { how: 1 }, { arrived: 'yes' }, { how: 'post', other: 1 }]) {
      expect((await send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', bad)).statusCode, JSON.stringify(bad)).toBe(400);
    }
    // Sam's own wish, Mia a kid: the same refusals as for any gift, whatever the claim says
    expect((await send('p_sam', 'PATCH', '/wishes/w_sam_book/claim', { how: 'post' })).json()).toEqual(refusal('own_wish_give'));
    expect((await send('p_mia', 'PATCH', '/wishes/w_sam_book/claim', { how: 'post' })).json()).toEqual(refusal('claims_grown_up'));
    expect((await send('p_alex', 'PATCH', '/wishes/w_sam_book/claim', { how: 'post' })).json()).toEqual(refusal('not_claimed'));
    // "It arrived" only for a posted one
    expect((await send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: true })).json()).toEqual(refusal('arrived_posted_only'));
    // its person reads the wish with no gift at all
    for (const url of ['/home', '/people/p_sam']) {
      expect(((await get('p_sam', url)).wishes as W[]).find((w) => w.id === 'w_sam_book'), url).not.toHaveProperty('gift');
    }
  });

  it('bought keeps the day it was bought, cleared when it is only claimed again', async () => {
    await claim('p_robin', 'w_sam_book', { state: 'bought' });
    expect(row('w_sam_book').boughtOn).toBe('2026-12-10');
    vi.setSystemTime(at('2026-12-12'));
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    expect(row('w_sam_book').boughtOn).toBe('2026-12-10');
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'claimed' }));
    expect(row('w_sam_book').boughtOn).toBeNull();
  });
});

describe('after the day', () => {
  it('a claim bought by then and brought is given on its day by the first request of the next day; anything else is asked, never given by itself', async () => {
    const scarf = await alexWish('A scarf');
    const gloves = await alexWish('Gloves');
    await claim('p_robin', 'w_sam_book', { state: 'bought', how: 'bring' });
    await claim('p_robin', 'w_alex_tent', { state: 'bought' }); // not said how
    await claim('p_robin', scarf); // only claimed
    await claim('p_sam', gloves, { state: 'bought', how: 'post' });
    vi.setSystemTime(at('2026-12-24'));
    for (const w of [scarf, 'w_alex_tent']) expect((await mine('p_robin', 'p_alex', w))!.ask).toBeNull();
    expect(row('w_sam_book').state).toBe('bought');
    // The day after: the first request of the day settles it (the cache of what is received is a day old), before
    // anyone writes anything.
    vi.setSystemTime(at('2026-12-25'));
    expect((await send('p_leo', 'GET', '/auth/session')).statusCode).toBe(200);
    expect(row('w_sam_book')).toMatchObject({ state: 'given', givenOn: '2026-12-24' });
    expect(await thanked('p_sam')).toContain('w_sam_book');
    for (const w of [scarf, 'w_alex_tent']) expect((await mine('p_robin', 'p_alex', w))!.ask).toEqual({ kind: 'still_giving', on: '2026-12-24' });
    expect((await mine('p_sam', 'p_alex', gloves))!.ask).toEqual({ kind: 'still_giving', on: '2026-12-24' });
    // Weeks on, still not given: nothing is given by guessing.
    vi.setSystemTime(at('2027-01-20'));
    expect([row('w_alex_tent').state, row(scarf).state, row(gloves).state]).toEqual(['bought', 'claimed', 'bought']);
    for (const w of [scarf, gloves, 'w_alex_tent']) expect(await thanked('p_alex')).not.toContain(w);
  });

  it('a brought claim whose day has not passed opens no write when what is received is rebuilt (review of 5.3)', async () => {
    await claim('p_robin', 'w_sam_book', { state: 'bought', how: 'bring' });
    const tx = vi.spyOn(db, 'transaction');
    try {
      refreshRevealed(db, '2026-12-24', 'UTC');
      expect(tx).not.toHaveBeenCalled();
      expect(row('w_sam_book').state).toBe('bought');
      refreshRevealed(db, '2026-12-25', 'UTC');
      expect(tx).toHaveBeenCalledTimes(1);
      expect(row('w_sam_book')).toMatchObject({ state: 'given', givenOn: '2026-12-24' });
    } finally { tx.mockRestore(); }
  });

  it('one bought after its day, though brought, is asked about', async () => {
    await claim('p_robin', 'w_sam_book', { how: 'bring' });
    vi.setSystemTime(at('2026-12-26'));
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    vi.setSystemTime(at('2026-12-28'));
    expect(row('w_sam_book').state).toBe('bought');
    expect(await mine('p_robin', 'p_sam', 'w_sam_book')).toMatchObject({ state: 'bought', ask: { kind: 'still_giving', on: '2026-12-24' } });
  });

  it('"Still giving it?" comes once at the batch, and goes with an answer: yes, given; a new day; not me after all', async () => {
    const scarf = await alexWish('A scarf');
    const lamp = await alexWish('A lamp');
    await claim('p_robin', 'w_alex_tent', { state: 'bought' });
    await claim('p_robin', scarf);
    await claim('p_robin', lamp);
    morning('2026-12-24');
    expect(await checks('p_robin')).toEqual([]);
    morning('2026-12-25');
    morning('2026-12-25');
    morning('2026-12-26');
    const told = await checks('p_robin');
    expect(told.map((n) => [n.wish!.id, n.ask, n.on]).sort()).toEqual([[lamp, 'still_giving', '2026-12-25'], [scarf, 'still_giving', '2026-12-25'], ['w_alex_tent', 'still_giving', '2026-12-25']].sort());
    // to nobody else; and Alex's own notices say nothing of it
    for (const who of ['p_alex', 'p_sam', 'p_mia']) expect(await checks(who)).toEqual([]);
    expect(JSON.stringify(await notices('p_alex'))).not.toContain('w_alex_tent');
    // Yes, given: today, for its day, so Alex has it from tomorrow
    await ok(send('p_robin', 'PATCH', '/wishes/w_alex_tent/claim', { state: 'given' }));
    expect(row('w_alex_tent')).toMatchObject({ state: 'given', givenOn: '2026-12-26', occasionOn: '2026-12-24' });
    expect(await thanked('p_alex')).not.toContain('w_alex_tent');
    // It's late: move the day
    await ok(send('p_robin', 'PATCH', `/wishes/${scarf}/claim`, { giveOn: '2026-12-30' }));
    // Not me after all
    await ok(send('p_robin', 'DELETE', `/wishes/${lamp}/claim`));
    expect(await checks('p_robin')).toEqual([]);
    expect((await mine('p_robin', 'p_alex', scarf))!.ask).toBeNull();
    // (the mug was given long before: household() has it received)
    morning('2026-12-27');
    expect((await thanked('p_alex')).sort()).toEqual(['w_alex_mug', 'w_alex_tent']);
    morning('2026-12-31');
    expect(row(scarf)).toMatchObject({ state: 'given', givenOn: '2026-12-30' });
    expect((await thanked('p_alex')).sort()).toEqual([scarf, 'w_alex_mug', 'w_alex_tent'].sort());
    expect(await checks('p_robin')).toEqual([]);
  });

  it('an any-time wish\'s day is its person\'s next celebration from the day it was claimed', async () => {
    const pen = (await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'A fountain pen', celebrationId: null }))).json().id as string;
    await claim('p_robin', pen, { state: 'bought', how: 'someone' });
    vi.setSystemTime(at('2026-12-24'));
    expect((await mine('p_robin', 'p_sam', pen))!.state).toBe('bought');
    vi.setSystemTime(at('2026-12-25'));
    expect(await thanked('p_sam')).toContain(pen);
    expect(row(pen)).toMatchObject({ state: 'given', givenOn: '2026-12-24' });
  });
});

describe('did it arrive?', () => {
  const posted = async () => {
    await claim('p_robin', 'w_sam_book', { how: 'post' });
    vi.setSystemTime(at('2026-12-20'));
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
  };

  it('a posted gift is in no answer of its person until it is marked arrived, and stays on its givers\' lists', async () => {
    await posted();
    vi.setSystemTime(at('2026-12-26'));
    expect(await thanked('p_sam')).toEqual([]);
    expect(((await get('p_sam', '/home')).wishes as { id: string }[]).map((w) => w.id)).toContain('w_sam_book');
    // its givers still list it (to say it arrived), given and not claimable
    const w = await wishOf('p_alex', 'p_sam', 'w_sam_book');
    expect(w!.gift).toMatchObject({ given: false, canSayArrived: false });
    expect(await mine('p_robin', 'p_sam', 'w_sam_book')).toMatchObject({ state: 'given', how: 'post', arrivedAt: null, ask: { kind: 'arrived', on: '2026-12-24' } });
    expect(((await get('p_robin', '/home')).giving as { wish: { id: string } }[]).map((x) => x.wish.id)).toContain('w_sam_book');
    // its giver cannot put their name on it yet, nor has its person anything to thank for
    expect((await send('p_robin', 'PUT', '/wishes/w_sam_book/named', { named: true })).json()).toEqual(refusal('thanks_after'));
    // Arrived: its person has it at once (its day has passed), and it leaves the givers' lists
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: true }));
    expect(await thanked('p_sam')).toEqual(['w_sam_book']);
    expect(await wishOf('p_alex', 'p_sam', 'w_sam_book')).toBeUndefined();
    expect(((await get('p_robin', '/home')).giving as { wish: { id: string } }[]).map((x) => x.wish.id)).not.toContain('w_sam_book');
    // and it stays theirs
    expect((await send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: false })).json()).toEqual(refusal('given_and_over'));
  });

  it('marked arrived before its day, it reaches its person the day after, as any gift; taken back while it has not', async () => {
    await posted();
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: true }));
    vi.setSystemTime(at('2026-12-24'));
    expect(await thanked('p_sam')).toEqual([]);
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: false }));
    expect(row('w_sam_book').arrivedAt).toBeNull();
    vi.setSystemTime(at('2026-12-25'));
    expect(await thanked('p_sam')).toEqual([]);
  });

  it('"Not yet" asks again 7 days later, three times at most, then rests; a late arrival still tells its person', async () => {
    await posted();
    morning('2026-12-25');
    expect((await checks('p_robin')).map((n) => [n.ask, n.on])).toEqual([['arrived', '2026-12-25']]);
    const notYet = () => ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: false }));
    let day = '2026-12-25';
    for (let i = 1; i <= 3; i++) {
      await notYet();
      expect(row('w_sam_book')).toMatchObject({ asks: i, askedOn: day });
      expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
      expect(await checks('p_robin')).toEqual([]);
      // a "Not yet" while nothing is asked counts nothing
      await notYet();
      expect(row('w_sam_book').asks).toBe(i);
      const next = new Date(Date.parse(`${day}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
      morning(new Date(Date.parse(`${next}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10));
      expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
      morning(next);
      day = next;
      if (i < 3) {
        expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toEqual({ kind: 'arrived', on: '2026-12-24' });
        expect((await checks('p_robin')).map((n) => n.on)).toEqual([next]);
      }
    }
    // Rests: never asked again, still on Robin's list to say it arrived
    morning('2027-03-01');
    expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
    expect(await checks('p_robin')).toEqual([]);
    expect(await thanked('p_sam')).toEqual([]);
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { arrived: true }));
    expect(await thanked('p_sam')).toEqual(['w_sam_book']);
    // its day is months back; the batch tells Sam on the day after it arrived
    morning('2027-03-02');
    expect((await notices('p_sam')).filter((n) => n.kind === 'say_thanks').map((n) => n.on)).toEqual(['2027-03-01']);
  });

  it('a keeper of a kid says what was posted to the kid arrived; nobody else may', async () => {
    db.update(t.celebration).set({ date: '2019-12-20' }).where(eq(t.celebration.id, 'c_mia')).run();
    db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await claim('p_robin', 'w_mia_bike', { how: 'post' });
    // Only claimed, it is not on its way: nothing for Sam to say arrived (review of 5.3: one parcel marked every claim)
    expect((await wishOf('p_sam', 'p_mia', 'w_mia_bike'))!.gift!.canSayArrived).toBe(false);
    expect((await send('p_sam', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('nothing_posted'));
    // Bought: Sam is Mia's parent, offered "It arrived" before it is marked given, as a parcel may come first
    await ok(send('p_robin', 'PATCH', '/wishes/w_mia_bike/claim', { state: 'bought' }));
    // Alex posts the second one, only claimed so far
    await claim('p_alex', 'w_mia_bike', { how: 'post' });
    expect((await wishOf('p_sam', 'p_mia', 'w_mia_bike'))!.gift!.canSayArrived).toBe(true);
    for (const who of ['p_robin', 'p_alex']) expect((await wishOf(who, 'p_mia', 'w_mia_bike'))!.gift!.canSayArrived, who).toBe(false);
    expect((await send('p_robin', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('arrived_keepers'));
    expect((await send('p_alex', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('arrived_keepers'));
    expect((await send('p_mia', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('own_wish_give'));
    expect((await send('p_leo', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('claims_grown_up'));
    vi.setSystemTime(at('2026-12-22'));
    const r = await ok(send('p_sam', 'PUT', '/wishes/w_mia_bike/arrived'));
    // Robin's, bought: given today for her day, arrived, so Mia has it from the day after; Alex's, only claimed, untouched
    const of = (giver: string) => db.select().from(t.claim).where(eq(t.claim.giverId, giver)).all().find((c) => c.wishId === 'w_mia_bike')!;
    expect(of('p_robin')).toMatchObject({ state: 'given', givenOn: '2026-12-22', occasionOn: '2026-12-20' });
    expect(of('p_robin').arrivedAt).not.toBeNull();
    expect(of('p_alex')).toMatchObject({ state: 'claimed', givenOn: null, arrivedAt: null });
    expect(r.json().gift.canSayArrived).toBe(false);
    expect((await send('p_sam', 'PUT', '/wishes/w_mia_bike/arrived')).json()).toEqual(refusal('nothing_posted'));
    expect(await thanked('p_mia')).toEqual([]);
    vi.setSystemTime(at('2026-12-23'));
    expect(await thanked('p_mia')).toEqual(['w_mia_bike']);
  });
});

// Review of 5.3: a gift marked given after its day counts for that day, not for its person's next celebration (a year
// off for an any-time wish, or for a yearly one more than 30 days late); its person has it from the next day, as any
// gift given late.
describe('marked given after its day', () => {
  const samPen = async () => (await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'A fountain pen', celebrationId: null }))).json().id as string;
  const thanks = async (who: string) => ((await get(who, '/home')).thanks as { wish: { id: string }; celebration: { id: string } | null }[]);

  it('"Yes, given" on an any-time wish: for its day, and its person has it the next day', async () => {
    const pen = await samPen();
    await claim('p_robin', pen);
    vi.setSystemTime(at('2026-12-26'));
    expect((await mine('p_robin', 'p_sam', pen))!.ask).toEqual({ kind: 'still_giving', on: '2026-12-24' });
    const r = await ok(send('p_robin', 'PATCH', `/wishes/${pen}/claim`, { state: 'given' }));
    expect(row(pen)).toMatchObject({ state: 'given', givenOn: '2026-12-26', occasionOn: '2026-12-24' });
    // its giver reads it as for Christmas, not for Sam's next celebration
    expect(r.json().gift.mine).toMatchObject({ state: 'given', celebrationId: 'c_xmas', forDate: '2026-12-24', over: false });
    expect(await thanked('p_sam')).not.toContain(pen);
    vi.setSystemTime(at('2026-12-27'));
    expect((await thanks('p_sam')).find((x) => x.wish.id === pen)).toMatchObject({ celebration: { id: 'c_xmas' } });
  });

  it('a posted any-time gift, bought, that its giver says arrived after its day', async () => {
    const pen = await samPen();
    await claim('p_robin', pen, { state: 'bought', how: 'post' });
    vi.setSystemTime(at('2026-12-27'));
    await ok(send('p_robin', 'PATCH', `/wishes/${pen}/claim`, { arrived: true }));
    expect(row(pen)).toMatchObject({ state: 'given', givenOn: '2026-12-27', occasionOn: '2026-12-24' });
    expect(row(pen).arrivedAt).not.toBeNull();
    vi.setSystemTime(at('2026-12-28'));
    expect(await thanked('p_sam')).toContain(pen);
  });

  it('a yearly wish whose parcel a parent says arrived more than 30 days late: for the day it was for', async () => {
    db.update(t.celebration).set({ date: '2019-12-20' }).where(eq(t.celebration.id, 'c_mia')).run();
    await claim('p_robin', 'w_mia_bike', { state: 'bought', how: 'post' });
    vi.setSystemTime(at('2027-02-05'));
    await ok(send('p_sam', 'PUT', '/wishes/w_mia_bike/arrived'));
    expect(row('w_mia_bike')).toMatchObject({ state: 'given', givenOn: '2027-02-05', occasionOn: '2026-12-20' });
    expect(await thanked('p_mia')).toEqual([]);
    morning('2027-02-06');
    expect((await thanks('p_mia')).map((x) => [x.wish.id, x.celebration?.id])).toEqual([['w_mia_bike', 'c_mia']]);
    // a late arrival is still news, on the day it arrived
    expect((await notices('p_sam')).filter((n) => n.kind === 'say_thanks').map((n) => n.on)).toEqual(['2027-02-05']);
  });

  it('a posted gift given late by "Yes, given" is asked about the next day, for the day it was for', async () => {
    await claim('p_robin', 'w_sam_book', { how: 'post' });
    vi.setSystemTime(at('2026-12-27'));
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    expect(row('w_sam_book')).toMatchObject({ givenOn: '2026-12-27', occasionOn: '2026-12-24' });
    expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
    vi.setSystemTime(at('2026-12-28'));
    expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toEqual({ kind: 'arrived', on: '2026-12-24' });
    expect(await thanked('p_sam')).toEqual([]);
  });

  it('one marked given before its day is given that day, as before', async () => {
    const pen = await samPen();
    await claim('p_robin', pen);
    vi.setSystemTime(at('2026-12-20'));
    await ok(send('p_robin', 'PATCH', `/wishes/${pen}/claim`, { state: 'given' }));
    expect(row(pen)).toMatchObject({ givenOn: '2026-12-20', occasionOn: '2026-12-24' });
    vi.setSystemTime(at('2026-12-24'));
    expect(await thanked('p_sam')).not.toContain(pen);
    vi.setSystemTime(at('2026-12-25'));
    expect(await thanked('p_sam')).toContain(pen);
  });
});

describe('an ask left unanswered', () => {
  it('is told once: not again once its notice is pruned, and still stands on the gift', async () => {
    await claim('p_robin', 'w_alex_tent', { state: 'bought' });
    morning('2026-12-26');
    expect((await checks('p_robin')).map((n) => n.on)).toEqual(['2026-12-26']);
    // 120 days on, the notice is pruned; the batches after it do not tell the same ask again
    morning('2027-04-25');
    morning('2027-04-26');
    morning('2027-04-27');
    morning('2027-05-30');
    expect(await checks('p_robin')).toEqual([]);
    expect((await mine('p_robin', 'p_alex', 'w_alex_tent'))!.ask).toEqual({ kind: 'still_giving', on: '2026-12-24' });
  });
});

describe('a guest', () => {
  it('says how, and that what they posted arrived, on their own claim only', async () => {
    const guest = { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUEST_TOKEN, '2026-12-10').device}`, 'x-keepsake-link': 'l_sam', origin: ORIGIN };
    const g = (method: 'GET' | 'PUT' | 'PATCH', url: string, payload?: object) => built.app.inject({ method, url: `/api/guest${url}`, payload, headers: guest });
    expect((await g('PUT', '/wishes/w_sam_book/claim', { quantity: 1 })).statusCode).toBe(200);
    const r = await g('PATCH', '/wishes/w_sam_book/claim', { how: 'post', state: 'given' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().gift.mine).toMatchObject({ how: 'post', arrivedAt: null, ask: null });
    expect(r.json().gift.claims).toEqual([expect.objectContaining({ how: 'post', arrived: false, mine: true })]);
    expect(r.json().gift.canSayArrived).toBe(false);
    vi.setSystemTime(at('2026-12-26'));
    const page = await g('GET', '');
    expect(page.statusCode, page.body).toBe(200);
    const book = (page.json().wishes as W[]).find((w) => w.id === 'w_sam_book');
    // `on`: the day it was posted for, not the day it was marked given (review of 5.3)
    expect(book!.gift!.mine).toMatchObject({ ask: { kind: 'arrived', on: '2026-12-24' } });
    expect(await thanked('p_sam')).toEqual([]);
    expect((await g('PATCH', '/wishes/w_sam_book/claim', { arrived: true })).statusCode).toBe(200);
    expect(await thanked('p_sam')).toEqual(['w_sam_book']);
  });

  it('reads nothing of how anyone else\'s gift goes: no "how", and a posted gift given is gone as a brought one is', async () => {
    const guest = { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUEST_TOKEN, '2026-12-10').device}`, 'x-keepsake-link': 'l_sam', origin: ORIGIN };
    const page = async () => {
      const r = await built.app.inject({ method: 'GET', url: '/api/guest', headers: guest });
      expect(r.statusCode, r.body).toBe(200);
      return r.json().wishes as W[];
    };
    const teapot = (await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_sam', name: 'A teapot', celebrationId: 'c_xmas' }))).json().id as string;
    await claim('p_robin', teapot, { how: 'post' });
    const seen = (await page()).find((w) => w.id === teapot);
    expect(seen!.gift).toMatchObject({ canSayArrived: false, given: false });
    expect(seen!.gift!.claims).toEqual([expect.objectContaining({ how: null, arrived: false, mine: false })]);
    // Robin posts it: the household's givers keep it listed until it arrives, the guest's page drops it at once
    await ok(send('p_robin', 'PATCH', `/wishes/${teapot}/claim`, { state: 'given' }));
    expect((await wishOf('p_alex', 'p_sam', teapot))!.gift!.given).toBe(false);
    expect((await page()).map((w) => w.id)).not.toContain(teapot);
    // the same as one brought
    await ok(send('p_robin', 'PATCH', `/wishes/${teapot}/claim`, { how: 'bring' }));
    expect((await page()).map((w) => w.id)).not.toContain(teapot);
  });
});

describe('the household\'s day', () => {
  /** The app again, for a household in `zone`, the clock at `iso`. */
  const inZone = async (zone: string, iso: string) => {
    vi.setSystemTime(new Date(iso));
    await built.app.close();
    built = await buildApp(standalone({ KEEPSAKE_TZ: zone }), db);
  };

  it('ahead of UTC: a claim made in the early hours after its day is for next year, not asked about at once', async () => {
    // 07:00 in Tokyo on 25 December is 22:00 UTC on the 24th
    await inZone('Asia/Tokyo', '2026-12-24T22:00:00.000Z');
    await claim('p_robin', 'w_sam_book', { how: 'bring' });
    expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
    // the morning batch (09:00 Tokyo) tells nobody
    vi.setSystemTime(new Date('2026-12-25T01:00:00.000Z'));
    built.morning(new Date());
    expect(await checks('p_robin')).toEqual([]);
    expect((await mine('p_robin', 'p_sam', 'w_sam_book'))!.ask).toBeNull();
  });

  it('behind UTC: a claim bought and brought on the evening of its day is given on that day', async () => {
    // 20:00 in New York on 24 December is 01:00 UTC on the 25th
    await inZone('America/New_York', '2026-12-25T01:00:00.000Z');
    await claim('p_robin', 'w_sam_book', { how: 'bring', state: 'bought' });
    expect(row('w_sam_book').boughtOn).toBe('2026-12-24');
    // 10:00 in New York on the 25th: the first request settles it
    vi.setSystemTime(new Date('2026-12-25T15:00:00.000Z'));
    expect((await send('p_leo', 'GET', '/auth/session')).statusCode).toBe(200);
    expect(row('w_sam_book')).toMatchObject({ state: 'given', givenOn: '2026-12-24' });
    expect(await thanked('p_sam')).toContain('w_sam_book');
  });
});
