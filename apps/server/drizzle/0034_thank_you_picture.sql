-- A thank-you's one photo or drawing (slice 5.7, ADR 0013 as amended by ADR 0019): a small JPEG its writer's device drew,
-- cleaned as a wish's picture is, kept apart from the thank-you so lists stay light. `id` is new with each picture. It
-- goes with its thank-you. A new table only: nothing that exists changes.
CREATE TABLE `thank_you_picture` (
	`thank_you_id` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`jpeg` blob NOT NULL,
	FOREIGN KEY (`thank_you_id`) REFERENCES `thank_you`(`id`) ON UPDATE no action ON DELETE cascade
);
