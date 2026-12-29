-- Kids act alone, b (slice 4.6b, ADR 0018): a kid's change to a listed wish of theirs, and to their own profile, keeps
-- what it read before the first change of that day, for their parents' Undo. The audit actions of what a kid did are
-- not checked by the database (enum_rebuild, ADR 0021), so they need no migration.
ALTER TABLE `profile` ADD `before_json` text;--> statement-breakpoint
ALTER TABLE `wish` ADD `before_json` text;