// Pictures on wishes (ADR 0013): what is stored of one, who sees and changes it, a kid's own, and a shop's on its way.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { EgressError } from '../src/net/egress';
import { cleanJpeg, shopPictures } from '../src/wishes/pictures';
import { pictureUrl, readPage } from '../src/wishes/preview';
import { asImage, fakeWebAuthn, GUEST_TOKEN, household, jpeg, ORIGIN, sessionCookie, standalone, withM4, withDraws } from './helpers';

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('a picture')]);
let built: BuiltApp;
let db: Db;
let asked: string[];
let shop: { page: string; picture: Buffer | EgressError };
beforeEach(async () => {
  db = withM4(withDraws(household()));
  asked = [];
  shop = { page: '<meta property="og:title" content="A kite"><meta property="og:image" content="http://cdn.shop.example/kite.png">', picture: PNG };
  built = await buildApp(standalone({ KEEPSAKE_EGRESS: 'on', KEEPSAKE_SHOP_HOSTS: '*' }), db, { webauthn: fakeWebAuthn(), egress: { request: async (url, _rules, want) => {
    asked.push(`${want} ${url}`);
    if (want === 'html') return { status: 200, type: 'text/html', body: Buffer.from(shop.page), url };
    if (shop.picture instanceof EgressError) throw shop.picture;
    return { status: 200, type: 'image/png', body: shop.picture, url };
  } } });
});
afterEach(() => built.app.close());
const send = async (who: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const r = await built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, `p_${who}`), origin: ORIGIN } });
  return { status: r.statusCode, body: r.body ? r.json() : null, text: r.body };
};
const put = (who: string, wish: string, b = jpeg(), ticket?: string) => send(who, 'PUT', `/wishes/${wish}/picture`, { image: asImage(b), ...(ticket ? { ticket } : {}) });
const read = async (who: string) => (await send(who, 'POST', '/link-preview', { url: 'https://shop.example/kite' })).body.picture as string;

describe('what is kept of a picture', () => {
  const part = (kind: number, text: string) => { const h = Buffer.from([0xff, kind, 0, 0]); h.writeUInt16BE(text.length + 2, 2); return Buffer.concat([h, Buffer.from(text)]); };
  it('where a photo was taken, comments and whatever follows its end are gone; the picture stays', () => {
    const plain = jpeg();
    expect(cleanJpeg(plain)).toEqual(plain);
    const full = jpeg({ extra: Buffer.concat([part(0xe1, 'Exif GPS 47.37 8.54'), part(0xed, 'Photoshop'), part(0xfe, 'a comment')]), after: '<script>' });
    expect(cleanJpeg(full)).toEqual(plain);
  });
  it('anything else is refused', () => {
    for (const [why, b] of [['no JPEG', PNG], ['empty', Buffer.alloc(0)], ['cut off', jpeg().subarray(0, -2)], ['too wide', jpeg({ w: 1025 })], ['no height', jpeg({ h: 0 })], ['too large', jpeg({ fill: 100_000 })],
      ['a length past its end', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1])], ['a length of nothing', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9])], ['no frame', Buffer.from([0xff, 0xd8, 0xff, 0xd9])]] as const) expect(cleanJpeg(b), why).toBeNull();
  });
  it('is refused by the API as well, whatever it calls itself', async () => {
    for (const image of [asImage(PNG), 'data:image/svg+xml;base64,PHN2Zz4=', 'https://shop.example/a.jpg', 'data:image/jpeg;base64,"><script>', '']) expect((await send('alex', 'PUT', '/wishes/w_alex_tent/picture', { image })).status, image).toBe(400);
    expect((await put('alex', 'w_alex_tent', jpeg({ fill: 200_000 }))).status).toBe(413);
  });
});

describe('who sees and changes it', () => {
  it('whoever sees the wish sees its picture; it goes with the wish', async () => {
    const r = await put('alex', 'w_alex_tent');
    expect([r.status, typeof r.body.picture]).toEqual([200, 'string']);
    expect((await send('robin', 'GET', '/wishes/w_alex_tent/picture')).body).toEqual({ image: asImage(jpeg()) });
    const again = await put('alex', 'w_alex_tent', jpeg({ w: 300 }));
    expect(again.body.picture).not.toBe(r.body.picture);
    expect((await send('alex', 'DELETE', '/wishes/w_alex_tent/picture')).status).toBe(204);
    expect((await send('robin', 'GET', '/wishes/w_alex_tent/picture')).status).toBe(404);
    await put('alex', 'w_alex_tent');
    await send('alex', 'DELETE', '/wishes/w_alex_tent');
    expect(db.select().from(t.wishPicture).where(eq(t.wishPicture.wishId, 'w_alex_tent')).all()).toEqual([]);
  });
  it('nobody else changes it, and a wish one may not see has none', async () => {
    expect((await put('robin', 'w_alex_tent')).status).toBe(403);
    expect((await send('robin', 'DELETE', '/wishes/w_alex_tent/picture')).status).toBe(403);
    // Leo's kite waits for a parent: only they and Leo see it.
    db.insert(t.wishPicture).values({ wishId: 'w_leo_kite', jpeg: jpeg() }).run();
    expect((await send('robin', 'GET', '/wishes/w_leo_kite/picture')).body).toEqual((await send('robin', 'GET', '/wishes/nothing/picture')).body);
  });
  it('a guest sees those their link reaches, no others', async () => {
    const cookie = `__Host-keepsake_guest=${startGuestSession(db, GUEST_TOKEN, '2026-11-26').device}`;
    const get = (id: string) => built.app.inject({ url: `/api/guest/wishes/${id}/picture`, headers: { cookie, 'x-keepsake-link': 'l_sam' } });
    expect((await get('w_sam_book')).statusCode).toBe(200);
    expect((await get('w_alex_tent')).statusCode).toBe(404);
  });
});

describe('a kid’s own photos', () => {
  it('only when a parent lets them; each goes back to the parent; the shop’s come either way', async () => {
    const mine = (await send('mia', 'POST', '/wishes', { personId: 'p_mia', name: 'A kite', celebrationId: null })).body.id as string;
    expect((await send('sam', 'POST', `/wishes/${mine}/approve`)).status).toBe(200);
    expect(await put('mia', mine)).toMatchObject({ status: 403, body: { error: 'a parent decides whether you add photos of your own' } });
    expect((await put('sam', mine)).body.state).toBe('listed');
    const ticket = await read('mia');
    expect((await put('mia', mine, jpeg(), ticket)).status).toBe(403); // not fetched
    await send('mia', 'POST', '/link-preview/picture', { ticket });
    expect((await put('mia', mine, jpeg(), ticket)).body.state).toBe('awaiting_parent');

    expect((await send('mia', 'PUT', '/people/p_mia/own-photos', { allowed: true })).status).toBe(403);
    expect((await send('robin', 'PUT', '/people/p_mia/own-photos', { allowed: true })).status).toBe(403);
    expect((await send('sam', 'PUT', '/people/p_mia/own-photos', { allowed: true })).body).toMatchObject({ ownPhotos: true, letsPhotos: true });
    await send('sam', 'POST', `/wishes/${mine}/approve`);
    expect((await put('mia', mine)).body.state).toBe('awaiting_parent');
    await send('sam', 'PUT', '/people/p_mia/own-photos', { allowed: false });
    expect((await put('mia', mine)).status).toBe(403);
  });
});

describe('the shop’s picture', () => {
  it('comes by a ticket: never an address, only to whoever read the page, once', async () => {
    const r = await send('alex', 'POST', '/link-preview', { url: 'https://shop.example/kite' });
    expect(r.text).not.toContain('cdn.shop.example');
    const ticket = r.body.picture as string;
    const get = (who: string, x = ticket) => send(who, 'POST', '/link-preview/picture', { ticket: x });
    expect((await get('robin')).status).toBe(409);
    expect((await get('alex')).body).toEqual({ image: `data:image/png;base64,${PNG.toString('base64')}` });
    expect((await get('alex')).status).toBe(409);
    expect((await get('alex', 'https://shop.example/x.png')).status).toBe(409);
    expect(asked).toEqual(['html https://shop.example/kite', 'image https://cdn.shop.example/kite.png']);
  });
  it('what is no picture, or does not come, is one refusal', async () => {
    for (const p of [Buffer.from('<svg onload="x()">'), new EgressError('status', 'cdn answered 403', 403), new EgressError('size', 'too large')]) {
      shop.picture = p;
      expect(await send('alex', 'POST', '/link-preview/picture', { ticket: await read('alex') })).toMatchObject({ status: 409, body: { error: 'the picture could not be read' } });
    }
  });
  it('a ticket lasts ten minutes, and few are kept', () => {
    const s = shopPictures();
    const a = s.issue('p', 'https://a.example/1', 0);
    expect(s.take('p', a, 11 * 60_000)).toBeNull();
    const b = s.issue('p', 'https://a.example/2', 0);
    for (let i = 0; i < 600; i++) s.issue('p', 'https://a.example/x', 0);
    expect(s.take('p', b, 1)).toBeNull();
  });
  it('is the product’s, the variant’s first, else the page’s; https, whole', () => {
    const ld = (p: object) => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Kite', ...p })}</script><meta property="og:image" content="/og.jpg">`;
    expect(readPage(ld({ image: ['//cdn.example/a.jpg', 'b.jpg'] })).picture).toBe('//cdn.example/a.jpg');
    expect(readPage(ld({ image: { '@type': 'ImageObject', contentUrl: 'c.jpg' } })).picture).toBe('c.jpg');
    expect(readPage(ld({ image: 'a.jpg', hasVariant: [{ '@type': 'Product', sku: '222', image: 'red.jpg' }] }), 'https://s.example/k?variant=222').picture).toBe('red.jpg');
    expect(readPage(ld({})).picture).toBe('/og.jpg');
    expect(pictureUrl('//cdn.example/a.jpg?a=1&amp;b=2', 'https://s.example/k')).toBe('https://cdn.example/a.jpg?a=1&b=2');
    expect(pictureUrl('/og.jpg', 'https://s.example/k/1')).toBe('https://s.example/og.jpg');
    for (const v of ['data:image/png;base64,AA', 'javascript:alert(1)', 'file:///etc/passwd', undefined, '']) expect(pictureUrl(v, 'https://s.example/k')).toBeUndefined();
  });
});
