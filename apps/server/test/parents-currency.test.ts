// Slice 1.4, the server's part: a kid's parents changed on Family settings are audited (`managers_changed`) and whoever
// is newly made a parent is told (`parent_made`, while they still are one, once per kid); an admin's household answer
// says how many amounts keep their numbers when the currency changes (wish prices, group-gift targets, draw budgets),
// counting only what that admin sees.
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone, withDraws } from './helpers';

// Alex is an admin, Sam and Robin grown-ups, Mia (Sam's) and Leo kids.
let built: BuiltApp;
let db: Db;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() }); });
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'PUT' | 'PATCH', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const parents = (who: string, kid: string, managerIds: string[]) => send(who, 'PUT', `/people/${kid}/managers`, { managerIds });
const audits = (kid: string) => db.select().from(t.audit).where(eq(t.audit.subjectId, kid)).all().map((a) => [a.actorId, a.action]);
const told = async (who: string) => {
  await built.pusher.idle();
  const r = await send(who, 'GET', '/notices');
  return (r.json().notices as { kind: string; person: { id: string } | null; by: { id: string } | null }[])
    .filter((n) => n.kind === 'parent_made').map((n) => [n.person?.id, n.by?.id]);
};

describe('a kid\'s parents, ticked by an admin', () => {
  it('making Robin a parent of Mia is audited, and Robin is told who did it; Sam, already one, and Alex are not', async () => {
    const r = await parents('p_alex', 'p_mia', ['p_sam', 'p_robin']);
    expect(r.statusCode, r.body).toBe(200);
    expect(audits('p_mia')).toEqual([['p_alex', 'managers_changed']]);
    expect(await told('p_robin')).toEqual([['p_mia', 'p_alex']]);
    expect(await told('p_sam')).toEqual([]);
    expect(await told('p_alex')).toEqual([]);
  });

  it('an admin who ticks themself is not told of it', async () => {
    expect((await parents('p_alex', 'p_leo', ['p_alex'])).statusCode).toBe(200);
    expect(audits('p_leo')).toEqual([['p_alex', 'managers_changed']]);
    expect(await told('p_alex')).toEqual([]);
  });

  it('taking a parent off is audited and tells nobody; the notice of one made a parent goes once they are none', async () => {
    await parents('p_alex', 'p_mia', ['p_sam', 'p_robin']);
    expect(await told('p_robin')).toHaveLength(1);
    expect((await parents('p_alex', 'p_mia', ['p_sam'])).statusCode).toBe(200);
    expect(audits('p_mia')).toEqual([['p_alex', 'managers_changed'], ['p_alex', 'managers_changed']]);
    expect(await told('p_robin')).toEqual([]);
    expect(await told('p_sam')).toEqual([]);
  });

  it('the same parents again changes nothing and writes nothing', async () => {
    expect((await parents('p_alex', 'p_mia', ['p_sam'])).statusCode).toBe(200);
    expect(audits('p_mia')).toEqual([]);
  });

  it('a tick undone and done again while the first is unread tells nothing new; once read, the latest only shows', async () => {
    const rows = () => db.select().from(t.notice).where(and(eq(t.notice.personId, 'p_robin'), eq(t.notice.kind, 'parent_made'))).all();
    await parents('p_alex', 'p_mia', ['p_sam', 'p_robin']);
    await parents('p_alex', 'p_mia', ['p_sam']);
    await parents('p_alex', 'p_mia', ['p_sam', 'p_robin']);
    expect(await told('p_robin')).toEqual([['p_mia', 'p_alex']]);
    expect(rows()).toHaveLength(1);
    db.update(t.notice).set({ readAt: new Date().toISOString() }).where(eq(t.notice.personId, 'p_robin')).run();
    await parents('p_alex', 'p_mia', ['p_sam']);
    await parents('p_alex', 'p_mia', ['p_sam', 'p_robin']);
    await built.pusher.idle();
    expect(rows()).toHaveLength(2);
    const shown = (await send('p_robin', 'GET', '/notices')).json() as { notices: { kind: string; read: boolean }[]; unread: number };
    expect(shown.notices.filter((n) => n.kind === 'parent_made')).toEqual([expect.objectContaining({ read: false })]);
  });

  it('a refused change writes nothing: a grown-up who is no admin, a kid as a parent', async () => {
    expect((await parents('p_sam', 'p_mia', ['p_sam', 'p_robin'])).statusCode).toBe(403);
    expect((await parents('p_alex', 'p_mia', ['p_leo'])).statusCode).toBe(400);
    expect(audits('p_mia')).toEqual([]);
    expect(await told('p_robin')).toEqual([]);
  });
});

describe('how many amounts keep their numbers', () => {
  beforeEach(() => {
    for (const id of ['w_alex_tent', 'w_sam_book', 'w_mia_bike', 'w_sug_for_mia']) db.update(t.wish).set({ priceMinor: 2500, priceCurrency: 'CHF' }).where(eq(t.wish.id, id)).run();
  });
  const amounts = async (who: string) => (await send(who, 'GET', '/household')).json().amounts;

  it('an admin reads the prices and group-gift targets they see: not a suggestion for a kid whose parent is someone else', async () => {
    // three prices, and the group gift for Sam's pan that Alex organises
    expect(await amounts('p_alex')).toBe(4);
  });

  it('a draw budget counts, so a household with only a budget is asked too', async () => {
    withDraws(db);
    db.update(t.wish).set({ priceMinor: null, priceCurrency: null }).run();
    db.delete(t.groupGift).run();
    expect(await amounts('p_alex')).toBe(0);
    db.update(t.draw).set({ budgetMinor: 5000, budgetCurrency: 'CHF' }).where(eq(t.draw.id, 'd_xmas')).run();
    expect(await amounts('p_alex')).toBe(1);
  });

  it('only this year\'s budget of a celebration counts: past years\' draws show no budget anywhere', async () => {
    withDraws(db);
    db.update(t.wish).set({ priceMinor: null, priceCurrency: null }).run();
    db.delete(t.groupGift).run();
    const year = db.select().from(t.draw).where(eq(t.draw.id, 'd_xmas')).get()!.year;
    db.update(t.draw).set({ budgetMinor: 5000, budgetCurrency: 'CHF' }).where(eq(t.draw.id, 'd_xmas')).run();
    for (const back of [1, 2, 3]) {
      db.insert(t.draw).values({ id: `d_xmas_${back}`, celebrationId: 'c_xmas', year: year - back, rulesVersion: 1, budgetMinor: 4000, budgetCurrency: 'CHF', createdBy: 'p_alex', createdAt: '2026-01-01T07:00:00.000Z', updatedAt: '2026-01-01T07:00:00.000Z' }).run();
    }
    expect((await send('p_alex', 'GET', '/celebrations/c_xmas/draw')).json()).toMatchObject({ year, budgetMinor: 5000 });
    expect(await amounts('p_alex')).toBe(1);
  });

  it('a group gift its admin may not see (one for their own wish) is not counted', async () => {
    db.update(t.person).set({ role: 'admin' }).where(eq(t.person.id, 'p_sam')).run();
    // Sam sees all four prices (the suggestion for Mia too: he is her parent), not the group gift for his own pan
    expect(await amounts('p_sam')).toBe(4);
  });

  it('nobody but an admin reads it', async () => {
    expect(await amounts('p_sam')).toBeNull();
    expect(await amounts('p_mia')).toBeNull();
  });

  it('a currency must be one the runtime knows: three capitals are not enough', async () => {
    expect((await send('p_alex', 'PATCH', '/household', { currency: 'XYZ' })).statusCode).toBe(400);
    expect((await send('p_alex', 'PATCH', '/household', { currency: 'EUR' })).statusCode).toBe(200);
    expect((await send('p_alex', 'GET', '/household')).json()).toMatchObject({ currency: 'EUR', amounts: 4 });
  });
});
