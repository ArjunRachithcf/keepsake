// Home for givers (slice 5.2, MD7, answer 8): what a giver reads of a list, "2 of 3 free". `GET /family` gives each
// person's next day and the counts of their page with that day chosen (that day's wishes and the any-time ones), what
// waits for the caller's yes, an ask to be one birthday and whom a birthday is one with; a celebration's lists carry
// their counts; home says what the caller is giving and what of others comes up; a kid's page shows first what waits
// for the parent's yes. Counts come from the wishes the caller sees and nothing else, never for the list's own person
// or a kid (the byte-for-byte answers of the person and kids with and without gifts, /family included, are in
// test/gifts.test.ts and test/draws.test.ts). Fictional names only.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { ORIGIN, household, sessionCookie, standalone, withDraws } from './helpers';

const NOW = new Date('2026-12-10T09:00:00.000Z');
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: NOW }); });
afterAll(() => { vi.useRealTimers(); });

let db: Db;
let built: BuiltApp;
const start = async (d: Db = household()) => { db = d; built = await buildApp(standalone(), db); };
beforeEach(async () => { await start(); });
afterEach(async () => { await built.app.close(); });

type Counts = { total: number; free: number; mine: number } | null;
type W = { id: string; name: string; personId: string; state: string; gift?: { left: number; mine: unknown } };
type Line = { personId: string; next: string | null; counts: Counts; wishes: number; waiting: number; together: boolean; joinedWith: string[] };
const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const get = async (who: string, url: string) => {
  const r = await send(who, 'GET', url);
  expect(r.statusCode, `${who} ${url}: ${r.body}`).toBe(200);
  return r.json();
};
const ok = async (p: ReturnType<typeof send>) => { const r = await p; expect(r.statusCode, r.body).toBeLessThan(300); return r; };
const family = async (who: string) => (await get(who, '/family')).people as Line[];
/** Counted here, apart from the server: the listed wishes, those with some left, those the reader gives. */
const counted = (ws: W[]): Counts => {
  const listed = ws.filter((w) => w.state === 'listed');
  return { total: listed.length, free: listed.filter((w) => w.gift!.left > 0).length, mine: listed.filter((w) => w.gift!.mine !== null).length };
};
const claim = (who: string, wish: string) => ok(send(who, 'PUT', `/wishes/${wish}/claim`, { quantity: 1 }));

describe('GET /family', () => {
  it('counts each person\'s page with their next day chosen, for the same viewer, whoever reads it', async () => {
    await claim('p_robin', 'w_sam_book');
    await ok(send('p_robin', 'PUT', '/wishes/w_sam_pan/group/share', { amountMinor: 1000 }));
    await ok(send('p_sam', 'POST', '/wishes', { personId: 'p_robin', name: 'A lamp', celebrationId: 'c_xmas' }));
    for (const who of ['p_alex', 'p_sam', 'p_robin', 'p_gone']) {
      const lines = await family(who);
      // everyone the viewer sees but themselves, in the household's order
      const all = (await get(who, '/household')).people.map((p: { id: string }) => p.id).filter((id: string) => id !== who);
      expect(lines.map((l) => l.personId), who).toEqual(all);
      for (const l of lines) {
        const page = await get(who, `/people/${l.personId}?for=${l.next ?? 'any'}`);
        expect(l.counts, `${who} on ${l.personId}`).toEqual(counted(page.wishes));
        expect(l.wishes, `${who} on ${l.personId}`).toBe(page.wishes.filter((w: W) => w.state === 'listed').length);
        // what waits for the viewer's yes is what the page shows first
        expect(l.waiting, `${who} on ${l.personId}`).toBe((page.toApprove ?? []).length);
      }
    }
    // Robin on Sam, next at Christmas: the cookbook (Robin's) and the pan (a group gift Robin chips in to), any time
    expect((await family('p_robin')).find((l) => l.personId === 'p_sam')).toEqual({ personId: 'p_sam', next: 'c_xmas', counts: { total: 2, free: 0, mine: 2 }, wishes: 2, waiting: 0, together: false, joinedWith: [] });
    // Alex on Mia, whose birthday (14 March) is months away: Christmas, which comes first, and nothing listed for it
    // (the slime still waits for a yes); her birthday's red bike waits for her birthday (review of 5.2, 1)
    expect((await family('p_alex')).find((l) => l.personId === 'p_mia')).toMatchObject({ next: 'c_xmas', counts: { total: 0, free: 0, mine: 0 }, wishes: 0 });
    // Sam, Mia's parent, says yes or no to Robin's paint set and to Mia's slime; Alex, who keeps Leo, to Leo's kite
    expect((await family('p_sam')).find((l) => l.personId === 'p_mia')!.waiting).toBe(2);
    expect((await family('p_alex')).find((l) => l.personId === 'p_leo')!.waiting).toBe(1);
  });

  it('takes the soonest day someone is in, their own on a tie', async () => {
    const mia = async () => (await family('p_alex')).find((l) => l.personId === 'p_mia')!;
    // Mia's birthday on 20 December, before Christmas: hers, with the red bike
    db.update(t.celebration).set({ date: '2019-12-20' }).where(eq(t.celebration.id, 'c_mia')).run();
    expect(await mia()).toMatchObject({ next: 'c_mia', counts: { total: 1, free: 1, mine: 0 }, wishes: 1 });
    // on 26 December, two days after it, Christmas comes first, though her own day is near
    db.update(t.celebration).set({ date: '2019-12-26' }).where(eq(t.celebration.id, 'c_mia')).run();
    expect((await mia()).next).toBe('c_xmas');
    // on Christmas Eve itself, hers: two days on one date, the person's own wins
    db.update(t.celebration).set({ date: '2019-12-24' }).where(eq(t.celebration.id, 'c_mia')).run();
    expect((await mia()).next).toBe('c_mia');
  });

  it('never counts free a wish taken off the list that a giver still sees, which nobody can claim (review of 5.2, 2)', async () => {
    db.update(t.wish).set({ quantity: 2, celebrationId: 'c_xmas' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await claim('p_robin', 'w_mia_bike');
    expect((await family('p_robin')).find((l) => l.personId === 'p_mia')!.counts).toEqual({ total: 1, free: 1, mine: 1 });
    await ok(send('p_mia', 'DELETE', '/wishes/w_mia_bike'));
    // Robin still sees it as theirs to give, with none left: neither Robin nor Alex can claim it any more
    const page = await get('p_robin', '/people/p_mia?for=c_xmas');
    expect(page.wishes.find((w: W) => w.id === 'w_mia_bike').gift).toMatchObject({ left: 0 });
    expect((await family('p_robin')).find((l) => l.personId === 'p_mia')!.counts).toEqual({ total: 1, free: 0, mine: 1 });
    expect((await get('p_robin', '/home')).comingUp.find((c: { celebration: { id: string } }) => c.celebration.id === 'c_xmas').counts.free)
      .toBe((((await get('p_robin', '/celebrations/c_xmas')).lists) as { counts: Counts }[]).reduce((n, l) => n + (l.counts?.free ?? 0), 0));
    expect(((await get('p_robin', '/celebrations/c_xmas')).lists as { person: { id: string }; counts: Counts }[]).find((l) => l.person.id === 'p_mia')!.counts)
      .toEqual({ total: 1, free: 0, mine: 1 });
    expect((await send('p_robin', 'PUT', '/wishes/w_mia_bike/claim', { quantity: 2 })).statusCode).toBe(409);
    expect((await send('p_alex', 'PUT', '/wishes/w_mia_bike/claim', { quantity: 1 })).statusCode).toBe(404);
    expect((await family('p_alex')).find((l) => l.personId === 'p_mia')!.counts).toEqual({ total: 0, free: 0, mine: 0 });
  });

  it('gives a kid no counts, only how many wishes are listed, and nobody their own line', async () => {
    await claim('p_robin', 'w_sam_book');
    for (const kid of ['p_mia', 'p_leo']) {
      const lines = await family(kid);
      expect(lines.map((l) => l.personId)).not.toContain(kid);
      for (const l of lines) expect([l.counts, l.waiting], `${kid} on ${l.personId}`).toEqual([null, 0]);
      // how many wishes, as the page with that day chosen lists them, the same whatever the gifts (test/gifts.test.ts)
      for (const l of lines) {
        const page = await get(kid, `/people/${l.personId}?for=${l.next ?? 'any'}`);
        expect(l.wishes, `${kid} on ${l.personId}`).toBe(page.wishes.filter((w: W) => w.state === 'listed').length);
      }
    }
    // Sam's cookbook for Christmas and the pan any time, claimed or not
    expect((await family('p_leo')).find((l) => l.personId === 'p_sam')!.wishes).toBe(2);
    for (const who of ['p_alex', 'p_sam', 'p_robin']) expect((await family(who)).map((l) => l.personId)).not.toContain(who);
  });

  it('marks an ask to be one birthday on the asker\'s line, and whom a birthday is one with', async () => {
    const set = (of: string, birthday: string) => ok(send(of, 'PUT', `/people/${of}/birthday`, { birthday }));
    await set('p_robin', '1985-03-12');
    await set('p_sam', '1987-03-12');
    const bday = (of: string) => db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, of)).get()!.id;
    await ok(send('p_robin', 'POST', `/celebrations/${bday('p_robin')}/merge`, { with: bday('p_sam') }));
    // Sam is asked: Robin's line says so to Sam, and to nobody else
    expect((await family('p_sam')).find((l) => l.personId === 'p_robin')!.together).toBe(true);
    for (const who of ['p_alex', 'p_robin']) expect((await family(who)).every((l) => !l.together), who).toBe(true);
    // Sam says yes: the two are one birthday, each line says with whom
    await ok(send('p_sam', 'POST', `/celebrations/${bday('p_sam')}/merge`, { with: bday('p_robin') }));
    const alex = await family('p_alex');
    expect(alex.find((l) => l.personId === 'p_robin')).toMatchObject({ together: false, joinedWith: ['p_sam'] });
    expect(alex.find((l) => l.personId === 'p_sam')).toMatchObject({ joinedWith: ['p_robin'] });
    expect(alex.find((l) => l.personId === 'p_mia')!.joinedWith).toEqual([]);
  });
});

describe('a celebration\'s lists', () => {
  it('each carry their counts, as their wishes read; none on one\'s own list or to a kid', async () => {
    await claim('p_sam', 'w_alex_tent');
    for (const who of ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo']) {
      const lists = (await get(who, '/celebrations/c_xmas')).lists as { person: { id: string }; wishes: W[]; counts: Counts }[];
      expect(lists.length).toBeGreaterThan(1);
      for (const l of lists) {
        const none = l.person.id === who || who === 'p_mia' || who === 'p_leo';
        expect(l.counts, `${who} on ${l.person.id}`).toEqual(none ? null : counted(l.wishes));
      }
    }
    expect(((await get('p_sam', '/celebrations/c_xmas')).lists as { person: { id: string }; counts: Counts }[]).find((l) => l.person.id === 'p_alex')!.counts)
      .toEqual({ total: 2, free: 1, mine: 1 });
  });
});

describe('home', () => {
  type Giving = { wish: W & { gift: { mine: { state: string } } }; person: { id: string; name: string } };
  const giving = async (who: string) => (await get(who, '/home')).giving as Giving[];

  it('says what the caller is giving until it is given: claims and shares, soonest first', async () => {
    expect(await giving('p_robin')).toEqual([]);
    await claim('p_robin', 'w_alex_old');
    await claim('p_robin', 'w_sam_book');
    await ok(send('p_robin', 'PUT', '/wishes/w_sam_pan/group/share', { amountMinor: 1000 }));
    const now = await giving('p_robin');
    // all three for Christmas (the cookbook is for it; any-time wishes count for their person's next day), by name
    expect(now.map((g) => [g.wish.id, g.person.name, g.wish.gift.mine.state])).toEqual([
      ['w_sam_pan', 'Sam', 'open'], ['w_sam_book', 'Sam', 'claimed'], ['w_alex_old', 'Alex', 'claimed'],
    ]);
    expect(now.find((g) => g.wish.id === 'w_alex_old')!.person).toEqual({ id: 'p_alex', name: 'Alex' });
    // bought is still giving; given is not
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'bought' }));
    expect((await giving('p_robin')).map((g) => g.wish.id)).toContain('w_sam_book');
    await ok(send('p_robin', 'PATCH', '/wishes/w_sam_book/claim', { state: 'given' }));
    expect((await giving('p_robin')).map((g) => g.wish.id)).not.toContain('w_sam_book');
    // a day chosen to give it comes first
    await ok(send('p_robin', 'PATCH', '/wishes/w_alex_old/claim', { giveOn: '2026-12-12' }));
    expect((await giving('p_robin'))[0]!.wish.id).toBe('w_alex_old');
  });

  it('gives a kid nothing to give, and leaves out a gift for someone whose draw is sealed to the caller', async () => {
    await built.app.close();
    await start(withDraws(household()));
    await claim('p_robin', 'w_sam_book');
    await claim('p_robin', 'w_alex_old');
    expect((await giving('p_robin')).map((g) => g.wish.id).sort()).toEqual(['w_alex_old', 'w_sam_book']);
    expect(await giving('p_mia')).toEqual([]);
    // Christmas's names drawn, and Robin's passkey reset not confirmed on the new device: the people of Robin's draw
    // (Alex, Sam, Mia) read as anyone's
    db.update(t.draw).set({ drawnAt: NOW.toISOString() }).where(eq(t.draw.id, 'd_xmas')).run();
    db.update(t.person).set({ drawsSealedAt: NOW.toISOString() }).where(eq(t.person.id, 'p_robin')).run();
    expect(await giving('p_robin')).toEqual([]);
  });

  it('lists the next three celebrations of others within 60 days, with their pages\' counts added up, the caller\'s own left out', async () => {
    await built.app.close();
    await start(withDraws(household()));
    await claim('p_robin', 'w_sam_book');
    type C = { celebration: { id: string; daysUntil: number }; counts: Counts };
    const coming = async (who: string) => (await get(who, '/home')).comingUp as C[];
    // the cousins' exchange in 10 days, Christmas in 14; Mia's birthday in March is too far
    expect((await coming('p_robin')).map((c) => [c.celebration.id, c.celebration.daysUntil])).toEqual([['c_cousins', 10], ['c_xmas', 14]]);
    for (const who of ['p_alex', 'p_sam', 'p_robin']) {
      for (const c of await coming(who)) {
        const lists = (await get(who, `/celebrations/${c.celebration.id}`)).lists as { person: { id: string }; counts: Counts }[];
        const own = lists.filter((l) => l.counts !== null);
        expect(own.every((l) => l.person.id !== who)).toBe(true);
        expect(c.counts, `${who} ${c.celebration.id}`).toEqual(own.reduce((a, l) => ({ total: a.total + l.counts!.total, free: a.free + l.counts!.free, mine: a.mine + l.counts!.mine }), { total: 0, free: 0, mine: 0 }));
      }
    }
    // a kid reads what comes, without counts
    const kid = await coming('p_mia');
    expect(kid.length).toBeGreaterThan(0);
    for (const c of kid) expect(c.counts, c.celebration.id).toBeNull();
    // one's own birthday alone is no one else's day; three at most
    db.insert(t.celebration).values([
      { id: 'c_robin_b', name: 'Robin’s birthday', date: '1985-12-12', poster: 'berry', recurrence: 'yearly', hostId: 'p_robin', createdAt: NOW.toISOString(), birthdayOf: 'p_robin', birthYear: 1985 },
      { id: 'c_soon', name: 'Tea', date: '2026-12-11', poster: 'gold', recurrence: 'none', hostId: 'p_alex', createdAt: NOW.toISOString() },
    ]).run();
    db.insert(t.celebrationPerson).values([{ celebrationId: 'c_robin_b', personId: 'p_robin' }, { celebrationId: 'c_soon', personId: 'p_alex' }, { celebrationId: 'c_soon', personId: 'p_robin' }]).run();
    expect((await coming('p_robin')).map((c) => c.celebration.id)).toEqual(['c_soon', 'c_cousins', 'c_xmas']);
    expect((await coming('p_sam')).map((c) => c.celebration.id)).toEqual(['c_soon', 'c_robin_b', 'c_cousins']);
  });
});

describe('a person\'s page', () => {
  type Page = { wishes: W[]; toApprove?: W[] };
  it('shows first what waits for the caller\'s yes, whatever `for` says; never on one\'s own page or to anyone else', async () => {
    for (const url of ['/people/p_mia', '/people/p_mia?for=c_mia', '/people/p_mia?for=any']) {
      expect(((await get('p_sam', url)) as Page).toApprove?.map((w) => w.id), url).toEqual(['w_mia_slime', 'w_sug_for_mia']);
    }
    for (const [who, url] of [['p_robin', '/people/p_mia'], ['p_alex', '/people/p_mia'], ['p_mia', '/people/p_mia'], ['p_alex', '/people/p_alex'], ['p_leo', '/people/p_leo']]) {
      expect(await get(who!, url!), `${who} ${url}`).not.toHaveProperty('toApprove');
    }
    expect(((await get('p_alex', '/people/p_leo')) as Page).toApprove?.map((w) => w.id)).toEqual(['w_leo_kite']);
    // a yes takes it off
    await ok(send('p_sam', 'POST', '/wishes/w_mia_slime/approve'));
    expect(((await get('p_sam', '/people/p_mia')) as Page).toApprove?.map((w) => w.id)).toEqual(['w_sug_for_mia']);
  });
});
