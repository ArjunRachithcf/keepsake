// Public holiday calendars (slice 6.2c, ADR 0019): which countries have one and where it is, and which of a calendar's
// events are which festival. The names below are as Google's calendars wrote them on 2026-12-30.
import { describe, expect, it } from 'vitest';
import { holidayFestivals, HOLIDAY_SLACK_DAYS } from '../src/festivals';
import { HOLIDAY_COUNTRIES, HOLIDAY_HOST, holidayCalendarUrl, isHolidayCountry, MAX_HOLIDAY_COUNTRIES } from '../src/holidays';

describe('the countries with a public holiday calendar', () => {
  it('are ISO codes, each once, in order, the big ones among them', () => {
    expect(HOLIDAY_COUNTRIES.length).toBeGreaterThan(200);
    expect(HOLIDAY_COUNTRIES.every((c) => /^[A-Z]{2}$/.test(c))).toBe(true);
    expect([...HOLIDAY_COUNTRIES].sort()).toEqual(HOLIDAY_COUNTRIES);
    expect(new Set(HOLIDAY_COUNTRIES).size).toBe(HOLIDAY_COUNTRIES.length);
    for (const c of ['CH', 'DE', 'FR', 'GB', 'IN', 'IS', 'JP', 'US', 'IL']) expect(isHolidayCountry(c), c).toBe(true);
    // not ISO 3166-1 (Google answers for some), lower case, or nothing
    for (const c of ['UK', 'EU', 'ch', 'XX', '', 12, null]) expect(isHolidayCountry(c), String(c)).toBe(false);
    expect(MAX_HOLIDAY_COUNTRIES).toBe(10);
  });

  it('are at Google\'s calendar host, under the ISO code or the older name, with # and @ written once as %23 and %40', () => {
    const at = (id: string) => `https://${HOLIDAY_HOST}/calendar/ical/en.${id}%23holiday%40group.v.calendar.google.com/public/basic.ics`;
    expect(holidayCalendarUrl('CH')).toBe(at('ch'));
    expect(holidayCalendarUrl('IS')).toBe(at('is'));
    expect(holidayCalendarUrl('FR')).toBe(at('french'));
    expect(holidayCalendarUrl('IN')).toBe(at('indian'));
    expect(holidayCalendarUrl('GB')).toBe(at('uk'));
    expect(holidayCalendarUrl('US')).toBe(at('usa'));
    expect(holidayCalendarUrl('IL')).toBe(at('jewish'));
    expect(holidayCalendarUrl('XX')).toBeNull();
    expect(holidayCalendarUrl('ch')).toBeNull();
    expect(new URL(holidayCalendarUrl('JP')!).pathname).toBe('/calendar/ical/en.japanese%23holiday%40group.v.calendar.google.com/public/basic.ics');
  });
});

describe('a calendar\'s events as festivals', () => {
  const of = (events: [string, string][]) => Object.fromEntries([...holidayFestivals(events.map(([date, name]) => ({ date, name })))]
    .map(([k, years]) => [k, Object.fromEntries(years)]));

  it('reads Easter and the days counted from it, as each calendar names them', () => {
    expect(of([
      ['2027-03-26', 'Good Friday (regional holiday)'], ['2027-03-28', 'Easter Sunday'], ['2027-03-29', 'Easter Monday'],
      ['2027-05-06', 'Ascension Day'], ['2027-05-16', 'Whit Sunday'], ['2027-05-17', 'Pentecost Monday (regional holiday)'],
    ])).toEqual({
      good_friday: { 2027: '2027-03-26' }, easter: { 2027: '2027-03-28' }, easter_monday: { 2027: '2027-03-29' },
      ascension: { 2027: '2027-05-06' }, pentecost: { 2027: '2027-05-16' }, whit_monday: { 2027: '2027-05-17' },
    });
  });

  it('tells two Mother\'s Days and three Father\'s Days apart by their date', () => {
    // Mother's Day on the last Sunday of May; the days with a curly apostrophe; Father's Day on Ascension
    expect(of([['2027-05-30', 'Mother\'s Day'], ['2028-05-28', 'Mother\'s Day'], ['2027-06-20', 'Father\'s Day']]))
      .toEqual({ mothers_day_fr: { 2027: '2027-05-30', 2028: '2028-05-28' }, fathers_day: { 2027: '2027-06-20' } });
    expect(of([['2027-05-09', 'Mother’s Day'], ['2027-06-06', 'Father’s Day']])).toEqual({ mothers_day: { 2027: '2027-05-09' }, fathers_day_ch: { 2027: '2027-06-06' } });
    expect(of([['2027-05-06', 'Father’s Day']])).toEqual({ fathers_day_de: { 2027: '2027-05-06' } });
    // Easter Sunday on Orthodox Easter is that one
    expect(of([['2027-05-02', 'Easter Sunday']])).toEqual({ orthodox_easter: { 2027: '2027-05-02' } });
    // a Mother's Day in another season is none of Keepsake's
    expect(of([['2027-11-28', 'Mother\'s Day']])).toEqual({});
  });

  it('takes a festival a rule gives only on its own date: another date is another country\'s observance (review of 6.2c)', () => {
    // a date that is none of theirs, even a day or a week off, is none of Keepsake's festivals
    expect(of([['2027-04-04', 'Easter Sunday'], ['2027-05-10', 'Mother\'s Day']])).toEqual({});
    // Romania's calendar: Mother's Day on the first Sunday of May, Father's Day on the second, as Google wrote them
    expect(of([['2027-05-02', 'Mother’s Day'], ['2027-05-09', 'Father’s Day'], ['2028-05-07', 'Mother’s Day'], ['2028-05-14', 'Father’s Day']])).toEqual({});
    // Greece's and Romania's Orthodox days: only Orthodox Easter Sunday, never a western festival, even on its date
    expect(of([
      ['2027-04-30', 'Orthodox Good Friday'], ['2027-05-02', 'Orthodox Easter Sunday'], ['2027-05-03', 'Orthodox Easter Monday'],
      ['2027-06-20', 'Orthodox Pentecost'], ['2028-04-14', 'Orthodox Good Friday'], ['2028-04-16', 'Orthodox Easter'],
      ['2028-04-14', 'Gregorian Long Friday'], ['2028-04-17', 'Gregorian Easter Monday'],
    ])).toEqual({ orthodox_easter: { 2027: '2027-05-02', 2028: '2028-04-16' }, easter_monday: { 2028: '2028-04-17' } });
  });

  it('reads the table\'s festivals, a day apart from the table too, and nothing else of the calendar', () => {
    expect(of([
      ['2027-03-21', 'Holika Dahana'], ['2027-03-22', 'Holi'], ['2027-08-17', 'Raksha Bandhan'], ['2027-09-12', 'Onam'],
      ['2027-10-30', 'Diwali/Deepavali'], ['2027-08-25', 'Janmashtami'], ['2027-01-26', 'Republic Day'],
    ])).toEqual({ holi: { 2027: '2027-03-22' }, raksha_bandhan: { 2027: '2027-08-17' }, onam: { 2027: '2027-09-12' }, diwali: { 2027: '2027-10-30' } });
    // up to three days from the table's date; further is another day of that name
    expect(HOLIDAY_SLACK_DAYS).toBe(3);
    expect(of([['2027-11-01', 'Diwali/Deepavali'], ['2027-11-02', 'Deepavali'], ['2027-03-26', 'Holi']])).toEqual({ diwali: { 2027: '2027-11-01' } });
  });

  it('takes a festival past the shipped table\'s end from the calendar alone, and of two events the nearer', () => {
    expect(of([['2032-11-02', 'Diwali/Deepavali']])).toEqual({ diwali: { 2032: '2032-11-02' } });
    // the eve and the day: the table's 6 February 2027
    expect(of([['2027-02-05', 'Chinese New Year\'s Eve'], ['2027-02-06', 'Chinese New Year\'s Day']])).toEqual({ lunar_new_year: { 2027: '2027-02-06' } });
    // a name that is no festival, someone's own day, a date that is not one
    expect(of([['2027-08-01', 'Icelandic National Day'], ['2027-03-28', 'Queen\'s birthday at Easter'], ['2027-13-01', 'Easter Sunday']])).toEqual({});
    expect(of([['2027-11-25', 'Thanksgiving Day']])).toEqual({ thanksgiving_us: { 2027: '2027-11-25' } });
  });

  it('takes no eve, further day, day off, holiday or observed day for the festival itself, in either order (review of 6.2c)', () => {
    const both = (events: [string, string][]) => { const a = of(events); expect(of([...events].reverse())).toEqual(a); return a; };
    // past the table's end, as within it
    expect(both([['2032-02-10', 'Chinese New Year\'s Eve'], ['2032-02-11', 'Chinese New Year']])).toEqual({ lunar_new_year: { 2032: '2032-02-11' } });
    expect(both([['2032-11-02', 'Day off for Diwali/Deepavali'], ['2032-11-01', 'Diwali/Deepavali']])).toEqual({ diwali: { 2032: '2032-11-01' } });
    expect(both([['2032-02-12', 'Second Day of Lunar New Year'], ['2032-02-11', 'Lunar New Year\'s Day'], ['2032-02-13', 'Spring Festival Holiday']])).toEqual({ lunar_new_year: { 2032: '2032-02-11' } });
    expect(both([['2027-02-08', 'Chinese New Year Holiday (regional holiday)'], ['2027-02-07', 'Second Day of Chinese New Year (regional holiday)'], ['2027-02-06', 'Chinese New Year\'s Day']]))
      .toEqual({ lunar_new_year: { 2027: '2027-02-06' } });
    // and none when only those are listed
    expect(of([['2032-02-10', 'Chinese New Year\'s Eve'], ['2032-11-02', 'Day off for Diwali/Deepavali'], ['2032-02-12', 'Fourth Day of Lunar New Year'], ['2027-12-26', 'Christmas Day (substitute)']])).toEqual({});
    // what a calendar adds that says nothing of the day is read past
    expect(of([['2027-10-30', 'Diwali (regional holiday)'], ['2027-03-28', 'Easter Sunday (regional holiday) (tentative)']])).toEqual({ diwali: { 2027: '2027-10-30' }, easter: { 2027: '2027-03-28' } });
  });

  it('takes a festival past the table\'s end only when its name has that one date that year (review of 6.2c)', () => {
    expect(of([['2032-11-01', 'Diwali'], ['2032-11-02', 'Deepavali']])).toEqual({});
    expect(of([['2032-11-01', 'Diwali'], ['2032-11-01', 'Deepavali'], ['2033-10-21', 'Diwali']])).toEqual({ diwali: { 2032: '2032-11-01', 2033: '2033-10-21' } });
    // within the table's years two as near are the earlier, whatever their order in the file
    for (const events of [[['2027-02-05', 'Lunar New Year'], ['2027-02-07', 'Lunar New Year']], [['2027-02-07', 'Lunar New Year'], ['2027-02-05', 'Lunar New Year']]] as [string, string][][]) {
      expect(of(events)).toEqual({ lunar_new_year: { 2027: '2027-02-05' } });
    }
  });

  it('reads Hanukkah from the first of its days as a calendar counts them, the evening before, as the table (review of 6.2c)', () => {
    // as Google's calendar for Israel lists them: from the first whole day, the day after the first candle
    const days = (first: string) => Array.from({ length: 8 }, (_, i): [string, string] => [new Date(Date.parse(`${first}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10), `Hanukkah (Day ${i + 1})${i === 5 ? ' / Rosh Chodesh Tevet' : ''}`]);
    expect(of([...days('2027-12-25'), ...days('2028-12-13'), ...days('2032-11-28')].reverse()))
      .toEqual({ hanukkah: { 2027: '2027-12-24', 2028: '2028-12-12', 2032: '2032-11-27' } });
    // a Hanukkah that says no day is none: it could be either
    expect(of([['2027-12-24', 'Hanukkah'], ['2027-12-25', 'Chanukah'], ['2032-11-28', 'Hanukkah']])).toEqual({});
  });
});
