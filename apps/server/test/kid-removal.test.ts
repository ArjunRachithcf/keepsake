// A kid's removal keeps the gift (slice 1.13, ADR 0018). A kid's removal of their own wish keeps it as 'removed', with
// every claim and share: gone for the kid and everyone without a gift on it at once, and the kid's answers are byte for
// byte the same whether or not anyone had claimed it or given more of it, before the occasion and after it; what its
// person already had keeps its thank-you, and the routes behind it answer. Whoever has a gift on it keeps seeing it as
// it read before (a promise never vanishes), to give, release or settle it. Whoever keeps the kid sees it under
// "Removed by {kid}" and may put it back, to the state it was removed from, with the giver's claim intact. A kid's edit
// keeps a listed wish listed; a kid's new picture still sends it back to a parent (ADR 0013), and a waiting wish
// removed is kept too, so that cannot get round "Put it back". A removed wish with no gift goes 30 days later (and
// beyond the 100 most recent at once); one with a gift stays. A kid who grows up keeps their own for those 30 days (none
// while more than 100 removals of theirs are in them), and their givers see one removed while it waited again.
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

/**
 * Everything a kid reads: every reading route (as test/gifts.test.ts reads them, with the settings, calendar, links,
 * push, draw and picture routes too), about everyone, as status and body.
 */
const READS = ['/api/notices', '/api/home', '/api/home?for=c_xmas', '/api/home?for=c_mia', '/api/home?for=any', '/api/celebrations',
  '/api/celebrations/c_xmas', '/api/celebrations/c_mia', '/api/celebrations/c_xmas/draw', '/api/auth/session', '/api/household', '/api/me/passkeys',
  '/api/me/settings', '/api/calendar', '/api/links', '/api/push', '/api/wishes/w_mia_bike/picture', '/api/wishes/w_mia_slime/picture',
  ...PEOPLE.flatMap((id) => [`/api/people/${id}`, `/api/people/${id}?for=c_xmas`, `/api/people/${id}?for=c_mia`, `/api/people/${id}?for=any`])];
async function kidReads(h: Home, kid = 'p_mia'): Promise<string[]> {
  const me = as(h, kid);
  const out: string[] = [];
  for (const url of READS) {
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

  it('is gone at once for the kid and everyone without a gift on it: no wish to any of their routes', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed', removedBy: 'p_mia', removedAt: '2026-12-10T09:00:00.000Z', removedFrom: 'listed' });
    expect(h.db.select().from(t.audit).where(eq(t.audit.subjectId, 'w_mia_bike')).all().map((a) => [a.actorId, a.action])).toEqual([['p_mia', 'wish_kid_removed']]);
    for (const who of ['p_mia', 'p_alex', 'p_leo']) {
      for (const url of ['/api/home', '/api/people/p_mia', '/api/celebrations/c_mia']) expect((await as(h, who).get(url)).body, `${who} ${url}`).not.toContain('w_mia_bike');
      for (const [method, url, body] of [
        ['PATCH', '/api/wishes/w_mia_bike', { name: 'Changed' }], ['DELETE', '/api/wishes/w_mia_bike', undefined],
        ['POST', '/api/wishes/w_mia_bike/approve', undefined], ['PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }],
        ['PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought' }], ['DELETE', '/api/wishes/w_mia_bike/claim', undefined],
        ['PUT', '/api/wishes/w_mia_bike/named', { named: true }], ['DELETE', '/api/wishes/w_mia_bike/picture', undefined],
        ['POST', '/api/wishes/w_mia_bike/restore', undefined],
      ] as const) {
        const r = await as(h, who).send(method, url, body);
        const missing = await as(h, who).send(method, url.replace('w_mia_bike', 'w_nothing'), body);
        expect([who, method, url, r.statusCode, r.json()]).toEqual([who, method, url, missing.statusCode, missing.json()]);
      }
    }
    expect(claims(h, 'w_mia_bike')).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'claimed', givenOn: null }]);
  });

  it('its giver keeps seeing it as it was (a promise never vanishes): gives it, releases it, takes no more of it, changes nothing else', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const robin = as(h, 'p_robin');
    const onPage = async () => (await robin.get('/api/people/p_mia')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike');
    expect(await onPage()).toMatchObject({ state: 'listed', name: 'A red bike', canEdit: false, canApprove: false, gift: { claimed: 1, mine: { state: 'claimed' } } });
    for (const url of ['/api/home', '/api/people/p_mia', '/api/celebrations/c_mia', '/api/celebrations', '/api/notices']) expect((await robin.get(url)).body, url).not.toContain('"state":"removed"');
    // Nothing new on it: no more of it, no group gift, no change, no putting it back.
    for (const [method, url, body, status, code] of [
      ['PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }, 409, 'listed_only'], ['POST', '/api/wishes/w_mia_bike/group', { targetMinor: 1000 }, 409, 'listed_only'],
      ['PATCH', '/api/wishes/w_mia_bike', { name: 'Changed' }, 403, 'wish_change_not_yours'], ['POST', '/api/wishes/w_mia_bike/restore', undefined, 404, 'no_such_wish'],
    ] as const) {
      const r = await robin.send(method, url, body);
      expect([method, url, r.statusCode, r.json().code]).toEqual([method, url, status, code]);
    }
    expect((await ok(robin.send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought' }))).json()).toMatchObject({ state: 'listed', gift: { mine: { state: 'bought' } } });
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed' });
    // Someone with no gift on it does not see it.
    expect((await as(h, 'p_alex').get('/api/people/p_mia')).body).not.toContain('w_mia_bike');
    // Released: gone for Robin too, and the claim with it.
    await ok(robin.send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'claimed' }));
    expect((await robin.send('DELETE', '/api/wishes/w_mia_bike/claim')).statusCode).toBe(204);
    expect(await onPage()).toBeUndefined();
    expect(claims(h, 'w_mia_bike')).toEqual([]);
  });

  it('a group gift\'s starter and its sharers keep seeing it; nobody new chips in', async () => {
    const h = await home();
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_mia_bike/group', { targetMinor: 4000 }));
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 1500 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    for (const who of ['p_alex', 'p_robin']) expect((await as(h, who).get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id), who).toContain('w_mia_bike');
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 2000 }));
    const r = await as(h, 'p_alex').send('PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 1000 });
    expect([r.statusCode, r.json().code]).toEqual([409, 'listed_only']);
    expect((await as(h, 'p_leo').get('/api/people/p_mia')).body).not.toContain('w_mia_bike');
  });

  it('its giver\'s chosen day still settles it; its person has it only once it is put back', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_robin').send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought', giveOn: '2026-12-20' }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    vi.setSystemTime(new Date('2026-12-22T09:00:00.000Z'));
    h.built.morning(new Date());
    expect(claims(h, 'w_mia_bike')).toEqual([{ giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-12-20' }]);
    expect((await as(h, 'p_mia').get('/api/home')).json().thanks).toEqual([]);
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    expect((await as(h, 'p_mia').get('/api/home')).json().thanks.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
  });

  it('what its person already had: its giver names themselves on it and takes it off, and its picture shows, to whoever its thank-you shows to; none of them may change it', async () => {
    const h = await home();
    const at = '2026-03-01T10:00:00.000Z';
    h.db.update(t.wish).set({ quantity: 2, pictureId: 'pic1' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    h.db.insert(t.wishPicture).values({ wishId: 'w_mia_bike', jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) }).run();
    h.db.insert(t.claim).values({ id: 'cl_a', wishId: 'w_mia_bike', giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-03-01', occasionOn: '2026-03-14', revealedOn: '2026-03-15', createdAt: at, updatedAt: at }).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const robin = as(h, 'p_robin');
    expect((await ok(robin.send('PUT', '/api/wishes/w_mia_bike/named', { named: true }))).json()).toMatchObject({ id: 'w_mia_bike', state: 'listed', canEdit: false });
    expect((await robin.get('/api/home')).json().gave).toMatchObject([{ wish: { id: 'w_mia_bike', canEdit: false }, named: true }]);
    expect((await as(h, 'p_mia').get('/api/home')).json().thanks).toMatchObject([{ wish: { id: 'w_mia_bike', canEdit: false, canApprove: false, picture: 'pic1' }, from: [{ id: 'p_robin' }] }]);
    expect((await ok(robin.send('PUT', '/api/wishes/w_mia_bike/named', { named: false }))).json()).toMatchObject({ id: 'w_mia_bike' });
    expect((await as(h, 'p_sam').get('/api/home')).json().thanks).toMatchObject([{ wish: { id: 'w_mia_bike', canEdit: false, canApprove: false }, from: [] }]);
    for (const who of ['p_mia', 'p_sam', 'p_robin']) expect((await as(h, who).get('/api/wishes/w_mia_bike/picture')).statusCode, who).toBe(200);
    // Not to anyone else, and nobody changes it: it comes back only with "Put it back".
    for (const who of ['p_alex', 'p_leo']) expect((await as(h, who).get('/api/wishes/w_mia_bike/picture')).statusCode, who).toBe(404);
    for (const who of ['p_mia', 'p_sam']) expect((await as(h, who).send('PATCH', '/api/wishes/w_mia_bike', { name: 'Changed' })).statusCode, who).toBe(404);
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed', name: 'A red bike' });
  });

  it('one waiting for a parent is kept too, so a new picture cannot get round "Put it back"; its givers saw it not then and do not now', async () => {
    const h = await home();
    // A kid's new picture sends a listed wish back to a parent (ADR 0013), and its giver no longer sees it: 3.2 C's
    // picture path stays open (ADR 0018).
    h.db.update(t.wish).set({ pictureId: 'pic1' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike/picture'));
    expect(getWish(h.db, 'w_mia_bike')!.state).toBe('awaiting_parent');
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    // Never listed (a kid's own new wish, nobody getting it): kept the same way.
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    expect([getWish(h.db, 'w_mia_bike'), getWish(h.db, 'w_mia_slime')]).toMatchObject([{ state: 'removed', removedFrom: 'awaiting_parent' }, { state: 'removed', removedFrom: 'awaiting_parent' }]);
    expect((await as(h, 'p_sam').get('/api/people/p_mia')).json().removed.map((w: { id: string }) => w.id).sort()).toEqual(['w_mia_bike', 'w_mia_slime']);
    expect((await as(h, 'p_sam').get('/api/home')).json().toApprove.map((w: { id: string }) => w.id)).not.toContain('w_mia_bike');
    expect((await as(h, 'p_robin').get('/api/people/p_mia')).body).not.toContain('w_mia_bike');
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

  it('a parent with a gift on one she removed sees it once on her page, under "Removed by"; the list and its count read as without the gift', async () => {
    const h = await home();
    h.db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_alex' }).run();
    await ok(as(h, 'p_sam').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    for (const f of ['', '?for=c_mia', '?for=c_xmas', '?for=any']) {
      const sam = (await ok(as(h, 'p_sam').get(`/api/people/p_mia${f}`))).json();
      const alex = (await ok(as(h, 'p_alex').get(`/api/people/p_mia${f}`))).json();
      const ids = (page: { wishes: { id: string }[]; removed?: { id: string }[] }) => [...page.wishes, ...(page.removed ?? [])].map((w) => w.id);
      expect(ids(sam).filter((x) => x === 'w_mia_bike'), f).toEqual(['w_mia_bike']);
      expect(sam.removed.map((w: { id: string }) => w.id), f).toContain('w_mia_bike');
      // Her other parent has no gift on it: Sam's list is theirs, wish for wish.
      expect(sam.wishes.map((w: { id: string }) => w.id), f).toEqual(alex.wishes.map((w: { id: string }) => w.id));
    }
    // Its giver who does not keep her still sees it as it was, to give or release it.
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/approve'));
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_slime/claim', { quantity: 1 }));
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    const robin = (await ok(as(h, 'p_robin').get('/api/people/p_mia'))).json();
    expect(robin).not.toHaveProperty('removed');
    expect(robin.wishes.map((w: { id: string }) => w.id)).toContain('w_mia_slime');
    // Sam's promise does not vanish either: the celebration's lists still show it as it was, with his gift, to release.
    const lists = (await ok(as(h, 'p_sam').get('/api/celebrations/c_mia'))).json().lists as { person: { id: string }; wishes: { id: string }[] }[];
    expect(lists.find((l) => l.person.id === 'p_mia')!.wishes.find((w) => w.id === 'w_mia_bike')).toMatchObject({ state: 'listed', gift: { mine: { state: 'claimed' } } });
    await ok(as(h, 'p_sam').send('DELETE', '/api/wishes/w_mia_bike/claim'));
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

  it('one waiting for a parent comes back waiting, for the parent\'s yes on what changed; then its giver sees it again', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    expect((await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'))).json().state).toBe('awaiting_parent');
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'awaiting_parent', removedAt: null, removedBy: null, removedFrom: null });
    expect(h.db.select().from(t.audit).where(eq(t.audit.subjectId, 'w_mia_bike')).all().map((a) => [a.actorId, a.action])).toEqual([['p_mia', 'wish_kid_removed'], ['p_sam', 'wish_put_back']]);
    expect((await as(h, 'p_sam').get('/api/home')).json().toApprove.map((w: { id: string }) => w.id)).toContain('w_mia_bike');
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/approve'));
    expect((await as(h, 'p_robin').get('/api/people/p_mia')).json().wishes.find((w: { id: string }) => w.id === 'w_mia_bike').gift.mine).toMatchObject({ state: 'claimed' });
  });

  it('keeps at most the 100 most recently removed with no gift on them; one with a gift stays however old', async () => {
    const h = await home();
    h.db.insert(t.wish).values(Array.from({ length: MAX_REMOVED_SHOWN }, (_, i) => ({
      id: `w_gone_${String(i).padStart(3, '0')}`, personId: 'p_mia', name: `Wish ${i}`, state: 'removed' as const, position: 0, addedBy: 'p_mia',
      removedBy: 'p_mia', removedFrom: 'listed' as const, removedAt: new Date(Date.parse(NOW) + (i + 1) * 60_000).toISOString(), createdAt: NOW, updatedAt: NOW,
    }))).run();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'removed', removedBy: 'p_mia', removedFrom: 'listed', removedAt: NOW }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    expect(getWish(h.db, 'w_gone_000')).toBeUndefined();
    expect([getWish(h.db, 'w_gone_001')?.state, getWish(h.db, 'w_mia_slime')?.state, getWish(h.db, 'w_mia_bike')?.state]).toEqual(['removed', 'removed', 'removed']);
  });

  it('a kid who becomes a grown-up keeps their own: "Removed by" on their page, and they put one back listed', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
    await ok(as(h, 'p_alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    expect((await ok(as(h, 'p_mia').get('/api/people/p_mia'))).json().removed.map((w: { id: string }) => w.id)).toEqual(['w_mia_slime']);
    expect((await as(h, 'p_sam').get('/api/people/p_mia')).json()).not.toHaveProperty('removed');
    expect((await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_mia_slime/restore'))).json().state).toBe('listed');
  });

  it('one removed while it waited, with a claim on it, comes back to its giver once she is a grown-up, as it would have listed', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const robinSees = async () => (await as(h, 'p_robin').get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id) as string[];
    expect(await robinSees()).not.toContain('w_mia_bike');
    await ok(as(h, 'p_alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed', removedFrom: 'listed' });
    expect(await robinSees()).toContain('w_mia_bike');
    expect((await as(h, 'p_robin').send('DELETE', '/api/wishes/w_mia_bike/claim')).statusCode).toBe(204);
  });

  it('a grown-up who removed it as a kid sees it for 30 days only: past them, whether someone has a gift on it changes nothing they read', async () => {
    const [plain, claimed] = [await home(), await home()];
    await ok(as(claimed, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    for (const h of [plain, claimed]) {
      await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
      await ok(as(h, 'p_alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    }
    // Within the 30 days, every removed wish is kept alike: she sees hers either way.
    vi.setSystemTime(new Date(Date.parse('2026-12-10T09:00:00.000Z') + (REMOVED_DAYS - 1) * 86_400_000));
    for (const h of [plain, claimed]) h.built.morning(new Date());
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect((await as(claimed, 'p_mia').get('/api/people/p_mia')).json().removed.map((w: { id: string }) => w.id)).toEqual(['w_mia_bike']);
    // On day 30 the one with no gift goes (at the next morning batch); she no longer sees the one with a gift either,
    // before that batch and after it, and cannot put it back.
    vi.setSystemTime(new Date(Date.parse('2026-12-10T09:00:00.000Z') + REMOVED_DAYS * 86_400_000));
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    vi.setSystemTime(new Date('2027-01-20T09:00:00.000Z'));
    for (const h of [plain, claimed]) h.built.morning(new Date());
    expect([getWish(plain.db, 'w_mia_bike'), getWish(claimed.db, 'w_mia_bike')?.state]).toEqual([undefined, 'removed']);
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect((await as(claimed, 'p_mia').get('/api/people/p_mia')).json()).not.toHaveProperty('removed');
    for (const h of [plain, claimed]) {
      const [r, missing] = [await as(h, 'p_mia').send('POST', '/api/wishes/w_mia_bike/restore'), await as(h, 'p_mia').send('POST', '/api/wishes/w_nothing/restore')];
      expect([r.statusCode, r.json()]).toEqual([missing.statusCode, missing.json()]);
    }
    // Its giver still sees it, as it was.
    expect((await as(claimed, 'p_robin').get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id)).toContain('w_mia_bike');
  });

  it('a grown-up who removed more than 100 as a kid in the last 30 days sees none: putting one back would bring up one kept for its gift', async () => {
    const [plain, claimed] = [await home(), await home()];
    for (const h of [plain, claimed]) {
      // 100 removals of her own as a kid, in the last day or two, with their audit rows as a removal writes them.
      const at = (i: number) => new Date(Date.now() - (MAX_REMOVED_SHOWN + 1 - i) * 60_000).toISOString();
      h.db.insert(t.wish).values(Array.from({ length: MAX_REMOVED_SHOWN }, (_, i) => ({
        id: `w_gone_${String(i).padStart(3, '0')}`, personId: 'p_mia', name: `Wish ${i}`, state: 'removed' as const, position: 0, addedBy: 'p_mia',
        removedBy: 'p_mia', removedFrom: 'listed' as const, removedAt: at(i), createdAt: NOW, updatedAt: NOW,
      }))).run();
      h.db.insert(t.audit).values(Array.from({ length: MAX_REMOVED_SHOWN }, (_, i) => ({
        id: `a_gone_${String(i).padStart(3, '0')}`, at: at(i), actorId: 'p_mia', action: 'wish_kid_removed' as const, subjectId: `w_gone_${String(i).padStart(3, '0')}`,
      }))).run();
    }
    // In one household Robin had claimed the oldest before she removed it.
    claimed.db.insert(t.claim).values({ id: 'cl_old', wishId: 'w_gone_000', giverId: 'p_robin', quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW }).run();
    for (const h of [plain, claimed]) {
      await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_slime'));
      await ok(as(h, 'p_alex').send('PATCH', '/api/people/p_mia', { role: 'adult' }));
    }
    // Only the household with the claim kept the oldest; whatever she does, she reads the same in both.
    expect([getWish(plain.db, 'w_gone_000'), getWish(claimed.db, 'w_gone_000')?.state]).toEqual([undefined, 'removed']);
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect((await as(claimed, 'p_mia').get('/api/people/p_mia')).json()).not.toHaveProperty('removed');
    for (const h of [plain, claimed]) {
      const [r, missing] = [await as(h, 'p_mia').send('POST', '/api/wishes/w_mia_slime/restore'), await as(h, 'p_mia').send('POST', '/api/wishes/w_nothing/restore')];
      expect([r.statusCode, r.json()]).toEqual([missing.statusCode, missing.json()]);
    }
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    // Once the oldest of those removals is past the 30 days, 100 are left in them, and the one kept for its gift is past
    // them too: she sees the same 100 in both.
    vi.setSystemTime(new Date(Date.now() + REMOVED_DAYS * 86_400_000 - MAX_REMOVED_SHOWN * 60_000 - 30_000));
    expect(await kidReads(claimed)).toEqual(await kidReads(plain));
    expect((await as(claimed, 'p_mia').get('/api/people/p_mia')).json().removed).toHaveLength(MAX_REMOVED_SHOWN);
  }, 30_000);

  it('puts back only one listed under "Removed by": past the 100 most recent, as for no wish', async () => {
    const h = await home();
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    h.db.update(t.wish).set({ state: 'removed', removedBy: 'p_mia', removedFrom: 'listed', removedAt: NOW }).where(eq(t.wish.id, 'w_mia_bike')).run();
    h.db.insert(t.wish).values(Array.from({ length: MAX_REMOVED_SHOWN }, (_, i) => ({
      id: `w_gone_${String(i).padStart(3, '0')}`, personId: 'p_mia', name: `Wish ${i}`, state: 'removed' as const, position: 0, addedBy: 'p_mia',
      removedBy: 'p_mia', removedFrom: 'listed' as const, removedAt: new Date(Date.parse(NOW) + (i + 1) * 60_000).toISOString(), createdAt: NOW, updatedAt: NOW,
    }))).run();
    expect((await as(h, 'p_sam').get('/api/people/p_mia')).json().removed.map((w: { id: string }) => w.id)).not.toContain('w_mia_bike');
    expect((await as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore')).statusCode).toBe(404);
    expect(getWish(h.db, 'w_mia_bike')!.state).toBe('removed');
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_gone_000/restore'));
  });

  it('lists the 100 most recently removed', async () => {
    const h = await home();
    h.db.insert(t.wish).values(Array.from({ length: MAX_REMOVED_SHOWN + 5 }, (_, i) => ({
      id: `w_gone_${String(i).padStart(3, '0')}`, personId: 'p_mia', name: `Wish ${i}`, state: 'removed' as const, position: 0, addedBy: 'p_mia',
      removedBy: 'p_mia', removedFrom: 'listed' as const, removedAt: new Date(Date.parse(NOW) + i * 60_000).toISOString(), createdAt: NOW, updatedAt: NOW,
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

describe('ordering a kid\'s list', () => {
  it('a parent with a gift on one she removed sends her list as their page shows it, or as it showed before; that one takes no place', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    const sam = as(h, 'p_sam');
    const before = (await sam.get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id) as string[];
    await ok(as(h, 'p_mia').send('DELETE', '/api/wishes/w_mia_bike'));
    const ids = (await sam.get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id) as string[];
    expect(before).toContain('w_mia_bike');
    expect(ids).toEqual(before.filter((x) => x !== 'w_mia_bike'));
    const position = getWish(h.db, 'w_mia_bike')!.position;
    // A page loaded before she removed it still sends it: it is let through and left out of the order.
    expect((await sam.send('PUT', '/api/people/p_mia/wish-order', { wishIds: [...before].reverse() })).statusCode).toBe(204);
    expect((await sam.send('PUT', '/api/people/p_mia/wish-order', { wishIds: ids })).statusCode).toBe(204);
    expect(getWish(h.db, 'w_mia_bike')).toMatchObject({ state: 'removed', position });
    // Her other parent, with no gift on it, cannot send it: as for no wish.
    h.db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_alex' }).run();
    const alex = as(h, 'p_alex');
    const theirs = (await alex.get('/api/people/p_mia')).json().wishes.map((w: { id: string }) => w.id) as string[];
    expect(theirs).not.toContain('w_mia_bike');
    expect((await alex.send('PUT', '/api/people/p_mia/wish-order', { wishIds: [...theirs, 'w_mia_bike'] })).statusCode).toBe(400);
    expect((await alex.send('PUT', '/api/people/p_mia/wish-order', { wishIds: theirs })).statusCode).toBe(204);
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
