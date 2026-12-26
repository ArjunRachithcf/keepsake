// What a pasted link says before anyone opens it: the link itself, found in what was pasted (a phone's Share often puts
// words round it), and the name most shops write into its address. Nothing here leaves the device.

/** The first http(s) link in what someone typed or pasted, without the punctuation after it; null when there is none. */
export function linkIn(text: string): string | null {
  const m = /https?:\/\/[^\s<>"']+/i.exec(text);
  if (!m) return null;
  const link = m[0].replace(/[.,;:!?)\]]+$/, '');
  try { return new URL(link).hostname.includes('.') ? link : null; } catch { return null; }
}

/** Litres and kilos, which a shop's address may write with their decimals as a word of their own ("1-18-l"). */
const MEASURE = /^(l|kg)$/i;
const NOT_A_NAME = /^(products?|produkte?|item|items|p|dp|gp|shop|store|collections?|category|de|en|fr|it|index|home)$/i;

/**
 * "…/products/cordoama-azur-24-teiliges-set?variant=1" → "Cordoama azur 24 teiliges set": the last part of the path
 * written as words, without its number at either end and its ending. Null when it says nothing (an id, one short word).
 */
export function nameInLink(link: string): string | null {
  let path: string;
  try { path = new URL(link).pathname; } catch { return null; }
  for (const raw of path.split('/').filter(Boolean).reverse()) {
    let s: string;
    try { s = decodeURIComponent(raw); } catch { continue; }
    if (s.includes('=')) continue;   // tracking ("ref=sr_1_1"), never a name
    const words = s.replace(/\.(html?|php|aspx?)$/i, '').split(/[-_+\s]+/).filter(Boolean);
    // shops put the article's number first or last: five digits or more are never a name
    while (words.length && /^[a-z]{0,2}\d{5,}$/i.test(words[0]!)) words.shift();
    // ("305021-002": the number's own second part goes with it)
    if (/^\d{1,4}$/.test(words.at(-1) ?? '') && /^\d{5,}$/.test(words.at(-2) ?? '')) words.pop();
    while (words.length && /^[a-z]{0,2}\d{5,}$/i.test(words.at(-1)!)) words.pop();
    if (words.length < 2 || words.every((w) => /\d/.test(w) || NOT_A_NAME.test(w))) continue;
    // "thermos-1-18-l": an address has no decimal point, so a measure loses it; it is put back ("1.18 l"). Only one
    // digit before it and no 0 at the end of two after it: "24-33-cl", "2-10-kg" and "10-12-l" are packs and sets.
    for (let i = words.length - 3; i >= 0; i--) {
      if (/^\d$/.test(words[i]!) && /^(\d|\d[1-9])$/.test(words[i + 1]!) && MEASURE.test(words[i + 2]!)) words.splice(i, 2, `${words[i]}.${words[i + 1]}`);
    }
    // eslint-disable-next-line no-control-regex
    const name = words.join(' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').slice(0, 120).trim();
    if (name) return name.charAt(0).toUpperCase() + name.slice(1);
  }
  return null;
}
