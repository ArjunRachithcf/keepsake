import { describe, expect, it } from 'vitest';
import { bestOf, countsText } from '../src/days';
import { comingLine } from '../src/blocks';
import { listOf, ordinal } from '../src/format';
import type { Celebration } from '../src/api';

const o = (id: string, date: string, yes: number, maybe = 0, no = 0) => {
  const xs = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
  return { id, date, from: null, to: null, yes: xs(yes), maybe: xs(maybe), no: xs(no) };
};
describe('the day that suits most', () => {
  it('counts a maybe half, prefers a yes, then the earlier day; none before anybody can', () => {
    expect(bestOf([o('a', '2027-01-09', 2, 1), o('b', '2027-01-16', 3)])?.id).toBe('b');
    expect(bestOf([o('a', '2027-01-09', 1, 2), o('b', '2027-01-16', 2)])?.id).toBe('b');
    expect(bestOf([o('b', '2027-01-16', 2), o('a', '2027-01-09', 2)])?.id).toBe('a');
    expect(bestOf([o('a', '2027-01-09', 0, 0, 3)])).toBeNull();
  });
  it('says its counts', () => {
    expect(countsText(o('a', '2027-01-09', 3, 1, 1))).toBe('3 can, 1 maybe, 1 can’t');
    expect(countsText(o('a', '2027-01-09', 0))).toBe('No answers yet');
  });
});
it('writes days and names as people say them', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 30, 31].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '30th', '31st']);
  expect([listOf(['Alex']), listOf(['Alex', 'Sam']), listOf(['Alex', 'Robin', 'Sam'])]).toEqual(['Alex', 'Alex and Sam', 'Alex, Robin and Sam']);
});
it('nobody turns an age on a day that is not their birthday', () => {
  const c = { name: 'Robin’s birthday', nextDate: '2027-01-12', ownDate: '2027-01-12', daysUntil: 18, birthdays: [{ personId: 'r', turns: 42 }] } as unknown as Celebration;
  expect(comingLine(c, 'r')).toBe('Turns 42 in 18 days');
  expect(comingLine({ ...c, nextDate: '2027-01-16', daysUntil: 22 }, 'r')).toBe('Celebrating in 22 days');
  // further than a month: a long date, written out in English as en-GB writes it (slice 0.4)
  expect(comingLine({ ...c, nextDate: '2031-12-01', ownDate: '2031-12-01', daysUntil: 1800 }, 'r')).toBe('Turns 42 on 1 December 2031');
});
