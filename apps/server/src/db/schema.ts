// The database (SQLite via Drizzle, ADR 0002). Migrations in drizzle/ come from `pnpm db:generate` after a change here
// (test/migrations.contract.test.ts checks they agree). Routes never import this file: they go through the domain
// modules, and every answer is built by the view layer (src/view, ADR 0003).
import { sql } from 'drizzle-orm';
import { blob, check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

/** A CHECK's list of values: 'a', 'b'. The constants are ours, never input. */
const quoted = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(', ');

/** The household's people (spec §2). Under HomersLab, external_id is the edge's stable person id. */
export const person = sqliteTable('person', {
  id: text('id').primaryKey(),
  externalId: text('external_id'),
  /** Empty when nobody gave one (the edge sent none): read as "Someone" in the reader's language (ADR 0015). */
  name: text('name').notNull(),
  role: text('role', { enum: ['admin', 'adult', 'kid'] }).notNull(),
  createdAt: text('created_at').notNull(),
  /**
   * When this person last opened Keepsake (at most an hour off): under HomersLab when the edge last brought them, which
   * is all Keepsake learns, since the edge says nothing when someone leaves, so nobody it has not shown for 30 days is
   * pushed (Gate surprise L5); standalone, their session's last request (from slice 1.12; null before), where their
   * sessions, idle after 7 days, decide pushes. Admins read it on Family settings, only as `openedOf` has it. Null:
   * not since.
   */
  lastSeenAt: text('last_seen_at'),
  /** Demoted from admin: still counts as one for passkey resets until then (Gate routes M1: no demote, reset, promote). */
  adminUntil: text('admin_until'),
  /** Their passkeys were reset: their draws stay sealed to them until they confirm the reset on their new device. */
  drawsSealedAt: text('draws_sealed_at'),
  /**
   * An admin: since when, null otherwise (Gate re-attack B1). A second admin's yes to a passkey reset counts only from
   * someone who was an admin a week before it was asked: one made for the occasion is nobody's second.
   */
  adminSince: text('admin_since'),
  /** A kid whose parents let them add photos of their own to their wishes (wishes/pictures.ts); no matter for a grown-up. */
  ownPhotos: integer('own_photos').notNull().default(0),
  // Their own settings (slice 0.2; spec §11–13, ADR 0015–0017). Each stays inert until the slice that uses it.
  /** The language they read (ADR 0015): one of LANGUAGES (@keepsake/contracts), checked in TypeScript, no CHECK; null: not chosen yet. */
  language: text('language'),
  /** Their IANA time zone (ADR 0017); null: the household's (KEEPSAKE_TZ). */
  timeZone: text('time_zone'),
  /** Whether the web keeps time_zone in step with the device's (ADR 0017): on by default. */
  timeZoneAuto: integer('time_zone_auto').notNull().default(1),
  /** The currency they read amounts in (ISO 4217, ADR 0016); null: the household's. */
  currency: text('currency'),
  /**
   * Whether others read the year of their birthday, and so their age (ADR 0018, slice 4.3; set beside the birthday, on
   * "About you" from 4.8): on by default. The person and whoever keeps them read it either way.
   */
  showAge: integer('show_age').notNull().default(1),
  /** Whether immediate pushes reach them between 21:00 and 08:00 their time (ADR 0017, quiet nights): off by default. */
  nightPush: integer('night_push').notNull().default(0),
  /** A parent's switch for the notices about what their kids do (ADR 0018, slice 4.6): on by default. */
  kidNotices: integer('kid_notices').notNull().default(1),
  /** The name they go by in Keepsake, edited on "About you" and left alone by the edge's sync (slice 4.7); null: `name`. */
  displayName: text('display_name'),
  /**
   * The week (its Monday, UTC) of their last visit before the week of lastSeenAt, kept by `markSeen` (slice 1.12): the
   * admins' answer is judged as of this week's start, so a visit this week changes nothing until the next one.
   */
  seenWeekBefore: text('seen_week_before'),
  /**
   * Someone without an account, kept by family members (ADR 0018, slice 4.5): an older relative, a small child. Their
   * keepers (`manager`, as a kid's parents; the admins while none is set) keep their list, birthday and profile; they
   * get no notices and never meet the birthday gate. Backfilled for the kids who could not sign in (no edge id, no
   * passkey); a kept person who enrols with a sign-in link stops being kept, and so does one joined with an account.
   */
  kept: integer('kept').notNull().default(0),
  /**
   * "The same person?" (slice 4.5): the kept person this new account's name matched on its first request, while their
   * keepers and the admins have not answered. Yes joins the two (household/kept.ts `joinPeople`); No clears it.
   */
  joinCandidateOf: text('join_candidate_of').references((): AnySQLiteColumn => person.id, { onDelete: 'set null' }),
}, (t) => [
  uniqueIndex('person_external_id').on(t.externalId),
  check('person_role', sql`${t.role} IN ('admin', 'adult', 'kid')`),
]);

/**
 * Who manages a kid (their parents), or keeps a kept grown-up (their keepers, slice 4.5): they keep the person's list
 * and profile, and a kid's parents approve the kid's wishes. The column keeps its first name, `kid_id`.
 */
export const manager = sqliteTable('manager', {
  kidId: text('kid_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  managerId: text('manager_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.kidId, t.managerId] }), check('manager_not_self', sql`${t.kidId} <> ${t.managerId}`)]);

/** A home (where some of the family live, with a place and where parcels go) or a group of kin (ADR 0018, Model R). */
export const CIRCLE_KINDS = ['home', 'kin'] as const;
export type CircleKind = (typeof CIRCLE_KINDS)[number];
/** The circle the `circles` migration made, holding everyone, with new people joining it (ADR 0018). */
export const FAMILY_CIRCLE = 'family';

/**
 * A named circle of people (ADR 0018, slice 4.1): you see a person if you share a circle with them
 * (household/circles.ts). Admins make and change circles; a circle's stewards change its members. An empty name is
 * read as "Family" in each reader's language (words.ts): the name the migration gives the circle holding everyone.
 */
export const circle = sqliteTable('circle', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: text('kind', { enum: CIRCLE_KINDS }).notNull(),
  /** New people join it when they arrive (an admin's choice; on for the circle the migration made). */
  autoJoin: integer('auto_join').notNull().default(0),
  /** A home's place, read as where its people live ("Lives in"); null for kin, or not said. */
  place: text('place'),
  /**
   * A home's "Where parcels go" (free text): for grown-ups who share a circle with someone of the home only; never
   * seeded, logged, in a notice, a push, a feed or a guest answer (ADR 0018, docs/security.md).
   */
  parcelNote: text('parcel_note'),
  createdAt: text('created_at').notNull(),
}, (t) => [
  check('circle_kind', sql.raw(`kind IN (${quoted(CIRCLE_KINDS)})`)),
  check('circle_home_only', sql`${t.kind} = 'home' OR (${t.place} IS NULL AND ${t.parcelNote} IS NULL)`),
]);

/**
 * Who is in a circle, and who keeps it (`steward`: a grown-up who may change its members). A person is in at most one
 * home: checked in code (household/circles.ts), as the rule spans rows.
 */
export const circleMember = sqliteTable('circle_member', {
  circleId: text('circle_id').notNull().references(() => circle.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  steward: integer('steward').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.circleId, t.personId] }), index('circle_member_person').on(t.personId)]);

/**
 * Household settings that are not security settings (those come from the environment only, spec §10). Keys:
 * `currency` (ISO 4217, people.ts), `place_name` (the name the admin types for the household's place, "15:30 in
 * {place}", ADR 0017; slice 1.2), and the import's markers (import.ts).
 */
export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// Standalone sign-in (Philobiblos ADR 0010): passkeys, sessions and one-time links. Tokens are stored as SHA-256.
/**
 * An admin's reset of someone's passkeys (Gate routes M1, decided by the owner): it happens once a second admin says yes
 * or, in a household with one admin, a day after it was asked (`notBefore`). The person and the other admins are told
 * when it is asked; the person and the people of their open draws when it is done.
 */
export const passkeyReset = sqliteTable('passkey_reset', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  askedBy: text('asked_by').references(() => person.id, { onDelete: 'set null' }),
  askedAt: text('asked_at').notNull(),
  /** The moment its asker may carry it out alone: a day after the ask (RESET_WAIT_HOURS). */
  notBefore: text('not_before'),
  /** A long-standing second admin's yes (Gate re-attack B1): carried out no earlier than an hour after it. */
  approvedBy: text('approved_by').references(() => person.id, { onDelete: 'set null' }),
  approvedAt: text('approved_at'),
  doneAt: text('done_at'),
  doneBy: text('done_by').references(() => person.id, { onDelete: 'set null' }),
}, (t) => [index('passkey_reset_person').on(t.personId)]);

export const passkey = sqliteTable('passkey', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  publicKey: blob('public_key', { mode: 'buffer' }).notNull(),
  counter: integer('counter').notNull().default(0),
  transportsJson: text('transports_json').notNull().default('[]'),
  backedUp: integer('backed_up').notNull().default(0),
  label: text('label').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
  invitedBy: text('invited_by').references(() => person.id, { onDelete: 'set null' }),
}, (t) => [index('passkey_person').on(t.personId)]);

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  passkeyId: text('passkey_id').references(() => passkey.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  expiresAt: text('expires_at').notNull(),
}, (t) => [index('session_person').on(t.personId)]);

export const invite = sqliteTable('invite', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['setup', 'admin', 'self', 'recovery'] }).notNull(),
  personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdBy: text('created_by').references(() => person.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
  /**
   * A link for another device of one's own: the `invited_by` of the passkey its session signed in with, which the new
   * passkey inherits, so rotating keys never washes out who enrolled someone (Gate re-attack 2, C1). No foreign key (an
   * ALTER TABLE cannot add one that sets null): enrol inherits it only while that person is still here.
   */
  invitedBy: text('invited_by'),
}, (t) => [
  uniqueIndex('invite_token').on(t.tokenHash),
  check('invite_kind', sql`${t.kind} IN ('setup', 'admin', 'self', 'recovery')`),
]);

/**
 * How a celebration comes back (ADR 0007, 0019): never, on the same day each year, or each year on a date of its own
 * (`movable`, slice 6.2a: a festival, one date a year in `celebration_date`; celebrations/dates.ts `dateIn` is the one
 * function that reads them).
 */
export const RECURRENCES = ['none', 'yearly', 'movable'] as const;
export type Recurrence = (typeof RECURRENCES)[number];
/** Where the offer to let a yearly one's date move stands (`celebration.festival_offer`, slice 6.2b). */
export const FESTIVAL_OFFERS = ['due', 'asked', 'kept'] as const;

/** A date gifts are given for (spec §3, ADR 0007). A yearly one comes back on the same day each year. */
export const celebration = sqliteTable('celebration', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** YYYY-MM-DD: the first (or only) date. */
  date: text('date').notNull(),
  place: text('place'),
  poster: text('poster', { enum: ['pine', 'berry', 'night', 'gold'] }).notNull(),
  recurrence: text('recurrence', { enum: RECURRENCES }).notNull().$type<Recurrence>(),
  hostId: text('host_id').references(() => person.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  /** Whose birthday it is: at most one each, and the only place a birthday is kept (celebrations/birthdays.ts). */
  birthdayOf: text('birthday_of').references(() => person.id, { onDelete: 'set null' }),
  /** The year they were born, for the age they turn; null when not said. */
  birthYear: integer('birth_year'),
  /** A birthday shown as part of another's on the same day (its people and wishes are there meanwhile), or null. */
  mergedInto: text('merged_into').references((): AnySQLiteColumn => celebration.id, { onDelete: 'set null' }),
  /** A yearly one celebrated on another day this once: which of its days, and when instead (celebrations/days.ts). */
  movedFor: text('moved_for'),
  movedTo: text('moved_to'),
  /**
   * Its own IANA time zone (ADR 0017, slice 3.8), when it is celebrated in another than the household's: its slot times
   * are wall-clock times there, and its calendar entries and Google hand-off use it. Null: the household's (KEEPSAKE_TZ).
   * The celebration's own, never its host's: the form starts it at the host's zone, shown before saving.
   */
  timeZone: text('time_zone'),
  /**
   * A movable one's festival (slice 6.2b, ADR 0019): a key of packages/contracts festivals.ts, whose computed rule or
   * shipped table gives each year's date its host has not given (celebrations/dates.ts `dateIn`). Null: its host gives
   * every date. A key this release does not know gives none. Null for one that is not movable.
   */
  festival: text('festival'),
  /**
   * The offer to let a yearly one's date move (slice 6.2b): `due` for every yearly one there was when 6.2b came (the
   * migration), which the morning batch checks once; `asked` when its name and date matched a festival and its host
   * was asked; `kept` when its host chose to keep its date. Null: never asked (and never to be). Checked in TypeScript
   * (FESTIVAL_OFFERS), as columns added by ALTER TABLE are.
   */
  festivalOffer: text('festival_offer', { enum: FESTIVAL_OFFERS }),
}, (t) => [
  uniqueIndex('celebration_birthday_of').on(t.birthdayOf),
  check('celebration_poster', sql`${t.poster} IN ('pine', 'berry', 'night', 'gold')`),
  check('celebration_recurrence', sql.raw(`recurrence IN (${quoted(RECURRENCES)})`)),
]);

/**
 * Where a movable celebration's date for a year came from (ADR 0019, in the owner's order): its host's own entry, a
 * public holiday calendar (slice 6.2c, `fetched_at`), a computed rule or the shipped table (slice 6.2b, kept once the
 * date is fixed). Slice 6.2a writes only `host`.
 */
export const DATE_SOURCES = ['host', 'calendar', 'rule', 'table'] as const;
/**
 * A movable celebration's date in one year (slice 6.2a, ADR 0019): one row a year, the year its date falls in. Its
 * first one is also `celebration.date` (its first date), kept so by celebrations/celebrations.ts. It goes with its
 * celebration.
 */
export const celebrationDate = sqliteTable('celebration_date', {
  celebrationId: text('celebration_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  year: integer('year').notNull(),
  /** YYYY-MM-DD, in `year`. */
  date: text('date').notNull(),
  source: text('source', { enum: DATE_SOURCES }).notNull(),
  /** When a public calendar gave it (slice 6.2c); null for the others. */
  fetchedAt: text('fetched_at'),
  /** Whose public calendar gave it (slice 6.2c): an ISO country code; null for the others. */
  country: text('country'),
}, (t) => [
  primaryKey({ columns: [t.celebrationId, t.year] }),
  check('celebration_date_source', sql.raw(`source IN (${quoted(DATE_SOURCES)})`)),
  check('celebration_date_year', sql`substr(${t.date}, 1, 4) = printf('%04d', ${t.year})`),
]);

/**
 * Who is on a celebration (slice 6.1, ADR 0019): `celebrated`, whose lists it has, or `joins`, who joins in (gives, is
 * in its draw, sees it) with no list for it. Checked in TypeScript (CELEBRATION_ROLES), as columns added by ALTER TABLE
 * are. A birthday's own people are celebrated; anyone else on one (kept there by its draw, migration 0009) joins.
 */
export const CELEBRATION_ROLES = ['celebrated', 'joins'] as const;
export type CelebrationRole = (typeof CELEBRATION_ROLES)[number];
export const celebrationPerson = sqliteTable('celebration_person', {
  celebrationId: text('celebration_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  role: text('role', { enum: CELEBRATION_ROLES }).notNull().default('celebrated'),
}, (t) => [primaryKey({ columns: [t.celebrationId, t.personId] }), index('celebration_person_person').on(t.personId)]);

/**
 * The day a celebration is celebrated on (celebrations/days.ts), for one time it comes: asked of the family (`open`), or
 * chosen (`date`, and from when to when). Two at most: one a birthday's own person does not see (`hidden`), one they do.
 */
export const dayPlan = sqliteTable('day_plan', {
  id: text('id').primaryKey(),
  celebrationId: text('celebration_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  /** The celebration's own day this is about, and the day it had before any choice (a one-off's own day moves). */
  forDate: text('for_date').notNull(),
  was: text('was').notNull(),
  hidden: integer('hidden').notNull().default(0),
  kids: integer('kids').notNull().default(1),
  open: integer('open').notNull().default(0),
  askedBy: text('asked_by').references(() => person.id, { onDelete: 'set null' }),
  date: text('date'),
  fromTime: text('from_time'),
  toTime: text('to_time'),
  remindedOn: text('reminded_on'),
  createdAt: text('created_at').notNull(),
}, (t) => [uniqueIndex('day_plan_celebration').on(t.celebrationId, t.hidden)]);

export const dayOption = sqliteTable('day_option', {
  id: text('id').primaryKey(),
  planId: text('plan_id').notNull().references(() => dayPlan.id, { onDelete: 'cascade' }),
  date: text('date').notNull(),
  fromTime: text('from_time'),
  toTime: text('to_time'),
}, (t) => [index('day_option_plan').on(t.planId)]);

export const DAY_ANSWERS = ['yes', 'maybe', 'no'] as const;
export const dayAnswer = sqliteTable('day_answer', {
  optionId: text('option_id').notNull().references(() => dayOption.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  answer: text('answer', { enum: DAY_ANSWERS }).notNull(),
}, (t) => [primaryKey({ columns: [t.optionId, t.personId] }), check('day_answer_answer', sql`${t.answer} IN ('yes', 'maybe', 'no')`)]);

/**
 * A wish's states (ADR 0007, 0019): 'listed' (the household sees it), 'awaiting_parent' (a kid's, until a manager
 * approves it), 'suggested' (someone else's idea for the person, until the person or a kid's manager approves it), and
 * three tombstones the CHECK allows from `enum_rebuild` (slice 0.3c): 'declined' (a suggestion or a kid's waiting wish
 * said no to, slice 5.1a: written since then),
 * 'removed' (a kid's removal, slice 1.13: written since then), 'offlist' (a gift brought from off the list, slice 5.5).
 * A tombstone is outside the 300-wish cap and positions. Until its slice, one is seen by nobody (wishes.ts `canSee`).
 * A removed one is seen by whoever keeps its person as a `RemovedWish`, and by whoever has a gift on it as it read
 * before (wishes.ts `asBefore`); a declined one (written since slice 5.1a) by whoever could have said yes or no to it,
 * as a `DeclinedWish` under "Said no": no answer carries the state itself, nor any tombstone before slice 0.8's
 * tolerant web has been live a release (ADR 0021).
 */
export const WISH_STATES = ['listed', 'awaiting_parent', 'suggested', 'declined', 'removed', 'offlist'] as const;
export type WishState = (typeof WISH_STATES)[number];
/** The tombstones: on no list, in no count, in no position. */
export const WISH_TOMBSTONES = ['declined', 'removed', 'offlist'] as const satisfies readonly WishState[];
/** On the person's list: what the 300-wish cap counts and the person orders. */
export const WISH_ON_LIST = ['listed', 'awaiting_parent'] as const satisfies readonly WishState[];
/** What a decline may come from (slice 5.1a): a suggestion, or a kid's wish waiting for a parent. */
export const DECLINED_FROM = ['suggested', 'awaiting_parent'] as const satisfies readonly WishState[];
export type DeclinedFrom = (typeof DECLINED_FROM)[number];
/** Not a tombstone: what a new wish's position is counted after. */
export const WISH_LIVE = WISH_STATES.filter((s): s is Exclude<WishState, (typeof WISH_TOMBSTONES)[number]> => !(WISH_TOMBSTONES as readonly string[]).includes(s));

/** A wish (ADR 0007): belongs to its person; for one celebration, or any time (celebration_id null). */
export const wish = sqliteTable('wish', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  celebrationId: text('celebration_id').references(() => celebration.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  /** Stored as typed, never fetched (spec §8: adding from a link comes in M5 through a hardened egress). */
  link: text('link'),
  /** In minor units of `price_currency` (money/currencies.ts `minorDigits`). */
  priceMinor: integer('price_minor'),
  quantity: integer('quantity').notNull().default(1),
  note: text('note'),
  mostWanted: integer('most_wanted').notNull().default(0),
  position: integer('position').notNull(),
  state: text('state', { enum: WISH_STATES }).notNull(),
  addedBy: text('added_by').references(() => person.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /**
   * The one-off celebration it was for until that day passed and it became any time (ADR 0007); cleared when it is
   * moved. Never sent: a late gift for that day still counts for it (ADR 0003).
   */
  wasFor: text('was_for').references(() => celebration.id, { onDelete: 'set null' }),
  /** Its picture's name, a new one with each picture (wish_picture); null without one. */
  pictureId: text('picture_id'),
  /**
   * The currency the price was typed in (ISO 4217, ADR 0016): the household's when it was written (slice 0.3b; a
   * person picks another from slice 3.1). Null exactly when there is no price; never changed by a change of the
   * household's currency. CHECK `wish_price_currency` (from `enum_rebuild`): a price and its currency come together.
   */
  priceCurrency: text('price_currency'),
  /**
   * When a kid removed it, and who (slice 1.13, ADR 0018): set with state 'removed', cleared when a keeper puts it back.
   * A removed wish with no claim and no group gift is purged 30 days after `removed_at` (jobs/morning.ts); one with a
   * claim or a group gift stays as long as they do. Never sent but in a keeper's "Removed by {kid}" group. From slice
   * 5.1b a grown-up's removal of a listed wish someone has a gift on sets them too (audit `wish_removed`, not
   * `wish_kid_removed`): kept for its givers only, never in anyone's "Removed by".
   */
  removedAt: text('removed_at'),
  removedBy: text('removed_by').references(() => person.id, { onDelete: 'set null' }),
  /**
   * The state it had when the kid removed it (slice 1.13): "Put it back" returns it there, and only one removed from
   * the list is still seen by whoever has a gift on it (a waiting one never was). Set and cleared with `removed_at`.
   */
  removedFrom: text('removed_from', { enum: WISH_ON_LIST }),
  /**
   * The last yes or no to it as a suggestion or a kid's waiting wish, and whose (slice 5.1a, ADR 0019): set by approve
   * and decline, cleared when a declined one is brought back. A declined wish is purged 30 days after `decided_at`
   * (jobs/morning.ts). Never sent but as the day in a decider's "Said no" group.
   */
  decidedAt: text('decided_at'),
  decidedBy: text('decided_by').references(() => person.id, { onDelete: 'set null' }),
  /** The optional word said with a no, for the suggester (slice 5.1a stores it; the notice that carries it is 5.1b's). */
  declineWord: text('decline_word'),
  /**
   * The state it had when it was declined (slice 5.1a): 'suggested' or 'awaiting_parent'. "Bring back" returns it there,
   * and who sees it under "Said no" is who could have said yes or no to it then. Set with state 'declined', cleared
   * when it is brought back.
   */
  declinedFrom: text('declined_from', { enum: DECLINED_FROM }),
  /**
   * What a listed wish read before its kid changed it alone (slice 4.6b, ADR 0018), for their parents' "Undo": JSON
   * `{ audit, day, was, now }` (notices/before.ts): the audit row of the run's first change (the one `kid_did` points
   * at), the household day it started, the editable fields as the parents last accepted them and as the kid left them.
   * A parent's undo, or a keeper's own edit, clears it. Never sent.
   */
  beforeJson: text('before_json'),
  /**
   * Whether it was added as a suggestion for its person (slice 4.6d review, ADR 0018): 1 from `addWish` when someone
   * who does not keep the person's list added it, kept whatever its state since. A kid never learns who suggested a
   * wish of theirs (view/view.ts `suggestedToMe`): this says which wishes those are, not who keeps the kid today, so the
   * suggester stays hidden after becoming one of the kid's keepers. Filled by `was_suggestion` (0028) for the rows that
   * tell. Never sent.
   */
  wasSuggestion: integer('was_suggestion').notNull().default(0),
  /**
   * "I'll get it myself if it's a yes" (slice 5.1c, ADR 0019): the grown-up who suggested it and will get it, set by
   * them while it is a suggestion. The yes that lists it claims it for them in the same transaction (gifts.ts
   * `claimHolds`) and clears it; so does a listing that cannot claim it for them. Kept while it waits after its kid's
   * yes and while it is declined, so "Bring back" brings the whole suggestion back. Sent to its suggester only
   * (`Wish.holdForMe`), never to the list's person or anyone else.
   */
  holdFor: text('hold_for').references(() => person.id, { onDelete: 'set null' }),
}, (t) => [
  index('wish_person').on(t.personId, t.position),
  index('wish_celebration').on(t.celebrationId),
  check('wish_state', sql.raw(`state IN (${quoted(WISH_STATES)})`)),
  check('wish_quantity', sql`${t.quantity} BETWEEN 1 AND 99`),
  check('wish_price', sql`${t.priceMinor} IS NULL OR ${t.priceMinor} >= 0`),
  check('wish_price_currency', sql`(${t.priceMinor} IS NULL) = (${t.priceCurrency} IS NULL)`),
]);

/**
 * Someone born on the same day asked to make two birthdays one (birthdays.ts): from their birthday to the other, until
 * the other says yes or no, it is taken back, or a day changes.
 */
export const birthdayAsk = sqliteTable('birthday_ask', {
  fromId: text('from_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  toId: text('to_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  askedOn: text('asked_on').notNull(),
}, (t) => [primaryKey({ columns: [t.fromId, t.toId] })]);

/** A wish's picture (wishes/pictures.ts): a small JPEG its adder's device drew, apart from the wish so that lists stay light. */
export const wishPicture = sqliteTable('wish_picture', {
  wishId: text('wish_id').primaryKey().references(() => wish.id, { onDelete: 'cascade' }),
  jpeg: blob('jpeg', { mode: 'buffer' }).notNull(),
});

/** Sizes, likes and "please no" (spec §3), kept by the person (or a kid's manager), each part dated. */
export const profile = sqliteTable('profile', {
  personId: text('person_id').primaryKey().references(() => person.id, { onDelete: 'cascade' }),
  sizesJson: text('sizes_json').notNull().default('[]'),
  sizesUpdatedAt: text('sizes_updated_at'),
  likesJson: text('likes_json').notNull().default('[]'),
  likesUpdatedAt: text('likes_updated_at'),
  pleaseNoJson: text('please_no_json').notNull().default('[]'),
  pleaseNoUpdatedAt: text('please_no_updated_at'),
  /**
   * The profile as it read before its kid changed it alone (slice 4.6b, ADR 0018), for their parents' Undo: JSON
   * `{ audit, day, was, now }` as `wish.before_json`, at most one run a day per kid. Cleared by the undo or a keeper's change.
   * Never sent.
   */
  beforeJson: text('before_json'),
});

/**
 * What an admin did to someone else's sign-in (an admin's passkey reset), and what a host did to a draw (ADR 0004:
 * who created, changed, drew, re-drew, removed it or set its reveal, and refused tries; never the pairs). Kept when a
 * person or the draw is removed.
 */
export const AUDIT_ACTIONS = [
  'passkeys_reset', 'draw_created', 'draw_changed', 'drawn', 'redrawn', 'draw_refused', 'reveal_set', 'draw_removed', 'draw_moved', 'draw_cleared',
  // M4: an admin removed a question (never who asked it); guest links made, opened (on each of their two devices) and revoked;
  // a sheet imported; an admin released an imported reservation.
  'question_removed', 'link_created', 'link_revoked', 'imported', 'reservation_released', 'link_opened', 'link_reissued',
  // The Gate (routes M1): every step of taking over a sign-in is audited, and a reset needs a second admin or a day.
  'role_changed', 'invite_created', 'invite_cancelled', 'reset_asked', 'reset_cancelled', 'reset_confirmed',
  // The Gate's re-attack (B1): the second admin's yes, and every person added (an admin made for the occasion shows).
  'reset_approved', 'person_created',
  // The second re-attack (C2): someone ended another's sessions (the person is told who).
  'sessions_ended',
  // A guest link kept longer by whoever may make it, and a guest's ask for that (ADR 0009, 2026-12-25).
  'link_kept', 'link_asked',
  // A kid removed a wish of theirs, and a keeper put one back (slice 1.13): `kid_did` and `claim_lost` (slice 4.6a) point
  // at the first.
  'wish_kid_removed', 'wish_put_back',
  // A suggestion or a kid's waiting wish said no to, and one brought back (slice 5.1a): 4.6b's `kid_did` points at a
  // kid's own no.
  'wish_said_no', 'wish_brought_back',
  // An admin changed a kid's parents, or a grown-up added a child with other parents (slice 1.4): `parent_made` points at it.
  'managers_changed',
  // Circles decide who sees whom (ADR 0018, slice 4.1a): every change to one, and to who is in it, is kept.
  'circle_created', 'circle_changed', 'circle_removed', 'circle_members_set',
  // An admin relabelled a price from "Prices that look like another currency", or said the rest are right (slice 3.1).
  'price_relabelled', 'odd_prices_checked',
  // A celebration's own zone changed while a time was chosen or asked about (slice 3.8): the moment it names moved.
  'celebration_zone_changed',
  // A kid changed whether others read their age (slice 4.3, ADR 0018 "parents told"): 4.6b's `kid_did` points at it.
  'show_age_kid_changed',
  // "The same person?" (slice 4.5): an account joined with a kept person (subject: the kept person, who stays), or
  // said to be someone else (subject: the account).
  'people_joined', 'not_same_person',
  // What a kid did alone, their parents told (slice 4.6b, ADR 0018): `kid_did` points at each; a parent's undo of a
  // change is kept too.
  'wish_kid_edited', 'wish_change_undone', 'birthday_kid_changed', 'profile_kid_changed', 'profile_change_undone', 'kid_thanked', 'kid_signed_out',
  // A grown-up removed a listed wish (slice 5.1b): kept hidden for its givers while one has a gift on it, else gone at
  // once; `claim_lost` points at it.
  'wish_removed',
  // An answer to a question changed or deleted by one who answers for its person, or by an admin (slice 5.6, ADR 0019):
  // subject the question, never who asked it.
  'answer_edited', 'answer_removed',
] as const;
export const audit = sqliteTable('audit', {
  id: text('id').primaryKey(),
  at: text('at').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action', { enum: AUDIT_ACTIONS }).notNull(),
  subjectId: text('subject_id').notNull(),
}, (t) => [
  index('audit_subject').on(t.subjectId),
  // No CHECK on action (ADR 0021, from `enum_rebuild`): AUDIT_ACTIONS and the typed writers are the guard.
]);

// Gifts (spec §3, ADR 0003): claims and group gifts. The surprise: nothing here ever reaches the person a wish is for
// (or a kid) except through the view layer's thank-yous after the occasion, for givers who chose to be named. When a
// gift reaches its person is computed when read: the day after the later of the occasion stored when it was given,
// the wish's current occasion and the day it was given (gifts/gifts.ts), so the reveal only ever moves later; once its
// person has it, `revealed_on` keeps it theirs.

/** How a claim reaches its person (slice 5.3): I bring it, I post it, someone brings it. */
export const CLAIM_HOWS = ['bring', 'post', 'someone'] as const;
export type ClaimHow = (typeof CLAIM_HOWS)[number];

/**
 * "I'll get this": one giver's claim on a wish, for `quantity` of it; then bought, then given (`given_on`). A removed
 * giver's bought or given claim stays, without a giver and never named, so neither the wish nor a thank-you changes
 * because of it; one only claimed goes with them. `named`: the giver puts their name on it (thank-yous).
 */
export const claim = sqliteTable('claim', {
  id: text('id').primaryKey(),
  wishId: text('wish_id').notNull().references(() => wish.id, { onDelete: 'cascade' }),
  giverId: text('giver_id').references(() => person.id, { onDelete: 'set null' }),
  quantity: integer('quantity').notNull(),
  state: text('state', { enum: ['claimed', 'bought', 'given'] }).notNull(),
  givenOn: text('given_on'),
  /** When given: its occasion's day then. The reveal only ever moves later (ADR 0003). */
  occasionOn: text('occasion_on'),
  /** The first day its person had it: from then on it stays theirs (no un-giving, no date correction hides it again). */
  revealedOn: text('revealed_on'),
  named: integer('named').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /**
   * A guest's claim (ADR 0009): the link they came with; giver_id is then null (gifts/gifts.ts never sets both). Added
   * by ALTER TABLE in 0003 (a rebuild inside the migration's transaction would cascade), hence last and without a CHECK.
   */
  guestId: text('guest_id').references((): AnySQLiteColumn => guestLink.id, { onDelete: 'set null' }),
  /** A Reserved row of the sheet import whose buyer is nobody here (review L1): nobody's claim, an admin releases it. */
  imported: integer('imported').notNull().default(0),
  /**
   * The day its giver says they give it (household day; null: not said). Theirs alone to see and to change, up to and on
   * that day; from the day after, the gift is given and its person has it (gifts/gifts.ts settleDue, ADR 0003).
   */
  giveOn: text('give_on'),
  /**
   * How it reaches its person (slice 5.3, ADR 0019): `bring` (I bring it), `post` (I post it), `someone` (someone brings
   * it); null: not said. Read by givers only. Checked in TypeScript (CLAIM_HOWS), as the columns added by ALTER TABLE
   * are, so no rebuild. A bought claim that is brought is given the day after its day; a posted one reaches its person
   * only once it is marked arrived (`arrived_at`).
   */
  how: text('how', { enum: CLAIM_HOWS }),
  /** The day it was marked bought (household day; null: not bought, or bought before 5.3 and not backfilled). */
  boughtOn: text('bought_on'),
  /** When someone marked a posted gift arrived (its giver, or a keeper of its person): its person has it from then. */
  arrivedAt: text('arrived_at'),
  /** The last day its giver answered "Not yet" to "Did it arrive?" (asked again 7 days on, `asks` times at most). */
  askedOn: text('asked_on'),
  /** How many times "Not yet" was answered: at ARRIVAL_ASKS it rests. */
  asks: integer('asks').notNull().default(0),
}, (t) => [
  uniqueIndex('claim_wish_giver').on(t.wishId, t.giverId),
  uniqueIndex('claim_wish_guest').on(t.wishId, t.guestId),
  index('claim_giver').on(t.giverId),
  check('claim_state', sql`${t.state} IN ('claimed', 'bought', 'given')`),
  check('claim_quantity', sql`${t.quantity} BETWEEN 1 AND 99`),
  check('claim_named', sql`${t.named} IN (0, 1)`),
  check('claim_given', sql`(${t.state} = 'given') = (${t.givenOn} IS NOT NULL)`),
]);

/**
 * Giving together (slice 5.4, ADR 0019): a grown-up a claim's giver gives it with, up to three a claim. Any of them
 * marks it bought or given, says its day and how it goes; each may step off; all are thanked. Never on a guest's claim
 * or a group gift (a group gift has shares). `named`: this co-giver puts their name on it, as `claim.named` for its
 * giver. `added_at`: whether a draw keeps their name from its people is read from it, as from a claim's `created_at`.
 * `added_by`: the giver who added them, whom their `giving_with` names even once the claim has passed on (null once
 * that giver left the household). A co-giver who leaves the household goes from it; a giver who leaves passes it to
 * the first co-giver (people.ts).
 */
export const claimWith = sqliteTable('claim_with', {
  id: text('id').primaryKey(),
  claimId: text('claim_id').notNull().references(() => claim.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  named: integer('named').notNull().default(0),
  addedAt: text('added_at').notNull(),
  addedBy: text('added_by').references(() => person.id, { onDelete: 'set null' }),
}, (t) => [
  uniqueIndex('claim_with_claim_person').on(t.claimId, t.personId),
  index('claim_with_person').on(t.personId),
  check('claim_with_named', sql`${t.named} IN (0, 1)`),
]);

/** A wish several givers chip into: its organizer, a target, open → bought → given (`given_on`). */
export const groupGift = sqliteTable('group_gift', {
  wishId: text('wish_id').primaryKey().references(() => wish.id, { onDelete: 'cascade' }),
  organizerId: text('organizer_id').references(() => person.id, { onDelete: 'set null' }),
  /** In minor units of `currency`, as every share of it. */
  targetMinor: integer('target_minor').notNull(),
  state: text('state', { enum: ['open', 'bought', 'given'] }).notNull(),
  givenOn: text('given_on'),
  occasionOn: text('occasion_on'),
  revealedOn: text('revealed_on'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** The day its target last went up after someone chipped in: once a day at most (Gate re-attack 2, Q3). */
  raisedOn: text('raised_on'),
  /** The currency of its target and shares (ISO 4217, ADR 0016): the household's when it was started; it never changes. */
  currency: text('currency').notNull(),
}, (t) => [
  check('group_gift_state', sql`${t.state} IN ('open', 'bought', 'given')`),
  check('group_gift_target', sql`${t.targetMinor} BETWEEN 1 AND 100000000000`),
  check('group_gift_given', sql`(${t.state} = 'given') = (${t.givenOn} IS NOT NULL)`),
]);

/** One giver's share of a group gift; `named` as for a claim; a removed giver's share stays, without a giver, once the gift is given (before, it goes with them). */
export const share = sqliteTable('share', {
  id: text('id').primaryKey(),
  wishId: text('wish_id').notNull().references(() => groupGift.wishId, { onDelete: 'cascade' }),
  giverId: text('giver_id').references(() => person.id, { onDelete: 'set null' }),
  /** In minor units of its group gift's currency. */
  amountMinor: integer('amount_minor').notNull(),
  named: integer('named').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => [
  uniqueIndex('share_wish_giver').on(t.wishId, t.giverId),
  index('share_giver').on(t.giverId),
  check('share_amount', sql`${t.amountMinor} BETWEEN 1 AND 100000000000`),
  check('share_named', sql`${t.named} IN (0, 1)`),
]);

/**
 * How often a giver changed their own share of a group gift on a day (Gate re-attack R1): at most SHARE_CHANGES_A_DAY,
 * so "enough" can only be searched slowly. Kept when the share is taken back; one row per gift and giver, the day's.
 */
export const shareChange = sqliteTable('share_change', {
  wishId: text('wish_id').notNull().references(() => wish.id, { onDelete: 'cascade' }),
  giverId: text('giver_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  day: text('day').notNull(),
  changes: integer('changes').notNull(),
}, (t) => [primaryKey({ columns: [t.wishId, t.giverId] })]);

// Draws (spec §3, ADR 0004): one per celebration and year. Who draws whom is only ever in draw_assignment, sealed per
// giver with AES-256-GCM under a key that is not in the database (draws/sealed.ts); nothing else here depends on it.

/**
 * A celebration's draw for one year (its occasion: the celebration's day that year, read from the celebration, so a
 * postponed day moves it). Rules: kids draw only with kids_draw; not_last_year keeps everyone from last year's person.
 * draw_together_at: nobody opens before it. reveal_on: from that day (and only after the occasion) the participants
 * see every pair; null is never.
 */
export const draw = sqliteTable('draw', {
  id: text('id').primaryKey(),
  celebrationId: text('celebration_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  year: integer('year').notNull(),
  rulesVersion: integer('rules_version').notNull(),
  /** In minor units of `budget_currency`. */
  budgetMinor: integer('budget_minor'),
  kidsDraw: integer('kids_draw').notNull().default(0),
  notLastYear: integer('not_last_year').notNull().default(0),
  drawTogetherAt: text('draw_together_at'),
  revealOn: text('reveal_on'),
  drawnAt: text('drawn_at'),
  /**
   * The celebration's day this draw was drawn for (set at drawing, only ever moved later): the draw's day is the later
   * of this and the celebration's day now, so moving the celebration can never bring "its day has come" or the reveal
   * forward (PR #10 review, H2).
   */
  occasionOn: text('occasion_on'),
  /** The day every pair was first shown: once revealed, it stays revealed. */
  revealedAt: text('revealed_at'),
  /** Set when the names were drawn again after someone had opened theirs: everyone is told to open theirs again. */
  redrawnAt: text('redrawn_at'),
  createdBy: text('created_by').references(() => person.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /**
   * The budget's currency (ISO 4217, ADR 0016): the household's when a budget was first set, then frozen with the draw
   * while it has a budget; null exactly when it has none.
   */
  budgetCurrency: text('budget_currency'),
}, (t) => [
  uniqueIndex('draw_celebration_year').on(t.celebrationId, t.year),
  check('draw_budget', sql`${t.budgetMinor} IS NULL OR ${t.budgetMinor} BETWEEN 1 AND 100000000000`),
  check('draw_budget_currency', sql`(${t.budgetMinor} IS NULL) = (${t.budgetCurrency} IS NULL)`),
  check('draw_flags', sql`${t.kidsDraw} IN (0, 1) AND ${t.notLastYear} IN (0, 1)`),
]);

/**
 * Who is in a draw. kind 'person': someone of the household; 'guest': someone with a personal draw link (ADR 0009, M4).
 * opened_at: when they first opened theirs (counted for "4 of 6 opened", never shown per person).
 */
export const drawParticipant = sqliteTable('draw_participant', {
  id: text('id').primaryKey(),
  drawId: text('draw_id').notNull().references(() => draw.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: ['person', 'guest'] }).notNull(),
  personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
  openedAt: text('opened_at'),
  createdAt: text('created_at').notNull(),
  /**
   * kind 'guest': their link (draws/draws.ts sets it, and never a person_id, for a guest). Added by ALTER TABLE in 0003:
   * rebuilding this table inside the migration's transaction would cascade into the sealed rows.
   */
  guestId: text('guest_id').references((): AnySQLiteColumn => guestLink.id, { onDelete: 'cascade' }),
}, (t) => [
  uniqueIndex('draw_participant_person').on(t.drawId, t.personId),
  uniqueIndex('draw_participant_guest').on(t.drawId, t.guestId),
  check('draw_participant_kind', sql`${t.kind} IN ('person', 'guest')`),
  check('draw_participant_has_person', sql`${t.kind} <> 'person' OR ${t.personId} IS NOT NULL`),
]);

/**
 * What stays of a drawn, unrevealed draw that went (its celebration removed, the draw removed, its people or rules
 * changed, someone leaving): who was in it and its day, never its pairs. Gifts its people made for each other up to that
 * day stay unnamed, as while the draw was there (ADR 0003, 0004; second review M3, L6): while its draw lives, until the
 * draw itself is revealed; once the draw is gone, until the reveal date it had, if it had one and it has passed after
 * its day; with "never", for good.
 */
export const drawVeil = sqliteTable('draw_veil', {
  id: text('id').primaryKey(),
  /**
   * The draw it was written for while that draw lives on (a re-draw, someone leaving): it then follows the draw's own
   * reveal and day, as they are now (third review L8). When the draw goes, its day and reveal date are copied here.
   */
  drawId: text('draw_id').references(() => draw.id, { onDelete: 'set null' }),
  peopleJson: text('people_json').notNull(),
  on: text('on').notNull(),
  revealOn: text('reveal_on'),
  createdAt: text('created_at').notNull(),
});

/** Each try to draw a celebration's names in a year (drawn, re-drawn or refused): counted per celebration and year, so removing and re-creating a draw does not reset them. */
export const drawTry = sqliteTable('draw_try', {
  id: text('id').primaryKey(),
  celebrationId: text('celebration_id').notNull().references(() => celebration.id, { onDelete: 'cascade' }),
  year: integer('year').notNull(),
  at: text('at').notNull(),
}, (t) => [index('draw_try_celebration').on(t.celebrationId, t.year, t.at)]);

/** Two participants who never draw each other, either way (the host's to see and change). */
export const drawExclusion = sqliteTable('draw_exclusion', {
  drawId: text('draw_id').notNull().references(() => draw.id, { onDelete: 'cascade' }),
  a: text('a').notNull().references(() => drawParticipant.id, { onDelete: 'cascade' }),
  b: text('b').notNull().references(() => drawParticipant.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.drawId, t.a, t.b] }), check('draw_exclusion_order', sql`${t.a} < ${t.b}`)]);

/**
 * One giver's receiver, sealed (AES-256-GCM, its own IV, the draw and the giver bound in as associated data, a padded
 * plaintext so every row is the same length). Written in the givers' order, so neither the order of rows nor their
 * size says anything about who drew whom. key_id: which key sealed it (a short hash, not the key).
 */
export const drawAssignment = sqliteTable('draw_assignment', {
  drawId: text('draw_id').notNull().references(() => draw.id, { onDelete: 'cascade' }),
  giverId: text('giver_id').notNull().references(() => drawParticipant.id, { onDelete: 'cascade' }),
  sealed: blob('sealed', { mode: 'buffer' }).notNull(),
  keyId: text('key_id').notNull(),
}, (t) => [primaryKey({ columns: [t.drawId, t.giverId] })]);

// M4 (spec §2, ADR 0008, 0009): guests by link, anonymous questions, ideas.

/**
 * A guest's link (ADR 0009), which is also the guest: nobody outside the household gets an account. kind 'share': one
 * person's wishes (person_id), made by another grown-up (a kid's: a parent), never the person. kind 'draw': a personal
 * link for one named guest to one celebration's draw (celebration_id), made by its host; it expires at the end of the
 * draw's day, household time (computed when read). The token (256 bits) travels in the link's #fragment and is kept
 * here as its SHA-256 only. A link opens on two devices: opened_at and opened_by (the device's hash) are set by the
 * first exchange, second_at and second_by by the next, which spends the token (review N2, M-a); a new address (review M-b) puts a new token on the same row. label: who it is for, from its maker; guest_name: the name the guest gives (claims wait for it).
 * approved_at: set when it is made.
 */
export const guestLink = sqliteTable('guest_link', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['share', 'draw'] }).notNull(),
  personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
  celebrationId: text('celebration_id').references(() => celebration.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  guestName: text('guest_name'),
  tokenHash: text('token_hash').notNull(),
  createdBy: text('created_by').references(() => person.id, { onDelete: 'set null' }),
  approvedAt: text('approved_at'),
  createdAt: text('created_at').notNull(),
  revokedAt: text('revoked_at'),
  openedAt: text('opened_at'),
  openedBy: text('opened_by'),
  // A new address (review M-b, R-1): when it last got one, how often, and when its earlier address was last used.
  reissuedAt: text('reissued_at'),
  reissueCount: integer('reissue_count').notNull().default(0),
  earlierLastUsedAt: text('earlier_last_used_at'),
  // The second device (ADR 0009, decided 2026-12-24: a phone and a computer): set once, as opened_at and opened_by are.
  secondAt: text('second_at'),
  secondBy: text('second_by'),
  // How long it works (2026-12-25), whichever comes first: an instant, and how many visits it opens (null: no limit).
  // A share link's only; a draw link ends with its draw's day.
  endsAt: text('ends_at'),
  maxOpens: integer('max_opens'),
  opensUsed: integer('opens_used').notNull().default(0),
  /** The day its guest last asked for more (once a day); cleared when it is kept longer or gets a new address. */
  askedOn: text('asked_on'),
  /** The language its page opens in (ADR 0015, slice 2.5: its maker picks it, by default their own; its guest may change it); null: the device's. */
  language: text('language'),
  /** The currency its amounts are read in (ADR 0016); null: the household's. */
  currency: text('currency'),
}, (t) => [
  uniqueIndex('guest_link_token').on(t.tokenHash),
  index('guest_link_person').on(t.personId),
  index('guest_link_celebration').on(t.celebrationId),
  check('guest_link_kind', sql`${t.kind} IN ('share', 'draw')`),
  check('guest_link_target', sql`(${t.kind} = 'share' AND ${t.personId} IS NOT NULL AND ${t.celebrationId} IS NULL) OR (${t.kind} = 'draw' AND ${t.celebrationId} IS NOT NULL AND ${t.personId} IS NULL)`),
]);

/**
 * A guest's session of one link on one device (review M-a): the device is the cookie __Host-keepsake_guest (256 random bits,
 * SHA-256 here as device_hash), which holds the sessions of every link it opened; a session is found by link and
 * device. Made from a link's token by a POST; it ends with the link (expires_at: at most 400 days) or after 30 days
 * without use (last_seen_at).
 */
export const guestSession = sqliteTable('guest_session', {
  id: text('id').primaryKey(),
  linkId: text('link_id').notNull().references(() => guestLink.id, { onDelete: 'cascade' }),
  deviceHash: text('device_hash').notNull(),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at').notNull(),
  expiresAt: text('expires_at').notNull(),
}, (t) => [index('guest_session_link').on(t.linkId), uniqueIndex('guest_session_device').on(t.deviceHash, t.linkId)]);

/**
 * One anonymous question to a person about their wishes (ADR 0008): one answer, no chat. The asker (a person or a
 * guest) is kept so they find theirs and so limits hold; only questions/questions.ts compares it with the caller, and
 * nothing ever returns it. deliver_at: 08:00 household time on the day after it was asked; before then only its asker
 * sees it. Ids are random (no time in them). state: open → answered (in words, or with a wish: answer_wish_id) or
 * declined. kind (from `enum_rebuild`, ADR 0019, 0021): 'anonymous', every question so far; 'named' (the asker shows
 * their name) is written from slice 5.6 on. Not `open`, which is a state.
 *
 * From `answers` (slice 5.6, ADR 0019): a named question is delivered at once (deliver_at = asked_at) to whoever answers
 * for its person, who reads the asker's name; `answer_to` is whom its answer is for: 'asker' (only them) or 'givers'
 * (everyone giving to the person), chosen by the answerer; null on an anonymous question, whose answer is always for
 * everyone giving, and on one not answered. `answer_edited_at`: when the answer was last changed (by an answerer or an
 * admin, audited `answer_edited`); a deleted answer leaves the question open again, with no trace of the words.
 * Checked in TypeScript (QUESTION_ANSWER_TO), as columns added by ALTER TABLE are.
 */
export const QUESTION_KINDS = ['anonymous', 'named'] as const;
export const QUESTION_ANSWER_TO = ['asker', 'givers'] as const;
export type QuestionAnswerTo = (typeof QUESTION_ANSWER_TO)[number];
export const question = sqliteTable('question', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  askerId: text('asker_id').references(() => person.id, { onDelete: 'set null' }),
  askerGuestId: text('asker_guest_id').references(() => guestLink.id, { onDelete: 'set null' }),
  text: text('text').notNull(),
  askedAt: text('asked_at').notNull(),
  deliverAt: text('deliver_at').notNull(),
  state: text('state', { enum: ['open', 'answered', 'declined'] }).notNull(),
  answer: text('answer'),
  answerWishId: text('answer_wish_id').references(() => wish.id, { onDelete: 'set null' }),
  answeredAt: text('answered_at'),
  kind: text('kind', { enum: QUESTION_KINDS }).notNull().default('anonymous'),
  answerTo: text('answer_to', { enum: QUESTION_ANSWER_TO }),
  answerEditedAt: text('answer_edited_at'),
}, (t) => [
  index('question_person').on(t.personId, t.deliverAt),
  index('question_asker').on(t.askerId),
  check('question_state', sql`${t.state} IN ('open', 'answered', 'declined')`),
  check('question_one_asker', sql`${t.askerId} IS NULL OR ${t.askerGuestId} IS NULL`),
  check('question_kind', sql.raw(`kind IN (${quoted(QUESTION_KINDS)})`)),
]);

/** A gift idea a grown-up keeps for a person (spec §3): shared with the other givers, never shown to that person or a kid. */
export const idea = sqliteTable('idea', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  authorId: text('author_id').references(() => person.id, { onDelete: 'set null' }),
  text: text('text').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [index('idea_person').on(t.personId)]);

/**
 * "I'm making or buying something for {name}" (slice 4.6c, ADR 0018): a kid's own note of a gift, free text. Read by
 * the kid and the kid's parents (the admins when none is set), never by the person it is for, whoever else keeps them.
 * Not a claim: it is in no claim, count or feed, and the wish list never knows of it (kids/kid-gifts.ts).
 */
export const kidGift = sqliteTable('kid_gift', {
  id: text('id').primaryKey(),
  kidId: text('kid_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  forId: text('for_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  createdAt: text('created_at').notNull(),
}, (t) => [
  index('kid_gift_kid').on(t.kidId),
  check('kid_gift_not_self', sql`${t.kidId} <> ${t.forId}`),
]);

/**
 * What someone calls a person in the family (slice 4.7): "Papa", "Mamie", "Granny Ada". Read by that viewer only, as
 * `callName` beside the person's name, and by whoever keeps the viewer (a kid's parents, who may set it for the kid);
 * never by the person it names, anyone else or a guest (household/nicknames.ts). Removing either person removes it.
 */
export const nickname = sqliteTable('nickname', {
  viewerId: text('viewer_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
}, (t) => [
  primaryKey({ columns: [t.viewerId, t.personId] }),
  check('nickname_not_self', sql`${t.viewerId} <> ${t.personId}`),
]);

// --- M5: notices, Web Push, reminders, thank-yous (ADR 0010) -----------------------------------------------------

/**
 * What is new for one person (ADR 0010): a pointer (kind, the celebration, question or thank-you it is about), never
 * its content; the view layer builds each from what the person may see when they read it. The id is a hash of
 * (person, kind, subject, day), so the same notice is made once however often the morning batch runs. Only things the
 * person may know make one: never a gift, an idea, a hidden question or its asker, or another's reminder.
 */
/**
 * The kinds of notice. The Gate's second re-attack added three: someone became an admin (everyone, at the batch: C1),
 * someone else ended your sessions (you, at once: C2), the target of a group gift you chipped in to went up (its
 * sharers, at the batch: Q3). `day_asked` and `day_set`: which day to celebrate on, and the day chosen (days.ts).
 * `link_asked`: a guest asked for a new link (to whoever made it). `birthday_asked`, `birthday_joined`: someone born on
 * the same day would like one celebration, and the yes to it (birthdays.ts). `same_person`: a new account's name matched
 * a kept person's, "the same person?", to their keepers and the admins (slice 4.5, household/kept.ts). `kid_did`
 * (slice 4.6a, ADR 0018): a kid did something alone that their parents are told of (its subject is the audit row; first
 * a removed wish), at the next tick; `claim_lost` (slice 4.6a): a wish the reader has a gift on left its kid's list, at
 * the morning batch (from 5.1b any listed wish its person or a keeper removed). Suggestion outcomes (slice 5.1b, ADR
 * 0019): `suggestion_declined` and `suggestion_approved` to whoever suggested it, at the morning batch; `wish_declined`
 * and `wish_approved` to a kid whose waiting wish a parent said no or yes to, at the next tick. `give_check` (slice 5.3):
 * "Still giving it?" or "Did it arrive?" to a claim's giver, at the morning batch. `giving_with` (slice 5.4): a claim's
 * giver added the reader to give it with them (its subject is the `claim_with` row), at the next tick. `answer_posted`
 * (slice 5.6, ADR 0019): a question was answered, to everyone who reads that answer but those who answer for its
 * person, at the next tick (the set told is the same whoever asked); a named question's `question` goes at the next
 * tick too, as it is delivered at once. `date_needed` (slice 6.2a, ADR 0019): a celebration whose date moves has none
 * for its next time, to its host (the admins when it has none), at the morning batch about 60 days ahead.
 * `festival_offer` (slice 6.2b): a yearly celebration that was there when 6.2b came looks like a festival whose date
 * moves (its name and date match one), to its host (the admins when it has none), once, at the morning batch.
 */
export const NOTICE_KINDS = ['question', 'answered', 'draw', 'remind', 'reveal', 'say_thanks', 'thanked', 'reset_asked', 'signin_reset', 'new_admin', 'sessions_ended', 'target_raised', 'day_asked', 'day_set', 'link_asked', 'birthday_asked', 'birthday_joined', 'parent_made', 'same_person', 'kid_did', 'claim_lost', 'suggestion_declined', 'suggestion_approved', 'wish_declined', 'wish_approved', 'give_check', 'giving_with', 'answer_posted', 'date_needed', 'festival_offer'] as const;
export const notice = sqliteTable('notice', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: NOTICE_KINDS }).notNull(),
  subjectId: text('subject_id').notNull(),
  /** remind: whose celebration ("Remind me" about someone); null for one's own celebrations. */
  aboutId: text('about_id').references(() => person.id, { onDelete: 'cascade' }),
  /** The day of the thing it is about; for `remind`, the day it was told (its id holds the celebration's day, slice 1.6). */
  day: text('day').notNull(),
  readAt: text('read_at'),
}, (t) => [
  index('notice_person').on(t.personId, t.day),
  // No CHECK on kind (ADR 0021, from `enum_rebuild`): NOTICE_KINDS and the typed writers are the guard; a kind is
  // added by its slice, in NOTICE_KINDS, openapi.yaml and notify.tsx together.
]);

/**
 * A device's Web Push subscription (ADR 0010). The id is a hash of the endpoint. The endpoint is on one of the known
 * push services (net/egress.ts PUSH_HOSTS). A standalone subscription belongs to the session that made it and ends
 * with it, so a family computer someone signed out of gets nothing more for them; the app sends it again at every
 * start, which moves it to the new session and confirms it.
 */
export const pushSubscription = sqliteTable('push_subscription', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  sessionId: text('session_id').references(() => session.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: text('created_at').notNull(),
  /** When its device last sent it (every start of the app): one not confirmed for 30 days goes. */
  confirmedAt: text('confirmed_at').notNull(),
  /** Since when its push service has refused it (a 4xx but 404, 410, 429): after 3 days it goes. */
  failingSince: text('failing_since'),
}, (t) => [index('push_subscription_person').on(t.personId)]);

/**
 * A person's calendar link (celebrations/calendar.ts): whoever holds it reads the dates they may see, without signing in.
 * One each, its token here as its SHA-256 only; what goes in, and when a calendar last read it.
 */
export const calendarFeed = sqliteTable('calendar_feed', {
  personId: text('person_id').primaryKey().references(() => person.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  celebrations: integer('celebrations').notNull(),
  birthdays: integer('birthdays').notNull(),
  giftDays: integer('gift_days').notNull(),
  createdAt: text('created_at').notNull(),
  lastReadAt: text('last_read_at'),
}, (t) => [uniqueIndex('calendar_feed_token').on(t.tokenHash)]);

/** "Remind me": one person asks to be reminded `days` before each celebration of another (ADR 0010). Only theirs to see. */
export const reminder = sqliteTable('reminder', {
  personId: text('person_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  aboutId: text('about_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  days: integer('days').notNull(),
}, (t) => [
  primaryKey({ columns: [t.personId, t.aboutId] }),
  check('reminder_days', sql`${t.days} BETWEEN 1 AND 60`),
  check('reminder_not_self', sql`${t.personId} <> ${t.aboutId}`),
]);

/**
 * A thank-you for a gift its person has (ADR 0010): one per wish, written by the person or a kid's parent, read by
 * the household's givers of that gift (named or not). Who they are is never sent to the writer.
 */
export const thankYou = sqliteTable('thank_you', {
  id: text('id').primaryKey(),
  wishId: text('wish_id').notNull().references(() => wish.id, { onDelete: 'cascade' }),
  writtenBy: text('written_by').references(() => person.id, { onDelete: 'set null' }),
  text: text('text').notNull(),
  day: text('day').notNull(),
}, (t) => [uniqueIndex('thank_you_wish').on(t.wishId)]);

/**
 * A thank-you's one photo or drawing (slice 5.7, ADR 0013 as amended by ADR 0019): a small JPEG its writer's device drew,
 * kept and cleaned as a wish's picture is (wishes/pictures.ts), apart from the thank-you so that lists stay light. `id`
 * is new with each picture, so a device asks again for a changed one; it goes with its thank-you.
 */
export const thankYouPicture = sqliteTable('thank_you_picture', {
  thankYouId: text('thank_you_id').primaryKey().references(() => thankYou.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  jpeg: blob('jpeg', { mode: 'buffer' }).notNull(),
});

/** The days a job ran (the morning batch, ADR 0010), so a restart after 08:00 runs it once and only once. */
/**
 * A change that tells someone, kept until the push queue's tick has made its notices (ADR 0010; PR #12 review, N-M1):
 * a stop or a crash before the tick loses nothing. One row per change, whoever and however many are told; who is told
 * is found at the tick (`people` only where the change itself names them: a draw's own people).
 */
export const pendingNotice = sqliteTable('pending_notice', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: NOTICE_KINDS }).notNull(),
  subjectId: text('subject_id').notNull(),
  day: text('day').notNull(),
  again: integer('again').notNull().default(0),
  people: text('people'),
  createdAt: text('created_at').notNull(),
  /** Failed tries (PR #12 third review, L2): one that fails is tried again later, and set aside after MAX_ATTEMPTS. */
  attempts: integer('attempts').notNull().default(0),
  nextAt: text('next_at'),
});

/** Someone with news whose push has not gone yet (the morning batch, the queue, a stop): pushed at the next tick (L4). */
export const pendingPush = sqliteTable('pending_push', {
  personId: text('person_id').primaryKey().references(() => person.id, { onDelete: 'cascade' }),
  since: text('since').notNull(),
});

export const jobRun = sqliteTable('job_run', {
  name: text('name').notNull(),
  day: text('day').notNull(),
  at: text('at').notNull(),
}, (t) => [primaryKey({ columns: [t.name, t.day] })]);

/**
 * Exchange rates (ADR 0016, slice 3.2): one row per currency the European Central Bank publishes, `per_eur` of it for
 * one euro, of the day `as_of` the bank gave it, asked for at `fetched_at` (money/rates.ts). Public data, the same for
 * everyone; a good answer replaces every row, a bad one leaves them.
 */
export const fxRate = sqliteTable('fx_rate', {
  code: text('code').primaryKey(),
  perEur: real('per_eur').notNull(),
  asOf: text('as_of').notNull(),
  fetchedAt: text('fetched_at').notNull(),
}, (t) => [check('fx_rate_per_eur', sql`${t.perEur} > 0`)]);

/**
 * Public holiday calendars (slice 6.2c, ADR 0019): one row per country whose calendar is read, the server's
 * (KEEPSAKE_COUNTRY, `rank` 0) and those the admins add (setting `holiday_countries`, ranked in their order after it),
 * kept in step with both at every start and change (celebrations/holidays.ts), and none at all with KEEPSAKE_HOLIDAYS or
 * KEEPSAKE_EGRESS off. `fetched_at`: when its calendar last came whole; `tried_at`: when it was last asked for.
 */
export const holidayFeed = sqliteTable('holiday_feed', {
  country: text('country').primaryKey(),
  rank: integer('rank').notNull(),
  fetchedAt: text('fetched_at'),
  triedAt: text('tried_at'),
});

/**
 * The festivals' dates a country's calendar gave (slice 6.2c): one per festival key and year, replaced whole by each
 * good answer for that country. Public data, the same for every household; no person in it.
 */
export const holidayDate = sqliteTable('holiday_date', {
  country: text('country').notNull().references(() => holidayFeed.country, { onDelete: 'cascade' }),
  festival: text('festival').notNull(),
  year: integer('year').notNull(),
  /** YYYY-MM-DD, in `year`. */
  date: text('date').notNull(),
}, (t) => [
  primaryKey({ columns: [t.country, t.festival, t.year] }),
  check('holiday_date_year', sql`substr(${t.date}, 1, 4) = printf('%04d', ${t.year})`),
]);
