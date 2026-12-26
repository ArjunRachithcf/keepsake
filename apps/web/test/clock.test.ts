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
import { batchAt, batchDaily, batchPromise, clockAt, dayEnd, clockDiffers, dateTime, fromZoned, placeName, setDeviceZone, setTimeZone, slotTime, toZoned, yourClock } from '../src/format';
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
  it('takes the device\'s zone when given none, and goes back and forth unchanged', () => {
    setDeviceZone('Australia/Adelaide');
    expect(fromZoned('2026-12-24T19:00')).toBe('2026-12-24T08:30:00.000Z');
    for (const local of ['2026-12-24T19:00', '2027-03-28T05:15', '2027-10-31T23:59']) expect(toZoned(fromZoned(local))).toBe(local);
    expect(() => fromZoned('tomorrow')).toThrow(RangeError);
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
  it('the countdown says which day it is in the household\'s place where the device\'s day is another', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Australia/Adelaide');
    const late = new Date('2026-12-24T20:00:00.000Z'); // 21:00 on the 24th in Zurich, 06:30 on the 25th in Adelaide
    expect(countedIn(late)).toBe('It is still the 24th in Zurich.');
    expect(countedIn(new Date('2026-12-24T12:00:00.000Z'))).toBeNull();
    setDeviceZone('America/Los_Angeles');
    const early = new Date('2026-12-25T07:30:00.000Z'); // 08:30 on the 25th in Zurich, 23:30 on the 24th in Los Angeles
    expect(countedIn(early)).toBe('It is already the 25th in Zurich.');
    await setLocale('fr');
    expect(countedIn(early)).toBe('On est déjà le 25 à Zurich.');
    expect(countedIn(new Date('2027-01-01T07:30:00.000Z'))).toBe('On est déjà le 1er à Zurich.');
    setDeviceZone('Europe/Zurich');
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
});
