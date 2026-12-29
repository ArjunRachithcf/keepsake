-- Kids act alone, c (slice 4.6c, ADR 0018): "I'm making or buying something for {name}", a kid's own note of a gift,
-- free text, read by the kid and the kid's parents but never by the person it is for. Not a claim: nothing that
-- counts or lists gifts reads this table. Removing either person removes their notes.
CREATE TABLE `kid_gift` (
	`id` text PRIMARY KEY NOT NULL,
	`kid_id` text NOT NULL,
	`for_id` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`kid_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`for_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "kid_gift_not_self" CHECK("kid_gift"."kid_id" <> "kid_gift"."for_id")
);
--> statement-breakpoint
CREATE INDEX `kid_gift_kid` ON `kid_gift` (`kid_id`);