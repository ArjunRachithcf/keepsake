// Malayalam, in its own script: "നിങ്ങൾ" for adults, "നീ" for kids (to be confirmed by a native reader). A name is
// never inflected ("പിറന്നാൾ: {name}"). Digits stay Latin (`-u-nu-latn`), and format.ts puts dates day, month, year.
// Filled in slice 2.6 (ADR 0015); until then every key shows in English (lookup in src/catalogue.ts), and the language
// is marked "beta" in the picker until someone in the family who reads it natively has gone through the screens.
import type { Catalogue } from '../src/catalogue';
import type { Messages } from './en';

export const ml: Catalogue<Partial<Messages>> = {
  code: 'ml', locale: 'ml-u-nu-latn', dir: 'ltr', name: 'മലയാളം', beta: true,
  // "Someone" as the server already writes it (apps/server/src/words.ts); the rest in 2.6
  messages: { 'person.someone': 'ഒരാൾ' },
};
