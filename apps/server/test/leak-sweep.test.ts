// The leak sweep (test/leak-sweep.ts; ADR 0018): two circles that share nobody, every GET as each member of one and as a
// guest of each, inside and outside the window of the one yearly celebration two of them share. From slice 4.1a it
// runs on every change, before anything reads a circle: what still leaks is held to KNOWN, a list that 4.1b (the view
// layer and `canSee`) and 4.1c (celebrations, the calendar feed, draws, reminders, guest names, the import) shorten,
// each removing what it closes, until it is empty. A new leak fails, and so does a closed one still listed.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sweep, twoCircles, type Leak } from './leak-sweep';

/**
 * The operations that leak today (4.1a: no route reads a circle yet), each with the slice meant to close it. The guest
 * page and its routes, notices, links, the viewer's own settings and passkeys, and the public routes leak nothing.
 */
const KNOWN: string[] = [
  // 4.1b: `people()` becomes the seen set, `ref()` null for someone unseen, `mustSee` before a person page, `canSee`
  'getHousehold', 'getPerson', 'getPicture', 'getHome', 'getCelebration',
  // 4.1c: celebrations of people one sees (with the co-celebrant grant), the calendar feed, draw membership
  'listCelebrations', 'celebrationFile', 'readCalendar', 'getDraw',
];

/** 20 days before the lantern festival (30 December): inside its window. */
const INSIDE = new Date('2026-12-10T09:00:00.000Z');
/** 76 days before it: outside. */
const OUTSIDE = new Date('2026-10-15T09:00:00.000Z');

const summary = (leaks: Leak[]) => [...new Set(leaks.map((l) => l.op))].sort();
const examples = (leaks: Leak[]) => summary(leaks).map((op) => leaks.find((l) => l.op === op)!).map((l) => `${l.op}: ${l.viewer} ${l.url} ${l.what}`).join('\n');

describe('the leak sweep', () => {
  afterAll(() => { vi.useRealTimers(); });

  for (const [name, at, inside] of [['inside the lantern festival\'s window', INSIDE, true], ['outside it', OUTSIDE, false]] as const) {
    describe(name, () => {
      beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: at }); });
      it('finds what leaks of the other circle, and nothing beyond what 4.1b and 4.1c are to close', async () => {
        const leaks = await sweep(twoCircles(), inside);
        expect(summary(leaks), examples(leaks)).toEqual([...KNOWN].sort());
        // The co-celebrant grant: on the lantern festival's page Robin may read Quinn's wish for it inside its window,
        // and only there; his any-time drum is never hers to read, and outside the window neither is.
        const onPage = leaks.filter((l) => l.viewer === 'p_robin' && l.url === '/api/celebrations/c_lantern').map((l) => l.what).join(' ');
        expect(/\bw_quinn_lantern\b/.test(onPage)).toBe(!inside);
        expect(leaks.some((l) => l.viewer === 'p_robin' && l.what.includes('w_quinn_drum'))).toBe(true);
      }, 60_000);
    });
  }
});
