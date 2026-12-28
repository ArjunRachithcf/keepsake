// @vitest-environment happy-dom
// Name the clock (slice 1.2, ADR 0017): a time is typed on the device's clock and the field says whose; wherever a
// clock time shows and the device's zone reads another time than the household's, both are written, "19:00 for you
// (15:30 in Zurich)", with the place an admin named or the zone's main city; the days stay the household's, so the
// countdown and "When will you give it?" say which day it is there. Summer time comes from Intl: changes in
// Europe/Zurich and Australia/Adelaide (a half-hour zone, its summer in December), and a zone without one (Asia/Tokyo).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Household } from '../src/api';
import { countedIn } from '../src/countdown';
import { defaultDrawOptions, DrawFields, drawInput } from '../src/draw';
import { addDays, batchAt, batchDaily, batchPromise, clockAt, clockOf, dayEnd, clockDiffers, dateTime, fromZoned, placeName, setDeviceZone, setTimeZone, slotTime, throughDay, toZoned, until, yourClock } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader, t } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(async () => { setTimeZone(null); setDeviceZone(undefined); setReader({ kid: false }); await setLocale('en'); });

describe('a time typed on a clock, as an instant (fromZoned, toZoned)', () => {
  it('reads a time in a half-hour zone in its summer and its winter, and in Asia/Tokyo', () => {
    expect(fromZoned('2026-12-24T19:00', 'Australia/Adelaide')).toBe('2026-12-24T08:30:00.000Z');
    expect(fromZoned('2027-07-01T19:00', 'Australia/Adelaide')).toBe('2027-07-01T09:30:00.000Z');
    expect(fromZoned('2027-07-01T09:00', 'Asia/Tokyo')).toBe('2027-07-01T00:00:00.000Z');
    expect(toZoned('2026-12-24T08:30:00.000Z', 'Australia/Adelaide')).toBe('2026-12-24T19:00');
  });
  it('follows Zurich\'s summer time, in winter, in summer and on both days the clocks change', () => {
    expect(fromZoned('2026-12-24T19:00', 'Europe/Zurich')).toBe('2026-12-24T18:00:00.000Z');
    expect(fromZoned('2027-07-01T19:00', 'Europe/Zurich')).toBe('2027-07-01T17:00:00.000Z');
    // 28 March 2027: 02:00 becomes 03:00. Either side of the gap is itself; a time in it is the moment an hour later,
    // as a browser's datetime-local field takes it
    expect(fromZoned('2027-03-28T01:30', 'Europe/Zurich')).toBe('2027-03-28T00:30:00.000Z');
    expect(fromZoned('2027-03-28T03:30', 'Europe/Zurich')).toBe('2027-03-28T01:30:00.000Z');
    expect(fromZoned('2027-03-28T02:30', 'Europe/Zurich')).toBe('2027-03-28T01:30:00.000Z');
    // 31 October 2027: 03:00 becomes 02:00 again. A time that happens twice is the first
    expect(fromZoned('2027-10-31T02:30', 'Europe/Zurich')).toBe('2027-10-31T00:30:00.000Z');
    expect(fromZoned('2027-10-31T03:30', 'Europe/Zurich')).toBe('2027-10-31T02:30:00.000Z');
    expect(toZoned('2027-03-28T01:30:00.000Z', 'Europe/Zurich')).toBe('2027-03-28T03:30');
    expect(toZoned('2027-10-31T01:30:00.000Z', 'Europe/Zurich')).toBe('2027-10-31T02:30');
  });
  // PR #49 review: offsets read only three hours either side of the wall time missed the change in zones far from UTC,
  // and these came out an hour wrong
  it('follows the change days of zones far from UTC: Los Angeles, Adelaide and Auckland', () => {
    const cases: [string, string, string][] = [
      // Los Angeles, 8 March 2026: 02:00 PST becomes 03:00 PDT (10:00Z)
      ['America/Los_Angeles', '2026-03-07T22:00', '2026-03-08T06:00:00.000Z'],
      ['America/Los_Angeles', '2026-03-08T01:30', '2026-03-08T09:30:00.000Z'],
      ['America/Los_Angeles', '2026-03-08T02:30', '2026-03-08T10:30:00.000Z'], // skipped: an hour later, 03:30
      ['America/Los_Angeles', '2026-03-08T03:30', '2026-03-08T10:30:00.000Z'],
      ['America/Los_Angeles', '2026-03-08T06:00', '2026-03-08T13:00:00.000Z'],
      // Los Angeles, 1 November 2026: 02:00 PDT becomes 01:00 PST (09:00Z)
      ['America/Los_Angeles', '2026-10-31T22:00', '2026-11-01T05:00:00.000Z'],
      ['America/Los_Angeles', '2026-11-01T00:30', '2026-11-01T07:30:00.000Z'],
      ['America/Los_Angeles', '2026-11-01T01:30', '2026-11-01T08:30:00.000Z'], // doubled: the first
      ['America/Los_Angeles', '2026-11-01T03:00', '2026-11-01T11:00:00.000Z'],
      ['America/Los_Angeles', '2026-11-01T06:00', '2026-11-01T14:00:00.000Z'],
      // Adelaide, 5 April 2026: 03:00 ACDT (+10:30) becomes 02:00 ACST (+9:30) (16:30Z on the 4th)
      ['Australia/Adelaide', '2026-04-04T22:00', '2026-04-04T11:30:00.000Z'],
      ['Australia/Adelaide', '2026-04-05T01:00', '2026-04-04T14:30:00.000Z'],
      ['Australia/Adelaide', '2026-04-05T02:30', '2026-04-04T16:00:00.000Z'], // doubled: the first
      ['Australia/Adelaide', '2026-04-05T05:00', '2026-04-04T19:30:00.000Z'],
      // Adelaide, 4 October 2026: 02:00 ACST becomes 03:00 ACDT (16:30Z on the 3rd)
      ['Australia/Adelaide', '2026-10-03T23:00', '2026-10-03T13:30:00.000Z'],
      ['Australia/Adelaide', '2026-10-04T01:30', '2026-10-03T16:00:00.000Z'],
      ['Australia/Adelaide', '2026-10-04T02:30', '2026-10-03T17:00:00.000Z'], // skipped: an hour later, 03:30
      ['Australia/Adelaide', '2026-10-04T06:00', '2026-10-03T19:30:00.000Z'],
      // Auckland, 5 April 2026: 03:00 NZDT (+13) becomes 02:00 NZST (+12) (14:00Z on the 4th)
      ['Pacific/Auckland', '2026-04-04T20:00', '2026-04-04T07:00:00.000Z'],
      ['Pacific/Auckland', '2026-04-05T02:30', '2026-04-04T13:30:00.000Z'], // doubled: the first
      ['Pacific/Auckland', '2026-04-05T06:00', '2026-04-04T18:00:00.000Z'],
      // Auckland, 27 September 2026: 02:00 NZST becomes 03:00 NZDT (14:00Z on the 26th)
      ['Pacific/Auckland', '2026-09-26T22:00', '2026-09-26T10:00:00.000Z'],
      ['Pacific/Auckland', '2026-09-27T01:30', '2026-09-26T13:30:00.000Z'],
      ['Pacific/Auckland', '2026-09-27T02:30', '2026-09-26T14:30:00.000Z'], // skipped: an hour later, 03:30
      ['Pacific/Auckland', '2026-09-27T05:00', '2026-09-26T16:00:00.000Z'],
    ];
    for (const [tz, local, instant] of cases) expect([tz, local, fromZoned(local, tz)]).toEqual([tz, local, instant]);
  });
  it('goes back and forth unchanged every quarter hour across each change day, but for the skipped hour', () => {
    const days: [string, string, string][] = [
      ['America/Los_Angeles', '2026-03-08', '02'], ['America/Los_Angeles', '2026-11-01', ''],
      ['Australia/Adelaide', '2026-04-05', ''], ['Australia/Adelaide', '2026-10-04', '02'],
      ['Pacific/Auckland', '2026-04-05', ''], ['Pacific/Auckland', '2026-09-27', '02'],
      ['Europe/Zurich', '2027-03-28', '02'], ['Europe/Zurich', '2027-10-31', ''],
    ];
    for (const [tz, d, skipped] of days) {
      for (const on of [addDays(d, -1), d, addDays(d, 1)]) {
        for (let q = 0; q < 96; q++) {
          const local = `${on}T${String(Math.floor(q / 4)).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`;
          const back = toZoned(fromZoned(local, tz), tz);
          if (on === d && local.slice(11, 13) === skipped) expect([tz, local, back]).toEqual([tz, local, `${on}T03${local.slice(13)}`]);
          else expect([tz, local, back]).toEqual([tz, local, local]);
        }
      }
    }
  });
  it('takes the device\'s zone when given none, and goes back and forth unchanged', () => {
    setDeviceZone('Australia/Adelaide');
    expect(fromZoned('2026-12-24T19:00')).toBe('2026-12-24T08:30:00.000Z');
    for (const local of ['2026-12-24T19:00', '2027-03-28T05:15', '2027-10-31T23:59']) expect(toZoned(fromZoned(local))).toBe(local);
    expect(() => fromZoned('tomorrow')).toThrow(RangeError);
  });
  // slice 1.2 review: Date.UTC reads a year below 100 as 19xx, so a datetime-local field's "0026" (a year half typed)
  // was saved as 1926. A year below 1000 is refused, as one of five digits is
  it('refuses a year of fewer than four digits rather than moving it to the 1900s', () => {
    expect(() => fromZoned('0050-01-01T10:00', 'Europe/Zurich')).toThrow(RangeError);
    expect(() => fromZoned('0999-12-24T19:00', 'Europe/Zurich')).toThrow(RangeError);
    expect(fromZoned('1000-01-01T10:00', 'UTC')).toBe('1000-01-01T10:00:00.000Z');
  });
});

describe('a clock time on both clocks where they differ', () => {
  it('writes one time where the device is in the household\'s zone, and both where it is not', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(dateTime('2026-12-24T18:00:00.000Z')).toBe('Thu, 24 Dec 2026, 19:00');
    expect(clockAt('2026-12-24T18:00:00.000Z')).toBe('19:00');
    expect(clockDiffers('2026-12-24T18:00:00.000Z')).toBe(false);
    expect(yourClock('2026-12-24T18:00:00.000Z')).toBeNull();
    setDeviceZone('Australia/Adelaide');
    expect(dateTime('2026-12-24T08:30:00.000Z')).toBe('Thu, 24 Dec 2026, 19:00 for you (09:30 in Zurich)');
    // in July Zurich's summer and Adelaide's winter bring them two hours nearer
    expect(dateTime('2027-07-01T09:30:00.000Z')).toBe('Thu, 1 Jul 2027, 19:00 for you (11:30 in Zurich)');
    expect(clockAt('2026-12-24T08:30:00.000Z')).toBe('19:00 for you (09:30 in Zurich)');
    expect(yourClock('2026-12-24T08:30:00.000Z')).toBe('19:00');
  });
  it('gives each time its day where the two days differ', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    expect(dateTime('2026-12-24T20:00:00.000Z')).toBe('Fri, 25 Dec 2026, 06:30 for you (24 Dec, 21:00 in Zurich)');
    expect(clockAt('2026-12-24T20:00:00.000Z')).toBe('25 Dec, 06:30 for you (24 Dec, 21:00 in Zurich)');
    expect(yourClock('2026-12-24T20:00:00.000Z')).toBe('25 Dec, 06:30');
  });
  it('names the place an admin typed, else the zone\'s main city', () => {
    setDeviceZone('Asia/Tokyo');
    setTimeZone('America/Argentina/Buenos_Aires');
    expect(placeName()).toBe('Buenos Aires, Argentina');
    setTimeZone('Atlantic/Reykjavik', '  Lakeside  ');
    expect(placeName()).toBe('Lakeside');
    expect(clockAt('2026-12-24T10:00:00.000Z')).toBe('19:00 for you (10:00 in Lakeside)');
    setTimeZone('Atlantic/Reykjavik', '');
    expect(placeName()).toBe('Reykjavik');
  });
  it('says nothing twice before the household\'s zone is known', () => {
    setDeviceZone('Australia/Adelaide');
    expect(clockAt('2026-12-24T08:30:00.000Z')).toBe('19:00');
    expect(batchDaily()).toBe('08:00');
    expect(batchAt('2026-12-25', null, new Date('2026-12-24T10:00:00Z'))).toBe('25 Dec at 08:00');
    expect(batchPromise()).toBe('Tomorrow at 08:00.');
  });
  it('in French, for a grown-up and for a kid', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    await setLocale('fr');
    expect(clockAt('2026-12-24T08:30:00.000Z')).toBe('19:00 pour vous (09:30 à Zurich)');
    setReader({ kid: true });
    expect(clockAt('2026-12-24T08:30:00.000Z')).toBe('19:00 pour toi (09:30 à Zurich)');
  });
});

describe('the morning batch, in the sentences that say it', () => {
  const now = new Date('2026-12-24T10:00:00.000Z'); // 11:00 in Zurich, 02:00 in Los Angeles, 20:30 in Adelaide
  it('every day: the time only, and which day it is here where that is not the household\'s', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(batchDaily(now)).toBe('08:00');
    setDeviceZone('Australia/Adelaide');
    expect(batchDaily(now)).toBe('17:30 for you (08:00 in Zurich)');
    // a device behind the household gets it the evening before: no date in a daily statement
    setDeviceZone('America/Los_Angeles');
    expect(batchDaily(now)).toBe('23:00 for you, the day before (08:00 in Zurich)');
    setTimeZone('America/Los_Angeles');
    setDeviceZone('Asia/Tokyo');
    expect(batchDaily(now)).toBe('01:00 for you, the day after (08:00 in Los Angeles)');
  });
  it('the notification hint is one daily sentence, in English and in French', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('America/Los_Angeles');
    expect(t('account.notifyHint', { time: batchDaily(now) })).toBe('One a day at most, at 23:00 for you, the day before (08:00 in Zurich). It says only “Something new in Keepsake”: never a gift or a person.');
    await setLocale('fr');
    expect(t('account.notifyHint', { time: batchDaily(now) })).toMatch(/^Une par jour au plus, à 23:00 pour vous, la veille \(08:00 à Zurich\)\. /);
  });
  it('one delivery: its day and time on each clock, the household\'s day said again only where it differs', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(batchAt('2026-12-25', null, now)).toBe('25 Dec at 08:00');
    setDeviceZone('America/Los_Angeles');
    expect(batchAt('2026-12-25', null, now)).toBe('24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich)');
    // the server's arrivesAt, where it gives one, is the instant
    expect(batchAt('2026-12-25', '2026-12-25T07:00:00.000Z', now)).toBe('24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich)');
    setDeviceZone('Australia/Adelaide');
    expect(batchAt('2026-12-25', null, now)).toBe('25 Dec at 17:30 for you (08:00 in Zurich)');
    expect(batchAt('2027-07-01', null, now)).toBe('1 Jul 2027 at 15:30 for you (08:00 in Zurich)');
  });
  it('the ask sheet promises "tomorrow" only where it is tomorrow on this device too', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(batchPromise(now)).toBe('Tomorrow at 08:00.');
    setDeviceZone('Australia/Adelaide');
    expect(batchPromise(now)).toBe('Tomorrow at 17:30 for you (08:00 in Zurich).');
    // past midnight in Adelaide, still the 24th in Zurich: tomorrow's batch there is later today here
    expect(batchPromise(new Date('2026-12-24T14:00:00.000Z'))).toBe('On 25 Dec at 17:30 for you (08:00 in Zurich).');
    // in Los Angeles it comes this evening, not tomorrow
    setDeviceZone('America/Los_Angeles');
    expect(batchPromise(now)).toBe('On 24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich).');
  });
});

describe('a celebration\'s times and the countdown', () => {
  it('a celebration\'s times of a day, on both clocks', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    expect(slotTime({ from: '09:00', to: '12:00' }, '2026-12-24')).toBe('18:30 to 21:30 for you (09:00 to 12:00 in Zurich)');
    expect(slotTime({ from: '14:30', to: '19:00' }, '2026-12-24')).toBe('25 Dec, 00:00 to 04:30 for you (14:30 to 19:00 in Zurich)');
    // without its day, or all day, as before
    expect(slotTime({ from: '14:30', to: '19:00' })).toBe('14:30 to 19:00');
    expect(slotTime({ from: null, to: null }, '2026-12-24')).toBe(' to ');
    setDeviceZone('Europe/Zurich');
    expect(slotTime({ from: '14:30', to: '19:00' }, '2026-12-24')).toBe('14:30 to 19:00');
  });
  it('a celebration in its own zone: its times there, named by the place typed for it or its zone\'s city (slice 3.8)', async () => {
    setTimeZone('Europe/Zurich', 'Lakeside');
    const tokyo = { timeZone: 'Asia/Tokyo', place: null };
    setDeviceZone('Atlantic/Reykjavik');
    expect(clockOf(tokyo)).toEqual({ zone: 'Asia/Tokyo', place: 'Tokyo' });
    expect(slotTime({ from: '18:00', to: '21:00' }, '2026-12-24', clockOf(tokyo))).toBe('09:00 to 12:00 for you (18:00 to 21:00 in Tokyo)');
    expect(slotTime({ from: '18:00', to: '21:00' }, '2026-12-24', clockOf({ ...tokyo, place: 'Grandma’s garden' }))).toBe('09:00 to 12:00 for you (18:00 to 21:00 in Grandma’s garden)');
    // into the night there; the day before here
    expect(slotTime({ from: '07:00', to: '01:00' }, '2026-12-24', clockOf(tokyo))).toBe('23 Dec, 22:00 to 16:00 for you (07:00 to 01:00 in Tokyo)');
    expect(clockDiffers('2026-12-24T09:00:00.000Z', clockOf(tokyo))).toBe(true);
    // on this device's own clock: once, as typed
    setDeviceZone('Asia/Tokyo');
    expect(slotTime({ from: '18:00', to: '21:00' }, '2026-12-24', clockOf(tokyo))).toBe('18:00 to 21:00');
    expect(clockDiffers('2026-12-24T09:00:00.000Z', clockOf(tokyo))).toBe(false);
    // none, the household's own, or a name no browser knows: the household's clock and place
    for (const c of [null, { timeZone: null, place: 'Hut' }, { timeZone: 'Europe/Zurich', place: 'Hut' }, { timeZone: 'Mars/Olympus', place: null }]) {
      expect(clockOf(c)).toEqual({ zone: 'Europe/Zurich', place: 'Lakeside' });
    }
    expect(slotTime({ from: '18:00', to: '21:00' }, '2026-12-24', clockOf(null))).toBe('25 Dec, 02:00 to 05:00 for you (18:00 to 21:00 in Lakeside)');
    setDeviceZone('Atlantic/Reykjavik');
    await setLocale('fr');
    expect(slotTime({ from: '18:00', to: '21:00' }, '2026-12-24', clockOf(tokyo))).toBe('de 09:00 à 12:00 pour vous (de 18:00 à 21:00 à Tokyo)');
  });
  it('a giving day ends at the household\'s midnight, said on this device\'s clock with no date', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(dayEnd('2026-12-24')).toBeNull();
    setDeviceZone('America/Los_Angeles');
    expect(dayEnd('2026-12-24')).toBe('Days here end at midnight in Zurich: 15:00 for you.');
    setDeviceZone('Australia/Adelaide');
    expect(dayEnd('2026-12-24')).toBe('Days here end at midnight in Zurich: 09:30 the next day for you.');
    setTimeZone(null);
    expect(dayEnd('2026-12-24')).toBeNull();
  });
  // slice 1.2 review: a share link ends at the household's midnight (guests.ts `endsAtFor`), and its end said only the
  // household's day, so a guest in Los Angeles lost the last nine hours of it without knowing
  it('a link that ends at the household\'s midnight says whose day it is and when that is on this device', async () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    const end = '2026-12-26T23:00:00.000Z'; // midnight at the end of 26 December in Zurich
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(until(end, now)).toBe('26 December');
    expect(throughDay('2026-12-26')).toBe('26 December');
    setDeviceZone('America/Los_Angeles');
    expect(until(end, now)).toBe('26 December in Zurich (15:00 for you)');
    expect(throughDay('2026-12-26')).toBe('26 December in Zurich (15:00 for you)');
    setDeviceZone('Pacific/Kiritimati');
    expect(until(end, now)).toBe('26 December in Zurich (27 Dec, 13:00 for you)');
    // the place an admin typed, and a zone of its own (the household's only)
    setTimeZone('Europe/Zurich', 'Lakeside');
    setDeviceZone('America/Los_Angeles');
    expect(until(end, now)).toBe('26 December in Lakeside (15:00 for you)');
    expect(until(end, now, 'Europe/Zurich')).toBe('26 December');
    await setLocale('fr');
    expect(until(end, now)).toBe('26 décembre à Lakeside (15:00 pour vous)');
    setReader({ kid: true });
    expect(until(end, now)).toBe('26 décembre à Lakeside (15:00 pour toi)');
    setTimeZone(null);
    expect(throughDay('2026-12-26')).toBe('26 décembre');
  });
  it('the countdown says which day it is in the household\'s place where the reader\'s own day is another (slice 3.5)', async () => {
    setTimeZone('Europe/Zurich', null, 'Australia/Adelaide');
    const late = new Date('2026-12-24T20:00:00.000Z'); // 21:00 on the 24th in Zurich, 06:30 on the 25th in Adelaide
    expect(countedIn(late)).toBe('It is still the 24th in Zurich.');
    expect(countedIn(new Date('2026-12-24T12:00:00.000Z'))).toBeNull();
    setTimeZone('Europe/Zurich', null, 'America/Los_Angeles');
    const early = new Date('2026-12-25T07:30:00.000Z'); // 08:30 on the 25th in Zurich, 23:30 on the 24th in Los Angeles
    expect(countedIn(early)).toBe('It is already the 25th in Zurich.');
    await setLocale('fr');
    expect(countedIn(early)).toBe('On est déjà le 25 à Zurich.');
    expect(countedIn(new Date('2027-01-01T07:30:00.000Z'))).toBe('On est déjà le 1er à Zurich.');
    setTimeZone('Europe/Zurich', null, 'Europe/Zurich');
    expect(countedIn(late)).toBeNull();
    // the days are the person's saved zone's, not the device's: a device elsewhere alone moves no day (a guest's page,
    // or a zone chosen by hand), it only names clock times
    setDeviceZone('Australia/Adelaide');
    setTimeZone('Europe/Zurich');
    expect(countedIn(late)).toBeNull();
  });
});

describe('"Draw together" is typed on the device\'s clock, and says so', () => {
  const me = { id: 'p_anne', name: 'Anne', role: 'admin', managers: [], signsIn: true };
  const household = { me, people: [me], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', placeName: null } as unknown as Household;
  let root: Root;
  const draw = (together: string) => {
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    const value = { ...defaultDrawOptions(['p_anne'], new Set(), '2026-12-24'), together };
    act(() => root.render(h(HouseholdContext.Provider, { value: { household, me, reload: async () => undefined } as never },
      h(DrawFields, { value, onChange: () => undefined, people: ['p_anne'], yearly: false }))));
    return { hint: document.querySelector('input[type="datetime-local"]')!.closest('.field')!.querySelector('.hint')!.textContent, input: value };
  };
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });

  it('in Adelaide, 19:00 is saved as 08:30 UTC and shown on both clocks, in whole sentences', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    const { hint, input } = draw('2026-12-24T19:00');
    expect(hint).toMatch(/^Your time, Adelaide\. Optional: /);
    expect(hint).toContain('everyone opens at once. Opens Thu, 24 Dec 2026, 19:00 for you (09:30 in Zurich).');
    expect((drawInput(input, 'CHF') as { drawTogetherAt: string }).drawTogetherAt).toBe('2026-12-24T08:30:00.000Z');
  });
  it('in the household\'s zone the field is still named, with no second time', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    const { hint } = draw('2026-12-24T19:00');
    expect(hint).toContain('Your time, Zurich.');
    expect(hint).not.toContain('for you');
    expect(hint).not.toContain('Opens');
  });
  // PR #49 review: a year of five digits, which a datetime-local field takes, threw from drawInput
  it('a time it cannot read is the form\'s error, not a crash, and the hint leaves it out', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    const { hint, input } = draw('10000-12-24T19:00');
    expect(hint).toMatch(/everyone opens at once\.$/);
    expect(drawInput(input, 'CHF')).toBe('The draw-together time needs a year of four digits.');
    await setLocale('fr');
    expect(drawInput(input, 'CHF')).toBe('L’heure du tirage commun demande une année à quatre chiffres.');
    expect((drawInput({ ...input, together: '' }, 'CHF') as { drawTogetherAt: null }).drawTogetherAt).toBeNull();
  });
  // slice 1.2 review: the hint was "Votre heure, Adelaide. Optional: nobody opens …" in French
  it('in French, the whole hint is French', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    await setLocale('fr');
    const { hint } = draw('2026-12-24T19:00');
    expect(hint).toBe('Votre heure, Adelaide. Facultatif\u00a0: personne n’ouvre le sien avant cette heure, pour que tout le monde ouvre en même temps. Ouverture\u00a0: jeu. 24 déc. 2026 à 19:00 pour vous (09:30 à Zurich).');
  });
  it('a year of fewer than four digits, as the field holds one half typed, is the same error, never 1926', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    const { input } = draw('0026-12-24T19:00');
    expect(drawInput(input, 'CHF')).toBe('The draw-together time needs a year of four digits.');
  });
});
