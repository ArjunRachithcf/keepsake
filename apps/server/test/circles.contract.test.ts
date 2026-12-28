// 0020 (circles, slice 4.1a, ADR 0018): one circle of kin, unnamed (read as "Family"), holds everyone and takes new
// people, every row is kept, and every answer to every seeded viewer is byte for byte what the release before gave
// (__answers__/money-columns.json, read and never rewritten, as later slices changed it on purpose: `sinceSnapshot`).
// Nothing reads a circle yet: whatever the circles hold (nobody in any, two homes apart, a parcel note), every answer
// stays the same, so 4.1a changes no caller.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { answers, copyRows, everyRow, folder, PEOPLE, seeded, sinceSnapshot } from './answers';

/** The last migration before `circles`. */
const BEFORE = 19;
const SNAPSHOT = sinceSnapshot(readFileSync(new URL('./__answers__/money-columns.json', import.meta.url), 'utf8'));
const NOTE = 'PARCEL-NOTE-for-nobody-yet';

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

describe('circles', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('keeps every row and every answer of the release before, and puts everyone in one circle that takes new people', async () => {
    const { db, before, done } = migrated();
    try {
      expect(everyRow(db.$client, { circle: ['*'], circle_member: ['*'] })).toEqual(before);
      expect(db.$client.pragma('foreign_key_check')).toEqual([]);
      const circles = db.select().from(t.circle).all();
      // As old as the household: its first person's arrival (a new install: the release's day, below).
      expect(circles).toEqual([{ id: t.FAMILY_CIRCLE, name: '', kind: 'kin', autoJoin: 1, place: null, parcelNote: null, createdAt: '2026-11-01T10:00:00.000Z' }]);
      expect(db.select().from(t.circleMember).all().sort((a, b) => a.personId.localeCompare(b.personId)))
        .toEqual([...PEOPLE].sort().map((personId) => ({ circleId: t.FAMILY_CIRCLE, personId, steward: 0 })));
      expect(JSON.stringify(await answers(db), null, 1)).toBe(SNAPSHOT);
    } finally {
      done();
    }
  });

  it.each([
    ['nobody in any circle', (db: Db) => { db.delete(t.circleMember).run(); }],
    ['two homes apart, one with where parcels go, and one person in none', (db: Db) => {
      db.delete(t.circleMember).run();
      db.insert(t.circle).values([
        { id: 'ci_one', name: 'Household', kind: 'home', autoJoin: 1, place: 'Lakeside', parcelNote: NOTE, createdAt: '2026-12-01T10:00:00.000Z' },
        { id: 'ci_two', name: 'Cousins', kind: 'home', place: 'Hillside', createdAt: '2026-12-01T10:00:00.000Z' },
      ]).run();
      db.insert(t.circleMember).values([['ci_one', 'p_alex', 1], ['ci_one', 'p_sam', 1], ['ci_one', 'p_mia', 0], ['ci_two', 'p_robin', 1], ['ci_two', 'p_leo', 0]]
        .map(([circleId, personId, steward]) => ({ circleId: circleId as string, personId: personId as string, steward: steward as number }))).run();
    }],
    ['everyone alone in a circle of their own', (db: Db) => {
      db.delete(t.circleMember).run();
      for (const p of PEOPLE) {
        db.insert(t.circle).values({ id: `ci_${p}`, name: `Just ${p}`, kind: 'kin', createdAt: '2026-12-01T10:00:00.000Z' }).run();
        db.insert(t.circleMember).values({ circleId: `ci_${p}`, personId: p }).run();
      }
    }],
  ])('whatever the circles hold (%s), no answer changes: nothing reads them yet', async (_what, shape) => {
    const { db, done } = migrated();
    try {
      shape(db);
      const body = JSON.stringify(await answers(db), null, 1);
      expect(body).not.toContain(NOTE);
      expect(body).toBe(SNAPSHOT);
    } finally {
      done();
    }
  });
});
