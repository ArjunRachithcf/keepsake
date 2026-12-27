// The Gate re-attack's probes on PR #15 (surprise R1–R4), kept as tests: each one failed before its fix.
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { createSession } from '../src/auth/sessions';
import * as t from '../src/db/schema';
import { ORIGIN, fakeWebAuthn, household, sessionCookie, standalone, withDraws } from './helpers';
import { as, makeHome, ok, pin, setNow, type Home } from './m4';
import { refusal } from '../src/errors';
import { noticeId } from '../src/notices/notices';

const T0 = new Date('2026-12-01T10:00:00.000Z');
beforeAll(() => pin(T0));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
const apps: BuiltApp[] = [];
afterEach(async () => { setNow(T0); for (const h of homes.splice(0)) await h.built.app.close(); for (const a of apps.splice(0)) await a.app.close(); });

describe('R3: an imported reservation that was given stays given', () => {
  it('Robin received an imported Given gift (her thank-yous show it); an admin\'s release is refused and it stays off her list', async () => {
    const h = await home();
    const csv = ['Person,Item,Link,Priority,Status,Bought by,Price,Occasion,Notes', 'Robin,A teapot,,,Given,Grandpa Joe,,Christmas,', 'Robin,A scarf,,,Reserved,Grandpa Joe,,Christmas,'].join('\n');
    await ok(as(h, 'alex').send('POST', '/api/import', { csv, people: {}, occasions: {} }));
    const named = (name: string) => h.db.select().from(t.wish).where(eq(t.wish.name, name)).get()!.id;
    const scarf = named('A scarf');
    // Before the day, as after it, a given one stays: only one nobody has given yet is released.
    const teapot = named('A teapot');
    expect((await as(h, 'alex').send('DELETE', `/api/wishes/${teapot}/imported-claim`)).json()).toEqual(refusal('reservation_stays'));
    setNow(new Date('2026-12-26T10:00:00.000Z'));
    for (const p of ['alex', 'robin'] as const) h.cookies[p] = sessionCookie(h.db, `p_${p}`);
    const before = (await ok(as(h, 'robin').get('/api/home'))).body;
    expect(JSON.parse(before).thanks.some((x: { wish: { id: string } }) => x.wish.id === teapot)).toBe(true);
    const rel = await as(h, 'alex').send('DELETE', `/api/wishes/${teapot}/imported-claim`);
    expect([rel.statusCode, rel.json()]).toEqual([409, refusal('reservation_stays')]);
    expect((await ok(as(h, 'robin').get('/api/home'))).body).toBe(before);
    expect((await as(h, 'alex').send('DELETE', `/api/wishes/${scarf}/imported-claim`)).statusCode).toBe(204);
  });
});

async function sealedSam() {
    const NOW = new Date().toISOString();
    const db = withDraws(household());
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    // Robin is Mia's parent here, so Sam may write ideas and ask questions for whoever he draws.
    db.update(t.manager).set({ managerId: 'p_robin' }).where(eq(t.manager.kidId, 'p_mia')).run();
    const mates = ['p_alex', 'p_robin', 'p_mia'];
    for (const p of mates) {
      db.insert(t.wish).values({ id: `w_${p}_xmas`, personId: p, celebrationId: 'c_xmas', name: 'A puzzle', quantity: 3, state: 'listed', position: 9, addedBy: p, createdAt: NOW, updatedAt: NOW }).run();
      db.insert(t.wish).values({ id: `w_${p}_bike`, personId: p, celebrationId: 'c_xmas', name: 'A bike', quantity: 1, state: 'listed', position: 10, addedBy: p, createdAt: NOW, updatedAt: NOW }).run();
    }
    db.insert(t.passkey).values({ id: 'pk-p_sam', personId: 'p_sam', publicKey: Buffer.from([1]), label: 'x', createdAt: NOW }).run();
    const built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() }); apps.push(built);
    const fresh = (p: string) => `__Host-keepsake_session=${createSession(db, p, p === 'p_alex' ? 'pk1' : `pk-${p}`).token}`;
    const send = (method: 'POST' | 'PUT' | 'GET' | 'PATCH' | 'DELETE', url: string, cookie: string, payload?: object) => built.app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie } });
    await ok(send('POST', '/api/celebrations/c_xmas/draw/run', fresh('p_alex')));
    const sam0 = fresh('p_sam');
    await ok(send('POST', '/api/celebrations/c_xmas/draw/open', sam0));
    const receiver = (await ok(send('GET', '/api/celebrations/c_xmas/draw', sam0))).json().mine.receiver.id as string;
    await ok(send('PUT', `/api/wishes/w_${receiver}_xmas/claim`, sam0, { quantity: 1 }));
    await ok(send('POST', `/api/wishes/w_${receiver}_bike/group`, sam0, { targetMinor: 20000 }));
    await ok(send('PUT', `/api/wishes/w_${receiver}_bike/group/share`, sam0, { amountMinor: 500 }));
    await ok(send('POST', `/api/people/${receiver}/ideas`, sam0, { text: 'Gloves' }));
    await ok(send('POST', `/api/people/${receiver}/questions`, sam0, { text: 'Which size?' }));
    // The reset (one admin, a day later), the invite, the enrolment: an admin is now Sam on a new device.
    await send('POST', '/api/people/p_sam/passkeys/reset', fresh('p_alex'));
    db.update(t.passkeyReset).set({ notBefore: new Date(Date.now() - 1000).toISOString() }).run();
    await ok(send('POST', '/api/people/p_sam/passkeys/reset', fresh('p_alex')));
    const inv = (await ok(send('POST', '/api/people/p_sam/invites', fresh('p_alex')))).json();
    const o = (await send('POST', '/api/auth/enrol/options', '', { token: inv.url.split('#')[1] })).json();
    await ok(send('POST', '/api/auth/enrol/verify', '', { challengeId: o.challengeId, response: { id: 'cred-new', challenge: o.options.challenge }, label: 'New phone' }));
    const pk = db.select().from(t.passkey).where(eq(t.passkey.personId, 'p_sam')).get()!.id;
    const sam = () => `__Host-keepsake_session=${createSession(db, 'p_sam', pk).token}`;
    expect((await ok(send('GET', '/api/celebrations/c_xmas/draw', sam()))).json().mine).toMatchObject({ sealed: true, receiver: null });
    return { db, built, send, sam, receiver, mates };
}

describe('R2: while the draw is sealed after a reset, nothing of the person\'s own points at whom they drew', () => {
  it('Sam opened, claimed, chipped in, wrote an idea and asked his receiver; reset and unconfirmed, no answer marks any of it his', async () => {
    const { db, send, sam, receiver, mates } = await sealedSam();
    void receiver;
    const pages = async () => Promise.all(mates.map(async (p) => (await ok(send('GET', `/api/people/${p}`, sam()))).body));
    for (const [i, body] of (await pages()).entries()) {
      expect([mates[i], body.includes('"mine":true'), body.includes('"canManage":true'), body.includes('Which size?'), body.includes('"myShareMinor":500')]).toEqual([mates[i], false, false, false, false]);
    }
    expect((await ok(send('GET', '/api/home', sam()))).json()).toMatchObject({ gave: [], suggested: [] });
    // After the day (a draw revealed never), a gift he gave is not among his, and its thank-you does not reach him.
    db.update(t.claim).set({ state: 'given', givenOn: '2026-12-20' }).where(eq(t.claim.giverId, 'p_sam')).run();
    setNow(new Date('2026-12-27T10:00:00.000Z'));
    expect((await ok(send('GET', '/api/home', sam()))).json()).toMatchObject({ gave: [], thanked: [] });
    // Confirmed: all of it is his again.
    await ok(send('POST', '/api/me/reset/confirm', sam()));
    expect((await ok(send('GET', '/api/home', sam()))).json().gave).toHaveLength(1);
  });
});

describe('while sealed, a question answered with a wish a kid removed names it no more than his list shows it (slice 1.13)', () => {
  it('his claim on it or none, the question reads alike: no wish; confirmed, the one he claimed is named again', async () => {
    const { db, send, sam, receiver } = await sealedSam();
    const NOW = new Date().toISOString();
    db.insert(t.wish).values({ id: `w_${receiver}_kite`, personId: receiver, celebrationId: 'c_xmas', name: 'A puzzle', quantity: 3, state: 'listed', position: 11, addedBy: receiver, createdAt: NOW, updatedAt: NOW }).run();
    // Alex asked twice; each was answered with a wish: the one Sam claimed, and a twin of it nobody claimed.
    const answered = { personId: receiver, askerId: 'p_alex', text: 'Which one?', askedAt: '2026-11-20T10:00:00.000Z', deliverAt: '2026-11-21T08:00:00.000Z', state: 'answered' as const, answeredAt: '2026-11-22T10:00:00.000Z' };
    db.insert(t.question).values([{ ...answered, id: 'q_claimed', answerWishId: `w_${receiver}_xmas` }, { ...answered, id: 'q_plain', answerWishId: `w_${receiver}_kite` }]).run();
    const questions = async () => {
      const qs = (await ok(send('GET', `/api/people/${receiver}`, sam()))).json().questions as { id: string; wish: { id: string; name: string } | null }[];
      return ['q_claimed', 'q_plain'].map((id) => qs.find((q) => q.id === id)!);
    };
    const named = (q: { wish: { name: string } | null }) => q.wish?.name ?? null;
    expect((await questions()).map(named)).toEqual(['A puzzle', 'A puzzle']);
    db.update(t.wish).set({ state: 'removed', removedAt: NOW, removedBy: receiver, removedFrom: 'listed' }).where(eq(t.wish.personId, receiver)).run();
    const [claimed, plain] = await questions();
    expect({ ...claimed, id: 'q' }).toEqual({ ...plain, id: 'q' });
    expect(claimed!.wish).toBeNull();
    // Confirmed: his promise is his again, and so is its name.
    await ok(send('POST', '/api/me/reset/confirm', sam()));
    expect((await questions()).map(named)).toEqual(['A puzzle', null]);
  });
});

describe('R1: "enough" is no quick oracle: the target is locked once anyone chipped in, and a share changes 3 times a day', () => {
  const group = async (h: Home) => (await ok(as(h, 'alex').get('/api/people/p_sam'))).json().wishes.find((w: { id: string }) => w.id === 'w_sam_pan').gift.group as { enough: boolean; targetMinor: number };
  it.each([3100, 4999, 1])('Robin puts in %i; Alex\'s binary search over his own share stops after 3 writes a day', async (robin) => {
    const h = await home();
    await ok(as(h, 'robin').send('PUT', '/api/wishes/w_sam_pan/group/share', { amountMinor: robin }));
    const target = (await group(h)).targetMinor;
    let lo = 1, hi = target, writes = 0, refused = 0;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const r = await as(h, 'alex').send('PUT', '/api/wishes/w_sam_pan/group/share', { amountMinor: mid });
      if (r.statusCode !== 200) { refused++; expect(r.json()).toEqual(refusal('share_changes_today')); break; }
      writes++;
      if ((await group(h)).enough) hi = mid; else lo = mid + 1;
    }
    expect([writes, refused]).toEqual([3, 1]);
    // Taking it back is a change too, and counts the same day; the next day there are 3 again.
    expect((await as(h, 'alex').send('DELETE', '/api/wishes/w_sam_pan/group/share')).statusCode).toBe(409);
    setNow(new Date('2026-12-02T10:00:00.000Z'));
    for (const p of ['alex', 'robin'] as const) h.cookies[p] = sessionCookie(h.db, `p_${p}`);
    expect((await as(h, 'alex').send('DELETE', '/api/wishes/w_sam_pan/group/share')).statusCode).toBe(204);
  });

  it.each([3100, 7999])('Robin puts in %i; Alex (the organizer) cannot move the target down to find the total', async (robin) => {
    const h = await home();
    await ok(as(h, 'robin').send('PUT', '/api/wishes/w_sam_pan/group/share', { amountMinor: robin }));
    const r = await as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 4000 });
    expect([r.statusCode, r.json()]).toEqual([409, refusal('target_raise_starter')]);
    // Only up, and only by whoever started it.
    expect((await as(h, 'robin').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 9000 })).statusCode).toBe(403);
    expect((await ok(as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 9000 }))).json().gift.group.targetMinor).toBe(9000);
    expect((await as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 8999 })).statusCode).toBe(409);
  });
});

describe('re-attack 2, Q3: the organizer raises the target once a day, and the sharers hear of each raise', () => {
  it('target 80; Robin 31, Alex 60; Alex raising a franc at a time stops after one raise a day; Robin is told at the batch', async () => {
    const h = await home();
    await ok(as(h, 'robin').send('PUT', '/api/wishes/w_sam_pan/group/share', { amountMinor: 3100 }));
    await ok(as(h, 'alex').send('PUT', '/api/wishes/w_sam_pan/group/share', { amountMinor: 6000 }));
    expect((await as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 8100 })).statusCode).toBe(200);
    const again = await as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 8200 });
    expect([again.statusCode, again.json()]).toEqual([409, refusal('target_raised_today')]);
    const told = async (who: 'robin' | 'alex') => (await ok(as(h, who).get('/api/notices'))).json().notices.filter((n: { kind: string }) => n.kind === 'target_raised').map((n: { person: { id: string } }) => n.person.id);
    await h.built.pusher.idle();
    expect(await told('robin')).toEqual([]);
    h.built.pusher.batch();
    await h.built.pusher.idle();
    expect([await told('robin'), await told('alex')]).toEqual([['p_sam'], []]);
    setNow(new Date('2026-12-02T10:00:00.000Z'));
    for (const p of ['alex', 'robin'] as const) h.cookies[p] = sessionCookie(h.db, `p_${p}`);
    expect((await as(h, 'alex').send('PATCH', '/api/wishes/w_sam_pan/group', { targetMinor: 8200 })).statusCode).toBe(200);
  });
});

describe('re-attack 2, Q2: while sealed, the writes on his draw-mates\' wishes say nothing of whom Sam drew', () => {
  it('every draw-mate\'s wish answers the same 404 to his claim, share and idea writes; nothing changes; his "Remind me" is sealed too', async () => {
    const { db, send, sam, receiver, mates } = await sealedSam();
    db.insert(t.reminder).values({ personId: 'p_sam', aboutId: receiver, days: 7 }).run();
    const before = JSON.stringify([db.select().from(t.claim).all(), db.select().from(t.share).all(), db.select().from(t.idea).all(), db.select().from(t.audit).all()]);
    const idea = db.select().from(t.idea).where(eq(t.idea.authorId, 'p_sam')).get()!.id;
    const seen = new Set<string>();
    for (const p of mates) {
      for (const [method, url, payload] of [['PATCH', `/api/wishes/w_${p}_xmas/claim`, { state: 'claimed' }], ['DELETE', `/api/wishes/w_${p}_xmas/claim`], ['DELETE', `/api/wishes/w_${p}_bike/group/share`], ['PUT', `/api/wishes/w_${p}_bike/group/share`, { amountMinor: 100 }]] as const) {
        const r = await send(method, url, sam(), payload as object | undefined);
        seen.add(`${method} ${url.replace(p, 'X')} ${r.statusCode} ${r.body}`);
      }
      const remind = await send('PUT', `/api/people/${p}/reminder`, sam(), { days: 3 });
      seen.add(`remind ${remind.statusCode} ${remind.body}`);
      expect((await ok(send('GET', `/api/people/${p}`, sam()))).json().reminder).toBeNull();
    }
    // One answer per route, whoever's wish it is: 404, as for a wish that is not there.
    expect([...seen].every((x) => x.includes(' 404 '))).toBe(true);
    expect(seen.size).toBe(5);
    expect((await send('DELETE', `/api/ideas/${idea}`, sam())).statusCode).toBe(404);
    expect(JSON.stringify([db.select().from(t.claim).all(), db.select().from(t.share).all(), db.select().from(t.idea).all(), db.select().from(t.audit).all()])).toBe(before);
    // Confirmed: his own again.
    await ok(send('POST', '/api/me/reset/confirm', sam()));
    expect((await send('DELETE', `/api/ideas/${idea}`, sam())).statusCode).toBe(204);
  });

  it('a sealed "Remind me" moves no other reminder\'s `next`, and its notice neither hides one nor is told while sealed (PR #58 review)', async () => {
    const { db, built, send, sam, receiver } = await sealedSam();
    // Leo is in Christmas and in no draw; Sam is in Christmas, so he hears of it a week before in any case.
    const leo = async () => (await ok(send('PUT', '/api/people/p_leo/reminder', sam(), { days: 1 }))).body;
    const alone = await leo();
    expect(JSON.parse(alone)).toMatchObject({ days: 1, next: { celebration: { id: 'c_xmas' }, date: '2026-12-24', on: '2026-12-17' } });
    // The real Sam's 30 days about his receiver (set before the reset) change nothing in the answer.
    db.insert(t.reminder).values({ personId: 'p_sam', aboutId: receiver, days: 30 }).run();
    expect(await leo()).toBe(alone);
    // While sealed, the batch tells nothing of it: no notice about his receiver, hidden or not.
    built.morning(new Date('2026-12-02T08:00:00.000Z'));
    expect(db.select().from(t.notice).where(eq(t.notice.personId, 'p_sam')).all().filter((n) => n.subjectId === 'c_xmas')).toEqual([]);
    // A notice told before the reset about his receiver (hidden from him now) does not make this Christmas told.
    const id = noticeId('p_sam', 'remind', 'c_xmas', '2026-12-24');
    db.insert(t.notice).values({ id, personId: 'p_sam', kind: 'remind', subjectId: 'c_xmas', aboutId: receiver, day: '2026-11-24', readAt: '2026-11-24T09:00:00.000Z' }).run();
    expect(await leo()).toBe(alone);
    const reminds = async () => (await ok(send('GET', '/api/notices', sam()))).json().notices.filter((n: { kind: string; celebration: { id: string } | null }) => n.kind === 'remind' && n.celebration?.id === 'c_xmas');
    expect(await reminds()).toEqual([]);
    // And it comes when that said: on the 17th his own week tells it, as his, new.
    setNow(new Date('2026-12-16T09:00:00.000Z'));
    built.morning(new Date('2026-12-16T08:00:00.000Z'));
    expect(await reminds()).toEqual([]);
    setNow(new Date('2026-12-17T09:00:00.000Z'));
    built.morning(new Date('2026-12-17T08:00:00.000Z'));
    expect(await reminds()).toMatchObject([{ person: null, on: '2026-12-24', read: false }]);
    expect(db.select().from(t.notice).where(eq(t.notice.id, id)).get()).toMatchObject({ aboutId: null, day: '2026-12-17', readAt: null });
  });
});
