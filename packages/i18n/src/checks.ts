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
  | 'plural'           // a plural without a category the language's counts fall in, or with one it never uses, or
                       // English's count shown without its plural ("1 Personen")
  | 'same'             // English's sentence copied unchanged, and not in SAME_AS_ENGLISH
  | 'keepsake'         // English says "Keepsake" and the translation does not, in Latin letters
  | 'budget';          // longer than the place it is shown in holds (BUDGETS)

export interface Problem { code: string; key: string; kind: ProblemKind; detail: string }

/**
 * The places that hold one line, and how many Latin letters each holds at 390 px. Worked out from the stylesheet at
 * an average letter of 0.55 em for Latin type (0.6 em for bold), so a first estimate: German (2.6b) and Hindi and
 * Malayalam (2.6c) check them on the screenshots, and a budget is raised only with a screenshot at 390×844 that shows
 * the longer words fit. A translation over its budget is shortened, never the layout squeezed. A placeholder counts as
 * two digits (a link's "{n} times"); every branch of a plural or a select is measured, and the longest counts. Other
 * scripts count in Latin letters' widths (`widthIn`, SCRIPT_WIDTH), not in letters.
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
    'festival.diwali': 'a festival\'s own name, the same in French',
    'festival.holi': 'a festival\'s own name, the same in French',
    'festival.raksha_bandhan': 'a festival\'s own name, the same in French',
    'festival.onam': 'a festival\'s own name, the same in French',
  },
  de: {
    'passkey.default': '"Passkey" is the German word too, as the browsers and phones write it',
    'role.admin': '"Admin" is German too, as a role',
    'draw.budget': '"Budget" is German too',
    'celebrationForm.name': '"Name" is German too',
    'names.goesByField': '"Name" is German too',
    'names.callField': '"Name" is German too',
    'names.goesBy': '"Name in Keepsake" is German too',
    'child.name': '"Name" is German too',
    'circles.name': '"Name" is German too',
    'wishForm.link': '"Link" is German too',
    'person.inCircles': '"In" is German too: "In: Zuhause, Großeltern"',
    'festival.diwali': 'a festival\'s own name, the same in German',
    'festival.holi': 'a festival\'s own name, the same in German',
    'festival.raksha_bandhan': 'a festival\'s own name, the same in German',
    'festival.onam': 'a festival\'s own name, the same in German',
    'festivalIn.diwali': 'a festival\'s own name, the same in German',
    'festivalIn.holi': 'a festival\'s own name, the same in German',
    'festivalIn.raksha_bandhan': 'a festival\'s own name, the same in German',
    'festivalIn.onam': 'a festival\'s own name, the same in German',
  },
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

/** A message's text in every option and tag, without placeholders or ICU syntax. */
function textOf(nodes: Node[]): string {
  const parts: string[] = [];
  const walk = (ns: Node[]) => {
    for (const n of ns) {
      if (typeof n === 'string') parts.push(n);
      else if (n.t === 'tag') walk(n.children);
      else if (n.t === 'plural' || n.t === 'select') for (const o of Object.values(n.options)) walk(o);
    }
  };
  walk(nodes);
  return parts.join(' ');
}

/** A message's own words: its text in every option and tag, without placeholders, ICU syntax or NAMES. */
export const wordsOf = (nodes: Node[]): string => withoutNames(textOf(nodes));
const withoutNames = (s: string) => NAMES.reduce((acc, name) => acc.replaceAll(name, ' '), s);
const hasWords = (s: string) => /\p{L}/u.test(withoutNames(s));

/** Letters as a reader counts them (a Devanagari or Malayalam syllable with its marks is one). */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export const lettersIn = (s: string): number => [...graphemes.segment(s)].length;

/**
 * How wide a syllable of a script is, in Latin letters: a Devanagari or Malayalam syllable is one letter to a reader
 * but wider on screen, so a budget counts it at this width. Measured on everyday words of the app's labels (shaped
 * with HarfBuzz, Noto Sans Devanagari and Noto Sans Malayalam against Noto Sans): Devanagari 0.67 em a syllable,
 * Malayalam 1.30 em, Latin 0.53 em a letter. A first estimate, as the budgets are: the Hindi and Malayalam screenshots
 * (2.6c, on the system fonts that show them) check it.
 */
export const SCRIPT_WIDTH: readonly { script: RegExp; width: number }[] = [
  { script: /\p{Script=Devanagari}/u, width: 1.3 },
  { script: /\p{Script=Malayalam}/u, width: 2.5 },
];

/** How wide a text is, in Latin letters (SCRIPT_WIDTH), rounded up. */
export function widthIn(s: string): number {
  let w = 0;
  for (const { segment } of graphemes.segment(s)) w += SCRIPT_WIDTH.find((x) => x.script.test(segment))?.width ?? 1;
  return Math.ceil(w - 1e-9);
}

/**
 * Every way a message can read, one string for each choice of its plurals' and selects' branches (at most `cap`): a
 * placeholder is two digits ("20"), `#` the exact match's number or two digits. What a budget measures.
 */
export function readingsOf(nodes: Node[], locale: string, cap = 256): string[] {
  const walk = (ns: Node[], pound: string): string[] => {
    let acc = [''];
    for (const n of ns) {
      let next: string[];
      if (typeof n === 'string') next = [n];
      else if (n.t === 'pound') next = [pound];
      else if (n.t === 'arg' || n.t === 'de') next = [renderText([n], { [n.name]: '20' }, { locale })];
      else if (n.t === 'tag') next = walk(n.children, pound);
      else if (n.t === 'plural') next = Object.entries(n.options).flatMap(([o, b]) => walk(b, o.startsWith('=') ? o.slice(1) : '20'));
      else next = Object.values(n.options).flatMap((b) => walk(b, pound));
      acc = acc.flatMap((a) => next.map((x) => a + x)).slice(0, cap);
    }
    return acc;
  };
  return walk(nodes, '20');
}

/**
 * Each plural's and select's branches, by argument and option ("who=me"), with their text: nested branches inside
 * the text of the branch that holds them. What the copied-English and "Keepsake" checks compare branch by branch.
 */
export function branchesOf(nodes: Node[], into = new Map<string, string>()) {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'arg' || n.t === 'pound' || n.t === 'de') continue;
    if (n.t === 'tag') { branchesOf(n.children, into); continue; }
    for (const [o, b] of Object.entries(n.options)) {
      const k = `${n.name}=${o}`;
      into.set(k, into.has(k) ? `${into.get(k)} ${textOf(b)}` : textOf(b));
      branchesOf(b, into);
    }
  }
  return into;
}

/** A plural on `=0` and `other` alone: a switch on zero, not a noun's forms. */
const isZeroSwitch = (options: string[]) => options.length === 2 && options.includes('=0') && options.includes('other');

/**
 * The plural arguments shown as a bare number: `{n}`, or `#` or `{n}` in a switch on zero's `other`, outside any
 * plural on `n` that has categories. "{n} Personen" shows English's "{n, plural, one {# person} …}" as "1 Personen".
 */
export function bareCounts(nodes: Node[], into = new Set<string>(), counted = new Set<string>(), pound: string | null = null) {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'de') continue;
    if (n.t === 'pound') { if (pound !== null && !counted.has(pound)) into.add(pound); continue; }
    if (n.t === 'arg') { if (!counted.has(n.name)) into.add(n.name); continue; }
    if (n.t === 'tag') { bareCounts(n.children, into, counted, pound); continue; }
    if (n.t === 'select') { for (const b of Object.values(n.options)) bareCounts(b, into, counted, pound); continue; }
    const zero = isZeroSwitch(Object.keys(n.options));
    for (const [o, b] of Object.entries(n.options)) {
      const inside = zero && !o.startsWith('=') ? counted : new Set([...counted, n.name]);
      bareCounts(b, into, inside, n.name);
    }
  }
  return into;
}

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
 * alone is a switch on zero, not a noun's forms ("{claims, plural, =0 {…} other {…}}"), and is not asked for them,
 * but only where English switches on zero on that argument too (`zeroSwitchInEnglish`): German
 * "{n, plural, =0 {Niemand} other {# Personen}}" for English's "one" and "other" still reads "1 Personen".
 */
export function pluralProblems(locale: string, p: { ordinal: boolean; options: string[] }, zeroSwitchInEnglish = false): string[] {
  const { used, reached } = categories(locale, p.ordinal);
  const named = p.options.filter((o) => !o.startsWith('='));
  const exact = new Set(p.options.filter((o) => o.startsWith('=')).map((o) => Number(o.slice(1))));
  const out: string[] = [];
  for (const o of named) if (!used.has(o as Intl.LDMLPluralRule)) out.push(`"${o}" is never used`);
  if (zeroSwitchInEnglish && isZeroSwitch(p.options)) return out;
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

/** True when a language puts every count in one category ("other"): German and Malayalam ordinals, "1." and "2.". */
const onlyOther = (locale: string, ordinal: boolean) => [...categories(locale, ordinal).reached.keys()].every((c) => c === 'other');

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

    const src = isEn ? m : sourceOf(en, key);
    const source = src === undefined ? undefined : parsed(src);
    const english = source instanceof Error || source === undefined ? [] : pluralsOf(source);
    const switchesOnZero = (p: { name: string; ordinal: boolean }) =>
      english.some((e) => e.name === p.name && e.ordinal === p.ordinal && isZeroSwitch(e.options));
    for (const p of pluralsOf(nodes)) for (const d of pluralProblems(c.locale, p, switchesOnZero(p))) add(key, 'plural', `{${p.name}}: ${d}`);

    const budget = BUDGETS.find((b) => b.keys.includes(baseOf(key)));
    if (budget) {
      const longest = readingsOf(nodes, c.locale).reduce((a, r) => (widthIn(r) > widthIn(a) ? r : a), '');
      const n = widthIn(longest);
      if (n > budget.max) add(key, 'budget', `"${longest}" is ${n} letters wide, at most ${budget.max}: ${budget.where}`);
    }

    if (isEn) continue;
    if (src === undefined) { add(key, 'extra', 'English has no such key'); continue; }
    if (source instanceof Error || source === undefined) continue; // reported against English

    // English's plurals kept: its count shown bare would read "1 Personen" (a language with only "other" may drop one)
    const mine = pluralsOf(nodes), bare = bareCounts(nodes), bareInEnglish = bareCounts(source);
    const done = new Set<string>();
    for (const e of english) {
      const id = `${e.name}|${e.ordinal}`;
      if (done.has(id) || onlyOther(c.locale, e.ordinal)) continue;
      done.add(id);
      const kind = e.ordinal ? 'selectordinal' : 'plural';
      if (!mine.some((p) => p.name === e.name && p.ordinal === e.ordinal)) add(key, 'plural', `{${e.name}}: no ${kind}, English has one`);
      else if (bare.has(e.name) && !bareInEnglish.has(e.name)) add(key, 'plural', `{${e.name}}: shown as a bare number, English shows it in its ${kind}`);
    }

    if (sorted(placeholders(nodes)) !== sorted(placeholders(source))) add(key, 'placeholders', `{${sorted(placeholders(nodes))}}, English {${sorted(placeholders(source))}}`);
    if (sorted(tagsOf(nodes)) !== sorted(tagsOf(source))) add(key, 'tags', `<${sorted(tagsOf(nodes))}>, English <${sorted(tagsOf(source))}>`);
    const selects = selectsOf(nodes), theirs = selectsOf(source);
    for (const name of new Set([...selects.keys(), ...theirs.keys()])) {
      const a = sorted(selects.get(name) ?? []), b = sorted(theirs.get(name) ?? []);
      if (a !== b) add(key, 'select', `{${name}}: ${a || 'no select'}, English ${b || 'no select'}`);
    }
    // the whole message, then branch by branch: a select with one branch left in English is a sentence untranslated
    const branches = branchesOf(nodes), englishBranches = branchesOf(source);
    if (!(key in allowed)) {
      if (m === src && hasWords(wordsOf(nodes))) add(key, 'same', `the English "${m}"`);
      else for (const [b, text] of branches) {
        const theirText = englishBranches.get(b);
        if (theirText !== undefined && text.trim() === theirText.trim() && hasWords(text)) add(key, 'same', `{${b}} is the English "${text.trim()}"`);
      }
    }
    if (src.includes('Keepsake') && !m.includes('Keepsake')) add(key, 'keepsake', '"Keepsake" stays in Latin letters, untranslated');
    else for (const [b, text] of englishBranches) {
      const mineText = branches.get(b);
      if (text.includes('Keepsake') && mineText !== undefined && !mineText.includes('Keepsake')) add(key, 'keepsake', `{${b}}: "Keepsake" stays in Latin letters, untranslated`);
    }
  }
  return out;
}

/** What a catalogue still lacks, for whoever translates it: English's keys it does not have yet, kid variants included. */
export function missingOf(c: Catalogue, en: Catalogue): string[] {
  return Object.keys(en.messages).filter((k) => !(k in c.messages));
}
