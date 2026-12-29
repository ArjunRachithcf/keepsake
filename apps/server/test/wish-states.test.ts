// Every wish state, one by one (slice 0.3c, ADR 0019, 0021): who may see it (`canSee`), whether it counts toward the
// 300-wish cap and a new wish's position, and what the owner's, a kid's, a keeper's, another grown-up's and a guest's
// answers carry. The tombstones (declined, removed, offlist) are allowed by the database from `enum_rebuild` on: they
// take no room and no place. 'removed' (a kid's removal, slice 1.13) reaches one answer only: the kid's page, for
// whoever keeps the kid, as a `RemovedWish`; 'declined' (slice 5.1a) only "Said no", for whoever could have said yes or
// no to it, as a `DeclinedWish`; neither is seen as a wish, and no route that takes a wish reaches one. 'offlist' (an
// off-list gift, slice 5.5) is seen, with its state, by the grown-ups who may give to its person, never by the person,
// a kid or a guest (offlist.test.ts follows one from its adding to its thank-you).
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { startGuestSession } from '../src/guests/guests';
import { today } from '../src/celebrations/dates';
import { getPerson } from '../src/household/people';
import { MAX_WISHES, canSee, getWish, isTombstone, shownState } from '../src/wishes/wishes';
import { GUEST_TOKEN, ORIGIN, household, sessionCookie, standalone, withM4 } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo'] as const;

let built: BuiltApp | undefined;
let db: Db;
afterAll(() => built?.app.close());

async function fresh() {
  if (built) await built.app.close();
  db = withM4(household());
  db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
  built = await buildApp(standalone(), db);
}

/** A wish in `state` on `personId`'s list, added by `addedBy`. */
function put(id: string, personId: string, state: t.WishState, o: Partial<typeof t.wish.$inferInsert> = {}) {
  db.insert(t.wish).values({ id, personId, name: `A ${state} wish`, state, position: 0, addedBy: personId, celebrationId: null, createdAt: NOW, updatedAt: NOW, ...o }).run();
}

const as = (personId: string) => {
  const cookie = sessionCookie(db, personId);
  return {
    get: (url: string) => built!.app.inject({ url, headers: { cookie } }),
    send: (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) =>
      built!.app.inject({ method, url, payload, headers: { cookie, origin: ORIGIN } }),
  };
};

describe('the wish states', () => {
  it('are the live ones and the tombstones, each once; the list is the listed and the waiting', () => {
    expect([...t.WISH_LIVE, ...t.WISH_TOMBSTONES].sort()).toEqual([...t.WISH_STATES].sort());
    expect(t.WISH_LIVE).toEqual(['listed', 'awaiting_parent', 'suggested']);
    expect(t.WISH_ON_LIST.every((s) => (t.WISH_LIVE as readonly string[]).includes(s))).toBe(true);
    for (const s of t.WISH_STATES) expect(isTombstone(s)).toBe((t.WISH_TOMBSTONES as readonly string[]).includes(s));
  });
});

describe('canSee, state by state', () => {
  beforeEach(fresh);

  // For each state: who sees a wish on Alex's (an admin's) list and on Mia's (a kid's, kept by Sam alone: an admin keeps
  // only a kid nobody was set for), added by its person or suggested by Robin. A declined or removed one is seen by
  // nobody, its person, her keeper and the suggester included; an off-list gift by every grown-up but its person (here
  // without its adder's claim, which offlist.test.ts adds), never by a kid.
  const EXPECTED: Record<t.WishState, (viewer: string, owner: string, addedBy: string) => boolean> = {
    listed: () => true,
    awaiting_parent: (v, o) => v === o || (o === 'p_mia' && v === 'p_sam'),
    suggested: (v, o, by) => v === by || v === o || (o === 'p_mia' && v === 'p_sam'),
    declined: () => false,
    removed: () => false,
    offlist: (v, o) => v !== o && v !== 'p_mia' && v !== 'p_leo',
  };

  it.each(t.WISH_STATES)('%s', (state) => {
    for (const owner of ['p_alex', 'p_mia']) for (const addedBy of [owner, 'p_robin']) {
      const id = `w_${owner}_${addedBy}`;
      put(id, owner, state, { addedBy });
      const w = getWish(db, id)!;
      for (const viewer of PEOPLE) {
        expect(canSee(db, getPerson(db, viewer)!, w), `${viewer} on ${owner}'s, added by ${addedBy}`).toBe(EXPECTED[state](viewer, owner, addedBy));
      }
      // Only a state an answer may carry gets through to one.
      if (state === 'declined' || state === 'removed') expect(() => shownState(w)).toThrow(/tombstone/);
      else expect(shownState(w)).toBe(state);
    }
  });
});

describe('the cap and positions', () => {
  beforeEach(fresh);

  it('a tombstone takes no room on the list: 300 of them, and the list still holds 300 wishes', async () => {
    const tombs = Array.from({ length: MAX_WISHES }, (_, i) => t.WISH_TOMBSTONES[i % t.WISH_TOMBSTONES.length]!);
    tombs.forEach((state, i) => put(`w_tomb_${i}`, 'p_robin', state, { position: 1000 + i }));
    const onList = db.select().from(t.wish).where(eq(t.wish.personId, 'p_robin')).all().filter((w) => (t.WISH_ON_LIST as readonly string[]).includes(w.state)).length;
    for (let i = onList; i < MAX_WISHES; i++) put(`w_live_${i}`, 'p_robin', 'listed', { position: i });
    const robin = as('p_robin');
    expect((await robin.send('POST', '/api/wishes', { personId: 'p_robin', name: 'One more', celebrationId: null })).statusCode).toBe(409);
    db.delete(t.wish).where(eq(t.wish.id, `w_live_${MAX_WISHES - 1}`)).run();
    expect((await robin.send('POST', '/api/wishes', { personId: 'p_robin', name: 'One more', celebrationId: null })).statusCode).toBe(201);
  });

  it.each(t.WISH_TOMBSTONES)('a %s wish keeps its place and takes none: a new wish comes after the last live one', async (state) => {
    put('w_tomb', 'p_robin', state, { position: 5000 });
    const res = await as('p_robin').send('POST', '/api/wishes', { personId: 'p_robin', name: 'Next', celebrationId: null });
    expect(res.statusCode).toBe(201);
    const live = db.select().from(t.wish).where(eq(t.wish.personId, 'p_robin')).all().filter((w) => !isTombstone(w.state) && w.name !== 'Next');
    expect(getWish(db, res.json().id)!.position).toBe(Math.max(...live.map((w) => w.position)) + 1);
    expect(getWish(db, 'w_tomb')!.position).toBe(5000);
  });

  it.each(t.WISH_TOMBSTONES)('the order of a list leaves a %s wish out, and refuses it', async (state) => {
    put('w_tomb', 'p_alex', state, { position: 1 });
    const alex = as('p_alex');
    const ids = (await alex.get('/api/home')).json().wishes.map((w: { id: string }) => w.id) as string[];
    expect(ids).not.toContain('w_tomb');
    expect((await alex.send('PUT', '/api/people/p_alex/wish-order', { wishIds: [...ids, 'w_tomb'] })).statusCode).toBe(400);
    expect((await alex.send('PUT', '/api/people/p_alex/wish-order', { wishIds: [...ids].reverse() })).statusCode).toBe(204);
    expect(getWish(db, 'w_tomb')!.position).toBe(1);
  });
});

describe('the answers, state by state', () => {
  beforeEach(fresh);

  /** Every reading answer of each person, and the guest's on Sam's link (withM4), raw. */
  async function everything(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const p of PEOPLE) {
      const me = as(p);
      for (const url of ['/api/home', '/api/home?for=c_xmas', '/api/household', '/api/celebrations', '/api/celebrations/c_xmas', '/api/notices',
        ...PEOPLE.flatMap((id) => [`/api/people/${id}`, `/api/people/${id}?for=any`])]) {
        const r = await me.get(url);
        expect(r.statusCode, `${p} ${url}: ${r.body}`).toBe(200);
        out[`${p} ${url}`] = r.body;
      }
    }
    const device = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    const g = await built!.app.inject({ url: '/api/guest', headers: { cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam' } });
    expect(g.statusCode).toBe(200);
    out.guest = g.body;
    return out;
  }

  it.each(t.WISH_STATES)('%s: on Alex\'s, Sam\'s (a guest\'s person), Mia\'s and Leo\'s lists, suggested by Robin too', async (state) => {
    const ids: string[] = [];
    for (const owner of ['p_alex', 'p_sam', 'p_mia', 'p_leo']) for (const addedBy of [owner, 'p_robin']) {
      const id = `w_x_${owner}_${addedBy}`;
      ids.push(id);
      // A removed one as a kid's removal leaves it, just now (a grown-up sees their own for 30 days, kid-removal.test.ts).
      const removal = state === 'removed' ? { removedAt: new Date().toISOString(), removedBy: owner, removedFrom: 'listed' as const } : {};
      // A declined one as a no leaves it, just now (slice 5.1a): Robin's a declined suggestion, the person's own a
      // declined waiting wish (which only a kid's can be).
      const decision = state === 'declined' ? { decidedAt: new Date().toISOString(), decidedBy: owner, declinedFrom: addedBy === owner ? 'awaiting_parent' as const : 'suggested' as const } : {};
      put(id, owner, state, { addedBy, celebrationId: owner === 'p_mia' ? 'c_mia' : null, priceMinor: 500, priceCurrency: 'CHF', ...removal, ...decision });
    }
    const bodies = await everything();
    const seenBy = (id: string) => Object.entries(bodies).filter(([, body]) => body.includes(id)).map(([k]) => k.split(' ')[0]!);
    if (state === 'removed') {
      // Only on a kid's page, to whoever keeps the kid (Sam keeps Mia; Leo has no parent set, so the admin Alex keeps
      // him), never to the kid, in no other answer; on a grown-up's list (a kid's removal from before they grew up), to
      // that grown-up only. Nobody has a gift on these, so no giver sees one (kid-removal.test.ts).
      const keepers: Record<string, string[]> = { p_alex: ['p_alex'], p_sam: ['p_sam'], p_mia: ['p_sam'], p_leo: ['p_alex'] };
      for (const id of ids) {
        const owner = id.split('_').slice(2, 4).join('_');
        const where = Object.entries(bodies).filter(([, body]) => body.includes(id)).map(([k]) => k);
        expect(where, id).toEqual(keepers[owner]!.flatMap((k) => [`${k} /api/people/${owner}`, `${k} /api/people/${owner}?for=any`]));
        for (const k of where) expect(bodies[k]).not.toContain('"state":"removed"');
      }
    } else if (state === 'declined') {
      // Only under "Said no", to whoever could have said yes or no to it: a suggestion to its person (on their home)
      // and a kid's keeper (on his home and the kid's page); a kid's own waiting wish to her keeper only; a grown-up's
      // own to nobody. Never to Robin, who suggested them, nor the guest, and never with the state.
      const home = (k: string) => [`${k} /api/home`, `${k} /api/home?for=c_xmas`];
      const page = (k: string, owner: string) => [`${k} /api/people/${owner}`, `${k} /api/people/${owner}?for=any`];
      const expected: Record<string, string[]> = {
        w_x_p_alex_p_robin: home('p_alex'), w_x_p_sam_p_robin: home('p_sam'),
        w_x_p_mia_p_robin: [...home('p_sam'), ...page('p_sam', 'p_mia'), ...home('p_mia')], w_x_p_leo_p_robin: [...home('p_alex'), ...page('p_alex', 'p_leo'), ...home('p_leo')],
        w_x_p_alex_p_alex: [], w_x_p_sam_p_sam: [], w_x_p_mia_p_mia: [...home('p_sam'), ...page('p_sam', 'p_mia')], w_x_p_leo_p_leo: [...home('p_alex'), ...page('p_alex', 'p_leo')],
      };
      for (const id of ids) expect(Object.entries(bodies).filter(([, body]) => body.includes(id)).map(([k]) => k).sort(), id).toEqual(expected[id]!.sort());
      for (const body of Object.values(bodies)) expect(body).not.toContain('"state":"declined"');
    } else if (state === 'offlist') {
      // In the answers of the grown-ups but its person (Alex, Sam, Robin), with its state; never its person's, a kid's
      // or the guest's. Sam is Mia's parent: he sees what others bring her, as he sees their claims.
      for (const id of ids) {
        const owner = id.split('_').slice(2, 4).join('_');
        expect([...new Set(seenBy(id))].sort(), id).toEqual(['p_alex', 'p_robin', 'p_sam'].filter((p) => p !== owner));
      }
      for (const [k, body] of Object.entries(bodies)) if (body.includes('"state":"offlist"')) expect(['p_alex', 'p_sam', 'p_robin'], k).toContain(k.split(' ')[0]);
    } else if (isTombstone(state)) {
      // In no answer, the owner's, a kid's, a keeper's and the guest's included.
      for (const id of ids) expect(seenBy(id), id).toEqual([]);
    } else {
      // A live one is in some answer (its person's or keeper's at least), so the sweep is not empty by accident; a
      // suggestion only when someone else made it (one's own is never waiting for one's yes).
      for (const id of ids.filter((x) => state !== 'suggested' || x.endsWith('p_robin'))) expect(seenBy(id).length, id).toBeGreaterThan(0);
      if (state === 'listed') expect(seenBy('w_x_p_sam_p_sam')).toContain('guest');
    }
  });

  it('declined: a parent\'s no to a suggestion for a kid is under the parent\'s "Said no" only, never the kid\'s', async () => {
    // Sam keeps Mia; Leo has no parent set, so the admin Alex keeps him. Before 5.1a a parent's no was final and named
    // nobody: the kid neither reads it nor takes it back (said-no.test.ts).
    for (const [kid, keeper] of [['p_mia', 'p_sam'], ['p_leo', 'p_alex']] as const) {
      put(`w_no_${kid}`, kid, 'declined', { addedBy: 'p_robin', celebrationId: kid === 'p_mia' ? 'c_mia' : null, priceMinor: 500, priceCurrency: 'CHF',
        decidedAt: new Date().toISOString(), decidedBy: keeper, declinedFrom: 'suggested' });
    }
    const bodies = await everything();
    const home = (k: string) => [`${k} /api/home`, `${k} /api/home?for=c_xmas`];
    const page = (k: string, owner: string) => [`${k} /api/people/${owner}`, `${k} /api/people/${owner}?for=any`];
    const where = (id: string) => Object.entries(bodies).filter(([, body]) => body.includes(id)).map(([k]) => k).sort();
    expect(where('w_no_p_mia')).toEqual([...home('p_sam'), ...page('p_sam', 'p_mia')].sort());
    expect(where('w_no_p_leo')).toEqual([...home('p_alex'), ...page('p_alex', 'p_leo')].sort());
  });

  it.each(['declined', 'removed'] as const)('a %s wish is no wish to any route: one answer whether it exists or not', async (state) => {
    put('w_tomb', 'p_alex', state, { addedBy: 'p_robin', priceMinor: 500, priceCurrency: 'CHF' });
    for (const who of ['p_alex', 'p_robin', 'p_sam']) {
      const me = as(who);
      for (const [method, url, body] of [
        ['PATCH', '/api/wishes/w_tomb', { name: 'Changed' }], ['DELETE', '/api/wishes/w_tomb', undefined],
        ['POST', '/api/wishes/w_tomb/approve', undefined], ['POST', '/api/wishes/w_tomb/decline', undefined],
        ['PUT', '/api/wishes/w_tomb/claim', { quantity: 1 }], ['POST', '/api/wishes/w_tomb/group', { targetMinor: 500 }],
      ] as const) {
        const r = await me.send(method, url, body);
        const missing = await me.send(method, url.replace('w_tomb', 'w_nothing'), body);
        expect([who, method, url, r.statusCode, r.json()]).toEqual([who, method, url, missing.statusCode, missing.json()]);
      }
      expect((await me.get('/api/wishes/w_tomb/picture')).statusCode).toBe((await me.get('/api/wishes/w_nothing/picture')).statusCode);
    }
    expect(getWish(db, 'w_tomb')).toMatchObject({ state, name: `A ${state} wish` });
  });
});
