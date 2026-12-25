CREATE TABLE `birthday_ask` (
	`from_id` text NOT NULL,
	`to_id` text NOT NULL,
	`asked_on` text NOT NULL,
	PRIMARY KEY(`from_id`, `to_id`),
	FOREIGN KEY (`from_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`subject_id` text NOT NULL,
	CONSTRAINT "audit_action" CHECK(action IN ('passkeys_reset', 'draw_created', 'draw_changed', 'drawn', 'redrawn', 'draw_refused', 'reveal_set', 'draw_removed', 'draw_moved', 'draw_cleared', 'question_removed', 'link_created', 'link_revoked', 'imported', 'reservation_released', 'link_opened', 'link_reissued', 'role_changed', 'invite_created', 'invite_cancelled', 'reset_asked', 'reset_cancelled', 'reset_confirmed', 'reset_approved', 'person_created', 'sessions_ended', 'link_kept', 'link_asked'))
);
--> statement-breakpoint
INSERT INTO `__new_audit`("id", "at", "actor_id", "action", "subject_id") SELECT "id", "at", "actor_id", "action", "subject_id" FROM `audit`;--> statement-breakpoint
DROP TABLE `audit`;--> statement-breakpoint
ALTER TABLE `__new_audit` RENAME TO `audit`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `audit_subject` ON `audit` (`subject_id`);--> statement-breakpoint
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
	CONSTRAINT "notice_kind" CHECK(kind IN ('question', 'answered', 'draw', 'remind', 'reveal', 'say_thanks', 'thanked', 'reset_asked', 'signin_reset', 'new_admin', 'sessions_ended', 'target_raised', 'day_asked', 'day_set', 'link_asked', 'birthday_asked', 'birthday_joined'))
);
--> statement-breakpoint
INSERT INTO `__new_notice`("id", "person_id", "kind", "subject_id", "about_id", "day", "read_at") SELECT "id", "person_id", "kind", "subject_id", "about_id", "day", "read_at" FROM `notice`;--> statement-breakpoint
DROP TABLE `notice`;--> statement-breakpoint
ALTER TABLE `__new_notice` RENAME TO `notice`;--> statement-breakpoint
CREATE INDEX `notice_person` ON `notice` (`person_id`,`day`);--> statement-breakpoint
ALTER TABLE `guest_link` ADD `ends_at` text;--> statement-breakpoint
ALTER TABLE `guest_link` ADD `max_opens` integer;--> statement-breakpoint
ALTER TABLE `guest_link` ADD `opens_used` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `guest_link` ADD `asked_on` text;--> statement-breakpoint
-- Share links from before had no end: they get a year from now, and no count.
UPDATE `guest_link` SET `ends_at` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days') WHERE `kind` = 'share' AND `revoked_at` IS NULL;
