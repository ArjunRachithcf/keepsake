// The leak sweep (test/leak-sweep.ts; ADR 0018): two circles that share nobody, every GET as each member of one and as a
// guest of each, inside and outside the window of the one yearly celebration two of them share; each answer to circle A
// also against a twin household where circle B never was, which catches counts and sums. It runs on every change: what
// still leaks was held to KNOWN, a list that 4.1b (the view layer and `canSee`) shortened and 4.1c (the calendar feed)
// emptied. A new leak fails, also a new kind of leak in an operation once listed. The parcel note fails wherever it
// appears but in the household's answer to the grown-ups of its home.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { differences, LANTERN, PARCEL_NOTE, READS_PARCELS, SWAP, sweep, twoCircles, type Leak } from './leak-sweep';
import { ORIGIN, sessionCookie, standalone } from './helpers';

/**
 * What leaks after 4.1c: nothing. Kept as a list, by operation and what (`names: <kind>`, `answers unlike a made-up id`,
 * `differs at <path>`), so a later slice that must let something through says so here, with the slice that closes it.
 * 4.1b closed the view layer, 4.1c the calendar feed (`feedEvents` keeps to the celebrations its reader sees, named as
 * they read them).
 */
const KNOWN: Record<string, string[]> = {};

/** 20 days before the lantern festival (30 December): inside its window. */
const INSIDE = new Date('2026-12-10T09:00:00.000Z');
/** 76 days before it: outside. */
const OUTSIDE = new Date('2026-10-15T09:00:00.000Z');

const key = (l: Pick<Leak, 'op' | 'what'>) => `${l.op}: ${l.what}`;
const listed = new Set(Object.entries(KNOWN).flatMap(([op, whats]) => whats.map((what) => key({ op, what }))));
/** One example of each leak not listed. */
const unlisted = (leaks: Leak[]) => [...new Map(leaks.filter((l) => !listed.has(key(l))).map((l) => [key(l), l])).values()]
  .map((l) => `${key(l)} (${l.viewer} ${l.url}${l.detail ? `: ${l.detail}` : ''})`);

describe('the leak sweep', () => {
  const seen = new Set<string>();
  afterAll(() => { vi.useRealTimers(); });

  for (const [name, at, inside] of [['inside the lantern festival\'s window', INSIDE, true], ['outside it', OUTSIDE, false]] as const) {
    it(`${name}: finds nothing of the other circle`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at });
      const leaks = await sweep(twoCircles(), inside, twoCircles('A'));
      for (const l of leaks) seen.add(key(l));
      // Where parcels go reaches nobody but the household's answer to the grown-ups of its home, listed or not.
      expect(leaks.filter((l) => l.detail === PARCEL_NOTE)).toEqual([]);
      expect(unlisted(leaks)).toEqual([]);
      // The co-celebrant grant names nobody outside its page and window (the sweep allows it only there): Quinn's
      // any-time drum is never Robin's to read, and neither is anything of Quinn's outside the window.
      expect(leaks.filter((l) => l.viewer === 'p_robin' && /quinn/i.test(l.detail))).toEqual([]);
    }, 120_000);
  }

  it('where parcels go is in the household\'s answer to the grown-ups of its home, and in no answer to anyone else', async () => {
    const db = twoCircles();
    const built = await buildApp(standalone(), db, {});
    await built.app.ready();
    try {
      for (const who of ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone', 'p_quinn', 'p_uma', 'p_kai']) {
        const r = await built.app.inject({ method: 'GET', url: '/api/household', headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } });
        const parcels = (r.json() as { parcels: { note: string; place: string | null; people: string[] }[] }).parcels;
        // Alex, the admin, as one of the home (being an admin is not enough: test/circles-callers.test.ts); never a kid.
        expect(parcels.map((x) => x.note), who).toEqual(READS_PARCELS.includes(who) || who === 'p_alex' ? [PARCEL_NOTE] : []);
        for (const x of parcels) expect([x.place, [...x.people].sort()]).toEqual(['Lakeside', ['p_alex', 'p_gone', 'p_leo', 'p_mia', 'p_robin', 'p_sam']]);
        const c = await built.app.inject({ method: 'GET', url: '/api/circles', headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } });
        expect(c.body, who).not.toContain(PARCEL_NOTE);
      }
    } finally {
      await built.app.close();
    }
  }, 60_000);

  it('a thank-you\'s picture of circle B is there to read in B, so the sweep reads it across circles as one that is (5.7 review)', async () => {
    const db = twoCircles();
    const built = await buildApp(standalone(), db, {});
    await built.app.ready();
    try {
      const get = (who: string, wish: string) => built.app.inject({ method: 'GET', url: `/api/wishes/${wish}/thanks/picture`, headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } });
      for (const who of ['p_kai', 'p_quinn', 'p_uma']) expect((await get(who, 'w_kai_crayons')).statusCode, who).toBe(200);
      for (const who of ['p_sam', 'p_robin', 'p_mia']) {
        const [r, none] = [await get(who, 'w_kai_crayons'), await get(who, 'w_nobody')];
        expect([r.statusCode, r.body], who).toEqual([none.statusCode, none.body]);
      }
    } finally {
      await built.app.close();
    }
  }, 60_000);

  it('every leak listed is still found (a closed one comes off the list)', () => {
    expect([...listed].filter((k) => !seen.has(k))).toEqual([]);
  });

  it('a celebration\'s page lets its co-celebrants read each other and their wishes for it inside its window only, with no age', async () => {
    const db = twoCircles();
    const built = await buildApp(standalone(), db, {});
    await built.app.ready();
    type Page = { celebration: { people: string[] }; lists: { person: { id: string; birthday: string | null }; wishes: { id: string }[] }[] };
    const page = async (who: string, c: string, at: Date): Promise<Page> => {
      vi.useFakeTimers({ toFake: ['Date'], now: at });
      const r = await built.app.inject({ method: 'GET', url: `/api/celebrations/${c}`, headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } });
      expect(r.statusCode).toBe(200);
      return r.json() as Page;
    };
    const lists = (p: Page) => p.lists.map((l) => [l.person.id, l.wishes.map((w) => w.id)]);
    try {
      // Robin reads Quinn's lantern wish on the lantern festival's page, never his any-time drum; Quinn hers.
      const of = (p: Page, id: string) => lists(p).find(([who]) => who === id)?.[1];
      const robins = await page('p_robin', LANTERN, INSIDE);
      expect(robins.celebration.people.sort()).toEqual(['p_quinn', 'p_robin']);
      expect(of(robins, 'p_quinn')).toEqual(['w_quinn_lantern']);
      expect(of(await page('p_quinn', LANTERN, INSIDE), 'p_robin')).toEqual(['w_robin_lantern']);
      // Sam reads Uma on the book swap's page, with no birthday (no age): hers is a birthday he does not see.
      const swap = await page('p_sam', SWAP, INSIDE);
      expect(swap.celebration.people.sort()).toEqual(['p_robin', 'p_sam', 'p_uma']);
      expect(swap.lists.find((l) => l.person.id === 'p_uma')?.person.birthday).toBeNull();
      expect((await page('p_uma', SWAP, INSIDE)).lists.find((l) => l.person.id === 'p_uma')?.person.birthday).toBe('1990-05-20');
      // Outside the window, neither page has anyone of the other circle.
      const outside = await page('p_robin', LANTERN, OUTSIDE);
      expect([outside.celebration.people, lists(outside).map(([who]) => who)]).toEqual([['p_robin'], ['p_robin']]);
      expect((await page('p_sam', SWAP, OUTSIDE)).celebration.people.sort()).toEqual(['p_robin', 'p_sam']);
    } finally {
      vi.useRealTimers();
      await built.app.close();
    }
  }, 60_000);

  it('a count or a list one longer is told apart from the twin\'s, by where it is', () => {
    expect(differences({ total: 3, people: ['a', 'b'] }, { total: 2, people: ['a'] }).sort()).toEqual(['.people[] (length)', '.total']);
    expect(differences({ x: [{ n: 1 }, { n: 2 }] }, { x: [{ n: 1 }, { n: 3 }] })).toEqual(['.x[].n']);
  });
});
