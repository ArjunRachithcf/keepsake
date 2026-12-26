-- A kid's removal keeps the gift (slice 1.13, ADR 0018): the wish takes state 'removed' (allowed since enum_rebuild)
-- and says when and by whom. drizzle-kit leaves the ON DELETE out of an added column's reference; it is written here
-- as the schema says (as 0007 and 0010 did), so removing a person keeps the wishes they removed.
ALTER TABLE `wish` ADD `removed_at` text;--> statement-breakpoint
ALTER TABLE `wish` ADD `removed_by` text REFERENCES person(id) ON DELETE set null;
