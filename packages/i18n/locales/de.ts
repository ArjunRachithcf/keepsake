// German: "du" for everyone (a family app). Runs about 30% longer than English: keep to the length budgets.
// Filled in slice 2.6 (ADR 0015); until then every key shows in English (lookup in src/catalogue.ts), and the language
// is marked "beta" in the picker until someone in the family who reads it natively has gone through the screens.
import type { Catalogue } from '../src/catalogue';
import type { Messages } from './en';

export const de: Catalogue<Partial<Messages>> = {
  code: 'de', locale: 'de-u-nu-latn', dir: 'ltr', name: 'Deutsch', beta: true,
  // "Someone" as the server already writes it (apps/server/src/words.ts); the rest in 2.6
  messages: { 'person.someone': 'Jemand' },
};
