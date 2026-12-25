-- Every amount already here was typed in the household's currency (ADR 0016): it keeps its figure and gets that
-- currency. openDb refuses to start before this when an amount exists and no household currency is set; otherwise the
-- NOT NULL on group_gift.currency and the draw_budget_currency CHECK would stop it here, and nothing would change.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_draw` (
	`id` text PRIMARY KEY NOT NULL,
	`celebration_id` text NOT NULL,
	`year` integer NOT NULL,
	`rules_version` integer NOT NULL,
	`budget_minor` integer,
	`kids_draw` integer DEFAULT 0 NOT NULL,
	`not_last_year` integer DEFAULT 0 NOT NULL,
	`draw_together_at` text,
	`reveal_on` text,
	`drawn_at` text,
	`occasion_on` text,
	`revealed_at` text,
	`redrawn_at` text,
	`created_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`budget_currency` text,
	FOREIGN KEY (`celebration_id`) REFERENCES `celebration`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "draw_budget" CHECK("__new_draw"."budget_minor" IS NULL OR "__new_draw"."budget_minor" BETWEEN 1 AND 100000000000),
	CONSTRAINT "draw_budget_currency" CHECK(("__new_draw"."budget_minor" IS NULL) = ("__new_draw"."budget_currency" IS NULL)),
	CONSTRAINT "draw_flags" CHECK("__new_draw"."kids_draw" IN (0, 1) AND "__new_draw"."not_last_year" IN (0, 1))
);
--> statement-breakpoint
INSERT INTO `__new_draw`("id", "celebration_id", "year", "rules_version", "budget_minor", "kids_draw", "not_last_year", "draw_together_at", "reveal_on", "drawn_at", "occasion_on", "revealed_at", "redrawn_at", "created_by", "created_at", "updated_at", "budget_currency") SELECT "id", "celebration_id", "year", "rules_version", "budget_minor", "kids_draw", "not_last_year", "draw_together_at", "reveal_on", "drawn_at", "occasion_on", "revealed_at", "redrawn_at", "created_by", "created_at", "updated_at", CASE WHEN "budget_minor" IS NULL THEN NULL ELSE (SELECT "value" FROM `setting` WHERE "key" = 'currency') END FROM `draw`;--> statement-breakpoint
DROP TABLE `draw`;--> statement-breakpoint
ALTER TABLE `__new_draw` RENAME TO `draw`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `draw_celebration_year` ON `draw` (`celebration_id`,`year`);--> statement-breakpoint
CREATE TABLE `__new_group_gift` (
	`wish_id` text PRIMARY KEY NOT NULL,
	`organizer_id` text,
	`target_minor` integer NOT NULL,
	`state` text NOT NULL,
	`given_on` text,
	`occasion_on` text,
	`revealed_on` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`raised_on` text,
	`currency` text NOT NULL,
	FOREIGN KEY (`wish_id`) REFERENCES `wish`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organizer_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "group_gift_state" CHECK("__new_group_gift"."state" IN ('open', 'bought', 'given')),
	CONSTRAINT "group_gift_target" CHECK("__new_group_gift"."target_minor" BETWEEN 1 AND 100000000000),
	CONSTRAINT "group_gift_given" CHECK(("__new_group_gift"."state" = 'given') = ("__new_group_gift"."given_on" IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO `__new_group_gift`("wish_id", "organizer_id", "target_minor", "state", "given_on", "occasion_on", "revealed_on", "created_at", "updated_at", "raised_on", "currency") SELECT "wish_id", "organizer_id", "target_minor", "state", "given_on", "occasion_on", "revealed_on", "created_at", "updated_at", "raised_on", (SELECT "value" FROM `setting` WHERE "key" = 'currency') FROM `group_gift`;--> statement-breakpoint
DROP TABLE `group_gift`;--> statement-breakpoint
ALTER TABLE `__new_group_gift` RENAME TO `group_gift`;--> statement-breakpoint
CREATE TABLE `__new_share` (
	`id` text PRIMARY KEY NOT NULL,
	`wish_id` text NOT NULL,
	`giver_id` text,
	`amount_minor` integer NOT NULL,
	`named` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`wish_id`) REFERENCES `group_gift`(`wish_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`giver_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "share_amount" CHECK("__new_share"."amount_minor" BETWEEN 1 AND 100000000000),
	CONSTRAINT "share_named" CHECK("__new_share"."named" IN (0, 1))
);
--> statement-breakpoint
INSERT INTO `__new_share`("id", "wish_id", "giver_id", "amount_minor", "named", "created_at", "updated_at") SELECT "id", "wish_id", "giver_id", "amount_minor", "named", "created_at", "updated_at" FROM `share`;--> statement-breakpoint
DROP TABLE `share`;--> statement-breakpoint
ALTER TABLE `__new_share` RENAME TO `share`;--> statement-breakpoint
CREATE UNIQUE INDEX `share_wish_giver` ON `share` (`wish_id`,`giver_id`);--> statement-breakpoint
CREATE INDEX `share_giver` ON `share` (`giver_id`);--> statement-breakpoint
ALTER TABLE `wish` ADD `price_currency` text;--> statement-breakpoint
UPDATE `wish` SET `price_currency` = (SELECT "value" FROM `setting` WHERE "key" = 'currency') WHERE `price_minor` IS NOT NULL;