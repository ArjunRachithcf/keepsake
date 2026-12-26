// @vitest-environment happy-dom
// Name the clock (slice 1.2, ADR 0017): a time is typed on the device's clock and the field says whose; wherever a
// clock time shows and the device's zone reads another time than the household's, both are written, "19:00 for you
// (15:30 in Zurich)", with the place an admin named or the zone's main city; the days stay the household's, so the
// countdown and "When will you give it?" say whose day they count on. Summer time comes from Intl: a change in
// Europe/Zurich, and zones without one (Asia/Kolkata, Asia/Tokyo).
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import type { Household } from '../src/api';
import { countedIn } from '../src/countdown';
import { defaultDrawOptions, DrawFields, drawInput } from '../src/draw';
import { batchTime, clockAt, clockDiffers, dateTime, fromZoned, placeName, setDeviceZone, setTimeZone, slotTime, toZoned, yourClock } from '../src/format';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(async () => { setTimeZone(null); setDeviceZone(undefined); setReader({ kid: false }); await setLocale('en'); });

describe('a time typed on a clock, as an instant (fromZoned, toZoned)', () => {
  it('reads a time in Asia/Kolkata (no summer time) and in Asia/Tokyo', () => {
    expect(fromZoned('2026-12-24T19:00', 'Asia/Kolkata')).toBe('2026-12-24T13:30:00.000Z');
    expect(fromZoned('2027-07-01T19:00', 'Asia/Kolkata')).toBe('2027-07-01T13:30:00.000Z');
    expect(fromZoned('2027-07-01T09:00', 'Asia/Tokyo')).toBe('2027-07-01T00:00:00.000Z');
    expect(toZoned('2026-12-24T13:30:00.000Z', 'Asia/Kolkata')).toBe('2026-12-24T19:00');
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
    setDeviceZone('Asia/Kolkata');
    expect(fromZoned('2026-12-24T19:00')).toBe('2026-12-24T13:30:00.000Z');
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
    setDeviceZone('Asia/Kolkata');
    expect(dateTime('2026-12-24T13:30:00.000Z')).toBe('Thu, 24 Dec 2026, 19:00 for you (14:30 in Zurich)');
    // in summer Zurich is an hour nearer
    expect(dateTime('2027-07-01T13:30:00.000Z')).toBe('Thu, 1 Jul 2027, 19:00 for you (15:30 in Zurich)');
    expect(clockAt('2026-12-24T13:30:00.000Z')).toBe('19:00 for you (14:30 in Zurich)');
    expect(yourClock('2026-12-24T13:30:00.000Z')).toBe('19:00');
  });
  it('gives each time its day where the two days differ', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Asia/Kolkata');
    expect(dateTime('2026-12-24T20:00:00.000Z')).toBe('Fri, 25 Dec 2026, 01:30 for you (24 Dec, 21:00 in Zurich)');
    expect(clockAt('2026-12-24T20:00:00.000Z')).toBe('25 Dec, 01:30 for you (24 Dec, 21:00 in Zurich)');
    expect(yourClock('2026-12-24T20:00:00.000Z')).toBe('25 Dec, 01:30');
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
    setDeviceZone('Asia/Kolkata');
    expect(clockAt('2026-12-24T13:30:00.000Z')).toBe('19:00');
    expect(batchTime()).toBe('08:00');
  });
  it('in French, for a grown-up and for a kid', async () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Asia/Kolkata');
    await setLocale('fr');
    expect(clockAt('2026-12-24T13:30:00.000Z')).toBe('19:00 pour vous (14:30 à Zurich)');
    setReader({ kid: true });
    expect(clockAt('2026-12-24T13:30:00.000Z')).toBe('19:00 pour toi (14:30 à Zurich)');
  });
});

describe('the morning batch and a celebration\'s times', () => {
  it('the batch is 08:00 on the household\'s clock, said on the device\'s too', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    expect(batchTime('2026-12-24')).toBe('08:00');
    setDeviceZone('Asia/Kolkata');
    expect(batchTime('2026-12-24')).toBe('12:30 for you (08:00 in Zurich)');
    expect(batchTime('2027-07-01')).toBe('11:30 for you (08:00 in Zurich)');
    // where the device is a day behind, each time has its day
    setDeviceZone('Pacific/Honolulu');
    expect(batchTime('2026-12-24')).toBe('23 Dec, 21:00 for you (24 Dec, 08:00 in Zurich)');
  });
  it('a celebration\'s times of a day, on both clocks', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Asia/Kolkata');
    expect(slotTime({ from: '14:30', to: '19:00' }, '2026-12-24')).toBe('19:00 to 23:30 for you (14:30 to 19:00 in Zurich)');
    // without its day, or all day, as before
    expect(slotTime({ from: '14:30', to: '19:00' })).toBe('14:30 to 19:00');
    expect(slotTime({ from: null, to: null }, '2026-12-24')).toBe(' to ');
    setDeviceZone('Europe/Zurich');
    expect(slotTime({ from: '14:30', to: '19:00' }, '2026-12-24')).toBe('14:30 to 19:00');
  });
  it('the countdown says whose day it counts on where the device\'s day is another', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Asia/Kolkata');
    const late = new Date('2026-12-24T20:00:00.000Z'); // 21:00 on the 24th in Zurich, 01:30 on the 25th in Kolkata
    expect(countedIn(late)).toBe('Counted on the day in Zurich, where it is 24 December.');
    expect(countedIn(new Date('2026-12-24T12:00:00.000Z'))).toBeNull();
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

  it('in Kolkata, 19:00 is saved as 13:30 UTC and shown on both clocks', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Asia/Kolkata');
    const { hint, input } = draw('2026-12-24T19:00');
    expect(hint).toContain('Your time, Kolkata.');
    expect(hint).toContain('Thu, 24 Dec 2026, 19:00 for you (14:30 in Zurich).');
    expect((drawInput(input, 'CHF') as { drawTogetherAt: string }).drawTogetherAt).toBe('2026-12-24T13:30:00.000Z');
  });
  it('in the household\'s zone the field is still named, with no second time', () => {
    setTimeZone('Europe/Zurich');
    setDeviceZone('Europe/Zurich');
    const { hint } = draw('2026-12-24T19:00');
    expect(hint).toContain('Your time, Zurich.');
    expect(hint).not.toContain('for you');
  });
});
