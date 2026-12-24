// The year page's months: always a year from this one, longer only when something is planned later.
import { describe, expect, it } from 'vitest';
import { monthsOf } from '../src/pages/Celebrations';

describe('the months of the year page', () => {
  it('twelve from this one, over the new year', () => {
    const m = monthsOf([], '2026-12-24');
    expect([m.length, m[0], m[1], m.at(-1)]).toEqual([12, '2026-12', '2027-01', '2027-11']);
  });
  it('on to a later celebration, which is never left out, and three years at most', () => {
    expect(monthsOf([{ nextDate: '2027-12-25' }, { nextDate: '2027-02-01' }], '2026-12-24').at(-1)).toBe('2027-12');
    expect(monthsOf([{ nextDate: '2090-01-01' }], '2026-12-24')).toHaveLength(36);
  });
});
