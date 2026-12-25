// The three boxes of a birthday (birthday.tsx), and how one is written.
import { describe, expect, it } from 'vitest';
import { readBirthday } from '../src/birthday';
import { birthdayText } from '../src/format';

describe('a birthday', () => {
  const read = (d: string, m: string, y: string) => readBirthday(d, m, y, '2026-12-25');
  it('is a day, or a day and month when the year is left empty', () => {
    expect(read('9', '5', '2018')).toEqual({ birthday: '2018-05-09' });
    expect(read('9', '5', ' ')).toEqual({ birthday: '05-09' });
    expect(read('29', '2', '')).toEqual({ birthday: '02-29' });
    expect(read('25', '12', '2026')).toEqual({ birthday: '2026-12-25' });
  });
  it('says what is wrong in plain words', () => {
    expect(read('', '5', '2018')).toEqual({ error: 'Choose the day and the month.' });
    expect(read('9', '5', '85')).toEqual({ error: expect.stringContaining('four digits') });
    expect(read('29', '2', '1985')).toEqual({ error: 'February 1985 has only 28 days.' });
    expect(read('31', '4', '')).toEqual({ error: 'April has only 30 days.' });
    expect(read('26', '12', '2026')).toEqual({ error: expect.stringContaining('not come yet') });
  });
  it('is written with its year only when it is known', () => {
    expect([birthdayText('1985-03-12'), birthdayText('03-12')]).toEqual(['12 March 1985', '12 March']);
  });
});
