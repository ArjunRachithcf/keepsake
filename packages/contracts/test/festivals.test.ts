// The festivals whose date moves (slice 6.2b, ADR 0019): the computed rules against dates known from elsewhere, the
// shipped table against the dates checked by hand, and the names a celebration may be called.
import { describe, expect, it } from 'vitest';
import { easter, festivalDate, festivalFor, festivalNext, festivalOn, festivalsNamed, festivalUntil, FESTIVAL_KEYS, FESTIVALS, isFestival, mothersDayFrance, orthodoxEaster } from '../src/festivals';

describe('the computed rules', () => {
  it('give Western Easter (2028 is 16 April)', () => {
    expect(easter(2028)).toBe('2028-04-16');
    // Known Easter Sundays, the earliest and latest it can fall, and the centuries' edges.
    expect([2024, 2025, 2026, 2027, 2038, 2285 - 400, 1900, 2000, 2100, 2200].map(easter))
      .toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25', '1885-04-05', '1900-04-15', '2000-04-23', '2100-03-28', '2200-04-06']);
    expect(easter(2008)).toBe('2008-03-23');
    expect(easter(2011)).toBe('2011-04-24');
  });

  it('give Orthodox Easter as a Gregorian date', () => {
    expect([2024, 2025, 2026, 2027, 2028].map(orthodoxEaster)).toEqual(['2024-05-05', '2025-04-20', '2026-04-12', '2027-05-02', '2028-04-16']);
  });

  it('count the days from Easter', () => {
    expect(['good_friday', 'easter_monday', 'ascension', 'pentecost', 'whit_monday', 'mothering_sunday', 'fathers_day_de'].map((k) => festivalDate(k, 2027)?.date))
      .toEqual(['2027-03-26', '2027-03-29', '2027-05-06', '2027-05-16', '2027-05-17', '2027-03-07', '2027-05-06']);
  });

  it('give Mother\'s Day on the second Sunday of May, and in France on the last, but for Pentecost', () => {
    expect([2026, 2027, 2028].map((y) => festivalDate('mothers_day', y)?.date)).toEqual(['2026-05-10', '2027-05-09', '2028-05-14']);
    expect([2026, 2027, 2028].map(mothersDayFrance)).toEqual(['2026-05-31', '2027-05-30', '2028-05-28']);
    // The exception: Pentecost on the last Sunday of May moves it to the first of June (2012, 2023, 2034).
    expect([2012, 2023, 2034].map((y) => festivalDate('pentecost', y)?.date)).toEqual(['2012-05-27', '2023-05-28', '2034-05-28']);
    expect([2012, 2023, 2034].map(mothersDayFrance)).toEqual(['2012-06-03', '2023-06-04', '2034-06-04']);
  });

  it('give Father\'s Day and Thanksgiving', () => {
    expect(festivalDate('fathers_day', 2027)?.date).toBe('2027-06-20');
    expect(festivalDate('fathers_day_ch', 2027)?.date).toBe('2027-06-06');
    expect([2026, 2027, 2028].map((y) => festivalDate('thanksgiving_us', y)?.date)).toEqual(['2026-11-26', '2027-11-25', '2028-11-23']);
    expect([2026, 2027].map((y) => festivalDate('thanksgiving_ca', y)?.date)).toEqual(['2026-10-12', '2027-10-11']);
  });

  it('say where each date comes from', () => {
    expect(festivalDate('easter', 2027)).toEqual({ date: '2027-03-28', source: 'rule' });
    expect(festivalDate('diwali', 2027)).toEqual({ date: '2027-10-29', source: 'table' });
  });
});

describe('the shipped table', () => {
  it('holds Diwali on the two dates checked by hand', () => {
    expect(festivalDate('diwali', 2027)?.date).toBe('2027-10-29');
    expect(festivalDate('diwali', 2028)?.date).toBe('2028-10-17');
  });

  it('has no date for a year it does not hold, and says until when it holds them', () => {
    expect(festivalDate('diwali', 2032)).toBeNull();
    expect(festivalUntil('diwali')).toBe(2031);
    expect(festivalUntil('easter')).toBeNull();
  });

  it('has a source for every festival, and every date in its own year, unique and real', () => {
    for (const k of FESTIVAL_KEYS) {
      const f = FESTIVALS[k];
      expect(f.source.length, k).toBeGreaterThan(10);
      if (f.kind !== 'table') continue;
      for (const [y, d] of Object.entries(f.dates)) {
        expect(d.slice(0, 4), `${k} ${y}`).toBe(y);
        expect(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10), `${k} ${y}`).toBe(d);
      }
    }
  });
});

describe('a festival', () => {
  it('is one Keepsake knows, or none', () => {
    expect(isFestival('easter')).toBe(true);
    expect(isFestival('toString')).toBe(false);
    expect(isFestival('carnival')).toBe(false);
    expect(festivalDate('carnival', 2027)).toBeNull();
    expect(festivalDate(null, 2027)).toBeNull();
  });

  it('comes next on or after a day, this year or next', () => {
    expect(festivalNext('easter', '2027-03-28')).toBe('2027-03-28');
    expect(festivalNext('easter', '2027-03-29')).toBe('2028-04-16');
    expect(festivalNext('diwali', '2031-11-15')).toBeNull();
  });
});

describe('the names a festival is called', () => {
  it('in the five languages', () => {
    expect(['Easter', 'Pâques', 'Ostern', 'ईस्टर', 'ഈസ്റ്റർ'].map((n) => festivalsNamed(n)[0])).toEqual(Array(5).fill('easter'));
    expect(['Diwali', 'Deepavali', 'दिवाली', 'ദീപാവലി'].map((n) => festivalsNamed(n)[0])).toEqual(Array(4).fill('diwali'));
    expect(['Onam', 'ഓണം'].map((n) => festivalsNamed(n)[0])).toEqual(['onam', 'onam']);
    expect(festivalsNamed('Fête des mères')).toEqual(['mothers_day_fr', 'mothers_day']);
    expect(festivalsNamed('Muttertag')[0]).toBe('mothers_day');
    expect(festivalsNamed('Mother’s Day')[0]).toBe('mothers_day');
    expect(festivalsNamed('Orthodox Easter')).toEqual(['orthodox_easter']);
    expect(festivalsNamed('Easter Monday')).toEqual(['easter_monday']);
    expect(festivalsNamed('Thanksgiving')[0]).toBe('thanksgiving_us');
    // written other ways (review of 6.2b)
    expect(festivalsNamed('Mothers\' Day')[0]).toBe('mothers_day');
    expect(festivalsNamed('Mothers Day')[0]).toBe('mothers_day');
    expect(festivalsNamed('Fathers’ Day')[0]).toBe('fathers_day');
    expect(festivalsNamed('Ostersonntag')[0]).toBe('easter');
    expect(festivalsNamed('La Pâque orthodoxe')).toEqual(['orthodox_easter']);
  });

  it('never in someone\'s own day or another word', () => {
    expect(festivalsNamed('Ada’s birthday at Easter')).toEqual([]);
    expect(festivalsNamed('Summer holiday')).toEqual([]);
    expect(festivalsNamed('Christmas')).toEqual([]);
    // "la Pâque" is Passover, not Easter; a wedding anniversary in German, Hindi and Malayalam (review of 6.2b)
    expect(festivalsNamed('Pâque juive')).toEqual([]);
    expect(['Hochzeitstag an Ostern', 'ईस्टर पर सालगिरह', 'ഈസ്റ്റർ വിവാഹ വാർഷികം'].map(festivalsNamed)).toEqual([[], [], []]);
    expect(festivalsNamed('')).toEqual([]);
  });

  it('chosen by the date typed, else the likeliest', () => {
    expect(festivalFor('Fête des mères', '2027-05-09')).toBe('mothers_day');
    expect(festivalFor('Fête des mères', '2027-05-30')).toBe('mothers_day_fr');
    expect(festivalFor('Fête des mères', '2027-01-01')).toBe('mothers_day_fr');
    expect(festivalFor('Easter', '2027-03-29')).toBe('easter_monday');
    expect(festivalFor('Lunch')).toBeNull();
    expect(festivalOn('Easter', '2027-03-28')).toBe('easter');
    expect(festivalOn('Easter', '2027-04-04')).toBeNull();
  });
});
