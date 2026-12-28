-- Suggestion outcomes, a (slice 5.1a, ADR 0019): a declined suggestion, or a kid's wish a parent said no to, keeps its
-- row with state 'declined' (allowed since enum_rebuild), when and by whom it was decided, an optional word for the
-- suggester and the state it was declined from ('suggested' or 'awaiting_parent', so "Bring back" returns it there).
-- Purged 30 days after the decision. `hold_for` (slice 5.1c) comes with the slice that uses it.
-- drizzle-kit leaves the ON DELETE out of an added column's reference; it is written here as the schema says (as 0007,
-- 0010 and 0018 did), so removing a person keeps the wishes they decided on.
ALTER TABLE `wish` ADD `decided_at` text;--> statement-breakpoint
ALTER TABLE `wish` ADD `decided_by` text REFERENCES person(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `wish` ADD `decline_word` text;--> statement-breakpoint
ALTER TABLE `wish` ADD `declined_from` text;
