// "Share the cost with others" on a list: only where it helps, from 100 in the household's currency.
import { describe, expect, it } from 'vitest';
import { worthSharing } from '../src/gift';

describe('sharing the cost is offered on the list', () => {
  it('from 100, in the currency\'s own smallest unit; never for a wish without a price', () => {
    expect([null, 9_999, 10_000, 22_000].map((p) => worthSharing(p, 'CHF'))).toEqual([false, false, true, true]);
    expect([99, 100].map((p) => worthSharing(p, 'JPY'))).toEqual([false, true]);
  });
});
