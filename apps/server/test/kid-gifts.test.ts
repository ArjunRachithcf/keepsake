// "I'm making or buying something for {name}" (slice 4.6c, ADR 0018): a kid's own note of a gift, free text, read by
// the kid and the kid's parents (the admins when none is set), never by the person it is for, and never a claim. Every
// answer the person it is for can get, and every answer of anyone else who does not keep the kid, guests too, is byte
// for byte the answer in a twin household where no kid noted anything.
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { joinPeople } from '../src/household/kept';
import { MAX_KID_GIFT_ROWS, MAX_KID_GIFTS } from '../src/kids/kid-gifts';
import { GUESTS, as, makeHome, ok, pin, reads, type Guest, type Home, type Who } from './m4';

beforeAll(() => pin(new Date('2026-12-01T10:00:00.000Z')));
afterAll(() => { vi.useRealTimers(); });
const homes: Home[] = [];
const home = async () => { const h = await makeHome(); homes.push(h); return h; };
afterEach(async () => { for (const h of homes.splice(0)) await h.built.app.close(); });

type Note = { id: string; text: string; for: { id: string; name: string }; mine: boolean; on: string };
const making = async (h: Home, v: Who, page: string): Promise<Note[] | undefined> => (await ok(as(h, v).get(`/api/people/${page}`))).json().making;
const note = async (h: Home, kid: Who, forId: string, text: string): Promise<Note> =>
  (await ok(as(h, kid).send('POST', `/api/people/${forId}/kid-gifts`, { text }))).json();
const guests = Object.keys(GUESTS) as Guest[];

// Mia's parent is Sam; Leo has none set, so the admin (Alex) keeps him.
describe('a kid\'s note reaches the kid and their parents only', () => {
  it('a note for a grown-up: the kid on that page and their own, the kid\'s parent on the kid\'s page; nobody else reads a byte of it', async () => {
    const [a, none] = [await home(), await home()];
    const made = await note(a, 'mia', 'p_robin', '  A drawing of the lake ');
    expect(made).toEqual({ id: made.id, text: 'A drawing of the lake', for: { id: 'p_robin', name: 'Robin' }, mine: true, on: '2026-12-01' });
    // Not a ULID: the id carries no moment.
    expect(made.id).not.toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(await making(a, 'mia', 'p_robin')).toEqual([made]);
    expect(await making(a, 'mia', 'p_mia')).toEqual([made]);
    expect(await making(a, 'sam', 'p_mia')).toEqual([{ ...made, mine: false }]);
    // Nowhere else, for nobody else: not Robin, not the admin who does not keep Mia, not Leo, not a guest of Robin's list.
    for (const v of ['robin', 'alex', 'quinn', 'uma', 'leo', ...guests] as const) expect(await reads(a, v), v).toEqual(await reads(none, v));
    // Sam reads it on Mia's page only: every other page and answer is as before.
    const [sa, sn] = [await reads(a, 'sam'), await reads(none, 'sam')];
    for (const u of Object.keys(sn).filter((k) => !k.startsWith('/api/people/p_mia'))) expect(sa[u], u).toBe(sn[u]);
  }, 60_000);

  it('a note for a parent: that parent never reads it, though they keep the kid', async () => {
    const [a, none] = [await home(), await home()];
    const made = await note(a, 'mia', 'p_sam', 'A bookmark');
    expect(await making(a, 'mia', 'p_sam')).toEqual([made]);
    expect(await making(a, 'sam', 'p_mia')).toBeUndefined();
    for (const v of ['sam', 'robin', 'alex', ...guests] as const) expect(await reads(a, v), v).toEqual(await reads(none, v));
  }, 60_000);

  it('a kid with no parent set: the admins read their notes, but one for an admin', async () => {
    const [a, none] = [await home(), await home()];
    const forRobin = await note(a, 'leo', 'p_robin', 'A paper boat');
    await note(a, 'leo', 'p_alex', 'A song');
    expect(await making(a, 'alex', 'p_leo')).toEqual([{ ...forRobin, mine: false }]);
    expect((await making(a, 'leo', 'p_leo'))?.map((n) => n.text).sort()).toEqual(['A paper boat', 'A song']);
    // Sam, a parent of another kid, reads none of Leo's.
    expect(await making(a, 'sam', 'p_leo')).toBeUndefined();
    for (const v of ['robin', 'sam', 'mia', ...guests] as const) expect(await reads(a, v), v).toEqual(await reads(none, v));
  }, 60_000);

  it('a kid reads only their own notes for someone: not another kid\'s for the same person', async () => {
    const h = await home();
    await note(h, 'mia', 'p_robin', 'A bracelet');
    const leo = await note(h, 'leo', 'p_robin', 'A card');
    expect(await making(h, 'leo', 'p_robin')).toEqual([leo]);
    expect((await making(h, 'mia', 'p_robin'))?.map((n) => n.text)).toEqual(['A bracelet']);
    // Newest first: the day, then the (random) id.
    await note(h, 'mia', 'p_robin', 'A poem');
    expect((await making(h, 'mia', 'p_mia'))?.length).toBe(2);
  });

  it('never names someone the reader does not see: a parent outside the circle the kid shares with them reads nothing of it', async () => {
    const h = await home();
    // Robin leaves the circle holding everyone, for one of her own with Mia: Mia sees her, Sam does not.
    h.db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_robin')).run();
    h.db.insert(t.circle).values({ id: 'ci_r', name: 'Cousins', kind: 'kin', autoJoin: 0, createdAt: '2026-11-01T10:00:00.000Z' }).run();
    h.db.insert(t.circleMember).values([{ circleId: 'ci_r', personId: 'p_robin', steward: 0 }, { circleId: 'ci_r', personId: 'p_mia', steward: 0 }]).run();
    const made = await note(h, 'mia', 'p_robin', 'A shell');
    expect(await making(h, 'mia', 'p_mia')).toEqual([made]);
    expect(await making(h, 'sam', 'p_mia')).toBeUndefined();
    expect((await as(h, 'sam').get('/api/people/p_mia')).body).not.toContain('Robin');
    // A note for someone Mia no longer sees is not shown to her either; it is still hers to keep or remove.
    h.db.delete(t.circleMember).where(and(eq(t.circleMember.circleId, 'ci_r'), eq(t.circleMember.personId, 'p_mia'))).run();
    expect(await making(h, 'mia', 'p_mia')).toBeUndefined();
    expect((await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: 'x' })).statusCode).toBe(404);
  });
});

describe('who may note and remove', () => {
  it('only a kid notes, for someone else; grown-ups say "I\'ll get it"; 50 a kid; the text is checked', async () => {
    const h = await home();
    const code = async (v: Who, url: string, body: object) => { const r = await as(h, v).send('POST', url, body); return [r.statusCode, r.json().code]; };
    expect(await code('sam', '/api/people/p_robin/kid-gifts', { text: 'A scarf' })).toEqual([403, 'kid_gifts_kids']);
    expect(await code('alex', '/api/people/p_mia/kid-gifts', { text: 'A scarf' })).toEqual([403, 'kid_gifts_kids']);
    expect(await code('mia', '/api/people/p_mia/kid-gifts', { text: 'A scarf' })).toEqual([403, 'kid_gifts_for_others']);
    expect(await code('mia', '/api/people/p_nobody/kid-gifts', { text: 'A scarf' })).toEqual([404, 'no_such_person']);
    expect((await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: '   ' })).statusCode).toBe(400);
    expect((await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: 'x'.repeat(201) })).statusCode).toBe(400);
    expect((await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: 'x', for: 'p_sam' })).statusCode).toBe(400);
    for (let i = 0; i < MAX_KID_GIFTS; i++) h.db.insert(t.kidGift).values({ id: `kg_${i}`, kidId: 'p_mia', forId: 'p_robin', text: 'x', createdAt: new Date().toISOString() }).run();
    expect(await code('mia', '/api/people/p_sam/kid-gifts', { text: 'One more' })).toEqual([409, 'kid_gifts_full']);
    // Another kid's are counted apart.
    expect((await as(h, 'leo').send('POST', '/api/people/p_robin/kid-gifts', { text: 'A kite' })).statusCode).toBe(201);
  });

  it('removing: the kid who wrote it; to their parent, another kid, the person it is for or an admin it is a 404 like none', async () => {
    const h = await home();
    const { id } = await note(h, 'mia', 'p_robin', 'A clay cat');
    for (const v of ['sam', 'leo', 'robin', 'alex'] as const) {
      const r = await as(h, v).send('DELETE', `/api/kid-gifts/${id}`);
      expect([v, r.statusCode, r.json().code]).toEqual([v, 404, 'no_such_kid_gift']);
    }
    expect((await as(h, 'mia').send('DELETE', '/api/kid-gifts/kg_none')).statusCode).toBe(404);
    expect((await as(h, 'mia').send('DELETE', `/api/kid-gifts/${id}`)).statusCode).toBe(204);
    expect(await making(h, 'mia', 'p_robin')).toBeUndefined();
    expect((await as(h, 'mia').send('DELETE', `/api/kid-gifts/${id}`)).statusCode).toBe(404);
  });

  it('a kid who grows up still reads and removes theirs on their own page, and notes no more', async () => {
    const h = await home();
    const { id } = await note(h, 'mia', 'p_robin', 'A clay cat');
    h.db.update(t.person).set({ role: 'adult' }).where(eq(t.person.id, 'p_mia')).run();
    h.db.delete(t.manager).where(eq(t.manager.kidId, 'p_mia')).run();
    expect((await making(h, 'mia', 'p_mia'))?.map((n) => n.id)).toEqual([id]);
    expect(await making(h, 'mia', 'p_robin')).toBeUndefined();
    expect(await making(h, 'sam', 'p_mia')).toBeUndefined();
    expect((await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: 'x' })).statusCode).toBe(403);
    expect((await as(h, 'mia').send('DELETE', `/api/kid-gifts/${id}`)).statusCode).toBe(204);
  });

  it('removing a person removes the notes by them and for them', async () => {
    const h = await home();
    await note(h, 'mia', 'p_quinn', 'A drawing');
    await note(h, 'leo', 'p_mia', 'A card');
    h.db.delete(t.person).where(eq(t.person.id, 'p_quinn')).run();
    expect(h.db.select().from(t.kidGift).all().map((g) => g.text)).toEqual(['A card']);
    h.db.delete(t.person).where(eq(t.person.id, 'p_mia')).run();
    expect(h.db.select().from(t.kidGift).all()).toEqual([]);
  });

  it('"the same person?": a yes moves a note for the account to the kept person; one between the two goes', async () => {
    const h = await home();
    const at = '2026-11-01T10:00:00.000Z';
    h.db.insert(t.person).values([
      { id: 'p_kept', name: 'Ada', role: 'adult', kept: 1, createdAt: at },
      { id: 'p_acct', name: 'Ada', role: 'kid', joinCandidateOf: 'p_kept', createdAt: at },
    ]).run();
    h.db.insert(t.kidGift).values([
      { id: 'kg_for_acct', kidId: 'p_mia', forId: 'p_acct', text: 'A card', createdAt: at },
      { id: 'kg_by_acct', kidId: 'p_acct', forId: 'p_robin', text: 'A cake', createdAt: at },
      { id: 'kg_self', kidId: 'p_acct', forId: 'p_kept', text: 'For myself', createdAt: at },
    ]).run();
    joinPeople(h.db, 'p_kept', 'p_acct');
    expect(h.db.select({ id: t.kidGift.id, kid: t.kidGift.kidId, for: t.kidGift.forId }).from(t.kidGift).all().sort((x, y) => x.id.localeCompare(y.id)))
      .toEqual([{ id: 'kg_by_acct', kid: 'p_kept', for: 'p_robin' }, { id: 'kg_for_acct', kid: 'p_mia', for: 'p_kept' }]);
  });
});

describe('what counts toward the 50 (review of 4.6c, 2)', () => {
  it('a note hidden from the kid (someone they no longer see) neither fills the 50 they read nor stops them; 200 kept in all', async () => {
    const h = await home();
    // Robin in a circle of her own with Mia: Mia's note for her is hidden once Mia leaves it.
    h.db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_robin')).run();
    h.db.insert(t.circle).values({ id: 'ci_r', name: 'Cousins', kind: 'kin', autoJoin: 0, createdAt: '2026-11-01T10:00:00.000Z' }).run();
    h.db.insert(t.circleMember).values([{ circleId: 'ci_r', personId: 'p_robin', steward: 0 }, { circleId: 'ci_r', personId: 'p_mia', steward: 0 }]).run();
    await note(h, 'mia', 'p_robin', 'A shell');
    h.db.delete(t.circleMember).where(and(eq(t.circleMember.circleId, 'ci_r'), eq(t.circleMember.personId, 'p_mia'))).run();
    const at = new Date().toISOString();
    for (let i = 0; i < MAX_KID_GIFTS - 1; i++) h.db.insert(t.kidGift).values({ id: `kg_${i}`, kidId: 'p_mia', forId: 'p_sam', text: 'x', createdAt: at }).run();
    expect((await making(h, 'mia', 'p_mia'))?.length).toBe(MAX_KID_GIFTS - 1);
    // 49 on her page and one she cannot see or remove: the 50th is hers to add, then the 51st is refused.
    const last = await as(h, 'mia').send('POST', '/api/people/p_sam/kid-gifts', { text: 'The fiftieth' });
    expect(last.statusCode).toBe(201);
    expect((await making(h, 'mia', 'p_mia'))?.length).toBe(MAX_KID_GIFTS);
    const full = await as(h, 'mia').send('POST', '/api/people/p_sam/kid-gifts', { text: 'One more' });
    expect([full.statusCode, full.json().code]).toEqual([409, 'kid_gifts_full']);
    // Removing one on her page makes room again.
    expect((await as(h, 'mia').send('DELETE', '/api/kid-gifts/kg_0')).statusCode).toBe(204);
    expect((await as(h, 'mia').send('POST', '/api/people/p_sam/kid-gifts', { text: 'Again' })).statusCode).toBe(201);
    // Hidden ones still count toward the rows kept in all: 200 kept, 48 of them on her page, and nothing more fits.
    const hidden = MAX_KID_GIFT_ROWS - h.db.select().from(t.kidGift).where(eq(t.kidGift.kidId, 'p_mia')).all().length + 2;
    for (let i = 0; i < hidden; i++) h.db.insert(t.kidGift).values({ id: `kg_h${i}`, kidId: 'p_mia', forId: 'p_robin', text: 'x', createdAt: at }).run();
    for (const id of ['kg_1', 'kg_2']) expect((await as(h, 'mia').send('DELETE', `/api/kid-gifts/${id}`)).statusCode).toBe(204);
    expect((await making(h, 'mia', 'p_mia'))?.length).toBe(MAX_KID_GIFTS - 2);
    expect(h.db.select().from(t.kidGift).where(eq(t.kidGift.kidId, 'p_mia')).all().length).toBe(MAX_KID_GIFT_ROWS);
    const over = await as(h, 'mia').send('POST', '/api/people/p_sam/kid-gifts', { text: 'Over' });
    expect([over.statusCode, over.json().code]).toEqual([409, 'kid_gifts_full']);
  });
});

describe('a kid whose draw is sealed after a reset (Gate re-attack 2, Q2; review of 4.6c, 1)', () => {
  it('notes, removes and reads nothing about a draw-mate until they confirm; the same 404 as no one; the rest as ever', async () => {
    const h = await home();
    const forRobin = await note(h, 'mia', 'p_robin', 'A drawing of the lake');
    const forLeo = await note(h, 'mia', 'p_leo', 'A kite');
    const at = new Date().toISOString();
    // Christmas drawn with Mia, Robin and Sam (kids draw too), not revealed; then Mia's passkeys were reset.
    h.db.insert(t.draw).values({ id: 'd_x', celebrationId: 'c_xmas', year: 2026, rulesVersion: 1, kidsDraw: 1, createdBy: 'p_alex', createdAt: at, updatedAt: at, drawnAt: at }).run();
    for (const p of ['mia', 'robin', 'sam']) h.db.insert(t.drawParticipant).values({ id: `dp_x_${p}`, drawId: 'd_x', kind: 'person', personId: `p_${p}`, createdAt: at }).run();
    h.db.update(t.person).set({ drawsSealedAt: at }).where(eq(t.person.id, 'p_mia')).run();
    const rows = () => h.db.select().from(t.kidGift).all().map((g) => g.id).sort();
    const before = rows();
    const add = await as(h, 'mia').send('POST', '/api/people/p_robin/kid-gifts', { text: 'Another' });
    const nobody = await as(h, 'mia').send('POST', '/api/people/p_nobody/kid-gifts', { text: 'Another' });
    expect([add.statusCode, add.body]).toEqual([nobody.statusCode, nobody.body]);
    expect(add.json().code).toBe('no_such_person');
    const del = await as(h, 'mia').send('DELETE', `/api/kid-gifts/${forRobin.id}`);
    const none = await as(h, 'mia').send('DELETE', '/api/kid-gifts/kg_none');
    expect([del.statusCode, del.body]).toEqual([none.statusCode, none.body]);
    expect(del.json().code).toBe('no_such_kid_gift');
    expect(rows()).toEqual(before);
    // Her page and Robin's name only Leo's note; Leo is in no draw of hers, so his is hers to add to and remove.
    expect((await making(h, 'mia', 'p_mia'))?.map((n) => n.id)).toEqual([forLeo.id]);
    expect(await making(h, 'mia', 'p_robin')).toBeUndefined();
    expect((await as(h, 'mia').get('/api/people/p_mia')).body).not.toContain(forRobin.text);
    expect((await as(h, 'mia').send('POST', '/api/people/p_leo/kid-gifts', { text: 'A paper boat' })).statusCode).toBe(201);
    // "Yes, that was me": the note for Robin is back, to read and to remove.
    expect((await as(h, 'mia').send('POST', '/api/me/reset/confirm')).statusCode).toBe(204);
    expect((await making(h, 'mia', 'p_robin'))?.map((n) => n.id)).toEqual([forRobin.id]);
    expect((await as(h, 'mia').send('DELETE', `/api/kid-gifts/${forRobin.id}`)).statusCode).toBe(204);
  });
});
