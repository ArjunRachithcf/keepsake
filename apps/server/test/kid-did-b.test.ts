// Kids act alone, parents are told, b (slice 4.6b, ADR 0018). Beyond a removal (4.6a), a kid's change to a listed wish,
// their no to a suggestion, a change of their birthday, of their profile and of whether others read their age, a
// thank-you and signing out each tell the kid's parents (the admins when none is set) at the next tick, by `kid_did`.
// A change to a wish or to the profile is told once a day and can be undone from the notice; a no can be brought back.
// A notice is listed only while what it points at stands. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { PEOPLE, as, makeHome, ok, pin, setNow, type Home, type Who } from './m4';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const NEXT_DAY = new Date('2026-12-02T10:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); });

type N = { id: string; kind: string; did: string | null; person: { id: string; name: string } | null; wish: { id: string; name: string } | null; was: string | null; read: boolean };
const kidDid = async (h: Home, who: Who) => {
  await h.built.pusher.idle();
  return ((await ok(as(h, who).get('/api/notices'))).json().notices as N[]).filter((n) => n.kind === 'kid_did');
};
/** The first of someone's `kid_did` notices, and the rest. */
const firstOf = async (h: Home, who: Who): Promise<[N, N[]]> => { const [n, ...more] = await kidDid(h, who); expect(n, who).toBeDefined(); return [n!, more]; };
const pushed = async (h: Home, who: Who) => { await h.built.pusher.idle(); return h.pushes.get(`p_${who}`) ?? 0; };
const send = (h: Home, who: Who, method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: object) => as(h, who).send(method, url, body);
const edit = (h: Home, who: Who, wish: string, body: object) => ok(send(h, who, 'PATCH', `/api/wishes/${wish}`, body));
const wish = (h: Home, id: string) => h.db.select().from(t.wish).where(eq(t.wish.id, id)).get()!;
const profile = (h: Home, who: Who) => h.db.select().from(t.profile).where(eq(t.profile.personId, `p_${who}`)).get();
/** Nobody but these is told anything a kid did. */
const onlyTold = async (h: Home, told: Who[]) => {
  for (const who of PEOPLE.filter((p) => !told.includes(p))) expect(await kidDid(h, who), who).toEqual([]);
};

describe('a kid\'s change to a listed wish', () => {
  it('tells the kid\'s parent once a day, with the name it had, and "Undo the change" takes back the whole day\'s change', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike with a bell', note: 'With stabilisers' });
    const [n, more] = await firstOf(h, 'sam');
    expect(more).toEqual([]);
    expect(n).toMatchObject({ did: 'edited', person: { id: 'p_mia', name: 'Mia' }, wish: { id: 'w_mia_bike', name: 'A blue bike with a bell' }, was: 'A red bike', read: false });
    expect(await pushed(h, 'sam')).toBe(1);
    await onlyTold(h, ['sam']);
    // still listed: a kid's change no longer sends it back to a parent (slice 1.13)
    expect(wish(h, 'w_mia_bike').state).toBe('listed');
    expect((await send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`)).statusCode).toBe(204);
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', note: null, celebrationId: 'c_mia', state: 'listed', beforeJson: null });
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect((await send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`)).statusCode).toBe(409);
    expect(h.db.select().from(t.audit).where(eq(t.audit.action, 'wish_change_undone')).all()).toMatchObject([{ actorId: 'p_sam', subjectId: 'w_mia_bike' }]);
  });

  it('a change that keeps the name names no earlier one; a change on a later day is a new notice and the older one goes', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { note: 'Red, please' });
    expect((await kidDid(h, 'sam')).map((n) => [n.did, n.was])).toEqual([['edited', null]]);
    setNow(NEXT_DAY);
    await edit(h, 'mia', 'w_mia_bike', { name: 'A bike' });
    const [n, more] = await firstOf(h, 'sam');
    expect(more).toEqual([]);
    expect(n).toMatchObject({ was: 'A red bike', wish: { name: 'A bike' } });
    // the undo takes back that day's change only
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', note: 'Red, please' });
  });

  it('a parent\'s own change ends the undo; a kid\'s change to a waiting wish, or one that changes nothing, tells nobody', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    const [n] = await firstOf(h, 'sam');
    await edit(h, 'sam', 'w_mia_bike', { note: 'Size 20' });
    expect(wish(h, 'w_mia_bike').beforeJson).toBeNull();
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect((await send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`)).statusCode).toBe(409);
    await edit(h, 'mia', 'w_mia_slime', { name: 'Slime' });
    setNow(NEXT_DAY);
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect(h.db.select().from(t.pendingNotice).all()).toEqual([]);
  });

  it('Leo, who has no parent set, tells the admins, who may undo; nobody else may, and a parent with the switch off is not told', async () => {
    const h = await home();
    h.db.update(t.wish).set({ state: 'listed' }).where(eq(t.wish.id, 'w_leo_kite')).run();
    await edit(h, 'leo', 'w_leo_kite', { name: 'A box kite' });
    const [n] = await firstOf(h, 'alex');
    expect(n).toMatchObject({ did: 'edited', person: { id: 'p_leo' }, was: 'A dragon kite' });
    await onlyTold(h, ['alex']);
    // a notice that is not the caller's is a 404, as for none
    for (const who of ['sam', 'robin', 'leo'] as const) expect((await send(h, who, 'POST', `/api/notices/${n.id}/undo`)).statusCode, who).toBe(404);
    expect((await send(h, 'alex', 'POST', '/api/notices/nope/undo')).statusCode).toBe(404);
    await ok(send(h, 'alex', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_leo_kite').name).toBe('A dragon kite');
    await ok(send(h, 'sam', 'PATCH', '/api/me/settings', { kidNotices: false }));
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect(await pushed(h, 'sam')).toBe(0);
  });

  it('the undo is refused once the parent no longer keeps the kid', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    const [n] = await firstOf(h, 'sam');
    h.db.delete(t.manager).where(and(eq(t.manager.kidId, 'p_mia'), eq(t.manager.managerId, 'p_sam'))).run();
    h.db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_robin' }).run();
    expect((await send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`)).statusCode).toBe(409);
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect(wish(h, 'w_mia_bike').name).toBe('A blue bike');
  });
});

describe('a kid\'s no to a suggestion for them', () => {
  it('tells the parent, who may bring it back (and the notice goes); a parent\'s no tells nobody', async () => {
    const h = await home();
    expect((await send(h, 'mia', 'POST', '/api/wishes/w_sug_for_mia/decline', {})).statusCode).toBe(204);
    const [n] = await firstOf(h, 'sam');
    expect(n).toMatchObject({ did: 'declined', person: { id: 'p_mia' }, wish: { id: 'w_sug_for_mia', name: 'A paint set' }, was: null });
    await onlyTold(h, ['sam']);
    await ok(send(h, 'sam', 'POST', '/api/wishes/w_sug_for_mia/restore'));
    expect(wish(h, 'w_sug_for_mia').state).toBe('suggested');
    expect(await kidDid(h, 'sam')).toEqual([]);
    await ok(send(h, 'sam', 'POST', '/api/wishes/w_sug_for_mia/decline', {}));
    for (const who of PEOPLE) expect(await kidDid(h, who), who).toEqual([]);
  });
});

describe('a kid\'s birthday, age switch, thank-you and signing out', () => {
  it('a change of the birthday tells the parent; setting it the first time, or a parent\'s correction, tells nobody', async () => {
    const h = await home();
    await ok(send(h, 'leo', 'PUT', '/api/people/p_leo/birthday', { birthday: '2018-06-02' }));
    expect(await kidDid(h, 'alex')).toEqual([]);
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/birthday', { birthday: '2019-03-14' }));
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/birthday', { birthday: '2018-03-14' }));
    expect((await kidDid(h, 'sam')).map((n) => [n.did, n.person?.id])).toEqual([['birthday', 'p_mia']]);
    await onlyTold(h, ['sam']);
    // the parent corrects it; their notice of the kid's change stays, and nothing new is told
    await ok(send(h, 'sam', 'PUT', '/api/people/p_mia/birthday', { birthday: '2019-03-14' }));
    expect(await kidDid(h, 'sam')).toHaveLength(1);
    // the same day again changes nothing and tells nothing
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/birthday', { birthday: '2019-03-14' }));
    expect(await kidDid(h, 'sam')).toHaveLength(1);
  });

  it('the age switch: only the latest change is listed; a parent\'s change of it tells nobody', async () => {
    const h = await home();
    await ok(send(h, 'mia', 'PATCH', '/api/me/settings', { showAge: false }));
    const [first] = await firstOf(h, 'sam');
    expect(first.did).toBe('show_age');
    setNow(new Date(T0.getTime() + 60_000));
    await ok(send(h, 'mia', 'PATCH', '/api/me/settings', { showAge: true }));
    const [second, more] = await firstOf(h, 'sam');
    expect([second.did, more]).toEqual(['show_age', []]);
    expect(second.id).not.toBe(first.id);
    await ok(send(h, 'sam', 'PATCH', '/api/people/p_mia/settings', { showAge: false }));
    expect((await kidDid(h, 'sam')).map((n) => n.id)).toEqual([second.id]);
    await onlyTold(h, ['sam']);
  });

  it('a kid\'s thank-you tells the parent, the same whoever gave; a parent\'s thank-you for the kid tells nobody', async () => {
    const at = '2026-03-01T10:00:00.000Z';
    const gave = async (giver: Who) => {
      const h = await home();
      h.db.insert(t.claim).values({ id: 'cl_a', wishId: 'w_mia_bike', giverId: `p_${giver}`, quantity: 1, state: 'given', givenOn: '2026-03-01', occasionOn: '2026-03-14', revealedOn: '2026-03-15', createdAt: at, updatedAt: at }).run();
      await ok(send(h, 'mia', 'PUT', '/api/wishes/w_mia_bike/thanks', { text: 'Thank you!' }));
      return h;
    };
    const [byRobin, bySam] = [await gave('robin'), await gave('sam')];
    const said = async (h: Home) => (await kidDid(h, 'sam')).map(({ id: _id, ...n }) => n);
    expect(await said(byRobin)).toEqual([{ kind: 'kid_did', did: 'thanked', person: { id: 'p_mia', name: 'Mia' }, wish: { id: 'w_mia_bike', name: 'A red bike' }, was: null, read: false, on: '2026-12-01', celebration: null, question: null, by: null, guest: null, opensAt: null }]);
    expect(await said(bySam)).toEqual(await said(byRobin));
    expect(await pushed(bySam, 'sam')).toBe(await pushed(byRobin, 'sam'));
    await onlyTold(byRobin, ['sam']);
    const h = await home();
    h.db.insert(t.claim).values({ id: 'cl_a', wishId: 'w_mia_bike', giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-03-01', occasionOn: '2026-03-14', revealedOn: '2026-03-15', createdAt: at, updatedAt: at }).run();
    await ok(send(h, 'sam', 'PUT', '/api/wishes/w_mia_bike/thanks', { text: 'Thank you from Mia' }));
    expect(await kidDid(h, 'sam')).toEqual([]);
  });

  it('signing out: a kid\'s tells the parent; anyone else\'s does nothing', async () => {
    const h = await home();
    for (const who of ['alex', 'sam', 'robin'] as const) expect((await send(h, who, 'POST', '/api/me/signing-out')).statusCode).toBe(204);
    for (const who of PEOPLE) expect(await kidDid(h, who), who).toEqual([]);
    expect((await send(h, 'mia', 'POST', '/api/me/signing-out')).statusCode).toBe(204);
    expect((await kidDid(h, 'sam')).map((n) => [n.did, n.person?.id])).toEqual([['signed_out', 'p_mia']]);
    await onlyTold(h, ['sam']);
  });
});

describe('a kid\'s change to their profile', () => {
  it('tells the parent at most once a day, Undo takes back the day\'s changes; a parent may change a signed-in kid\'s profile, which ends the undo', async () => {
    const h = await home();
    await ok(send(h, 'sam', 'PUT', '/api/people/p_mia/profile', { sizes: [{ label: 'Shoes', value: '31' }], likes: ['Horses'] }));
    expect(await kidDid(h, 'sam')).toEqual([]);
    const before = profile(h, 'mia')!;
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Horses', 'Slime'] }));
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { pleaseNo: ['Socks'] }));
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { sizes: [{ label: 'Shoes', value: '33' }] }));
    const [n, more] = await firstOf(h, 'sam');
    expect(more).toEqual([]);
    expect(n).toMatchObject({ did: 'profile', person: { id: 'p_mia' }, wish: null });
    expect(await pushed(h, 'sam')).toBe(1);
    await onlyTold(h, ['sam']);
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(profile(h, 'mia')).toEqual({ ...before, beforeJson: null });
    expect(await kidDid(h, 'sam')).toEqual([]);
    // a change by the kid, then the parent's own: nothing left to undo
    setNow(NEXT_DAY);
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Dragons'] }));
    const [m] = await firstOf(h, 'sam');
    await ok(send(h, 'sam', 'PUT', '/api/people/p_mia/profile', { likes: ['Dragons', 'Kites'] }));
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect((await send(h, 'sam', 'POST', `/api/notices/${m.id}/undo`)).statusCode).toBe(409);
    // a kid sending the same again changes nothing and tells nothing
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Dragons', 'Kites'] }));
    expect(await kidDid(h, 'sam')).toEqual([]);
  });
});

describe('what a kid did, never more than the cap a day', () => {
  it('all of a kid\'s acts count together toward KID_DID_PER_DAY', async () => {
    const h = await home();
    for (let i = 0; i < 12; i++) {
      setNow(new Date(T0.getTime() + i * 1000));
      await ok(send(h, 'mia', 'POST', '/api/me/signing-out'));
    }
    expect(await kidDid(h, 'sam')).toHaveLength(10);
  });
});
