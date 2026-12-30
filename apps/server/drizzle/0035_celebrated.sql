-- Who is celebrated (slice 6.1, ADR 0019). `role`: 'celebrated' (they have a list for it) or 'joins' (they join in:
-- they give, are in its draw and see it, with no list for it). Checked in TypeScript, as columns added by ALTER TABLE
-- are. Every row so far is celebrated but for the people a birthday kept because of its draw (migration 0009): anyone
-- on a birthday who is neither its own person nor the person of a birthday made one with it (merged into it) joins.
ALTER TABLE `celebration_person` ADD `role` text DEFAULT 'celebrated' NOT NULL;--> statement-breakpoint
UPDATE `celebration_person` SET `role` = 'joins' WHERE EXISTS (SELECT 1 FROM `celebration` c WHERE c.`id` = `celebration_person`.`celebration_id` AND c.`birthday_of` IS NOT NULL AND c.`birthday_of` <> `celebration_person`.`person_id` AND NOT EXISTS (SELECT 1 FROM `celebration` m WHERE m.`merged_into` = c.`id` AND m.`birthday_of` = `celebration_person`.`person_id`));--> statement-breakpoint
-- Only the celebrated have a list for it: a joiner's wishes for it are for any time, as when someone is switched to
-- "joins in" (moving a wish keeps its claims, ADR 0007; a gift for an any-time wish still counts for their next day).
UPDATE `wish` SET `celebration_id` = NULL WHERE EXISTS (SELECT 1 FROM `celebration_person` cp WHERE cp.`celebration_id` = `wish`.`celebration_id` AND cp.`person_id` = `wish`.`person_id` AND cp.`role` = 'joins');
