-- Bring or post, bought, did it arrive (slice 5.3, ADR 0019). A claim says how it reaches its person (`how`: bring,
-- post, someone; null: not said), read by givers only and checked in TypeScript, as columns added by ALTER TABLE are.
-- `bought_on`: the day it was marked bought, so that a bought claim that is brought is given the day after its day only
-- when it was bought by then (one bought later is asked about instead). `arrived_at`: a posted gift reaches its person
-- only once someone marks it arrived. `asked_on` and `asks`: "Not yet" to "Did it arrive?", asked again 7 days on,
-- three times at most.
ALTER TABLE `claim` ADD `how` text;--> statement-breakpoint
ALTER TABLE `claim` ADD `bought_on` text;--> statement-breakpoint
ALTER TABLE `claim` ADD `arrived_at` text;--> statement-breakpoint
ALTER TABLE `claim` ADD `asked_on` text;--> statement-breakpoint
ALTER TABLE `claim` ADD `asks` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- A claim bought before this release: bought on the day it last changed (UTC), the nearest the rows hold. Nothing is
-- given by this: `how` is empty on every row, so each is asked about after its day rather than given by itself.
UPDATE `claim` SET `bought_on` = substr(`updated_at`, 1, 10) WHERE `state` = 'bought';
