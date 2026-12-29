// What a kid sees of a suggestion (slice 4.6d, ADR 0018): a suggestion someone made for a kid reads to that kid as its
// name and picture (with its list and how many) only: never who suggested it, its price, a link (whose page shows a
// price), what it is about in their currency, its note, or "most wanted". The same keys, emptied, so the kid's every
// answer is byte for byte the same whoever suggested it and whatever they wrote. Everyone else who sees it (the kid's
// parent, the suggester) reads it whole, as does the kid a suggestion of their own for someone else. When it last
// changed reads as when it was made, so a change the kid does not read shows nothing. Once the kid says yes it waits for
// a parent as a wish of the kid's, which they may change, and reads whole to them but for who suggested it, for good:
// the wish keeps that it was a suggestion, so the suggester stays hidden after becoming one of the kid's keepers.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { ORIGIN, expectValid, household, jpeg, ops, sessionCookie, standalone } from './helpers';

const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo'] as const;
const SUG = 'w_sug_for_mia';

type Home = { db: Db; built: BuiltApp };
const homes: Home[] = [];
afterAll(async () => { for (const h of homes) await h.built.app.close(); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
afterEach(() => { vi.useRealTimers(); });

/**
 * The tests' household, francs, with exchange rates kept (so a price in euros has an "about" in francs), and Robin's
 * paint set for Mia with a picture. `wrote`: what the suggester put on it besides its name, and who suggested it.
 */
async function home(wrote: Partial<typeof t.wish.$inferInsert> = {}): Promise<Home> {
  const db = household();
  db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
  const asOf = '2026-12-09', fetchedAt = '2026-12-10T08:00:00.000Z';
  db.insert(t.fxRate).values(Object.entries({ EUR: 1, CHF: 0.9249 }).map(([code, perEur]) => ({ code, perEur, asOf, fetchedAt }))).run();
  db.update(t.wish).set({ pictureId: 'pic1', quantity: 2, celebrationId: 'c_mia', ...wrote }).where(eq(t.wish.id, SUG)).run();
  db.insert(t.wishPicture).values({ wishId: SUG, jpeg: jpeg() }).run();
  const h = { db, built: await buildApp(standalone({ KEEPSAKE_EGRESS: 'on' }), db) };
  homes.push(h);
  return h;
}
/** Everything a suggester can write on a suggestion besides its name, quantity, list and picture. */
const EVERYTHING = { link: 'https://shop.example/paints', priceMinor: 5000, priceCurrency: 'EUR', note: 'The one with 48 colours, ask me which', mostWanted: 1 };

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
type W = Record<string, unknown> & { id: string };
const suggestionOn = async (h: Home, who: string) => ((await ok(as(h, who).get('/api/home'))).json().suggestions as W[]).find((w) => w.id === SUG);

/** Every reading route a kid has, about everyone, the suggestion and its picture too, as status and body. */
const READS = ['/api/notices', '/api/home', '/api/home?for=c_xmas', '/api/home?for=c_mia', '/api/home?for=any', '/api/celebrations',
  '/api/celebrations/c_xmas', '/api/celebrations/c_mia', '/api/auth/session', '/api/household', '/api/me/settings', '/api/calendar', '/api/links',
  `/api/wishes/${SUG}/picture`, ...PEOPLE.flatMap((id) => [`/api/people/${id}`, `/api/people/${id}?for=any`])];
async function reads(h: Home, who: string): Promise<string[]> {
  const out: string[] = [];
  for (const url of READS) { const r = await as(h, who).get(url); out.push(`${url} ${r.statusCode} ${r.body}`); }
  return out;
}

describe('a kid reads a suggestion for them as its name and picture', () => {
  it('on home: name, picture, list and how many; no link, price, about, note, suggester or star', async () => {
    const h = await home(EVERYTHING);
    const bare = { id: SUG, personId: 'p_mia', celebrationId: 'c_mia', name: 'A paint set', link: null, priceMinor: null, priceCurrency: null, quantity: 2,
      note: null, mostWanted: false, picture: 'pic1', state: 'suggested', addedBy: null, canEdit: false, canApprove: true };
    const onHome = await suggestionOn(h, 'p_mia');
    expect(onHome).toMatchObject(bare);
    expect(onHome).not.toHaveProperty('approx');
    expect(onHome).not.toHaveProperty('gift');
    expectValid(ops.find((o) => o.op.operationId === 'getHome')!, 200, (await ok(as(h, 'p_mia').get('/api/home'))).json());
    // the picture is the kid's to see
    expect((await ok(as(h, 'p_mia').get(`/api/wishes/${SUG}/picture`))).json().image).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('every answer of the kid is byte for byte the same whoever suggested it and whatever they wrote', async () => {
    const robins = await home(EVERYTHING);
    const alexs = await home({ addedBy: 'p_alex' });
    const a = await reads(robins, 'p_mia'), b = await reads(alexs, 'p_mia');
    expect(a).toEqual(b);
    // and none of it is anywhere in what the kid reads
    for (const x of ['shop.example', '48 colours', 'Robin suggested', '"approx"']) expect(a.join('\n'), x).not.toContain(x);
  });

  it('the kid\'s no and its Bring back answer with the suggestion as bare as before', async () => {
    const h = await home(EVERYTHING);
    await ok(as(h, 'p_mia').send('POST', `/api/wishes/${SUG}/decline`));
    const back = (await ok(as(h, 'p_mia').send('POST', `/api/wishes/${SUG}/restore`))).json();
    expect(back).toMatchObject({ state: 'suggested', link: null, priceMinor: null, note: null, addedBy: null, mostWanted: false });
    expect(await suggestionOn(h, 'p_mia')).toMatchObject({ priceMinor: null, addedBy: null });
  });

  it('another kid does not see it at all', async () => {
    const h = await home(EVERYTHING);
    expect((await as(h, 'p_leo').get(`/api/wishes/${SUG}/picture`)).statusCode).toBe(404);
    expect(await suggestionOn(h, 'p_leo')).toBeUndefined();
  });
});

describe('everyone else reads it whole', () => {
  it('the kid\'s parent, with its price in their currency; the suggester', async () => {
    const h = await home(EVERYTHING);
    const whole = { link: EVERYTHING.link, priceMinor: 5000, priceCurrency: 'EUR', note: EVERYTHING.note, mostWanted: true, addedBy: { id: 'p_robin', name: 'Robin' } };
    const sams = ((await ok(as(h, 'p_sam').get('/api/home'))).json().toApprove as W[]).find((w) => w.id === SUG);
    expect(sams).toMatchObject({ ...whole, approx: { currency: 'CHF' } });
    const robins = ((await ok(as(h, 'p_robin').get('/api/home'))).json().suggested as W[]).find((w) => w.id === SUG);
    expect(robins).toMatchObject(whole);
  });

  it('a grown-up reads a suggestion for them whole', async () => {
    const h = await home();
    h.db.update(t.wish).set({ note: 'For the spring', priceMinor: 9000, priceCurrency: 'CHF' }).where(eq(t.wish.id, 'w_sug_for_alex')).run();
    const alexs = ((await ok(as(h, 'p_alex').get('/api/home'))).json().suggestions as W[]).find((w) => w.id === 'w_sug_for_alex');
    expect(alexs).toMatchObject({ note: 'For the spring', priceMinor: 9000, addedBy: { id: 'p_robin', name: 'Robin' } });
  });

  it('a kid reads their own suggestion for someone else whole', async () => {
    const h = await home();
    const made = (await ok(as(h, 'p_mia').send('POST', '/api/wishes', { personId: 'p_alex', name: 'A mug', priceMinor: 1200, note: 'A blue one', celebrationId: null }))).json();
    expect(made).toMatchObject({ state: 'suggested', priceMinor: 1200, note: 'A blue one' });
    expect(((await ok(as(h, 'p_mia').get('/api/home'))).json().suggested as W[]).find((w) => w.id === made.id)).toMatchObject({ priceMinor: 1200, note: 'A blue one' });
  });
});

describe('once the kid says yes, it is a wish of theirs', () => {
  it('waiting for a parent, then listed: whole to the kid, who may change it, but for who suggested it', async () => {
    const h = await home(EVERYTHING);
    const yes = (await ok(as(h, 'p_mia').send('POST', `/api/wishes/${SUG}/approve`))).json();
    expect(yes).toMatchObject({ state: 'awaiting_parent', priceMinor: 5000, note: EVERYTHING.note, link: EVERYTHING.link, canEdit: true, addedBy: null });
    expect(((await ok(as(h, 'p_sam').get('/api/home'))).json().toApprove as W[]).find((w) => w.id === SUG)).toMatchObject({ addedBy: { id: 'p_robin', name: 'Robin' } });
    await ok(as(h, 'p_sam').send('POST', `/api/wishes/${SUG}/approve`));
    const listed = ((await ok(as(h, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === SUG);
    expect(listed).toMatchObject({ state: 'listed', priceMinor: 5000, note: EVERYTHING.note, addedBy: null });
    // the kid's own save of it, as the form sends it, leaves the suggester in place for everyone else
    await ok(as(h, 'p_mia').send('PATCH', `/api/wishes/${SUG}`, { name: 'Paints', link: listed!.link, priceMinor: 5000, priceCurrency: 'EUR', quantity: 2, note: listed!.note, mostWanted: true, celebrationId: 'c_mia' }));
    expect((await ok(as(h, 'p_mia').get('/api/home'))).json().wishes.find((w: W) => w.id === SUG)).toMatchObject({ name: 'Paints', addedBy: null });
    expect(((await ok(as(h, 'p_sam').get(`/api/people/p_mia`))).json().wishes as W[]).find((w) => w.id === SUG)).toMatchObject({ addedBy: { id: 'p_robin', name: 'Robin' } });
  });

  it('the kid\'s yes and every answer after it are the same whoever suggested it, waiting and listed', async () => {
    const robins = await home(EVERYTHING);
    const alexs = await home({ ...EVERYTHING, addedBy: 'p_alex' });
    const yes = async (h: Home) => (await ok(as(h, 'p_mia').send('POST', `/api/wishes/${SUG}/approve`))).body;
    expect(await yes(robins)).toEqual(await yes(alexs));
    expect(await reads(robins, 'p_mia')).toEqual(await reads(alexs, 'p_mia'));
    for (const h of [robins, alexs]) await ok(as(h, 'p_sam').send('POST', `/api/wishes/${SUG}/approve`));
    expect(await reads(robins, 'p_mia')).toEqual(await reads(alexs, 'p_mia'));
  });

  it('brought back after a parent\'s no to the waiting wish, it still does not name the suggester to the kid', async () => {
    const h = await home(EVERYTHING);
    await ok(as(h, 'p_mia').send('POST', `/api/wishes/${SUG}/approve`));
    await ok(as(h, 'p_sam').send('POST', `/api/wishes/${SUG}/decline`));
    expect((await ok(as(h, 'p_sam').send('POST', `/api/wishes/${SUG}/restore`))).json()).toMatchObject({ state: 'awaiting_parent', addedBy: { id: 'p_robin' } });
    expect(((await ok(as(h, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === SUG)).toMatchObject({ state: 'awaiting_parent', addedBy: null });
  });

  it('the suggester made one of the kid\'s parents later is still not named to the kid, waiting or listed', async () => {
    const h = await home();
    // made through the API, so what `addWish` stores is what says it was a suggestion
    const made = (await ok(as(h, 'p_robin').send('POST', '/api/wishes', { personId: 'p_mia', name: 'A telescope', note: 'Ask me which one', celebrationId: null }))).json();
    expect(made).toMatchObject({ state: 'suggested' });
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, made.id)).get()).toMatchObject({ wasSuggestion: 1 });
    await ok(as(h, 'p_mia').send('POST', `/api/wishes/${made.id}/approve`));
    await ok(as(h, 'p_alex').send('PUT', '/api/people/p_mia/managers', { managerIds: ['p_sam', 'p_robin'] }));
    const mine = async () => ((await ok(as(h, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === made.id);
    expect(await mine()).toMatchObject({ state: 'awaiting_parent', note: 'Ask me which one', addedBy: null });
    expect((await reads(h, 'p_mia')).join('\n')).not.toMatch(/"addedBy":\{"id":"p_robin"/);
    // Robin, a parent now, sees it named and says yes to it; the kid still does not read who suggested it
    expect(((await ok(as(h, 'p_robin').get('/api/home'))).json().toApprove as W[]).find((w) => w.id === made.id)).toMatchObject({ addedBy: { id: 'p_robin' } });
    await ok(as(h, 'p_robin').send('POST', `/api/wishes/${made.id}/approve`));
    expect(await mine()).toMatchObject({ state: 'listed', addedBy: null });
    expect((await reads(h, 'p_mia')).join('\n')).not.toMatch(/"addedBy":\{"id":"p_robin"/);
  });

  it('nor once the admins keep the kid: the kid\'s parent removed, or the suggester made an admin of a kid with no parent', async () => {
    // Alex, an admin but not Mia's parent, suggested it; Mia's last parent is taken away, so the admins keep her
    const alexs = await home({ ...EVERYTHING, addedBy: 'p_alex' });
    await ok(as(alexs, 'p_mia').send('POST', `/api/wishes/${SUG}/approve`));
    await ok(as(alexs, 'p_alex').send('PUT', '/api/people/p_mia/managers', { managerIds: [] }));
    await ok(as(alexs, 'p_alex').send('POST', `/api/wishes/${SUG}/approve`));
    expect(((await ok(as(alexs, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === SUG)).toMatchObject({ state: 'listed', addedBy: null });
    expect((await reads(alexs, 'p_mia')).join('\n')).not.toMatch(/"addedBy":\{"id":"p_alex"/);
    // Robin suggested it for Mia with no parent set; Robin is made an admin after Mia's yes
    const robins = await home(EVERYTHING);
    robins.db.delete(t.manager).where(eq(t.manager.kidId, 'p_mia')).run();
    await ok(as(robins, 'p_mia').send('POST', `/api/wishes/${SUG}/approve`));
    robins.db.update(t.person).set({ role: 'admin', adminSince: '2026-12-10T09:00:00.000Z' }).where(eq(t.person.id, 'p_robin')).run();
    expect(((await ok(as(robins, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === SUG)).toMatchObject({ state: 'awaiting_parent', addedBy: null });
    expect((await reads(robins, 'p_mia')).join('\n')).not.toMatch(/"addedBy":\{"id":"p_robin"/);
  });

  it('a wish a parent added for the kid still names the parent to the kid', async () => {
    const h = await home();
    const made = (await ok(as(h, 'p_sam').send('POST', '/api/wishes', { personId: 'p_mia', name: 'A scooter', celebrationId: null }))).json();
    expect(made).toMatchObject({ state: 'listed' });
    expect(h.db.select().from(t.wish).where(eq(t.wish.id, made.id)).get()).toMatchObject({ wasSuggestion: 0 });
    expect(((await ok(as(h, 'p_mia').get('/api/home'))).json().wishes as W[]).find((w) => w.id === made.id)).toMatchObject({ addedBy: { id: 'p_sam', name: 'Sam' } });
  });
});

describe('a change the kid does not read changes nothing the kid reads', () => {
  it('the suggester changing its note, price or link a day later leaves every answer of the kid as it was', async () => {
    const h = await home(EVERYTHING);
    // read on the day of the change, so only the change can tell
    vi.setSystemTime(new Date('2026-12-11T09:00:00.000Z'));
    const before = await reads(h, 'p_mia');
    await ok(as(h, 'p_robin').send('PATCH', `/api/wishes/${SUG}`, { note: 'Or the one with 24', priceMinor: 3000, link: 'https://shop.example/paints-24', mostWanted: false }));
    expect(((await ok(as(h, 'p_robin').get('/api/home'))).json().suggested as W[]).find((w) => w.id === SUG)).toMatchObject({ note: 'Or the one with 24', updatedAt: '2026-12-11T09:00:00.000Z' });
    expect(await reads(h, 'p_mia')).toEqual(before);
  });
});
