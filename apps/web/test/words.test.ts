// Words and numbers as the household reads them (UI round 4's click-through fixes): dates day first (never the US
// order), the passkey's sensible name, the draw's "Kids draw too" line, plurals, page titles, how screens move, and a
// group gift that never says more than "enough" or "not enough yet" and your own share.
import { describe, expect, it, vi } from 'vitest';
import { dateTime, day, dayMonthShort, mediumDate, money, setTimeZone, since, weekdayDate } from '../src/format';
import { kidsDrawWords } from '../src/draw';
import { groupWords } from '../src/gift';
import { count, counted, rowsLeftOut } from '../src/import';
import { move } from '../src/router';
import { tabTitle } from '../src/ui';
import { linkWords, passkeyName, signInWords } from '../src/pages/SignIn';
import { api, ApiError, message, Unreachable } from '../src/api';
import { FIELD_PROBLEMS, REFUSALS } from '../../server/src/errors';
import { en } from '@keepsake/i18n';
import { PasskeyNotUsed } from '../src/passkeys';

describe('dates, day first', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  // written out since slice 0.4 (QW7, ADR 0015): a month's name, never a row of numbers, in British English's order
  it('writes a calendar day as 25 Dec 2026, with its weekday, or without its year', () => {
    expect(mediumDate('2026-12-25')).toBe('25 Dec 2026');
    expect(weekdayDate('2026-12-25')).toBe('Fri, 25 Dec 2026');
    expect(weekdayDate('2027-01-09')).toBe('Sat, 9 Jan 2027');
    expect(dayMonthShort('2026-05-02')).toBe('2 May');
  });
  it('writes when something happened as 26 Nov, its year only when it is not this year', () => {
    expect(day('2026-11-26', now)).toBe('26 Nov');
    expect(day('2025-12-24', now)).toBe('24 Dec 2025');
    // an instant is the day it is on this device
    expect(day(new Date(2026, 10, 26, 23, 30).toISOString(), now)).toBe('26 Nov');
  });
  it('is never the US order, whatever the browser is set to', () => {
    expect(mediumDate('2026-03-04')).toBe('4 Mar 2026');
    expect(weekdayDate('2026-03-04')).not.toMatch(/3\/4|March 4/);
  });
  it('writes a time on the 24-hour clock', () => {
    expect(dateTime(new Date(2026, 11, 24, 18, 5).toISOString())).toBe('Thu, 24 Dec 2026, 18:05');
  });
  it('dates a profile part by its month', () => {
    expect(since('2026-10-03T10:00:00.000Z')).toBe('from October 2026');
    expect(since(null)).toBe('');
  });
  it('writes a price with its cents', () => {
    expect(money(8900, 'CHF')).toMatch(/89\.00/);
    expect(money(4550, 'CHF')).toMatch(/45\.50/);
  });
});

describe('days in the household\'s time zone; a clock time in both where the device is elsewhere (ADR 0017)', () => {
  it('writes the household\'s day, and the time on both clocks where the device is elsewhere and the day would flip', () => {
    const was = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const drawn = '2026-11-26T23:30:00.000Z'; // 18:30 on the 26th in New York, 00:30 on the 27th in Zurich
      const now = new Date('2026-11-27T08:00:00Z');
      setTimeZone(null);
      expect(day(drawn, now)).toBe('26 Nov');
      setTimeZone('Europe/Zurich');
      expect(day(drawn, now)).toBe('27 Nov');
      expect(dateTime(drawn)).toBe('Thu, 26 Nov 2026, 18:30 for you (27 Nov, 00:30 in Zurich)');
      expect(weekdayDate(drawn)).toBe('Fri, 27 Nov 2026');
      // the year turns there too
      expect(day('2026-12-31T23:30:00.000Z', new Date('2026-12-31T12:00:00Z'))).toBe('1 Jan 2027');
      // a calendar day stays the day it is, wherever
      expect(weekdayDate('2026-12-25')).toBe('Fri, 25 Dec 2026');
    } finally { setTimeZone(null); if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
  });
});

describe('a new passkey\'s name', () => {
  it('is the person\'s and the device\'s', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    expect(passkeyName('Inês', iphone)).toBe('Inês’s iPhone');
    expect(passkeyName(' Leo ', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36')).toBe('Leo’s Mac');
    expect(passkeyName('', iphone)).toBe('This iPhone');
    expect(passkeyName('', 'curl/8')).toBe('This device');
  });
  it('knows the usual devices', () => {
    expect(passkeyName('', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari')).toBe('This Android phone');
    expect(passkeyName('Ada', 'Mozilla/5.0 (Linux; Android 15; SM-X710)')).toBe('Ada’s Android tablet');
    expect(passkeyName('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('This Windows PC');
    expect(passkeyName('', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('This Linux PC');
    expect(passkeyName('', 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)')).toBe('This Chromebook');
  });
});

describe('the words that follow a state', () => {
  it('"Kids draw too" says what it is now', () => {
    expect(kidsDrawWords(true, ['Mia'])).toBe('On: Mia draws a name as well.');
    expect(kidsDrawWords(true, ['Mia', 'Leo'])).toBe('On: Mia and Leo draw a name as well.');
    expect(kidsDrawWords(false, ['Mia'])).toBe('Off: only grown-ups draw names.');
  });
  it('says why rows were left out, or what an imported row lost, as a phrase after its count', () => {
    expect(counted(['bought', 'bought', 'person_skipped', 'person_unmapped'], { bought: 'import.bought', person_skipped: 'import.personSkipped', person_unmapped: 'import.personUnmapped' }))
      .toEqual(['2 already bought', '1 whose person is skipped', '1 whose name is not matched yet']);
    expect(counted(['buyer_unknown'], { buyer_unknown: 'import.buyerUnknown' })).toEqual(['1 whose “Bought by” is nobody who could claim it (no claim made)']);
    for (const k of Object.keys(en.messages).filter((x) => x.startsWith('import.'))) expect(en.messages[k as keyof typeof en.messages], k).not.toMatch(/\} with (already|their|whose|“)/);
  });
  it('counts rows, wishes and claims in the singular and the plural', () => {
    expect(rowsLeftOut(1)).toBe('1 row left out');
    expect(rowsLeftOut(2)).toBe('2 rows left out');
    expect(rowsLeftOut(0)).toBe('0 rows left out');
    expect(count(1, 'wishes')).toBe('1 wish');
    expect(count(6, 'wishes')).toBe('6 wishes');
    expect(count(1, 'claims')).toBe('1 claim');
    expect(count(3, 'rows')).toBe('3 rows');
  });
  it('titles a page once: never "Keepsake · Keepsake"', () => {
    expect(tabTitle('Keepsake')).toBe('Keepsake');
    expect(tabTitle('My wishes')).toBe('My wishes · Keepsake');
  });
});

describe('how a screen moves', () => {
  it('pushes into a detail, pops back, fades between tabs', () => {
    expect(move('/family', '/family/p_leo')).toBe('push');
    expect(move('/family/p_leo', '/family')).toBe('pop');
    expect(move('/family', '/household')).toBe('push');
    expect(move('/celebrations', '/celebrations/c_xmas')).toBe('push');
    expect(move('/', '/family')).toBe('fade');
    expect(move('/family/p_leo', '/celebrations/c_xmas')).toBe('fade');
  });
});

describe('a group gift says only enough or not, and your own share (ADR 0003)', () => {
  const g = (over: object) => ({ organizer: null, targetMinor: 12000, enough: false, state: 'open' as const, givers: [{ giver: null, mine: true }, { giver: { id: 'p_t', name: 'Tomás' }, mine: false }], myShareMinor: 4000, canManage: false, ...over });
  it('never a total, never what the others gave', () => {
    const w = groupWords(g({}), 'CHF');
    expect(w.state).toBe('Not enough yet');
    expect(w.mine).toMatch(/^Your share CHF.?40$/); // a round share without its ".00" (slice 1.1)
    expect(JSON.stringify(w)).not.toMatch(/80|120/);
    expect(groupWords(g({ enough: true }), 'CHF').state).toBe('Enough');
    expect(groupWords(g({ myShareMinor: null }), 'CHF').mine).toBeNull();
  });
});

describe('sign-in and one-time links say what went wrong (the owner\'s click-through)', () => {
  it('no passkey here matched anyone, or the browser used none: no passkey for Keepsake on this device yet', () => {
    const NO_PASSKEY = 'No passkey for Keepsake on this device yet. Ask an admin for a sign-in link.';
    expect(signInWords(new ApiError(401, 'that passkey did not sign you in', 'passkey_no_match'))).toBe(NO_PASSKEY);
    // Decided by the code, never the English: its words may change, and an answer without the code is not this one.
    expect(signInWords(new ApiError(401, 'other words', 'passkey_no_match'))).toBe(NO_PASSKEY);
    expect(signInWords(new ApiError(401, 'that passkey did not sign you in'))).toBe('That passkey did not sign you in');
    expect(signInWords(new PasskeyNotUsed())).toBe(`${NO_PASSKEY} If there is one, try again.`);
    expect(signInWords(new ApiError(401, 'this sign-in step expired; start again', 'sign_in_step_expired'))).toBe('This sign-in step took too long. Start again.');
    // the network's own words ("Failed to fetch") are the catalogue's sentence (slice 2.2)
    expect(signInWords(new Unreachable())).toBe('Keepsake can’t be reached right now. Check you’re online, then try again.');
    expect(signInWords(new ApiError(429, 'too many tries; wait a minute', 'too_many_tries'))).toBe('Too many tries; wait a minute.');
  });
  it('a replaced or used setup link points to the newest one in keys/setup-link.txt', () => {
    const gone = new ApiError(401, 'this link is unknown, used or expired', 'link_gone');
    expect(linkWords('setup', gone)).toBe('This setup link has been replaced, used or has expired. Use the newest one in keys/setup-link.txt: one that expires is replaced there within a minute.');
    expect(linkWords('enrol', gone)).toBe('This sign-in link was used, cancelled or replaced, or it has expired. Ask whoever made it for a new one.');
    expect(linkWords('setup', new ApiError(400, 'name: required', 'field_required', { field: 'name' }))).toBe('Name: required');
  });
  it('only the request failing is Keepsake out of reach, never a bug of the page\'s own (review of slice 2.2)', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    try {
      const e = await api('/auth/session').catch((x: unknown) => x);
      expect(e).toBeInstanceOf(Unreachable);
      expect(message(e)).toBe('Keepsake can’t be reached right now. Check you’re online, then try again.');
    } finally { vi.unstubAllGlobals(); }
    // a TypeError the page's own code throws reads as itself, so the error screen does not hide it behind the network
    expect(message(new TypeError('cannot read properties of undefined'))).toBe('Cannot read properties of undefined');
  });
  it('a one-time link opened where the edge signs people in, and a birthday the server refuses, have the catalogue\'s words', () => {
    expect(linkWords('enrol', new ApiError(404, 'sign-in comes from the household\'s account, not from Keepsake', 'sign_in_at_edge'))).toBe('Here you sign in with the family’s account, not with a link from Keepsake.');
    expect(message(new ApiError(400, 'birthday: a day that has come', 'birthday_has_come'))).toBe('That day has not come yet: check the year.');
    expect(message(new ApiError(400, 'birthday: a whole date, YYYY-MM-DD', 'birthday_whole_date'))).toBe('Choose the day and the month, and write the year.');
  });
  it('the codes the page decides by are the server\'s', () => {
    for (const code of ['passkey_no_match', 'link_gone', 'fresh_sign_in', 'member_name_guest_like', 'member_name_like', 'reveal_on_after']) expect(Object.keys(REFUSALS)).toContain(code);
  });
});

describe('a refusal that names a request field is said in words (persona review 3.5 M)', () => {
  it('the reveal day of a draw', () => {
    const e = new ApiError(400, 'revealOn: a day after the celebration, or never', 'reveal_on_after');
    expect(message(e)).toBe('Choose a day after the celebration to show who drew whom, or keep it secret for good.');
    expect(message(e)).not.toMatch(/revealOn/i);
  });
});

describe('a refusal the catalogue writes (docs/i18n.md: `refusal.<code>`)', () => {
  it('every refusal key names a code the server sends', () => {
    const keys = Object.keys(en.messages).filter((k) => k.startsWith('refusal.'));
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect([...Object.keys(REFUSALS), ...Object.keys(FIELD_PROBLEMS)]).toContain(k.slice('refusal.'.length));
  });
  it('is written from the catalogue; a code without a key shows the server\'s English', () => {
    expect(message(new ApiError(409, 'it is a group gift already', 'group_gift_already'))).toBe('Someone has made this a group gift already.');
    expect(message(new ApiError(404, 'it is not a group gift', 'not_group_gift'))).toBe('It is not a group gift');
    expect(message(new ApiError(409, 'something new', null))).toBe('Something new');
  });
});
