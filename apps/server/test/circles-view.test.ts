// Circles behind the view layer and `canSee` (ADR 0018, slice 4.1b), in the leak sweep's household (test/leak-sweep.ts:
// circle A, the tests' household; circle B, Quinn, Uma and Kai, who share no circle with A). The sweep proves nothing of
// B reaches A through any GET; these check what each rule does on its own. Fictional names only.
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { Refused, refusal } from '../src/errors';
import { getPerson } from '../src/household/people';
import { addWish, canSee, getWish } from '../src/wishes/wishes';
import { birthdayName } from '../src/words';
import { CIRCLE_A, KAI_BIRTHDAY, LANTERN, SWAP, twoCircles } from './leak-sweep';
import { jpeg, ORIGIN, sessionCookie, standalone } from './helpers';

const INSIDE = new Date('2026-12-10T09:00:00.000Z');
const OUTSIDE = new Date('2026-10-15T09:00:00.000Z');
const who = (db: Db, id: string) => getPerson(db, id)!;
const wish = (db: Db, id: string) => getWish(db, id)!;

describe('canSee: whose a wish is comes first', () => {
  const db = twoCircles();

  it('someone in their circle sees their wishes; someone in no circle with them does not', () => {
    expect(canSee(db, who(db, 'p_uma'), wish(db, 'w_quinn_drum'))).toBe(true);
    expect(canSee(db, who(db, 'p_sam'), wish(db, 'w_quinn_drum'))).toBe(false);
    expect(canSee(db, who(db, 'p_quinn'), wish(db, 'w_sam_book'))).toBe(false);
    // An admin sees everyone; a kid's parent sees the kid's waiting wish.
    expect(canSee(db, who(db, 'p_alex'), wish(db, 'w_quinn_drum'))).toBe(true);
    expect(canSee(db, who(db, 'p_quinn'), wish(db, 'w_kai_yoyo'))).toBe(true);
  });

  it('a promise never vanishes: a share on the wish of someone they do not see keeps that one wish in view', () => {
    expect(canSee(db, who(db, 'p_uma'), wish(db, 'w_sam_pan'))).toBe(true);
    expect(canSee(db, who(db, 'p_uma'), wish(db, 'w_sam_book'))).toBe(false);
  });

  it('the co-celebrant grant: that celebration\'s listed wishes, inside its window, and only with the day', () => {
    const inside = { today: '2026-12-10' };
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'), inside)).toBe(true);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_drum'), inside)).toBe(false);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'))).toBe(false);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'), { today: '2026-10-15' })).toBe(false);
    // Sam is not one of its people; a birthday grants nothing (Uma's atlas is for hers).
    expect(canSee(db, who(db, 'p_sam'), wish(db, 'w_quinn_lantern'), inside)).toBe(false);
    expect(canSee(db, who(db, 'p_quinn'), wish(db, 'w_uma_atlas'), inside)).toBe(true);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_uma_atlas'), inside)).toBe(false);
  });

  it('the ids the caller already has give the same answers as asking `sees`', () => {
    const seen = new Set(['p_sam', 'p_alex', 'p_robin', 'p_mia', 'p_leo', 'p_gone']);
    for (const w of db.select().from(t.wish).all()) expect(canSee(db, who(db, 'p_sam'), w, { seen }), w.id).toBe(canSee(db, who(db, 'p_sam'), w));
  });

  it('suggesting goes through `sees`: someone they do not see is someone not in the household', () => {
    const input = { name: 'A kite', link: null, priceMinor: null, quantity: 1, note: null, mostWanted: false, celebrationId: null };
    let refused: unknown;
    try { addWish(db, who(db, 'p_sam'), 'p_quinn', input); } catch (e) { refused = e; }
    expect(refused instanceof Refused && `${refused.status} ${refused.code}`).toBe('404 no_such_person');
    expect(addWish(db, who(db, 'p_uma'), 'p_quinn', input).state).toBe('suggested');
  });
});

describe('the view layer: the household is the people the viewer sees', () => {
  const db = twoCircles();
  // Quinn is Mia's second parent: he keeps her, so he sees her (not her other parent, Sam); Uma becomes an admin.
  db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_quinn' }).run();
  db.update(t.person).set({ role: 'admin', adminSince: '2026-11-01T10:00:00.000Z' }).where(eq(t.person.id, 'p_uma')).run();
  db.insert(t.notice).values({ id: 'n_admin', personId: 'p_sam', kind: 'new_admin', subjectId: 'p_uma', day: '2026-12-09' }).run();
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  const get = async (as: string, url: string) => {
    const r = await app.inject({ method: 'GET', url, headers: { origin: ORIGIN, cookie: sessionCookie(db, as) } });
    return { status: r.statusCode, body: r.body, json: () => r.json() as Record<string, unknown> };
  };
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: INSIDE });
    app = (await buildApp(standalone(), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  it('lists only them, and a kid\'s parents only as far as the viewer sees them', async () => {
    const people = (await get('p_robin', '/api/household')).json().people as { id: string; managers: string[] }[];
    expect(people.map((p) => p.id).sort()).toEqual(['p_alex', 'p_gone', 'p_leo', 'p_mia', 'p_robin', 'p_sam']);
    expect(people.find((p) => p.id === 'p_mia')?.managers).toEqual(['p_sam']);
    const quinns = (await get('p_quinn', '/api/household')).json().people as { id: string; managers: string[] }[];
    expect(quinns.map((p) => p.id).sort()).toEqual(['p_kai', 'p_mia', 'p_quinn', 'p_uma']);
    expect(quinns.find((p) => p.id === 'p_mia')?.managers).toEqual(['p_quinn']);
  });

  it('someone unseen answers as someone who does not exist, on every route that takes a person', async () => {
    for (const tail of ['', '/profile', '/settings', '/reminder']) {
      const unseen = await get('p_robin', `/api/people/p_quinn${tail}`);
      const nobody = await get('p_robin', `/api/people/p_nobody${tail}`);
      expect([unseen.status, unseen.body], tail).toEqual([nobody.status, nobody.body]);
      expect(unseen.status, tail).toBe(404);
    }
  });

  it('a celebration none of whose people the viewer sees is no celebration at all; `for` it neither', async () => {
    for (const tail of ['', '/draw', '/event.ics']) {
      const unseen = await get('p_robin', `/api/celebrations/c_qhouse${tail}`);
      const nobody = await get('p_robin', `/api/celebrations/c_nobody${tail}`);
      expect([unseen.status, unseen.body], tail).toEqual([nobody.status, nobody.body]);
    }
    expect((await get('p_robin', '/api/home?for=c_qhouse')).body).toBe((await get('p_robin', '/api/home?for=c_nobody')).body);
    expect((await get('p_quinn', '/api/celebrations/c_qhouse')).status).toBe(200);
  });

  it('an admin is named to everyone in the notice that they became one, seen or not', async () => {
    const notices = (await get('p_sam', '/api/notices')).json().notices as { kind: string; person: { id: string; name: string } | null }[];
    expect(notices.find((n) => n.kind === 'new_admin')?.person).toEqual({ id: 'p_uma', name: 'Uma' });
  });

  it('outside a celebration\'s window its co-celebrants are no longer on its page', async () => {
    vi.setSystemTime(OUTSIDE);
    try {
      const page = (await get('p_robin', `/api/celebrations/${LANTERN}`)).json() as { celebration: { people: string[] } };
      expect(page.celebration.people).toEqual(['p_robin']);
    } finally {
      vi.setSystemTime(INSIDE);
    }
  });
});

describe('what the view leaves out is never lost, and what it grants works (review of 4.1b)', () => {
  const db = twoCircles();
  // The book swap's draw has Alex too: Sam, Robin and Alex of A, Uma of B; Robin never draws Uma.
  db.insert(t.celebrationPerson).values({ celebrationId: SWAP, personId: 'p_alex' }).run();
  db.insert(t.drawParticipant).values({ id: 'dp_swap_p_alex', drawId: 'd_swap', kind: 'person', personId: 'p_alex', createdAt: '2026-11-01T10:00:00.000Z' }).run();
  db.insert(t.drawExclusion).values({ drawId: 'd_swap', a: 'dp_swap_p_robin', b: 'dp_swap_p_uma' }).run();
  db.insert(t.wishPicture).values({ wishId: 'w_quinn_lantern', jpeg: jpeg() }).run();
  db.update(t.wish).set({ pictureId: 'pic_w_quinn_lantern' }).where(eq(t.wish.id, 'w_quinn_lantern')).run();
  // Sam hosts Uma's birthday (as one could before circles parted them); Robin asked about Quinn, who answered.
  db.update(t.celebration).set({ hostId: 'p_sam' }).where(eq(t.celebration.id, 'c_bu')).run();
  db.insert(t.question).values({ id: 'q_robin_quinn', personId: 'p_quinn', askerId: 'p_robin', text: 'Which colour?', askedAt: '2026-01-01T07:00:00.000Z', deliverAt: '2026-01-01T07:00:00.000Z', state: 'answered', answer: 'Red' }).run();
  db.insert(t.notice).values({ id: 'n_answered', personId: 'p_robin', kind: 'answered', subjectId: 'q_robin_quinn', day: '2026-12-09' }).run();
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  const send = async (as: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) => {
    const r = await app.inject({ method, url, payload, headers: { origin: ORIGIN, cookie: sessionCookie(db, as) } });
    return { status: r.statusCode, body: r.body, json: () => r.json() as Record<string, unknown> };
  };
  const at = (d: Date) => vi.setSystemTime(d);
  const swapPeople = () => db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, SWAP)).all().map((r) => r.personId).sort();
  const drawPeople = () => db.select().from(t.drawParticipant).where(eq(t.drawParticipant.drawId, 'd_swap')).all().map((r) => r.personId).sort();
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: OUTSIDE });
    app = (await buildApp(standalone(), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  it('1: a host who does not see someone saves the people shown to them, and nobody unseen leaves the celebration, its draw or an exclusion', async () => {
    at(OUTSIDE);
    const page = (await send('p_sam', 'GET', `/api/celebrations/${SWAP}`)).json() as { celebration: { people: string[] } };
    expect(page.celebration.people.sort()).toEqual(['p_alex', 'p_robin', 'p_sam']);
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}`, { place: 'The library', people: page.celebration.people })).status).toBe(200);
    expect(swapPeople()).toEqual(['p_alex', 'p_robin', 'p_sam', 'p_uma']);
    type Draw = { people: { id: string }[]; exclusions: { id: string }[][] };
    const draw = (await send('p_sam', 'GET', `/api/celebrations/${SWAP}/draw`)).json() as Draw;
    expect(draw.exclusions).toEqual([]);
    const sent = { budgetMinor: 2000, people: draw.people.map((p) => p.id), exclusions: draw.exclusions.map((e) => e.map((p) => p.id)) };
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, sent)).status).toBe(200);
    expect(drawPeople()).toEqual(['p_alex', 'p_robin', 'p_sam', 'p_uma']);
    expect(db.select().from(t.drawExclusion).where(eq(t.drawExclusion.drawId, 'd_swap')).all().map((e) => [e.a, e.b])).toEqual([['dp_swap_p_robin', 'dp_swap_p_uma']]);
    // Taking someone they see out still works.
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin'] })).status).toBe(200);
    expect(drawPeople()).toEqual(['p_robin', 'p_sam', 'p_uma']);
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin', 'p_alex'] })).status).toBe(200);
  });

  it('1b: a host who takes out someone they see takes out an exclusion of theirs the host could not see too (review of 4.1b, third round, 1)', async () => {
    at(OUTSIDE);
    const exclusions = () => db.select().from(t.drawExclusion).where(eq(t.drawExclusion.drawId, 'd_swap')).all();
    type Draw = { exclusions: { id: string }[][] };
    expect(((await send('p_sam', 'GET', `/api/celebrations/${SWAP}/draw`)).json() as Draw).exclusions).toEqual([]);
    expect(exclusions()).toHaveLength(1);
    // The form as sent, with the exclusions it showed (none): Robin leaves, Uma stays, Robin–Uma goes with Robin.
    const r1 = await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_alex'], exclusions: [] });
    expect(r1.status, r1.body).toBe(200);
    expect(drawPeople()).toEqual(['p_alex', 'p_sam', 'p_uma']);
    expect(exclusions()).toEqual([]);
    // Back as it was, then only the people sent: the same.
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_alex', 'p_robin'] })).status).toBe(200);
    const robin = db.select().from(t.drawParticipant).where(eq(t.drawParticipant.personId, 'p_robin')).all().find((p) => p.drawId === 'd_swap')!;
    db.insert(t.drawExclusion).values({ drawId: 'd_swap', a: robin.id, b: 'dp_swap_p_uma' }).run();
    const r2 = await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_alex'] });
    expect(r2.status, r2.body).toBe(200);
    expect(drawPeople()).toEqual(['p_alex', 'p_sam', 'p_uma']);
    expect(exclusions()).toEqual([]);
    // While both stay, the exclusion the host could not see stays through a save of either kind.
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_alex', 'p_robin'] })).status).toBe(200);
    const back = db.select().from(t.drawParticipant).where(eq(t.drawParticipant.personId, 'p_robin')).all().find((p) => p.drawId === 'd_swap')!;
    db.insert(t.drawExclusion).values({ drawId: 'd_swap', a: back.id, b: 'dp_swap_p_uma' }).run();
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin'] })).status).toBe(200);
    expect((await send('p_sam', 'PATCH', `/api/celebrations/${SWAP}/draw`, { people: ['p_sam', 'p_robin', 'p_alex'], exclusions: [] })).status).toBe(200);
    expect(drawPeople()).toEqual(['p_alex', 'p_robin', 'p_sam', 'p_uma']);
    expect(exclusions().map((e) => [e.a, e.b].sort())).toEqual([[back.id, 'dp_swap_p_uma'].sort()]);
  });

  it('2: the wish a co-celebrant\'s page lists opens, shows its picture and can be claimed, inside the window only', async () => {
    at(OUTSIDE);
    expect((await send('p_robin', 'GET', '/api/wishes/w_quinn_lantern/picture')).status).toBe(404);
    expect((await send('p_robin', 'PUT', '/api/wishes/w_quinn_lantern/claim', { quantity: 1 })).status).toBe(404);
    at(INSIDE);
    expect((await send('p_robin', 'GET', '/api/wishes/w_quinn_lantern/picture')).status).toBe(200);
    expect((await send('p_robin', 'GET', '/api/wishes/w_quinn_drum/picture')).status).toBe(404);
    const claimed = await send('p_robin', 'PUT', '/api/wishes/w_quinn_lantern/claim', { quantity: 1 });
    expect(claimed.status).toBe(200);
    expect((claimed.json().gift as { mine: unknown }).mine).not.toBeNull();
    // Promised, it stays Robin's to see after the window (a promise never vanishes).
    at(OUTSIDE);
    expect((await send('p_robin', 'GET', '/api/wishes/w_quinn_lantern/picture')).status).toBe(200);
  });

  it('3: asking, an idea or "Remind me" about someone unseen is refused before anything is written, as for nobody', async () => {
    at(INSIDE);
    const count = () => [db.select().from(t.question).all().length, db.select().from(t.idea).all().length, db.select().from(t.reminder).all().length];
    const before = count();
    for (const [method, tail, payload] of [['POST', '/questions', { text: 'Big or small?' }], ['POST', '/ideas', { text: 'A torch' }], ['PUT', '/reminder', { days: 10 }]] as const) {
      const unseen = await send('p_robin', method, `/api/people/p_quinn${tail}`, payload);
      const nobody = await send('p_robin', method, `/api/people/p_nobody${tail}`, payload);
      expect([unseen.status, unseen.body], tail).toEqual([nobody.status, nobody.body]);
      expect(unseen.json().code, tail).toBe('no_such_person');
    }
    expect(count()).toEqual(before);
    // Someone they see, as before.
    expect((await send('p_robin', 'PUT', '/api/people/p_sam/reminder', { days: 10 })).status).toBe(200);
  });

  it('4: hosting the birthday of someone unseen shows neither it, nor their name, nor their age', async () => {
    at(INSIDE);
    const all = await send('p_sam', 'GET', '/api/celebrations');
    expect(all.body).not.toMatch(/c_bu|Uma|1990/);
    for (const tail of ['', '/draw', '/event.ics']) {
      const unseen = await send('p_sam', 'GET', `/api/celebrations/c_bu${tail}`);
      const nobody = await send('p_sam', 'GET', `/api/celebrations/c_nobody${tail}`);
      expect([unseen.status, unseen.body], tail).toEqual([nobody.status, nobody.body]);
    }
    expect((await send('p_quinn', 'GET', '/api/celebrations/c_bu')).status).toBe(200);
  });

  it('5: a giver who drew someone unseen reads them as someone who left; the pairs after the reveal are only between the people the viewer counts', async () => {
    at(INSIDE);
    // Four people with one pair kept apart would let someone work their pair out: none here.
    db.delete(t.drawExclusion).where(eq(t.drawExclusion.drawId, 'd_swap')).run();
    // People who do not see each other are never drawn together (slice 4.1c): Uma is apart from the rest, so the draw
    // is refused, naming nobody.
    expect((await send('p_sam', 'POST', `/api/celebrations/${SWAP}/draw/run`)).json()).toEqual(refusal('draw_people_apart'));
    // A giver can draw someone they do not see only when circles part them after the names were drawn: drawn while Uma
    // shared a circle with them, read once she no longer does.
    db.insert(t.circleMember).values({ circleId: CIRCLE_A, personId: 'p_uma' }).run();
    expect((await send('p_sam', 'POST', `/api/celebrations/${SWAP}/draw/run`)).status).toBe(200);
    for (const p of ['p_sam', 'p_robin', 'p_alex', 'p_uma']) expect((await send(p, 'POST', `/api/celebrations/${SWAP}/draw/open`)).status, p).toBe(200);
    db.delete(t.circleMember).where(and(eq(t.circleMember.circleId, CIRCLE_A), eq(t.circleMember.personId, 'p_uma'))).run();
    type Ref = { id: string; name: string } | null;
    type Mine = { receiver: Ref; receiverGuest: boolean; unreadable: boolean };
    type Draw = { total: number; people: { id: string }[]; mine: Mine; pairs: { giver: Ref; receiver: Ref }[] | null };
    // Everyone else in it is someone Uma does not see: ADR 0018 grants nothing for a draw (review of 4.1b, second
    // round, 3), so her receiver reads as someone who left, and nothing names them.
    const umas = await send('p_uma', 'GET', `/api/celebrations/${SWAP}/draw`);
    expect((umas.json() as Draw).mine).toMatchObject({ receiver: null, receiverGuest: false, unreadable: false });
    expect(umas.body).not.toMatch(/p_sam|p_robin|p_alex|Sam|Robin|Alex/);
    // Whoever drew Uma reads her the same way, but Alex (an admin sees everyone); whoever drew someone they see, by name.
    const read = async (p: string) => ((await send(p, 'GET', `/api/celebrations/${SWAP}/draw`)).json() as Draw).mine.receiver;
    const alexs = await read('p_alex');
    expect(alexs).not.toBeNull();
    const others = [await read('p_sam'), await read('p_robin')];
    for (const r of others) expect(r?.id).not.toBe('p_uma');
    // Someone drew Uma: Alex by name, or one of Sam and Robin, who reads nobody.
    expect(others.filter((r) => r === null).length).toBe(alexs!.id === 'p_uma' ? 0 : 1);
    db.update(t.draw).set({ revealedAt: '2026-12-10' }).where(eq(t.draw.id, 'd_swap')).run();
    for (const who of ['p_uma', 'p_sam', 'p_robin']) {
      const d = (await send(who, 'GET', `/api/celebrations/${SWAP}/draw`)).json() as Draw;
      const counted = new Set(d.people.map((p) => p.id));
      expect(d.pairs, who).not.toBeNull();
      for (const pair of d.pairs!) {
        expect(pair.giver && counted.has(pair.giver.id), who).toBe(true);
        expect(pair.receiver && counted.has(pair.receiver.id), who).toBe(true);
      }
      expect(d.pairs!.length, who).toBeLessThanOrEqual(d.total);
    }
    expect(((await send('p_uma', 'GET', `/api/celebrations/${SWAP}/draw`)).json() as Draw).pairs).toEqual([]);
  });

  it('6: a co-celebrant on the page is a name, not a sign-in, a photo setting or parents', async () => {
    at(INSIDE);
    const page = (await send('p_sam', 'GET', `/api/celebrations/${SWAP}`)).json() as { lists: { person: Record<string, unknown> }[] };
    const uma = page.lists.find((l) => l.person.id === 'p_uma')?.person;
    expect(uma).toMatchObject({ name: 'Uma', birthday: null, signsIn: null, ownPhotos: false, managers: [] });
  });

  it('7: the asker of a question about someone they no longer see is not told it was answered', async () => {
    at(INSIDE);
    const notices = (await send('p_robin', 'GET', '/api/notices')).json().notices as { kind: string; question: string | null }[];
    expect(notices.filter((n) => n.question === 'q_robin_quinn')).toEqual([]);
  });
});

describe('a celebration the caller does not see takes no write either (review of 4.1b, second round, 1)', () => {
  const db = twoCircles();
  // Sam hosts Uma's birthday (as one could before circles parted them); Quinn asked about a day for it; Uma asked
  // Robin's birthday to be celebrated with hers; Quinn's housewarming has a draw. Robin sees none of it; Sam neither.
  db.update(t.celebration).set({ hostId: 'p_sam' }).where(eq(t.celebration.id, 'c_bu')).run();
  db.insert(t.dayPlan).values({ id: 'dp_bu', celebrationId: 'c_bu', forDate: '2027-05-20', was: '2027-05-20', open: 1, askedBy: 'p_quinn', createdAt: '2026-11-01T10:00:00.000Z' }).run();
  db.insert(t.dayOption).values({ id: 'do_bu', planId: 'dp_bu', date: '2027-05-22' }).run();
  db.insert(t.birthdayAsk).values({ fromId: 'c_bu', toId: 'c_b1', askedOn: '2026-11-01' }).run();
  db.insert(t.draw).values({ id: 'd_qhouse', celebrationId: 'c_qhouse', year: 2026, rulesVersion: 1, createdBy: 'p_quinn', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
  for (const personId of ['p_quinn', 'p_uma']) db.insert(t.drawParticipant).values({ id: `dp_qhouse_${personId}`, drawId: 'd_qhouse', kind: 'person', personId, createdAt: '2026-11-01T10:00:00.000Z' }).run();
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  const send = async (as: string, method: string, url: string, payload?: object) => {
    const r = await app.inject({ method: method as 'POST', url, payload, headers: { origin: ORIGIN, cookie: sessionCookie(db, as) } });
    return { status: r.statusCode, body: r.body, code: () => (r.json() as { code?: string }).code };
  };
  // Everything a write to a celebration, its days, its draw or a birthday ask could change.
  const TABLES = ['celebration', 'celebration_person', 'day_plan', 'day_option', 'day_answer', 'birthday_ask', 'wish', 'draw', 'draw_participant',
    'draw_exclusion', 'draw_assignment', 'draw_try', 'draw_veil', 'guest_link', 'audit', 'notice', 'pending_notice'];
  const snapshot = () => TABLES.map((x) => JSON.stringify(db.$client.prepare(`select * from ${x} order by rowid`).all()));
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: INSIDE });
    app = (await buildApp(standalone(), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  // [method, path with {c} for the celebration, payload]
  const WRITES: [string, string, object?][] = [
    ['PATCH', '/api/celebrations/{c}', { place: 'Somewhere' }],
    ['POST', '/api/celebrations/{c}/day', { options: [{ date: '2027-05-23' }, { date: '2027-05-24' }], hidden: true }],
    ['PUT', '/api/celebrations/{c}/day', { date: '2027-05-23' }],
    ['DELETE', '/api/celebrations/{c}/day/dp_bu'],
    ['PUT', '/api/celebrations/{c}/day/dp_bu/answers', { answers: [{ option: 'do_bu', answer: 'yes' }] }],
    ['POST', '/api/celebrations/{c}/day/dp_bu/remind'],
    ['POST', '/api/celebrations/{c}/merge', { with: 'c_b1' }],
    ['DELETE', '/api/celebrations/{c}/merge/c_b1'],
    ['DELETE', '/api/celebrations/{c}/merge'],
    ['POST', '/api/celebrations/{c}/draw', { people: ['p_sam', 'p_robin'] }],
    ['PATCH', '/api/celebrations/{c}/draw', { budgetMinor: 1000 }],
    ['POST', '/api/celebrations/{c}/draw/run'],
    ['POST', '/api/celebrations/{c}/draw/open'],
    ['DELETE', '/api/celebrations/{c}/draw'],
    ['POST', '/api/celebrations/{c}/guests', { name: 'Ines' }],
    ['DELETE', '/api/celebrations/{c}'],
  ];

  it('every write answers as for a celebration that does not exist, and nothing is written', async () => {
    const before = snapshot();
    for (const as of ['p_sam', 'p_robin']) {
      for (const unseen of ['c_bu', 'c_qhouse']) {
        for (const [method, path, payload] of WRITES) {
          const got = await send(as, method, path.replace('{c}', unseen), payload);
          const nobody = await send(as, method, path.replace('{c}', 'c_nobody'), payload);
          const what = `${as} ${method} ${path} ${unseen}`;
          expect([got.status, got.body], what).toEqual([nobody.status, nobody.body]);
          expect(`${got.status} ${got.code()}`, what).toBe('404 no_such_celebration');
        }
      }
      // A birthday they see, asked to be celebrated with one they do not see: as with one that does not exist.
      for (const [method, path, payload] of [['POST', '/api/celebrations/c_b1/merge', { with: 'c_bu' }], ['DELETE', '/api/celebrations/c_b1/merge/c_bu']] as const) {
        const got = await send('p_robin', method, path, payload);
        const nobody = await send('p_robin', method, path.replace('c_bu', 'c_nobody'), payload && { with: 'c_nobody' });
        expect([got.status, got.body], `${method} ${path}`).toEqual([nobody.status, nobody.body]);
        expect(`${got.status} ${got.code()}`, `${method} ${path}`).toBe('404 no_such_celebration');
      }
    }
    expect(snapshot()).toEqual(before);
    // Who sees it still writes, as before.
    expect((await send('p_quinn', 'PATCH', '/api/celebrations/c_bu', { place: 'The garden' })).status).toBe(403);
    expect((await send('p_alex', 'PATCH', '/api/celebrations/c_bu', { place: 'The garden' })).status).toBe(200);
    expect((await send('p_quinn', 'PATCH', '/api/celebrations/c_qhouse', { place: 'The garden' })).status).toBe(200);
  });
});

describe('a shared birthday keeps its name when someone shown part of it saves the form (review of 4.1b, second round, 2)', () => {
  const db = twoCircles();
  // Sam's and Mia's birthdays are one (`seeded`). Robin hosts it; Mia leaves the circle: Sam keeps her (her parent), so
  // he still sees her, and Robin does not.
  db.update(t.celebration).set({ hostId: 'p_robin', name: birthdayName('en', ['Sam', 'Mia']) }).where(eq(t.celebration.id, 'c_b3')).run();
  db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_mia')).run();
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  type Shown = { name: string; autoName: boolean };
  const send = async (as: string, method: 'GET' | 'PATCH', payload?: object) => {
    const r = await app.inject({ method, url: '/api/celebrations/c_b3', payload, headers: { origin: ORIGIN, cookie: sessionCookie(db, as) } });
    return { status: r.statusCode, json: () => r.json() as { celebration: Shown } & Shown };
  };
  const stored = () => db.select({ name: t.celebration.name }).from(t.celebration).where(eq(t.celebration.id, 'c_b3')).get()!.name;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: INSIDE });
    app = (await buildApp(standalone(), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  it('the name Robin was shown, sent back in any language, leaves Keepsake naming it for everyone', async () => {
    const robins = (await send('p_robin', 'GET')).json().celebration;
    expect(robins).toMatchObject({ name: birthdayName('en', ['Sam']), autoName: true });
    const sams = (await send('p_sam', 'GET')).json().celebration;
    expect(sams).toMatchObject({ name: birthdayName('en', ['Sam', 'Mia']), autoName: true });
    const name = stored();
    for (const shown of [robins.name, birthdayName('fr', ['Sam']), birthdayName('de', ['Sam'])]) {
      expect((await send('p_robin', 'PATCH', { name: shown, place: 'The park' })).status, shown).toBe(200);
      expect(stored(), shown).toBe(name);
      expect((await send('p_sam', 'GET')).json().celebration, shown).toMatchObject({ name: sams.name, autoName: true });
    }
    // A name of its own is still one.
    expect((await send('p_robin', 'PATCH', { name: 'Garden party' })).status).toBe(200);
    expect((await send('p_sam', 'GET')).json().celebration).toMatchObject({ name: 'Garden party', autoName: false });
  });
});

describe('a share link\'s end names no celebration the caller does not see (review of 4.1b, fourth round)', () => {
  // Robin (A) is one of the people of Kai's birthday (B, 27 December): Sam, who made Robin's link, does not see it.
  const db = twoCircles();
  let app: Awaited<ReturnType<typeof buildApp>>['app'];
  type Until = { day: string; celebration: string | null; soon: { name: string; day: string }[] };
  const get = async (as: string, url: string) => {
    const r = await app.inject({ method: 'GET', url, headers: { origin: ORIGIN, cookie: sessionCookie(db, as) } });
    expect(r.statusCode, `${as} ${url}`).toBe(200);
    return r.json() as { shareUntil: Until; links: { id: string; until: Until | null }[] };
  };
  const ends = async (as: string, at: Date) => {
    vi.useFakeTimers({ toFake: ['Date'], now: at });
    const page = (await get(as, '/api/people/p_robin')).shareUntil;
    const link = as === 'p_alex' ? null : (await get(as, '/api/links')).links.find((l) => l.id === 'l_robin')!.until;
    return { page, link };
  };
  const named = (name: string) => db.update(t.celebration).set({ name }).where(eq(t.celebration.id, KAI_BIRTHDAY)).run();
  beforeAll(async () => {
    app = (await buildApp(standalone(), db, {})).app;
    await app.ready();
  });
  afterAll(async () => { vi.useRealTimers(); await app.close(); });

  it('not among the soon ones, by its own name or by the one Keepsake gives it; an admin sees it', async () => {
    for (const name of ['Kai turns nine', 'Kai’s birthday']) {
      named(name);
      const { page, link } = await ends('p_sam', INSIDE);
      for (const until of [page, link]) {
        expect(until!.soon, name).toEqual([{ name: 'Christmas', day: '2026-12-24' }, { name: 'Lantern festival', day: '2026-12-30' }]);
        expect(JSON.stringify(until), name).not.toMatch(/Kai|Someone|2026-12-27/);
      }
      expect((await ends('p_alex', INSIDE)).page.soon.map((x) => x.day)).toEqual(['2026-12-24', '2026-12-27', '2026-12-30']);
    }
  });

  it('nor as the celebration a link lasts a week after, when it is the next one; the day is still the link\'s real end', async () => {
    named('Kai turns nine');
    const after = new Date('2026-12-26T09:00:00.000Z');
    const { page, link } = await ends('p_sam', after);
    for (const until of [page, link]) {
      expect(until).toEqual({ day: '2027-01-03', celebration: null, soon: [{ name: 'Lantern festival', day: '2026-12-30' }, { name: 'Book swap', day: '2027-01-10' }] });
    }
    expect((await ends('p_alex', after)).page).toMatchObject({ day: '2027-01-03', celebration: 'Kai turns nine' });
  });
});
