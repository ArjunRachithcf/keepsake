// "Share the cost with others" on a list: only where it helps, from 100 francs, euros or dollars, or about as much in a
// currency whose units buy little (slice 3.1: a price keeps its own currency, so ₹1,299 is not "over 100").
import { describe, expect, it } from 'vitest';
import { worthSharing } from '../src/gift';

describe('sharing the cost is offered on the list', () => {
  it('from 100, in the currency\'s own smallest unit; never for a wish without a price', () => {
    expect([null, 9_999, 10_000, 22_000].map((p) => worthSharing(p, 'CHF'))).toEqual([false, false, true, true]);
    expect([9_999, 10_000].map((p) => worthSharing(p, 'EUR'))).toEqual([false, true]);
  });
  it('where 100 units buy little, from about as much: ₹10,000, ¥15,000', () => {
    expect([129_900, 999_999, 1_000_000].map((p) => worthSharing(p, 'INR'))).toEqual([false, false, true]);
    expect([100, 14_999, 15_000].map((p) => worthSharing(p, 'JPY'))).toEqual([false, false, true]);
  });
});
