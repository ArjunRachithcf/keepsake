-- Kids act alone, b (slice 4.6b, ADR 0018): a kid's change to a listed wish of theirs, and to their own profile, keeps
-- `{ audit, day, was, now }` for their parents' Undo: `was` is what the parents last accepted (back to before the kid's
-- first change not yet undone, across days), `now` what the kid left, `audit` and `day` the run of the day that tells
-- them. The audit actions of what a kid did are not checked by the database (enum_rebuild, ADR 0021), so they need no
-- migration.
ALTER TABLE `profile` ADD `before_json` text;--> statement-breakpoint
ALTER TABLE `wish` ADD `before_json` text;