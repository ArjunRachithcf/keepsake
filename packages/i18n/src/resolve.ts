// Which language a page uses (ADR 0015):
// - signed in: the person's saved language;
// - a guest: the language chosen on this device, else the link's language;
// - signed out (welcome, sign-in, enrol, birthday gate, error screen): the device's choice, then `?l=` on the address,
//   then the browser's languages.
// English is the last resort in every case. Where the first choice of a case is missing (a person who saved none, a
// guest link without a language) the browser's languages come before English, as for anyone signed out.
// A browser's preference picks only a language that is ready (`READY`: the screens are in it, not only the catalogue);
// any other is chosen only on purpose (the device's choice, `?l=`, a saved language, a link's), so a browser set to
// French or Hindi does not get a page that is English text marked `lang="fr"` or `lang="hi"` (read with that voice,
// hyphenated in that language) before the extraction sweep (2.1-2.4) and slice 2.6 put the screens in it.
import { LANGUAGES, type Language } from '@keepsake/contracts';

/**
 * One of the five codes for a tag, matched on its first part, case ignored ("fr-BE" is `fr`, "ML-in" is `ml`); null for
 * a tag whose first part is none of them (it is skipped, never guessed).
 */
export function languageOfTag(tag: string | null | undefined): Language | null {
  const first = (tag ?? '').trim().split(/[-_]/)[0]!.toLowerCase();
  return (LANGUAGES as readonly string[]).includes(first) ? first as Language : null;
}

export type Situation =
  | { as: 'signed-in'; saved: string | null | undefined }
  | { as: 'guest'; link: string | null | undefined }
  | { as: 'signed-out'; query: string | null | undefined };

export interface Sources {
  /** The language chosen on this device (kept in the browser). */
  device: string | null | undefined;
  /** `navigator.languages`, in the browser's order. */
  browser: readonly string[];
  /** The languages a browser's preference may pick; every one when left out. */
  ready?: readonly Language[];
}

/**
 * The languages the screens are in: the ones a browser's preference picks. Only English until the extraction sweep
 * (2.1-2.4) puts every screen in French, which then joins; slice 2.6 adds DE, HI and ML as each is checked. A language
 * that is not ready is still used when chosen on purpose.
 */
export const READY: readonly Language[] = ['en'];

/**
 * Each language's name in itself, as its catalogue says it (a test keeps them the same): the language picker lists them
 * without loading every catalogue.
 */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = { en: 'English', fr: 'Français', de: 'Deutsch', hi: 'हिन्दी', ml: 'മലയാളം' };

/** The language a page is in, from who is reading and what this device and browser say. */
export function resolveLanguage(s: Situation, src: Sources): Language {
  const chosen: (string | null | undefined)[] =
    s.as === 'signed-in' ? [s.saved, src.device]
      : s.as === 'guest' ? [src.device, s.link]
        : [src.device, s.query];
  for (const tag of chosen) {
    const l = languageOfTag(tag);
    if (l) return l;
  }
  for (const tag of src.browser) {
    const l = languageOfTag(tag);
    if (l && (!src.ready || src.ready.includes(l))) return l;
  }
  return 'en';
}
