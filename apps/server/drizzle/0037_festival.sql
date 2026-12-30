-- Festivals (slice 6.2b, ADR 0019): a movable celebration's `festival`, whose computed rule or shipped table gives each
-- year's date its host has not given; null for every celebration so far (6.2a's movable ones are given by their host).
-- `festival_offer`: every yearly celebration there is now, but birthdays, is `due` to be checked once by the morning
-- batch, which asks its host to let its date move when its name and date match a festival ("This looks like Easter"),
-- and never converts one by itself. One made from now on is never asked: its form chose. Checked in TypeScript, as
-- columns added by ALTER TABLE are.
ALTER TABLE `celebration` ADD `festival` text;--> statement-breakpoint
ALTER TABLE `celebration` ADD `festival_offer` text;--> statement-breakpoint
UPDATE `celebration` SET `festival_offer` = 'due' WHERE `recurrence` = 'yearly' AND `birthday_of` IS NULL AND `merged_into` IS NULL;
