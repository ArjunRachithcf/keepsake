-- Movable dates (slice 6.2a, ADR 0019): a celebration whose date moves each year (`celebration.recurrence = 'movable'`,
-- which the CHECK has allowed since `enum_rebuild`) keeps one date a year here, in the year it falls in, with where it
-- came from (only the host's own entry until slices 6.2b and 6.2c). A new table only: nothing that exists changes, and
-- no celebration becomes movable by itself.
CREATE TABLE `celebration_date` (
	`celebration_id` text NOT NULL,
	`year` integer NOT NULL,
	`date` text NOT NULL,
	`source` text NOT NULL,
	`fetched_at` text,
	PRIMARY KEY(`celebration_id`, `year`),
	FOREIGN KEY (`celebration_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "celebration_date_source" CHECK(source IN ('host', 'calendar', 'rule', 'table')),
	CONSTRAINT "celebration_date_year" CHECK(substr("celebration_date"."date", 1, 4) = printf('%04d', "celebration_date"."year"))
);
