// The few words the server itself writes (ADR 0015, slice 0.5), in each of the five languages: a birthday's name while
// Keepsake names it, "Gift day" in the calendar feed, "Someone" for a person the edge gave no name, and "Family" for the
// circle holding everyone until an admin names it (ADR 0018, slice 4.1a). Everything else a person reads is the page's,
// from its catalogue (refusals go as codes: errors.ts). Data stays in English codes; what people type is never
// translated.
//
// A name is never inflected (docs/i18n.md): French elides "de" before a vowel ("d'Anne"), the only filter there is (before a vowel or an h);
// German, Hindi and Malayalam keep the name plain ("Geburtstag von Anne", "Anne का जन्मदिन", "പിറന്നാൾ: Anne"). None of
// these sentences addresses the reader, so the adult and kid forms are the same. The Hindi and Malayalam words, and the
// German ones, are proposals waiting for a native reader's check (docs/i18n.md); French and English ship.
import { LANGUAGES, type Language } from '@keepsake/contracts';

/** The language the server writes for someone: theirs when it is one of the five, else English. */
export const languageOf = (code: string | null | undefined): Language => (LANGUAGES as readonly string[]).includes(code ?? '') ? code as Language : 'en';

/** The locale `Intl` formats a language in (`en` is British English: day first, ADR 0015). */
const LOCALE: Record<Language, string> = { en: 'en-GB', fr: 'fr', de: 'de', hi: 'hi', ml: 'ml' };

/**
 * "de Léo", "d'Anne", "d'Héloïse": French "de" before a name (docs/i18n.md, the `{name, de}` filter). A name with an h
 * elides too, as most do ("d'Henri"), and so does any vowel under an accent ("d'Íñigo", "d'Ångström"); the few names with an aspirated h are a known limit (docs/i18n.md).
 */
const deFr = (name: string) => (/^[aeiouyhæœ]/iu.test(name.normalize('NFD').replace(/\p{M}/gu, '')) ? `d’${name}` : `de ${name}`);

interface Words {
  /** A birthday's name for whoever was born that day: one name, or several already joined as a list. */
  birthday: (names: string) => string;
  /** A shared birthday whose names do not fit in a celebration's 60 characters. */
  sharedBirthday: string;
  /** A day the feed's owner gives a gift (never what, or for whom). */
  giftDay: string;
  /** A person nobody named. */
  someone: string;
  /** The circle holding everyone, as the migration made it, until an admin names it (ADR 0018). */
  family: string;
}

export const WORDS: Record<Language, Words> = {
  en: { birthday: (n) => `${n}’s birthday`, sharedBirthday: 'Our shared birthday', giftDay: 'Gift day', someone: 'Someone', family: 'Family' },
  fr: { birthday: (n) => `L’anniversaire ${deFr(n)}`, sharedBirthday: 'Notre anniversaire commun', giftDay: 'Cadeau à offrir', someone: 'Quelqu’un', family: 'Famille' },
  de: { birthday: (n) => `Geburtstag von ${n}`, sharedBirthday: 'Unser gemeinsamer Geburtstag', giftDay: 'Geschenktag', someone: 'Jemand', family: 'Familie' },
  hi: { birthday: (n) => `${n} का जन्मदिन`, sharedBirthday: 'हमारा साझा जन्मदिन', giftDay: 'उपहार का दिन', someone: 'कोई', family: 'परिवार' },
  ml: { birthday: (n) => `പിറന്നാൾ: ${n}`, sharedBirthday: 'നമ്മുടെ പിറന്നാൾ', giftDay: 'സമ്മാനം നൽകുന്ന ദിവസം', someone: 'ഒരാൾ', family: 'കുടുംബം' },
};

/** The 60 characters a celebration's name has; one person's name is cut at 40 first, as Keepsake always did. */
const NAME_MAX = 60;
const cut = (name: string) => [...name].slice(0, 40).join('').trim();

/**
 * Names joined as a list: `Intl` for the other languages, and for English the join Keepsake always stored ("Robin, Sam
 * and Alex"), since the stored English name marks a birthday Keepsake names (birthdays.ts): a Node with less ICU data
 * would add a comma before "and" and leave every such birthday frozen.
 */
const listOf = (lang: Language, names: readonly string[]) =>
  lang === 'en' ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : new Intl.ListFormat(LOCALE[lang], { type: 'conjunction' }).format(names);

/**
 * The name Keepsake gives a birthday, in a language: "Robin’s birthday", "L’anniversaire de Robin et Sam"; for names that
 * do not fit in 60 characters, "Our shared birthday". A person nobody named is "Someone" in that language.
 */
export function birthdayName(lang: Language, names: readonly string[]): string {
  const w = WORDS[lang];
  const shown = names.map((n) => n || w.someone);
  if (shown.length < 2) return w.birthday(cut(shown[0] ?? w.someone));
  const all = w.birthday(listOf(lang, shown));
  return [...all].length <= NAME_MAX ? all : w.sharedBirthday;
}

/** A person's name as the reader reads it: the one they have, or "Someone" in the reader's language. */
export const personName = (lang: Language, name: string) => name || WORDS[lang].someone;
