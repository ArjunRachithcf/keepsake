// English: the source catalogue (ADR 0015, docs/i18n.md). Every other catalogue has these keys, these placeholders
// and the plural categories its own language needs; a key ending in `@kid` is the kid variant of the key before it.
// Whole sentences with named placeholders; dates, numbers and money come in already formatted (format.ts), never
// written here. English is written as British English formats it (`en-GB`: day first, 24-hour), in the words Keepsake
// always used.
import type { BaseKey, Catalogue } from '../src/catalogue';

const messages = {
  // the shell (App.tsx)
  'shell.skip': 'Skip to the page',
  'shell.home': 'Keepsake, my wishes',
  'shell.account': '{name}, your account',
  'shell.noAnswer': 'Keepsake did not answer.',
  'tab.wishes': 'Wishes',
  'tab.family': 'Family',
  'tab.year': 'Year',

  // people as the reader reads them (household.tsx)
  'person.you': 'You',
  'person.someone': 'Someone',
  'role.admin': 'Admin',
  'role.adult': 'Grown-up',
  'role.kid': 'Kid',

  // the words around dates (format.ts; the dates themselves come from Intl)
  'format.on': 'on {date}',
  'format.dateTime': '{date}, {time}',
  'format.slot': '{from} to {to}',
  'format.since': 'from {month}',
  'format.ordinal': '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
} as const;

/** Every key of the catalogues: English's. */
export type Key = keyof typeof messages;
/** What a catalogue holds: every key, and a kid variant for any key that needs one. */
export type Messages = { [K in Key]: string } & Partial<Record<`${BaseKey<Key>}@kid`, string>>;

export const en: Catalogue<Messages> = { code: 'en', locale: 'en-GB-u-nu-latn', dir: 'ltr', name: 'English', beta: false, messages };
