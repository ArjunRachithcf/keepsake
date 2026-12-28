// Circles behind the view layer and `canSee` (ADR 0018, slice 4.1b), in the leak sweep's household (test/leak-sweep.ts:
// circle A, the tests' household; circle B, Quinn, Uma and Kai, who share no circle with A). The sweep proves nothing of
// B reaches A through any GET; these check what each rule does on its own. Fictional names only.
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { Refused } from '../src/errors';
import { getPerson } from '../src/household/people';
import { addWish, canSee, getWish } from '../src/wishes/wishes';
import { getCelebration } from '../src/celebrations/celebrations';
import { LANTERN, twoCircles } from './leak-sweep';
import { ORIGIN, sessionCookie, standalone } from './helpers';

const INSIDE = new Date('2026-12-10T09:00:00.000Z');
const OUTSIDE = new Date('2026-10-15T09:00:00.000Z');
const who = (db: Db, id: string) => getPerson(db, id)!;
const wish = (db: Db, id: string) => getWish(db, id)!;

describe('canSee: whose a wish is comes first', () => {
  const db = twoCircles();
  const lantern = getCelebration(db, LANTERN)!;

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

  it('the co-celebrant grant: that celebration\'s listed wishes, inside its window, and only with it', () => {
    const inside = { celebration: lantern, today: '2026-12-10' };
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'), { grant: inside })).toBe(true);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_drum'), { grant: inside })).toBe(false);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'))).toBe(false);
    expect(canSee(db, who(db, 'p_robin'), wish(db, 'w_quinn_lantern'), { grant: { celebration: lantern, today: '2026-10-15' } })).toBe(false);
    // Sam is not one of its people.
    expect(canSee(db, who(db, 'p_sam'), wish(db, 'w_quinn_lantern'), { grant: inside })).toBe(false);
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
