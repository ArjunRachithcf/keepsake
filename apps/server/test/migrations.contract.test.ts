// The migrations in drizzle/, applied in order, build exactly the database src/db/schema.ts describes, and the latest
// Drizzle snapshot is in sync (`pnpm db:generate` has nothing to add). A released migration never changes.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api';
import { StartRefused, migrate, migrationsDir, openDb } from '../src/db/open';
import * as schema from '../src/db/schema';

function checks(sql: string): string[] {
  const out: string[] = [];
  const re = /\bCHECK\s*\(/gi;
  while (re.exec(sql)) {
    let depth = 1, i = re.lastIndex, quote = false;
    for (; i < sql.length && depth > 0; i++) {
      const c = sql[i];
      if (c === "'") quote = !quote;
      else if (!quote && c === '(') depth++;
      else if (!quote && c === ')') depth--;
    }
    out.push(sql.slice(re.lastIndex, i - 1).replace(/"?\w+"?\."?(\w+)"?/g, '$1').replace(/["`]/g, '').replace(/\s+/g, '').toLowerCase());
  }
  return out.sort();
}

/** Tables, columns, keys, indexes and CHECKs of a database, normalised. */
function describeDb(db: Database.Database) {
  const tables = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name`).all() as { name: string; sql: string }[];
  return Object.fromEntries(tables.map(({ name, sql }) => {
    const q = JSON.stringify(name);
    const cols = (db.prepare(`PRAGMA table_info(${q})`).all() as { type: string }[]).map((c) => ({ ...c, type: c.type.toUpperCase() }));
    const fks = (db.prepare(`PRAGMA foreign_key_list(${q})`).all() as { table: string; from: string; to: string; on_delete: string }[])
      .map((f) => `${f.from}->${f.table}.${f.to} del:${f.on_delete.toUpperCase()}`).sort();
    const idx = (db.prepare(`PRAGMA index_list(${q})`).all() as { name: string; unique: number; origin: string }[]).filter((i) => i.origin !== 'pk')
      .map((i) => `${i.unique ? 'unique' : i.name}(${(db.prepare(`PRAGMA index_info(${JSON.stringify(i.name)})`).all() as { name: string }[]).map((c) => c.name).join(',')})`).sort();
    return [name, { cols, fks, idx, checks: checks(sql) }];
  }));
}

const drizzleDir = fileURLToPath(new URL('../drizzle', import.meta.url));
const fromSql = (statements: string[]) => { const db = new Database(':memory:'); for (const s of statements) db.exec(s); return db; };

describe('migrations', () => {
  it('build the database the Drizzle schema describes, with foreign keys on', async () => {
    const migrated = openDb(':memory:');
    const fromTs = fromSql(await generateSQLiteMigration(await generateSQLiteDrizzleJson({}), await generateSQLiteDrizzleJson(schema)));
    expect(describeDb(migrated.$client)).toEqual(describeDb(fromTs));
    expect(migrated.$client.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('0003 (M4) keeps an M3 database\'s draws: participants, exclusions and sealed rows survive, claims and audit too', () => {
    // The database as M3 left it: only 0000-0002 applied.
    const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
    try {
      mkdirSync(join(dir, 'meta'));
      const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
      const m3 = journal.entries.filter((e) => e.idx <= 2);
      writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: m3 }));
      for (const e of m3) copyFileSync(join(drizzleDir, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
      const file = join(dir, 'k.sqlite');
      process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
      const old = openDb(file);
      const c = old.$client;
      const at = '2026-11-01T10:00:00.000Z';
      c.prepare("insert into person (id, name, role, created_at) values ('p1','A','admin',?),('p2','B','adult',?)").run(at, at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, created_at) values ('c1','X','2026-12-24','pine','yearly',?)").run(at);
      c.prepare("insert into wish (id, person_id, name, position, state, created_at, updated_at) values ('w1','p1','Kite',0,'listed',?,?)").run(at, at);
      c.prepare("insert into claim (id, wish_id, giver_id, quantity, state, created_at, updated_at) values ('cl1','w1','p2',1,'claimed',?,?)").run(at, at);
      c.prepare("insert into draw (id, celebration_id, year, rules_version, created_at, updated_at) values ('d1','c1',2026,1,?,?)").run(at, at);
      c.prepare("insert into draw_participant (id, draw_id, kind, person_id, created_at) values ('dp1','d1','person','p1',?),('dp2','d1','person','p2',?)").run(at, at);
      c.prepare("insert into draw_exclusion (draw_id, a, b) values ('d1','dp1','dp2')").run();
      c.prepare("insert into draw_assignment (draw_id, giver_id, sealed, key_id) values ('d1','dp1',x'00','k'),('d1','dp2',x'01','k')").run();
      c.prepare("insert into audit (id, at, actor_id, action, subject_id) values ('a1',?,'p1','drawn','d1')").run(at);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      const now = openDb(file).$client;
      const n = (table: string) => (now.prepare(`select count(*) n from ${table}`).get() as { n: number }).n;
      expect([n('draw_participant'), n('draw_exclusion'), n('draw_assignment'), n('claim'), n('audit')]).toEqual([2, 1, 2, 1, 1]);
      expect(now.prepare('select guest_id from claim').get()).toEqual({ guest_id: null });
      now.close();
    } finally {
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('0005 (the Gate) keeps an M5 database\'s notices and audit rows (both tables are rebuilt for their new kinds), and dates its admins', () => {
    const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
    try {
      mkdirSync(join(dir, 'meta'));
      const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
      const m5 = journal.entries.filter((e) => e.idx <= 4);
      writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: m5 }));
      for (const e of m5) copyFileSync(join(drizzleDir, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
      const file = join(dir, 'k.sqlite');
      process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
      const c = openDb(file).$client;
      const at = '2026-11-01T10:00:00.000Z';
      c.prepare("insert into person (id, name, role, created_at) values ('p1','A','admin',?),('p2','B','adult',?)").run(at, at);
      c.prepare("insert into notice (id, person_id, kind, subject_id, about_id, day, read_at) values ('n1','p1','remind','c1','p2','2026-12-17',null),('n2','p2','thanked','ty1',null,'2026-12-26',?)").run(at);
      c.prepare("insert into audit (id, at, actor_id, action, subject_id) values ('a1',?,'p1','passkeys_reset','p2'),('a2',?,'p1','link_reissued','l1')").run(at, at);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      const now = openDb(file).$client;
      expect(now.prepare('select id, person_id, kind, about_id, read_at from notice order by id').all()).toEqual([
        { id: 'n1', person_id: 'p1', kind: 'remind', about_id: 'p2', read_at: null }, { id: 'n2', person_id: 'p2', kind: 'thanked', about_id: null, read_at: at }]);
      expect(now.prepare('select id, action from audit order by id').all()).toEqual([{ id: 'a1', action: 'passkeys_reset' }, { id: 'a2', action: 'link_reissued' }]);
      expect(now.prepare('select last_seen_at, admin_until, draws_sealed_at from person where id = ?').get('p1')).toEqual({ last_seen_at: null, admin_until: null, draws_sealed_at: null });
      // Its admins have been admins since they were added; nobody else is one (Gate re-attack B1).
      expect(now.prepare('select id, admin_since from person order by id').all()).toEqual([{ id: 'p1', admin_since: at }, { id: 'p2', admin_since: null }]);
      now.close();
    } finally {
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a migration that rebuilds parent tables keeps every row that points at them (foreign keys off around it)', () => {
    const { file, migrateTo, cleanup } = head();
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      // Something in every table that points at another (`everyRow` leaves out empty tables), and a value in every
      // ON DELETE SET NULL column that points at a rebuilt table: otherwise a lost row or a nulled link would go unseen.
      const links = foreignKeys(c);
      expect(Object.keys(before)).toEqual(expect.arrayContaining([...new Set(links.map((l) => l.table))]));
      for (const l of links.filter((k) => k.on_delete === 'SET NULL' && REBUILT.includes(k.parent))) {
        expect(c.prepare(`select count(*) n from "${l.table}" where "${l.from}" is not null`).get(), `${l.table}.${l.from}`).not.toEqual({ n: 0 });
      }
      // Rebuilt as drizzle-kit writes a rebuild: the four tables most others point at, one after the other.
      const rebuild = REBUILT.flatMap((t) => rebuildSql(c, t));
      c.close();
      migrateTo('rebuild_parents', rebuild);
      const now = openDb(file).$client;
      expect(everyRow(now)).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      cleanup();
      // Against drizzle/ itself (the variable is unset): the rebuild left the schema as it was.
      const reference = openDb(':memory:').$client;
      expect(describeDb(now)).toEqual(describeDb(reference));
      now.close();
    } finally {
      cleanup();
    }
  });

  it('a migration that leaves a row pointing at nothing stops the start and changes nothing', () => {
    const { dir, file, migrateTo, cleanup } = head();
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      const applied = c.prepare('select count(*) n from __drizzle_migrations').get();
      c.close();
      // With foreign keys off nothing cascades: the wish's claims, picture and thank-you would point at nothing.
      migrateTo('orphans', ["DELETE FROM wish WHERE id = 'w1'"]);
      const raw = new Database(file);
      expect(() => migrate(raw, dir)).toThrow(/not migrated.*claim row \d+ -> wish.*Nothing was changed/);
      expect(raw.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(raw.inTransaction).toBe(false);
      expect(everyRow(raw)).toEqual(before);
      expect(raw.prepare('select count(*) n from __drizzle_migrations').get()).toEqual(applied);
      raw.close();
      expect(() => openDb(file)).toThrow(/not migrated/);
    } finally {
      cleanup();
    }
  });

  it('a row that already pointed at nothing is reported as older than the migrations, and stops them', () => {
    const { dir, file, migrateTo, cleanup } = head();
    try {
      openDb(file).$client.close();
      const raw = new Database(file);
      raw.exec("PRAGMA foreign_keys = OFF; INSERT INTO claim (id, wish_id, quantity, state, created_at, updated_at) VALUES ('x', 'gone', 1, 'claimed', 't', 't'); PRAGMA foreign_keys = ON;");
      migrateTo('harmless', ['CREATE TABLE `later` (`id` text PRIMARY KEY NOT NULL);']);
      expect(() => migrate(raw, dir)).toThrow(/not migrated: before the migrations, 1 row\(s\).*claim row \d+ -> wish/);
      expect(raw.prepare("select count(*) n from sqlite_master where name = 'later'").get()).toEqual({ n: 0 });
      expect(raw.pragma('foreign_keys', { simple: true })).toBe(1);
      raw.close();
    } finally {
      cleanup();
    }
  });

  it('a migration chunk with two statements is refused, as drizzle refuses it (a missing statement-breakpoint)', () => {
    const { dir, file, migrateTo, cleanup } = head();
    try {
      openDb(file).$client.close();
      migrateTo('no_breakpoint', ['CREATE TABLE `a` (`id` text PRIMARY KEY NOT NULL); CREATE TABLE `b` (`id` text PRIMARY KEY NOT NULL);']);
      const raw = new Database(file);
      expect(() => migrate(raw, dir)).toThrow(/more than one statement/);
      expect(raw.prepare("select count(*) n from sqlite_master where name in ('a', 'b')").get()).toEqual({ n: 0 });
      expect(raw.pragma('foreign_keys', { simple: true })).toBe(1);
      raw.close();
    } finally {
      cleanup();
    }
  });

  it('nothing to apply: foreign keys stay on and the start does not check every row again', () => {
    const { dir, file, cleanup } = head();
    try {
      openDb(file).$client.close();
      const raw = new Database(file);
      raw.pragma('foreign_keys = ON');
      raw.exec('PRAGMA foreign_keys = OFF; INSERT INTO claim (id, wish_id, quantity, state, created_at, updated_at) VALUES (\'x\', \'gone\', 1, \'claimed\', \'t\', \'t\'); PRAGMA foreign_keys = ON;');
      expect(() => migrate(raw, dir)).not.toThrow();
      expect(raw.pragma('foreign_keys', { simple: true })).toBe(1);
      raw.close();
    } finally {
      cleanup();
    }
  });

  it('0016 (money_columns) rebuilds group_gift, share and draw keeping every row and every row pointing at them', () => {
    const { file, cleanup } = head(15);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("insert into setting (key, value) values ('currency', 'CHF')").run();
      c.prepare("update wish set price_minor = 2500 where id = 'w1'").run();
      c.prepare("update draw set budget_minor = 99999999 where id = 'd1'").run();
      const before = everyRow(c, FILLED);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0016 comes next
      const now = openDb(file).$client;
      // And enum_rebuild (0017), which comes after it in drizzle/, adds question.kind.
      const NEW: Record<string, string> = { wish: 'price_currency', group_gift: 'currency', draw: 'budget_currency', question: 'kind' };
      const after = Object.fromEntries(Object.entries(everyRow(sansLater(now), LATER)).map(([table, rows]) => [table, NEW[table]
        ? rows.map((r) => { const o = JSON.parse(r) as Record<string, unknown>; delete o[NEW[table]!]; return JSON.stringify(o); }).sort() : rows]));
      expect(after).toEqual(before);
      expect(now.prepare('select id, price_currency from wish order by id').all()).toEqual([{ id: 'w1', price_currency: 'CHF' }, { id: 'w2', price_currency: null }]);
      expect(now.prepare('select currency from group_gift').all()).toEqual([{ currency: 'CHF' }]);
      expect(now.prepare('select budget_currency from draw').all()).toEqual([{ budget_currency: 'CHF' }]);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      // The new caps hold: 100,000,000,000 minor units, not one more.
      expect(() => now.prepare("update draw set budget_minor = 100000000000 where id = 'd1'").run()).not.toThrow();
      expect(() => now.prepare("update draw set budget_minor = 100000000001 where id = 'd1'").run()).toThrow(/draw_budget/);
      expect(() => now.prepare("update share set amount_minor = 100000000001").run()).toThrow(/share_amount/);
      expect(() => now.prepare("update group_gift set target_minor = 100000000001").run()).toThrow(/group_gift_target/);
      expect(() => now.prepare("update draw set budget_currency = null where id = 'd1'").run()).toThrow(/draw_budget_currency/);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0017 (enum_rebuild) rebuilds audit, celebration, notice, wish and question keeping every row and every row pointing at them', () => {
    const { file, cleanup } = head(16);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("insert into setting (key, value) values ('currency', 'CHF')").run();
      c.prepare("update wish set price_minor = 2500, price_currency = 'CHF' where id = 'w1'").run();
      c.prepare("insert into audit (id, at, actor_id, action, subject_id) values ('a1', '2026-11-01T10:00:00.000Z', 'p1', 'drawn', 'd1')").run();
      // The CHECKs as they were: the new values are refused before.
      expect(() => c.prepare("update wish set state = 'removed' where id = 'w1'").run()).toThrow(/wish_state/);
      expect(() => c.prepare("update celebration set recurrence = 'movable' where id = 'c1'").run()).toThrow(/celebration_recurrence/);
      expect(() => c.prepare("update notice set kind = 'later_kind'").run()).toThrow(/notice_kind/);
      expect(() => c.prepare("update audit set action = 'later_action'").run()).toThrow(/audit_action/);
      const before = everyRow(c, FILLED);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0017 comes next
      const now = openDb(file).$client;
      const after = everyRow(sansLater(now), LATER);
      // Every question so far is anonymous; nothing else changed, in any table.
      expect(now.prepare('select id, kind from question order by id').all()).toEqual([{ id: 'q1', kind: 'anonymous' }, { id: 'q2', kind: 'anonymous' }]);
      after.question = after.question!.map((r) => { const o = JSON.parse(r) as Record<string, unknown>; delete o.kind; return JSON.stringify(o); }).sort();
      expect(after).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      // The new CHECKs: the tombstones, movable dates and the two question kinds are stored; anything else is not.
      for (const state of schema.WISH_STATES) expect(() => now.prepare('update wish set state = ? where id = ?').run(state, 'w2')).not.toThrow();
      expect(() => now.prepare("update wish set state = 'gone' where id = 'w2'").run()).toThrow(/wish_state/);
      expect(() => now.prepare("update celebration set recurrence = 'movable' where id = 'c1'").run()).not.toThrow();
      expect(() => now.prepare("update celebration set recurrence = 'monthly' where id = 'c1'").run()).toThrow(/celebration_recurrence/);
      expect(() => now.prepare("update question set kind = 'named' where id = 'q1'").run()).not.toThrow();
      expect(() => now.prepare("update question set kind = 'open' where id = 'q1'").run()).toThrow(/question_kind/);
      // A price and its currency come together (ADR 0016).
      expect(() => now.prepare("update wish set price_currency = null where id = 'w1'").run()).toThrow(/wish_price_currency/);
      expect(() => now.prepare("update wish set price_currency = 'CHF' where id = 'w2'").run()).toThrow(/wish_price_currency/);
      // notice.kind and audit.action are checked in TypeScript from now on (ADR 0021): the database takes a later kind.
      expect(() => now.prepare("update notice set kind = 'later_kind'").run()).not.toThrow();
      expect(() => now.prepare("update audit set action = 'later_action'").run()).not.toThrow();
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0018 (kid_removal) adds who removed a wish, when and from which state, empty on every row, keeping every row; removing that person keeps the wish', () => {
    const { file, cleanup } = head(17);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("update wish set state = 'removed' where id = 'w2'").run();
      const before = everyRow(c, FILLED);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0018 comes next
      const now = openDb(file).$client;
      expect(everyRow(sansLater(now), LATER)).toEqual(before);
      expect(now.prepare('select id, removed_at, removed_by, removed_from from wish order by id').all())
        .toEqual([{ id: 'w1', removed_at: null, removed_by: null, removed_from: null }, { id: 'w2', removed_at: null, removed_by: null, removed_from: null }]);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      // Who removed it is a person; when they go, the wish stays, with nobody named.
      now.prepare("update wish set removed_at = '2026-12-01T10:00:00.000Z', removed_by = 'k1' where id = 'w2'").run();
      expect(() => now.prepare("update wish set removed_by = 'nobody' where id = 'w2'").run()).toThrow(/FOREIGN KEY/);
      now.prepare("delete from person where id = 'k1'").run();
      expect(now.prepare("select state, removed_at, removed_by from wish where id = 'w2'").get()).toEqual({ state: 'removed', removed_at: '2026-12-01T10:00:00.000Z', removed_by: null });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0019 (opened_week) starts standalone people\'s last visit from their sessions\' last request, keeps any it had, and adds an empty week before it', () => {
    const { file, cleanup } = head(18);
    try {
      const c = openDb(file).$client;
      const at = (d: number) => `2026-12-${String(d).padStart(2, '0')}T10:00:00.000Z`;
      c.prepare("insert into person (id, name, role, created_at, last_seen_at) values ('p1','A','admin',?,null),('p2','B','adult',?,null),('p3','C','adult',?,?)").run(at(1), at(1), at(1), at(9));
      const session = c.prepare("insert into session (id, person_id, created_at, last_seen_at, expires_at) values (?, ?, ?, ?, '2999-01-01T00:00:00.000Z')");
      session.run('s1', 'p1', at(2), at(20));
      session.run('s2', 'p1', at(3), at(22));
      session.run('s3', 'p3', at(3), at(24));
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0019 comes next
      const now = openDb(file).$client;
      // A's latest session; B, who never opened it, stays unseen; C (marked before, as under HomersLab) keeps its own.
      expect(now.prepare('select id, last_seen_at, seen_week_before from person order by id').all()).toEqual([
        { id: 'p1', last_seen_at: at(22), seen_week_before: null }, { id: 'p2', last_seen_at: null, seen_week_before: null }, { id: 'p3', last_seen_at: at(9), seen_week_before: null }]);
      expect(now.prepare('select count(*) as n from session').get()).toEqual({ n: 3 });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0021 (prices_own_currency) notes once when prices began to keep their own currency, changing no row', () => {
    const { file, cleanup } = head(20);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("insert into setting (key, value) values ('currency', 'CHF')").run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0021 comes next
      const now = openDb(file).$client;
      const from = (now.prepare("select value from setting where key = 'prices_own_from'").get() as { value: string }).value;
      // written as a wish's created_at is, so the two compare as text (money/odd-prices.ts)
      expect(from).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(everyRow(sansLater(now), joined({ celebration: ['time_zone'] }, SINCE_0024, SINCE_0025, SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0022 (fx_rate) adds an empty table for the exchange rates, changing no row; a rate is positive', () => {
    const { file, cleanup } = head(21);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0022 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select count(*) as n from fx_rate').get()).toEqual({ n: 0 });
      expect(everyRow(now, joined({ celebration: ['time_zone'] }, SINCE_0024, SINCE_0025, SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      const rate = now.prepare("insert into fx_rate (code, per_eur, as_of, fetched_at) values ('CHF', ?, '2026-12-24', '2026-12-28T05:00:00.000Z')");
      expect(() => rate.run(0)).toThrow(/CHECK constraint failed: fx_rate_per_eur/);
      expect(() => rate.run(-0.92)).toThrow(/CHECK constraint failed/);
      rate.run(0.9249);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0023 (celebration_zone) gives every celebration the household\'s zone (null), changing no row', () => {
    const { file, cleanup } = head(22);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0023 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select id, time_zone from celebration order by id').all()).toEqual([{ id: 'c0', time_zone: null }, { id: 'c1', time_zone: null }]);
      expect(everyRow(now, joined({ celebration: ['time_zone'] }, SINCE_0024, SINCE_0025, SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0024 (suggestions) adds who said yes or no to a wish, when, the word and the state it was declined from, empty on every row, changing no row; removing that person keeps the wish', () => {
    const { file, cleanup } = head(23);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0024 comes next
      const now = openDb(file).$client;
      const empty = { decided_at: null, decided_by: null, decline_word: null, declined_from: null };
      expect(now.prepare('select id, decided_at, decided_by, decline_word, declined_from from wish order by id').all()).toEqual([{ id: 'w1', ...empty }, { id: 'w2', ...empty }]);
      expect(everyRow(now, joined(SINCE_0024, SINCE_0025, SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      // Who said no is a person; when they go, the declined wish stays, with nobody named.
      now.prepare("update wish set state = 'declined', declined_from = 'suggested', decided_at = '2026-12-01T10:00:00.000Z', decided_by = 'k1' where id = 'w2'").run();
      expect(() => now.prepare("update wish set decided_by = 'nobody' where id = 'w2'").run()).toThrow(/FOREIGN KEY/);
      now.prepare("delete from person where id = 'k1'").run();
      expect(now.prepare("select state, declined_from, decided_by from wish where id = 'w2'").get()).toEqual({ state: 'declined', declined_from: 'suggested', decided_by: null });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0025 (kept_people) marks the kids who never signed in as kept, and nobody else; nobody is asked about anyone; removing the kept person clears the question', () => {
    const { file, cleanup } = head(24);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      // a second kid who signs in (a passkey), one the edge brings, and one who signed in and whose passkeys a reset
      // removed (seen, no passkey now): none is kept
      const at = '2026-11-01T10:00:00.000Z';
      c.prepare("insert into person (id, name, role, created_at) values ('k2','D','kid',?),('k3','E','kid',?),('k4','F','kid',?)").run(at, at, at);
      c.prepare("update person set external_id = 'edge-e' where id = 'k3'").run();
      c.prepare("update person set last_seen_at = ? where id = 'k4'").run(at);
      c.prepare("insert into passkey (id, person_id, public_key, label, created_at) values ('pk-k2','k2',x'01','Phone',?)").run(at);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0025 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select id, kept, join_candidate_of from person order by id').all()).toEqual([
        { id: 'k1', kept: 1, join_candidate_of: null }, { id: 'k2', kept: 0, join_candidate_of: null }, { id: 'k3', kept: 0, join_candidate_of: null },
        { id: 'k4', kept: 0, join_candidate_of: null }, { id: 'p1', kept: 0, join_candidate_of: null }, { id: 'p2', kept: 0, join_candidate_of: null },
      ]);
      expect(everyRow(now, joined(SINCE_0025, SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.prepare("update person set join_candidate_of = 'k1' where id = 'p2'").run();
      expect(() => now.prepare("update person set join_candidate_of = 'nobody' where id = 'p2'").run()).toThrow(/FOREIGN KEY/);
      now.prepare("delete from person where id = 'k1'").run();
      expect(now.prepare("select join_candidate_of from person where id = 'p2'").get()).toEqual({ join_candidate_of: null });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0026 (kid_acts) adds what a wish and a profile read before a kid\'s change, empty on every row, changing no row', () => {
    const { file, cleanup } = head(25);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("insert into profile (person_id, likes_json) values ('p1', '[\"Kites\"]')").run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0026 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select before_json from wish').all().every((r) => (r as { before_json: unknown }).before_json === null)).toBe(true);
      expect(now.prepare('select person_id, before_json from profile order by person_id').all()).toEqual([{ person_id: 'k1', before_json: null }, { person_id: 'p1', before_json: null }]);
      expect(everyRow(now, joined(SINCE_0026, SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0028 (was_suggestion) marks the wishes that came from a suggestion, as far as the rows tell, changing no other column', () => {
    const { file, cleanup } = head(27);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const at = '2026-11-01T10:00:00.000Z';
      const wish = c.prepare("insert into wish (id, person_id, name, position, state, added_by, created_at, updated_at, decided_at, declined_from, removed_at, removed_from) values (?,'k1',?,?,?,?,?,?,?,?,?,?)");
      // came from a suggestion: one still; said yes to by the kid, waiting; listed after a yes; declined from either
      // state; removed by the kid while waiting; brought back after a parent's no (its decision cleared, the audit kept)
      wish.run('s_open', 'Open', 10, 'suggested', 'p2', at, at, null, null, null, null);
      wish.run('s_wait', 'Waiting', 11, 'awaiting_parent', 'p2', at, at, at, null, null, null);
      wish.run('s_list', 'Listed', 12, 'listed', 'p2', at, at, at, null, null, null);
      wish.run('s_no', 'Said no', 13, 'declined', 'p2', at, at, at, 'suggested', null, null);
      wish.run('s_no2', 'Said no waiting', 14, 'declined', 'p2', at, at, at, 'awaiting_parent', null, null);
      wish.run('s_gone', 'Removed', 15, 'removed', 'p2', at, at, null, null, at, 'awaiting_parent');
      wish.run('s_back', 'Brought back, listed', 16, 'listed', 'p2', at, at, null, null, null, null);
      c.prepare("insert into audit (id, at, actor_id, action, subject_id) values ('a_no', ?, 'p1', 'wish_said_no', 's_back'), ('a_back', ?, 'p1', 'wish_brought_back', 's_back')").run(at, at);
      // not one: a parent's (listed at once, never decided on); the kid's own, waiting, said yes to, or said no to; a
      // suggestion's adder gone (nobody to hide); a no in the audit trail on the kid's own wish
      wish.run('k_parent', 'Parent\'s', 17, 'listed', 'p1', at, at, null, null, null, null);
      wish.run('k_own', 'Own', 18, 'awaiting_parent', 'k1', at, at, null, null, null, null);
      wish.run('k_yes', 'Own, yes', 19, 'listed', 'k1', at, at, at, null, null, null);
      wish.run('k_no', 'Own, no', 20, 'declined', 'k1', at, at, at, 'awaiting_parent', null, null);
      wish.run('k_nobody', 'Nobody', 21, 'suggested', null, at, at, null, null, null, null);
      c.prepare("insert into audit (id, at, actor_id, action, subject_id) values ('a_own', ?, 'p1', 'wish_said_no', 'k_yes')").run(at);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0028 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select id from wish where was_suggestion = 1 order by id').all().map((r) => (r as { id: string }).id))
        .toEqual(['s_back', 's_gone', 's_list', 's_no', 's_no2', 's_open', 's_wait']);
      expect(now.prepare('select count(*) n from wish where was_suggestion not in (0, 1)').get()).toEqual({ n: 0 });
      expect(everyRow(now, joined(SINCE_0028, SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0029 (hold_for) adds who will get a suggestion if it is a yes, empty on every row, changing no row; removing that person keeps the suggestion', () => {
    const { file, cleanup } = head(28);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const at = '2026-11-01T10:00:00.000Z';
      c.prepare("insert into wish (id, person_id, name, position, state, added_by, created_at, updated_at, was_suggestion) values ('s1','k1','Kite',5,'suggested','p2',?,?,1)").run(at, at);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0029 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select count(*) n from wish where hold_for is not null').get()).toEqual({ n: 0 });
      expect(everyRow(now, joined(SINCE_0029, SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      // Who will get it is a person; when they go, the suggestion stays, held for nobody.
      now.prepare("update wish set hold_for = 'p2' where id = 's1'").run();
      expect(() => now.prepare("update wish set hold_for = 'nobody' where id = 's1'").run()).toThrow(/FOREIGN KEY/);
      now.prepare("delete from claim where giver_id = 'p2'").run();
      now.prepare("delete from person where id = 'p2'").run();
      expect(now.prepare("select state, hold_for from wish where id = 's1'").get()).toEqual({ state: 'suggested', hold_for: null });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0030 (nickname) adds an empty table of what someone calls a person, changing no row; nobody names themselves, and either person leaving takes it', () => {
    const { file, cleanup } = head(29);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0030 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select count(*) n from nickname').get()).toEqual({ n: 0 });
      expect(everyRow(now, joined(SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      const name = now.prepare('insert into nickname (viewer_id, person_id, name) values (?, ?, ?)');
      name.run('k1', 'p2', 'Papa');
      name.run('p1', 'p2', 'Big brother');
      expect(() => name.run('k1', 'k1', 'Me')).toThrow(/nickname_not_self/);
      expect(() => name.run('k1', 'p2', 'Dad')).toThrow(/UNIQUE|PRIMARY/);
      expect(() => name.run('k1', 'nobody', 'Ghost')).toThrow(/FOREIGN KEY/);
      now.prepare("delete from nickname where viewer_id = 'p1'").run();
      now.prepare('delete from manager').run();
      now.prepare("delete from person where id = 'k1'").run();
      expect(now.prepare('select count(*) n from nickname').get()).toEqual({ n: 0 });
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0031 (claims_more) adds how a claim goes, when it was bought, arrived and asked about, changing no row; a claim already bought was bought on the day it last changed', () => {
    const { file, cleanup } = head(30);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("update claim set state = 'bought', updated_at = '2026-12-02T23:30:00.000Z' where id = 'cl1'").run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0031 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, joined(SINCE_0031, SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.prepare('select id, how, bought_on, arrived_at, asked_on, asks from claim order by id').all()).toEqual([
        { id: 'cl1', how: null, bought_on: '2026-12-02', arrived_at: null, asked_on: null, asks: 0 },
        { id: 'cl2', how: null, bought_on: null, arrived_at: null, asked_on: null, asks: 0 },
      ]);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0032 (claim_with) adds an empty table of who gives a claim with its giver, changing no row', () => {
    const { file, cleanup } = head(31);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0032 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, joined(SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.prepare('select count(*) n from claim_with').get()).toEqual({ n: 0 });
      // one row per claim and person; it goes with its claim
      const at = '2026-12-01T10:00:00.000Z';
      now.prepare("insert into claim_with (id, claim_id, person_id, named, added_at) values ('cw1','cl1','p1',0,?)").run(at);
      expect(() => now.prepare("insert into claim_with (id, claim_id, person_id, named, added_at) values ('cw2','cl1','p1',0,?)").run(at)).toThrow(/UNIQUE/);
      expect(() => now.prepare("insert into claim_with (id, claim_id, person_id, named, added_at) values ('cw3','cl2','p1',2,?)").run(at)).toThrow(/claim_with_named/);
      now.prepare("delete from claim where id = 'cl1'").run();
      expect(now.prepare('select count(*) n from claim_with').get()).toEqual({ n: 0 });
      // who added them stays a link to person, emptied when they go
      now.prepare("insert into person (id, name, role, created_at) values ('p9','D','adult',?)").run(at);
      now.prepare("insert into claim_with (id, claim_id, person_id, named, added_at, added_by) values ('cw4','cl2','p1',0,?,'p9')").run(at);
      now.prepare("delete from person where id = 'p9'").run();
      expect(now.prepare("select added_by from claim_with where id = 'cw4'").get()).toEqual({ added_by: null });
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0033 (answers) adds whom an answer is for and when it was changed, empty on every row, changing no row', () => {
    const { file, cleanup } = head(32);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("update question set state = 'answered', answer = 'Wool', answered_at = '2026-11-03T10:00:00.000Z' where id = 'q2'").run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0033 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, joined(SINCE_0033, SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.prepare('select id, kind, answer_to, answer_edited_at from question order by id').all()).toEqual([
        { id: 'q1', kind: 'anonymous', answer_to: null, answer_edited_at: null },
        { id: 'q2', kind: 'anonymous', answer_to: null, answer_edited_at: null },
      ]);
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0034 (thank_you_picture) adds a table for a thank-you\'s photo or drawing, changing no row; it goes with its thank-you', () => {
    const { file, cleanup } = head(33);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0034 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, joined(SINCE_0035, SINCE_0037))).toEqual(before);
      expect(now.prepare('select count(*) n from thank_you_picture').get()).toEqual({ n: 0 });
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      now.prepare("insert into thank_you_picture (thank_you_id, id, jpeg) values ('ty1', 'tp1', x'ffd8ffd9')").run();
      expect(() => now.prepare("insert into thank_you_picture (thank_you_id, id, jpeg) values ('ty1', 'tp2', x'ffd8ffd9')").run()).toThrow(/UNIQUE|PRIMARY/);
      expect(() => now.prepare("insert into thank_you_picture (thank_you_id, id, jpeg) values ('nothing', 'tp3', x'ffd8ffd9')").run()).toThrow(/FOREIGN KEY/);
      now.prepare("delete from thank_you where id = 'ty1'").run();
      expect(now.prepare('select count(*) n from thank_you_picture').get()).toEqual({ n: 0 });
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0035 (celebrated) says who is celebrated: everyone, but those a birthday kept for its draw, who join in and whose wishes for it are for any time', () => {
    const { file, cleanup } = head(34);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const at = '2026-11-01T10:00:00.000Z';
      // p1's birthday, with p2 kept on it by its draw (migration 0009); k2's birthday made one with it (merged into it)
      c.prepare("insert into person (id, name, role, created_at) values ('k2','D','kid',?)").run(at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at, birthday_of) values ('b1','A’s birthday','2026-05-02','berry','yearly','p1',?,'p1')").run(at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at, birthday_of, merged_into) values ('b2','D’s birthday','2026-05-02','berry','yearly','p1',?,'k2','b1')").run(at);
      c.prepare("insert into celebration_person (celebration_id, person_id) values ('b1','p1'),('b1','p2'),('b1','k2')").run();
      c.prepare("insert into draw (id, celebration_id, year, rules_version, created_at, updated_at) values ('d2','b1',2026,1,?,?)").run(at, at);
      const wish = c.prepare("insert into wish (id, person_id, celebration_id, name, position, state, added_by, created_at, updated_at) values (?,?,'b1',?,?,'listed',?,?,?)");
      wish.run('wb1', 'p1', 'Lamp', 5, 'p1', at, at);
      wish.run('wb2', 'p2', 'Mug', 5, 'p2', at, at);
      wish.run('wb3', 'k2', 'Ball', 5, 'k2', at, at);
      c.prepare("insert into claim (id, wish_id, giver_id, quantity, state, created_at, updated_at) values ('clb2','wb2','p1',1,'claimed',?,?)").run(at, at);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0035 comes next
      const now = openDb(file).$client;
      // nothing else changes but the joiner's wish, now for any time (its claim stays)
      const moved = (row: string) => row.replace('"id":"wb2","person_id":"p2","celebration_id":"b1"', '"id":"wb2","person_id":"p2","celebration_id":null');
      expect(everyRow(now, joined(SINCE_0035, SINCE_0037))).toEqual({ ...before, wish: before.wish!.map(moved) });
      expect(now.prepare('select celebration_id, person_id, role from celebration_person order by celebration_id, person_id').all()).toEqual([
        { celebration_id: 'b1', person_id: 'k2', role: 'celebrated' },
        { celebration_id: 'b1', person_id: 'p1', role: 'celebrated' },
        { celebration_id: 'b1', person_id: 'p2', role: 'joins' },
        { celebration_id: 'c1', person_id: 'p1', role: 'celebrated' },
        { celebration_id: 'c1', person_id: 'p2', role: 'celebrated' },
      ]);
      expect(now.prepare("select id, celebration_id from wish where id in ('wb1','wb2','wb3','w1') order by id").all()).toEqual([
        { id: 'w1', celebration_id: 'c1' }, { id: 'wb1', celebration_id: 'b1' }, { id: 'wb2', celebration_id: null }, { id: 'wb3', celebration_id: 'b1' },
      ]);
      expect(now.prepare("select state from claim where id = 'clb2'").get()).toEqual({ state: 'claimed' });
      // a new row is celebrated unless it says otherwise
      now.prepare("insert into celebration_person (celebration_id, person_id) values ('c0','p1')").run();
      expect(now.prepare("select role from celebration_person where celebration_id = 'c0'").get()).toEqual({ role: 'celebrated' });
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0036 (celebration_date) adds a table for a movable celebration\'s date each year, changing no row; it goes with its celebration', () => {
    const { file, cleanup } = head(35);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0036 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, SINCE_0037)).toEqual(before);
      expect(now.prepare('select count(*) n from celebration_date').get()).toEqual({ n: 0 });
      expect(now.pragma('foreign_keys', { simple: true })).toBe(1);
      const add = (year: number, date: string, source = 'host', id = 'c1') => now.prepare('insert into celebration_date (celebration_id, year, date, source) values (?, ?, ?, ?)').run(id, year, date, source);
      add(2027, '2027-03-28');
      expect(() => add(2027, '2027-04-04')).toThrow(/UNIQUE|PRIMARY/);
      expect(() => add(2028, '2027-04-16')).toThrow(/CHECK constraint failed: celebration_date_year/);
      expect(() => add(2028, '2028-04-16', 'guess')).toThrow(/CHECK constraint failed: celebration_date_source/);
      expect(() => add(2028, '2028-04-16', 'host', 'nothing')).toThrow(/FOREIGN KEY/);
      ['calendar', 'rule', 'table'].forEach((source, i) => add(2029 + i, `${2029 + i}-04-01`, source));
      now.prepare("update celebration set recurrence = 'movable' where id = 'c1'").run();
      now.prepare("delete from celebration where id = 'c1'").run();
      expect(now.prepare('select count(*) n from celebration_date').get()).toEqual({ n: 0 });
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0037 (festival) adds a movable celebration\'s festival, none so far, and marks every yearly one but birthdays to be checked once', () => {
    const { file, cleanup } = head(36);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const at = new Date().toISOString();
      // a birthday (yearly, its person's), one merged into it, and a movable one: none is checked
      c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at, birthday_of) values ('cb','B','2016-05-04','pine','yearly','p1',?,'p2')").run(at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at, merged_into) values ('cm','M','2016-05-04','pine','yearly','p1',?,'cb')").run(at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at) values ('cv','Easter','2026-04-05','gold','movable','p1',?)").run(at);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0037 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, joined({ celebration: ['festival', 'festival_offer'] }, SINCE_0038))).toEqual(before);
      const rows = now.prepare('select id, festival, festival_offer from celebration order by id').all();
      expect(rows).toEqual([
        { id: 'c0', festival: null, festival_offer: null },
        { id: 'c1', festival: null, festival_offer: 'due' },
        { id: 'cb', festival: null, festival_offer: null },
        { id: 'cm', festival: null, festival_offer: null },
        { id: 'cv', festival: null, festival_offer: null },
      ]);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('0038 (holidays) adds the public calendars\' tables and a fixed date\'s country, changing no row; a calendar\'s dates go with its country', () => {
    const { file, cleanup } = head(37);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0038 comes next
      const now = openDb(file).$client;
      expect(everyRow(now, SINCE_0038)).toEqual(before);
      expect(now.prepare('select country from celebration_date').all()).toEqual([{ country: null }]);
      expect(now.prepare('select count(*) n from holiday_feed').get()).toEqual({ n: 0 });
      now.prepare("insert into holiday_feed (country, rank) values ('SG', 1)").run();
      const add = (festival: string, year: number, date: string, country = 'SG') => now.prepare('insert into holiday_date (country, festival, year, date) values (?, ?, ?, ?)').run(country, festival, year, date);
      add('diwali', 2027, '2027-10-29');
      expect(() => add('diwali', 2027, '2027-10-30')).toThrow(/UNIQUE|PRIMARY/);
      expect(() => add('holi', 2028, '2027-03-22')).toThrow(/CHECK constraint failed: holiday_date_year/);
      expect(() => add('holi', 2027, '2027-03-22', 'FR')).toThrow(/FOREIGN KEY/);
      now.prepare("update celebration_date set source = 'calendar', fetched_at = '2026-12-30T05:00:00.000Z', country = 'SG' where celebration_id = 'c1'").run();
      now.prepare("delete from holiday_feed where country = 'SG'").run();
      expect(now.prepare('select count(*) n from holiday_date').get()).toEqual({ n: 0 });
      // a date fixed from a calendar stays with its celebration, its country kept
      expect(now.prepare('select source, country from celebration_date').all()).toEqual([{ source: 'calendar', country: 'SG' }]);
      expect(now.pragma('foreign_key_check')).toEqual([]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it.each([
    ['a price stored without its currency', 'price_minor = 2500, price_currency = null', /1 wish price\(s\) without a currency and 0 wish currency\(ies\) without a price/],
    ['a currency stored without a price', "price_minor = null, price_currency = 'CHF'", /0 wish price\(s\) without a currency and 1 wish currency\(ies\) without a price/],
  ])('0017 does not start, with a written message, and changes nothing, on %s; the migration alone stops on its CHECK', (_what, set, message) => {
    const { file, cleanup } = head(16);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare(`update wish set ${set} where id = 'w1'`).run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      let refused: unknown;
      try { openDb(file); } catch (e) { refused = e; }
      expect(refused).toBeInstanceOf(StartRefused);
      expect((refused as Error).message).toMatch(message);
      const raw = new Database(file);
      expect(everyRow(raw)).toEqual(before);
      // Without the check in front (migrate on its own), the CHECK stops it, rolled back: the guard is the database's.
      expect(() => migrate(raw, migrationsDir())).toThrow(/wish_price_currency/);
      expect(everyRow(raw)).toEqual(before);
      expect(raw.prepare("select count(*) n from pragma_table_info('question') where name = 'kind'").get()).toEqual({ n: 0 });
      raw.close();
    } finally {
      cleanup();
    }
  });

  it.each([
    ['a wish price', "delete from group_gift; update wish set price_minor = 2500 where id = 'w1'", /1 wish price\(s\), 0 group gift\(s\) and 0 draw budget\(s\)/],
    ['a group gift', null, /0 wish price\(s\), 1 group gift\(s\) and 0 draw budget\(s\)/],
    ['a draw budget', "update draw set budget_minor = 5000 where id = 'd1'", /0 wish price\(s\), 1 group gift\(s\) and 1 draw budget\(s\)/],
  ])('before 0016, %s and no household currency stops the start, and nothing changes', (_what, extra, message) => {
    const { file, cleanup } = head(15);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      if (extra) c.exec(extra);
      if (!extra) c.prepare("update wish set price_minor = null").run();
      const before = everyRow(c);
      const applied = c.prepare('select count(*) n from __drizzle_migrations').get();
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      expect(() => openDb(file)).toThrow(message);
      expect(() => openDb(file)).toThrow(/has no currency.*set the household's currency.*Nothing was changed/);
      const raw = new Database(file);
      expect(everyRow(raw)).toEqual(before);
      expect(raw.prepare('select count(*) n from __drizzle_migrations').get()).toEqual(applied);
      expect(raw.prepare("select count(*) n from pragma_table_info('wish') where name = 'price_currency'").get()).toEqual({ n: 0 });
      raw.close();
    } finally {
      cleanup();
    }
  });

  it('before 0016, a household currency that is no ISO 4217 code (taken before codes were checked) stops the start too', () => {
    const { file, cleanup } = head(15);
    try {
      const c = openDb(file).$client;
      seedChildren(c);
      c.prepare("insert into setting (key, value) values ('currency', 'XYZ')").run();
      const before = everyRow(c);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR;
      let refused: unknown;
      try { openDb(file); } catch (e) { refused = e; }
      expect(refused).toBeInstanceOf(StartRefused);
      expect((refused as Error).message).toMatch(/the household's currency, "XYZ", is not an ISO 4217 code.*Nothing was changed/);
      const raw = new Database(file);
      expect(everyRow(raw)).toEqual(before);
      expect(raw.prepare("select count(*) n from pragma_table_info('wish') where name = 'price_currency'").get()).toEqual({ n: 0 });
      raw.close();
    } finally {
      cleanup();
    }
  });

  it('before 0016, no amount and no household currency: it migrates, and nothing has a currency', () => {
    const { file, cleanup } = head(15);
    try {
      const c = openDb(file).$client;
      const at = '2026-11-01T10:00:00.000Z';
      c.prepare("insert into person (id, name, role, created_at) values ('p1','A','admin',?)").run(at);
      c.prepare("insert into celebration (id, name, date, poster, recurrence, created_at) values ('c1','X','2026-12-24','pine','yearly',?)").run(at);
      c.prepare("insert into wish (id, person_id, name, position, state, created_at, updated_at) values ('w1','p1','Kite',0,'listed',?,?)").run(at, at);
      c.prepare("insert into draw (id, celebration_id, year, rules_version, created_at, updated_at) values ('d1','c1',2026,1,?,?)").run(at, at);
      c.close();
      delete process.env.KEEPSAKE_MIGRATIONS_DIR; // drizzle/ itself from here: 0016 comes next
      const now = openDb(file).$client;
      expect(now.prepare('select price_currency from wish').all()).toEqual([{ price_currency: null }]);
      expect(now.prepare('select budget_currency from draw').all()).toEqual([{ budget_currency: null }]);
      now.close();
    } finally {
      cleanup();
    }
  });

  it('the latest snapshot is in sync with the schema', async () => {
    const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number }[] };
    const snapshot = JSON.parse(readFileSync(join(drizzleDir, 'meta', `${String(journal.entries.at(-1)!.idx).padStart(4, '0')}_snapshot.json`), 'utf8'));
    expect(await generateSQLiteMigration(snapshot, await generateSQLiteDrizzleJson(schema, snapshot.id))).toEqual([]);
  });
});

/**
 * A data folder at the head of drizzle/, and a way to add one more migration to its journal (as `pnpm db:generate`
 * would, the next number and a later `when`).
 */
function head(upTo = Infinity) {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string; when: number; version: string; breakpoints: boolean }[] };
  journal.entries = journal.entries.filter((e) => e.idx <= upTo);
  for (const e of journal.entries) copyFileSync(join(drizzleDir, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify(journal));
  process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
  const migrateTo = (name: string, statements: string[]) => {
    const last = journal.entries.at(-1)!;
    const tag = `${String(last.idx + 1).padStart(4, '0')}_${name}`;
    writeFileSync(join(dir, `${tag}.sql`), statements.join('--> statement-breakpoint\n'));
    journal.entries.push({ ...last, idx: last.idx + 1, tag, when: last.when + 1000 });
    writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify(journal));
  };
  // Unsets the variable before anything else opens a database, and removes the folder; safe to call twice.
  const cleanup = () => {
    delete process.env.KEEPSAKE_MIGRATIONS_DIR;
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, file: join(dir, 'k.sqlite'), migrateTo, cleanup };
}

/** The tables the rebuild test rebuilds: the ones most others point at. */
const REBUILT = ['person', 'celebration', 'wish', 'guest_link'];

/** Every foreign key of every table: the table, its column, the table it points at and what a delete there does. */
function foreignKeys(db: Database.Database) {
  const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'").all() as { name: string }[];
  return tables.flatMap(({ name }) => (db.pragma(`foreign_key_list("${name}")`) as { table: string; from: string; on_delete: string }[])
    .map((k) => ({ table: name, from: k.from, parent: k.table, on_delete: k.on_delete })));
}

/** drizzle-kit's rebuild of a table, its own CREATE statement unchanged (its indexes go with the DROP and come back). */
function rebuildSql(db: Database.Database, table: string): string[] {
  const { sql } = db.prepare("select sql from sqlite_master where type = 'table' and name = ?").get(table) as { sql: string };
  const indexes = (db.prepare("select sql from sqlite_master where type = 'index' and tbl_name = ? and sql is not null").all(table) as { sql: string }[]).map((i) => i.sql);
  // As drizzle-kit writes it: the new name, and CHECKs with bare column names (`"person"."role"` would name the old table).
  const create = sql.replace(/^CREATE TABLE [`"]?\w+[`"]?/, `CREATE TABLE \`__new_${table}\``).replaceAll(`"${table}".`, '');
  expect(create).not.toBe(sql);
  return ['PRAGMA foreign_keys=OFF;', create, `INSERT INTO \`__new_${table}\` SELECT * FROM \`${table}\`;`, `DROP TABLE \`${table}\`;`,
    `ALTER TABLE \`__new_${table}\` RENAME TO \`${table}\`;`, 'PRAGMA foreign_keys=ON;', ...indexes];
}

/**
 * Every row of every table, in a fixed order (the database's content, whatever its row ids); the columns in `leaveOut`
 * left out, and a whole table for `['*']`.
 */
function everyRow(db: Database.Database, leaveOut: Record<string, string[]> = {}): Record<string, string[]> {
  const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name").all() as { name: string }[];
  const out: Record<string, string[]> = {};
  for (const { name } of tables) {
    if (leaveOut[name]?.includes('*')) continue;
    const rows = (db.prepare(`select * from "${name}"`).all() as Record<string, unknown>[]).map((r) => {
      for (const c of leaveOut[name] ?? []) delete r[c];
      return JSON.stringify(r, (_k, v: unknown) => (Buffer.isBuffer(v) ? v.toString('hex') : v));
    }).sort();
    if (rows.length) out[name] = rows;
  }
  return out;
}

/**
 * Columns that later migrations fill: 0019 (opened_week) starts a standalone person's `last_seen_at` from their
 * sessions' last request (its own test checks it). Left out on both sides when an earlier migration is compared.
 */
const FILLED: Record<string, string[]> = { person: ['last_seen_at'] };
/**
 * Columns that migrations after 0017 add, empty on every row they find, and those later ones fill, and the tables
 * circles (0020) adds and fills (its own test: test/circles.contract.test.ts): left out when 0016, 0017 and 0018 are
 * compared, as is the setting row 0021 adds (`sansLater`).
 */
/** The columns suggestions (0024) adds, empty on every row it finds: left out when an earlier migration is compared. */
const SINCE_0024: Record<string, string[]> = { wish: ['decided_at', 'decided_by', 'decline_word', 'declined_from'] };
/** The columns kept_people (0025) adds: `kept` (filled for the kids who could not sign in) and the question it asks. */
const SINCE_0025: Record<string, string[]> = { person: ['kept', 'join_candidate_of'] };
/** The columns kid_acts (0026) adds, empty on every row it finds: what a wish and a profile read before a kid's change. */
const SINCE_0026: Record<string, string[]> = { wish: ['before_json'], profile: ['before_json'] };
/** The column was_suggestion (0028) adds: 0 on every row seedChildren makes (each wish its person's own). */
const SINCE_0028: Record<string, string[]> = { wish: ['was_suggestion'] };
/** The column hold_for (0029) adds, empty on every row it finds. */
const SINCE_0029: Record<string, string[]> = { wish: ['hold_for'] };
/** The columns claims_more (0031) adds: empty, and `asks` 0, on every row it finds but a bought claim's `bought_on`. */
const SINCE_0031: Record<string, string[]> = { claim: ['how', 'bought_on', 'arrived_at', 'asked_on', 'asks'] };
/** The columns answers (0033) adds, empty on every row it finds: whom an answer is for, and when it was changed. */
const SINCE_0033: Record<string, string[]> = { question: ['answer_to', 'answer_edited_at'] };
const SINCE_0035: Record<string, string[]> = { celebration_person: ['role'] };
/** The columns festival (0037) adds: a movable one's festival (none so far), and a yearly one's offer to move (`due`). */
const SINCE_0037: Record<string, string[]> = { celebration: ['festival', 'festival_offer'] };
/** The column holidays (0038) adds: whose public calendar gave a date fixed from one (none so far). */
const SINCE_0038: Record<string, string[]> = { celebration_date: ['country'] };
/** Leave-out lists put together, each table's columns joined. */
const joined = (...xs: Record<string, string[]>[]): Record<string, string[]> =>
  xs.reduce<Record<string, string[]>>((all, x) => { for (const [table, cs] of Object.entries(x)) all[table] = [...(all[table] ?? []), ...cs]; return all; }, {});
/** The setting prices_own_from (0021) is a row, not a column: left out the same way, by taking it away after migrating. */
const sansLater = (db: Database.Database) => { db.prepare("delete from setting where key = 'prices_own_from'").run(); return db; };
const LATER: Record<string, string[]> = { wish: ['removed_at', 'removed_by', 'removed_from', ...SINCE_0024.wish!, ...SINCE_0026.wish!, ...SINCE_0028.wish!, ...SINCE_0029.wish!], person: ['seen_week_before', ...FILLED.person!, ...SINCE_0025.person!], circle: ['*'], circle_member: ['*'], celebration: ['time_zone', ...SINCE_0037.celebration!], profile: SINCE_0026.profile!, claim: SINCE_0031.claim!, question: SINCE_0033.question!, celebration_person: SINCE_0035.celebration_person! };

/**
 * A household with something in every table that points at a person, a celebration, a wish or a guest link: a claim,
 * a guest's claim, a group gift and its share, a wish picture, a thank-you, a draw with its sealed assignments, a guest
 * session, a passkey and a signed-in session, and a row in every other table that points at one of them; and a value in
 * every ON DELETE SET NULL column that points at them (a wish's celebration and `was_for`, an answer's wish, a merged
 * birthday, a guest's question).
 */
function seedChildren(c: Database.Database) {
  const at = '2026-11-01T10:00:00.000Z';
  c.prepare("insert into person (id, name, role, created_at, admin_since) values ('p1','A','admin',?,?),('p2','B','adult',?,null),('k1','C','kid',?,null)").run(at, at, at, at);
  c.prepare("insert into manager (kid_id, manager_id) values ('k1','p1')").run();
  c.prepare("insert into celebration (id, name, date, poster, recurrence, host_id, created_at) values ('c1','X','2026-12-24','pine','yearly','p1',?),('c0','Y','2026-06-01','gold','none','p1',?)").run(at, at);
  c.prepare("insert into celebration_person (celebration_id, person_id) values ('c1','p1'),('c1','p2')").run();
  const wish = c.prepare("insert into wish (id, person_id, celebration_id, name, position, state, added_by, created_at, updated_at, was_for, picture_id) values (?,?,?,?,?,'listed','p1',?,?,?,?)");
  wish.run('w1', 'p1', 'c1', 'Kite', 0, at, at, null, 'pic1');
  wish.run('w2', 'p1', null, 'Bike', 1, at, at, 'c0', null);
  c.prepare("insert into wish_picture (wish_id, jpeg) values ('w1', x'ffd8ffd9')").run();
  // Who removed a wish (kid_removal, 0018), where the database has the column: a link to person, kept by a rebuild.
  if ((c.prepare("select count(*) n from pragma_table_info('wish') where name = 'removed_by'").get() as { n: number }).n) {
    c.prepare("update wish set removed_at = ?, removed_by = 'p2' where id = 'w2'").run(at);
  }
  // Who last said yes or no to a wish (suggestions, 0024), where the database has the column: a link to person too.
  if ((c.prepare("select count(*) n from pragma_table_info('wish') where name = 'decided_by'").get() as { n: number }).n) {
    c.prepare("update wish set decided_at = ?, decided_by = 'p2' where id = 'w1'").run(at);
  }
  // Who will get a suggestion if it's a yes (hold_for, 0029), where the database has the column: a link to person too.
  if ((c.prepare("select count(*) n from pragma_table_info('wish') where name = 'hold_for'").get() as { n: number }).n) {
    c.prepare("update wish set hold_for = 'p2' where id = 'w2'").run();
  }
  // The kept person a new account may be (kept_people, 0025), where the database has the column: a link to person too.
  if ((c.prepare("select count(*) n from pragma_table_info('person') where name = 'join_candidate_of'").get() as { n: number }).n) {
    c.prepare("update person set join_candidate_of = 'k1' where id = 'p2'").run();
  }
  c.prepare("insert into guest_link (id, kind, person_id, label, token_hash, created_by, approved_at, created_at) values ('g1','share','p1','Gran','h1','p2',?,?)").run(at, at);
  c.prepare("insert into guest_session (id, link_id, device_hash, created_at, last_seen_at, expires_at) values ('gs1','g1','d1',?,?,?)").run(at, at, at);
  const claim = c.prepare("insert into claim (id, wish_id, giver_id, guest_id, quantity, state, created_at, updated_at) values (?,?,?,?,1,'claimed',?,?)");
  claim.run('cl1', 'w1', 'p2', null, at, at);
  claim.run('cl2', 'w1', null, 'g1', at, at);
  // With its currency from money_columns (0016) on; before, the household's (`seedChildren` seeds the database as
  // a release before it left it, too).
  const stamped = (c.prepare("select count(*) n from pragma_table_info('group_gift') where name = 'currency'").get() as { n: number }).n === 1;
  c.prepare(`insert into group_gift (wish_id, organizer_id, target_minor, state, created_at, updated_at${stamped ? ', currency' : ''}) values ('w2','p2',5000,'open',?,?${stamped ? ",'CHF'" : ''})`).run(at, at);
  c.prepare("insert into share (id, wish_id, giver_id, amount_minor, created_at, updated_at) values ('s1','w2','p2',2500,?,?)").run(at, at);
  c.prepare("insert into share_change (wish_id, giver_id, day, changes) values ('w2','p2','2026-11-01',1)").run();
  c.prepare("insert into thank_you (id, wish_id, written_by, text, day) values ('ty1','w1','p1','Thanks','2026-12-26')").run();
  c.prepare("insert into question (id, person_id, asker_id, text, asked_at, deliver_at, state, answer_wish_id, answered_at) values ('q1','p1','p2','Size?',?,?,'answered','w1',?)").run(at, at, at);
  c.prepare("insert into draw (id, celebration_id, year, rules_version, created_by, created_at, updated_at) values ('d1','c1',2026,1,'p1',?,?)").run(at, at);
  c.prepare("insert into draw_participant (id, draw_id, kind, person_id, guest_id, created_at) values ('dp1','d1','person','p1',null,?),('dp2','d1','person','p2',null,?),('dp3','d1','guest',null,'g1',?)").run(at, at, at);
  c.prepare("insert into draw_veil (id, draw_id, people_json, \"on\", created_at) values ('v1','d1','[\"p1\"]','2026-12-24',?)").run(at);
  c.prepare("insert into draw_exclusion (draw_id, a, b) values ('d1','dp1','dp2')").run();
  c.prepare("insert into draw_assignment (draw_id, giver_id, sealed, key_id) values ('d1','dp1',x'00','k'),('d1','dp2',x'01','k'),('d1','dp3',x'02','k')").run();
  c.prepare("insert into notice (id, person_id, kind, subject_id, about_id, day) values ('n1','p1','remind','c1','p2','2026-12-17')").run();
  // Signing in: a person rebuild that cascaded would lock the household out.
  c.prepare("insert into passkey (id, person_id, public_key, label, created_at, invited_by) values ('pk1','p1',x'0102','Phone',?,'p2')").run(at);
  c.prepare("insert into \"session\" (id, person_id, passkey_id, created_at, last_seen_at, expires_at) values ('se1','p1','pk1',?,?,?)").run(at, at, at);
  c.prepare("insert into invite (id, kind, person_id, token_hash, created_by, created_at, expires_at) values ('i1','self','p2','h2','p1',?,?)").run(at, at);
  c.prepare("insert into passkey_reset (id, person_id, asked_by, asked_at, approved_by, approved_at, done_at, done_by) values ('pr1','p2','p2',?,'p1',?,?,'p1')").run(at, at, at);
  c.prepare("insert into push_subscription (id, person_id, session_id, endpoint, p256dh, auth, created_at, confirmed_at) values ('ps1','p1','se1','https://push.example/1','k','a',?,?)").run(at, at);
  c.prepare("insert into pending_push (person_id, since) values ('p1',?)").run(at);
  c.prepare("insert into calendar_feed (person_id, token_hash, celebrations, birthdays, gift_days, created_at) values ('p1','h3',1,1,0,?)").run(at);
  c.prepare("insert into profile (person_id, sizes_json) values ('k1','[\"M\"]')").run();
  c.prepare("insert into reminder (person_id, about_id, days) values ('p1','p2',7)").run();
  c.prepare("insert into idea (id, person_id, author_id, text, created_at) values ('id1','p2','p1','Socks',?)").run(at);
  // A birthday merged into the celebration, and asked about; a guest's question; a draw's link and its tries.
  c.prepare("update celebration set birthday_of = 'k1', merged_into = 'c1' where id = 'c0'").run();
  c.prepare("insert into birthday_ask (from_id, to_id, asked_on) values ('c1','c0','2026-11-02')").run();
  c.prepare("insert into guest_link (id, kind, celebration_id, label, token_hash, created_by, created_at) values ('g2','draw','c1','Cousin','h4','p1',?)").run(at);
  c.prepare("insert into question (id, person_id, asker_guest_id, text, asked_at, deliver_at, state) values ('q2','p1','g1','Colour?',?,?,'open')").run(at, at);
  c.prepare("insert into draw_try (id, celebration_id, year, at) values ('dt1','c1',2026,?)").run(at);
  c.prepare("insert into day_plan (id, celebration_id, for_date, was, asked_by, created_at) values ('pl1','c1','2026-12-24','2026-12-24','p2',?)").run(at);
  c.prepare("insert into day_option (id, plan_id, date) values ('o1','pl1','2026-12-23')").run();
  c.prepare("insert into day_answer (option_id, person_id, answer) values ('o1','p2','yes')").run();
  // In a circle (circles, 0020), where the database has them: a link to person, kept by a rebuild.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'circle_member'").get() as { n: number }).n) {
    c.prepare("insert into circle_member (circle_id, person_id, steward) values ('family','p1',1),('family','k1',0)").run();
  }
  // A kid's note of a gift (kid_gift, 0027), where the database has it: two links to person, kept by a rebuild.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'kid_gift'").get() as { n: number }).n) {
    c.prepare("insert into kid_gift (id, kid_id, for_id, text, created_at) values ('kg1','k1','p1','A drawing',?)").run(at);
  }
  // What someone calls a person (nickname, 0030), where the database has it: two links to person, kept by a rebuild.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'nickname'").get() as { n: number }).n) {
    c.prepare("insert into nickname (viewer_id, person_id, name) values ('k1','p1','Papa')").run();
  }
  // Someone giving a claim with its giver (claim_with, 0032), where the database has it: links to claim and person, and
  // who added them.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'claim_with'").get() as { n: number }).n) {
    c.prepare("insert into claim_with (id, claim_id, person_id, named, added_at, added_by) values ('cw1','cl1','p1',0,?,'p2')").run(at);
  }
  // A thank-you's photo or drawing (thank_you_picture, 0034), where the database has it: a link to thank_you.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'thank_you_picture'").get() as { n: number }).n) {
    c.prepare("insert into thank_you_picture (thank_you_id, id, jpeg) values ('ty1','tp1',x'ffd8ffd9')").run();
  }
  // A movable celebration's date for a year (celebration_date, 0036), where the database has it: a link to celebration.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'celebration_date'").get() as { n: number }).n) {
    c.prepare("insert into celebration_date (celebration_id, year, date, source) values ('c1',2027,'2027-12-24','host')").run();
  }
  // A public holiday calendar's date of a festival (holiday_date, 0038), where the database has it: a link to its
  // country's feed.
  if ((c.prepare("select count(*) n from sqlite_master where name = 'holiday_date'").get() as { n: number }).n) {
    c.prepare("insert into holiday_feed (country, rank, fetched_at, tried_at) values ('IS', 0, '2026-12-01T05:00:00.000Z', '2026-12-01T05:00:00.000Z')").run();
    c.prepare("insert into holiday_date (country, festival, year, date) values ('IS', 'easter', 2027, '2027-03-28')").run();
  }
}

// Every migration on main is frozen: its SQL and its journal's `when` never change (PR #12 review). A branch's own
// migration may be regenerated until its PR is ready to merge; that PR adds it here.
const ON_MAIN: Record<string, { sha256: string; when: number }> = {
  '0000_init': { sha256: '2309b6c89f3beb972cd25d400fb587cd0f97880434c723e1ab51c9f28d4c3bc0', when: 1795563590530 },
  '0001_gifts': { sha256: 'c659f8594bfefb7cffab20c6d148d2b13d256cdae4102d88f17d64ded2173b60', when: 1795570312184 },
  '0002_draws': { sha256: '722a104f5aa0fe16a848f9661c3702b081a0e11342b6ca1df5fe76aaa2a2b2d3', when: 1795587420196 },
  '0003_m4': { sha256: '078e51e56cedbac7d54b788fd71cd9477e331a74893662d462fe2116cb7fd203', when: 1795589205530 },
  // Frozen with PR #12, the merge that brings it to main (PR #12 third review, L5).
  '0004_m5': { sha256: '3cdc27ac0361a9f1bfa8d52573295a139f582ad0eedd9b35e7c607e2fb3ab3b5', when: 1795653454859 },
  '0005_gate': { sha256: 'c086487a4ec0def25c46c248897f9e2de6eccd926520d45cc8a4ff7646fdd142', when: 1795690850112 },
  '0006_give_on_second_device': { sha256: '945b08f3872548bdb42d6a7d4fb5861b041493d2b31347dee672947435cea7b4', when: 1798142630662 },
  '0007_birthdays': { sha256: '02fdfb3fb5d0be3ee431d4eb5bf6be2030e3b097b1ac52306cdf000b08870fac', when: 1798161526613 },
  '0008_invite_cancelled': { sha256: '860ce6191fe7315f82c7268e289529fd62ba9408b9cdd56346f625e47ee8ed04', when: 1798162739849 },
  '0009_birthdays_theirs_alone': { sha256: 'f3e0938937a84736506c18b105894cdc3e1a66744ea9b4e7f7761539ee7ff563', when: 1798163699495 },
  '0010_shared_birthdays': { sha256: 'c47b28a2e196a520093c4f785dfc23ce372d19437358ef99fa7b6b96498e35cd', when: 1798164476548 },
  '0011_day_plans': { sha256: '43b8e46fe7d8402784d9c8c794e5ecf530f88dde438c9c6182a10a38bc0e2bdd', when: 1798165969476 },
  '0012_calendar_feed': { sha256: '4b2b8c62ac1ceb6f3c6d1ac8fb8cabe6b5a4f022d451beb18adb90418639b4ae', when: 1798182641013 },
  '0013_wish_pictures': { sha256: '70e3f7063c4e4dc53a78e8fa14ac260d44a20887fd2131f26cb91490c4162f7e', when: 1798183781877 },
  '0014_link_ends': { sha256: '63909f43a2d537b49f1240090d1ff361bf54e656d1febc837be4db768c833d07', when: 1798191594292 },
  '0015_people_settings': { sha256: '52fae2984e309549576316693e96d7e488c9cf320df1b60fec17140c18092228', when: 1798222056797 },
  '0016_money_columns': { sha256: '71b19a1aa3938820f195ed0434f4e24012eac33db9c1c85c0659a565167f442e', when: 1798225941803 },
  '0017_enum_rebuild': { sha256: 'ce71b8440bef26b637649c9f551b279d181f32d54bfc53993f6d9ee893ee85da', when: 1798227047497 },
  '0018_kid_removal': { sha256: 'bb08c4f8530909d24944d43b64a00c5da8f84ccb4b122782e4f62f88ab0cbfdd', when: 1798273188659 },
  '0019_opened_week': { sha256: '1c53fc916f22b90e2aef651aa8236af385474839cd0724548066561113e1c529', when: 1798339878923 },
  '0020_circles': { sha256: '4c14734293e44f007ed2d0eefcf7590cee579d1a1265c92e1e737764fe94c1c6', when: 1798431081015 },
  '0021_prices_own_currency': { sha256: 'c95cacc03630a3b0d9b138371cbc3fdaf6aeceea59fc7e8f20e69b694ebf588b', when: 1798448105186 },
  '0022_fx_rate': { sha256: '60ca8e986d25cb9af73443c304205881236e6d1e5e5ecb5a72e930b77d842d76', when: 1798457946726 },
  '0023_celebration_zone': { sha256: 'da3c6e3c899ea19d0205dc86c450b1a1cbeb91f4dc19f5b14068536ab0159754', when: 1798472466374 },
  '0024_suggestions': { sha256: 'fb782b5bc27d094c3b30e144b39be33e6c7180efbac801d1a3603e0480fc315d', when: 1798476420497 },
  '0025_kept_people': { sha256: 'a8ba5e5838277e83202ba0db9b01e432e669e800606ae72f1d1fdd1fc7cf4363', when: 1798492261926 },
  '0026_kid_acts': { sha256: '6e129368185eab4d2f8a21aba08d1b0ac6d51a9fcf0efa37cea797d425303861', when: 1798503575796 },
  '0027_kid_gift': { sha256: '1911283676b8d911db00d388898576b36d012f8d9e46908e968673269f65aa4e', when: 1798510320533 },
  '0028_was_suggestion': { sha256: 'e7bfda92afed03792b9dd3c94897feef8633f12c4ec748948eb727a6c1c84f48', when: 1798515674908 },
  '0029_hold_for': { sha256: '69a782ae714493d61cd43baab662c734261718d2084dbde94492d77fda0a6a04', when: 1798522525117 },
  '0030_nickname': { sha256: 'fc75e6820a35d08638a1d0d2f25bbed89869f172ab1806e80ba875061c521bf2', when: 1798547285035 },
  '0031_claims_more': { sha256: '48b9cc6bbf73ee86845cbaafc907b72d43f355586f21b51e67f92a881610cd23', when: 1798559824020 },
  '0032_claim_with': { sha256: '89c00fa63fe292d510b3e0ad344b7dcf00d2c3e083c2e2c1f64f73f407447f31', when: 1798568850621 },
  '0033_answers': { sha256: '378a9b10c207ccf16b12499b427b9407346ce874a98bde9843cbd5806b91891c', when: 1798585287865 },
  '0034_thank_you_picture': { sha256: '9f8092765a215f54497b7ff76bd599ebe49ed942d0499015d072035623e36e34', when: 1798594703246 },
  // 0035 and 0036 reached main with PRs #102 and #104 without being frozen here; they are frozen as merged.
  '0035_celebrated': { sha256: 'b36a31d0e3a977988cebf48763b259c6a6241f42cc2f995d3ad6970e359d428e', when: 1798601427251 },
  '0036_celebration_date': { sha256: '13aeda780c6303590ca8ec1b69a032c1ef2b81be941e8223f1900516e6163bef', when: 1798609082703 },
  '0037_festival': { sha256: '7a1099e5aa486d4142c78fa4abf1d0ef7a0b938a66934d8e731011739d3eb9e1', when: 1798615849826 },
};
describe('the migrations already on main', () => {
  const journal = JSON.parse(readFileSync(join(drizzleDir, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] };
  it.each(Object.entries(ON_MAIN))('%s is unchanged (its SQL and its place in the journal)', (tag, frozen) => {
    expect(createHash('sha256').update(readFileSync(join(drizzleDir, `${tag}.sql`))).digest('hex')).toBe(frozen.sha256);
    const e = journal.entries.find((x) => x.tag === tag);
    expect(e && { when: e.when, idx: e.idx }).toEqual({ when: frozen.when, idx: Number(tag.slice(0, 4)) });
  });
  it('come first, in order, and every later one is newer', () => {
    const tags = Object.keys(ON_MAIN);
    expect(journal.entries.slice(0, tags.length).map((e) => e.tag)).toEqual(tags);
    const last = Math.max(...Object.values(ON_MAIN).map((x) => x.when));
    for (const e of journal.entries.slice(tags.length)) expect(e.when).toBeGreaterThan(last);
  });
});
