-- Giving together (slice 5.4, ADR 0019): the grown-ups a claim's giver gives it with, up to three a claim (checked in
-- TypeScript). Each marks it bought or given, says its day and how, may step off, and is thanked with its giver.
-- `named`: their own name on it for its person; `added_at`: whether a draw keeps their name from its people;
-- `added_by`: the giver who added them (null once they left). A new table, empty: nothing that exists changes.
CREATE TABLE `claim_with` (
	`id` text PRIMARY KEY NOT NULL,
	`claim_id` text NOT NULL,
	`person_id` text NOT NULL,
	`named` integer DEFAULT 0 NOT NULL,
	`added_at` text NOT NULL,
	`added_by` text,
	FOREIGN KEY (`claim_id`) REFERENCES `claim`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "claim_with_named" CHECK("claim_with"."named" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `claim_with_claim_person` ON `claim_with` (`claim_id`,`person_id`);--> statement-breakpoint
CREATE INDEX `claim_with_person` ON `claim_with` (`person_id`);