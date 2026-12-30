-- Public holiday calendars (slice 6.2c, ADR 0019): the countries whose public holiday calendar is read (`holiday_feed`:
-- the server's KEEPSAKE_COUNTRY and those the admins add, kept in step with both at every start, none with
-- KEEPSAKE_HOLIDAYS or KEEPSAKE_EGRESS off) and the festivals' dates each gave (`holiday_date`, replaced whole by each
-- good answer). `celebration_date.country`: whose calendar gave a date fixed from one (null for every other source).
-- New tables and a column only: nothing that exists changes, and no date moves until a calendar has been read.
CREATE TABLE `holiday_date` (
	`country` text NOT NULL,
	`festival` text NOT NULL,
	`year` integer NOT NULL,
	`date` text NOT NULL,
	PRIMARY KEY(`country`, `festival`, `year`),
	FOREIGN KEY (`country`) REFERENCES `holiday_feed`(`country`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "holiday_date_year" CHECK(substr("holiday_date"."date", 1, 4) = printf('%04d', "holiday_date"."year"))
);
--> statement-breakpoint
CREATE TABLE `holiday_feed` (
	`country` text PRIMARY KEY NOT NULL,
	`rank` integer NOT NULL,
	`fetched_at` text,
	`tried_at` text
);
--> statement-breakpoint
ALTER TABLE `celebration_date` ADD `country` text;