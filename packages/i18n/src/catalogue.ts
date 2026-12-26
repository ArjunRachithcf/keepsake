// A catalogue is one language's messages and what the page needs to know about the language (ADR 0015): its code,
// the `Intl` locale its dates, numbers and money are written in (Latin digits for all five), its direction, its own
// name, and whether it is still "beta" (nobody in the family who reads it natively has checked it on the screens).
import { parse, render, renderText, type Node, type Params, type TagFn } from './message';

export interface Meta {
  /** Its code: one of LANGUAGES (@keepsake/contracts), or `pseudo` (development only). */
  code: string;
  /** The `Intl` locale: `en-GB` for English (day first, 24-hour); `-u-nu-latn` keeps Latin digits whatever the language's default. */
  locale: string;
  /** Its writing direction: every catalogue says it, so a right-to-left language is a catalogue, not a redesign. */
  dir: 'ltr' | 'rtl';
  /** The language's name in itself, as a picker shows it ("Français", "हिन्दी", "മലയാളം"). */
  name: string;
  /** Shown "beta" in the picker until a native reader in the family has gone through the screens. */
  beta: boolean;
  /** The pseudo-locale: the English messages, accented, longer and bracketed, so untranslated text and overflow show. */
  pseudo?: boolean;
}

export interface Catalogue<M extends Partial<Record<string, string>> = Partial<Record<string, string>>> extends Meta {
  messages: M;
}

/** A key's kid variant: used whenever the reader is a kid (docs/i18n.md). */
export const KID = '@kid';

/** The keys a page asks for: a `@kid` variant is never asked for by name, it is picked by the reader. */
export type BaseKey<K extends string> = K extends `${string}@kid` ? never : K;

/** Each message parsed once (by its text: the same sentence in two keys is parsed once too). */
const compiled = new Map<string, Node[]>();
function nodesOf(src: string): Node[] {
  let n = compiled.get(src);
  if (!n) compiled.set(src, n = parse(src));
  return n;
}

/** The accents and the extra length of the pseudo-locale (about 40% longer), around the message's own words. */
const ACCENTED: Record<string, string> = { a: 'á', e: 'é', i: 'î', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ö', U: 'Ü', C: 'Ç', N: 'Ñ' };
export const pseudoText = (s: string) => {
  const accented = [...s].map((ch) => ACCENTED[ch] ?? ch).join('');
  const letters = s.replace(/\s/g, '').length;
  return letters ? `${accented}${'·'.repeat(Math.ceil(letters * 0.4))}` : accented;
};

/**
 * Where a key's message comes from: the reader's language (its kid variant first, for a kid), then English (the same
 * way), then the key itself, so a missing message shows English and never an empty place.
 */
export function lookup(c: Catalogue, fallback: Catalogue, key: string, kid: boolean): { src: string; from: Catalogue } {
  for (const cat of c === fallback ? [c] : [c, fallback]) {
    const k = kid ? cat.messages[key + KID] : undefined;
    if (k !== undefined) return { src: k, from: cat };
    const m = cat.messages[key];
    if (m !== undefined) return { src: m, from: cat };
  }
  return { src: key, from: fallback };
}

export interface Translate {
  /** A message as text (tags keep only their words). */
  text(key: string, params?: Params): string;
  /** A message with its tags made by the page (links, emphasis). */
  rich<T>(key: string, params: Params, tags: Record<string, TagFn<T>>): (string | T)[];
}

/** Messages in a language for one reader, English for what the language does not have yet. */
export function translator(c: Catalogue, fallback: Catalogue, reader: { kid: boolean }): Translate {
  const run = <T>(key: string, params: Params, tags?: Record<string, TagFn<T>>) => {
    const { src, from } = lookup(c, fallback, key, reader.kid);
    // a message from English in another language's page keeps English's numbers too, so "1 wishes" never shows
    const locale = from === c ? c.locale : fallback.locale;
    const text = c.pseudo ? pseudoText : undefined;
    const out = render<T>(nodesOf(src), params, { locale, tags, text });
    return c.pseudo ? ['[', ...out, ']'] as (string | T)[] : out;
  };
  return {
    text: (key, params = {}) => {
      if (c.pseudo) return run<never>(key, params).join('');
      const { src, from } = lookup(c, fallback, key, reader.kid);
      return renderText(nodesOf(src), params, { locale: from === c ? c.locale : fallback.locale });
    },
    rich: (key, params, tags) => run(key, params, tags),
  };
}
