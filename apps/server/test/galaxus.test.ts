// Galaxus and Digitec links (ADR 0011): asked of their product search, and only the product with the link's own number is
// taken. The answers here are strings and stand-in clients: nothing leaves.
import { describe, expect, it } from 'vitest';
import { EgressError, type Egress, type Rules } from '../src/net/egress';
import { galaxusLink, productIn } from '../src/wishes/galaxus';
import { previewLink } from '../src/wishes/preview';

const LINK = 'https://www.galaxus.ch/en/s5/product/lego-technic-crane-973-parts-65993537?utm_source=x';
const answer = (products: unknown, sse = true) => {
  const j = JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: JSON.stringify({ products }) }] } });
  return sse ? `event: message\ndata: ${j}\n\n` : j;
};
const crane = { id: 65993537, name: 'Technic Crane', brand: 'LEGO', priceIfAvailable: { amountInclusive: 58.9, currency: 'CHF' } };

describe('the product a link names', () => {
  it('its words, its number and its language', () => {
    expect(galaxusLink(LINK)).toEqual({ id: 65993537, words: 'lego technic crane 973 parts', language: 'en' });
    expect(galaxusLink('https://www.digitec.ch/de/s1/product/k%C3%BChler-x-42')).toEqual({ id: 42, words: 'kühler x', language: 'de' });
    expect(galaxusLink('https://galaxus.ch/product/kite-7')).toEqual({ id: 7, words: 'kite', language: 'de' });
  });
  it('no other link, no look-alike host, and no product without words', () => {
    for (const l of ['https://www.galaxus.ch/', 'https://www.galaxus.ch/en/product/65993537', 'https://www.galaxus.ch/en/s5/producttype/kites-7', 'https://www.galaxus.ch.evil.test/product/kite-7', 'https://www.galaxus.de/de/product/kite-7', 'https://shop.test/product/kite-7', 'https://www.galaxus.ch/product/%E0%A4%A-7', 'no link']) expect(galaxusLink(l), l).toBeNull();
  });
});

describe('the search\'s answer', () => {
  it('only the very product, with its brand and price', () => {
    const other = { ...crane, id: 1, name: 'Looks just like it' };
    for (const sse of [true, false]) expect(productIn(answer([other, crane], sse), crane.id)).toEqual({ name: 'LEGO Technic Crane', amount: '58.90', currency: 'CHF' });
    expect(productIn(answer([other]), crane.id)).toBeNull();
    expect(productIn(answer([{ ...crane, id: '65993537' }]), crane.id)).toBeNull();
  });
  it('a brand said once; no price is no price', () => {
    expect(productIn(answer([{ ...crane, name: 'Lego Crane', priceIfAvailable: null }]), crane.id)).toEqual({ name: 'Lego Crane', amount: null, currency: null });
    for (const amountInclusive of ['5', -1, 0, null]) expect(productIn(answer([{ ...crane, priceIfAvailable: { amountInclusive, currency: 'CHF' } }]), crane.id)?.amount).toBeNull();
  });
  it('anything else is nothing', () => {
    for (const b of ['', 'data: {', '{"error":{}}', 'data: []', answer('x'), answer([null, 3]), '{"result":{"content":[{"text":"nope"}]}}', '{"result":{"content":[]}}']) expect(productIn(b, 1), b).toBeNull();
  });
});

describe('a pasted link', () => {
  const run = (rules: Rules, body = answer([crane])) => {
    const calls: { url: string; rules: string; want: string; session?: string; body: { method: string; params: { arguments?: unknown } } | null }[] = [];
    const egress: Egress = { request: async (url, r, want, req) => {
      calls.push({ url, rules: r.name, want, session: req?.headers?.['mcp-session-id'], body: req?.body ? JSON.parse(req.body.toString()) : null });
      if (want === 'html') throw new EgressError('status', 'refused', 403);
      return { status: 200, type: 'text/event-stream', url, session: 's-1', body: Buffer.from(calls.length === 1 ? 'data: {}' : body) };
    } };
    return { calls, done: previewLink(egress, rules, LINK, 'CHF') };
  };
  const ANY: Rules = { name: 'shop', hosts: { own: 'keepsake.home.test' } };

  it('is asked of the search, in the session it gave, never of the page', async () => {
    const { calls, done } = run(ANY);
    expect(await done).toEqual({ link: LINK, name: 'LEGO Technic Crane', priceMinor: 5890, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 5890 } });
    expect(calls.map((c) => [c.url, c.rules, c.want, c.session, c.body?.method])).toEqual([
      ['https://mcp.galaxus.ch/', 'galaxus', 'json', undefined, 'initialize'], ['https://mcp.galaxus.ch/', 'galaxus', 'json', 's-1', 'tools/call']]);
    expect(calls[1]!.body!.params.arguments).toMatchObject({ query: 'lego technic crane 973 parts', language: 'en' });
  });
  it('that the search does not have is refused like any page that cannot be read', async () => {
    await expect(run(ANY, answer([])).done).rejects.toThrow('the page could not be read: type the wish instead');
  });
  it('asks the search only where both hosts are listed', async () => {
    const one = run({ name: 'shop', hosts: ['www.galaxus.ch'] });
    await expect(one.done).rejects.toThrow('could not be read');
    expect(one.calls.map((c) => c.want)).toEqual(['html']);
    const both = run({ name: 'shop', hosts: ['www.galaxus.ch', 'mcp.galaxus.ch'] });
    expect((await both.done).name).toBe('LEGO Technic Crane');
    const none = run({ name: 'shop', hosts: ['mcp.galaxus.ch'] });
    await expect(none.done).rejects.toThrow();
    expect(none.calls.some((c) => c.want === 'json')).toBe(false);
  });
});
