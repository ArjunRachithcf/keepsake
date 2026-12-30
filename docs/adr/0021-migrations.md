# ADR 0021: Migrations: foreign keys off around them; kinds and actions checked in TypeScript

Status: accepted, 2026-12-25. Built: the first part in slice 0.3a (`apps/server/src/db/open.ts`), the second in slice
0.3c (`enum_rebuild`, `drizzle/0017_enum_rebuild.sql`). A change of convention; it amends no earlier ADR.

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

## As built in 0.3c

- `enum_rebuild` rebuilds `audit` and `notice` (no CHECK on `action` and `kind`), `celebration` (`recurrence` adds
  `movable`), `wish` (`state` adds `declined`, `removed`, `offlist`; and, as ADR 0016 left open, CHECK
  `wish_price_currency`: a price and its currency come together) and `question` (new `kind`, `anonymous` or `named`,
  every existing question `anonymous`). Every row is copied as it is. drizzle-kit wrote `"kind"` in the copy's
  `SELECT` from the old `question`, which has no such column; the migration copies the literal `'anonymous'` instead
  (the header comment of the file says so). A price stored without a currency, or a currency without a price
  (possible only by hand since `money_columns`), stops the start before the migration with a written message giving
  the counts (`pricesComeWithACurrency` in `db/open.ts`), and changes nothing; the CHECK would stop the migration too.
- The constants are in `db/schema.ts`: `WISH_STATES`, `WISH_TOMBSTONES`, `WISH_ON_LIST`, `WISH_LIVE`, `RECURRENCES`,
  `QUESTION_KINDS`, next to `NOTICE_KINDS` and `AUDIT_ACTIONS`; each CHECK is built from its constant.
- **Tombstones are seen by nobody until their slice.** `canSee` (`wishes/wishes.ts`) has a branch for every state, a
  type-level exhaustiveness check, and a run-time default of "not seen"; `declined`, `removed` and `offlist` return
  false for everyone (the person, a keeper, the suggester) until 5.1, 1.13 and 5.5 say who sees each. The 300-wish cap
  counts `WISH_ON_LIST` only, a new wish's position comes after the last wish that is not a tombstone (a tombstone
  keeps its place), and a list's order neither needs nor takes one. `shownState` narrows a wish's state for an answer
  and stops the answer if a tombstone ever gets that far, so no answer carries a value a cached shell may not know.
- **A notice of an unknown kind renders nothing.** `noticeOf` (`view/view.ts`) has the same exhaustive switch with a
  run-time default: a kind written by a newer server is left out of `/api/notices` and of `unread`, and the answer is
  still 200. A pending notice of an unknown kind has no resolver and tells nobody (`push.ts`).
- **Left for the slices that write tombstones (1.13, 5.1, 5.5).** Each opens its own branch in `canSee`, and, until
  0.8 has been live for a release, `shownState` keeps refusing tombstones in answers. Since 5.5, `shownState` lets
  `offlist` through (ADR 0019, "As built in 5.5"); `declined` and `removed` still stop an answer. A tombstone's position is not
  kept: a new wish takes the place after the last live one, and saving a list's order renumbers the wishes it orders from
  0, so a tombstone may share its old position with a live wish; whoever restores one ("Put it back", 1.13) gives it a
  new position rather than trusting the old. Some reads do not go through `canSee` and find a wish in any state:
  `computeRevealed` and `settleDue` (`gifts`), `writeThanks` through `thanksFor` and `revealed` (`thanks.ts`), and
  a guest's claim kept on a wish no longer listed (`guests.ts`). A tombstone that carries claims (1.13, 5.5) would
  reveal, settle or take a thank-you instead of answering as for a missing wish: those slices test each of them.
- **`movable` is in the CHECK, not yet in the TypeScript type.** The column's type stays `none | yearly`
  (`Recurrence`) until slice 6.2 writes and reads movable dates, so no code can store one before the one function that
  gives a movable celebration's date exists.
  (Slice 6.2a widened `Recurrence` to all three with `dateIn` and `celebration_date`, ADR 0019.)
- The snapshot test (`test/enum-rebuild.contract.test.ts`) runs the release before's database through 0017 and
  compares every answer to every seeded viewer, and the guest, with what 0.3b gave (the same bytes as
  `__answers__/money-columns.json`); then puts a tombstone of each kind on every list and compares again.

## Consequences

- A rebuild keeps every child row, and a migration that would leave a dangling row cannot commit.
- The database no longer refuses an unknown notice kind or audit action: the TypeScript types and tests do. A row
  written by a newer server and read by an older one renders nothing instead of failing.
- Every rebuild release carries a snapshot test that every answer for every seeded viewer is byte for byte the same
  before and after.
