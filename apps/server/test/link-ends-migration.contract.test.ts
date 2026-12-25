// 0014: links from before get a year, and only the working share links; everything else is kept.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDb } from '../src/db/open';

const drizzle = new URL('../drizzle', import.meta.url).pathname;
it('0014 gives the share links from before a year and no count; draw links and stopped ones stay as they were', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
  try {
    mkdirSync(join(dir, 'meta'));
    const journal = JSON.parse(readFileSync(join(drizzle, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
    const before = journal.entries.filter((e) => e.idx <= 13);
    writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: before }));
    for (const e of before) copyFileSync(join(drizzle, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
    process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
    const at = '2026-11-01T10:00:00.000Z';
    const old = openDb(join(dir, 'k.sqlite')).$client;
    old.prepare("insert into person (id, name, role, created_at) values ('p1','A','adult',?)").run(at);
    old.prepare("insert into notice (id, person_id, kind, subject_id, day) values ('n1','p1','day_set','c1','2026-12-17')").run();
    old.prepare("insert into celebration (id, name, date, poster, recurrence, created_at) values ('c1','Christmas','2026-12-24','berry','yearly',?)").run(at);
    const link = old.prepare('insert into guest_link (id, kind, person_id, celebration_id, label, token_hash, approved_at, created_at, revoked_at) values (?,?,?,?,?,?,?,?,?)');
    link.run('live', 'share', 'p1', null, 'x', 'h1', at, at, null);
    link.run('stopped', 'share', 'p1', null, 'x', 'h2', at, at, at);
    link.run('draw', 'draw', null, 'c1', 'x', 'h3', at, at, null);
    old.close();
    delete process.env.KEEPSAKE_MIGRATIONS_DIR;
    const now = openDb(join(dir, 'k.sqlite')).$client;
    const rows = now.prepare('select id, ends_at, max_opens, opens_used from guest_link order by id').all() as { id: string; ends_at: string | null; max_opens: null; opens_used: number }[];
    expect(rows.map((r) => [r.id, r.ends_at !== null, r.max_opens, r.opens_used])).toEqual([['draw', false, null, 0], ['live', true, null, 0], ['stopped', false, null, 0]]);
    const end = rows[1]!.ends_at!;
    expect(new Date(end).toISOString()).toBe(end);
    // SQLite's own clock: the tests pin JavaScript's.
    const clock = Date.parse((now.prepare("select strftime('%Y-%m-%dT%H:%M:%fZ', 'now') as n").get() as { n: string }).n);
    expect(Math.abs(Date.parse(end) - clock - 365 * 86_400_000)).toBeLessThan(120_000);
    expect(now.prepare('select kind from notice').all()).toEqual([{ kind: 'day_set' }]);
    now.close();
  } finally {
    delete process.env.KEEPSAKE_MIGRATIONS_DIR;
    rmSync(dir, { recursive: true, force: true });
  }
});
