-- The CHECKs of version 2 in one go (slice 0.3c, ADR 0021); every row is copied as it is. notice.kind and audit.action
-- lose their CHECK (checked in TypeScript from now on); wish.state allows the tombstones declined, removed and offlist,
-- and a price comes with its currency (every price got one in money_columns, and every write since stamps it);
-- celebration.recurrence allows movable; question gains kind (anonymous or named), every question so far anonymous
-- (drizzle-kit wrote "kind" in the copy's SELECT: the old table has no such column). Foreign keys are off around the
-- migrations (open.ts migrate), so the rebuilds of wish, celebration and question keep every row pointing at them.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`subject_id` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_audit`("id", "at", "actor_id", "action", "subject_id") SELECT "id", "at", "actor_id", "action", "subject_id" FROM `audit`;--> statement-breakpoint
DROP TABLE `audit`;--> statement-breakpoint
ALTER TABLE `__new_audit` RENAME TO `audit`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `audit_subject` ON `audit` (`subject_id`);--> statement-breakpoint
CREATE TABLE `__new_celebration` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`date` text NOT NULL,
	`place` text,
	`poster` text NOT NULL,
	`recurrence` text NOT NULL,
	`host_id` text,
	`created_at` text NOT NULL,
	`birthday_of` text,
	`birth_year` integer,
	`merged_into` text,
	`moved_for` text,
	`moved_to` text,
	FOREIGN KEY (`host_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`birthday_of`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`merged_into`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "celebration_poster" CHECK("__new_celebration"."poster" IN ('pine', 'berry', 'night', 'gold')),
	CONSTRAINT "celebration_recurrence" CHECK(recurrence IN ('none', 'yearly', 'movable'))
);
--> statement-breakpoint
INSERT INTO `__new_celebration`("id", "name", "date", "place", "poster", "recurrence", "host_id", "created_at", "birthday_of", "birth_year", "merged_into", "moved_for", "moved_to") SELECT "id", "name", "date", "place", "poster", "recurrence", "host_id", "created_at", "birthday_of", "birth_year", "merged_into", "moved_for", "moved_to" FROM `celebration`;--> statement-breakpoint
DROP TABLE `celebration`;--> statement-breakpoint
ALTER TABLE `__new_celebration` RENAME TO `celebration`;--> statement-breakpoint
CREATE UNIQUE INDEX `celebration_birthday_of` ON `celebration` (`birthday_of`);--> statement-breakpoint
CREATE TABLE `__new_notice` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`about_id` text,
	`day` text NOT NULL,
	`read_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`about_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_notice`("id", "person_id", "kind", "subject_id", "about_id", "day", "read_at") SELECT "id", "person_id", "kind", "subject_id", "about_id", "day", "read_at" FROM `notice`;--> statement-breakpoint
DROP TABLE `notice`;--> statement-breakpoint
ALTER TABLE `__new_notice` RENAME TO `notice`;--> statement-breakpoint
CREATE INDEX `notice_person` ON `notice` (`person_id`,`day`);--> statement-breakpoint
CREATE TABLE `__new_wish` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`celebration_id` text,
	`name` text NOT NULL,
	`link` text,
	`price_minor` integer,
	`quantity` integer DEFAULT 1 NOT NULL,
	`note` text,
	`most_wanted` integer DEFAULT 0 NOT NULL,
	`position` integer NOT NULL,
	`state` text NOT NULL,
	`added_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`was_for` text,
	`picture_id` text,
	`price_currency` text,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`celebration_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`added_by`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`was_for`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "wish_state" CHECK(state IN ('listed', 'awaiting_parent', 'suggested', 'declined', 'removed', 'offlist')),
	CONSTRAINT "wish_quantity" CHECK("__new_wish"."quantity" BETWEEN 1 AND 99),
	CONSTRAINT "wish_price" CHECK("__new_wish"."price_minor" IS NULL OR "__new_wish"."price_minor" >= 0),
	CONSTRAINT "wish_price_currency" CHECK(("__new_wish"."price_minor" IS NULL) = ("__new_wish"."price_currency" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_wish`("id", "person_id", "celebration_id", "name", "link", "price_minor", "quantity", "note", "most_wanted", "position", "state", "added_by", "created_at", "updated_at", "was_for", "picture_id", "price_currency") SELECT "id", "person_id", "celebration_id", "name", "link", "price_minor", "quantity", "note", "most_wanted", "position", "state", "added_by", "created_at", "updated_at", "was_for", "picture_id", "price_currency" FROM `wish`;--> statement-breakpoint
DROP TABLE `wish`;--> statement-breakpoint
ALTER TABLE `__new_wish` RENAME TO `wish`;--> statement-breakpoint
CREATE INDEX `wish_person` ON `wish` (`person_id`,`position`);--> statement-breakpoint
CREATE INDEX `wish_celebration` ON `wish` (`celebration_id`);--> statement-breakpoint
CREATE TABLE `__new_question` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`asker_id` text,
	`asker_guest_id` text,
	`text` text NOT NULL,
	`asked_at` text NOT NULL,
	`deliver_at` text NOT NULL,
	`state` text NOT NULL,
	`answer` text,
	`answer_wish_id` text,
	`answered_at` text,
	`kind` text DEFAULT 'anonymous' NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asker_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`asker_guest_id`) REFERENCES `guest_link`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`answer_wish_id`) REFERENCES `wish`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "question_state" CHECK("__new_question"."state" IN ('open', 'answered', 'declined')),
	CONSTRAINT "question_one_asker" CHECK("__new_question"."asker_id" IS NULL OR "__new_question"."asker_guest_id" IS NULL),
	CONSTRAINT "question_kind" CHECK(kind IN ('anonymous', 'named'))
);
--> statement-breakpoint
INSERT INTO `__new_question`("id", "person_id", "asker_id", "asker_guest_id", "text", "asked_at", "deliver_at", "state", "answer", "answer_wish_id", "answered_at", "kind") SELECT "id", "person_id", "asker_id", "asker_guest_id", "text", "asked_at", "deliver_at", "state", "answer", "answer_wish_id", "answered_at", 'anonymous' FROM `question`;--> statement-breakpoint
DROP TABLE `question`;--> statement-breakpoint
ALTER TABLE `__new_question` RENAME TO `question`;--> statement-breakpoint
CREATE INDEX `question_person` ON `question` (`person_id`,`deliver_at`);--> statement-breakpoint
CREATE INDEX `question_asker` ON `question` (`asker_id`);