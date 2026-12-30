// 0017 (enum_rebuild, slice 0.3c, ADR 0021): the CHECKs of version 2 in one migration. Every row is kept (and every
// row pointing at the five rebuilt tables), every question so far is anonymous, and every answer to every seeded
// viewer is byte for byte what the release before gave: release 0.3b, run on this same household, wrote exactly the
// bytes of __answers__/money-columns.json (written by the release before 0.3b), so that file is the snapshot here too,
// read and never rewritten (`vitest -u` cannot move it). A tombstone the new CHECK lets in (declined, removed, offlist), in every person's
// list, changes no answer either: until its slice, nobody sees one (removed's came with 1.13 and left this test, and
// offlist's with 5.5: an off-list gift is seen by the grown-ups who may give to its person, test/offlist.test.ts).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { answers, copyRows, everyRow, folder, PEOPLE, seeded, SINCE_0017, sinceSnapshot } from './answers';

/** The last migration before `enum_rebuild`. */
const BEFORE = 16;
/** What the release before answered (see above), with what later slices changed on purpose (`sinceSnapshot`). */
const SNAPSHOT = sinceSnapshot(readFileSync(new URL('./__answers__/money-columns.json', import.meta.url), 'utf8'));

/**
 * The release before's household, migrated by `enum_rebuild`, with its rows as they were before; `done` closes it and
 * removes its folder.
 */
function migrated(): { db: Db; before: Record<string, string[]>; done: () => void } {
  const { dir, file, old, cleanup } = folder(BEFORE);
  try {
    const raw = old();
    copyRows(seeded(), raw, dir);
    const before = everyRow(raw);
    raw.close();
    const db = openDb(file);
    return { db, before, done: () => { db.$client.close(); cleanup(); } };
  } catch (e) {
    cleanup();
    throw e;
  }
}

describe('enum_rebuild', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('keeps every row and every answer of the release before, and makes every question anonymous', async () => {
    const { db, before, done } = migrated();
    try {
      // question.kind is 0017's; wish.removed_at, removed_by and removed_from come with kid_removal (0018),
      // person.seen_week_before with opened_week (0019), empty on every row, and the circle tables with circles (0020).
      expect(everyRow(db.$client, { ...SINCE_0017, question: ['kind', ...SINCE_0017.question!] })).toEqual(before);
      expect(db.$client.pragma('foreign_key_check')).toEqual([]);
      expect(new Set(db.select({ kind: t.question.kind }).from(t.question).all().map((q) => q.kind))).toEqual(new Set(['anonymous']));
      expect(JSON.stringify(await answers(db), null, 1)).toBe(SNAPSHOT);
    } finally {
      done();
    }
  });

  // 'removed' left this test with its slice (1.13): a kid's removal shows to whoever keeps the kid, under "Removed by
  // {kid}" (test/kid-removal.test.ts, wish-states.test.ts); 'offlist' with 5.5: the grown-ups who may give to its person
  // see an off-list gift (test/offlist.test.ts). 'declined' still changes no answer.
  it('a tombstone in every state but removed and offlist, on every person\'s list and suggested by everyone, changes no answer', async () => {
    const { db, done } = migrated();
    try {
      const at = '2026-11-01T10:00:00.000Z';
      const rows = t.WISH_TOMBSTONES.filter((s) => s !== 'removed' && s !== 'offlist').flatMap((state) => PEOPLE.flatMap((personId, i) => [
        // On the person's own list, first and last, for Christmas and for any time, with a price.
        { id: `w_${state}_${personId}_own`, personId, name: `A ${state} wish`, state, position: 0, addedBy: personId, celebrationId: 'c_xmas', priceMinor: 100, priceCurrency: 'CHF', createdAt: at, updatedAt: at },
        { id: `w_${state}_${personId}_end`, personId, name: `A ${state} wish`, state, position: 999, addedBy: personId, celebrationId: null, createdAt: at, updatedAt: at },
        // Added by someone else (as a declined suggestion or an off-list gift would be).
        { id: `w_${state}_${personId}_by`, personId, name: `A ${state} wish`, state, position: 3, addedBy: PEOPLE[(i + 1) % PEOPLE.length]!, celebrationId: null, createdAt: at, updatedAt: at },
      ]));
      db.insert(t.wish).values(rows).run();
      const body = JSON.stringify(await answers(db), null, 1);
      for (const r of rows) expect(body).not.toContain(r.id);
      expect(body).toBe(SNAPSHOT);
    } finally {
      done();
    }
  });
});
