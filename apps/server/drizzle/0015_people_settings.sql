ALTER TABLE `guest_link` ADD `language` text;--> statement-breakpoint
ALTER TABLE `guest_link` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `person` ADD `language` text;--> statement-breakpoint
ALTER TABLE `person` ADD `time_zone` text;--> statement-breakpoint
ALTER TABLE `person` ADD `time_zone_auto` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `person` ADD `show_age` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `night_push` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `kid_notices` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `display_name` text;