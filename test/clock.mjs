// The tests' day: every test process starts on 26 November 2026, whatever day it really is, and its clock ticks from
// there. The sample household (Christmas on 24 December 2026, birthdays, a draw) is then always a few weeks ahead: on
// the real clock, a good part of the tests failed from that Christmas on. Loaded before anything else (vitest.config.ts,
// execArgv), so Vitest's own fake timers start from this clock and go back to it.
// A test that needs the real time (a certificate, which TLS checks by the system's clock) reads `performance`.
const START = Date.parse('2026-11-26T10:00:00.000Z');
const RealDate = Date;
const behind = RealDate.now() - START;
const now = () => RealDate.now() - behind;
class TestDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args); else super(now());
  }

  static now() { return now(); }
}
Object.defineProperty(TestDate, 'name', { value: 'Date' });
globalThis.Date = TestDate;
