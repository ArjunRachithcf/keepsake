// Hindi, in Devanagari: "आप" for adults, "तुम" for kids (to be confirmed by a native reader). Digits stay Latin
// (`-u-nu-latn`), as in every language.
// Filled in slice 2.6 (ADR 0015); until then every key shows in English (lookup in src/catalogue.ts), and the language
// is marked "beta" in the picker until someone in the family who reads it natively has gone through the screens.
import type { Catalogue } from '../src/catalogue';
import type { Messages } from './en';

export const hi: Catalogue<Partial<Messages>> = {
  code: 'hi', locale: 'hi-u-nu-latn', dir: 'ltr', name: 'हिन्दी', beta: true,
  // "Someone" as the server already writes it (apps/server/src/words.ts); the rest in 2.6
  messages: { 'person.someone': 'कोई' },
};
