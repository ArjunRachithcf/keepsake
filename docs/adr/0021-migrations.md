# ADR 0021: Migrations: foreign keys off around them; kinds and actions checked in TypeScript

Status: accepted, 2026-12-25. The first part is built (slice 0.3a, `apps/server/src/db/open.ts`); the second comes with
slice 0.3c. A change of convention; it amends no earlier ADR.

## Context

SQLite cannot change a CHECK or drop a column in place: drizzle-kit writes a table rebuild (create the new table, copy,
drop the old one, rename). drizzle's `migrate()` ran every pending migration inside one `BEGIN … COMMIT`, after
`openDb` had set `foreign_keys = ON`, and the `PRAGMA foreign_keys=OFF` that drizzle-kit writes into a rebuild does
nothing inside a transaction. So the `DROP TABLE` deleted or emptied every row pointing at the table through
`ON DELETE CASCADE` and `SET NULL`: rebuilding `wish` would delete its claims, pictures, group gifts, shares and
thank-yous; `celebration` its draws with their sealed assignments; `guest_link` its guest sessions. Version 2 needs
rebuilds of `wish`, `group_gift`, `share`, `draw`, `notice`, `audit`, `celebration` and later `guest_link`, and a
new column on `question`.

`notice.kind` and `audit.action` are CHECKed against `NOTICE_KINDS` and `AUDIT_ACTIONS` (`db/schema.ts`). Version 2
adds about a dozen notice kinds over many slices; with the CHECK, each would be a rebuild of `notice`, and of `audit`
for each new action.

## Decision

- **Foreign keys are off around the migrations** (done in 0.3a). `openDb` applies drizzle's migration files itself,
  with drizzle's bookkeeping (the same `__drizzle_migrations` table and rows, every pending migration in one
  transaction), and switches `foreign_keys` off before the transaction begins and on again afterwards, whatever
  happened. `PRAGMA foreign_key_check` runs before the migrations (a row already pointing at nothing is reported as
  older than them, and stops the start) and again before the commit (any row pointing at nothing rolls everything
  back and stops the start, naming up to ten). Each statement is prepared on its own, as drizzle does, so a chunk
  missing its `--> statement-breakpoint` is refused. A newer drizzle that changes its bookkeeping has to be followed
  in `open.ts`.
- **Table rebuilds are allowed from 0.3a on, and only after it.** The contract test keeps foreign keys at 1 after the
  start and runs a fixture that rebuilds parent tables while every linked table holds a row (a claim, a guest claim, a
  share, a wish picture, a thank-you, a sealed assignment, a guest session) and counts them after.
- **`notice.kind` and `audit.action` are checked in TypeScript, not by CHECK** (from `enum_rebuild`, 0.3c, which
  drops both CHECKs). The constants stay in `db/schema.ts`; every write goes through typed functions that take only
  those values; a new kind or action is added by its own slice, in the constants, `openapi.yaml` and `notify.tsx`
  together. `pending_notice` has no CHECK already. Other enums (wish states, celebration recurrence, question kind)
  keep their CHECKs: they change rarely and guard the surprise.
- **The web tolerates values it does not know** (slice 0.8, released first). `noticeText` gets a default that renders
  nothing; `STATE_LABEL` and every `switch` on a server enum likewise. Exhaustiveness stays as a type-level check.
- **Enum values in answers are not additive.** A shell cached by the service worker may be a release old, so a
  server may emit a new notice kind or wish state only once a web release that tolerates unknown values (0.8) has been
  live for one release.
- **Migrations stay append-only**, generated from `db/schema.ts` and numbered in merge order from 0015. Each column is
  added by the slice that uses it, so no column is fixed before the decision behind it. Only CHECK changes are batched
  (`enum_rebuild`), and money columns go alone (`money_columns`), to keep each rebuild small. One exception, from
  the migration ledger: `question.kind` does not exist yet, and `enum_rebuild` adds it as a new column with its CHECK
  (`anonymous`, `named`; default `anonymous` for existing rows), because the ledger keeps every enum CHECK of version 2
  in one migration and named questions (ADR 0019) were decided with the rest; slice 5.6 only starts writing `named`.
- **Before each release with a migration**: stop writes, back up the SQLite file, run the migration on a copy, compare
  the counts (child tables included), then deploy. Migrations are not reversible: rollback is the backup with the
  previous image, kept until the next release is healthy.

## Consequences

- A rebuild keeps every child row, and a migration that would leave a dangling row cannot commit.
- The database no longer refuses an unknown notice kind or audit action: the TypeScript types and tests do. A row
  written by a newer server and read by an older one renders nothing instead of failing.
- Every rebuild release carries a snapshot test that every answer for every seeded viewer is byte for byte the same
  before and after.
