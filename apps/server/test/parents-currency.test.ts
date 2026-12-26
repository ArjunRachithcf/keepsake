// Slice 1.4, the server's part: a kid's parents changed on Family settings are audited (`managers_changed`) and whoever
// is newly made a parent is told (`parent_made`, while they still are one); an admin's household answer says how many
// prices keep their numbers when the currency changes, counting only the prices that admin sees.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { fakeWebAuthn, household, ORIGIN, sessionCookie, standalone } from './helpers';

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

  it('a refused change writes nothing: a grown-up who is no admin, a kid as a parent', async () => {
    expect((await parents('p_sam', 'p_mia', ['p_sam', 'p_robin'])).statusCode).toBe(403);
    expect((await parents('p_alex', 'p_mia', ['p_leo'])).statusCode).toBe(400);
    expect(audits('p_mia')).toEqual([]);
    expect(await told('p_robin')).toEqual([]);
  });
});

describe('how many prices keep their numbers', () => {
  beforeEach(() => {
    for (const id of ['w_alex_tent', 'w_sam_book', 'w_mia_bike', 'w_sug_for_mia']) db.update(t.wish).set({ priceMinor: 2500, priceCurrency: 'CHF' }).where(eq(t.wish.id, id)).run();
  });
  const prices = async (who: string) => (await send(who, 'GET', '/household')).json().prices;

  it('an admin reads the prices they see: not a suggestion for a kid whose parent is someone else', async () => {
    expect(await prices('p_alex')).toBe(3);
  });

  it('nobody but an admin reads it', async () => {
    expect(await prices('p_sam')).toBeNull();
    expect(await prices('p_mia')).toBeNull();
  });

  it('a currency must be one the runtime knows: three capitals are not enough', async () => {
    expect((await send('p_alex', 'PATCH', '/household', { currency: 'XYZ' })).statusCode).toBe(400);
    expect((await send('p_alex', 'PATCH', '/household', { currency: 'EUR' })).statusCode).toBe(200);
    expect((await send('p_alex', 'GET', '/household')).json()).toMatchObject({ currency: 'EUR', prices: 3 });
  });
});
