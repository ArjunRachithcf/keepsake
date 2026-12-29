// Suggestion outcomes, a (slice 5.1a, ADR 0019): a no keeps the row. A declined suggestion, or a kid's waiting wish a
// parent said no to, takes state 'declined' with when, by whom, from which state and an optional word for the
// suggester, and an audit row. It is gone at once as a wish for everyone, its suggester included (no answer carries the
// state), and whoever could have said yes or no to it reads it under "Said no" (`saidNo`, never who suggested it) for
// 30 days and may bring it back (the restore route, also the toast's Undo): back in the state it was declined from, at
// the end of the list. Anyone else gets the 404 of a missing wish. At most 100 are kept per person; the rest go 30 days
// after the no. A declined wish that carries a gift reveals nothing new until it is brought back.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { DECLINED_DAYS, getWish, MAX_DECLINED_SHOWN, MAX_WISHES, purgeDeclined } from '../src/wishes/wishes';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo'] as const;
const NOW = '2026-12-10T09:00:00.000Z';

type Home = { db: Db; built: BuiltApp };
const homes: Home[] = [];
afterAll(async () => { for (const h of homes) await h.built.app.close(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) }); });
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

/** Every reading route of each person, raw. */
const READS = ['/api/home', '/api/home?for=c_xmas', '/api/household', '/api/celebrations', '/api/celebrations/c_xmas', '/api/celebrations/c_mia', '/api/notices',
  ...PEOPLE.flatMap((id) => [`/api/people/${id}`, `/api/people/${id}?for=any`])];
async function reads(h: Home): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const p of PEOPLE) for (const url of READS) {
    const r = await as(h, p).get(url);
    expect(r.statusCode, `${p} ${url}: ${r.body}`).toBe(200);
    out[`${p} ${url}`] = r.body;
  }
  return out;
}
const where = (bodies: Record<string, string>, id: string) => Object.entries(bodies).filter(([, b]) => b.includes(id)).map(([k]) => k);
const saidNo = async (h: Home, who: string, url = '/api/home') => ((await as(h, who).get(url)).json() as { saidNo?: { id: string }[] }).saidNo;
const ids = (xs: { id: string }[] | undefined) => (xs ?? []).map((x) => x.id);

describe('a no keeps the row', () => {
  it('declined, with when, by whom, from which state and the word, and audited; the word is kept trimmed', async () => {
    const h = await home();
    expect((await as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline', { word: '  Got one already  ' })).statusCode).toBe(204);
    expect(getWish(h.db, 'w_sug_for_alex')).toMatchObject({ state: 'declined', declinedFrom: 'suggested', decidedAt: NOW, decidedBy: 'p_alex', declineWord: 'Got one already', addedBy: 'p_robin' });
    expect(h.db.select().from(t.audit).where(eq(t.audit.subjectId, 'w_sug_for_alex')).all().map((a) => [a.actorId, a.action])).toEqual([['p_alex', 'wish_said_no']]);
    // a parent's no to a kid's waiting wish, with no body at all (as every client sent before)
    expect((await as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline')).statusCode).toBe(204);
    expect(getWish(h.db, 'w_mia_slime')).toMatchObject({ state: 'declined', declinedFrom: 'awaiting_parent', decidedBy: 'p_sam', declineWord: null });
  });

  it('the word: null and an empty one are none; too long, invisible characters or another field are refused, and nothing changes', async () => {
    const h = await home();
    for (const body of [{ word: 'x'.repeat(201) }, { word: 'no\u202Ethanks' }, { word: 3 }, { note: 'x' }]) {
      const r = await as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline', body);
      expect(r.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(getWish(h.db, 'w_sug_for_alex')!.state).toBe('suggested');
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline', { word: '' }));
    expect(getWish(h.db, 'w_sug_for_alex')!.declineWord).toBeNull();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_sug_for_mia/decline', { word: null }));
    expect(getWish(h.db, 'w_sug_for_mia')!.declineWord).toBeNull();
  });

  it('only whoever may say yes may say no, as before: the suggester and anyone else are refused, a hidden one is the 404 of a missing one', async () => {
    const h = await home();
    expect((await as(h, 'p_robin').send('POST', '/api/wishes/w_sug_for_mia/decline')).statusCode).toBe(403);
    const hidden = await as(h, 'p_alex').send('POST', '/api/wishes/w_mia_slime/decline');
    const none = await as(h, 'p_alex').send('POST', '/api/wishes/w_nothing/decline');
    expect([hidden.statusCode, hidden.body]).toEqual([none.statusCode, none.body]);
    expect(getWish(h.db, 'w_mia_slime')!.state).toBe('awaiting_parent');
  });

  it('is gone at once as a wish for everyone, its suggester included: in no answer but a decider\'s "Said no", never with its state', async () => {
    const h = await home();
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline'));
    await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/decline'));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline'));
    const bodies = await reads(h);
    for (const body of Object.values(bodies)) expect(body).not.toContain('"state":"declined"');
    // a suggestion: its person; for a kid, the kid (who said no alone) and her parent, on his home and on her page
    expect(where(bodies, 'w_sug_for_alex')).toEqual(['p_alex /api/home', 'p_alex /api/home?for=c_xmas']);
    expect(where(bodies, 'w_sug_for_mia')).toEqual(['p_sam /api/home', 'p_sam /api/home?for=c_xmas', 'p_sam /api/people/p_mia', 'p_sam /api/people/p_mia?for=any',
      'p_mia /api/home', 'p_mia /api/home?for=c_xmas']);
    // a kid's own wish a parent said no to: the parent only, not the kid
    expect(where(bodies, 'w_mia_slime')).toEqual(['p_sam /api/home', 'p_sam /api/home?for=c_xmas', 'p_sam /api/people/p_mia', 'p_sam /api/people/p_mia?for=any']);
    // the suggester's waiting suggestions no longer have them
    expect((await as(h, 'p_robin').get('/api/home')).json().suggested).toEqual([]);
  });

  it('a declined one is no wish to any other route: one answer whether it exists or not', async () => {
    const h = await home();
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline'));
    for (const who of ['p_alex', 'p_robin', 'p_sam']) {
      for (const [method, url, body] of [
        ['PATCH', '/api/wishes/w_sug_for_alex', { name: 'Changed' }], ['DELETE', '/api/wishes/w_sug_for_alex', undefined],
        ['POST', '/api/wishes/w_sug_for_alex/approve', undefined], ['POST', '/api/wishes/w_sug_for_alex/decline', undefined],
        ['PUT', '/api/wishes/w_sug_for_alex/claim', { quantity: 1 }],
      ] as const) {
        // whoever said no may change the word said with it (slice 5.1b), and only that
        if (who === 'p_alex' && url.endsWith('/decline')) { expect((await as(h, who).send(method, url, body)).statusCode).toBe(204); continue; }
        const r = await as(h, who).send(method, url, body);
        const missing = await as(h, who).send(method, url.replace('w_sug_for_alex', 'w_nothing'), body);
        expect([who, method, url, r.statusCode, r.body]).toEqual([who, method, url, missing.statusCode, missing.body]);
      }
    }
    expect(getWish(h.db, 'w_sug_for_alex')).toMatchObject({ state: 'declined', name: 'A bread course' });
  });
});

describe('"Said no"', () => {
  it('lists what was said no to, for whom, what it was for, whether it was a suggestion, who said no and the day; never who suggested it, nor the word but to whoever said it (5.1b)', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/decline', { word: 'Not for me' }));
    vi.setSystemTime(new Date('2026-12-11T09:00:00.000Z'));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline'));
    const sam = await saidNo(h, 'p_sam');
    expect(sam).toEqual([
      { id: 'w_mia_slime', name: 'Glitter slime kit', person: { id: 'p_mia', name: 'Mia' }, celebration: { id: 'c_xmas', name: expect.any(String) }, suggestion: false, declinedBy: { id: 'p_sam', name: 'Sam' }, declinedOn: '2026-12-11', word: null },
      { id: 'w_sug_for_mia', name: 'A paint set', person: { id: 'p_mia', name: 'Mia' }, celebration: null, suggestion: true, declinedBy: { id: 'p_mia', name: 'Mia' }, declinedOn: '2026-12-10', word: null },
    ]);
    expect(await saidNo(h, 'p_sam', '/api/people/p_mia')).toEqual(sam);
    const mia = await saidNo(h, 'p_mia');
    expect(mia).toEqual([{ ...sam![1], word: 'Not for me' }]);
    expect(JSON.stringify(mia)).not.toMatch(/p_robin|Robin/);
    // never on one's own page: home has it
    expect(await saidNo(h, 'p_mia', '/api/people/p_mia')).toBeUndefined();
  });

  it('is absent, not empty, with nothing in it', async () => {
    const h = await home();
    for (const p of PEOPLE) expect((await as(h, p).get('/api/home')).json()).not.toHaveProperty('saidNo');
    expect((await as(h, 'p_sam').get('/api/people/p_mia')).json()).not.toHaveProperty('saidNo');
  });

  it('keeps 30 days: past them it is no longer listed, and the morning batch deletes it', async () => {
    const h = await home();
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline'));
    const at = (days: number) => new Date(Date.parse(NOW) + days * 86_400_000);
    vi.setSystemTime(at(DECLINED_DAYS - 1));
    expect(ids(await saidNo(h, 'p_alex'))).toEqual(['w_sug_for_alex']);
    expect(purgeDeclined(h.db, at(DECLINED_DAYS - 1))).toBe(0);
    vi.setSystemTime(at(DECLINED_DAYS));
    expect(await saidNo(h, 'p_alex')).toBeUndefined();
    expect((await as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/restore')).statusCode).toBe(404);
    h.built.morning(new Date());
    expect(getWish(h.db, 'w_sug_for_alex')).toBeUndefined();
  });

  it('keeps the 100 most recently declined per person: the oldest goes with the next no', async () => {
    const h = await home();
    const at = (i: number) => new Date(Date.parse(NOW) - (MAX_DECLINED_SHOWN - i) * 60_000).toISOString();
    h.db.insert(t.wish).values(Array.from({ length: MAX_DECLINED_SHOWN }, (_, i) => ({
      id: `w_no_${String(i).padStart(3, '0')}`, personId: 'p_alex', name: `No ${i}`, state: 'declined' as const, declinedFrom: 'suggested' as const,
      decidedAt: at(i), decidedBy: 'p_alex', position: 0, addedBy: 'p_robin', createdAt: at(i), updatedAt: at(i),
    }))).run();
    expect(ids(await saidNo(h, 'p_alex'))).toHaveLength(MAX_DECLINED_SHOWN);
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline'));
    const listed = ids(await saidNo(h, 'p_alex'));
    expect(listed).toHaveLength(MAX_DECLINED_SHOWN);
    expect(listed[0]).toBe('w_sug_for_alex');
    expect(getWish(h.db, 'w_no_000')).toBeUndefined();
    expect(getWish(h.db, 'w_no_001')!.state).toBe('declined');
  });
});

describe('bringing it back (and the Undo after a no)', () => {
  it('a suggestion waits for a yes again, undecided, last; its suggester sees it again; audited', async () => {
    const h = await home();
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/decline', { word: 'No thanks' }));
    const back = await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_sug_for_alex/restore'));
    expect(back.json()).toMatchObject({ id: 'w_sug_for_alex', state: 'suggested', canApprove: true });
    expect(getWish(h.db, 'w_sug_for_alex')).toMatchObject({ declinedFrom: null, decidedAt: null, decidedBy: null, declineWord: null });
    const positions = h.db.select().from(t.wish).where(eq(t.wish.personId, 'p_alex')).all().filter((w) => w.id !== 'w_sug_for_alex').map((w) => w.position);
    expect(getWish(h.db, 'w_sug_for_alex')!.position).toBe(Math.max(...positions) + 1);
    expect((await as(h, 'p_robin').get('/api/home')).json().suggested.map((w: { id: string }) => w.id)).toContain('w_sug_for_alex');
    expect((await as(h, 'p_alex').get('/api/home')).json().suggestions.map((w: { id: string }) => w.id)).toEqual(['w_sug_for_alex']);
    expect(await saidNo(h, 'p_alex')).toBeUndefined();
    expect(h.db.select().from(t.audit).where(eq(t.audit.subjectId, 'w_sug_for_alex')).all().map((a) => [a.actorId, a.action])).toEqual([['p_alex', 'wish_said_no'], ['p_alex', 'wish_brought_back']]);
  });

  it('a kid\'s wish waits for a parent again; once its person is a grown-up, nobody brings it back', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline'));
    expect((await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/restore'))).json().state).toBe('awaiting_parent');
    await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_leo_kite/decline'));
    h.db.update(t.person).set({ role: 'adult' }).where(eq(t.person.id, 'p_leo')).run();
    // nobody could say yes or no to a grown-up's own wish: nobody lists it any more, nobody brings it back
    expect((await as(h, 'p_alex').send('POST', '/api/wishes/w_leo_kite/restore')).statusCode).toBe(404);
    h.db.update(t.person).set({ role: 'kid' }).where(eq(t.person.id, 'p_leo')).run();
    expect((await ok(as(h, 'p_alex').send('POST', '/api/wishes/w_leo_kite/restore'))).json().state).toBe('awaiting_parent');
  });

  it('a kid who said no alone brings it back herself, and so may her parent; it waits for her yes again', async () => {
    const h = await home();
    await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/decline'));
    expect((await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/restore'))).json().state).toBe('suggested');
    await ok(as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/decline'));
    expect((await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_sug_for_mia/restore'))).json().state).toBe('suggested');
  });

  it('a parent\'s no to a suggestion for a kid is the parent\'s: the kid neither reads it nor takes it back', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_sug_for_mia/decline'));
    expect(await saidNo(h, 'p_mia')).toBeUndefined();
    expect(ids(await saidNo(h, 'p_sam'))).toEqual(['w_sug_for_mia']);
    const r = await as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/restore');
    const none = await as(h, 'p_mia').send('POST', '/api/wishes/w_nothing/restore');
    expect([r.statusCode, r.body]).toEqual([none.statusCode, none.body]);
    expect(getWish(h.db, 'w_sug_for_mia')!.state).toBe('declined');
    // nor once she is a grown-up: it was not her no
    h.db.update(t.person).set({ role: 'adult' }).where(eq(t.person.id, 'p_mia')).run();
    expect(await saidNo(h, 'p_mia')).toBeUndefined();
    expect((await as(h, 'p_mia').send('POST', '/api/wishes/w_sug_for_mia/restore')).statusCode).toBe(404);
  });

  it('nobody else: the suggester, the kid for her own wish, another grown-up get the 404 of a missing wish', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_sug_for_mia/decline'));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline'));
    for (const [who, id] of [['p_robin', 'w_sug_for_mia'], ['p_alex', 'w_sug_for_mia'], ['p_mia', 'w_mia_slime'], ['p_robin', 'w_mia_slime'], ['p_leo', 'w_mia_slime']] as const) {
      const r = await as(h, who).send('POST', `/api/wishes/${id}/restore`);
      const none = await as(h, who).send('POST', '/api/wishes/w_nothing/restore');
      expect([who, id, r.statusCode, r.body]).toEqual([who, id, none.statusCode, none.body]);
    }
    expect([getWish(h.db, 'w_sug_for_mia')!.state, getWish(h.db, 'w_mia_slime')!.state]).toEqual(['declined', 'declined']);
  });

  it('a kid\'s wish needs room on her list (409); a wish for a celebration she is no longer in comes back as any time', async () => {
    const h = await home();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/decline'));
    const onList = h.db.select().from(t.wish).where(eq(t.wish.personId, 'p_mia')).all().filter((w) => (t.WISH_ON_LIST as readonly string[]).includes(w.state)).length;
    h.db.insert(t.wish).values(Array.from({ length: MAX_WISHES - onList }, (_, i) => ({
      id: `w_fill_${i}`, personId: 'p_mia', name: `Fill ${i}`, state: 'listed' as const, position: 10 + i, addedBy: 'p_sam', createdAt: NOW, updatedAt: NOW,
    }))).run();
    const full = await as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/restore');
    expect([full.statusCode, full.json().code]).toEqual([409, 'list_full']);
    h.db.delete(t.wish).where(eq(t.wish.id, 'w_fill_0')).run();
    h.db.delete(t.celebrationPerson).where(eq(t.celebrationPerson.personId, 'p_mia')).run();
    const back = await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_slime/restore'));
    expect(back.json()).toMatchObject({ state: 'awaiting_parent', celebrationId: null });
  });
});

describe('a declined wish with a gift on it', () => {
  it('reveals nothing new while declined: its person has it only once it is brought back and said yes to', async () => {
    const h = await home();
    // A kid's listed wish someone claimed and gave, sent back to a parent by a new picture (ADR 0013), and said no to.
    await ok(as(h, 'p_robin').send('PUT', '/api/wishes/w_mia_bike/claim', { quantity: 1 }));
    await ok(as(h, 'p_robin').send('PATCH', '/api/wishes/w_mia_bike/claim', { state: 'bought', giveOn: '2026-12-20' }));
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/decline'));
    vi.setSystemTime(new Date('2026-12-22T09:00:00.000Z'));
    h.built.morning(new Date());
    expect((await as(h, 'p_mia').get('/api/home')).json().thanks).toEqual([]);
    // not latched as had, and nobody told to say thank you for it
    expect(h.db.select().from(t.claim).where(eq(t.claim.wishId, 'w_mia_bike')).all().map((c) => [c.state, c.revealedOn])).toEqual([['given', null]]);
    expect(h.db.select().from(t.notice).where(eq(t.notice.kind, 'say_thanks')).all()).toEqual([]);
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    await ok(as(h, 'p_sam').send('POST', '/api/wishes/w_mia_bike/approve'));
    expect((await as(h, 'p_mia').get('/api/home')).json().thanks.map((x: { wish: { id: string } }) => x.wish.id)).toEqual(['w_mia_bike']);
  });
});
