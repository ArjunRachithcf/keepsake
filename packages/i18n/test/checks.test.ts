// The catalogue checks (slice 2.6a, docs/i18n.md "The checks"): what each one catches, on small catalogues made to
// fail it, and then that every real catalogue passes them all. `I18N_REPORT=1` prints what each beta catalogue still
// lacks.
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '@keepsake/contracts';
import { en, type Catalogue } from '../src/index';
import { BUDGETS, categories, lettersIn, missingOf, NAMES, pluralProblems, problemsOf, SAME_AS_ENGLISH, widthIn } from '../src/checks';
import { fr } from '../locales/fr';
import { de } from '../locales/de';
import { hi } from '../locales/hi';
import { ml } from '../locales/ml';

const all = { en, fr, de, hi, ml } as Record<string, Catalogue>;

const source: Catalogue = {
  code: 'en', locale: 'en-GB-u-nu-latn', dir: 'ltr', name: 'English', beta: false,
  messages: {
    'shell.home': 'Keepsake, my wishes',
    'person.count': '{n, plural, one {# person} other {# people}}',
    'days.who': '{who, select, me {You can} other {{name} can}}',
    'help.link': 'Ask <link>someone</link>, {name}.',
    'tab.year': 'Year',
    'photos.title': 'Photos',
    'days.dayTime': '{day}, {time}',
    'calendar.fileSub': 'iPhone, Mac, Outlook, Android',
    'day.nth': '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
    'import.what': '{claims, plural, =0 {Import} other {Import {claims, plural, one {# claim} other {# claims}}}}',
    'links.times': '{n} times',
    'account.where': '{who, select, me {Your Keepsake} other {Keepsake of {name}}}',
  },
};
const cat = (code: string, locale: string, messages: Record<string, string>, beta = true): Catalogue => ({ code, locale, dir: 'ltr', name: code, beta, messages });
const kinds = (c: Catalogue) => problemsOf(c, source).map((p) => `${p.key} ${p.kind}`);

describe('the catalogue checks', () => {
  it('a catalogue out of beta has every key; a beta one may lack some, and says which', () => {
    const partial = { 'tab.year': 'Jahr' };
    expect(kinds(cat('de', 'de-u-nu-latn', partial))).toEqual([]);
    expect(kinds(cat('de', 'de-u-nu-latn', partial, false))).toContain('shell.home missing');
    expect(missingOf(cat('de', 'de-u-nu-latn', partial), source)).toEqual(Object.keys(source.messages).filter((k) => k !== 'tab.year'));
    // English's kid variants too: out of beta, a kid reads the wording English gives a kid
    const withKid: Catalogue = { ...source, messages: { 'tab.year': 'Year', 'tab.year@kid': 'Your year' } };
    expect(problemsOf(cat('fr', 'fr-u-nu-latn', { 'tab.year': 'Année' }, false), withKid).map((p) => `${p.key} ${p.kind}`)).toEqual(['tab.year@kid missing']);
  });

  it('a key English does not have is refused; a kid variant of one it has is not', () => {
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'tab.year@kid': 'Année', 'tab.month': 'Mois' }))).toEqual(['tab.month extra']);
  });

  it('a placeholder or a tag lost, renamed or added is refused', () => {
    expect(kinds(cat('fr', 'fr-u-nu-latn', {
      'help.link': 'Demandez à <link>quelqu’un</link>, {nom}.',
      'days.dayTime': '{day}',
    }))).toEqual(['help.link placeholders', 'days.dayTime placeholders']);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'help.link': 'Demandez à quelqu’un, {name}.' }))).toEqual(['help.link tags']);
  });

  it('a select keeps English\'s options: one dropped would put "you" in the other sentence', () => {
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'days.who': '{who, select, other {{name} peut}}' }))).toEqual(['days.who select']);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'days.who': '{who, select, me {Vous pouvez} other {{name} peut}}' }))).toEqual([]);
  });

  it('a plural has the categories its language\'s counts fall in, and none it never uses', () => {
    // German, Hindi and Malayalam count "one" and "other"; Hindi's "one" is 0 and 1
    expect(kinds(cat('de', 'de-u-nu-latn', { 'person.count': '{n, plural, other {# Personen}}' }))).toEqual(['person.count plural']);
    expect(kinds(cat('de', 'de-u-nu-latn', { 'person.count': '{n, plural, one {# Person} few {# Personen} other {# Personen}}' }))).toEqual(['person.count plural']);
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'person.count': '{n, plural, one {# व्यक्ति} other {# लोग}}' }))).toEqual([]);
    expect(categories('hi-u-nu-latn', false).reached.get('one')).toEqual([0, 1]);
    // French "many" is round millions only: allowed, never asked for
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'person.count': '{n, plural, one {# personne} other {# personnes}}' }))).toEqual([]);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'person.count': '{n, plural, one {# personne} many {# de personnes} other {# personnes}}' }))).toEqual([]);
    // an exact match may stand for a category it covers whole (English "one" is only 1), never for one with more counts
    expect(pluralProblems('en-GB', { ordinal: false, options: ['=1', 'other'] })).toEqual([]);
    expect(pluralProblems('fr', { ordinal: false, options: ['=1', 'other'] })).toEqual(['no "one"']);
    // "=0" and "other" alone: a switch on zero, not a noun's forms, where English switches on zero too (its import.what)
    expect(pluralProblems('fr', { ordinal: false, options: ['=0', 'other'] }, true)).toEqual([]);
    expect(pluralProblems('fr', { ordinal: false, options: ['=0', 'other'] })).toEqual(['no "one"']);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'import.what': '{claims, plural, =0 {Importer} other {Importer {claims, plural, one {# réservation} other {# réservations}}}}' }))).toEqual([]);
    expect(pluralProblems('de', { ordinal: false, options: ['=0', '=1', 'other'] })).toEqual([]);
    expect(pluralProblems('de', { ordinal: false, options: ['=2', 'other'] })).toEqual(['no "one"']);
    // ordinals: English needs four, Hindi five, German and Malayalam "other" alone
    expect(pluralProblems('en-GB', { ordinal: true, options: ['one', 'other'] })).toEqual(['no "two"', 'no "few"']);
    expect([...categories('hi', true).reached.keys()].sort()).toEqual(['few', 'many', 'one', 'other', 'two']);
    expect(pluralProblems('de', { ordinal: true, options: ['one', 'other'] })).toEqual(['"one" is never used']);
  });

  it('English\'s plural is kept: its count shown bare, or behind a switch on zero, reads "1 Personen"', () => {
    expect(kinds(cat('de', 'de-u-nu-latn', { 'person.count': '{n} Personen' }))).toEqual(['person.count plural']);
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'person.count': '{n} लोग' }))).toEqual(['person.count plural']);
    // a switch on zero where English has "one": it lacks "one", and its "#" is a bare count
    expect(problemsOf(cat('de', 'de-u-nu-latn', { 'person.count': '{n, plural, =0 {Niemand} other {# Personen}}' }), source).map((p) => p.detail))
      .toEqual(['{n}: no "one"', '{n}: shown as a bare number, English shows it in its plural']);
    // a nested plural dropped behind English's own switch on zero: "Importer 1 réservations"
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'import.what': '{claims, plural, =0 {Importer} other {Importer {claims} réservations}}' }))).toEqual(['import.what plural']);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'import.what': '{claims, plural, =0 {Importer} other {Importer # réservations}}' }))).toEqual(['import.what plural']);
    // a language that puts every ordinal in "other" may write "{n}." without one (German "1.", "2.")
    expect(kinds(cat('de', 'de-u-nu-latn', { 'day.nth': '{n}.' }))).toEqual([]);
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'day.nth': '{n}e' }))).toEqual(['day.nth plural']);
    // a translation may add a plural English does not need
    expect(kinds(cat('de', 'de-u-nu-latn', { 'links.times': '{n, plural, one {# Mal} other {# Mal}}' }))).toEqual([]);
  });

  it('an English sentence copied unchanged is flagged, unless allowed or without words of its own', () => {
    expect(kinds(cat('de', 'de-u-nu-latn', { 'tab.year': 'Year' }))).toEqual(['tab.year same']);
    // only placeholders, or only names that stay as they are
    expect(kinds(cat('de', 'de-u-nu-latn', { 'days.dayTime': '{day}, {time}', 'calendar.fileSub': 'iPhone, Mac, Outlook, Android' }))).toEqual([]);
    // a word the language shares with English, allowed with its reason
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'photos.title': 'Photos' }))).toEqual([]);
    expect(kinds(cat('de', 'de-u-nu-latn', { 'photos.title': 'Photos' }))).toEqual(['photos.title same']);
    // branch by branch: one branch of a select left in English
    expect(kinds(cat('fr', 'fr-u-nu-latn', { 'days.who': '{who, select, me {You can} other {{name} peut}}' }))).toEqual(['days.who same']);
  });

  it('"Keepsake" stays in Latin letters: never translated, transliterated or dropped', () => {
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'shell.home': 'कीपसेक, मेरी इच्छाएँ' }))).toEqual(['shell.home keepsake']);
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'shell.home': 'Keepsake, मेरी इच्छाएँ' }))).toEqual([]);
    // branch by branch: one branch's "Keepsake" transliterated
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'account.where': '{who, select, me {आपका Keepsake} other {{name} का कीपसेक}}' }))).toEqual(['account.where keepsake']);
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'account.where': '{who, select, me {आपका Keepsake} other {{name} का Keepsake}}' }))).toEqual([]);
  });

  it('a label over its place\'s budget is refused, counted in letters as a reader counts them', () => {
    expect(kinds(cat('de', 'de-u-nu-latn', { 'tab.year': 'Kalenderjahr' }))).toEqual(['tab.year budget']);
    expect(kinds(cat('de', 'de-u-nu-latn', { 'tab.year': 'Jahr', 'tab.year@kid': 'Das ganze Jahr' }))).toEqual(['tab.year@kid budget']);
    // a Malayalam or Devanagari syllable with its marks is one letter, as wide as SCRIPT_WIDTH Latin letters
    expect(lettersIn('വർഷം')).toBeLessThan('വർഷം'.length);
    expect(lettersIn('साल')).toBe(2);
    expect(widthIn('साल')).toBe(3);
    expect(widthIn('Jahr')).toBe(4);
    // five Malayalam syllables are wider than a 92 px tab holds
    expect(lettersIn('സമ്മാനങ്ങൾ')).toBe(5);
    expect(kinds(cat('ml', 'ml-u-nu-latn', { 'tab.year': 'സമ്മാനങ്ങൾ' }))).toEqual(['tab.year budget']);
    expect(kinds(cat('hi', 'hi-u-nu-latn', { 'tab.year': 'साल' }))).toEqual([]);
    // every branch is measured, not only the one a count of 20 reads
    expect(kinds(cat('de', 'de-u-nu-latn', { 'links.times': '{n, plural, one {Ein einziges Mal nur} other {# Mal}}' }))).toEqual(['links.times budget']);
  });

  it('a message outside the ICU subset is refused with where it fails', () => {
    const [p] = problemsOf(cat('fr', 'fr-u-nu-latn', { 'tab.year': '{n, number}' }), source);
    expect(p).toMatchObject({ key: 'tab.year', kind: 'parse' });
  });
});

describe('every catalogue passes the checks', () => {
  it('there is one catalogue per language, and an allowlist for each language but English', () => {
    expect(Object.keys(all)).toEqual([...LANGUAGES]);
    expect(Object.keys(SAME_AS_ENGLISH)).toEqual(LANGUAGES.filter((l) => l !== 'en'));
  });

  for (const [code, c] of Object.entries(all)) {
    it(`${code} passes${c.beta ? ' (beta: its missing keys show English)' : ''}`, () => {
      expect(problemsOf(c, en).map((p) => `${p.key} ${p.kind}: ${p.detail}`)).toEqual([]);
    });
  }

  it('every allowed copy and every budgeted key is one of English\'s keys, and English fits its own budgets', () => {
    const keys = Object.keys(en.messages);
    for (const allowed of Object.values(SAME_AS_ENGLISH)) for (const k of Object.keys(allowed)) expect(keys, k).toContain(k);
    for (const b of BUDGETS) for (const k of b.keys) expect(keys, k).toContain(k);
    // an allowed copy that is no longer the same as English is taken off the list
    for (const [code, allowed] of Object.entries(SAME_AS_ENGLISH)) {
      for (const k of Object.keys(allowed)) {
        const m = all[code]!.messages[k];
        if (m !== undefined) expect(m, `${code} ${k}`).toBe((en.messages as Record<string, string>)[k]);
      }
    }
  });

  it('a name kept as it is appears as itself in English', () => {
    const english = Object.values(en.messages).join('\n');
    for (const n of NAMES) expect(english, n).toContain(n);
  });

  it.runIf(process.env.I18N_REPORT)('reports what each beta catalogue still lacks', () => {
    for (const c of Object.values(all).filter((x) => x.beta)) {
      const missing = missingOf(c, en);
      console.log(`${c.code}: ${missing.length} of ${Object.keys(en.messages).length} keys to translate\n  ${missing.join('\n  ')}`);
    }
  });
});
