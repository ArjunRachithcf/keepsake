// The checks every catalogue passes against English (slice 2.6a, docs/i18n.md "The checks"): the same keys (all of
// them once a language leaves beta), the same placeholders, tags and select options, the plural categories the
// language's numbers fall in, no English sentence copied unchanged unless allowed, "Keepsake" kept in Latin letters, and
// the length budgets of the places that hold one line. `packages/i18n/test/checks.test.ts` runs them in CI; with
// `I18N_REPORT=1` it also prints what each catalogue still lacks, for whoever translates it.
// Not exported from `index.ts`: no page needs them.
import { KID, type Catalogue } from './catalogue';
import { parse, placeholders, renderText, tagsOf, type Node } from './message';

export type ProblemKind =
  | 'parse'            // the message is not in the ICU subset
  | 'missing'          // a key English has, in a catalogue that is not beta
  | 'extra'            // a key English does not have (a `@kid` variant of one it has is fine)
  | 'placeholders'     // not the same placeholders as English
  | 'tags'             // not the same tags as English
  | 'select'           // a select without one of English's options, or with one English does not have
  | 'plural'           // a plural without a category the language's counts fall in, or with one it never uses
  | 'same'             // English's sentence copied unchanged, and not in SAME_AS_ENGLISH
  | 'keepsake'         // English says "Keepsake" and the translation does not, in Latin letters
  | 'budget';          // longer than the place it is shown in holds (BUDGETS)

export interface Problem { code: string; key: string; kind: ProblemKind; detail: string }

/**
 * The places that hold one line, and how many characters (grapheme clusters, what a reader counts as letters) each
 * holds at 390 px. Worked out from the stylesheet at an average letter of 0.55 em for Latin type (0.6 em for bold),
 * so a first estimate: German (2.6b) and Hindi and Malayalam (2.6c) check them on the screenshots, and a budget is
 * raised only with a screenshot at 390×844 that shows the longer words fit. A translation over its budget is
 * shortened, never the layout squeezed. A placeholder counts as two digits (a link's "{n} times").
 */
export const BUDGETS: readonly { keys: readonly string[]; max: number; where: string }[] = [
  { keys: ['tab.wishes', 'tab.family', 'tab.year'], max: 10,
    where: 'the tab bar on a phone: three tabs share 278 px, about 92 px each at 16 px bold (App.tsx, .ks-tabbar)' },
  { keys: ['glass.clear', 'glass.balanced', 'glass.frosted', 'glass.solid'], max: 10,
    where: 'the glass level, four segments in the account sheet: about 82 px each at 13 px (account.tsx, .segmented)' },
  { keys: ['textSize.default', 'textSize.large', 'textSize.larger'], max: 13,
    where: 'the text size, three segments: about 110 px each at 13 px (text-size.tsx, .segmented)' },
  { keys: ['motion.full', 'motion.reduce'], max: 20,
    where: 'motion, two segments: about 165 px each at 13 px (account.tsx, .segmented)' },
  { keys: ['toast.undo', 'toast.see'], max: 12,
    where: 'a toast\'s button, beside the toast\'s sentence (toast.tsx, .ks-toast-act)' },
  { keys: ['plus.wish', 'plus.suggest'], max: 24,
    where: 'the plus\'s words in the bar from 641 px, beside the tabs and the account button (App.tsx, .ks-plus)' },
  { keys: ['days.morning', 'days.lunch', 'days.afternoon', 'days.evening', 'days.allDay', 'days.ownTime'], max: 18,
    where: 'a part of the day, one pill among six (days.tsx, .ks-days-pills)' },
  { keys: ['links.24h', 'links.7d', 'links.30d', 'links.1y', 'links.anyNumber', 'links.once', 'links.times'], max: 14,
    where: 'how long and how often a guest link works, chips in a row (links.tsx, Chips)' },
  { keys: ['celebrationForm.christmas', 'celebrationForm.easter', 'celebrationForm.secretSanta'], max: 18,
    where: 'the names a celebration starts from, chips in a row (celebration-form.tsx)' },
  { keys: ['question.yours', 'wish.suggestion'], max: 14,
    where: 'a small tag after a question or a wish\'s name (questions.tsx, wish.tsx, .badge)' },
  { keys: ['enrol.setupBadge', 'enrol.inviteBadge'], max: 40,
    where: 'the pill above a one-time link\'s page, 13 px across the sign-in card (SignIn.tsx, .pill)' },
];

/**
 * Messages a language writes as English does, each with its reason: a word the language shares with English, as the
 * screen uses it. Anything else the same as English is flagged: an English sentence copied unchanged is a sentence
 * left untranslated. A message without words of its own (only placeholders, punctuation, or the NAMES below) is never
 * flagged.
 */
export const SAME_AS_ENGLISH: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  fr: {
    'photos.title': '"Photos" is French too',
    'parents.title': '"Parents" is French too',
    'account.notifications': '"Notifications" is French too',
    'zone.Europe': 'a continent\'s name, French too',
    'role.admin': '"Admin" is French too, as a role',
    'draw.options': '"Options" is French too',
    'draw.budget': '"Budget" is French too',
    'celebrationForm.date': '"Date" is French too',
    'wish.suggestion': '"Suggestion" is French too',
    'wishForm.note': '"Note" is French too',
  },
  de: {},
  hi: {},
  ml: {},
};

/** Names that stay as they are in every language: they are not words to translate. */
export const NAMES: readonly string[] = ['Keepsake', 'iPhone', 'iPad', 'Mac', 'Chromebook', 'Outlook', 'Android', 'Google', 'CSV', 'KB'];

// --- what a message holds -----------------------------------------------------------------------------------------

/** Every plural in a message, nested ones too: its argument, cardinal or ordinal, and its option names. */
export function pluralsOf(nodes: Node[], into: { name: string; ordinal: boolean; options: string[] }[] = []) {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'arg' || n.t === 'pound' || n.t === 'de') continue;
    if (n.t === 'tag') { pluralsOf(n.children, into); continue; }
    if (n.t === 'plural') into.push({ name: n.name, ordinal: n.ordinal, options: Object.keys(n.options) });
    for (const o of Object.values(n.options)) pluralsOf(o, into);
  }
  return into;
}

/** Each select's argument and the options it names, every select on the same argument together. */
export function selectsOf(nodes: Node[], into = new Map<string, Set<string>>()) {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'arg' || n.t === 'pound' || n.t === 'de') continue;
    if (n.t === 'tag') { selectsOf(n.children, into); continue; }
    if (n.t === 'select') {
      const s = into.get(n.name) ?? new Set<string>();
      for (const k of Object.keys(n.options)) s.add(k);
      into.set(n.name, s);
    }
    for (const o of Object.values(n.options)) selectsOf(o, into);
  }
  return into;
}

/** A message's own words: its text in every option and tag, without placeholders, ICU syntax or NAMES. */
export function wordsOf(nodes: Node[]): string {
  const parts: string[] = [];
  const walk = (ns: Node[]) => {
    for (const n of ns) {
      if (typeof n === 'string') parts.push(n);
      else if (n.t === 'tag') walk(n.children);
      else if (n.t === 'plural' || n.t === 'select') for (const o of Object.values(n.options)) walk(o);
    }
  };
  walk(nodes);
  let s = parts.join(' ');
  for (const name of NAMES) s = s.replaceAll(name, ' ');
  return s;
}

/** Letters as a reader counts them (a Devanagari or Malayalam syllable with its marks is one). */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const lettersIn = (s: string): number => [...graphemes.segment(s)].length;

// --- plural categories ----------------------------------------------------------------------------------------------

/** The counts a plural is checked against: whole numbers up to this one. Keepsake never counts further. */
const UP_TO = 100_000;
const categoryCache = new Map<string, { used: Set<string>; reached: Map<string, number[] | null> }>();

/**
 * A language's plural categories: those `Intl` knows (`used`), and for each one the counts up to UP_TO that fall in
 * it (`reached`; null for more than a handful). French `many` is only for round millions ("1 000 000 de souhaits"):
 * no count Keepsake shows reaches it, so it is allowed and not asked for.
 */
export function categories(locale: string, ordinal: boolean) {
  const k = `${locale}|${ordinal}`;
  let c = categoryCache.get(k);
  if (!c) {
    const rules = new Intl.PluralRules(locale, { type: ordinal ? 'ordinal' : 'cardinal' });
    const reached = new Map<string, number[] | null>();
    for (let n = 0; n <= UP_TO; n++) {
      const cat = rules.select(n);
      const list = reached.has(cat) ? reached.get(cat)! : [];
      if (list === null) continue;
      list.push(n);
      reached.set(cat, list.length > 12 ? null : list);
    }
    categoryCache.set(k, c = { used: new Set(rules.resolvedOptions().pluralCategories), reached });
  }
  return c;
}

/**
 * What a plural lacks or has too many of. A category is needed when a count falls in it, unless exact matches name
 * every such count (`=1` for English's `one`, not for French's, which is 0 and 1 too). A plural with `=0` and `other`
 * alone is a switch on zero, not a noun's forms ("{claims, plural, =0 {…} other {…}}"), and is not asked for them.
 */
export function pluralProblems(locale: string, p: { ordinal: boolean; options: string[] }): string[] {
  const { used, reached } = categories(locale, p.ordinal);
  const named = p.options.filter((o) => !o.startsWith('='));
  const exact = new Set(p.options.filter((o) => o.startsWith('=')).map((o) => Number(o.slice(1))));
  const out: string[] = [];
  for (const o of named) if (!used.has(o as Intl.LDMLPluralRule)) out.push(`"${o}" is never used`);
  if (exact.size === 1 && exact.has(0) && named.length === 1 && named[0] === 'other') return out;
  for (const [cat, counts] of reached) {
    if (named.includes(cat)) continue;
    if (counts !== null && counts.every((n) => exact.has(n))) continue;
    out.push(`no "${cat}"`);
  }
  return out;
}

// --- one catalogue against English ----------------------------------------------------------------------------------

const parsed = (src: string): Node[] | Error => { try { return parse(src); } catch (e) { return e as Error; } };

/** The English a catalogue's key translates: its own kid variant when English has one, else the plain message. */
const sourceOf = (en: Catalogue, key: string): string | undefined => en.messages[key] ?? en.messages[baseOf(key)];
const baseOf = (key: string) => key.endsWith(KID) ? key.slice(0, -KID.length) : key;

const sorted = (s: Iterable<string>) => [...s].sort().join(', ');

/** Everything wrong with a catalogue, measured against English (English against itself: parses, plurals, budgets). */
export function problemsOf(c: Catalogue, en: Catalogue): Problem[] {
  const out: Problem[] = [];
  const add = (key: string, kind: ProblemKind, detail: string) => out.push({ code: c.code, key, kind, detail });
  const isEn = c.code === en.code;
  const allowed = SAME_AS_ENGLISH[c.code] ?? {};

  // English's kid variants too: a kid reads the wording English gives a kid, in every language out of beta
  if (!c.beta && !isEn) for (const k of missingOf(c, en)) add(k, 'missing', 'not translated');

  for (const [key, m] of Object.entries(c.messages)) {
    if (m === undefined) continue;
    const nodes = parsed(m);
    if (nodes instanceof Error) { add(key, 'parse', nodes.message); continue; }

    for (const p of pluralsOf(nodes)) for (const d of pluralProblems(c.locale, p)) add(key, 'plural', `{${p.name}}: ${d}`);

    const budget = BUDGETS.find((b) => b.keys.includes(baseOf(key)));
    if (budget) {
      const shown = renderText(nodes, Object.fromEntries([...placeholders(nodes)].map((p) => [p, 20])), { locale: c.locale });
      const n = lettersIn(shown);
      if (n > budget.max) add(key, 'budget', `${n} letters, at most ${budget.max}: ${budget.where}`);
    }

    if (isEn) continue;
    const src = sourceOf(en, key);
    if (src === undefined) { add(key, 'extra', 'English has no such key'); continue; }
    const source = parsed(src);
    if (source instanceof Error) continue; // reported against English

    if (sorted(placeholders(nodes)) !== sorted(placeholders(source))) add(key, 'placeholders', `{${sorted(placeholders(nodes))}}, English {${sorted(placeholders(source))}}`);
    if (sorted(tagsOf(nodes)) !== sorted(tagsOf(source))) add(key, 'tags', `<${sorted(tagsOf(nodes))}>, English <${sorted(tagsOf(source))}>`);
    const mine = selectsOf(nodes), theirs = selectsOf(source);
    for (const name of new Set([...mine.keys(), ...theirs.keys()])) {
      const a = sorted(mine.get(name) ?? []), b = sorted(theirs.get(name) ?? []);
      if (a !== b) add(key, 'select', `{${name}}: ${a || 'no select'}, English ${b || 'no select'}`);
    }
    if (m === src && /\p{L}/u.test(wordsOf(nodes)) && !(key in allowed)) add(key, 'same', `the English "${m}"`);
    if (src.includes('Keepsake') && !m.includes('Keepsake')) add(key, 'keepsake', '"Keepsake" stays in Latin letters, untranslated');
  }
  return out;
}

/** What a catalogue still lacks, for whoever translates it: English's keys it does not have yet, kid variants included. */
export function missingOf(c: Catalogue, en: Catalogue): string[] {
  return Object.keys(en.messages).filter((k) => !(k in c.messages));
}
