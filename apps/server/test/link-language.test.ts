// Slice 2.5: a guest link carries its language and currency. Its maker picks them when making it (by default their own
// language, the household's currency) and may change them later; its guest may too (PATCH /api/guest), and the names the
// server writes for the guest (a birthday's) follow. The address carries the language after the token
// (/guest#<token>.fr), never in a request line, and a one-time link carries it as ?l=.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import * as t from '../src/db/schema';
import { ORIGIN, sessionCookie, spec, withDraws } from './helpers';
import { as, makeHome, type Home } from './m4';

let h: Home;
beforeEach(async () => { h = await makeHome(); });
afterEach(async () => { await h.built.app.close(); });

const by = (who: string) => ({
  send: (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
    h.built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(h.db, `p_${who}`), origin: ORIGIN } }),
});
const savedLanguage = (id: string, language: string | null) => h.db.update(t.person).set({ language }).where(eq(t.person.id, id)).run();
const row = (id: string) => h.db.select().from(t.guestLink).where(eq(t.guestLink.id, id)).get()!;
type Made = { link: { id: string; language: string | null; currency: string | null }; url: string };
/** Mia's birthday, named by Keepsake, and a wish of hers for it: a day her guests are told, with a name the server writes. */
const miaBirthday = () => h.db.update(t.celebration).set({ birthdayOf: 'p_mia', birthYear: 2019, name: 'Mia’s birthday' }).where(eq(t.celebration.id, 'c_mia')).run();
const share = async (who: string, body: object = {}) => {
  const r = await by(who).send('POST', '/people/p_robin/links', { label: 'Godmother', ...body });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as Made;
};

describe('a link made in a language', () => {
  it('carries the language its maker chose after the token, and its currency', async () => {
    const made = await share('alex', { language: 'fr', currency: 'EUR' });
    expect(made.url).toMatch(/^http:\/\/localhost:8080\/guest#[A-Za-z0-9_-]{43}\.fr$/);
    expect(made.link).toMatchObject({ language: 'fr', currency: 'EUR' });
    expect(row(made.link.id)).toMatchObject({ language: 'fr', currency: 'EUR' });
  });

  it('by default opens in its maker\'s saved language, and in none when they saved none', async () => {
    expect((await share('alex')).url).toMatch(/#[A-Za-z0-9_-]{43}$/);
    savedLanguage('p_alex', 'de');
    const made = await share('alex');
    expect(made.url).toMatch(/#[A-Za-z0-9_-]{43}\.de$/);
    expect(made.link).toMatchObject({ language: 'de', currency: null });
    // null on purpose: the device's language, whatever the maker reads
    const none = await share('alex', { language: null });
    expect(none.url).toMatch(/#[A-Za-z0-9_-]{43}$/);
    expect(none.link.language).toBeNull();
  });

  it('refuses a language that is not one of the five, and a currency Intl does not know', async () => {
    const bad = await by('alex').send('POST', '/people/p_robin/links', { label: 'Godmother', language: 'tlh' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: 'field_one_of_or_null', params: { field: 'language' } });
    const cur = await by('alex').send('POST', '/people/p_robin/links', { label: 'Godmother', currency: 'ABC' });
    expect(cur.statusCode).toBe(400);
    expect(cur.json()).toMatchObject({ code: 'field_currency_or_null', params: { field: 'currency' } });
  });

  // slice 2.5 review, finding 8: a code in lower case is refused, and the contract says so for every input taking one
  it('refuses a currency in lower case, as the contract\'s inputs describe', async () => {
    expect((await by('alex').send('POST', '/people/p_robin/links', { label: 'Godmother', currency: 'eur' })).statusCode).toBe(400);
    const schemas = spec.components.schemas as Record<string, { properties: Record<string, { pattern?: string }> }>;
    for (const [name, field] of [['ShareLinkInput', 'currency'], ['DrawLinkInput', 'currency'], ['LinkReadingInput', 'currency'], ['GuestLink', 'currency'], ['GuestPage', 'pricesIn']] as const) {
      expect([name, schemas[name]!.properties[field]!.pattern]).toEqual([name, '^[A-Z]{3}$']);
    }
  });

  it('a draw link carries its language too', async () => {
    withDraws(h.db);
    const r = await by('alex').send('POST', '/celebrations/c_xmas/guests', { name: 'Cousin Ada', language: 'fr' });
    expect(r.statusCode, r.body).toBe(201);
    expect((r.json() as Made).url).toMatch(/#[A-Za-z0-9_-]{43}\.fr$/);
  });

  it('the page opened with the address\'s token, the language split off first, is the link\'s', async () => {
    const made = await share('alex', { language: 'fr' });
    const [token] = made.url.split('#')[1]!.split('.');
    const s = await h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token }, headers: { origin: ORIGIN } });
    expect(s.statusCode, s.body).toBe(200);
    expect(s.json()).toMatchObject({ language: 'fr', pricesIn: null });
    // the language with the token is no token: refused like any unknown one, so nothing new opens with it
    const whole = await h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token: made.url.split('#')[1] }, headers: { origin: ORIGIN } });
    expect(whole.statusCode).toBe(401);
  });

  it('a new address keeps the link\'s language', async () => {
    const made = await share('alex', { language: 'hi' });
    const r = await by('alex').send('POST', `/links/${made.link.id}/address`);
    expect(r.statusCode, r.body).toBe(200);
    expect((r.json() as Made).url).toMatch(/#[A-Za-z0-9_-]{43}\.hi$/);
  });
});

describe('changing a link\'s language and currency', () => {
  it('whoever manages it may; the fields not given stay', async () => {
    const made = await share('alex', { language: 'fr' });
    const r = await by('alex').send('PATCH', `/links/${made.link.id}`, { currency: 'INR' });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ id: made.link.id, language: 'fr', currency: 'INR' });
    expect((await by('alex').send('PATCH', `/links/${made.link.id}`, { language: null })).json()).toMatchObject({ language: null, currency: 'INR' });
    // a link Sam made, which the admin manages too
    const sams = await share('sam');
    expect((await by('alex').send('PATCH', `/links/${sams.link.id}`, { language: 'ml' })).json()).toMatchObject({ language: 'ml' });
  });

  it('the person it shares never may, nor anyone who does not manage it; a stopped link is gone', async () => {
    const made = await share('alex', { language: 'fr' });
    for (const who of ['robin', 'sam', 'mia']) {
      const r = await by(who).send('PATCH', `/links/${made.link.id}`, { language: 'de' });
      expect(r.statusCode, `${who}: ${r.body}`).toBe(404);
    }
    expect((await by('alex').send('DELETE', `/links/${made.link.id}`)).statusCode).toBe(204);
    expect((await by('alex').send('PATCH', `/links/${made.link.id}`, { language: 'de' })).statusCode).toBe(404);
    expect(row(made.link.id).language).toBe('fr');
  });

  it('refuses a field it does not take', async () => {
    const made = await share('alex');
    expect((await by('alex').send('PATCH', `/links/${made.link.id}`, { label: 'Someone else' })).statusCode).toBe(400);
  });
});

describe('the guest\'s own language and currency', () => {
  it('is kept on the link and the page answers in it: the names the server gives follow', async () => {
    miaBirthday();
    const before = await as(h, 'gM').get('/api/guest');
    expect(before.json()).toMatchObject({ language: null, pricesIn: null });
    const r = await as(h, 'gM').send('PATCH', '/api/guest', { language: 'fr', currency: 'EUR' });
    expect(r.statusCode, r.body).toBe(200);
    const page = r.json() as { language: string; pricesIn: string; occasions: { name: string; birthday: boolean }[] };
    expect(page).toMatchObject({ language: 'fr', pricesIn: 'EUR' });
    expect(page.occasions.filter((x) => x.birthday).map((o) => o.name)).toEqual(['L’anniversaire de Mia']);
    expect(row('l_gM')).toMatchObject({ language: 'fr', currency: 'EUR' });
    // its maker sees what the guest chose
    const listed = ((await by('sam').send('GET', '/links')).json().links as { id: string; language: string | null }[]).find((l) => l.id === 'l_gM');
    expect(listed).toMatchObject({ language: 'fr', currency: 'EUR' });
  });

  it('refuses a language that is not one of the five, and any other field', async () => {
    expect((await as(h, 'gR').send('PATCH', '/api/guest', { language: 'xx' })).statusCode).toBe(400);
    expect((await as(h, 'gR').send('PATCH', '/api/guest', { name: 'Bea' })).statusCode).toBe(400);
    expect(row('l_gR').language).toBeNull();
  });

  it('the words the server writes are in the language the page is shown in (X-Keepsake-Language), whatever the link\'s', async () => {
    miaBirthday();
    const read = (language?: string) => h.built.app.inject({ url: '/api/guest', headers: { cookie: h.cookies.gM!, 'x-keepsake-link': 'l_gM', ...(language ? { 'x-keepsake-language': language } : {}) } });
    const birthdays = async (language?: string) => {
      const r = await read(language);
      expect(r.statusCode, r.body).toBe(200);
      const names = (r.json().occasions as { name: string; birthday: boolean }[]).filter((o) => o.birthday).map((o) => o.name);
      expect(names.length).toBeGreaterThan(0);
      return names;
    };
    const setLink = (language: string | null) => h.db.update(t.guestLink).set({ language }).where(eq(t.guestLink.id, 'l_gM')).run();
    // a .fr link on a device that chose English: English words, and the link keeps French
    setLink('fr');
    for (const n of await birthdays('en')) expect(n).toMatch(/’s birthday$/);
    expect((await read('en')).json().language).toBe('fr');
    // a request that says none (an older page), or a code that is none of the five: the link's
    for (const n of [...await birthdays(), ...await birthdays('xx'), ...await birthdays('pseudo')]) expect(n).toMatch(/^L’anniversaire d/);
    // a link left on "the language of their device" (none) read on a German device: German, and the link stays on none
    setLink(null);
    for (const n of await birthdays('de')) expect(n).toMatch(/^Geburtstag von /);
    for (const n of await birthdays()) expect(n).toMatch(/’s birthday$/);
    expect(row('l_gM').language).toBeNull();
  });

  it('the page Open answers is in the language the page is shown in, before the link has one', async () => {
    miaBirthday();
    const r = await by('sam').send('POST', '/people/p_mia/links', { label: 'Neighbours' });
    expect(r.statusCode, r.body).toBe(201);
    const made = r.json() as Made;
    expect(made.link.language).toBeNull();
    const [token] = made.url.split('#')[1]!.split('.');
    const s = await h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: { token }, headers: { origin: ORIGIN, 'x-keepsake-language': 'fr' } });
    expect(s.statusCode, s.body).toBe(200);
    const page = s.json() as { language: string | null; occasions: { name: string; birthday: boolean }[] };
    expect(page.language).toBeNull();
    expect(page.occasions.filter((o) => o.birthday).map((o) => o.name)).toEqual(['L’anniversaire de Mia']);
  });

  it('takes only the guest\'s session: no household member, and no stranger', async () => {
    const member = await by('alex').send('PATCH', '/guest', { language: 'fr' });
    expect(member.statusCode).toBe(401);
    const stranger = await h.built.app.inject({ method: 'PATCH', url: '/api/guest', payload: { language: 'fr' }, headers: { origin: ORIGIN, 'x-keepsake-link': 'l_gR' } });
    expect(stranger.statusCode).toBe(401);
    expect(row('l_gR').language).toBeNull();
  });
});

describe('a one-time link carries the language of whoever signs in with it', () => {
  it('your own for another device: yours', async () => {
    savedLanguage('p_alex', 'fr');
    const r = await by('alex').send('POST', '/me/passkeys/invite');
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().url).toMatch(/^http:\/\/localhost:8080\/enrol\?l=fr#[A-Za-z0-9_-]{43}$/);
  });

  it('one for someone else: theirs when saved, else its maker\'s, else none', async () => {
    const link = async () => (await by('alex').send('POST', '/people/p_quinn/invites')).json().url as string;
    expect(await link()).toMatch(/\/enrol#[A-Za-z0-9_-]{43}$/);
    savedLanguage('p_alex', 'de');
    expect(await link()).toMatch(/\/enrol\?l=de#/);
    savedLanguage('p_quinn', 'ml');
    expect(await link()).toMatch(/\/enrol\?l=ml#/);
  });
});
