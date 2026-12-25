CREATE TABLE `wish_picture` (
	`wish_id` text PRIMARY KEY NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`wish_id`) REFERENCES `wish`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `person` ADD `own_photos` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `wish` ADD `picture_id` text;