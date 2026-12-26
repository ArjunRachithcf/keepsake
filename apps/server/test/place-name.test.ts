// The household's place as clock times name it (slice 1.2, ADR 0017: "19:00 for you (15:30 in {place})"): an admin
// types it on Family settings (`PATCH /api/household { placeName }`, setting `place_name`); everyone in the household
// and a guest's page read it beside the household's zone; blank or null clears it. The currency is saved as before,
// alone or with it.
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import * as t from '../src/db/schema';
import type { Db } from '../src/db/open';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

const apps: BuiltApp[] = [];
afterEach(async () => { for (const a of apps.splice(0)) await a.app.close(); });

async function start() {
  const db: Db = household();
  const built = await buildApp(standalone({ KEEPSAKE_TZ: 'Europe/Zurich' }), db);
  apps.push(built);
  const as = (id: string) => ({
    get: (url: string) => built.app.inject({ url, headers: { cookie: sessionCookie(db, id) } }),
    send: (method: 'POST' | 'PATCH', url: string, payload?: object) => built.app.inject({ method, url, payload, headers: { cookie: sessionCookie(db, id), origin: ORIGIN } }),
  });
  return { db, built, as };
}

describe('the household\'s place name', () => {
  it('starts unnamed; an admin names it, everyone reads it beside the zone, and blank or null clears it', async () => {
    const { db, as } = await start();
    expect((await as('p_sam').get('/api/household')).json()).toMatchObject({ timeZone: 'Europe/Zurich', placeName: null });
    const named = await as('p_alex').send('PATCH', '/api/household', { placeName: '  Lakeside  ' });
    expect(named.statusCode, named.body).toBe(200);
    expect(named.json().placeName).toBe('Lakeside');
    expect(db.select().from(t.setting).all()).toContainEqual({ key: 'place_name', value: 'Lakeside' });
    // a kid reads it too: it names the household's clock, no person's
    for (const who of ['p_sam', 'p_mia']) expect((await as(who).get('/api/household')).json().placeName, who).toBe('Lakeside');
    expect((await as('p_alex').send('PATCH', '/api/household', { placeName: '   ' })).json().placeName).toBeNull();
    await as('p_alex').send('PATCH', '/api/household', { placeName: 'Lakeside' });
    expect((await as('p_alex').send('PATCH', '/api/household', { placeName: null })).json().placeName).toBeNull();
    expect(db.select().from(t.setting).all().some((s) => s.key === 'place_name')).toBe(false);
  });

  it('only admins name it; plain text up to 60 characters', async () => {
    const { as } = await start();
    expect((await as('p_sam').send('PATCH', '/api/household', { placeName: 'Lakeside' })).statusCode).toBe(403);
    const long = await as('p_alex').send('PATCH', '/api/household', { placeName: 'x'.repeat(61) });
    expect(long.statusCode).toBe(400);
    expect(long.json()).toMatchObject({ code: 'field_chars_or_null', params: { field: 'placeName', max: 60 } });
    expect((await as('p_alex').send('PATCH', '/api/household', { placeName: 'Lake\u0007side' })).statusCode).toBe(400);
    expect((await as('p_alex').send('PATCH', '/api/household', { placeName: 12 })).statusCode).toBe(400);
    expect((await as('p_alex').get('/api/household')).json().placeName).toBeNull();
  });

  it('the currency is saved alone, with the name, or not at all when the body names neither', async () => {
    const { as } = await start();
    const both = await as('p_alex').send('PATCH', '/api/household', { currency: 'EUR', placeName: 'Lakeside' });
    expect(both.json()).toMatchObject({ currency: 'EUR', placeName: 'Lakeside' });
    // the name alone leaves the currency; the currency alone leaves the name
    expect((await as('p_alex').send('PATCH', '/api/household', { placeName: 'Hillside' })).json()).toMatchObject({ currency: 'EUR', placeName: 'Hillside' });
    expect((await as('p_alex').send('PATCH', '/api/household', { currency: 'CHF' })).json()).toMatchObject({ currency: 'CHF', placeName: 'Hillside' });
    const none = await as('p_alex').send('PATCH', '/api/household', {});
    expect(none.statusCode).toBe(400);
    expect(none.json()).toMatchObject({ code: 'field_required', params: { field: 'currency' } });
    expect((await as('p_alex').send('PATCH', '/api/household', { timeZone: 'Asia/Tokyo' })).statusCode).toBe(400);
    // a bad currency saves no name either
    expect((await as('p_alex').send('PATCH', '/api/household', { currency: 'eur', placeName: 'Elsewhere' })).statusCode).toBe(400);
    expect((await as('p_alex').get('/api/household')).json()).toMatchObject({ currency: 'CHF', placeName: 'Hillside' });
  });

  it('a guest\'s page names it beside the household\'s zone', async () => {
    const { built, as } = await start();
    await as('p_alex').send('PATCH', '/api/household', { placeName: 'Lakeside' });
    const { url } = (await as('p_alex').send('POST', '/api/people/p_robin/links', { label: 'Godmother' })).json();
    const page = await built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token: url.split('#')[1] }, headers: { origin: ORIGIN } });
    expect(page.statusCode, page.body).toBe(200);
    expect(page.json()).toMatchObject({ timeZone: 'Europe/Zurich', placeName: 'Lakeside' });
  });
});
