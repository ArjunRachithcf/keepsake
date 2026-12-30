// One function gives a celebration's date in a year (ADR 0019, slice 6.2a): `dateIn` (and `sourceIn`, where it comes from, and `calendarIn`, whose public calendar, slice 6.2c), and `nextDate`, `occurrence`,
// `nextDay`, `dateNeeded`, `askDateOn`, `likelyDay` and `dayInYear` built on it (celebrations/dates.ts). This lists every module that works out a
// celebration's date through them, so a new caller is a choice made here, and checks that nothing else does the date
// arithmetic itself, nor reads a celebration without a movable one's dates.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = new URL('../src', import.meta.url).pathname;
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});
const sources = files(SRC).map((p) => ({ path: relative(SRC, p), text: readFileSync(p, 'utf8') }));

const DATE_FUNCTIONS = ['dateIn', 'sourceIn', 'calendarIn', 'nextDate', 'occurrence', 'nextDay', 'dateNeeded', 'askDateOn', 'likelyDay', 'dayInYear'];
/** The names a module imports from celebrations/dates.ts. */
const fromDates = (text: string): string[] => [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(?:\.\.?\/)+(?:celebrations\/)?dates'/g)]
  .flatMap((m) => m[1]!.split(',').map((x) => x.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!).filter(Boolean));

describe('a celebration\'s date in a year', () => {
  it('is worked out through celebrations/dates.ts by these modules only', () => {
    const callers = Object.fromEntries(sources.map((s) => [s.path, fromDates(s.text).filter((n) => DATE_FUNCTIONS.includes(n)).sort()] as const).filter(([, ns]) => ns.length > 0));
    expect(callers).toEqual({
      'celebrations/calendar.ts': ['dateIn', 'occurrence'],
      'celebrations/celebrations.ts': ['dateIn'],
      'celebrations/days.ts': ['dateNeeded', 'occurrence'],
      'draws/draws.ts': ['dateNeeded', 'dayInYear', 'occurrence'],
      'gifts/gifts.ts': ['dateNeeded', 'likelyDay', 'nextDay'],
      'guests/guests.ts': ['nextDay'],
      'household/circles.ts': ['occurrence'],
      'jobs/morning.ts': ['askDateOn', 'calendarIn', 'dateIn', 'nextDay', 'sourceIn'],
      'view/view.ts': ['calendarIn', 'dateNeeded', 'nextDay', 'occurrence', 'sourceIn'],
    });
  });

  it('reads the public holiday calendars only through dates.ts, as withYears gives them (slice 6.2c)', () => {
    // `loadHolidays` is read once in `withYears`; anyone else reading `holiday_date` would skip the host's entry and the
    // dates fixed, or a calendar that is no longer on.
    // (its own module defines it)
    expect(sources.filter((s) => /\bloadHolidays\(/.test(s.text)).map((s) => s.path).sort()).toEqual(['celebrations/celebrations.ts', 'celebrations/holidays.ts']);
    // and `holiday_date` is written by the job and read there alone
    expect(sources.filter((s) => /t\.holidayDate\b/.test(s.text)).map((s) => s.path).sort()).toEqual(['celebrations/holidays.ts', 'jobs/holidays.ts']);
  });

  it('takes a festival\'s date only through dates.ts', () => {
    // `festivalDate` (packages/contracts) is the rule or table inside `dateIn` and `sourceIn` (slice 6.2b); a module
    // calling it itself would skip the date a host gave, or one fixed (review of 6.2b).
    expect(sources.filter((s) => s.path !== 'celebrations/dates.ts' && /\bfestivalDate\b/.test(s.text)).map((s) => s.path)).toEqual([]);
  });

  it('is never worked out by hand from a celebration\'s first date', () => {
    // `onYear` is the yearly rule inside `dateIn`; anyone else calling it would skip movable dates.
    expect(sources.filter((s) => s.path !== 'celebrations/dates.ts' && /\bonYear\(/.test(s.text)).map((s) => s.path)).toEqual([]);
  });

  it('comes with a movable celebration\'s dates wherever a whole celebration is read', () => {
    // A whole row read from `celebration` goes through `withYears` (celebrations/celebrations.ts), or `dateIn` would not
    // know its years; a read of some columns only (`select({ id: t.celebration.id })`) carries no date to work out. A
    // whole row under a name (`select({ c: t.celebration })`) is a whole row too.
    const bare = sources.flatMap((s) => s.text.split('\n').map((line, i) => ({ at: `${s.path}:${i + 1}`, line })))
      .filter(({ line }) => /\.select\(\)\s*\.from\(t\.celebration\)|\.select\(\{\s*\w+:\s*t\.celebration\s*\}\)/.test(line) && !/withYears/.test(line));
    expect(bare.map((b) => b.at)).toEqual([]);
  });
});
