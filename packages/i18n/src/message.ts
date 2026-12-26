// The ICU subset Keepsake's catalogues are written in (ADR 0015, docs/i18n.md): `{name}`; `{n, plural, one {# wish}
// other {# wishes}}` (with `=0`-style exact matches); `{n, selectordinal, …}`; `{kind, select, birthday {…} other {…}}`;
// French's `{name, de}` filter; and tags (`<b>…</b>`, `<link>…</link>`) that the page turns into elements, never HTML.
// Apostrophes follow ICU: `''` is one apostrophe, and `'` before `{`, `}`, `<`, `#` or `|` quotes up to the next `'`;
// any other apostrophe (and the typographic ’ the catalogues use) is plain text.

export type Node =
  | string
  | { t: 'arg'; name: string }
  | { t: 'pound' }
  | { t: 'de'; name: string }
  | { t: 'plural'; name: string; ordinal: boolean; options: Record<string, Node[]> }
  | { t: 'select'; name: string; options: Record<string, Node[]> }
  | { t: 'tag'; name: string; children: Node[] };

/** What a placeholder takes: text, or a number (formatted for the language, Latin digits). */
export type Params = Record<string, string | number>;

export class MessageError extends Error {}

/** Parses one message; throws a MessageError naming the place for a message that is not in the subset. */
export function parse(src: string): Node[] {
  let i = 0;
  const fail = (what: string): never => { throw new MessageError(`${what} at ${i} in: ${src}`); };
  const ws = () => { while (i < src.length && /\s/.test(src[i]!)) i++; };
  const ident = () => {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (!m) fail('a name expected');
    i += m![0].length;
    return m![0];
  };

  /** Nodes up to the end, a `}` (inside an option) or a closing tag; `plural` says whether `#` is the number. */
  function nodes(plural: boolean, closing: string | null): Node[] {
    const out: Node[] = [];
    let text = '';
    const flush = () => { if (text) { out.push(text); text = ''; } };
    while (i < src.length) {
      const c = src[i]!;
      if (c === "'") {
        if (src[i + 1] === "'") { text += "'"; i += 2; continue; }
        if (/[{}<#|]/.test(src[i + 1] ?? '')) {
          const end = src.indexOf("'", i + 1);
          if (end < 0) fail('an unclosed quote');
          text += src.slice(i + 1, end);
          i = end + 1;
          continue;
        }
        text += c; i++; continue;
      }
      if (c === '}') { if (closing === '}') break; fail('a } without its {'); }
      if (c === '{') { flush(); out.push(arg()); continue; }
      if (c === '#' && plural) { flush(); out.push({ t: 'pound' }); i++; continue; }
      if (c === '<' && /^<\/?[a-z][a-z0-9]*>/.test(src.slice(i))) {
        if (src[i + 1] === '/') {
          if (closing === null || closing === '}') fail('a closing tag without its opening');
          const name = /^<\/([a-z][a-z0-9]*)>/.exec(src.slice(i))![1]!;
          if (name !== closing) fail(`</${name}> where </${closing}> was expected`);
          break;
        }
        flush();
        const name = /^<([a-z][a-z0-9]*)>/.exec(src.slice(i))![1]!;
        i += name.length + 2;
        const children = nodes(plural, name);
        if (!src.startsWith(`</${name}>`, i)) fail(`<${name}> without </${name}>`);
        i += name.length + 3;
        out.push({ t: 'tag', name, children });
        continue;
      }
      text += c; i++;
    }
    if (closing !== null && i >= src.length) fail(closing === '}' ? 'an unclosed {' : `<${closing}> without </${closing}>`);
    flush();
    return out;
  }

  function options(plural: boolean): Record<string, Node[]> {
    const out: Record<string, Node[]> = {};
    for (;;) {
      ws();
      if (src[i] === '}') break;
      const m = /^(=\d+|[A-Za-z_][A-Za-z0-9_]*)/.exec(src.slice(i));
      if (!m) fail('an option expected');
      i += m![0].length;
      ws();
      if (src[i] !== '{') fail('{ expected after an option');
      i++;
      out[m![0]] = nodes(plural, '}');
      i++; // its }
    }
    if (!('other' in out)) fail('an "other" option is required');
    return out;
  }

  function arg(): Node {
    i++; // {
    ws();
    const name = ident();
    ws();
    if (src[i] === '}') { i++; return { t: 'arg', name }; }
    if (src[i] !== ',') fail(', or } expected');
    i++; ws();
    const type = ident();
    ws();
    let node: Node;
    if (type === 'de') node = { t: 'de', name };
    else {
      if (src[i] !== ',') fail(`, expected after ${type}`);
      i++;
      if (type === 'plural' || type === 'selectordinal') node = { t: 'plural', name, ordinal: type === 'selectordinal', options: options(true) };
      else if (type === 'select') node = { t: 'select', name, options: options(false) };
      else node = fail(`an unknown type "${type}"`);
    }
    ws();
    if (src[i] !== '}') fail('} expected');
    i++;
    return node;
  }

  const out = nodes(false, null);
  return out;
}

/** The placeholders a message uses (each argument's name, plurals' and selects' included): what a translation must keep. */
export function placeholders(nodes: Node[], into = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'pound') continue;
    if (n.t === 'tag') { placeholders(n.children, into); continue; }
    into.add(n.name);
    if (n.t === 'plural' || n.t === 'select') for (const o of Object.values(n.options)) placeholders(o, into);
  }
  return into;
}

/** The tags a message uses. */
export function tagsOf(nodes: Node[], into = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (typeof n === 'string' || n.t === 'pound' || n.t === 'arg' || n.t === 'de') continue;
    if (n.t === 'tag') { into.add(n.name); tagsOf(n.children, into); continue; }
    for (const o of Object.values(n.options)) tagsOf(o, into);
  }
  return into;
}

/**
 * French "de" before a name (docs/i18n.md): "de Léo", "d’Anne", "d’Héloïse" (before a vowel or an h; the few names
 * with an aspirated h are a known limit). Other languages keep the name as it is.
 */
export function de(locale: string, name: string): string {
  if (!locale.toLowerCase().startsWith('fr')) return name;
  return /^[aeiouyhàâäæéèêëîïôöœùûü]/iu.test(name) ? `d’${name}` : `de ${name}`;
}

const numbers = new Map<string, Intl.NumberFormat>();
const plurals = new Map<string, Intl.PluralRules>();
const numberFormat = (locale: string) => { let f = numbers.get(locale); if (!f) numbers.set(locale, f = new Intl.NumberFormat(locale)); return f; };
const pluralRules = (locale: string, ordinal: boolean) => {
  const k = `${locale}|${ordinal}`;
  let r = plurals.get(k);
  if (!r) plurals.set(k, r = new Intl.PluralRules(locale, { type: ordinal ? 'ordinal' : 'cardinal' }));
  return r;
};

/** A tag's renderer: gets what is inside the tag, gives what stands in its place. */
export type TagFn<T> = (children: (string | T)[]) => T;
export interface RenderOptions<T> {
  /** The `Intl` locale numbers, plurals and the `de` filter follow (Latin digits: `-u-nu-latn`). */
  locale: string;
  tags?: Record<string, TagFn<T>>;
  /** Changes the message's own words (the pseudo-locale); placeholders' values are left as they are. */
  text?: (s: string) => string;
}

/** A message with its params: text and whatever the tags made, adjacent text joined. A tag without a renderer keeps only what is inside it. */
export function render<T = never>(nodes: Node[], params: Params, o: RenderOptions<T>, pound: number | null = null): (string | T)[] {
  const out: (string | T)[] = [];
  const push = (x: string | T) => {
    if (typeof x === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += x;
    else if (x !== '') out.push(x);
  };
  const walk = (ns: Node[], n: number | null) => {
    for (const node of ns) {
      if (typeof node === 'string') { push(o.text ? o.text(node) : node); continue; }
      switch (node.t) {
        case 'arg': {
          const v = params[node.name];
          push(v === undefined ? `{${node.name}}` : typeof v === 'number' ? numberFormat(o.locale).format(v) : v);
          break;
        }
        case 'pound': push(n === null ? '#' : numberFormat(o.locale).format(n)); break;
        case 'de': { const v = params[node.name]; push(v === undefined ? `{${node.name}}` : de(o.locale, String(v))); break; }
        case 'plural': {
          const v = Number(params[node.name]);
          const exact = node.options[`=${v}`];
          const branch = exact ?? node.options[Number.isFinite(v) ? pluralRules(o.locale, node.ordinal).select(v) : 'other'] ?? node.options.other!;
          walk(branch, v);
          break;
        }
        case 'select': walk(node.options[String(params[node.name])] ?? node.options.other!, n); break;
        case 'tag': {
          const f = o.tags?.[node.name];
          if (!f) { walk(node.children, n); break; }
          const inner = render<T>(node.children, params, o, n);
          push(f(inner));
          break;
        }
      }
    }
  };
  walk(nodes, pound);
  return out;
}

/** A message as plain text: tags keep only their words. */
export const renderText = (nodes: Node[], params: Params, o: Omit<RenderOptions<never>, 'tags'>): string => render<never>(nodes, params, o).join('');
