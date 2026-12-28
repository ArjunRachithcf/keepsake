// "Add from a link" (ADR 0011): a shop's page read as text for a wish's name and price, only from the shops the server
// lists, through the egress client; nothing stored. Pages here are strings and stand-in clients: nothing leaves.
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import { EgressError, createEgress, type Egress } from '../src/net/egress';
import { minorUnits, pageFor, plain, proposal, readPage } from '../src/wishes/preview';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';
import { refusal } from '../src/errors';

describe('reading a page', () => {
  it('a schema.org Product in JSON-LD first: its name, price and currency', () => {
    const html = `<html><head><title>Shop | Kite</title><meta property="og:title" content="Not this">
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":["Product"],"name":"Dragon kite &amp; string","offers":[{"@type":"Offer","price":"34.90","priceCurrency":"CHF"}]}]}</script></head></html>`;
    expect(readPage(html)).toEqual({ name: 'Dragon kite &amp; string', amount: '34.90', currency: 'CHF' });
    expect(proposal('https://shop.test/k', readPage(html))).toEqual({ link: 'https://shop.test/k', name: 'Dragon kite & string', priceMinor: 3490, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 3490 } });
  });

  it('then Open Graph and product meta tags, then the title', () => {
    const og = `<meta content="A wool scarf" property="og:title"><meta property='product:price:amount' content="1'299.00"><meta property="product:price:currency" content="eur">`;
    expect(proposal('l', readPage(og))).toEqual({ link: 'l', name: 'A wool scarf', priceMinor: 129900, priceCurrency: 'EUR', pagePrice: { currency: 'EUR', amountMinor: 129900 } });
    expect(proposal('l', readPage('<title>\n  Hiking socks &#8211; 2 pairs\n</title>'))).toEqual({ link: 'l', name: 'Hiking socks – 2 pairs', priceMinor: null, priceCurrency: null, pagePrice: null });
    expect(proposal('l', readPage('<p>nothing here</p>'))).toEqual({ link: 'l', name: null, priceMinor: null, priceCurrency: null, pagePrice: null });
  });

  const ld = (...xs: unknown[]) => xs.map((x) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`).join('');
  const read = (html: string, link = '') => readPage(html, link);
  it('the type written as an address; a price in a specification, or in an offer of offers', () => {
    expect(read(ld({ '@type': 'http://schema.org/Product', name: 'Kite', offers: { price: 12, priceCurrency: 'CHF' } }))).toEqual({ name: 'Kite', amount: '12', currency: 'CHF' });
    expect(read(ld({ '@type': 'Product', name: 'Kite', offers: { '@type': 'Offer', priceCurrency: 'EUR', priceSpecification: [{ price: '9.50' }] } }))).toEqual({ name: 'Kite', amount: '9.50', currency: 'EUR' });
    expect(read(ld({ '@type': 'Product', name: 'Kite', offers: { '@type': 'AggregateOffer', offers: [{ price: '8', priceCurrency: 'EUR' }] } }))).toEqual({ name: 'Kite', amount: '8', currency: 'EUR' });
    // Another kind of thing first (the shop itself), then the product.
    expect(read(ld({ '@type': 'Organization', name: 'The shop' }, { '@type': 'Product', name: 'Kite' })).name).toBe('Kite');
  });
  it('the variant the link names: its name and price; an unknown one, the product\'s', () => {
    const group = ld({ '@type': 'ProductGroup', name: 'Azure set', hasVariant: [
      { '@type': 'Product', name: 'Azure set - 12 pieces', offers: { price: '79.00', priceCurrency: 'EUR', url: 'https://shop.test/products/set?variant=111111' } },
      { '@type': 'Product', name: 'Azure set - 24 pieces', '@id': '/products/set?variant=222222#variant', offers: { price: '129.00', priceCurrency: 'EUR' } }] });
    expect(read(group, 'https://shop.test/products/set?variant=222222')).toEqual({ name: 'Azure set - 24 pieces', amount: '129.00', currency: 'EUR' });
    expect(read(group, 'https://shop.test/products/set?variant=111111').amount).toBe('79.00');
    for (const l of ['https://shop.test/products/set', 'https://shop.test/products/set?variant=2222', 'https://shop.test/products/set?variant=%3Cb%3E']) expect(read(group, l), l).toEqual({ name: 'Azure set', amount: '79.00', currency: 'EUR' });
    const offers = ld({ '@type': 'Product', name: 'Set', offers: [{ price: '1', priceCurrency: 'EUR', sku: 'small' }, { price: '2', priceCurrency: 'EUR', sku: 'large' }] });
    expect(read(offers, 'https://shop.test/set?sku=large').amount).toBe('2');
  });
  it('what it costs now: not a crossed-out price, not a 0, a sale before the price it was', () => {
    const spec = (...x: unknown[]) => ld({ '@type': 'Product', name: 'Kite', offers: { '@type': 'Offer', priceSpecification: x } });
    expect(read(spec({ priceType: 'https://schema.org/ListPrice', price: '99', priceCurrency: 'CHF' }, { price: '79', priceCurrency: 'CHF' })).amount).toBe('79');
    expect(read(spec({ priceType: 'https://schema.org/ListPrice', price: '99', priceCurrency: 'CHF' })).amount).toBe('99');
    const meta = (k: string, v: string) => `<meta property="product:${k}" content="${v}">`;
    const price = meta('price:amount', '99') + meta('price:currency', 'CHF');
    expect(read(ld({ '@type': 'Product', name: 'Kite', offers: { price: '0', priceCurrency: 'EUR' } }) + price)).toEqual({ name: 'Kite', amount: '99', currency: 'CHF' });
    expect(read(price + meta('sale_price:amount', '79')).amount).toBe('79');
    // a sale with dates may be over
    expect(read(price + meta('sale_price:amount', '79') + meta('sale_price_dates', '2020-01-01/2020-02-01')).amount).toBe('99');
  });
  it('the product the page is about: never the price of another one beside it', () => {
    const kite = { '@type': 'Product', name: 'Kite', url: '/p/kite/', offers: { price: '34', priceCurrency: 'CHF' } };
    const rope = { '@type': 'Product', name: 'Rope', url: '/p/rope', offers: { price: '5', priceCurrency: 'CHF' } };
    const list = (...x: unknown[]) => ({ '@type': 'ItemList', itemListElement: x.map((item) => ({ '@type': 'ListItem', item })) });
    expect(read(ld(list(rope), kite))).toEqual({ name: 'Kite', amount: '34', currency: 'CHF' });
    expect(read(ld(rope, kite), 'https://shop.test/p/kite?from=mail').name).toBe('Kite');
    expect(read(ld({ '@type': 'Product', name: 'Kite' }, rope))).toEqual({ name: 'Kite', amount: null, currency: null });
    // written twice, once without its price
    expect(read(ld({ '@type': 'Product', name: 'Kite' }, kite)).amount).toBe('34');
    // a page of many products names none of them
    expect(read(`<title>All toys</title>${ld(list(rope, kite))}`)).toEqual({ name: 'All toys', amount: null, currency: null });
  });
  it('a price in the page\'s visible parts, when it says only one; line breaks inside a JSON-LD text', () => {
    const cur = '<meta itemprop="priceCurrency" content="CHF">';
    expect(read(`<title>Kite</title>${cur}<span class="p" itemprop="price" content="19.90">now 19.90</span>`)).toEqual({ name: 'Kite', amount: '19.90', currency: 'CHF' });
    expect(read(`<title>Kite</title>${cur}<b itemprop="price"> 19.90 </b><b itemprop="price">19.90</b>`).amount).toBe('19.90');
    expect(read(`<title>Kite</title>${cur}<b itemprop="price">19.90</b><b itemprop="price">5.00</b>`).amount).toBeNull();
    expect(read('<script type="application/ld+json">{"@type":"Product","name":"Kite","description":"a\nb","offers":{"price":"9","priceCurrency":"CHF"}}</script>')).toEqual({ name: 'Kite', amount: '9', currency: 'CHF' });
  });
  it('a currency said beside the price, or in it; "$" alone is many countries\'', () => {
    expect(read(ld({ '@type': 'Product', name: 'Kite', offers: { price: '9' } }) + '<meta property="og:price:currency" content="CHF">').currency).toBe('CHF');
    const minor = (amount: string) => proposal('l', { name: 'Kite', amount, currency: null }).pagePrice;
    expect([minor('CHF 25.–'), minor('25,50 €'), minor('$25'), minor('25'), minor('CHFX 25')]).toEqual([{ currency: 'CHF', amountMinor: 2500 }, { currency: 'EUR', amountMinor: 2550 }, null, null, null]);
    // Swiss and Indian ways of writing it (slice 1.1, contracts/amounts.json)
    expect([minor('Fr. 25.–'), minor('25.– CHF'), minor('₹1,29,900')]).toEqual([{ currency: 'CHF', amountMinor: 2500 }, { currency: 'CHF', amountMinor: 2500 }, { currency: 'INR', amountMinor: 12990000 }]);
  });
  it('an amount that writes another currency than its page names is no price', () => {
    const said = (amount: string, currency: string) => proposal('l', { name: 'Kite', amount, currency });
    expect(said('₹1,299', 'CHF')).toMatchObject({ priceMinor: null, pagePrice: null });
    expect(said('25 €', 'CHF')).toMatchObject({ priceMinor: null, pagePrice: null });
    expect(said('CHF 25.–', 'CHF')).toMatchObject({ priceMinor: 2500 });
    expect(said('25.–', 'CHF')).toMatchObject({ priceMinor: 2500 });
  });
  it('a page that keeps robots out names no wish; a product called so does', () => {
    for (const title of ['Just a moment...', 'Attention Required! | Cloudflare', 'Access Denied', 'Robot Check', '404 Not Found', 'Are you a human?']) expect(read(`<title>${title}</title>`).name, title).toBeNull();
    expect(read(ld({ '@type': 'Product', name: 'Just a moment (a novel)' })).name).toBe('Just a moment (a novel)');
    expect(read('<title>Please Mr. Postman, 7 inch</title>').name).toBe('Please Mr. Postman, 7 inch');
  });

  it('nothing in a page runs or carries through: control and format characters dropped, the name cut to 120', () => {
    expect(plain('A‮bidi​ kite\u0000\u0007 &lt;b&gt; &#x1F600; &#0; &#xD800;')).toBe('A bidi kite <b> 😀');
    const long = proposal('l', { name: 'x'.repeat(500), amount: null, currency: null });
    expect(long.name).toHaveLength(120);
    // A script's text is not a name; a broken JSON-LD is skipped.
    const html = '<script>document.title="pwned"</script><script type="application/ld+json">{nope</script><title>Real</title>';
    expect(readPage(html).name).toBe('Real');
  });

  it('a page made to be slow to read is not: no pattern runs over the page, tags are counted and bounded', () => {
    for (const html of ['<script'.repeat(150_000), `<script type="application/ld+json">${'['.repeat(90_000)}</script>`, '<meta '.repeat(170_000) + '>', `<meta content="${'"'.repeat(900_000)}`, '<title>'.repeat(140_000), 'itemprop '.repeat(200_000) + '>', '<' + ' itemprop=price'.repeat(130_000) + '>', '<b itemprop=price>'.repeat(110_000), `<${'a'.repeat(1 << 20)}`]) {
      const t = performance.now();
      readPage(html);
      expect(performance.now() - t, html.slice(0, 20)).toBeLessThan(500);
    }
    expect(readPage('<metadata content="x" property="og:title"><meta property="og:title" content="Yes">').name).toBe('Yes');
  });

  it('JSON-LD openers whose one close is far away: the close is looked for once, not once per opener (Gate routes L4)', () => {
    const html = '<script type="application/ld+json">'.repeat(2000) + ' '.repeat(900_000) + '</script>';
    const indexOf = String.prototype.indexOf;
    let looked = 0;
    String.prototype.indexOf = function (this: string, s: string, from?: number) { if (s === '</script') looked++; return indexOf.call(this, s, from); };
    try { readPage(html); } finally { String.prototype.indexOf = indexOf; }
    expect(looked).toBe(1);
  });

  it('a price made to be slow is not (PR #12 review, M1): a 99 KB amount of dashes in JSON-LD', () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"x","offers":{"price":"${'-'.repeat(99_000)}1","priceCurrency":"CHF"}}</script>`;
    const t = performance.now();
    expect(proposal('l', readPage(html)).priceMinor).toBeNull();
    expect(minorUnits(`${'-'.repeat(50_000)}1`, 'CHF')).toBeNull();
    expect(minorUnits('1'.repeat(41), 'CHF')).toBeNull();
    expect(performance.now() - t).toBeLessThan(100);
  });

  it('JSON-LD script tags without their end do not rescan the page (PR #12 review, L1)', () => {
    const html = '<script type="application/ld+json">{'.repeat(2000) + 'x'.repeat(900_000);
    const t = performance.now();
    readPage(html);
    expect(performance.now() - t).toBeLessThan(100);
  });

  it.each([
    ['34.90', 'CHF', 3490], ['34,90', 'EUR', 3490], ['1,234.50', 'USD', 123450], ['1.234,50', 'EUR', 123450], ["1'234.50", 'CHF', 123450],
    ['25.–', 'CHF', 2500], ['CHF 25.00', 'CHF', 2500], ['12', 'CHF', 1200], ['1,234', 'USD', 123400], ['1500', 'JPY', 1500],
    ['-5', 'CHF', null], ['abc', 'CHF', null], ['1e9', 'CHF', null], ['99999999999', 'CHF', null], ['', 'CHF', null],
  ])('%s %s → %s', (amount, currency, want) => expect(minorUnits(amount, currency)).toBe(want));

  it('a price keeps the page\'s own currency, whatever the household\'s (slice 3.1, ADR 0016); a code nobody knows is none', () => {
    const f = { name: 'Kite', amount: '20', currency: 'EUR' };
    // a household that keeps prices in francs is proposed the page's euros, never converted
    expect(proposal('l', f)).toMatchObject({ priceMinor: 2000, priceCurrency: 'EUR', pagePrice: { currency: 'EUR', amountMinor: 2000 } });
    expect(proposal('l', { ...f, amount: '1500', currency: 'JPY' })).toMatchObject({ priceMinor: 1500, priceCurrency: 'JPY' });
    expect(proposal('l', { ...f, amount: '₹1,299', currency: null })).toMatchObject({ priceMinor: 129900, priceCurrency: 'INR' });
    for (const currency of ['euro', 'XYZ', 'ABC']) expect(proposal('l', { ...f, currency }), currency).toMatchObject({ priceMinor: null, priceCurrency: null, pagePrice: null });
  });
});

describe('POST /api/link-preview', () => {
  let built: BuiltApp | undefined;
  afterEach(async () => { await built?.app.close(); built = undefined; });
  const start = async (env: NodeJS.ProcessEnv, egress: Egress) => {
    const db = household();
    db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
    built = await buildApp(standalone(env), db, { egress });
    const before = JSON.stringify(db.select().from(t.wish).all());
    const post = (url: unknown, who = 'p_robin') => built!.app.inject({ method: 'POST', url: '/api/link-preview', payload: { url }, headers: { origin: ORIGIN, cookie: sessionCookie(db, who) } });
    return { db, post, unchanged: () => expect(JSON.stringify(db.select().from(t.wish).all())).toBe(before) };
  };
  const SHOP = { KEEPSAKE_EGRESS: 'on', KEEPSAKE_SHOP_HOSTS: 'shop.test' };
  const asked: string[] = [];
  const pageOf = (html: string): Egress => ({ request: async (url, rules) => { asked.push(`${rules.name} ${url}`); return { status: 200, type: 'text/html', body: Buffer.from(html), url }; } });

  it('reads the page and proposes, storing nothing; the link kept is the one given', async () => {
    asked.length = 0;
    const { post, unchanged } = await start(SHOP, pageOf('<meta property="og:title" content="A dragon kite"><meta property="og:price:amount" content="34.90"><meta property="og:price:currency" content="CHF">'));
    const r = await post('https://shop.test/kite?ref=1');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ link: 'https://shop.test/kite?ref=1', name: 'A dragon kite', priceMinor: 3490, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 3490 }, picture: null });
    expect(asked).toEqual(['shop https://shop.test/kite?ref=1']);
    unchanged();
  });

  // As www.motelamiio.com writes it (2026-12-25): euros at the pasted address, francs at the shop's page for Switzerland.
  const alt = (lang: string, href: string) => `<link rel="alternate" hreflang="${lang}" href="${href}">`;
  const set = (price: string, currency: string, more = '') => `<html lang="de">${more}<script type="application/ld+json">${JSON.stringify({ '@context': 'http://schema.org/', '@id': '/products/set#product', '@type': 'Product', name: 'Azure set', offers: { '@type': 'Offer', price, priceCurrency: currency } })}</script>
    <script type="application/ld+json">{"@type":"Product","@id":"/products/set#product","color":"azur"}</script>`;
  const PASTED = 'https://shop.test/products/set?variant=46646558949689';
  const euros = set('479.00', 'EUR', alt('de', 'https://shop.test/products/set') + alt('en-CH', 'https://shop.test/en-ch/products/set') + alt('de-CH', 'https://shop.test/de-ch/products/set'));
  it('a shop that answers in another money is asked for its page where the household pays, once', async () => {
    const swiss = 'https://shop.test/de-ch/products/set?variant=46646558949689';
    const pages: Record<string, string> = { [PASTED]: euros, [swiss]: set('619.00', 'CHF') };
    const seen: string[] = [];
    const egress: Egress = { request: async (url) => { seen.push(url); if (!pages[url]) throw new EgressError('network', 'x'); return { status: 200, type: 'text/html', body: Buffer.from(pages[url]), url }; } };
    const { post, unchanged } = await start(SHOP, egress);
    expect((await post(PASTED)).json()).toEqual({ link: PASTED, name: 'Azure set', priceMinor: 61900, priceCurrency: 'CHF', pagePrice: { currency: 'CHF', amountMinor: 61900 }, picture: null });
    expect(seen).toEqual([PASTED, swiss]);
    // Its page there cannot be read, or says no francs either: the euros it said stand, proposed as euros (slice 3.1),
    // and nothing else is asked.
    for (const there of [undefined, set('479.00', 'EUR', alt('de-CH', 'https://shop.test/another'))]) {
      seen.length = 0;
      if (there) pages[swiss] = there; else delete pages[swiss];
      expect((await post(PASTED)).json()).toEqual({ link: PASTED, name: 'Azure set', priceMinor: 47900, priceCurrency: 'EUR', pagePrice: { currency: 'EUR', amountMinor: 47900 }, picture: null });
      expect(seen).toEqual([PASTED, swiss]);
    }
    unchanged();
  });
  it('the page for a country: the page\'s language first, the same shop only', () => {
    expect(pageFor(euros, PASTED, 'CHF')).toContain('/de-ch/');
    expect(pageFor(euros.replace('lang="de"', 'lang="en"'), PASTED, 'CHF')).toContain('/en-ch/');
    expect(pageFor(euros, PASTED, 'GBP')).toBeNull();
    expect(pageFor(alt('de-CH', 'https://www.shop.ch/set'), 'https://shop.de/set', 'CHF')).toBe('https://www.shop.ch/set');
    for (const bad of ['https://elsewhere.test/set', 'http://shop.test/set', 'https://192.168.1.1/', 'javascript:alert(1)', PASTED]) expect(pageFor(alt('de-CH', bad), PASTED, 'CHF'), bad).toBeNull();
  });

  it('turned off, or with egress off: nothing is fetched', async () => {
    asked.length = 0;
    for (const env of [{ KEEPSAKE_EGRESS: 'on', KEEPSAKE_SHOP_HOSTS: 'off' }, { KEEPSAKE_EGRESS: 'off', KEEPSAKE_SHOP_HOSTS: 'shop.test' }, { KEEPSAKE_EGRESS: 'off', KEEPSAKE_SHOP_HOSTS: '*' }]) {
      const { post } = await start(env, pageOf('<title>x</title>'));
      const r = await post('https://shop.test/kite');
      expect(r.statusCode).toBe(409);
      await built!.app.close();
      built = undefined;
    }
    expect(asked).toEqual([]);
  });

  it('any public shop by default; never a home name, an address or this Keepsake, which are not even looked up', async () => {
    const looked: string[] = [];
    const { post } = await start({ KEEPSAKE_EGRESS: 'on' }, createEgress({ resolve: async (h) => { looked.push(h); return [{ address: '192.168.1.1', family: 4 }]; }, test: { httpsPort: 1 } }));
    for (const u of ['https://nas.local/', 'https://router/', 'https://127.0.0.1/', 'https://169.254.169.254/latest/meta-data/', 'https://localhost/', 'http://shop.test/kite', 'https://shop.test:8443/']) {
      const r = await post(u);
      expect([r.statusCode, r.json()], u).toEqual([409, refusal('preview_public_https')]);
    }
    expect(looked).toEqual([]);
    // A public name that points home is looked up, and refused before any connection.
    expect((await post('https://sneaky.example/')).json()).toEqual(refusal('preview_unreadable'));
    expect(looked).toEqual(['sneaky.example']);
  });

  it('every failure is one of the fixed refusals, never the page\'s words', async () => {
    const { post } = await start(SHOP, { request: async () => { throw new EgressError('status', 'shop.test answered 500: <h1>secret stack trace</h1>', 500); } });
    const r = await post('https://shop.test/kite');
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual(refusal('preview_unreadable'));
    const notListed = await start(SHOP, { request: async () => { throw new EgressError('not-allowed', 'evil.test is not on the list'); } });
    expect((await notListed.post('https://evil.test/kite')).json()).toEqual(refusal('preview_shop_list'));
    expect((await notListed.post('http://shop.test/kite')).json()).toEqual(refusal('preview_public_https'));
    for (const bad of ['javascript:alert(1)', 'https://u:p@shop.test/', 'x'.repeat(3000), 42]) expect((await notListed.post(bad)).statusCode, String(bad)).toBe(400);
  });

  it('with the real client: a host not on the list is never resolved or connected to', async () => {
    const { post } = await start({ ...SHOP }, createEgress({
      resolve: async () => { throw new Error('must not resolve'); }, test: { httpsPort: 1 },
    }));
    expect((await post('https://169.254.169.254/latest/meta-data/')).statusCode).toBe(409);
    expect((await post('https://localhost/')).statusCode).toBe(409);
    expect((await post('https://shop.test.evil.example/')).statusCode).toBe(409);
  });

  it('one at a time and 30 an hour per person; guests and strangers get nothing', async () => {
    let release: () => void = () => {};
    const slow: Egress = { request: (url) => new Promise((ok) => { release = () => ok({ status: 200, type: 'text/html', body: Buffer.from('<title>x</title>'), url }); }) };
    const { post, db } = await start(SHOP, slow);
    const first = post('https://shop.test/a');
    await new Promise((ok) => setTimeout(ok, 20));
    expect((await post('https://shop.test/b')).json()).toEqual(refusal('preview_too_many'));
    release();
    expect((await first).statusCode).toBe(200);
    const anon = await built!.app.inject({ method: 'POST', url: '/api/link-preview', payload: { url: 'https://shop.test/a' }, headers: { origin: ORIGIN } });
    expect(anon.statusCode).toBe(401);
    await built!.app.close();
    built = await buildApp(standalone(SHOP), db, { egress: pageOf('<title>x</title>') });
    const cookie = sessionCookie(db, 'p_sam');
    const codes: number[] = [];
    for (let i = 0; i < 31; i++) codes.push((await built.app.inject({ method: 'POST', url: '/api/link-preview', payload: { url: 'https://shop.test/a' }, headers: { origin: ORIGIN, cookie } })).statusCode);
    expect(codes.filter((c) => c === 200)).toHaveLength(30);
    expect(codes.at(-1)).toBe(409);
  });
});
