// Opens (and migrates) the SQLite database in the data folder.
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { isCurrency } from '../money/currencies';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** drizzle/ next to the bundle (dist/) or two levels up from this file (src/db/). */
export function migrationsDir(): string {
  if (process.env.KEEPSAKE_MIGRATIONS_DIR) return process.env.KEEPSAKE_MIGRATIONS_DIR;
  const here = dirname(fileURLToPath(import.meta.url));
  for (const d of [join(here, '../drizzle'), join(here, '../../drizzle')]) if (existsSync(join(d, 'meta/_journal.json'))) return d;
  throw new Error('drizzle migrations folder not found; set KEEPSAKE_MIGRATIONS_DIR');
}

/** `file` is a path or ':memory:'. */
export function openDb(file: string): Db {
  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    // The data folder too, when it is ours (made by `mkdir data` with the usual umask, it would be 0755).
    try { chmodSync(dirname(file), 0o700); } catch { /* not ours to change: the files themselves are 0600 below */ }
  }
  const client = new Database(file);
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
  // What is deleted is overwritten with zeros, not left in free pages (Gate surprise L4: a question taken back, its
  // asker). The WAL keeps older copies of a page until a checkpoint: `checkpoint` below, at every tick of the queue.
  client.pragma('secure_delete = ON');
  const db = drizzle(client, { schema });
  amountsHaveACurrency(client);
  pricesComeWithACurrency(client);
  migrate(client, migrationsDir());
  // The household's data is for Keepsake's user only, whatever the umask was (main.ts sets 077 too).
  if (file !== ':memory:') for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) chmodSync(f, 0o600);
  return db as Db;
}

/** Drizzle's own table of applied migrations, as its migrator makes it (one row per migration, its journal's `when`). */
const JOURNAL_TABLE = '__drizzle_migrations';

/**
 * Applies the migrations not applied yet, as drizzle's `migrate()` does (same files, same bookkeeping table and rows,
 * all pending ones in one transaction), with foreign keys off around it. A table rebuild (CREATE the new
 * table, copy, DROP the old one, RENAME) inside a transaction with foreign keys on would make the DROP delete every
 * row that points at the table, through ON DELETE CASCADE and SET NULL: rebuilding `wish` would take its claims,
 * pictures, group gifts, shares and thank-yous with it. The `PRAGMA foreign_keys=OFF` that drizzle-kit writes into
 * such a migration does nothing inside a transaction, so it is switched off here, before the transaction begins.
 * Before the commit, `PRAGMA foreign_key_check` must find no row pointing at a missing parent; otherwise everything is
 * rolled back and the start fails. The same check runs first, before the migrations, so a row that was already
 * dangling is reported as such (and still stops them) rather than blamed on a migration. Each statement is prepared
 * on its own, as drizzle does, so a chunk with two statements (a missing `--> statement-breakpoint`) is refused.
 * Foreign keys are on again afterwards, whatever happened. The bookkeeping copies drizzle's by hand: a newer drizzle
 * that changes its migrations table has to be followed here.
 */
export function migrate(client: Database.Database, migrationsFolder: string): void {
  const migrations = readMigrationFiles({ migrationsFolder });
  client.exec(`CREATE TABLE IF NOT EXISTS "${JOURNAL_TABLE}" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`);
  const last = client.prepare(`SELECT created_at FROM "${JOURNAL_TABLE}" ORDER BY created_at DESC LIMIT 1`).get() as { created_at: number | string } | undefined;
  const pending = migrations.filter((m) => !last || Number(last.created_at) < m.folderMillis);
  if (pending.length === 0) return;
  client.pragma('foreign_keys = OFF');
  try {
    client.transaction(() => {
      danglingRows(client, 'before');
      const record = client.prepare(`INSERT INTO "${JOURNAL_TABLE}" ("hash", "created_at") VALUES (?, ?)`);
      for (const m of pending) {
        for (const statement of m.sql) client.prepare(statement).run();
        record.run(m.hash, m.folderMillis);
      }
      danglingRows(client, 'after');
    })();
  } finally {
    client.pragma('foreign_keys = ON');
  }
}

/**
 * Before `money_columns` (slice 0.3b, ADR 0016) gives every amount the household's currency: stops the start, with a
 * message for whoever runs Keepsake, when a wish price, a group gift (its target, and so its shares) or a draw budget
 * is stored and the household has no currency (`setCurrency(null)` after they were made). Stamping them with nothing,
 * or with an invented currency, would mislabel every one. Does nothing on a new database, or once the migration is in.
 */
export function amountsHaveACurrency(client: Database.Database): void {
  const has = (table: string, column?: string) => {
    const cols = client.prepare('SELECT name FROM pragma_table_info(?)').all(table) as { name: string }[];
    return column === undefined ? cols.length > 0 : cols.some((c) => c.name === column);
  };
  if (!has('wish') || has('wish', 'price_currency')) return;
  const stored = has('setting') ? (client.prepare("SELECT value FROM setting WHERE key = 'currency'").get() as { value: string } | undefined)?.value : undefined;
  // Before this release any three capitals were taken as the household's currency: one Intl does not know is none.
  if (isCurrency(stored)) return;
  const n = (sql: string) => (client.prepare(sql).get() as { n: number }).n;
  const prices = n('SELECT count(*) n FROM wish WHERE price_minor IS NOT NULL');
  const gifts = has('group_gift') ? n('SELECT count(*) n FROM group_gift') : 0;
  const budgets = has('draw', 'budget_minor') ? n('SELECT count(*) n FROM draw WHERE budget_minor IS NOT NULL') : 0;
  if (prices + gifts + budgets === 0) return;
  const none = stored === undefined ? 'the household has no currency' : `the household's currency, "${stored}", is not an ISO 4217 code`;
  throw new StartRefused(`Keepsake did not start: the database holds ${prices} wish price(s), ${gifts} group gift(s) and ${budgets} draw budget(s), `
    + `and ${none}. From this release every amount keeps the currency it was typed in, and these `
    + 'were typed in the household\'s. Start the previous release, have an admin set the household\'s currency, then start '
    + 'this release again. Nothing was changed.');
}

/**
 * Before `enum_rebuild` (slice 0.3c, ADR 0021) adds CHECK `wish_price_currency`: stops the start, with a message for
 * whoever runs Keepsake, when a wish has a price without its currency or a currency without a price (possible only by
 * editing the database by hand since `money_columns`). The migration would stop on it anyway, with a bare SQLite
 * error. Does nothing before `money_columns` (`amountsHaveACurrency` speaks then), on a new database, or once the
 * CHECK is in.
 */
export function pricesComeWithACurrency(client: Database.Database): void {
  const wish = client.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'wish'").get() as { sql: string } | undefined;
  if (!wish || wish.sql.includes('wish_price_currency')) return;
  const cols = client.prepare("SELECT name FROM pragma_table_info('wish')").all() as { name: string }[];
  if (!cols.some((c) => c.name === 'price_currency')) return;
  const n = (sql: string) => (client.prepare(sql).get() as { n: number }).n;
  const bare = n('SELECT count(*) n FROM wish WHERE price_minor IS NOT NULL AND price_currency IS NULL');
  const loose = n('SELECT count(*) n FROM wish WHERE price_minor IS NULL AND price_currency IS NOT NULL');
  if (bare + loose === 0) return;
  throw new StartRefused(`Keepsake did not start: the database holds ${bare} wish price(s) without a currency and ${loose} `
    + 'wish currency(ies) without a price. From this release a price and its currency always come together, and Keepsake '
    + 'never stores one without the other, so these were changed by hand. Give each such wish its currency, or clear its '
    + 'price and currency (SELECT id FROM wish WHERE (price_minor IS NULL) <> (price_currency IS NULL) lists them), then start '
    + 'this release again. Nothing was changed.');
}

/** A start refused for a reason its message gives whoever runs Keepsake in full; main.ts prints only the message. */
export class StartRefused extends Error {
  override name = 'StartRefused';
}

/** Throws, naming up to 10 of them, if any row points at a row that is not there. */
function danglingRows(client: Database.Database, when: 'before' | 'after'): void {
  const broken = client.pragma('foreign_key_check') as { table: string; rowid: number | null; parent: string; fkid: number }[];
  if (broken.length === 0) return;
  const rows = broken.slice(0, 10).map((r) => `${r.table} row ${r.rowid ?? '?'} -> ${r.parent}`).join(', ');
  throw new Error(`The database was not migrated: ${when} the migrations, ${broken.length} row(s) point at a row that is not there `
    + `(${rows}${broken.length > 10 ? ', ...' : ''}). Nothing was changed; keep the data file and report this.`);
}

/**
 * Moves the WAL into the database and empties it, so a deleted row's older copies leave the WAL too (Gate surprise L4).
 * Cheap for a household's database; skipped (nothing happens) while another connection holds a read open.
 */
export function checkpoint(db: Db): void {
  db.$client.pragma('wal_checkpoint(TRUNCATE)');
}

/** A transaction handle used where a Db is expected (same API for what we use). */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export const asDb = (tx: Tx) => tx as unknown as Db;
