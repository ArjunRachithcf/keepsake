CREATE TABLE `day_answer` (
	`option_id` text NOT NULL,
	`person_id` text NOT NULL,
	`answer` text NOT NULL,
	PRIMARY KEY(`option_id`, `person_id`),
	FOREIGN KEY (`option_id`) REFERENCES `day_option`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "day_answer_answer" CHECK("day_answer"."answer" IN ('yes', 'maybe', 'no'))
);
--> statement-breakpoint
CREATE TABLE `day_option` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`date` text NOT NULL,
	`from_time` text,
	`to_time` text,
	FOREIGN KEY (`plan_id`) REFERENCES `day_plan`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `day_option_plan` ON `day_option` (`plan_id`);--> statement-breakpoint
CREATE TABLE `day_plan` (
	`id` text PRIMARY KEY NOT NULL,
	`celebration_id` text NOT NULL,
	`for_date` text NOT NULL,
	`was` text NOT NULL,
	`hidden` integer DEFAULT 0 NOT NULL,
	`kids` integer DEFAULT 1 NOT NULL,
	`open` integer DEFAULT 0 NOT NULL,
	`asked_by` text,
	`date` text,
	`from_time` text,
	`to_time` text,
	`reminded_on` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`celebration_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`asked_by`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `day_plan_celebration` ON `day_plan` (`celebration_id`,`hidden`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_notice` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`about_id` text,
	`day` text NOT NULL,
	`read_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`about_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notice_kind" CHECK(kind IN ('question', 'answered', 'draw', 'remind', 'reveal', 'say_thanks', 'thanked', 'reset_asked', 'signin_reset', 'new_admin', 'sessions_ended', 'target_raised', 'day_asked', 'day_set'))
);
--> statement-breakpoint
INSERT INTO `__new_notice`("id", "person_id", "kind", "subject_id", "about_id", "day", "read_at") SELECT "id", "person_id", "kind", "subject_id", "about_id", "day", "read_at" FROM `notice`;--> statement-breakpoint
DROP TABLE `notice`;--> statement-breakpoint
ALTER TABLE `__new_notice` RENAME TO `notice`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `notice_person` ON `notice` (`person_id`,`day`);--> statement-breakpoint
ALTER TABLE `celebration` ADD `moved_for` text;--> statement-breakpoint
ALTER TABLE `celebration` ADD `moved_to` text;