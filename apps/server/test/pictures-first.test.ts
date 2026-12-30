// Pictures first (slice 5.7): "Show {kid} their list", built as the kid sees it and carrying pictures and names only, for
// their keepers alone; and a thank-you's one photo or drawing, kept as a wish's picture is, read by whoever reads the
// thank-you and changed by whoever may write it.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { refreshRevealed } from '../src/gifts/gifts';
import { today } from '../src/celebrations/dates';
import { asImage, fakeWebAuthn, household, jpeg, ORIGIN, sessionCookie, standalone, withM4 } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
let built: BuiltApp;
let db: Db;
beforeEach(async () => {
  db = withM4(household());
  built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
});
afterEach(() => built.app.close());
const send = async (who: string, method: 'GET' | 'PUT' | 'DELETE', url: string, payload?: object) => {
  const r = await built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, `p_${who}`), origin: ORIGIN } });
  return { status: r.statusCode, body: r.body ? r.json() : null, text: r.body };
};

describe('"Show {kid} their list"', () => {
  it('is the kid\'s list as they see it: what is on it and what waits for a yes, in their order, pictures and names only', async () => {
    // A gift on the bike, with a price and a note: none of it is in the answer, nor who gives it.
    db.update(t.wish).set({ priceMinor: 24900, priceCurrency: 'CHF', note: 'The 20-inch one', link: 'https://shop.example/bike', pictureId: 'pic_bike' }).where(eq(t.wish.id, 'w_mia_bike')).run();
    db.insert(t.wishPicture).values({ wishId: 'w_mia_bike', jpeg: jpeg() }).run();
    db.insert(t.claim).values({ id: 'cl_bike', wishId: 'w_mia_bike', giverId: 'p_robin', quantity: 1, state: 'bought', createdAt: NOW, updatedAt: NOW }).run();
    // Something Robin brings her off the list (slice 5.5): never hers to see before the day, so never here.
    db.insert(t.wish).values({ id: 'w_mia_off', personId: 'p_mia', name: 'A secret puzzle', state: 'offlist', position: 7, addedBy: 'p_robin', createdAt: NOW, updatedAt: NOW }).run();
    const r = await send('sam', 'GET', '/people/p_mia/show');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      person: { id: 'p_mia', name: 'Mia' },
      wishes: [
        { id: 'w_mia_bike', name: 'A red bike', picture: 'pic_bike', mostWanted: false, waiting: false },
        { id: 'w_mia_slime', name: 'Glitter slime kit', picture: null, mostWanted: false, waiting: true },
      ],
    });
    for (const word of ['Robin', '24900', '249', 'CHF', '20-inch', 'shop.example', 'gift', 'price', 'note', 'giver', 'claim', 'A paint set', 'A secret puzzle']) expect(r.text, word).not.toContain(word);
    // The same wishes, in the same order, as Mia's own list.
    const mine = (await send('mia', 'GET', '/home')).body.wishes.filter((w: { state: string }) => w.state === 'listed' || w.state === 'awaiting_parent').map((w: { id: string }) => w.id);
    expect(r.body.wishes.map((w: { id: string }) => w.id)).toEqual(mine);
    // its picture comes as any wish's, to whoever sees the wish
    expect((await send('sam', 'GET', '/wishes/w_mia_bike/picture')).body).toEqual({ image: asImage(jpeg()) });
  });

  it('is for the kid\'s keepers only: their parents, the admins while none is set', async () => {
    expect((await send('sam', 'GET', '/people/p_mia/show')).status).toBe(200);
    // Mia has a parent: the admin is not one of her keepers; Leo has none, so the admins keep him.
    expect((await send('alex', 'GET', '/people/p_mia/show')).status).toBe(403);
    expect((await send('alex', 'GET', '/people/p_leo/show')).status).toBe(200);
    for (const [who, whom] of [['robin', 'p_mia'], ['mia', 'p_mia'], ['leo', 'p_mia'], ['sam', 'p_leo'], ['sam', 'p_robin'], ['alex', 'p_alex']] as const) {
      const r = await send(who, 'GET', `/people/${whom}/show`);
      expect([who, whom, r.status, r.body.code]).toEqual([who, whom, 403, 'show_keepers']);
    }
    // Nobody: the 404 of a person who is not there.
    const none = await send('sam', 'GET', '/people/p_nobody/show');
    expect([none.status, none.body.code]).toEqual([404, 'no_such_person']);
  });
});

describe('a thank-you\'s photo or drawing', () => {
  const THANKS = { text: 'Thank you, I use it every morning' };
  /** An any-time wish of Mia's, given last Christmas by Robin: she has it. */
  const miaHasOne = () => {
    db.insert(t.wish).values({ id: 'w_mia_gift', personId: 'p_mia', name: 'A paint box', state: 'listed', position: 8, addedBy: 'p_mia', createdAt: NOW, updatedAt: NOW }).run();
    db.insert(t.claim).values({ id: 'cl_mia_gift', wishId: 'w_mia_gift', giverId: 'p_robin', quantity: 1, state: 'given', givenOn: '2025-12-24', createdAt: NOW, updatedAt: NOW }).run();
    refreshRevealed(db, today('UTC'), 'UTC');
  };

  it('comes with the words, or after them; whoever reads the thank-you sees it, nobody else', async () => {
    const r = await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', { ...THANKS, image: asImage(jpeg()) });
    expect(r.status).toBe(200);
    const first = r.body.sent.picture as string;
    expect(typeof first).toBe('string');
    expect((await send('alex', 'GET', '/wishes/w_alex_mug/thanks/picture')).body).toEqual({ image: asImage(jpeg()) });
    // Sam gave the mug: the thank-you and its picture are his to read.
    const sam = (await send('sam', 'GET', '/home')).body.thanked;
    expect(sam).toMatchObject([{ wish: { id: 'w_alex_mug' }, picture: first }]);
    expect((await send('sam', 'GET', '/wishes/w_alex_mug/thanks/picture')).status).toBe(200);
    // Robin gave nothing: the 404 of a wish with no picture, as for one that does not exist.
    const robin = await send('robin', 'GET', '/wishes/w_alex_mug/thanks/picture');
    expect([robin.status, robin.text]).toEqual([404, (await send('robin', 'GET', '/wishes/nothing/thanks/picture')).text]);
    // Another picture is another name; taken off, it is gone for everyone and the thank-you reads as one without.
    const again = await send('alex', 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg({ w: 300 })) });
    expect(again.status).toBe(200);
    expect(again.body.sent.picture).not.toBe(first);
    expect((await send('sam', 'GET', '/wishes/w_alex_mug/thanks/picture')).body).toEqual({ image: asImage(jpeg({ w: 300 })) });
    expect((await send('alex', 'DELETE', '/wishes/w_alex_mug/thanks/picture')).status).toBe(204);
    expect((await send('sam', 'GET', '/wishes/w_alex_mug/thanks/picture')).status).toBe(404);
    expect((await send('alex', 'GET', '/home')).body.thanks.find((x: { wish: { id: string } }) => x.wish.id === 'w_alex_mug').sent).not.toHaveProperty('picture');
    expect((await send('sam', 'GET', '/home')).body.thanked[0]).not.toHaveProperty('picture');
    // and once more, after the words
    expect((await send('alex', 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg()) })).status).toBe(200);
    expect((await send('sam', 'GET', '/wishes/w_alex_mug/thanks/picture')).status).toBe(200);
  });

  it('a thank-you without one reads as before; a picture that is no small JPEG writes nothing', async () => {
    for (const image of ['data:image/png;base64,iVBORw0KGgo=', 'https://shop.example/a.jpg', '', 'data:image/jpeg;base64,"><script>']) {
      const r = await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', { ...THANKS, image });
      expect([image, r.status, r.body.code]).toEqual([image, 400, 'image_jpeg']);
    }
    expect((await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', { ...THANKS, image: 7 })).status).toBe(400);
    expect(db.select().from(t.thankYou).all()).toEqual([]);
    const r = await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', THANKS);
    expect(r.status).toBe(200);
    expect(r.body.sent).toEqual({ text: THANKS.text, on: today('UTC'), by: { id: 'p_alex', name: 'Alex' } });
    expect((await send('alex', 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg()), ticket: 'x' })).status).toBe(400);
    expect((await send('alex', 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg({ fill: 200_000 })) })).status).toBe(413);
    expect(db.select().from(t.thankYouPicture).all()).toEqual([]);
  });

  it('only whoever may write the thank-you changes it, once it is written; before, the same 404 as for nothing', async () => {
    const before = await send('alex', 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg()) });
    expect([before.status, before.text]).toEqual([404, (await send('alex', 'PUT', '/wishes/nothing/thanks/picture', { image: asImage(jpeg()) })).text]);
    expect((await send('alex', 'DELETE', '/wishes/w_alex_mug/thanks/picture')).status).toBe(404);
    // A gift nobody has yet: the same 404, picture or not, so nothing says whether it was given.
    const unrevealed = await send('alex', 'PUT', '/wishes/w_alex_tent/thanks', { ...THANKS, image: asImage(jpeg()) });
    expect([unrevealed.status, unrevealed.body.code]).toEqual([404, 'no_such_wish']);
    await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', THANKS);
    for (const who of ['sam', 'robin', 'mia']) {
      expect((await send(who, 'PUT', '/wishes/w_alex_mug/thanks/picture', { image: asImage(jpeg()) })).status, who).toBe(404);
      expect((await send(who, 'DELETE', '/wishes/w_alex_mug/thanks/picture')).status, who).toBe(404);
    }
  });

  it('a kid adds one when a parent lets them add photos; their parent may add one for them', async () => {
    miaHasOne();
    const kid = await send('mia', 'PUT', '/wishes/w_mia_gift/thanks', { ...THANKS, image: asImage(jpeg()) });
    expect([kid.status, kid.body.code]).toEqual([403, 'own_photos_parent']);
    expect(db.select().from(t.thankYou).all()).toEqual([]);
    expect((await send('mia', 'PUT', '/wishes/w_mia_gift/thanks', THANKS)).status).toBe(200);
    expect((await send('mia', 'PUT', '/wishes/w_mia_gift/thanks/picture', { image: asImage(jpeg()) })).status).toBe(403);
    // Sam, her parent, helps: the drawing is on her thank-you, for her and for Robin, who gave it.
    expect((await send('sam', 'PUT', '/wishes/w_mia_gift/thanks/picture', { image: asImage(jpeg()) })).status).toBe(200);
    for (const who of ['mia', 'sam', 'robin']) expect((await send(who, 'GET', '/wishes/w_mia_gift/thanks/picture')).status, who).toBe(200);
    expect((await send('alex', 'GET', '/wishes/w_mia_gift/thanks/picture')).status).toBe(404);
    // With leave, after the words, still not hers to change or take off (5.7 review, findings 1 and 3): Sam's stays.
    expect((await send('sam', 'PUT', '/people/p_mia/own-photos', { allowed: true })).status).toBeLessThan(300);
    const later = await send('mia', 'PUT', '/wishes/w_mia_gift/thanks/picture', { image: asImage(jpeg({ w: 200 })) });
    expect([later.status, later.body.code]).toEqual([403, 'thanks_picture_parent']);
    const off = await send('mia', 'DELETE', '/wishes/w_mia_gift/thanks/picture');
    expect([off.status, off.body.code]).toEqual([403, 'thanks_picture_parent']);
    expect((await send('robin', 'GET', '/wishes/w_mia_gift/thanks/picture')).body).toEqual({ image: asImage(jpeg()) });
    expect((await send('sam', 'DELETE', '/wishes/w_mia_gift/thanks/picture')).status).toBe(204);
  });

  it('a kid with leave sends one with the words, and their parents are told of that thank-you once; after it, nothing a kid does reaches the givers untold (5.7 review)', async () => {
    miaHasOne();
    expect((await send('sam', 'PUT', '/people/p_mia/own-photos', { allowed: true })).status).toBeLessThan(300);
    const kidActs = () => db.select({ action: t.audit.action, subjectId: t.audit.subjectId }).from(t.audit).where(eq(t.audit.actorId, 'p_mia')).all();
    const r = await send('mia', 'PUT', '/wishes/w_mia_gift/thanks', { ...THANKS, image: asImage(jpeg()) });
    expect(r.status).toBe(200);
    const thankYouId = db.select().from(t.thankYou).get()!.id;
    expect(kidActs()).toEqual([{ action: 'kid_thanked', subjectId: thankYouId }]);
    expect(db.select({ kind: t.pendingNotice.kind }).from(t.pendingNotice).all().filter((x) => x.kind === 'kid_did')).toHaveLength(1);
    // Neither another picture nor none: the one her parents were told of is the one Robin reads.
    for (const [method, body] of [['PUT', { image: asImage(jpeg({ w: 300 })) }], ['DELETE', undefined]] as const) {
      const x = await send('mia', method, '/wishes/w_mia_gift/thanks/picture', body);
      expect([method, x.status, x.body.code]).toEqual([method, 403, 'thanks_picture_parent']);
    }
    expect((await send('robin', 'GET', '/wishes/w_mia_gift/thanks/picture')).body).toEqual({ image: asImage(jpeg()) });
    expect(kidActs()).toEqual([{ action: 'kid_thanked', subjectId: thankYouId }]);
  });

  it('goes with its thank-you', async () => {
    await send('alex', 'PUT', '/wishes/w_alex_mug/thanks', { ...THANKS, image: asImage(jpeg()) });
    expect(db.select().from(t.thankYouPicture).all()).toHaveLength(1);
    db.delete(t.thankYou).run();
    expect(db.select().from(t.thankYouPicture).all()).toEqual([]);
  });
});
