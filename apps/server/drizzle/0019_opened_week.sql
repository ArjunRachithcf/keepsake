-- When someone last opened Keepsake, as the admins read it (slice 1.12): judged as of the start of the week, so the
-- first mark of a week keeps the week of the mark before it. Standalone, person.last_seen_at was not marked before this
-- release: it starts from their sessions' last request, so a member's first visit after the release is not their first.
ALTER TABLE `person` ADD `seen_week_before` text;--> statement-breakpoint
UPDATE `person` SET `last_seen_at` = (SELECT MAX(`last_seen_at`) FROM `session` WHERE `session`.`person_id` = `person`.`id`) WHERE `last_seen_at` IS NULL;
