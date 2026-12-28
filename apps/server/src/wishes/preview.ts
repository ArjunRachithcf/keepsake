// "Add from a link" (ADR 0011): a shop's page read for a wish's name and price, through the one egress client.
//
// - Any public shop, or only those the household listed (KEEPSAKE_SHOP_HOSTS), https on 443, public addresses only,
//   each redirect checked the same way, 2 MB, 10 s, no compression (net/egress.ts). Nothing at all when it is off.
// - The page is read as text: nothing in it runs (no DOM, no scripts, no styles), of what it names only the
//   shop's own page for the household's country (`pageFor`) and the product's picture (pictures.ts) are fetched, neither decoded here, so there is no decoder or renderer to attack. Only a few fields are taken from it:
//   the product's name and price from its JSON-LD (schema.org Product) or its meta tags (Open Graph), else its title.
// - Nothing is stored: the answer is a proposal the person reads, changes and saves as any typed wish (POST /wishes),
//   and the link they keep is the one they pasted.
import type { Egress } from '../net/egress';
import { EgressError, allowed, type Rules } from '../net/egress';
import { askGalaxus, galaxusLink } from './galaxus';
import { ANY_SHOP, type Config } from '../config';
import { Refused } from '../errors';
import { MONEY_MAX, isCurrency, minorDigits } from '../money/currencies';

export interface Preview {
  link: string; name: string | null;
  /**
   * The price proposed, in `priceCurrency` (ADR 0016, slice 3.1): the page's own, in its currency, or the price of the
   * shop's page for where the household pays, in the household's currency, when it has one (`previewLink`).
   */
  priceMinor: number | null; priceCurrency: string | null;
  /** The price as the page itself states it, in its currency. */
  pagePrice: { currency: string; amountMinor: number } | null;
  /** The address of the shop's picture of it; it never leaves the server (pictures.ts gives a ticket for it). */
  picture?: string;
}
interface Found { name: string | null; amount: string | null; currency: string | null; picture?: string }

const NAME_MAX = 120;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', '#39': '\'' };
/** Entities decoded (the few names pages use, and numbers), then control, format and invisible characters dropped. */
export function plain(s: string): string {
  const decoded = s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
  return decoded.replace(/[\p{Cc}\p{Cf}ᅟᅠㅤﾠ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const attrs = (tag: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:.-]{1,40})\s*=\s*(?:"([^"]{0,2000})"|'([^']{0,2000})'|([^\s"'=<>`]{1,2000}))/g)) out[m[1]!.toLowerCase()] ??= m[2] ?? m[3] ?? m[4] ?? '';
  return out;
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const listed = (v: unknown): Json[] => (Array.isArray(v) ? v.slice(0, 500) : [v]).filter(isObject);
/** Whether a JSON-LD type is one of these, written "Product", "schema:Product" or "http(s)://schema.org/Product". */
const isA = (v: unknown, names: string[]) => (Array.isArray(v) ? v : [v]).some((x) => typeof x === 'string' && x.length < 100 && names.includes(x.replace(/^(?:https?:\/\/schema\.org\/|schema:)/, '')));

interface Named { p: Json; inList: boolean }
/** The Products (and ProductGroups: one product in several variants) in a JSON-LD value, in order, bounded; and whether each stands in a list (others the shop shows beside it). */
function products(v: unknown, out: Named[], inList = false, depth = 0, seen = { n: 0 }): void {
  if (depth > 6 || ++seen.n > 500 || !v || typeof v !== 'object') return;
  if (Array.isArray(v)) { for (const x of v) products(x, out, inList, depth + 1, seen); return; }
  const o = v as Json;
  if (isA(o['@type'], ['Product', 'ProductGroup'])) { out.push({ p: o, inList }); return; }
  for (const k of ['@graph', 'mainEntity', 'item']) products(o[k], out, inList, depth + 1, seen);
  products(o.itemListElement, out, true, depth + 1, seen);
}
/** A JSON-LD block's value: as it stands, else with the line breaks some shops leave inside their texts taken out. */
function jsonOf(text: string): unknown {
  try { return JSON.parse(text); } catch { /* once more, without control characters */ }
  try { return JSON.parse(text.replace(/\p{Cc}/gu, ' ')); } catch { return null; }
}
/** A JSON-LD value as text, cut to 2000 characters before anything reads it (PR #12 review, M1). */
const scalar = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, 2000) : typeof v === 'number' && Number.isFinite(v) ? String(v) : null);

/** The variant a shop's link names (Shopify's ?variant=, others' ?sku=, ?pid=): at least 3 characters, to match on. */
function variantIn(link: string): string | null {
  try {
    const q = new URL(link).searchParams;
    const v = q.get('variant') ?? q.get('sku') ?? q.get('pid');
    return v && /^[\w.-]{3,64}$/.test(v) ? v : null;
  } catch { return null; }
}
/** Whether a variant or an offer is the one named: by its sku or id, or as an address that names it. */
function isVariant(o: Json, id: string): boolean {
  if (['sku', 'productID', 'mpn'].some((k) => scalar(o[k]) === id)) return true;
  return ['@id', 'url'].some((k) => (scalar(o[k]) ?? '').split(/[^\w.-]+/).includes(id));
}
/** Whether an amount says something: shops write 0 for "not known". */
const isPrice = (v: string | null | undefined): v is string => Boolean(v) && /[1-9]/.test(v!.slice(0, 40));
/** A price that is crossed out, or only recommended: not what the thing costs. */
const isOldPrice = (o: Json) => isA(o.priceType, ['ListPrice', 'SRP', 'MSRP', 'StrikethroughPrice', 'RegularPrice']);
/** An offer's price and currency: its own, its lowest, its price specification's (a crossed-out one last), or its first inner offer's. */
function priceOf(offer: Json | undefined, depth = 0): { amount: string; currency: string | null } | null {
  if (!offer || depth > 2) return null;
  const own = scalar(offer.price) ?? scalar(offer.lowPrice);
  if (isPrice(own)) return { amount: own, currency: scalar(offer.priceCurrency) };
  const specs = listed(offer.priceSpecification).slice(0, 5);
  for (const x of [...specs.filter((o) => !isOldPrice(o)), ...specs.filter(isOldPrice), ...listed(offer.offers).slice(0, 5)]) {
    const p = priceOf(x, depth + 1);
    if (p) return { amount: p.amount, currency: p.currency ?? scalar(offer.priceCurrency) };
  }
  return null;
}
/** A picture as pages name it: an address, an ImageObject, or a list of them (the first). */
function imageOf(v: unknown, depth = 0): string | undefined {
  if (typeof v === 'string') return v && v.length <= 2000 ? v : undefined;
  if (Array.isArray(v)) { for (const x of v.slice(0, 5)) { const u = depth < 2 ? imageOf(x, depth + 1) : undefined; if (u) return u; } return undefined; }
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Json;
  return depth < 2 ? imageOf(o.contentUrl, 2) ?? imageOf(o.url, 2) : undefined;
}
/** Its whole address, https (a shop's page may still write http or leave it out). */
export function pictureUrl(v: string | undefined, link: string): string | undefined {
  if (!v || v.startsWith('data:')) return undefined;
  try {
    const u = new URL(plain(v), link);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.protocol === 'https:' ? u.href : undefined;
  } catch { return undefined; }
}

/** A product's name and price: the variant its link names, else the product's own, else its first variant's price. */
function fromProduct(p: Json, variant: string | null): Found {
  const variants = listed(p.hasVariant);
  const named = variant ? variants.find((v) => isVariant(v, variant) || listed(v.offers).some((o) => isVariant(o, variant))) : undefined;
  const offers = listed(p.offers);
  const offer = (variant ? offers.find((o) => isVariant(o, variant)) : undefined) ?? offers[0];
  const price = (named && priceOf(listed(named.offers)[0])) ?? priceOf(offer) ?? priceOf(listed(variants[0]?.offers)[0]);
  return { name: (named && scalar(named.name)) || scalar(p.name) || scalar(variants[0]?.name), amount: price?.amount ?? null, currency: price?.currency ?? null, picture: (named && imageOf(named.image)) ?? imageOf(p.image) ?? imageOf(variants[0]?.image) };
}

const pathOf = (v: string | null): string | null => { try { return v ? new URL(v, 'https://x.invalid').pathname.replace(/\/+$/, '') : null; } catch { return null; } };
/**
 * The product a page is about, of all it names: the one with the link's own address, else the first that does not stand
 * in a list, else the only one of a list. A list of several is a page of many products: none of them.
 */
function mainOf(all: Named[], link: string): Json | null {
  const path = pathOf(link);
  const own = path ? all.find(({ p }) => pathOf(scalar(p.url)) === path || pathOf(scalar(p['@id'])) === path) : undefined;
  const single = all.filter((x) => !x.inList);
  return (own ?? single[0] ?? (all.length === 1 ? all[0] : undefined))?.p ?? null;
}

/** What a page that keeps robots out calls itself: no product's name. */
const NOT_A_NAME = /^(?:just a moment|one moment|attention required|access (?:to this page )?(?:has been )?denied|are you (?:a )?(?:human|robot)|robot check|captcha|verify(?:ing)? (?:that )?you|checking your browser|pardon our interruption|please wait|security check|human verification|(?:error )?40[34]\b|page not found|not found|forbidden)/i;

/** At most this many tags of a kind are looked at, and a tag longer than this is skipped: a page cannot make the reading slow. */
const MAX_TAGS = 2000;
const MAX_TAG = 3000;
/**
 * The tags `<name …>` of a page, by plain scanning (no regular expression runs over the page itself, so no pattern can
 * be made to backtrack): each with where its content starts.
 */
function* tagsOf(page: string, lower: string, name: string): Generator<{ tag: string; end: number }> {
  let i = 0;
  for (let n = 0; n < MAX_TAGS; n++) {
    const at = lower.indexOf(`<${name}`, i);
    if (at < 0) return;
    const next = lower.charCodeAt(at + name.length + 1);
    const end = lower.indexOf('>', at);
    if (end < 0) return;
    i = end + 1;
    // <metadata> is not <meta>; a tag without its end in reach is skipped.
    if (!(next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d || next === 0x2f || next === 0x3e) || end - at > MAX_TAG) continue;
    yield { tag: page.slice(at, end + 1), end: end + 1 };
  }
}

/**
 * What a page writes into its visible parts (schema.org microdata: `<span itemprop="price" content="19.90">` or
 * `<span itemprop="price">19.90</span>`). Only when the page says one thing: with several prices on it, none is sure.
 */
function itemprop(page: string, lower: string, name: string, good: (v: string) => boolean): string | null {
  let only: string | null = null;
  let i = 0;
  for (let n = 0; n < MAX_TAGS; n++) {
    const at = lower.indexOf('itemprop', i);
    if (at < 0) break;
    i = at + 8;
    // Looked for in reach only, both ways: a page without brackets cannot make each look run over all of it.
    const back = page.slice(Math.max(0, at - 300), at).lastIndexOf('<');
    const ahead = page.slice(at, at + MAX_TAG).indexOf('>');
    if (back < 0 || ahead < 0) continue;
    const start = Math.max(0, at - 300) + back;
    const end = at + ahead;
    const a = attrs(page.slice(start, end + 1));
    if ((a.itemprop ?? '').toLowerCase() !== name) continue;
    const text = page.slice(end + 1, end + 1 + 200);
    const v = plain(a.content ?? text.slice(0, Math.max(0, text.indexOf('<'))));
    if (!good(v)) continue;
    if (only !== null && only !== v) return null;
    only = v;
  }
  return only;
}

/** What a page says of its product (exported for the tests: pages from files, never the network). */
export function readPage(html: string, link = ''): Found {
  const page = html.slice(0, 2 << 20);
  const lower = page.toLowerCase();
  let found: Found = { name: null, amount: null, currency: null };
  // The close found last is kept: openers before it share it, so it is looked for once, not once per opener (Gate routes L4).
  const all: Named[] = [];
  let close = -1;
  for (const { tag, end } of tagsOf(page, lower, 'script')) {
    if ((attrs(tag).type ?? '').trim().toLowerCase() !== 'application/ld+json') continue;
    if (close < end) close = lower.indexOf('</script', end);
    // No end after this one: none after the later ones either (PR #12 review, L1).
    if (close < 0) break;
    if (close - end > 100_000) continue;
    products(jsonOf(page.slice(end, close)), all);
    if (all.length > 500) break;
  }
  const main = mainOf(all, link);
  if (main) {
    const variant = variantIn(link);
    found = fromProduct(main, variant);
    // The same product written twice, once without its price: never another product's price.
    if (found.amount === null) {
      const name = scalar(main.name);
      for (const { p } of all) {
        const twin = p !== main && name !== null && scalar(p.name) === name ? fromProduct(p, variant) : null;
        if (twin?.amount) { found.amount = twin.amount; found.currency = twin.currency; break; }
      }
    }
  }
  const meta: Record<string, string> = {};
  for (const { tag } of tagsOf(page, lower, 'meta')) {
    const a = attrs(tag);
    const key = (a.property ?? a.name ?? a.itemprop ?? '').toLowerCase();
    if (key && a.content !== undefined) meta[key] ??= a.content;
  }
  found.picture ??= [meta['og:image:secure_url'], meta['og:image'], meta['og:image:url'], meta['twitter:image'], meta.image].find(Boolean);
  const inProduct = found.name !== null;
  found.name ??= meta['og:title'] ?? meta['twitter:title'] ?? null;
  if (found.amount === null) {
    // What it costs now before what it cost; a sale with dates may be over, so it is not taken.
    const sale = meta['product:sale_price_dates'] === undefined && meta['product:sale_price:amount'];
    const pairs: [string | false | undefined, string | undefined][] = [
      [sale, meta['product:sale_price:currency'] ?? meta['product:price:currency']],
      [meta['product:price:amount'], meta['product:price:currency']],
      [meta['og:price:amount'], meta['og:price:currency']],
      [meta.price, meta.pricecurrency],
    ];
    const pair = pairs.find(([a]) => a && isPrice(a)) ?? [];
    found.amount = pair[0] || itemprop(page, lower, 'price', isPrice);
    found.currency = (pair[1] ?? null) || (found.amount ? itemprop(page, lower, 'pricecurrency', (v) => /^[a-z]{3}$/i.test(v)) : null);
  }
  found.currency ??= meta['product:price:currency'] ?? meta['og:price:currency'] ?? meta.pricecurrency ?? null;
  if (found.name === null) {
    const [t] = tagsOf(page, lower, 'title');
    const close = t ? lower.indexOf('</title', t.end) : -1;
    if (t && close >= 0 && close - t.end <= 2000) found.name = page.slice(t.end, close);
  }
  if (!inProduct && found.name && NOT_A_NAME.test(plain(found.name))) found.name = null;
  return found;
}

/** An amount longer than this is no price (and is never looked at further). */
const MAX_AMOUNT = 40;
const SKIPPED = new Set([' ', '\t', '\n', '\r', '\u00a0', '\u2009', '\u202f', "'", '\u2019']);
const DASHES = new Set(['-', '\u2013', '\u2014']);
const isDigit = (c: string) => c >= '0' && c <= '9';
const isLetter = (c: string) => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z');
const isMark = (c: string) => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '$' || c === '\u20ac' || c === '\u00a3' || c === '\u00a5' || c === '\u20b9';

/**
 * An amount as pages write it ("1234.5", "1'234.50", "1,234.50", "12,50", "CHF 25.–", "₹1,29,900") in minor units, or
 * null. Read by plain scanning of at most 40 characters: no pattern runs over a page's text (PR #12 review, M1). The
 * web reads a typed price the same way (`parseMoney`, apps/web/src/format.ts); contracts/amounts.json holds the
 * amounts both must read alike.
 */
export function minorUnits(amount: string, currency: string): number | null {
  if (amount.length > MAX_AMOUNT) return null;
  let s = [...amount].filter((c) => !SKIPPED.has(c)).join('');
  // Marks round the amount ("CHF", "Fr.", "Rs.", "₹"; a point only straight after a word's letters), and "25.–": a
  // trailing dash (and the separator before it) means no minor units, before or after a mark ("25.– CHF").
  let start = 0;
  let end = s.length;
  const markEnd = () => { while (end > start && (isMark(s[end - 1]!) || (s[end - 1] === '.' && end - 2 >= start && isLetter(s[end - 2]!)))) end--; };
  markEnd();
  const dashed = end;
  while (end > start && DASHES.has(s[end - 1]!)) end--;
  if (end < dashed && end > start && (s[end - 1] === '.' || s[end - 1] === ',')) end--;
  markEnd();
  while (start < end && (isMark(s[start]!) || (s[start] === '.' && start > 0 && isLetter(s[start - 1]!)))) start++;
  s = s.slice(start, end);
  // Runs of digits between single separators.
  const groups: string[] = [];
  const seps: string[] = [];
  let run = '';
  for (const c of s) {
    if (isDigit(c)) { run += c; continue; }
    if ((c !== '.' && c !== ',') || !run) return null;
    groups.push(run); seps.push(c); run = '';
  }
  if (!run) return null;
  groups.push(run);
  // The last separator followed by one or two digits is the decimal one; every other one groups thousands. A currency
  // with three minor digits (KWD, BHD) also writes three after its decimal point ("12.345"): a last group of up to
  // three after the only "." is decimal there, however the thousands before it are grouped ("1,234.500").
  const digits = minorDigits(currency);
  const lastLen = groups.at(-1)!.length;
  const dinars = digits >= 3 && seps.at(-1) === '.' && seps.indexOf('.') === seps.length - 1 && lastLen <= digits;
  const last = groups.length > 1 && (lastLen <= 2 || dinars) ? groups.pop()! : null;
  if (last !== null) seps.pop();
  if (groups[0]!.length > 12 || !grouped(groups)) return null;
  const whole = groups.join('');
  const frac = last === null ? '00' : last.padEnd(2, '0');
  // In the currency's own minor units (ADR 0016): whole yen, cents, or thousandths of a dinar.
  const n = digits === 0 ? Math.round(Number(`${whole}.${frac}`)) : Number(whole) * 10 ** digits + Number(frac.padEnd(digits, '0').slice(0, digits));
  return Number.isSafeInteger(n) && n >= 0 && n <= MONEY_MAX ? n : null;
}

/**
 * Thousands grouped in threes ("1,234,567"), or as India groups them: lakhs and crores in twos before the last three
 * ("1,29,900", "12,34,56,789"); never after a leading zero ("0.500", "0,299").
 */
function grouped(groups: string[]): boolean {
  const rest = groups.slice(1);
  // "0.500": a first group of thousands never starts with a zero
  if (rest.length > 0 && groups[0]!.startsWith('0')) return false;
  if (rest.every((g) => g.length === 3)) return true;
  return groups[0]!.length <= 2 && rest.at(-1)!.length === 3 && rest.slice(0, -1).every((g) => g.length === 2);
}

/** The currency an amount writes itself ("CHF 25.–", "Fr. 25.–", "25 €", "₹1,299"), or null; "$" is many countries'. */
const writtenCurrency = (amount: string): string | null => {
  const word = /^[^A-Za-z]{0,20}(CHF|EUR|GBP|USD|INR|SFR|FR)(?![A-Za-z])/i.exec(amount.slice(0, MAX_AMOUNT))?.[1]?.toUpperCase();
  if (word) return word === 'SFR' || word === 'FR' ? 'CHF' : word;
  return amount.includes('\u20ac') ? 'EUR' : amount.includes('\u00a3') ? 'GBP' : amount.includes('\u20b9') ? 'INR' : null;
};

/** The page's proposal: its name (cleaned, at most 120 characters) and its price in its own currency (ADR 0016). */
export function proposal(link: string, f: Found): Preview {
  const name = f.name ? plain(f.name).slice(0, NAME_MAX).trim() || null : null;
  // A price that names its own currency ("CHF 25.–", "25 €") needs no second word for it; "$" is many countries'.
  const written = f.amount ? writtenCurrency(plain(f.amount)) : null;
  const currency = f.currency ? plain(f.currency).toUpperCase() : written;
  // an amount that writes another currency than the page says ("₹1,299" beside CHF) is no price either can be sure of
  // and a code no runtime knows ("XYZ") is no currency a price can be kept in
  const amountMinor = f.amount && currency && isCurrency(currency) && (!written || written === currency) ? minorUnits(plain(f.amount), currency) : null;
  const pagePrice = amountMinor !== null && currency ? { currency, amountMinor } : null;
  return { link, name, priceMinor: pagePrice?.amountMinor ?? null, priceCurrency: pagePrice?.currency ?? null, pagePrice, picture: pictureUrl(f.picture, link) };
}

/** Where a currency is paid with, as shops name countries in their pages' other versions (hreflang "de-CH"). */
const PAID_IN: Record<string, readonly string[]> = {
  CHF: ['CH', 'LI'], GBP: ['GB', 'UK'], USD: ['US'], SEK: ['SE'], NOK: ['NO'], DKK: ['DK'], PLN: ['PL'], CZK: ['CZ'], HUF: ['HU'], RON: ['RO'],
  CAD: ['CA'], AUD: ['AU'], NZD: ['NZ'], JPY: ['JP'],
  EUR: ['DE', 'AT', 'FR', 'IT', 'ES', 'NL', 'BE', 'IE', 'PT', 'FI', 'LU', 'GR', 'SK', 'SI', 'EE', 'LV', 'LT', 'CY', 'MT', 'HR', 'BG'],
};
/** A host without its ending: a shop's .de and .ch are one shop. */
const shopName = (host: string) => host.replace(/^www\./, '').split('.').slice(0, -1).join('.');
/**
 * The same product's page for a country that pays in this currency, as the page itself names it (`<link rel="alternate"
 * hreflang="de-CH">`), in the page's language when it has it: on the same shop only, with the variant the link names.
 */
export function pageFor(html: string, link: string, currency: string): string | null {
  const places = PAID_IN[currency];
  if (!places) return null;
  const page = html.slice(0, 2 << 20);
  const lower = page.toLowerCase();
  const [root] = tagsOf(page, lower, 'html');
  const language = (root ? attrs(root.tag).lang ?? '' : '').slice(0, 2).toLowerCase();
  const found: { language: string; place: string; url: string }[] = [];
  let here: URL;
  try { here = new URL(link); } catch { return null; }
  for (const { tag } of tagsOf(page, lower, 'link')) {
    const a = attrs(tag);
    const m = /^([a-z]{2})-([a-z]{2})$/i.exec(a.hreflang ?? '');
    if (!m || !a.href || !places.includes(m[2]!.toUpperCase())) continue;
    let u: URL;
    try { u = new URL(plain(a.href), here); } catch { continue; }
    if (u.protocol !== 'https:' || shopName(u.hostname) !== shopName(here.hostname)) continue;
    for (const k of ['variant', 'sku', 'pid']) { const v = here.searchParams.get(k); if (v && !u.searchParams.has(k)) u.searchParams.set(k, v); }
    if (u.href !== here.href) found.push({ language: m[1]!.toLowerCase(), place: m[2]!.toUpperCase(), url: u.href });
  }
  const order = (f: (typeof found)[number]) => (f.language === language ? 0 : 100) + places.indexOf(f.place);
  return found.sort((a, b) => order(a) - order(b))[0]?.url ?? null;
}

/** Which pages this server reads: null when it reads none (no shops, or KEEPSAKE_EGRESS=off). */
export function shopRules(cfg: Pick<Config, 'egress' | 'shopHosts' | 'rpId'>): Rules | null {
  if (!cfg.egress || !cfg.shopHosts.length) return null;
  return { name: 'shop', hosts: cfg.shopHosts.includes(ANY_SHOP) ? { own: cfg.rpId } : cfg.shopHosts };
}

const textOf = (body: Buffer) => new TextDecoder('utf-8', { fatal: false }).decode(body);

/** Reads a shop's page for a wish. Every failure is one of two refusals, never the page's own words. */
export async function previewLink(egress: Egress, rules: Rules | null, link: string, householdCurrency: string | null): Promise<Preview> {
  if (!rules) throw new Refused(409, 'preview_off');
  let body: Buffer;
  try {
    // Galaxus and Digitec: their product search instead of the page they refuse, when both are places this server may ask.
    const g = galaxusLink(link);
    if (g && allowed(new URL(link), rules) && allowed(new URL('https://mcp.galaxus.ch/'), rules)) {
      const p = await askGalaxus(egress, g);
      if (!p) throw new EgressError('network', 'the shop\'s search does not have it');
      return proposal(link, p);
    }
    body = (await egress.request(link, rules, 'html')).body;
  } catch (e) {
    if (e instanceof EgressError && e.reason === 'not-allowed') {
      throw new Refused(409, Array.isArray(rules.hosts) ? 'preview_shop_list' : 'preview_public_https');
    }
    throw new Refused(409, 'preview_unreadable');
  }
  const html = textOf(body);
  const p = proposal(link, readPage(html, link));
  // A shop that answered in another money, and has a page for where this household pays: its price there, which the
  // shop set itself, wins (Keepsake never converts). One page more at most; when it cannot be read or has no price in
  // the household's currency, the first answer stands, in the page's own currency (ADR 0016).
  const local = householdCurrency && p.pagePrice && p.priceCurrency !== householdCurrency ? pageFor(html, link, householdCurrency) : null;
  if (!local) return p;
  try {
    const there = proposal(link, readPage(textOf((await egress.request(local, rules, 'html')).body), local));
    return there.priceCurrency !== householdCurrency ? p : { ...there, name: p.name ?? there.name, picture: p.picture ?? there.picture };
  } catch { return p; }
}
