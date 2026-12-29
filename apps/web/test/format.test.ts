// @vitest-environment happy-dom
// Dates, lists and money in each of the five languages (ADR 0015, slice 0.4): from Intl in the language's locale,
// never the device's; one way to write CHF per language; day first, the 24-hour clock and Latin digits everywhere;
// Malayalam's dates put day, month, year; every formatter takes a zone of its own.
import { afterEach, describe, expect, it } from 'vitest';
import { dateTime, inDays, listOf, longDay, mediumDate, money, monthName, setDeviceZone, setTimeZone, shortMoney, since, slotTime, until, weekdayDate, weekHeads, ago, birthdayText } from '../src/format';
import { language, setLocale, setReader, t, type Lang } from '../src/i18n';

/** Intl writes some spaces as no-break ones (French groups with U+202F): compared as plain spaces. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const NATIVE_DIGITS = /[०-९൦-൯]/; // Devanagari and Malayalam digits
async function inEach<T>(f: () => T): Promise<Record<string, T>> {
  const out: Record<string, T> = {};
  for (const l of ['en', 'fr', 'de', 'hi', 'ml'] as Lang[]) { await setLocale(l); out[l] = f(); }
  return out;
}

afterEach(async () => { await setLocale('en'); setReader({ kid: false }); setTimeZone(null); setDeviceZone(undefined); });

describe('money: one format per language, whatever the device says', () => {
  it('writes CHF one way in each language', async () => {
    expect(await inEach(() => plain(money(129950, 'CHF')))).toEqual({ en: 'CHF 1,299.50', fr: '1 299,50 CHF', de: '1.299,50 CHF', hi: 'CHF 1,299.50', ml: 'CHF 1,299.50' });
    expect(await inEach(() => plain(shortMoney(12900, 'CHF')))).toEqual({ en: 'CHF 129', fr: '129 CHF', de: '129 CHF', hi: 'CHF 129', ml: 'CHF 129' });
    expect(await inEach(() => plain(shortMoney(12950, 'CHF')))).toEqual({ en: 'CHF 129.50', fr: '129,50 CHF', de: '129,50 CHF', hi: 'CHF 129.50', ml: 'CHF 129.50' });
  });
  it('groups Hindi numbers in lakhs, with Latin digits', async () => {
    await setLocale('hi');
    expect(plain(shortMoney(12990000, 'CHF'))).toBe('CHF 1,29,900');
  });
});

describe('dates written out, day first, in each language', () => {
  it('a day written large', async () => {
    expect(await inEach(() => longDay('2027-10-29', '2026-11-26'))).toEqual({ en: '29 October 2027', fr: '29 octobre 2027', de: '29. Oktober 2027', hi: '29 अक्टूबर 2027', ml: '29 ഒക്‌ടോബർ 2027' });
    expect(await inEach(() => longDay('2026-12-24', '2026-11-26'))).toEqual({ en: '24 December', fr: '24 décembre', de: '24. Dezember', hi: '24 दिसंबर', ml: '24 ഡിസംബർ' });
  });
  it('Malayalam\'s own order (year first) is put day, month, year, its weekday before them', async () => {
    await setLocale('ml');
    expect(weekdayDate('2027-10-29')).toBe('വെള്ളി 29 ഒക്ടോ 2027');
    expect(mediumDate('2027-10-29')).toBe('29 ഒക്ടോ 2027');
    expect(monthName('2027-10')).toBe('ഒക്‌ടോബർ 2027');
    expect(birthdayText('03-12')).toBe('12 മാർച്ച്');
  });
  it('a day in a sentence, with its weekday, and an instant on the 24-hour clock', async () => {
    expect(await inEach(() => weekdayDate('2026-12-25'))).toEqual({ en: 'Fri, 25 Dec 2026', fr: 'ven. 25 déc. 2026', de: 'Fr., 25. Dez. 2026', hi: 'शुक्र, 25 दिस॰ 2026', ml: 'വെള്ളി 25 ഡിസം 2026' });
    setTimeZone('Pacific/Auckland');
    setDeviceZone('Pacific/Auckland'); // one clock: both are written where they differ (clock.test.ts)
    const r = await inEach(() => dateTime('2026-12-24T07:05:00Z'));
    expect(r.en).toBe('Thu, 24 Dec 2026, 20:05');
    expect(r.fr).toBe('jeu. 24 déc. 2026 à 20:05');
    for (const s of Object.values(r)) expect(s).toMatch(/20:05$/);
  });
  it('Latin digits in every language, in dates, times and numbers', async () => {
    const all = await inEach(() => [longDay('2027-10-29', '2026-11-26'), dateTime('2026-12-24T17:05:00Z'), money(129950, 'JPY'), t('days.the', { n: 3 }), inDays(12), monthName('2027-01')].join(' '));
    for (const [l, s] of Object.entries(all)) expect(s, l).not.toMatch(NATIVE_DIGITS);
  });
  it('every formatter takes its own zone, which wins over the household\'s', async () => {
    setTimeZone('Atlantic/Reykjavik');
    setDeviceZone('Atlantic/Reykjavik');
    const late = '2026-12-24T20:30:00Z'; // 20:30 in Reykjavik, 09:30 on the 25th in Auckland
    expect(dateTime(late)).toBe('Thu, 24 Dec 2026, 20:30');
    expect(dateTime(late, 'Pacific/Auckland')).toBe('Fri, 25 Dec 2026, 09:30');
    expect(weekdayDate(late, 'Pacific/Auckland')).toBe('Fri, 25 Dec 2026');
    expect(until('2026-12-25T00:00:00Z', new Date('2026-11-26T10:00:00Z'), 'UTC')).toBe('24 December');
    expect(since('2026-10-31T23:30:00Z')).toBe('from October 2026');
    expect(since('2026-10-31T23:30:00Z', 'Pacific/Auckland')).toBe('from November 2026');
  });
});

describe('the words around dates, from the catalogue', () => {
  it('French says them in French', async () => {
    await setLocale('fr');
    expect(language()).toBe('fr');
    expect([inDays(0), inDays(1), inDays(-1), inDays(3)].map(plain)).toEqual(['aujourd’hui', 'demain', 'hier', 'dans 3 jours']);
    expect(ago('2026-11-10', new Date('2026-11-26T12:00:00Z'))).toBe('le 10 nov.');
    expect(slotTime({ from: '14:30', to: '19:00' })).toBe('de 14:30 à 19:00');
    expect(since('2026-10-03T10:00:00.000Z')).toBe('depuis octobre 2026');
    expect([1, 2, 16].map((n) => t('days.the', { n }))).toEqual(['le 1er', 'le 2', 'le 16']);
    expect(listOf(['Alex', 'Robin', 'Sam'])).toBe('Alex, Robin et Sam');
  });
  it('the relative-day and list words follow the language as it changes (one formatter per language, made once)', async () => {
    const made = { rel: 0, list: 0 };
    const Rel = Intl.RelativeTimeFormat, List = Intl.ListFormat;
    Intl.RelativeTimeFormat = class extends Rel { constructor(...a: ConstructorParameters<typeof Rel>) { super(...a); made.rel++; } } as typeof Rel;
    Intl.ListFormat = class extends List { constructor(...a: ConstructorParameters<typeof List>) { super(...a); made.list++; } } as typeof List;
    try {
      await setLocale('de');
      const before = { ...made };
      for (let i = 0; i < 5; i++) { inDays(i); listOf(['Alex', 'Sam']); }
      // at most one of each for German (none when an earlier test already made it)
      expect(made.rel - before.rel).toBeLessThanOrEqual(1);
      expect(made.list - before.list).toBeLessThanOrEqual(1);
      const once = { ...made };
      expect([inDays(1), listOf(['Alex', 'Sam'])]).toEqual(['morgen', 'Alex und Sam']);
      expect([made.rel, made.list]).toEqual([once.rel, once.list]);
      await setLocale('en');
      expect([inDays(1), listOf(['Alex', 'Sam'])]).toEqual(['tomorrow', 'Alex and Sam']);
      const afterEn = { ...made };
      await setLocale('de');
      expect([inDays(2), listOf(['Alex'])]).toEqual(['übermorgen', 'Alex']);
      // back in German: the one made before is used again
      expect([made.rel, made.list]).toEqual([afterEn.rel, afterEn.list]);
    } finally { Intl.RelativeTimeFormat = Rel; Intl.ListFormat = List; }
  });
  it('English keeps Keepsake\'s words', async () => {
    expect([inDays(0), inDays(1), inDays(-1), inDays(3), inDays(-4)]).toEqual(['today', 'tomorrow', 'yesterday', 'in 3 days', '4 days ago']);
    expect(ago('2026-11-10', new Date('2026-11-26T12:00:00Z'))).toBe('on 10 Nov');
    expect(slotTime({ from: '14:30', to: '19:00' })).toBe('14:30 to 19:00');
    expect(listOf(['Alex', 'Robin', 'Sam'])).toBe('Alex, Robin and Sam');
  });
  it('a calendar\'s columns start on Monday: two letters in a Latin script, the narrow form in another', async () => {
    expect(await inEach(() => weekHeads().join(' '))).toEqual({ en: 'Mo Tu We Th Fr Sa Su', fr: 'lu ma me je ve sa di', de: 'Mo Di Mi Do Fr Sa So', hi: 'सो मं बु गु शु श र', ml: 'തി ചൊ ബു വ്യാ വെ ശ ഞാ' });
  });
  // a key a language lacks shows English: packages/i18n's i18n.test.ts (Malayalam has every key since slice 2.6c)
  it('a kid reads the kid variant, an adult the other, in French and in Malayalam', async () => {
    await setLocale('fr');
    expect(t('person.you')).toBe('Vous');
    setReader({ kid: true });
    expect(t('person.you')).toBe('Toi');
    await setLocale('ml');
    expect([t('person.someone'), t('person.you')]).toEqual(['ഒരാൾ', 'നീ']);
    setReader({ kid: false });
    expect(t('person.you')).toBe('നിങ്ങൾ');
  });
  it('sets <html lang dir> with the language', async () => {
    await setLocale('hi');
    expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['hi', 'ltr']);
  });
});
