// What the server writes itself, in the reader's language (ADR 0015, slice 0.5): a birthday's name while Keepsake names
// it (made when read, never stored in another language), the calendar feed in its owner's language, and "Someone" for a
// person the edge gave no name. Refusals go as codes (errors.contract.test.ts).
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../src/app';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { syncHomersLabPerson } from '../src/household/people';
import { guestViewFor } from '../src/view/view';
import { birthdayName, languageOf, personName } from '../src/words';
import { ORIGIN, household, sessionCookie, standalone } from './helpers';

describe('the words', () => {
  it('a birthday in each language, the name never inflected but for French "de"', () => {
    expect(['en', 'fr', 'de', 'hi', 'ml'].map((l) => birthdayName(languageOf(l), ['Robin']))).toEqual([
      'Robin’s birthday', 'L’anniversaire de Robin', 'Geburtstag von Robin', 'Robin का जन्मदिन', 'പിറന്നാൾ: Robin',
    ]);
    expect(birthdayName('fr', ['Anne'])).toBe('L’anniversaire d’Anne');
    expect(birthdayName('fr', ['Élodie'])).toBe('L’anniversaire d’Élodie');
    expect(birthdayName('fr', ['Hugo'])).toBe('L’anniversaire d’Hugo');
    expect(birthdayName('fr', ['Héloïse'])).toBe('L’anniversaire d’Héloïse');
    expect(birthdayName('fr', ['Léo'])).toBe('L’anniversaire de Léo');
    // Any vowel under an accent elides, whatever the accent.
    for (const n of ['Íñigo', 'Ångström', 'Ömer', 'Ève', 'Ýr', 'Œdipe', 'Æsa']) expect(birthdayName('fr', [n]), n).toBe(`L’anniversaire d’${n}`);
    expect(birthdayName('fr', ['Çédric'])).toBe('L’anniversaire de Çédric');
  });

  it('several people as a list in that language; too long for 60 characters, the shared name', () => {
    expect(birthdayName('en', ['Alex', 'Robin', 'Samira'])).toBe('Alex, Robin and Samira’s birthday');
    expect(birthdayName('fr', ['Alex', 'Robin'])).toBe('L’anniversaire d’Alex et Robin');
    expect(birthdayName('de', ['Alex', 'Robin'])).toBe('Geburtstag von Alex und Robin');
    const long = ['Alexandra Montgomery', 'Robin Fitzgerald-Smith', 'Samira Oyelaran'];
    expect(['en', 'fr', 'de', 'hi', 'ml'].map((l) => birthdayName(languageOf(l), long))).toEqual([
      'Our shared birthday', 'Notre anniversaire commun', 'Unser gemeinsamer Geburtstag', 'हमारा साझा जन्मदिन', 'നമ്മുടെ പിറന്നാൾ',
    ]);
  });

  it('the English list is Keepsake\'s own join, the mark of a birthday it names, whatever ICU data Node has (slice 0.5 review)', () => {
    const real = Intl.ListFormat;
    // A small-icu Node: en-GB falls back to en, with a comma before "and".
    vi.stubGlobal('Intl', { ...Intl, ListFormat: class { format(l: string[]) { return `${l.slice(0, -1).join(', ')}, and ${l.at(-1)}`; } } });
    try {
      expect(birthdayName('en', ['Alex', 'Robin', 'Samira'])).toBe('Alex, Robin and Samira’s birthday');
      expect(birthdayName('en', ['Alex', 'Robin'])).toBe('Alex and Robin’s birthday');
    } finally { vi.unstubAllGlobals(); }
    expect(Intl.ListFormat).toBe(real);
  });

  it('a person nobody named is "Someone"; any other language than the five is English', () => {
    expect(['en', 'fr', 'de', 'hi', 'ml'].map((l) => personName(languageOf(l), ''))).toEqual(['Someone', 'Quelqu’un', 'Jemand', 'कोई', 'ഒരാൾ']);
    expect(personName('fr', 'Robin')).toBe('Robin');
    expect([languageOf(null), languageOf('xx'), languageOf('FR')]).toEqual(['en', 'en', 'en']);
    expect(birthdayName('fr', [''])).toBe('L’anniversaire de Quelqu’un');
  });
});

// The pinned clock: 26 November 2026. Alex is an admin, Sam and Robin grown-ups.
let built: BuiltApp;
let db: Db;
beforeEach(async () => { db = household(); built = await buildApp(standalone(), db); });
afterEach(() => built.app.close());
const send = (who: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH', url: string, payload?: object) =>
  built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(db, who), origin: ORIGIN } });
const speaks = async (who: string, language: string | null) => expect((await send(who, 'PATCH', '/me/settings', { language })).statusCode).toBe(200);
const birthdayOf = (of: string) => db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, of)).get()!;
const seen = async (who: string, id: string) => (await send(who, 'GET', `/celebrations/${id}`)).json().celebration as { name: string; autoName: boolean };

describe('a birthday\'s name is made when it is read, in the reader\'s language', () => {
  beforeEach(async () => {
    expect((await send('p_robin', 'PUT', '/people/p_robin/birthday', { birthday: '1985-03-12' })).statusCode).toBe(200);
  });

  it('each reader reads it in their own language; it is stored once, in English, as the mark that Keepsake names it', async () => {
    const id = birthdayOf('p_robin').id;
    await speaks('p_sam', 'fr');
    expect(await seen('p_sam', id)).toMatchObject({ name: 'L’anniversaire de Robin', autoName: true });
    expect(await seen('p_alex', id)).toMatchObject({ name: 'Robin’s birthday', autoName: true });
    for (const [l, name] of [['de', 'Geburtstag von Robin'], ['hi', 'Robin का जन्मदिन'], ['ml', 'പിറന്നാൾ: Robin']] as const) {
      await speaks('p_alex', l);
      expect((await seen('p_alex', id)).name).toBe(name);
    }
    expect(birthdayOf('p_robin').name).toBe('Robin’s birthday');
    // Everywhere it is named: the Year, a notice's or a link's celebration, the person's page.
    const year = (await send('p_sam', 'GET', '/celebrations')).json();
    expect(JSON.stringify(year)).toContain('L’anniversaire de Robin');
    expect(JSON.stringify(year)).not.toContain('Robin’s birthday');
  });

  it('a form that sends back the name it showed leaves it named by Keepsake; another name is kept as typed', async () => {
    const id = birthdayOf('p_robin').id;
    await speaks('p_robin', 'fr');
    expect((await send('p_robin', 'PATCH', `/celebrations/${id}`, { name: 'L’anniversaire de Robin', place: 'The garden' })).statusCode).toBe(200);
    expect(birthdayOf('p_robin')).toMatchObject({ name: 'Robin’s birthday', place: 'The garden' });
    expect(await seen('p_alex', id)).toMatchObject({ name: 'Robin’s birthday', autoName: true });
    // Its name follows the person's still.
    expect((await send('p_alex', 'PATCH', '/people/p_robin', { name: 'Robyn' })).statusCode).toBe(200);
    expect(await seen('p_robin', id)).toMatchObject({ name: 'L’anniversaire de Robyn', autoName: true });
    // Any other name is theirs, in every language.
    expect((await send('p_robin', 'PATCH', `/celebrations/${id}`, { name: 'La fête de Robyn' })).statusCode).toBe(200);
    expect(await seen('p_alex', id)).toMatchObject({ name: 'La fête de Robyn', autoName: false });
    expect(await seen('p_robin', id)).toMatchObject({ name: 'La fête de Robyn', autoName: false });
  });

  it('a celebration that is no birthday is read as typed', async () => {
    await speaks('p_sam', 'fr');
    const r = await send('p_alex', 'POST', '/celebrations', { name: 'Robin’s birthday party', date: '2027-03-13', poster: 'gold', recurrence: 'none', people: ['p_alex', 'p_sam'] });
    expect(await seen('p_sam', r.json().id)).toMatchObject({ name: 'Robin’s birthday party', autoName: false });
  });
});

describe('the calendar feed is written in its owner\'s language', () => {
  it('a birthday and a gift day in French; the same feed in English for an owner who reads English', async () => {
    expect((await send('p_robin', 'PUT', '/people/p_robin/birthday', { birthday: '1985-12-12' })).statusCode).toBe(200);
    db.insert(t.wish).values({ id: 'w_lamp', personId: 'p_robin', name: 'A lamp', state: 'listed', position: 9, addedBy: 'p_robin', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    db.insert(t.claim).values({ id: 'cl_lamp', wishId: 'w_lamp', giverId: 'p_sam', quantity: 1, state: 'claimed', giveOn: '2026-12-05', createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' }).run();
    const feed = async () => {
      const made = await send('p_sam', 'POST', '/calendar', { celebrations: true, birthdays: true, giftDays: true });
      expect(made.statusCode, made.body).toBe(201);
      const body = (await built.app.inject({ url: (made.json().url as string).replace(ORIGIN, '') })).body.replace(/\r\n /g, '');
      return body;
    };
    await speaks('p_sam', 'fr');
    const fr = await feed();
    expect(fr).toContain('SUMMARY:L’anniversaire de Robin\r\n');
    expect(fr).toContain('SUMMARY:Cadeau à offrir\r\n');
    expect(fr).not.toContain('Robin’s birthday');
    expect(fr).toContain('SUMMARY:Mia\'s birthday\r\n'); // typed by someone: never translated
    expect(fr).not.toContain('Gift day');
    await speaks('p_sam', null);
    const en = await feed();
    expect(en).toContain('SUMMARY:Robin’s birthday\r\n');
    expect(en).toContain('SUMMARY:Gift day\r\n');
    // A single celebration's file too.
    await speaks('p_sam', 'de');
    const file = await send('p_sam', 'GET', `/celebrations/${birthdayOf('p_robin').id}/event.ics`);
    expect(file.statusCode, file.body).toBe(200);
    expect(file.body.replace(/\r\n /g, '')).toContain('SUMMARY:Geburtstag von Robin\r\n');
  });
});

describe('a person the edge gave no name', () => {
  it('is stored without one and read as "Someone" in each reader\'s language, their birthday too; a name given later replaces it', async () => {
    const p = syncHomersLabPerson(db, { externalId: 'hl-new', name: null, role: 'adult' });
    expect(p.name).toBe('');
    await speaks('p_sam', 'fr');
    const names = async (who: string) => ((await send(who, 'GET', '/household')).json().people as { id: string; name: string }[]).find((x) => x.id === p.id)!.name;
    expect([await names('p_alex'), await names('p_sam')]).toEqual(['Someone', 'Quelqu’un']);
    db.insert(t.celebration).values({ id: 'c_new', name: 'Someone’s birthday', date: '2026-04-02', poster: 'berry', recurrence: 'yearly', hostId: p.id, birthdayOf: p.id, birthYear: 1990, createdAt: '2026-11-01T10:00:00.000Z' }).run();
    db.insert(t.celebrationPerson).values({ celebrationId: 'c_new', personId: p.id }).run();
    expect(await seen('p_sam', 'c_new')).toMatchObject({ name: 'L’anniversaire de Quelqu’un', autoName: true });
    syncHomersLabPerson(db, { externalId: 'hl-new', name: 'Uma', role: 'adult' });
    expect([await names('p_sam'), (await seen('p_sam', 'c_new')).name, birthdayOf(p.id).name]).toEqual(['Uma', 'L’anniversaire d’Uma', 'Uma’s birthday']);
  });

  it('one stored as "Someone" before becomes unnamed while the edge gives none; one the edge calls Someone stays so', () => {
    db.insert(t.person).values([
      { id: 'p_old', externalId: 'hl-old', name: 'Someone', role: 'adult', createdAt: '2026-11-01T10:00:00.000Z' },
      { id: 'p_real', externalId: 'hl-real', name: 'Someone', role: 'adult', createdAt: '2026-11-01T10:00:00.000Z' },
    ]).run();
    expect(syncHomersLabPerson(db, { externalId: 'hl-old', name: null, role: 'adult' }).name).toBe('');
    expect(syncHomersLabPerson(db, { externalId: 'hl-real', name: 'Someone', role: 'adult' }).name).toBe('Someone');
  });

  it('matches no empty cell of a sheet being imported', async () => {
    syncHomersLabPerson(db, { externalId: 'hl-new', name: null, role: 'adult' });
    const r = await send('p_alex', 'POST', '/import/dry-run', { csv: 'Person,Item\n,A kite\nAlex,A tent\n' });
    expect(r.statusCode, r.body).toBe(200);
    const people = r.json().people as { name: string; personId: string | null }[];
    expect(people.find((x) => x.name === '')?.personId ?? null).toBeNull();
  });

  it('a guest link in French reads the unnamed person and its maker as "Quelqu’un"', () => {
    const p = syncHomersLabPerson(db, { externalId: 'hl-new', name: null, role: 'adult' });
    const at = '2026-11-01T10:00:00.000Z';
    db.insert(t.guestLink).values({ id: 'l_new', kind: 'share', personId: p.id, label: 'Friends', tokenHash: 'h'.repeat(64), createdBy: p.id, approvedAt: at, createdAt: at, language: 'fr' }).run();
    const link = db.select().from(t.guestLink).where(eq(t.guestLink.id, 'l_new')).get()!;
    const page = guestViewFor(db, standalone(), link, {}).page();
    expect([page.person?.name, page.sharedBy]).toEqual(['Quelqu’un', 'Quelqu’un']);
    db.update(t.guestLink).set({ language: null }).where(eq(t.guestLink.id, 'l_new')).run();
    const en = guestViewFor(db, standalone(), db.select().from(t.guestLink).where(eq(t.guestLink.id, 'l_new')).get()!, {}).page();
    expect([en.person?.name, en.sharedBy]).toEqual(['Someone', 'Someone']);
  });
});
