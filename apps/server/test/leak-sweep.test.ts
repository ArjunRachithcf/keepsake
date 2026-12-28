// The leak sweep (test/leak-sweep.ts; ADR 0018): two circles that share nobody, every GET as each member of one and as a
// guest of each, inside and outside the window of the one yearly celebration two of them share; each answer to circle A
// also against a twin household where circle B never was, which catches counts and sums. It runs on every change: what
// still leaks is held to KNOWN, a list that 4.1b (the view layer and `canSee`) shortened and 4.1c (the calendar feed,
// with celebrations, draws, reminders, guest names and the import behind it) empties. A new leak fails, also a new kind
// of leak in an operation already listed, and so does a closed one still listed. The parcel note fails wherever it
// appears, whatever the list says.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { differences, LANTERN, PARCEL_NOTE, SWAP, sweep, twoCircles, type Leak } from './leak-sweep';
import { ORIGIN, sessionCookie, standalone } from './helpers';

/**
 * What leaks after 4.1b, by operation and what: `names: <kind>` (an id or name of a person, wish, celebration, link,
 * question, idea or circle of the other side), `answers unlike a made-up id` (a URL naming something of the other
 * side's), or `differs at <path>` (an answer to circle A that is not the twin's, without circle B: a count, a sum, a
 * list one longer). Everything the view layer answers leaks nothing (4.1b: the people the viewer sees, `ref()` null for
 * anyone else, `mustSee` before a person page, `canSee`, a celebration seen through its people; the people of a
 * celebration, its plans, its draw and a group gift's givers counted after leaving out whom the viewer does not see).
 */
const KNOWN: Record<string, string[]> = {
  // 4.1c: the calendar feed reads every celebration and birthday (celebrations/calendar.ts `feedEvents`).
  readCalendar: ['differs at (body)', 'names: celebration', 'names: person'],
};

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
    it(`${name}: finds what leaks of the other circle, and nothing beyond what 4.1b and 4.1c are to close`, async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: at });
      const leaks = await sweep(twoCircles(), inside, twoCircles('A'));
      for (const l of leaks) seen.add(key(l));
      // Where parcels go reaches nobody, listed or not.
      expect(leaks.filter((l) => l.detail === PARCEL_NOTE)).toEqual([]);
      expect(unlisted(leaks)).toEqual([]);
      // The co-celebrant grant names nobody outside its page and window (the sweep allows it only there): Quinn's
      // any-time drum is never Robin's to read, and neither is anything of Quinn's outside the window.
      expect(leaks.filter((l) => l.viewer === 'p_robin' && /quinn/i.test(l.detail))).toEqual([]);
    }, 120_000);
  }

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
