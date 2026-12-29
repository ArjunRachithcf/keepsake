// 0016 (money_columns, slice 0.3b, ADR 0016): every amount already there keeps its figure and gets the household's
// currency, the three tables rebuilt for their new caps keep every row (and every row pointing at them), and every
// answer to every seeded viewer is byte for byte what the release before gave (the snapshot under __answers__ was
// written by that release, on the same household). Without a household currency, a database holding an amount does
// not start: the operator is told why, and nothing is changed.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open';
import { answers, copyRows, everyRow, folder, seeded, SINCE_0017, sinceSnapshot } from './answers';

/** The last migration before `money_columns`. */
const BEFORE = 15;
/** The columns `money_columns` adds: left out when comparing with the release before's rows. */
const NEW_COLUMNS: Record<string, string[]> = { wish: ['price_currency'], group_gift: ['currency'], draw: ['budget_currency'] };

describe('money_columns', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('keeps every row and every answer of the release before, and gives every amount the household\'s currency', async () => {
    const { dir, file, old, cleanup } = folder(BEFORE);
    try {
      const source = seeded();
      const raw = old();
      copyRows(source, raw, dir);
      const before = everyRow(raw, NEW_COLUMNS);
      raw.close();
      const db = openDb(file);
      // enum_rebuild (0017) comes after it in drizzle/ and adds question.kind, kid_removal (0018) wish.removed_at,
      // removed_by and removed_from, opened_week (0019) person.seen_week_before, circles (0020) its two tables: left out too.
      expect(everyRow(db.$client, { ...NEW_COLUMNS, ...SINCE_0017, wish: [...NEW_COLUMNS.wish!, ...SINCE_0017.wish!], question: ['kind', ...SINCE_0017.question!] })).toEqual(before);
      expect(db.$client.pragma('foreign_key_check')).toEqual([]);
      // Every amount has the household's currency; no amount, no currency.
      expect(db.$client.prepare('select id, price_minor, price_currency from wish where price_minor is not null or price_currency is not null order by id').all()).toEqual(
        [['w_alex_tent', 24900], ['w_mia_slime', 1990], ['w_robin_lamp', 4500], ['w_robin_scarf', 99_999_999], ['w_sam_book', 3500], ['w_sam_pan', 8000], ['w_sug_for_alex', 0]]
          .map(([id, price_minor]) => ({ id, price_minor, price_currency: 'CHF' })));
      expect(db.$client.prepare('select wish_id, currency from group_gift order by wish_id').all()).toEqual([{ wish_id: 'w_mia_bike', currency: 'CHF' }, { wish_id: 'w_sam_pan', currency: 'CHF' }]);
      expect(db.$client.prepare('select id, budget_minor, budget_currency from draw').all()).toEqual([{ id: 'd_xmas', budget_minor: 5000, budget_currency: 'CHF' }]);
      // The snapshot this release wrote, as later slices changed those answers on purpose (`sinceSnapshot`).
      expect(JSON.stringify(await answers(db), null, 1)).toBe(sinceSnapshot(readFileSync(new URL('./__answers__/money-columns.json', import.meta.url), 'utf8')));
      db.$client.close();
    } finally {
      cleanup();
    }
  });
});
