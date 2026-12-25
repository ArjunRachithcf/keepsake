// 0015 (people_settings, slice 0.2): people and links from before keep everything and get the defaults of the new
// settings: nothing chosen, the zone automatic, age shown, no night pushes, kid notices on.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDb } from '../src/db/open';

const drizzle = new URL('../drizzle', import.meta.url).pathname;
it('0015 gives everyone from before the settings\' defaults, and links no language or currency', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
  try {
    mkdirSync(join(dir, 'meta'));
    const journal = JSON.parse(readFileSync(join(drizzle, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
    const before = journal.entries.filter((e) => e.idx <= 14);
    writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: before }));
    for (const e of before) copyFileSync(join(drizzle, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
    process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
    const at = '2026-11-01T10:00:00.000Z';
    const old = openDb(join(dir, 'k.sqlite')).$client;
    old.prepare("insert into person (id, name, role, created_at, own_photos) values ('p1','A','adult',?,0), ('k1','B','kid',?,1)").run(at, at);
    old.prepare("insert into guest_link (id, kind, person_id, label, token_hash, approved_at, created_at) values ('g1','share','p1','x','h1',?,?)").run(at, at);
    old.close();
    delete process.env.KEEPSAKE_MIGRATIONS_DIR;
    const now = openDb(join(dir, 'k.sqlite')).$client;
    expect(now.prepare('select id, name, role, own_photos, language, time_zone, time_zone_auto, currency, show_age, night_push, kid_notices, display_name from person order by id').all()).toEqual([
      { id: 'k1', name: 'B', role: 'kid', own_photos: 1, language: null, time_zone: null, time_zone_auto: 1, currency: null, show_age: 1, night_push: 0, kid_notices: 1, display_name: null },
      { id: 'p1', name: 'A', role: 'adult', own_photos: 0, language: null, time_zone: null, time_zone_auto: 1, currency: null, show_age: 1, night_push: 0, kid_notices: 1, display_name: null },
    ]);
    expect(now.prepare('select id, label, language, currency from guest_link').all()).toEqual([{ id: 'g1', label: 'x', language: null, currency: null }]);
    now.close();
  } finally {
    delete process.env.KEEPSAKE_MIGRATIONS_DIR;
    rmSync(dir, { recursive: true, force: true });
  }
});
