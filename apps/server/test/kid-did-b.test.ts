// Kids act alone, parents are told, b (slice 4.6b, ADR 0018). Beyond a removal (4.6a), a kid's change to a listed wish,
// their no to a suggestion, a change of their birthday, of their profile and of whether others read their age, a
// thank-you and signing out each tell the kid's parents (the admins when none is set) at the next tick, by `kid_did`.
// A change to a wish or to the profile is told once a day and can be undone from the notice; a no can be brought back.
// A notice is listed only while what it points at stands. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { getPerson } from '../src/household/people';
import { relabelOdd } from '../src/money/odd-prices';
import { sessionCookie } from './helpers';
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
    // the undo takes back both days' changes: the earlier day's notice is gone, its change with it (4.6b review, finding 1)
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', note: null, beforeJson: null });
  });

  it('a rename one day and a note the next: the one notice still names the old name, and Undo brings it back (4.6b review, finding 1)', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'Slime' });
    expect((await kidDid(h, 'sam')).map((n) => [n.did, n.was, n.wish?.name])).toEqual([['edited', 'A red bike', 'Slime']]);
    setNow(NEXT_DAY);
    await edit(h, 'mia', 'w_mia_bike', { note: 'Green slime' });
    const [n, more] = await firstOf(h, 'sam');
    expect([n.did, n.was, n.wish?.name, more]).toEqual(['edited', 'A red bike', 'Slime', []]);
    expect(await pushed(h, 'sam')).toBe(2);
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', note: null, state: 'listed', beforeJson: null });
    // a kid's change back to what the parents accepted leaves nothing to undo, and tells nothing
    setNow(new Date(NEXT_DAY.getTime() + 86_400_000));
    await edit(h, 'mia', 'w_mia_bike', { name: 'A bike' });
    await edit(h, 'mia', 'w_mia_bike', { name: 'A red bike' });
    // the day's run stays as a marker that stands for nothing (`keptAfter`)
    expect(JSON.parse(wish(h, 'w_mia_bike').beforeJson!)).toMatchObject({ was: { name: 'A red bike' }, now: { name: 'A red bike' } });
    expect(await kidDid(h, 'sam')).toEqual([]);
  });

  it('a kid changing a wish back and forth leaves one audit row and one notice a day, never one per round trip (4.6b review)', async () => {
    const h = await home();
    const rows = () => h.db.select().from(t.audit).where(eq(t.audit.action, 'wish_kid_edited')).all().length;
    for (let i = 0; i < 20; i++) await edit(h, 'mia', 'w_mia_bike', { name: i % 2 === 0 ? 'A blue bike' : 'A red bike' });
    expect(rows()).toBe(1);
    expect(await kidDid(h, 'sam')).toEqual([]);
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    expect(rows()).toBe(1);
    const [n, more] = await firstOf(h, 'sam');
    expect([n.was, more]).toEqual(['A red bike', []]);
    // the next day: one more row, however often
    setNow(NEXT_DAY);
    for (let i = 0; i < 20; i++) await edit(h, 'mia', 'w_mia_bike', { name: i % 2 === 0 ? 'A green bike' : 'A blue bike' });
    expect(rows()).toBe(2);
    const [m] = await firstOf(h, 'sam');
    expect(h.db.select().from(t.pendingNotice).all()).toEqual([]);
    await ok(send(h, 'sam', 'POST', `/api/notices/${m.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', beforeJson: null });
  });

  it('a save that changes nothing keeps the kid\'s notice, a keeper\'s too; a wish whose day passed keeps "was for" (4.6b review)', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    const [n] = await firstOf(h, 'sam');
    // the form sends every field as it reads
    const w = wish(h, 'w_mia_bike');
    const form = { name: w.name, link: w.link, priceMinor: w.priceMinor, quantity: w.quantity, note: w.note, mostWanted: w.mostWanted === 1, celebrationId: w.celebrationId };
    await edit(h, 'sam', 'w_mia_bike', form);
    expect((await kidDid(h, 'sam')).map((x) => x.id)).toEqual([n.id]);
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', beforeJson: null });
    // its celebration passed (celebrations.ts settles it): the kid's save of the same tells nothing and keeps what it was for
    h.db.update(t.wish).set({ wasFor: 'c_mia', celebrationId: null }).where(eq(t.wish.id, 'w_mia_bike')).run();
    setNow(NEXT_DAY);
    await edit(h, 'mia', 'w_mia_bike', { ...form, name: 'A red bike', celebrationId: null });
    expect(wish(h, 'w_mia_bike')).toMatchObject({ wasFor: 'c_mia', celebrationId: null, beforeJson: null });
    expect(await kidDid(h, 'sam')).toEqual([]);
    // moving it does clear it
    await edit(h, 'sam', 'w_mia_bike', { celebrationId: 'c_mia' });
    expect(wish(h, 'w_mia_bike')).toMatchObject({ wasFor: null, celebrationId: 'c_mia' });
  });

  it('Undo leaves what someone else wrote since the kid\'s change, and a part they wrote is no longer the kid\'s (4.6b review, finding 2)', async () => {
    const h = await home();
    const alex = getPerson(h.db, 'p_alex')!;
    h.db.update(t.wish).set({ priceMinor: 5000, priceCurrency: 'CHF' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    await edit(h, 'mia', 'w_mia_bike', { note: 'With a bell' });
    // an admin relabels its price (money/odd-prices.ts), which never clears the kid's run
    relabelOdd(h.db, alex, 'w_mia_bike', 'EUR', new Set(['w_mia_bike']));
    const [n] = await firstOf(h, 'sam');
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ note: null, priceMinor: 5000, priceCurrency: 'EUR', beforeJson: null });
    // the kid changes the price, the admin relabels it again: nothing of the kid's change is left, so no notice and no undo
    await edit(h, 'mia', 'w_mia_bike', { priceMinor: 4000, priceCurrency: 'EUR' });
    const [m] = await firstOf(h, 'sam');
    relabelOdd(h.db, alex, 'w_mia_bike', 'CHF', new Set(['w_mia_bike']));
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect((await send(h, 'sam', 'POST', `/api/notices/${m.id}/undo`)).statusCode).toBe(409);
    expect(wish(h, 'w_mia_bike')).toMatchObject({ priceMinor: 4000, priceCurrency: 'CHF' });
    // the kid's next change: the admin's price is what the parents accepted, and Undo leaves it
    await edit(h, 'mia', 'w_mia_bike', { name: 'A bike' });
    const [o] = await firstOf(h, 'sam');
    await ok(send(h, 'sam', 'POST', `/api/notices/${o.id}/undo`));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ name: 'A red bike', priceMinor: 4000, priceCurrency: 'CHF' });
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

  it('a parent\'s yes to a wish a new picture sent back ends the undo: the notice does not come back (4.6b final review)', async () => {
    const h = await home();
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    const [n] = await firstOf(h, 'sam');
    // a kid's new picture sends a listed wish back to a parent (pictures.ts, ADR 0013); the notice goes while it waits
    h.db.update(t.wish).set({ state: 'awaiting_parent' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    expect(await kidDid(h, 'sam')).toEqual([]);
    await edit(h, 'mia', 'w_mia_bike', { note: 'With a bell' });
    await ok(send(h, 'sam', 'POST', '/api/wishes/w_mia_bike/approve'));
    expect(wish(h, 'w_mia_bike')).toMatchObject({ state: 'listed', name: 'A blue bike', note: 'With a bell', beforeJson: null });
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect((await send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`)).statusCode).toBe(409);
    expect(wish(h, 'w_mia_bike').name).toBe('A blue bike');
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
    expect(await said(byRobin)).toEqual([{ kind: 'kid_did', did: 'thanked', person: { id: 'p_mia', name: 'Mia' }, wish: { id: 'w_mia_bike', name: 'A red bike' }, was: null, word: null, read: false, on: '2026-12-01', celebration: null, question: null, by: null, guest: null, opensAt: null }]);
    expect(await said(bySam)).toEqual(await said(byRobin));
    expect(await pushed(bySam, 'sam')).toBe(await pushed(byRobin, 'sam'));
    await onlyTold(byRobin, ['sam']);
    const h = await home();
    h.db.insert(t.claim).values({ id: 'cl_a', wishId: 'w_mia_bike', giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2026-03-01', occasionOn: '2026-03-14', revealedOn: '2026-03-15', createdAt: at, updatedAt: at }).run();
    await ok(send(h, 'sam', 'PUT', '/api/wishes/w_mia_bike/thanks', { text: 'Thank you from Mia' }));
    expect(await kidDid(h, 'sam')).toEqual([]);
  });

  it('a kid\'s sign-out everywhere, or a sign-out the server sees, tells the parent once; a grown-up\'s tells nobody (4.6b review, finding 3)', async () => {
    const h = await home();
    for (const [who, url] of [['alex', '/api/me/sessions/end'], ['robin', '/api/me/sessions/end'], ['robin', '/api/auth/sign-out']] as const) {
      expect((await send(h, who, 'POST', url)).statusCode, who).toBe(204);
      h.cookies[who] = sessionCookie(h.db, `p_${who}`);
    }
    for (const who of PEOPLE) expect(await kidDid(h, who), who).toEqual([]);
    expect((await send(h, 'mia', 'POST', '/api/me/sessions/end')).statusCode).toBe(204);
    h.cookies.mia = sessionCookie(h.db, 'p_mia');
    expect((await kidDid(h, 'sam')).map((n) => [n.did, n.person?.id])).toEqual([['signed_out', 'p_mia']]);
    await onlyTold(h, ['sam']);
    // Leo, standalone: the page tells first, then signs out; one sign-out is told once
    const signedOut = () => h.db.select().from(t.audit).where(and(eq(t.audit.action, 'kid_signed_out'), eq(t.audit.actorId, 'p_leo'))).all();
    expect((await send(h, 'leo', 'POST', '/api/me/signing-out')).statusCode).toBe(204);
    expect((await send(h, 'leo', 'POST', '/api/auth/sign-out')).statusCode).toBe(204);
    expect(signedOut()).toHaveLength(1);
    h.cookies.leo = sessionCookie(h.db, 'p_leo');
    expect((await kidDid(h, 'alex')).map((n) => n.did)).toEqual(['signed_out']);
    // an older page that only signs out still tells
    setNow(new Date(T0.getTime() + 11 * 60_000));
    expect((await send(h, 'leo', 'POST', '/api/auth/sign-out')).statusCode).toBe(204);
    expect(signedOut()).toHaveLength(2);
    expect((await kidDid(h, 'alex')).map((n) => n.did)).toEqual(['signed_out', 'signed_out']);
  });

  it('a kid looping a repeated act leaves at most a day\'s worth of rows (4.6b review, finding 4)', async () => {
    const h = await home();
    const rows = (action: string) => h.db.select().from(t.audit).where(and(eq(t.audit.action, action as 'kid_signed_out'), eq(t.audit.actorId, 'p_mia'))).all().length;
    for (let i = 0; i < 50; i++) await ok(send(h, 'mia', 'POST', '/api/me/signing-out'));
    expect(rows('kid_signed_out')).toBe(1);
    for (let i = 1; i <= 12; i++) {
      setNow(new Date(T0.getTime() + i * 11 * 60_000));
      await ok(send(h, 'mia', 'POST', '/api/me/signing-out'));
      await ok(send(h, 'mia', 'PATCH', '/api/me/settings', { showAge: i % 2 === 0 }));
      await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/birthday', { birthday: i % 2 === 0 ? '2019-03-14' : '2018-03-14' }));
    }
    expect([rows('kid_signed_out'), rows('show_age_kid_changed'), rows('birthday_kid_changed')]).toEqual([10, 10, 10]);
    // the acts themselves are done all the same
    expect(h.db.select().from(t.person).where(eq(t.person.id, 'p_mia')).get()!.showAge).toBe(1);
    // a day later, a sign-out is told again
    setNow(new Date(T0.getTime() + 26 * 3600_000));
    await ok(send(h, 'mia', 'POST', '/api/me/signing-out'));
    expect(rows('kid_signed_out')).toBe(11);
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

describe('a kid\'s change to their profile, across days and around a keeper (4.6b review, findings 1 and 2)', () => {
  it('a change one day and another the next: Undo on the one notice takes back both', async () => {
    const h = await home();
    const before = profile(h, 'mia');
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Slime'] }));
    setNow(NEXT_DAY);
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { sizes: [{ label: 'Shoes', value: '33' }] }));
    const [n, more] = await firstOf(h, 'sam');
    expect([n.did, more]).toEqual(['profile', []]);
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    const after = profile(h, 'mia')!;
    expect([after.likesJson, after.sizesJson, after.beforeJson]).toEqual([before?.likesJson ?? '[]', before?.sizesJson ?? '[]', null]);
  });
});

describe('a kid\'s change to their profile and back (4.6b review)', () => {
  it('a change and its revert the same day tell nothing and leave the date as it was; toggling leaves one audit row a day', async () => {
    const h = await home();
    await ok(send(h, 'sam', 'PUT', '/api/people/p_mia/profile', { likes: ['Horses'] }));
    const before = profile(h, 'mia')!;
    setNow(new Date(T0.getTime() + 60_000));
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Horses', 'Slime'] }));
    setNow(new Date(T0.getTime() + 120_000));
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Horses'] }));
    expect(profile(h, 'mia')).toMatchObject({ likesJson: before.likesJson, likesUpdatedAt: before.likesUpdatedAt });
    expect(await kidDid(h, 'sam')).toEqual([]);
    const rows = () => h.db.select().from(t.audit).where(eq(t.audit.action, 'profile_kid_changed')).all().length;
    for (let i = 0; i < 20; i++) await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: i % 2 === 0 ? ['Kites'] : ['Horses'] }));
    expect(rows()).toBe(1);
    expect(await kidDid(h, 'sam')).toEqual([]);
    expect(h.db.select().from(t.pendingNotice).all()).toEqual([]);
    // a change left standing is told once, and Undo brings the part back with its date
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Kites'] }));
    expect(rows()).toBe(1);
    const [n] = await firstOf(h, 'sam');
    expect(n.did).toBe('profile');
    await ok(send(h, 'sam', 'POST', `/api/notices/${n.id}/undo`));
    expect(profile(h, 'mia')).toEqual({ ...before, beforeJson: null });
  });
});

describe('what a kid did, never more than the cap a day', () => {
  it('all of a kid\'s acts count together toward KID_DID_PER_DAY', async () => {
    const h = await home();
    // ten sign-outs, a change of the profile and of a wish: twelve acts, ten notices
    for (let i = 0; i < 10; i++) {
      setNow(new Date(T0.getTime() + i * 11 * 60_000));
      await ok(send(h, 'mia', 'POST', '/api/me/signing-out'));
    }
    await ok(send(h, 'mia', 'PUT', '/api/people/p_mia/profile', { likes: ['Slime'] }));
    await edit(h, 'mia', 'w_mia_bike', { name: 'A blue bike' });
    expect(await kidDid(h, 'sam')).toHaveLength(10);
    expect(h.db.select().from(t.pendingNotice).all()).toEqual([]);
  });
});
