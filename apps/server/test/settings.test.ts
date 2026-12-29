// A person's own settings (slice 0.2): read and changed by the person, changed by whoever keeps them, by nobody else;
// each value checked (a language of the list, an IANA zone Intl constructs, an ISO 4217 code Intl knows); and a
// person's language, zone and currency shown only to them, their keepers and the admins.
import { LANGUAGES, ZONE_RENAMES } from '@keepsake/contracts';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import { ianaZone } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { isRefusal } from '../src/errors';
import { isCurrency } from '../src/money/currencies';
import { hl, homerslab, household, ORIGIN, sessionCookie, standalone } from './helpers';

// Alex is an admin, Sam and Robin grown-ups, Mia (Sam's) and Leo (nobody set: the admins keep him) kids.
let built: BuiltApp;
let db: Db;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'PATCH', url: string, payload?: unknown) =>
  built.app.inject({ method, url: `/api${url}`, payload: payload as object, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const row = (id: string) => db.select().from(t.person).where(eq(t.person.id, id)).get()!;
const DEFAULTS = { language: null, timeZone: null, timeZoneAuto: true, currency: null, nightPush: false, kidNotices: true, showAge: true, displayName: null };

describe('your own settings', () => {
  it('start as the defaults: nothing chosen, the zone automatic, no night pushes, kid notices on, the age shown', async () => {
    const r = await send('p_robin', 'GET', '/me/settings');
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual(DEFAULTS);
  });

  it('only the fields given change, and they are kept', async () => {
    const r = await send('p_robin', 'PATCH', '/me/settings', { language: 'ml', timeZone: 'Pacific/Auckland', timeZoneAuto: false });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toEqual({ ...DEFAULTS, language: 'ml', timeZone: 'Pacific/Auckland', timeZoneAuto: false });
    const again = await send('p_robin', 'PATCH', '/me/settings', { currency: 'NZD', nightPush: true, kidNotices: false, showAge: false });
    expect(again.json()).toEqual({ language: 'ml', timeZone: 'Pacific/Auckland', timeZoneAuto: false, currency: 'NZD', nightPush: true, kidNotices: false, showAge: false, displayName: null });
    expect((await send('p_robin', 'GET', '/me/settings')).json()).toEqual(again.json());
    expect(row('p_robin')).toMatchObject({ language: 'ml', timeZone: 'Pacific/Auckland', timeZoneAuto: 0, currency: 'NZD', nightPush: 1, kidNotices: 0, showAge: 0 });
    // Nobody else's row moved.
    expect(row('p_sam')).toMatchObject({ language: null, timeZone: null, timeZoneAuto: 1, currency: null, nightPush: 0, kidNotices: 1, showAge: 1 });
  });

  it('null goes back to the household\'s (or the device\'s language); an empty change changes nothing', async () => {
    await send('p_robin', 'PATCH', '/me/settings', { language: 'de', timeZone: 'Atlantic/Reykjavik', currency: 'ISK' });
    expect((await send('p_robin', 'PATCH', '/me/settings', { language: null, timeZone: null, currency: null })).json()).toEqual(DEFAULTS);
    expect((await send('p_robin', 'PATCH', '/me/settings', {})).json()).toEqual(DEFAULTS);
  });

  it('a kid sets their own, whether others read their age too (ADR 0018)', async () => {
    expect((await send('p_mia', 'PATCH', '/me/settings', { language: 'hi' })).json()).toMatchObject({ language: 'hi' });
    expect((await send('p_mia', 'PATCH', '/me/settings', { showAge: false })).json()).toMatchObject({ showAge: false });
  });

  it('a kid\'s own change to whether others read their age is audited, for 4.6 to tell the parents (review of 4.3)', async () => {
    const kept = () => db.select().from(t.audit).where(eq(t.audit.action, 'show_age_kid_changed')).all().map((a) => [a.actorId, a.subjectId]);
    await send('p_mia', 'PATCH', '/me/settings', { showAge: false });
    await send('p_mia', 'PATCH', '/me/settings', { showAge: false }); // no change, no row
    await send('p_mia', 'PATCH', '/me/settings', { language: 'fr' }); // another setting, no row
    await send('p_leo', 'PATCH', '/people/p_leo/settings', { showAge: false });
    expect(kept()).toEqual([['p_mia', 'p_mia'], ['p_leo', 'p_leo']]);
    await send('p_mia', 'PATCH', '/me/settings', { showAge: true });
    expect(kept()).toHaveLength(3);
    // a keeper's change, or a grown-up's own, is not a kid acting alone
    await send('p_sam', 'PATCH', '/people/p_mia/settings', { showAge: false });
    await send('p_robin', 'PATCH', '/me/settings', { showAge: false });
    expect(kept()).toHaveLength(3);
  });

  it('the zone keeps its current IANA name, not the one Intl would rename it to', async () => {
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: 'Asia/Ho_Chi_Minh' })).json().timeZone).toBe('Asia/Ho_Chi_Minh');
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: 'asia/saigon' })).json().timeZone).toBe('Asia/Ho_Chi_Minh');
    expect(row('p_robin').timeZone).toBe('Asia/Ho_Chi_Minh');
  });

  it('one zone is stored under one name, whatever the case or alias typed', async () => {
    for (const [typed, kept] of [['europe/zurich', 'Europe/Zurich'], ['EUROPE/ZURICH', 'Europe/Zurich'], ['utc', 'UTC'], ['Etc/UTC', 'UTC'], ['US/Pacific', 'America/Los_Angeles'], ['Europe/Kiev', 'Europe/Kyiv']]) {
      expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: typed })).json().timeZone, typed).toBe(kept);
      expect(row('p_robin').timeZone, typed).toBe(kept);
    }
  });

  it('a zone chosen by hand turns automatic off, clearing it turns it on, and timeZoneAuto given with it wins', async () => {
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: 'Asia/Tokyo' })).json()).toMatchObject({ timeZone: 'Asia/Tokyo', timeZoneAuto: false });
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: null })).json()).toMatchObject({ timeZone: null, timeZoneAuto: true });
    // The device sends its own zone with automatic on.
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: 'Pacific/Auckland', timeZoneAuto: true })).json()).toMatchObject({ timeZone: 'Pacific/Auckland', timeZoneAuto: true });
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: null, timeZoneAuto: false })).json()).toMatchObject({ timeZone: null, timeZoneAuto: false });
    // A change without a zone leaves automatic as it is.
    expect((await send('p_robin', 'PATCH', '/me/settings', { language: 'fr' })).json()).toMatchObject({ timeZoneAuto: false });
  });
});

describe('what is accepted', () => {
  it.each(LANGUAGES.map((l) => [l]))('the language %s', async (language) => {
    expect((await send('p_robin', 'PATCH', '/me/settings', { language })).json().language).toBe(language);
  });

  it('every first language is on the list: English, French, German, Hindi and Malayalam', () => {
    expect([...LANGUAGES]).toEqual(['en', 'fr', 'de', 'hi', 'ml']);
  });

  it.each([
    ['a language not on the list', { language: 'es' }],
    ['a language in capitals', { language: 'EN' }],
    ['a language with its region', { language: 'fr-CH' }],
    ['a language that is not text', { language: 1 }],
    ['a zone that does not exist', { timeZone: 'Mars/Olympus' }],
    ['an offset in place of a zone', { timeZone: '+01:00' }],
    ['an empty zone', { timeZone: '' }],
    ['a zone with something after it', { timeZone: 'Europe/Zurich; x' }],
    ['a zone that is not text', { timeZone: 2 }],
    ['a currency in small letters', { currency: 'chf' }],
    ['a currency that does not exist', { currency: 'ABC' }],
    ['a currency of four letters', { currency: 'CHFX' }],
    ['a switch as text', { nightPush: 'yes' }],
    ['a switch as a number', { timeZoneAuto: 1 }],
    ['the age shown as text', { showAge: 'no' }],
    ['a field it does not have', { birthday: '1985-03-12' }],
    ['a list in place of an object', []],
  ])('refused with 400 and nothing kept: %s', async (_n, body) => {
    // Opened first: a request marks its person seen (slice 1.12), which a refusal does not undo.
    await send('p_robin', 'GET', '/me/settings');
    const before = row('p_robin');
    const r = await send('p_robin', 'PATCH', '/me/settings', body);
    expect(r.statusCode, r.body).toBe(400);
    expect(isRefusal(r.json()), r.body).toBe(true);
    expect(row('p_robin')).toEqual(before);
  });

  it('the refusals name the field and what it takes', async () => {
    expect((await send('p_robin', 'PATCH', '/me/settings', { language: 'es' })).json().error).toBe('language: one of en, fr, de, hi, ml, or null');
    expect((await send('p_robin', 'PATCH', '/me/settings', { timeZone: 'x' })).json().error).toBe('timeZone: an IANA time zone such as Europe/Zurich, or null');
    expect((await send('p_robin', 'PATCH', '/me/settings', { currency: 'ABC' })).json().error).toBe('currency: an ISO 4217 code such as CHF, or null');
  });

  it('ianaZone and isCurrency, on their own', () => {
    expect(['Europe/Zurich', 'Pacific/Auckland', 'Atlantic/Reykjavik', 'Etc/GMT+5', 'UTC'].map(ianaZone)).toEqual(['Europe/Zurich', 'Pacific/Auckland', 'Atlantic/Reykjavik', 'Etc/GMT+5', 'UTC']);
    expect([null, undefined, '', '+05:30', '-0100', 'Nowhere', 'Europe/', '../etc', 'a'.repeat(65)].map(ianaZone)).toEqual(Array(9).fill(null));
    // Each current name ICU writes the old way is stored as the current one, typed either way (and on runtimes that
    // already write the current name, it is unchanged).
    expect(Object.keys(ZONE_RENAMES)).toHaveLength(19);
    for (const [old, current] of Object.entries(ZONE_RENAMES)) {
      expect(ianaZone(old), old).toBe(current);
      expect(ianaZone(current), current).toBe(current);
      expect(ianaZone(current.toLowerCase()), current).toBe(current);
    }
    expect(['CHF', 'EUR', 'NZD', 'ISK', 'JPY', 'KWD'].every(isCurrency)).toBe(true);
    expect([null, 'chf', 'ABC', 'CH', 'CHFF', 7].some(isCurrency)).toBe(false);
  });
});

describe('someone else\'s settings', () => {
  it('a kid\'s parent changes them; the kid reads them back', async () => {
    const r = await send('p_sam', 'PATCH', '/people/p_mia/settings', { language: 'fr', timeZone: 'Asia/Tokyo' });
    expect(r.statusCode, r.body).toBe(200);
    // A zone chosen by hand turns automatic off, so Mia's device does not overwrite her parent's choice (ADR 0017).
    expect(r.json()).toEqual({ ...DEFAULTS, language: 'fr', timeZone: 'Asia/Tokyo', timeZoneAuto: false });
    expect((await send('p_mia', 'GET', '/me/settings')).json()).toMatchObject({ language: 'fr', timeZone: 'Asia/Tokyo', timeZoneAuto: false });
  });

  it('the admins keep a kid nobody was set for, so they change his', async () => {
    expect((await send('p_alex', 'PATCH', '/people/p_leo/settings', { language: 'de' })).statusCode).toBe(200);
    expect(row('p_leo').language).toBe('de');
  });

  it('a kid\'s parent shows or hides the kid\'s age (slice 4.3)', async () => {
    expect((await send('p_sam', 'PATCH', '/people/p_mia/settings', { showAge: false })).json()).toEqual({ ...DEFAULTS, showAge: false });
    expect(row('p_mia').showAge).toBe(0);
    expect((await send('p_alex', 'PATCH', '/people/p_mia/settings', { showAge: true })).statusCode).toBe(403);
    expect((await send('p_alex', 'PATCH', '/people/p_robin/settings', { showAge: false })).statusCode).toBe(403);
  });

  it('the person may use the same route for their own', async () => {
    expect((await send('p_robin', 'PATCH', '/people/p_robin/settings', { nightPush: true })).json().nightPush).toBe(true);
  });

  it.each([
    ['another grown-up, for a kid', 'p_robin', 'p_mia'],
    ['an admin, for a kid who has a parent set', 'p_alex', 'p_mia'],
    ['an admin, for a grown-up', 'p_alex', 'p_sam'],
    ['a grown-up, for another', 'p_sam', 'p_robin'],
    ['a kid, for their parent', 'p_mia', 'p_sam'],
    ['a kid, for another kid', 'p_mia', 'p_leo'],
  ])('a stranger may not: %s', async (_n, who, whom) => {
    const before = row(whom);
    const r = await send(who, 'PATCH', `/people/${whom}/settings`, { language: 'en' });
    expect(r.statusCode, r.body).toBe(403);
    expect(r.json().error).toBe('only the person (or whoever keeps them) changes their settings');
    expect(row(whom)).toEqual(before);
  });

  it('nobody: 404', async () => {
    expect((await send('p_alex', 'PATCH', '/people/p_nobody/settings', { language: 'en' })).statusCode).toBe(404);
  });

  it('a bad value is refused before who may is asked: no answer says more to a stranger', async () => {
    expect((await send('p_robin', 'PATCH', '/people/p_mia/settings', { language: 'es' })).statusCode).toBe(400);
  });
});

describe('a person\'s language, zone and currency in the household', () => {
  beforeEach(() => {
    for (const id of ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo']) db.update(t.person).set({ language: 'fr', timeZone: 'Asia/Tokyo', currency: 'JPY' }).where(eq(t.person.id, id)).run();
  });
  const seen = async (who: string) => {
    const h = (await send(who, 'GET', '/household')).json() as { me: Record<string, unknown>; people: Record<string, unknown>[] };
    return { me: 'language' in h.me, people: Object.fromEntries(h.people.map((p) => [p.id as string, ['language', 'timeZone', 'currency'].filter((k) => k in p)])) };
  };
  const ALL = ['language', 'timeZone', 'currency'];

  it('a grown-up sees their own only', async () => {
    expect(await seen('p_robin')).toEqual({ me: true, people: { p_alex: [], p_sam: [], p_robin: ALL, p_mia: [], p_leo: [], p_gone: [] } });
  });

  it('a parent sees their kid\'s too', async () => {
    expect(await seen('p_sam')).toEqual({ me: true, people: { p_alex: [], p_sam: ALL, p_robin: [], p_mia: ALL, p_leo: [], p_gone: [] } });
  });

  it('a kid sees their own only', async () => {
    expect(await seen('p_mia')).toEqual({ me: true, people: { p_alex: [], p_sam: [], p_robin: [], p_mia: ALL, p_leo: [], p_gone: [] } });
  });

  it('an admin sees everyone\'s', async () => {
    expect(await seen('p_alex')).toEqual({ me: true, people: { p_alex: ALL, p_sam: ALL, p_robin: ALL, p_mia: ALL, p_leo: ALL, p_gone: ALL } });
  });

  it('with the values as kept', async () => {
    const h = (await send('p_sam', 'GET', '/household')).json() as { people: Record<string, unknown>[] };
    expect(h.people.find((p) => p.id === 'p_mia')).toMatchObject({ language: 'fr', timeZone: 'Asia/Tokyo', currency: 'JPY' });
  });

  it('a person page shows them on the same terms', async () => {
    expect('language' in (await send('p_robin', 'GET', '/people/p_sam')).json().person).toBe(false);
    expect((await send('p_sam', 'GET', '/people/p_mia')).json().person).toMatchObject({ language: 'fr' });
  });
});

describe('under HomersLab', () => {
  it('the same settings, read and changed the same way', async () => {
    await built.app.close();
    db = household();
    built = await buildApp(homerslab('127.0.0.1'), db);
    const as = (id: string, name: string, role: 'admin' | 'adult' | 'kid') => ({ ...hl(id, name, role), origin: ORIGIN });
    const r = await built.app.inject({ method: 'PATCH', url: '/api/me/settings', payload: { language: 'ml' }, headers: as('hl-robin', 'Robin', 'adult') });
    expect(r.statusCode, r.body).toBe(200);
    expect(row('p_robin').language).toBe('ml');
    const kid = await built.app.inject({ method: 'PATCH', url: '/api/people/p_mia/settings', payload: { currency: 'CHF' }, headers: as('hl-sam', 'Sam', 'adult') });
    expect(kid.statusCode, kid.body).toBe(200);
    expect((await built.app.inject({ method: 'PATCH', url: '/api/people/p_mia/settings', payload: { currency: 'CHF' }, headers: as('hl-robin', 'Robin', 'adult') })).statusCode).toBe(403);
  });
});
