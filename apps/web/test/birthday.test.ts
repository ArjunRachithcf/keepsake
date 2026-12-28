// The three boxes of a birthday (birthday.tsx), and how one is written.
import { describe, expect, it } from 'vitest';
import { needsBirthday, readBirthday } from '../src/birthday';
import { listsWords } from '../src/blocks';
import { birthdayText } from '../src/format';

describe('a birthday', () => {
  const read = (d: string, m: string, y: string) => readBirthday(d, m, y, '2026-12-25');
  it('is a whole date', () => {
    expect(read('9', '5', '2018')).toEqual({ birthday: '2018-05-09' });
    expect(read('29', '2', '1984')).toEqual({ birthday: '1984-02-29' });
    expect(read('25', '12', '2026')).toEqual({ birthday: '2026-12-25' });
  });
  it('or a day and a month alone: the year is optional (slice 4.3)', () => {
    expect(read('9', '5', '')).toEqual({ birthday: '05-09' });
    expect(read('9', '5', ' ')).toEqual({ birthday: '05-09' });
    expect(read('29', '2', '')).toEqual({ birthday: '02-29' });
    expect(read('31', '12', '')).toEqual({ birthday: '12-31' });
  });
  it('says what is wrong in plain words', () => {
    expect(read('', '5', '2018')).toEqual({ error: 'Choose the day and the month.' });
    expect(read('30', '2', '')).toEqual({ error: 'February has only 29 days.' });
    expect(read('31', '4', '')).toEqual({ error: 'April has only 30 days.' });
    expect(read('9', '5', '85')).toEqual({ error: expect.stringContaining('four digits') });
    expect(read('29', '2', '1985')).toEqual({ error: 'February 1985 has only 28 days.' });
    expect(read('31', '4', '1985')).toEqual({ error: 'April 1985 has only 30 days.' });
    expect(read('26', '12', '2026')).toEqual({ error: expect.stringContaining('not come yet') });
  });
  it('is asked for until it is set, with or without its year', () => {
    const of = (birthday: string | null) => needsBirthday({ birthday } as Parameters<typeof needsBirthday>[0]);
    expect([of(null), of('03-12'), of('1985-03-12')]).toEqual([true, false, false]);
  });
  it('is written with its year only when it is known', () => {
    expect([birthdayText('1985-03-12'), birthdayText('03-12')]).toEqual(['12 March 1985', '12 March']);
  });
});

describe('whose lists a celebration has', () => {
  const name = (id: string) => ({ a: 'Alex', r: 'Robin', s: 'Sam' })[id] ?? 'Someone';
  const words = (label: string, people: string[], birthday = true) => { const w = listsWords({ name: label, people, birthdays: birthday ? people.map((personId) => ({ personId, turns: null })) : [] }, 'a', name); return [w.title, w.go]; };
  it('a birthday is theirs, never everyone’s', () => {
    expect(words('Robin’s birthday', ['r'])).toEqual(['What Robin would like', 'See what Robin would like']);
    expect(words('Alex’s birthday', ['a'])).toEqual(['What you would like', 'See Alex’s birthday']);
    expect(words('Robin and Sam’s birthday', ['r', 's'])).toEqual(['What Robin and Sam would like', 'See what Robin and Sam would like']);
    expect(words('Alex and Robin’s birthday', ['r', 'a'])[0]).toBe('What you and Robin would like');
  });
  it('any other day with more than one person is everyone’s', () => {
    expect(words('Christmas', ['a', 'r'], false)).toEqual(['Everyone’s lists', 'See everyone’s lists for Christmas']);
    expect(words('Name day', ['r'], false)[0]).toBe('What Robin would like');
  });
});
