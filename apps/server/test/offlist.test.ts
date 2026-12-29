// Off-list gifts (slice 5.5, ADR 0019): "I'm bringing something else". A grown-up adds something that is not on
// someone's list, as a wish in state `offlist` with their own claim on it. Before the day it is seen by the grown-ups
// who may give to that person, never by the person, a kid or a guest: their answers are byte for byte those of a twin
// household without it. After the day its person reads it among what they received and thanks for it like any gift.
// Only its adder changes or removes it. Fictional names only.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { GUESTS, as, makeHome, ok, pin, reads, setNow, type Guest, type Home, type Who } from './m4';
import { asImage, expectValid, jpeg, ops, sessionCookie, withDraws } from './helpers';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const AFTER = new Date('2026-12-26T10:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

const at = (h: Home, when: Date) => { setNow(when); for (const p of ['alex', 'sam', 'robin', 'mia', 'leo', 'quinn', 'uma']) h.cookies[p] = sessionCookie(h.db, `p_${p}`); };
type W = {
  id: string; state: string; name: string; addedBy: { id: string } | null; canEdit: boolean; celebrationId: string | null;
  gift?: { left: number; claims: { giver: { id: string } | null; mine: boolean }[]; mine: { state: string; giveOn: string | null } | null };
};
const bring = async (h: Home, who: Who, personId: string, body: object = {}) => {
  const r = await as(h, who).send('POST', `/api/people/${personId}/offlist`, { text: 'A jar of honey', ...body });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as W;
};
/** Every wish in an answer, wherever it sits. */
const wishesIn = (v: unknown, out: W[] = []): W[] => {
  if (Array.isArray(v)) v.forEach((x) => wishesIn(x, out));
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('canApprove' in o && 'mostWanted' in o) out.push(o as unknown as W);
    Object.values(o).forEach((x) => wishesIn(x, out));
  }
  return out;
};
const pageOf = async (h: Home, who: Who, personId: string) => wishesIn((await ok(as(h, who).get(`/api/people/${personId}`))).json());
const rowsOf = (h: Home, id: string) => ({
  wish: h.db.select({ state: t.wish.state, name: t.wish.name, addedBy: t.wish.addedBy }).from(t.wish).where(eq(t.wish.id, id)).get(),
  claims: h.db.select({ giverId: t.claim.giverId, quantity: t.claim.quantity, state: t.claim.state }).from(t.claim).where(eq(t.claim.wishId, id)).all(),
});

describe('"I\'m bringing something else"', () => {
  it('Robin brings Alex a jar of honey for Christmas: a wish off the list with her claim, in one write', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex', { celebrationId: 'c_xmas', giveOn: '2026-12-24' });
    expect(w).toMatchObject({ state: 'offlist', name: 'A jar of honey', celebrationId: 'c_xmas', addedBy: { id: 'p_robin' }, canEdit: true });
    expect(w.gift).toMatchObject({ left: 0, mine: { state: 'claimed', giveOn: '2026-12-24' } });
    expect(rowsOf(h, w.id)).toEqual({ wish: { state: 'offlist', name: 'A jar of honey', addedBy: 'p_robin' }, claims: [{ giverId: 'p_robin', quantity: 1, state: 'claimed' }] });
    // on Robin's home under "You're giving"
    const giving = (await ok(as(h, 'robin').get('/api/home'))).json().giving as { wish: W; person: { id: string } }[];
    expect(giving.map((g) => [g.wish.id, g.person.id])).toContainEqual([w.id, 'p_alex']);
  });

  it('the other grown-ups see it on Alex\'s page, given by Robin, with nothing left to claim; not who added it, nor a way to change it', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex');
    for (const who of ['sam', 'quinn', 'uma'] as const) {
      const x = (await pageOf(h, who, 'p_alex')).find((y) => y.id === w.id);
      expect(x, who).toMatchObject({ state: 'offlist', addedBy: null, canEdit: false, gift: { left: 0, mine: null } });
      expect(x!.gift!.claims.map((c) => c.giver?.id), who).toEqual(['p_robin']);
    }
    // and the Family tab and Alex's page do not count it among his wishes
    const sam = (await ok(as(h, 'sam').get('/api/family'))).json().people.find((p: { personId: string }) => p.personId === 'p_alex');
    const before = (await ok(as(await home(), 'sam').get('/api/family'))).json().people.find((p: { personId: string }) => p.personId === 'p_alex');
    expect(sam).toEqual(before);
  });

  it('Alex, the kids and the guests never see it: not on a list, not by id, not its picture', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex');
    await bring(h, 'robin', 'p_mia');
    for (const who of ['alex', 'mia', 'leo'] as const) {
      // Alex, a grown-up, sees what Robin brings Mia; nothing of his own, on any page
      for (const p of who === 'alex' ? ['p_alex'] : ['p_alex', 'p_mia', 'p_robin']) expect((await pageOf(h, who, p)).filter((x) => x.state === 'offlist'), `${who} on ${p}`).toEqual([]);
      expect((await ok(as(h, who).get('/api/home'))).body, who).not.toContain('offlist');
      for (const url of [`/api/wishes/${w.id}`, `/api/wishes/${w.id}/picture`]) {
        const r = await as(h, who).get(url);
        const none = await as(h, who).get(url.replace(w.id, 'w_nothing'));
        expect([r.statusCode, r.json()], `${who} ${url}`).toEqual([none.statusCode, none.json()]);
      }
    }
    for (const g of Object.keys(GUESTS) as Guest[]) expect((await ok(as(h, g).get('/api/guest'))).body).not.toContain('offlist');
  });

  it('refuses the person, a kid, someone unseen, another person\'s celebration, a day out of reach and an empty text; adds nothing', async () => {
    const h = await home();
    const count = () => h.db.select().from(t.wish).all().length;
    const before = count();
    const tries: [Who, string, object, number, string | undefined][] = [
      ['alex', 'p_alex', {}, 403, 'own_wish_give'],
      ['mia', 'p_alex', {}, 403, 'claims_grown_up'],
      ['robin', 'p_nobody', {}, 404, 'no_such_person'],
      ['robin', 'p_alex', { celebrationId: 'c_mia' }, 400, 'wish_celebration'],
      ['robin', 'p_alex', { giveOn: '2026-11-30' }, 409, 'give_on_range'],
      ['robin', 'p_alex', { text: '' }, 400, undefined],
      ['robin', 'p_alex', { quantity: 2 }, 400, undefined],
    ];
    for (const [who, personId, body, status, code] of tries) {
      const r = await as(h, who).send('POST', `/api/people/${personId}/offlist`, { text: 'A jar of honey', ...body });
      expect(r.statusCode, `${who} ${JSON.stringify(body)}`).toBe(status);
      if (code) expect(r.json().code).toBe(code);
    }
    // someone Robin no longer shares a circle with is someone not in the household
    h.db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_quinn')).run();
    const r = await as(h, 'robin').send('POST', '/api/people/p_quinn/offlist', { text: 'A jar of honey' });
    const none = await as(h, 'robin').send('POST', '/api/people/p_nobody/offlist', { text: 'A jar of honey' });
    expect([r.statusCode, r.json()]).toEqual([none.statusCode, none.json()]);
    expect(count()).toBe(before);
  });

  it('at most 30 not had yet for one person from one giver', async () => {
    const h = await home();
    for (let i = 0; i < 30; i++) await bring(h, 'robin', 'p_alex', { text: `Thing ${i}` });
    const r = await as(h, 'robin').send('POST', '/api/people/p_alex/offlist', { text: 'One more' });
    expect([r.statusCode, r.json().code]).toEqual([409, 'offlist_full']);
    await bring(h, 'robin', 'p_sam');
    await bring(h, 'sam', 'p_alex');
  });
});

describe('it is its adder\'s', () => {
  it('nobody else claims it, chips in, gives it with Robin, changes or removes it; Alex cannot reach it at all', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex');
    const tries: [Who, 'POST' | 'PATCH' | 'PUT' | 'DELETE', string, object | undefined, number, string][] = [
      ['sam', 'PUT', `/api/wishes/${w.id}/claim`, { quantity: 1 }, 409, 'listed_only'],
      ['sam', 'POST', `/api/wishes/${w.id}/group`, { targetMinor: 5000 }, 409, 'listed_only'],
      ['sam', 'PATCH', `/api/wishes/${w.id}`, { name: 'Changed' }, 403, 'wish_change_not_yours'],
      ['sam', 'DELETE', `/api/wishes/${w.id}`, undefined, 403, 'wish_remove_not_yours'],
      ['robin', 'POST', `/api/wishes/${w.id}/claim/with`, { personId: 'p_sam' }, 409, 'listed_only'],
      ['robin', 'PUT', `/api/wishes/${w.id}/claim`, { quantity: 2 }, 409, 'listed_only'],
      ['alex', 'PATCH', `/api/wishes/${w.id}`, { name: 'Changed' }, 404, 'no_such_wish'],
      ['alex', 'DELETE', `/api/wishes/${w.id}`, undefined, 404, 'no_such_wish'],
      ['alex', 'PUT', `/api/wishes/${w.id}/claim`, { quantity: 1 }, 404, 'no_such_wish'],
    ];
    for (const [who, method, url, body, status, code] of tries) {
      const r = await as(h, who).send(method, url, body);
      expect([r.statusCode, r.json().code], `${who} ${method} ${url}`).toEqual([status, code]);
    }
    expect(rowsOf(h, w.id)).toEqual({ wish: { state: 'offlist', name: 'A jar of honey', addedBy: 'p_robin' }, claims: [{ giverId: 'p_robin', quantity: 1, state: 'claimed' }] });
  });

  it('Robin changes what it is and when it is for, marks it bought and says how; one of it only', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex');
    const x = (await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { name: 'Two jars of honey', celebrationId: 'c_xmas', note: 'From the market' }))).json() as W;
    expect(x).toMatchObject({ state: 'offlist', name: 'Two jars of honey', celebrationId: 'c_xmas' });
    // "most wanted" says nothing off the list: it stays off (review of 5.5)
    const star = (await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { mostWanted: true }))).json() as W & { mostWanted: boolean };
    expect(star.mostWanted).toBe(false);
    expect(h.db.select({ mostWanted: t.wish.mostWanted }).from(t.wish).where(eq(t.wish.id, w.id)).get()).toEqual({ mostWanted: 0 });
    const r = await as(h, 'robin').send('PATCH', `/api/wishes/${w.id}`, { quantity: 2 });
    expect([r.statusCode, r.json().code]).toEqual([400, 'field_whole_number']);
    const y = (await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}/claim`, { state: 'bought', how: 'bring' }))).json() as W;
    expect(y.gift?.mine?.state).toBe('bought');
  });

  it('"Not me after all" and removing it both take it away, for everyone', async () => {
    const h = await home();
    const a = await bring(h, 'robin', 'p_alex');
    const b = await bring(h, 'robin', 'p_alex', { text: 'Flowers' });
    await ok(as(h, 'robin').send('DELETE', `/api/wishes/${a.id}/claim`));
    await ok(as(h, 'robin').send('DELETE', `/api/wishes/${b.id}`));
    for (const id of [a.id, b.id]) expect(rowsOf(h, id)).toEqual({ wish: undefined, claims: [] });
    expect((await pageOf(h, 'sam', 'p_alex')).filter((x) => x.state === 'offlist')).toEqual([]);
  });

  it('Robin leaving takes with her what she has not given yet, bought or only claimed; one she gave stays, as any given gift does', async () => {
    const h = await home();
    const a = await bring(h, 'robin', 'p_alex');
    // bought for any time, with a picture: nobody else may ever change or remove it, so it cannot outlive her (review of 5.5, 2)
    const b = await bring(h, 'robin', 'p_alex', { text: 'Flowers' });
    await ok(as(h, 'robin').send('PUT', `/api/wishes/${b.id}/picture`, { image: asImage(jpeg()) }));
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${b.id}/claim`, { state: 'bought' }));
    const c = await bring(h, 'robin', 'p_alex', { text: 'A scarf', celebrationId: 'c_xmas' });
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${c.id}/claim`, { state: 'given' }));
    await ok(as(h, 'alex').send('DELETE', '/api/people/p_robin'));
    for (const id of [a.id, b.id]) expect(rowsOf(h, id)).toEqual({ wish: undefined, claims: [] });
    expect(h.db.select().from(t.wishPicture).where(eq(t.wishPicture.wishId, b.id)).all()).toEqual([]);
    expect(rowsOf(h, c.id)).toEqual({ wish: { state: 'offlist', name: 'A scarf', addedBy: null }, claims: [{ giverId: null, quantity: 1, state: 'given' }] });
    // the other grown-ups read nothing someone brings that nobody can take away (the one given is off the list, as any)
    for (const who of ['sam', 'quinn', 'uma'] as const) expect((await pageOf(h, who, 'p_alex')).filter((x) => x.state === 'offlist'), who).toEqual([]);
    setNow(new Date('2027-09-01T10:00:00.000Z'));
    for (const p of ['alex', 'sam', 'quinn', 'uma'] as const) h.cookies[p] = sessionCookie(h.db, `p_${p}`);
    for (const who of ['sam', 'quinn', 'uma'] as const) expect((await pageOf(h, who, 'p_alex')).filter((x) => x.state === 'offlist'), who).toEqual([]);
    // and Alex has the one given among what he received
    const thanks = (await ok(as(h, 'alex').get('/api/home'))).json().thanks as { wish: W }[];
    expect(thanks.map((x) => x.wish.id)).toContain(c.id);
  });
});

describe('after the day, a gift like any other', () => {
  it('given for Christmas, Alex reads it among what he received, can thank for it, and Robin can no longer change it', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_alex', { celebrationId: 'c_xmas' });
    // its adder gives it a picture, which only they and the other grown-ups read before the day
    await ok(as(h, 'robin').send('PUT', `/api/wishes/${w.id}/picture`, { image: asImage(jpeg()) }));
    expect((await as(h, 'sam').get(`/api/wishes/${w.id}/picture`)).statusCode).toBe(200);
    expect((await as(h, 'alex').get(`/api/wishes/${w.id}/picture`)).statusCode).toBe(404);
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}/claim`, { state: 'given' }));
    // before the day: still nothing for Alex
    expect(JSON.stringify((await ok(as(h, 'alex').get('/api/home'))).json().thanks)).not.toContain(w.id);
    at(h, AFTER);
    const homeOf = (await ok(as(h, 'alex').get('/api/home'))).json();
    const thanks = homeOf.thanks as { wish: W; from: { id: string }[] }[];
    const mine = thanks.find((x) => x.wish.id === w.id);
    expect(mine?.wish).toMatchObject({ state: 'offlist', name: 'A jar of honey', addedBy: null, canEdit: false });
    expect(mine?.wish).not.toHaveProperty('gift');
    expect(mine?.from).toEqual([]);
    // not on his list
    expect(wishesIn(homeOf.wishes).map((x) => x.id)).not.toContain(w.id);
    // its picture, as his unwrap shows it
    expect((await as(h, 'alex').get(`/api/wishes/${w.id}/picture`)).statusCode).toBe(200);
    // Robin puts her name on it, and Alex reads who gave it; he thanks her
    await ok(as(h, 'robin').send('PUT', `/api/wishes/${w.id}/named`, { named: true }));
    const named = ((await ok(as(h, 'alex').get('/api/home'))).json().thanks as { wish: W; from: { id: string }[] }[]).find((x) => x.wish.id === w.id);
    expect(named?.from.map((f) => f.id)).toEqual(['p_robin']);
    await ok(as(h, 'alex').send('PUT', `/api/wishes/${w.id}/thanks`, { text: 'Thank you!' }));
    // Robin: on her "You gave", no longer hers to change or remove
    const gave = (await ok(as(h, 'robin').get('/api/home'))).json().gave as { wish: W }[];
    expect(gave.find((x) => x.wish.id === w.id)?.wish).toMatchObject({ state: 'offlist', canEdit: false });
    // nor its picture; each refusal is one its route declares (review of 5.5, 1)
    const tries = [
      ['editWish', 'PATCH', '', { name: 'Changed' }], ['setPicture', 'PUT', '/picture', { image: asImage(jpeg()) }],
      ['removePicture', 'DELETE', '/picture', undefined], ['removeWish', 'DELETE', '', undefined],
    ] as const;
    for (const [operationId, method, sub, body] of tries) {
      const r = await as(h, 'robin').send(method, `/api/wishes/${w.id}${sub}`, body);
      expect([r.statusCode, r.json().code], operationId).toEqual([409, 'offlist_had']);
      expectValid(ops.find((o) => o.op.operationId === operationId)!, 409, r.json());
    }
    expect(h.db.select().from(t.wishPicture).where(eq(t.wishPicture.wishId, w.id)).all()).toHaveLength(1);
    // a kid still never reads it
    for (const who of ['mia', 'leo'] as const) expect((await ok(as(h, who).get('/api/people/p_alex'))).body).not.toContain(w.id);
  });

  it('given to Mia, her parent Sam reads it on her thank-yous, as for any gift', async () => {
    const h = await home();
    const w = await bring(h, 'robin', 'p_mia', { celebrationId: 'c_xmas' });
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}/claim`, { state: 'given' }));
    at(h, AFTER);
    for (const who of ['mia', 'sam'] as const) {
      const thanks = (await ok(as(h, who).get('/api/home'))).json().thanks as { wish: W }[];
      expect(thanks.map((x) => x.wish.id), who).toContain(w.id);
    }
  });
});

describe('while its adder\'s draws are sealed (reset, not confirmed yet)', () => {
  it('to Robin it reads as anyone\'s and every write on it is the 404 of no wish; she brings nothing to a draw partner, and others as before (review of 5.5, 3)', async () => {
    const h = await home();
    withDraws(h.db);
    const w = await bring(h, 'robin', 'p_alex', { celebrationId: 'c_xmas' });
    h.db.update(t.draw).set({ drawnAt: T0.toISOString() }).where(eq(t.draw.id, 'd_xmas')).run();
    h.db.update(t.person).set({ drawsSealedAt: T0.toISOString() }).where(eq(t.person.id, 'p_robin')).run();
    const seen = (await pageOf(h, 'robin', 'p_alex')).find((x) => x.id === w.id);
    expect(seen).toMatchObject({ state: 'offlist', addedBy: null, canEdit: false });
    expect(seen?.gift?.mine).toBeNull();
    expect(seen?.gift?.claims.map((c) => c.giver)).toEqual([null]);
    const tries = [
      ['PATCH', `/api/wishes/${w.id}`, { name: 'Changed' }], ['DELETE', `/api/wishes/${w.id}`, undefined],
      ['PUT', `/api/wishes/${w.id}/picture`, { image: asImage(jpeg()) }], ['DELETE', `/api/wishes/${w.id}/picture`, undefined],
      ['PATCH', `/api/wishes/${w.id}/claim`, { state: 'bought' }], ['DELETE', `/api/wishes/${w.id}/claim`, undefined],
    ] as const;
    for (const [method, url, body] of tries) {
      const r = await as(h, 'robin').send(method, url, body);
      expect([r.statusCode, r.json().code], `${method} ${url}`).toEqual([404, 'no_such_wish']);
    }
    const more = await as(h, 'robin').send('POST', '/api/people/p_alex/offlist', { text: 'More honey' });
    expect([more.statusCode, more.json().code]).toEqual([404, 'no_such_person']);
    // her home's "You're giving" leaves it out, and nothing changed
    expect(JSON.stringify((await ok(as(h, 'robin').get('/api/home'))).json().giving ?? [])).not.toContain(w.id);
    expect(rowsOf(h, w.id)).toEqual({ wish: { state: 'offlist', name: 'A jar of honey', addedBy: 'p_robin' }, claims: [{ giverId: 'p_robin', quantity: 1, state: 'claimed' }] });
    // Quinn is in no draw of hers: she brings him something as before
    await bring(h, 'robin', 'p_quinn');
  });
});

describe('in a live draw, a claim like any other', () => {
  it('once Robin marks an off-list gift for Sam bought, the host can no longer draw again or remove the draw (review of 5.5)', async () => {
    const h = await home();
    withDraws(h.db);
    const DRAW = '/api/celebrations/c_xmas/draw';
    expect((await as(h, 'alex').send('POST', `${DRAW}/run`)).statusCode).toBe(200);
    expect((await as(h, 'sam').send('POST', `${DRAW}/open`)).statusCode).toBe(200);
    const w = await bring(h, 'robin', 'p_sam', { celebrationId: 'c_xmas' });
    const canRedraw = async () => (await ok(as(h, 'alex').get(DRAW))).json().canRedraw as boolean;
    // claimed only: nothing bought yet
    expect(await canRedraw()).toBe(true);
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}/claim`, { state: 'bought' }));
    expect(await canRedraw()).toBe(false);
    for (const [method, url] of [['POST', `${DRAW}/run`], ['DELETE', DRAW]] as const) {
      const r = await as(h, 'alex').send(method, url);
      expect([r.statusCode, r.json().code], `${method} ${url}`).toEqual([409, 'draw_gift_bought']);
    }
  });

  it('an off-list gift bought for the host is not the host\'s to learn: their own are left out', async () => {
    const h = await home();
    withDraws(h.db);
    const DRAW = '/api/celebrations/c_xmas/draw';
    await ok(as(h, 'alex').send('POST', `${DRAW}/run`));
    await ok(as(h, 'sam').send('POST', `${DRAW}/open`));
    const w = await bring(h, 'robin', 'p_alex', { celebrationId: 'c_xmas' });
    await ok(as(h, 'robin').send('PATCH', `/api/wishes/${w.id}/claim`, { state: 'bought' }));
    expect((await ok(as(h, 'alex').get(DRAW))).json().canRedraw).toBe(true);
  });
});

describe('the property: nobody it is hidden from can tell it is there', () => {
  // For each person it may be for (a grown-up, a kid with a parent, a kid with none) and each grown-up who may bring it
  // (one who keeps nobody, the kid's parent, an admin): the person's answers, every kid's and every guest's are byte for
  // byte those of a twin household without it, at the moment it is added and on the day itself; and some grown-up other
  // than its person reads it, so the comparison is not empty by accident.
  const CASES: [Who, string][] = [['robin', 'p_alex'], ['sam', 'p_mia'], ['alex', 'p_leo'], ['robin', 'p_mia']];
  it.each(CASES)('%s brings something for %s', async (adder, personId) => {
    const [a, b] = [await home(), await home()];
    const w = await bring(a, adder, personId, { celebrationId: 'c_xmas' });
    // its adder opened Keepsake in both (an admin reads when each person last did, slice 1.12)
    await ok(as(b, adder).get('/api/home'));
    const owner = personId.slice(2) as Who;
    const hidden = [...new Set<Who | Guest>([owner, 'mia', 'leo', ...Object.keys(GUESTS) as Guest[]])];
    for (const who of hidden) expect(await reads(a, who), `${who}, the day it is added`).toEqual(await reads(b, who));
    const shown = (['alex', 'sam', 'robin', 'quinn'] as const).filter((x) => x !== owner);
    for (const who of shown) {
      expect((await ok(as(a, who).get(`/api/people/${personId}`))).body, who).toContain(w.id);
      // the same visit in the twin: an admin reads when each person last opened Keepsake (slice 1.12)
      await ok(as(b, who).get(`/api/people/${personId}`));
    }
    const day = new Date('2026-12-24T12:00:00.000Z');
    at(a, day); at(b, day);
    for (const who of hidden) expect(await reads(a, who), `${who}, on the day`).toEqual(await reads(b, who));
  }, 120_000);
});
