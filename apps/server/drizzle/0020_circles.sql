-- Circles (slice 4.1a, ADR 0018, Model R): you see a person if you share a circle with them. One circle of kin holds
-- everyone, and new people join it (auto_join), so nothing changes on the day this ships. Its name is empty: read as
-- "Family" in each reader's language (words.ts), until an admin names it. It is as old as the household (its first
-- person), or in a new install this release's day: the same in every copy of a database, whenever it migrates. Nothing
-- reads circles yet (4.1b, 4.1c).
CREATE TABLE `circle` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`auto_join` integer DEFAULT 0 NOT NULL,
	`place` text,
	`parcel_note` text,
	`created_at` text NOT NULL,
	CONSTRAINT "circle_kind" CHECK(kind IN ('home', 'kin')),
	CONSTRAINT "circle_home_only" CHECK("circle"."kind" = 'home' OR ("circle"."place" IS NULL AND "circle"."parcel_note" IS NULL))
);
--> statement-breakpoint
CREATE TABLE `circle_member` (
	`circle_id` text NOT NULL,
	`person_id` text NOT NULL,
	`steward` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`circle_id`, `person_id`),
	FOREIGN KEY (`circle_id`) REFERENCES `circle`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `circle_member_person` ON `circle_member` (`person_id`);--> statement-breakpoint
INSERT INTO `circle` (`id`, `name`, `kind`, `auto_join`, `created_at`) VALUES ('family', '', 'kin', 1, COALESCE((SELECT MIN(`created_at`) FROM `person`), '2026-12-28T00:00:00.000Z'));--> statement-breakpoint
INSERT INTO `circle_member` (`circle_id`, `person_id`, `steward`) SELECT 'family', `id`, 0 FROM `person`;
