// 0016 (money_columns, slice 0.3b, ADR 0016): every amount already there keeps its figure and gets the household's
// currency, the three tables rebuilt for their new caps keep every row (and every row pointing at them), and every
// answer to every seeded viewer is byte for byte what the release before gave (the snapshot under __answers__ was
// written by that release, on the same household). Without a household currency, a database holding an amount does
// not start: the operator is told why, and nothing is changed.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { openDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { today } from '../src/celebrations/dates';
import { GUEST_TOKEN, ORIGIN, fakeWebAuthn, household, sessionCookie, standalone, withDraws, withM4 } from './helpers';

const drizzle = new URL('../drizzle', import.meta.url).pathname;
/** The last migration before `money_columns`. */
const BEFORE = 15;
/** The columns `money_columns` adds: left out when copying the release before's rows. */
const NEW_COLUMNS: Record<string, string[]> = { wish: ['price_currency'], group_gift: ['currency'], draw: ['budget_currency'] };

/**
 * A data folder whose journal stops at `upTo`, and the way to open its database with every migration since (the
 * variable unset, so `openDb` reads drizzle/ itself).
 */
function folder(upTo: number) {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(drizzle, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
  const entries = journal.entries.filter((e) => e.idx <= upTo);
  writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
  for (const e of entries) copyFileSync(join(drizzle, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  const file = join(dir, 'k.sqlite');
  /** The database as the release before left it (only the migrations up to `upTo`), raw. */
  const old = () => {
    process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
    try { openDb(file).$client.close(); } finally { delete process.env.KEEPSAKE_MIGRATIONS_DIR; }
    return new Database(file);
  };
  const cleanup = () => { delete process.env.KEEPSAKE_MIGRATIONS_DIR; rmSync(dir, { recursive: true, force: true }); };
  return { dir, file, old, cleanup };
}

const NOW = '2026-11-01T10:00:00.000Z';
/**
 * The tests' household with money everywhere: a household currency, prices on wishes in every state (a guest sees
 * one, a big one in small units), Sam's pan a group gift with two shares, Mia's bike one with none, and a budget on the
 * Christmas draw. Written only with the columns the release before has.
 */
function seeded(): Db {
  const db = withM4(withDraws(household()));
  db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
  const price = (id: string, priceMinor: number) => db.update(t.wish).set({ priceMinor }).where(eq(t.wish.id, id)).run();
  price('w_alex_tent', 24900); price('w_sam_book', 3500); price('w_mia_slime', 1990); price('w_sug_for_alex', 0);
  price('w_robin_scarf', 99_999_999); price('w_sam_pan', 8000); price('w_robin_lamp', 4500);
  db.insert(t.share).values([
    { id: 's_robin', wishId: 'w_sam_pan', giverId: 'p_robin', amountMinor: 3000, named: 1, createdAt: NOW, updatedAt: NOW },
    { id: 's_alex', wishId: 'w_sam_pan', giverId: 'p_alex', amountMinor: 2000, createdAt: NOW, updatedAt: NOW },
  ]).run();
  db.insert(t.groupGift).values({ wishId: 'w_mia_bike', organizerId: 'p_sam', targetMinor: 30000, currency: 'CHF', state: 'open', createdAt: NOW, updatedAt: NOW }).run();
  db.update(t.draw).set({ budgetMinor: 5000, budgetCurrency: 'CHF' }).where(eq(t.draw.id, 'd_xmas')).run();
  return db;
}

/** Copies every row of `from` into the raw database `to`, the columns both have. */
function copyRows(from: Db, to: Database.Database, dir: string): void {
  const src = join(dir, 'src.sqlite');
  from.$client.exec(`VACUUM INTO '${src}'`);
  to.pragma('foreign_keys = OFF');
  to.exec(`ATTACH DATABASE '${src}' AS src`);
  const tables = to.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'").all() as { name: string }[];
  to.transaction(() => {
    for (const { name } of tables) {
      const theirs = new Set((to.prepare(`select name from pragma_table_info(?, 'src')`).all(name) as { name: string }[]).map((c) => c.name));
      const cols = (to.prepare(`select name from pragma_table_info(?, 'main')`).all(name) as { name: string }[]).map((c) => c.name).filter((c) => theirs.has(c));
      const list = cols.map((c) => `"${c}"`).join(', ');
      to.exec(`INSERT INTO main."${name}" (${list}) SELECT ${list} FROM src."${name}"`);
    }
  })();
  to.exec('DETACH DATABASE src');
  to.pragma('foreign_keys = ON');
}

/** Every row of every table (the columns `money_columns` adds left out), in a fixed order. */
function everyRow(db: Database.Database): Record<string, string[]> {
  const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name").all() as { name: string }[];
  const out: Record<string, string[]> = {};
  for (const { name } of tables) {
    const rows = (db.prepare(`select * from "${name}"`).all() as Record<string, unknown>[]).map((r) => {
      for (const c of NEW_COLUMNS[name] ?? []) delete r[c];
      return JSON.stringify(r, (_k, v: unknown) => (Buffer.isBuffer(v) ? v.toString('hex') : v));
    }).sort();
    if (rows.length) out[name] = rows;
  }
  return out;
}

const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone'];

/** Every answer a GET gives each seeded person and Sam's guest (pictures left out: they hold no amount). */
async function answers(db: Db): Promise<Record<string, unknown>> {
  const built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
  await built.app.ready();
  try {
    const celebrations = db.select({ id: t.celebration.id }).from(t.celebration).all().map((c) => c.id).sort();
    const out: Record<string, unknown> = {};
    const get = async (who: string, url: string, headers: Record<string, string>) => {
      const res = await built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...headers } });
      out[`${who} ${url}`] = { status: res.statusCode, body: res.headers['content-type']?.toString().startsWith('application/json') ? res.json() : res.body };
    };
    for (const p of PEOPLE) {
      const cookie = { cookie: sessionCookie(db, p) };
      for (const url of ['/api/auth/session', '/api/household', '/api/home', '/api/me/settings', '/api/me/passkeys', '/api/celebrations', '/api/calendar', '/api/links', '/api/notices', '/api/push']) await get(p, url, cookie);
      for (const id of PEOPLE) await get(p, `/api/people/${id}`, cookie);
      for (const id of celebrations) for (const tail of ['', '/draw', '/event.ics']) await get(p, `/api/celebrations/${id}${tail}`, cookie);
    }
    const device = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    await get('guest', '/api/guest', { cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam' });
    return out;
  } finally {
    await built.app.close();
  }
}

describe('money_columns', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('keeps every row and every answer of the release before, and gives every amount the household\'s currency', async () => {
    const { dir, file, old, cleanup } = folder(BEFORE);
    try {
      const source = seeded();
      const raw = old();
      copyRows(source, raw, dir);
      const before = everyRow(raw);
      raw.close();
      const db = openDb(file);
      expect(everyRow(db.$client)).toEqual(before);
      expect(db.$client.pragma('foreign_key_check')).toEqual([]);
      // Every amount has the household's currency; no amount, no currency.
      expect(db.$client.prepare('select id, price_minor, price_currency from wish where price_minor is not null or price_currency is not null order by id').all()).toEqual(
        [['w_alex_tent', 24900], ['w_mia_slime', 1990], ['w_robin_lamp', 4500], ['w_robin_scarf', 99_999_999], ['w_sam_book', 3500], ['w_sam_pan', 8000], ['w_sug_for_alex', 0]]
          .map(([id, price_minor]) => ({ id, price_minor, price_currency: 'CHF' })));
      expect(db.$client.prepare('select wish_id, currency from group_gift order by wish_id').all()).toEqual([{ wish_id: 'w_mia_bike', currency: 'CHF' }, { wish_id: 'w_sam_pan', currency: 'CHF' }]);
      expect(db.$client.prepare('select id, budget_minor, budget_currency from draw').all()).toEqual([{ id: 'd_xmas', budget_minor: 5000, budget_currency: 'CHF' }]);
      await expect(JSON.stringify(await answers(db), null, 1)).toMatchFileSnapshot('./__answers__/money-columns.json');
      db.$client.close();
    } finally {
      cleanup();
    }
  });
});
