-- Kept people (slice 4.5, ADR 0018): someone without an account, kept by family members, is marked as such; and a new
-- account whose name matched a kept person's on its first request names that person until their keepers or the admins
-- answer "the same person?". The kids who never signed in (no edge id, no passkey, never seen: the children a parent
-- added; not a kid whose passkeys a reset or they themselves removed) are kept from now on; a kept person who enrols
-- with a sign-in link stops being kept. No grown-up is kept before this.
-- drizzle-kit leaves the ON DELETE out of an added column's reference; it is written here as the schema says (as 0007,
-- 0010, 0018 and 0024 did), so removing the kept person only clears the question.
ALTER TABLE `person` ADD `kept` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `person` ADD `join_candidate_of` text REFERENCES person(id) ON DELETE set null;--> statement-breakpoint
UPDATE `person` SET `kept` = 1 WHERE `role` = 'kid' AND `external_id` IS NULL AND `last_seen_at` IS NULL AND `id` NOT IN (SELECT `person_id` FROM `passkey`);
