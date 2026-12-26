// A kid's removal keeps the gift (slice 1.13, ADR 0018). A kid's removal of their own wish keeps it as 'removed', with
// every claim and share: gone for the kid and every giver at once, and the kid's answers are byte for byte the same
// whether or not anyone had claimed it or given more of it, before the occasion and after it; what its person already
// had keeps its thank-you. Whoever keeps the kid sees it under "Removed by {kid}" and may put it back, with the giver's
// claim intact. A kid's edit keeps a listed wish listed. A removed wish with no gift goes 30 days later; one with a gift
// stays. A wish still waiting for a parent with no gift on it is deleted, as before.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { getWish, MAX_REMOVED_SHOWN, MAX_WISHES, purgeRemoved, REMOVED_DAYS } from '../src/wishes/wishes';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo'] as const;

type Home = { db: Db; built: BuiltApp };
const homes: Home[] = [];
afterAll(async () => { for (const h of homes) await h.built.app.close(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); });

async function home(): Promise<Home> {
  const db = household();
  db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
  const h = { db, built: await buildApp(standalone(), db) };
  homes.push(h);
  return h;
}

const as = (h: Home, personId: string) => {
  const cookie = sessionCookie(h.db, personId);
  return {
    get: (url: string) => h.built.app.inject({ url, headers: { cookie } }),
    send: (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) =>
      h.built.app.inject({ method, url, payload, headers: { cookie, origin: ORIGIN } }),
  };
};

async function ok<T extends { statusCode: number; body: string }>(p: Promise<T>): Promise<T> {
  const r = await p;
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r;
}

/** Everything a kid reads: every GET of the screens, about everyone, as status and body. */
async function kidReads(h: Home, kid = 'p_mia'): Promise<string[]> {
  const me = as(h, kid);
  const out: string[] = [];
  for (const url of ['/api/home', '/api/home?for=c_mia', '/api/home?for=any', '/api/household', '/api/celebrations', '/api/celebrations/c_mia',
    '/api/celebrations/c_mia/page', '/api/notices', '/api/wishes/w_mia_bike', '/api/wishes/w_mia_bike/picture',
    ...PEOPLE.flatMap((id) => [`/api/people/${id}`, `/api/people/${id}?for=c_mia`])]) {
    const r = await me.get(url);
    out.push(`${url} ${r.statusCode} ${r.body}`);
  }
  return out;
}

const claims = (h: Home, wishId: string) => h.db.select().from(t.claim).where(eq(t.claim.wishId, wishId)).all()
  .map((c) => ({ giverId: c.giverId, quantity: c.quantity, state: c.state, givenOn: c.givenOn }));

describe('a kid\'s removal', () => {
  it('reads the same to the kid whether or not someone had claimed it, bought or given, before the occasion and after it', async () => {
    const [plain, claimed] = [await home(), await home()];
    // Robin claims Mia's bike in one household, marks it given; Sam starts a group gift on the slime kit, once listed.
    await ok(as(claimed, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(claimed, 'p_robin').send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'given' }));
    for (const h of [plain, claimed]) {
      await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/approve'));
    }
    await ok(as(claimed, 'p_sam').send('POST', '/api/wishes/w_mia_slime/group', { targetMinor: 4000 }));
    await ok(as(claimed, 'p_robin').send('PUT', '/api/wishes/w_mia_slime/group/share', { amountMinor: 1500 }));
    for (const h of [plain, claimed]) {
      expect((await as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike')).statusCode).toBe(204);
      expect((await as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime')).statusCode).toBe(204);
    }
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect((await kidReads(plain)).join('\n')).not.toContain('A red bike');
    // The gifts stay, as they were.
    expect(claims(claimed, 'w_mia_bike')).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-12-10' }]);
    expect(claimed.db.select().from(t.share).where(eq(t.share.wishId, 'w_mia_slime')).all()).toHaveLength(1);
    // After her birthday and Christmas, and after a morning batch: no gift reaches her, no thank-you is asked.
    vi.setSystemTime(new Date('2027-03-20T09:00:00.000Z'));
    for (const h of [plain, claimed]) h.built.morning(new Date());
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect(await kidReads(claimed, 'p_leo')).toEqual(await kidReads(plain, 'p_leo'));
  });

  it('reads the same to the kid when part of it was already received and more was given before she removed it', async () => {
    const [plain, claimed] = [await home(), await home()];
    const at = '2026-03-01T10:00:00.000Z';
    for (const h of [plain, claimed]) {
      h.db.update(t.wish).set({ quantity: 2 }).where(eq(t.wish.id, 'w_mia_bike')).run();
      // One of two given for her 2026 birthday, and already hers (latched): she still sees the bike, one more to come.
      h.db.insert(t.claim).values({ id: 'cl_a', wishId: 'w_mia_bike', giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-03-01', occasionOn: '2026-03-14', revealedOn: '2026-03-15', createdAt: at, updatedAt: at }).run();
    }
    // In one household the second is already marked given, for her 2027 birthday; in the other nobody has it.
    await ok(as(claimed, 'p_alex').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(claimed, 'p_alex').send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'given' }));
    const kept = await kidReads(plain);
    for (const h of [plain, claimed]) {
      expect((await as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike')).statusCode).toBe(204);
    }
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    // What she already had keeps its thank-you, for her, her parent and its giver: removing the rest hides nothing.
    const home0 = (h: Home, who: string) => as(h, who).get('/api/home').then((r) => r.json());
    expect((await home0(plain, 'p_mia')).thanks.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
    expect((await home0(plain, 'p_sam')).thanks.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
    expect((await home0(plain, 'p_robin')).gave.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
    expect(kept.find((l) => l.startsWith('/api/home '))).toContain('"thanks":[{');
    for (const h of [plain, claimed]) await ok(as(h, 'p_mia').send('PUT', '/api/wishes/w_mia_bike/thanks', { text: 'Thank you!' }));
    expect((await home0(plain, 'p_robin')).thanked.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
    // After her 2027 birthday and a morning batch: Alex's gift reaches nobody, no new thank-you is asked.
    vi.setSystemTime(new Date('2027-03-20T09:00:00.000Z'));
    for (const h of [plain, claimed]) h.built.morning(new Date());
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect(claimed.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all().map((c) => [c.giverId, c.revealedOn]).sort())
      .toEqual([['p_alex', null], ['p_robin', '2026-03-15']]);
  });

  it('is gone at once for every giver too, and is no wish to any route of the kid\'s or a giver\'s', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed', removedBy: 'p_mia', removedAt: '2026-12-10T09:00:00.000Z' });
    for (const who of ['p_mia', 'p_robin', 'p_alex']) {
      for (const url of ['/api/home', '/api/people/p_mia', '/api/celebrations/c_mia/page']) expect((await as(h, who).get(url)).body, `${who} ${url}`).not.toContain('w_mia_bike');
      for (const [method, url, body] of [
        ['PATCH', '/api/wishes/w_mia_bike', { name: 'Changed' }], ['DELETE', '/api/wishes/w_mia_bike', undefined],
        ['POST', '/api/wishes/w_mia_bike/approve', undefined], ['PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }],
        ['PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought' }], ['DELETE', '/api/wishes/w_mia_bike/claim', undefined],
        ['POST', '/api/wishes/w_mia_bike/restore', undefined],
      ] as const) {
        const r = await as(h, who).send(method, url, body);
        const missing = await as(h, who).send(method, url.replace('w_mia_bike', 'w_nothing'), body);
        expect([who, method, url, r.statusCode, r.json()]).toEqual([who, method, url, missing.statusCode, missing.json()]);
      }
    }
    expect(claims(h, 'w_mia_bike')).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed', givenOn: null }]);
  });

  it('one waiting for a parent goes for good when nobody is getting it, and is kept when a gift is on it (sent back before 1.13)', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    expect(getWish(h.db, 'w_mia_slime')).toBeUndefined();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed' });
    expect((await as(h, 'p_sam').get('/api/home')).json().toApprove.map((w: { id: string }) => w.id)).not.toContain('w_mia_bike');
  });

  it('anyone else\'s removal deletes, as before: a parent\'s of the kid\'s wish, a grown-up\'s of their own', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('DELETE', '/api/wishes/w_mia_bike'));
    await ok(as(h, 'p_alex').send('DELETE', '/api/wishes/w_alex_old'));
    expect([getWish(h.db, 'w_mia_bike'), getWish(h.db, 'w_alex_old')]).toEqual([undefined, undefined]);
  });
});

describe('"Removed by {kid}" and "Put it back"', () => {
  it('only whoever keeps the kid sees what she removed: her parent, or the admins for a kid with none; never the kid', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/approve'));
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_leo_kite/approve'));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    vi.setSystemTime(new Date('2026-12-11T09:00:00.000Z'));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    await ok(as(h, 'p_leo').send('DELETE', '/api/wishes/w_leo_kite'));
    const page = async (who: string, of: string) => (await ok(as(h, who).get(`/api/people/${of}`))).json();
    expect((await page('p_sam', 'p_mia')).removed).toEqual([
      { id: 'w_mia_slime', name: 'Glitter slime kit', celebration: { id: 'c_xmas', name: 'Christmas' }, removedBy: { id: 'p_mia', name: 'Mia' }, removedOn: '2026-12-11' },
      { id: 'w_mia_bike', name: 'A red bike', celebration: { id: 'c_mia', name: 'Mia\'s birthday' }, removedBy: { id: 'p_mia', name: 'Mia' }, removedOn: '2026-12-10' },
    ]);
    expect((await page('p_alex', 'p_leo')).removed).toEqual([expect.objectContaining({ id: 'w_leo_kite', removedBy: { id: 'p_leo', name: 'Leo' } })]);
    for (const [who, of] of [['p_mia', 'p_mia'], ['p_alex', 'p_mia'], ['p_robin', 'p_mia'], ['p_leo', 'p_leo'], ['p_sam', 'p_leo'], ['p_leo', 'p_mia']]) {
      expect(await page(who!, of!), `${who} on ${of}`).not.toHaveProperty('removed');
    }
    // Absent, not empty, once nothing is removed.
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/restore'));
    expect(await page('p_sam', 'p_mia')).not.toHaveProperty('removed');
  });

  it('puts it back listed, last on her list, with the giver\'s claim intact; the kid and the giver see it again', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_robin').send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought' }));
    const before = claims(h, 'w_mia_bike');
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const back = (await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'))).json();
    expect(back).toMatchObject({ id: 'w_mia_bike', state: 'listed', celebrationId: 'c_mia', gift: { claimed: 1 } });
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'listed', removedAt: null, removedBy: null });
    expect(claims(h, 'w_mia_bike')).toEqual(before);
    const live = h.db.select().from(t.wish).where(eq(t.wish.personId, 'p_mia')).all().filter((w) => w.id !== 'w_mia_bike' && w.state !== 'removed');
    // After every wish of hers that is not a tombstone (nextPosition), her waiting suggestion's place included.
    expect(getWish(h.db, 'w_mia_bike')!.position).toBe(Math.max(...live.map((w) => w.position)) + 1);
    expect((await as(h, 'p_mia').get('/api/home')).body).toContain('w_mia_bike');
    expect((await as(h, 'p_robin').get('/api/people/p_mia')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike').gift.mine).toMatchObject({ state: 'bought' });
    // Once back, it is not removed: putting it back again is as for no wish.
    expect((await as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore')).statusCode).toBe(404);
  });

  it('one waiting for a parent with a gift on it comes back listed (putting it back is the parent\'s yes)', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect((await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'))).json().state).toBe('listed');
  });

  it('lists the 100 most recently removed', async () => {
    const h = await home();
    h.db.insert(t.wish).values(Array.from({ length: MAX_REMOVED_SHOWN + 5 }, (_, i) => ({
      id: `w_gone_${String(i).padStart(3, '0')}`, personId: 'p_mia', name: `Wish ${i}`, state: 'removed' as const, position: 0, addedBy: 'p_mia',
      removedBy: 'p_mia', removedAt: new Date(Date.parse(NOW) + i * 60_000).toISOString(), createdAt: NOW, updatedAt: NOW,
    }))).run();
    const removed = (await ok(as(h, 'p_sam').get('/api/people/p_mia'))).json().removed as { id: string }[];
    expect(removed).toHaveLength(MAX_REMOVED_SHOWN);
    expect([removed[0]!.id, removed.at(-1)!.id]).toEqual([`w_gone_${MAX_REMOVED_SHOWN + 4}`, 'w_gone_005']);
  });

  it('a wish for a celebration she is no longer in comes back as any time; a full list takes none back', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    h.db.delete(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, 'c_mia')).run();
    expect((await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'))).json()).toMatchObject({ state: 'listed', celebrationId: null });
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const onList = h.db.select().from(t.wish).where(eq(t.wish.personId, 'p_mia')).all().filter((w) => (t.WISH_ON_LIST as readonly string[]).includes(w.state)).length;
    h.db.insert(t.wish).values(Array.from({ length: MAX_WISHES - onList }, (_, i) => ({
      id: `w_fill_${i}`, personId: 'p_mia', name: `Wish ${i}`, state: 'listed' as const, position: 10 + i, addedBy: 'p_sam', createdAt: NOW, updatedAt: NOW,
    }))).run();
    const r = await as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore');
    expect([r.statusCode, r.json().code]).toEqual([409, 'list_full']);
    expect(getWish(h.db, 'w_mia_bike')!.state).toBe('removed');
  });
});

describe('a kid\'s edit', () => {
  it('keeps a listed wish listed: no parent\'s yes, the givers see the change and keep their claims', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    expect((await ok(as(h, 'p_mia').send('PATCH', '/api/wishes/w_mia_bike', { name: 'A blue bike' }))).json().state).toBe('listed');
    const seen = (await as(h, 'p_robin').get('/api/people/p_mia')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike');
    expect(seen).toMatchObject({ name: 'A blue bike', gift: { claimed: 1 } });
  });
});

describe('after 30 days', () => {
  it('a removed wish with no gift goes; one with a claim or a group gift stays; one put back is not touched', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/approve'));
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_leo_kite/approve'));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    await ok(as(h, 'p_leo').send('DELETE', '/api/wishes/w_leo_kite'));
    const at = (days: number) => new Date(Date.parse('2026-12-10T09:00:00.000Z') + days * 86_400_000);
    expect(purgeRemoved(h.db, at(REMOVED_DAYS - 1))).toBe(0);
    expect(purgeRemoved(h.db, at(REMOVED_DAYS))).toBe(2);
    expect([getWish(h.db, 'w_mia_bike')?.state, getWish(h.db, 'w_mia_slime'), getWish(h.db, 'w_leo_kite')]).toEqual(['removed', undefined, undefined]);
    expect(claims(h, 'w_mia_bike')).toHaveLength(1);
  });

  it('the morning batch does it', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    vi.setSystemTime(new Date('2027-01-10T09:00:00.000Z'));
    h.built.morning(new Date());
    expect(getWish(h.db, 'w_mia_bike')).toBeUndefined();
  });
});
