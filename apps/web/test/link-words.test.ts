// The words for when a guest link ends and what happened to it, in the household's days.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ago, setDeviceZone, setTimeZone, until } from '../src/format';

describe('a link\'s days', () => {
  beforeEach(() => { setTimeZone('Europe/Zurich'); setDeviceZone('Europe/Zurich'); });
  afterEach(() => { setTimeZone(null); setDeviceZone(undefined); });
  const now = new Date('2026-12-25T10:00:00Z');
  it('works until its last day, which ends at midnight there; one that ends within a day says when', () => {
    expect(until('2027-01-18T23:00:00.000Z', now)).toBe('18 January');
    expect(until('2026-12-26T10:00:00.000Z', now)).toBe('26 December, 11:00');
    expect(until('2027-12-25T10:46:00.000Z', now)).toBe('25 December 2027');
    expect(until('2027-12-25T23:00:00.000Z', now)).toBe('25 December 2027');
  });
  it('a time within a day is said on both clocks where the device is elsewhere (ADR 0017)', () => {
    setDeviceZone('Australia/Adelaide');
    expect(until('2026-12-26T10:00:00.000Z', now)).toBe('26 December, 20:30 for you (11:00 in Zurich)');
    // a last day is the household's, so it is said as the household's, with when it ends here (slice 1.2 review: the
    // bare day hid that the link stops at 09:30 the next morning in Adelaide)
    expect(until('2027-01-18T23:00:00.000Z', now)).toBe('18 January in Zurich (19 Jan, 09:30 for you)');
  });
  it('today, yesterday, or the day', () => {
    expect(ago('2026-12-25', now)).toBe('today');
    expect(ago('2026-12-23T23:30:00.000Z', now)).toBe('yesterday');
    expect(ago('2026-11-02', now)).toBe('on 2 Nov');
  });
});
