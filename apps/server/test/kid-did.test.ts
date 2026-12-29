// Kids act alone, parents are told (slice 4.6a, ADR 0018). A kid's removal of a wish tells the kid's parents (the admins
// when none is set) at the next tick, a `kid_did` notice that names the wish and can put it back; each parent's
// `kid_notices` switch, on by default, turns it off for them. Whoever has a gift on the wish hears of it only at the
// morning batch (`claim_lost`), so no giver's phone lights up just after the kid's tap; a parent who gives to their kid
// hears once, by `kid_did`. A removal put back before the batch tells no giver; one no longer standing is dropped from
// every notice. The parents' notices and pushes are the same whether or not anyone had a gift on it, and so is
// everything the kid reads. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { KID_DID_PER_DAY } from '../src/notices/kid-did';
import { tell } from '../src/notices/notices';
import { PEOPLE, as, makeHome, ok, pin, setNow, type Home, type Who } from './m4';
import { sessionCookie } from './helpers';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const BATCH = new Date('2026-12-02T08:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

type N = { id: string; kind: string; did: string | null; person: { id: string } | null; wish: { id: string; name: string } | null; celebration: { id: string } | null; read: boolean };
const notices = async (h: Home, who: Who) => { await h.built.pusher.idle(); return (await ok(as(h, who).get('/api/notices'))).json().notices as N[]; };
const ours = async (h: Home, who: Who) => (await notices(h, who)).filter((n) => n.kind === 'kid_did' || n.kind === 'claim_lost');
const pushed = async (h: Home, who: Who) => { await h.built.pusher.idle(); return h.pushes.get(`p_${who}`) ?? 0; };
const morning = async (h: Home, at: Date) => {
  setNow(at);
  for (const p of PEOPLE) h.cookies[p] = sessionCookie(h.db, `p_${p}`);
  h.built.morning(at);
  await h.built.pusher.idle();
};
const BIKE = { id: 'w_mia_bike', name: 'A red bike' };
const remove = (h: Home, who: Who, wish: string) => ok(as(h, who).send('DELETE', `/api/wishes/${wish}`));
const claim = (h: Home, who: Who, wish: string) => ok(as(h, who).send('PUT', `/api/wishes/${wish}/claim`, { quantity: 1 }));
const kidNotices = (h: Home, who: Who, on: boolean) => ok(as(h, who).send('PATCH', '/api/me/settings', { kidNotices: on }));
/** The `kid_did` rows made for someone, listed or not. */
const kidDidRows = (h: Home, who: Who) => h.db.select().from(t.notice).where(and(eq(t.notice.personId, `p_${who}`), eq(t.notice.kind, 'kid_did'))).all();

describe('a kid\'s removal tells the kid\'s parents at the next tick', () => {
  it('Mia\'s parent, with the wish, and a push; nobody else; Leo, who has no parent set, tells the admins', async () => {
    const h = await home();
    await remove(h, 'mia', 'w_mia_bike');
    expect(await ours(h, 'sam')).toEqual([expect.objectContaining({ kind: 'kid_did', did: 'removed', person: { id: 'p_mia', name: 'Mia' }, wish: BIKE, celebration: null, read: false })]);
    expect(await pushed(h, 'sam')).toBe(1);
    for (const who of ['alex', 'robin', 'mia', 'leo', 'quinn', 'uma'] as const) {
      expect(await ours(h, who), who).toEqual([]);
      expect(await pushed(h, who), who).toBe(0);
    }
    // A waiting wish removed is told too: Leo has no parents set, so his wishes wait for the admins, who hear of it.
    await remove(h, 'leo', 'w_leo_kite');
    expect((await ours(h, 'alex')).map((n) => [n.kind, n.person?.id, n.wish?.id])).toEqual([['kid_did', 'p_leo', 'w_leo_kite']]);
    expect(await ours(h, 'sam')).toHaveLength(1);
  });

  it('a parent who turned "what my kids do" off is not told, and is told again once it is back on', async () => {
    const h = await home();
    await ok(as(h, 'sam').send('PATCH', '/api/me/settings', { kidNotices: false }));
    await remove(h, 'mia', 'w_mia_bike');
    expect(await ours(h, 'sam')).toEqual([]);
    expect(await pushed(h, 'sam')).toBe(0);
    await ok(as(h, 'sam').send('PATCH', '/api/me/settings', { kidNotices: true }));
    await remove(h, 'mia', 'w_mia_slime');
    expect((await ours(h, 'sam')).map((n) => n.wish?.id)).toEqual(['w_mia_slime']);
  });

  // From slice 5.1b a parent's removal of a listed wish writes a `claim_lost` row for its givers (outcomes.test.ts), and
  // nothing for the parents: no `kid_did`.
  it('only a kid\'s own removal tells the parents: a parent removing the kid\'s wish nobody gives deletes it and tells nobody', async () => {
    const h = await home();
    await remove(h, 'sam', 'w_mia_bike');
    for (const who of PEOPLE) expect(await ours(h, who), who).toEqual([]);
    expect(h.db.select({ kind: t.pendingNotice.kind }).from(t.pendingNotice).all()).toEqual([{ kind: 'claim_lost' }]);
    await morning(h, BATCH);
    for (const who of PEOPLE) expect(await ours(h, who), who).toEqual([]);
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, 'w_mia_bike')).get()).toBeUndefined();
  });

  it('"Put it back" from the notice lists it again and the notice goes; "Fine" marks it seen and leaves it under "Removed by"', async () => {
    const h = await home();
    await remove(h, 'mia', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_slime');
    // within a day, notices are listed by id, which says nothing of which came first
    const both = await ours(h, 'sam');
    expect(both.map((n) => n.wish?.id).sort()).toEqual(['w_mia_bike', 'w_mia_slime']);
    const slime = both.find((n) => n.wish?.id === 'w_mia_slime');
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    expect((await ours(h, 'sam')).map((n) => n.wish?.id)).toEqual(['w_mia_slime']);
    await ok(as(h, 'sam').send('POST', '/api/notices/read', { id: slime!.id }));
    expect(await ours(h, 'sam')).toEqual([expect.objectContaining({ wish: { id: 'w_mia_slime', name: 'Glitter slime kit' }, read: true })]);
    expect((await ok(as(h, 'sam').get('/api/people/p_mia'))).json().removed.map((w: { id: string }) => w.id)).toEqual(['w_mia_slime']);
  });

  it('a removal put back before the tick tells nobody and lights no phone (4.6a review, finding 5)', async () => {
    const h = await home();
    await remove(h, 'mia', 'w_mia_bike');
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    expect(await ours(h, 'sam')).toEqual([]);
    expect(await pushed(h, 'sam')).toBe(0);
    expect(kidDidRows(h, 'sam')).toEqual([]);
  });

  it('a notice whose removal no longer stands is dropped: put back by the other keeper, removed again (the new one is told), or purged', async () => {
    const h = await home();
    await remove(h, 'leo', 'w_leo_kite');
    expect(await ours(h, 'alex')).toHaveLength(1);
    await ok(as(h, 'alex').send('POST', '/api/wishes/w_leo_kite/restore'));
    expect(await ours(h, 'alex')).toEqual([]);
    setNow(new Date(T0.getTime() + 60_000));
    await remove(h, 'leo', 'w_leo_kite');
    const again = await ours(h, 'alex');
    expect(again.map((n) => n.wish?.id)).toEqual(['w_leo_kite']);
    h.db.delete(t.wish).where(eq(t.wish.id, 'w_leo_kite')).run();
    expect(await ours(h, 'alex')).toEqual([]);
  });
});

describe('whoever has a gift on it is told at the morning batch, never at the next tick', () => {
  it('Robin\'s claim: nothing and no push until the batch, then `claim_lost` with the wish; the parent who gives nothing is not told it', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_bike');
    expect(await ours(h, 'robin')).toEqual([]);
    expect(await pushed(h, 'robin')).toBe(0);
    await morning(h, BATCH);
    expect(await ours(h, 'robin')).toEqual([expect.objectContaining({ kind: 'claim_lost', did: null, person: { id: 'p_mia', name: 'Mia' }, wish: BIKE, read: false })]);
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['kid_did']);
    for (const who of ['alex', 'mia', 'leo', 'quinn', 'uma'] as const) expect(await ours(h, who), who).toEqual([]);
    // Released: the gift is no longer theirs, so the notice points at nothing they may see.
    await ok(as(h, 'robin').send('DELETE', '/api/wishes/w_mia_bike/claim'));
    expect(await ours(h, 'robin')).toEqual([]);
  });

  it('a share and the group gift\'s starter are told too; a parent who gives to their kid hears once, by `kid_did`, unless their switch is off', async () => {
    const h = await home();
    await ok(as(h, 'robin').send('POST', '/api/wishes/w_mia_bike/group', { targetMinor: 20000 }));
    await ok(as(h, 'quinn').send('PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 5000 }));
    await ok(as(h, 'sam').send('PUT', '/api/wishes/w_mia_bike/group/share', { amountMinor: 5000 }));
    await remove(h, 'mia', 'w_mia_bike');
    await morning(h, BATCH);
    expect((await ours(h, 'robin')).map((n) => n.kind)).toEqual(['claim_lost']);
    expect((await ours(h, 'quinn')).map((n) => n.kind)).toEqual(['claim_lost']);
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['kid_did']);
    // Sam turns his kid notices off: the next removal tells him as a giver, at the batch.
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    await ok(as(h, 'sam').send('PATCH', '/api/me/settings', { kidNotices: false }));
    await remove(h, 'mia', 'w_mia_bike');
    await morning(h, new Date(BATCH.getTime() + 86_400_000));
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['claim_lost']);
  });

  it('put back before the batch tells no giver; removed, put back and removed again tells them once', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_bike');
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    await morning(h, BATCH);
    expect(await ours(h, 'robin')).toEqual([]);
    const day2 = new Date(BATCH.getTime() + 3_600_000);
    setNow(day2);
    await remove(h, 'mia', 'w_mia_bike');
    await ok(as(h, 'sam').send('POST', '/api/wishes/w_mia_bike/restore'));
    setNow(new Date(day2.getTime() + 60_000));
    await remove(h, 'mia', 'w_mia_bike');
    await morning(h, new Date(BATCH.getTime() + 86_400_000));
    expect((await ours(h, 'robin')).map((n) => n.kind)).toEqual(['claim_lost']);
  });

  it('a wish removed while it waited for a parent tells no giver: they did not see it then either', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_mia_bike');
    // A kid's new picture sends a listed wish back to a parent (ADR 0013): claimed, then waiting.
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await remove(h, 'mia', 'w_mia_bike');
    await morning(h, BATCH);
    expect(await ours(h, 'robin')).toEqual([]);
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['kid_did']);
  });
});

describe('who `kid_did` told is who `claim_lost` leaves out, whatever changed before the batch (4.6a review, finding 2)', () => {
  it('a parent whose switch was off at the tick and on at the batch hears once, as a giver', async () => {
    const h = await home();
    await kidNotices(h, 'sam', false);
    await claim(h, 'sam', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_bike');
    expect(await ours(h, 'sam')).toEqual([]);
    await kidNotices(h, 'sam', true);
    await morning(h, BATCH);
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['claim_lost']);
  });

  it('a parent told at the tick who turns the switch off before the batch is not told again', async () => {
    const h = await home();
    await claim(h, 'sam', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_bike');
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['kid_did']);
    await kidNotices(h, 'sam', false);
    await morning(h, BATCH);
    expect((await ours(h, 'sam')).map((n) => n.kind)).toEqual(['kid_did']);
  });

  it('a giver made the kid\'s parent between the tick and the batch was told nothing yet, so hears as a giver', async () => {
    const h = await home();
    await claim(h, 'robin', 'w_mia_bike');
    await remove(h, 'mia', 'w_mia_bike');
    expect(await ours(h, 'robin')).toEqual([]);
    await ok(as(h, 'alex').send('PUT', '/api/people/p_mia/managers', { managerIds: ['p_sam', 'p_robin'] }));
    await morning(h, BATCH);
    expect((await ours(h, 'robin')).map((n) => n.kind)).toEqual(['claim_lost']);
  });
});

describe('a kid alone cannot crowd a parent\'s other news out of the list (4.6a review, finding 1)', () => {
  it(`150 removals in a day: ${KID_DID_PER_DAY} told, one push, a new admin the same day still listed; the next day tells again`, async () => {
    const h = await home();
    tell(h.db, ['p_sam'], 'new_admin', 'p_alex', '2026-12-01');
    const ids = Array.from({ length: 150 }, (_, i) => `w_mia_x${String(i).padStart(3, '0')}`);
    h.db.insert(t.wish).values(ids.map((id, i) => ({ id, personId: 'p_mia', name: `Thing ${i}`, state: 'listed' as const, position: 10 + i, addedBy: 'p_mia', createdAt: T0.toISOString(), updatedAt: T0.toISOString() }))).run();
    for (const id of ids) await remove(h, 'mia', id);
    const listed = await notices(h, 'sam');
    expect(listed.filter((n) => n.kind === 'new_admin')).toHaveLength(1);
    expect(listed.filter((n) => n.kind === 'kid_did')).toHaveLength(KID_DID_PER_DAY);
    expect(kidDidRows(h, 'sam')).toHaveLength(KID_DID_PER_DAY);
    expect(await pushed(h, 'sam')).toBe(1);
    // the rest are on Mia's page, under "Removed by"
    expect((await ok(as(h, 'sam').get('/api/people/p_mia'))).json().removed).toHaveLength(100);
    setNow(new Date(T0.getTime() + 86_400_000));
    await remove(h, 'mia', 'w_mia_bike');
    await h.built.pusher.idle();
    expect(kidDidRows(h, 'sam')).toHaveLength(KID_DID_PER_DAY + 1);
  });

  it('notices that point at nothing are dropped before the list is cut, so an older one still shows', async () => {
    const h = await home();
    tell(h.db, ['p_sam'], 'new_admin', 'p_alex', '2026-11-30');
    for (let i = 0; i < 120; i++) tell(h.db, ['p_sam'], 'kid_did', `a_gone_${i}`, '2026-12-01');
    expect((await notices(h, 'sam')).map((n) => n.kind)).toEqual(['new_admin']);
  });
});

describe('nothing of a gift shows in what the parents or the kid are told', () => {
  it('twin households, one with Robin\'s claim: the parent\'s notices and pushes, and every answer of the kid, are the same', async () => {
    const [plain, claimed] = [await home(), await home()];
    await claim(claimed, 'robin', 'w_mia_bike');
    // A notice's id hashes its subject, the removal's audit row, whose id is new in each household.
    const told = async (h: Home) => JSON.stringify((await notices(h, 'sam')).map(({ id: _id, ...n }) => n));
    const seen = async (h: Home) => {
      setNow(T0);
      await remove(h, 'mia', 'w_mia_bike');
      // the same work for the request in both: one pending `kid_did` and one `claim_lost`, whoever gives it
      const pending = h.db.select({ kind: t.pendingNotice.kind, people: t.pendingNotice.people }).from(t.pendingNotice).all();
      const tick = { sam: await told(h), pushes: [await pushed(h, 'sam'), await pushed(h, 'mia')] };
      await morning(h, BATCH);
      const kid: string[] = [];
      for (const u of ['/api/notices', '/api/home', '/api/people/p_mia', '/api/people/p_mia?for=c_mia', '/api/celebrations/c_mia']) kid.push(`${u} ${(await as(h, 'mia').get(u)).body}`);
      return { pending, tick, sam: await told(h), pushes: [await pushed(h, 'sam'), await pushed(h, 'mia')], kid };
    };
    const [a, b] = [await seen(claimed), await seen(plain)];
    expect(a).toEqual(b);
    expect(a.pending).toEqual([{ kind: 'kid_did', people: null }, { kind: 'claim_lost', people: null }]);
  });
});
