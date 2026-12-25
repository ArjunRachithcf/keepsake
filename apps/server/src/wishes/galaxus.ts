// Galaxus and Digitec refuse every program that reads their pages, and offer a product search for assistants instead
// (mcp.galaxus.ch, open to all, no key). A link there names its product twice: in words and by its number. The words are
// searched, and only the result with that very number is taken: never a product that merely looks alike (ADR 0011).
import type { Egress, Rules } from '../net/egress';
import { VERSION } from '../version';

const SERVICE = 'https://mcp.galaxus.ch/';
/** Only the Swiss shops: the service answers with their products, in their francs. */
const SHOPS = new Set(['www.galaxus.ch', 'galaxus.ch', 'www.digitec.ch', 'digitec.ch']);
export const GALAXUS: Rules = Object.freeze({ name: 'galaxus', hosts: Object.freeze(['mcp.galaxus.ch']) });
const RESULTS = 10;

export interface GalaxusLink { id: number; words: string; language: string }

/** The product a Galaxus or Digitec link names ("/en/s5/product/lego-technic-crane-123456"); null for any other link. */
export function galaxusLink(link: string): GalaxusLink | null {
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  if (!SHOPS.has(u.hostname)) return null;
  const m = /^(?:\/(de|en|fr|it|nl))?(?:\/s\d{1,3})?\/product\/([^/]{1,400})-(\d{1,12})\/?$/.exec(u.pathname);
  if (!m) return null;
  let words: string;
  try { words = decodeURIComponent(m[2]!); } catch { return null; }
  words = words.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 200).trim();
  return words ? { id: Number(m[3]), words, language: m[1] ?? 'de' } : null;
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 500) : null);

/** The JSON-RPC result in an answer, sent as JSON or as one server-sent event. */
function resultOf(body: string): unknown {
  const line = body.trimStart().startsWith('{') ? body : body.split('\n').filter((l) => l.startsWith('data:')).at(-1)?.slice(5);
  if (!line) return null;
  try { const v: unknown = JSON.parse(line); return isObject(v) ? v.result : null; } catch { return null; }
}

/** The product numbered `id` in a search's answer: its name (with its brand) and price. Null when it is not there. */
export function productIn(body: string, id: number): { name: string | null; amount: string | null; currency: string | null; picture?: string } | null {
  const result = resultOf(body);
  const content = isObject(result) && Array.isArray(result.content) ? result.content[0] as unknown : null;
  if (!isObject(content) || typeof content.text !== 'string') return null;
  let found: unknown;
  try { found = JSON.parse(content.text); } catch { return null; }
  const products = isObject(found) && Array.isArray(found.products) ? found.products.slice(0, RESULTS) : [];
  const p = products.filter(isObject).find((x) => x.id === id);
  if (!p) return null;
  const name = text(p.name), brand = text(p.brand);
  const price = isObject(p.priceIfAvailable) ? p.priceIfAvailable : null;
  const amount = price && typeof price.amountInclusive === 'number' && Number.isFinite(price.amountInclusive) && price.amountInclusive > 0 ? price.amountInclusive.toFixed(2) : null;
  return {
    name: name && brand && !name.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${name}` : name,
    amount, currency: amount ? text(price!.currency) : null,
    picture: isObject(p.previewImage) ? text(p.previewImage.url) ?? undefined : undefined,
  };
}

/** Asks Galaxus's search for the link's product; null when it does not have it. Throws what the egress client throws. */
export async function askGalaxus(egress: Egress, l: GalaxusLink): Promise<ReturnType<typeof productIn>> {
  const post = (body: unknown, session?: string) => egress.request(SERVICE, GALAXUS, 'json', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(session ? { 'mcp-session-id': session } : {}) }, body: Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...(body as object) })),
  });
  const hello = await post({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Keepsake', version: VERSION } } });
  const session = hello.session;
  const answer = await post({ id: 2, method: 'tools/call', params: { name: 'search_products', arguments: { query: l.words, language: l.language, first: RESULTS, agentInfo: 'Keepsake, a self-hosted wish list (no language model)' } } }, session);
  return productIn(answer.body.toString('utf8'), l.id);
}
