// The leak sweep (test/leak-sweep.ts; ADR 0018): two circles that share nobody, every GET as each member of one and as a
// guest of each, inside and outside the window of the one yearly celebration two of them share; each answer to circle A
// also against a twin household where circle B never was, which catches counts and sums. From slice 4.1a it runs on
// every change, before anything reads a circle: what still leaks is held to KNOWN, a list that 4.1b (the view layer and
// `canSee`) and 4.1c (celebrations, the calendar feed, draws, reminders, guest names, the import) shorten, each removing
// what it closes, until it is empty. A new leak fails, also a new kind of leak in an operation already listed, and so
// does a closed one still listed. The parcel note fails wherever it appears, whatever the list says.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PARCEL_NOTE, sweep, twoCircles, type Leak } from './leak-sweep';

/**
 * What leaks today (4.1a: no route reads a circle yet), by operation and what: `names: <kind>` (an id or name of a
 * person, wish, celebration, link, question, idea or circle of the other side), `answers unlike a made-up id` (a URL
 * naming something of the other side's), or `differs at <path>` (an answer to circle A that is not the twin's, without
 * circle B: a count, a sum, a list one longer). The guest page and its other routes, notices, links, the viewer's own
 * settings and passkeys, and the public routes leak nothing.
 */
const KNOWN: Record<string, string[]> = {
  // 4.1b: `people()` becomes the seen set, `ref()` null for someone unseen, `mustSee` before a person page, `canSee`;
  // the people of a celebration, its plans and a group gift's givers counted after removing whom the viewer does not see.
  getHousehold: ['differs at .people[] (length)', 'names: person'],
  getPerson: [
    'answers unlike a made-up id', 'differs at .celebrations[].draw.total', 'differs at .celebrations[].people[] (length)',
    'differs at .celebrations[].plans[].asked[] (length)', 'differs at .celebrations[].plans[].waiting[] (length)',
    'differs at .wishes[].gift.group.givers[] (length)',
    'names: celebration', 'names: idea', 'names: person', 'names: question', 'names: wish',
  ],
  getPicture: ['answers unlike a made-up id'],
  getHome: ['answers unlike a made-up id', 'differs at .celebrations[].draw.total', 'differs at .celebrations[].people[] (length)', 'names: person'],
  getCelebration: [
    'answers unlike a made-up id', 'differs at .celebration.draw.total', 'differs at .celebration.people[] (length)',
    'differs at .celebration.plans[].asked[] (length)', 'differs at .celebration.plans[].waiting[] (length)',
    'differs at .lists[] (length)', 'differs at .lists[].wishes[].gift.group.givers[] (length)',
    'names: celebration', 'names: person', 'names: wish',
  ],
  getGuestPage: ['differs at .wishes[].gift.group.givers[] (length)'],
  // 4.1c: celebrations of people one sees (with the co-celebrant grant), the calendar feed, draw membership
  listCelebrations: ['differs at .upcoming[] (length)', 'names: celebration', 'names: person'],
  celebrationFile: ['answers unlike a made-up id', 'names: celebration', 'names: person'],
  readCalendar: ['differs at (body)', 'names: celebration', 'names: person'],
  getDraw: ['answers unlike a made-up id', 'differs at .people[] (length)', 'differs at .total', 'names: celebration', 'names: person'],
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
      // The co-celebrant grant: on the lantern festival's page Robin may read Quinn's wish for it inside its window,
      // and only there; his any-time drum is never hers to read, and outside the window neither is.
      const onPage = leaks.filter((l) => l.viewer === 'p_robin' && l.url === '/api/celebrations/c_lantern').map((l) => l.detail);
      expect(onPage.includes('w_quinn_lantern')).toBe(!inside);
      expect(leaks.some((l) => l.viewer === 'p_robin' && l.detail === 'w_quinn_drum')).toBe(true);
      // Counts too: the book swap's draw counts Uma for Sam and Robin.
      expect(leaks.some((l) => l.op === 'getDraw' && l.viewer === 'p_sam' && l.url === '/api/celebrations/c_swap/draw' && l.what === 'differs at .total')).toBe(true);
    }, 120_000);
  }

  it('every leak listed is still found (a closed one comes off the list)', () => {
    expect([...listed].filter((k) => !seen.has(k))).toEqual([]);
  });
});
