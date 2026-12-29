-- Suggestion outcomes, c (slice 5.1c, ADR 0019): "I'll get it myself if it's a yes". The grown-up who suggested a wish
-- and will get it; the yes that lists it claims it for them in the same transaction and clears it. Empty on every row
-- it finds: nobody could say so before.
-- drizzle-kit leaves the ON DELETE out of an added column's reference; it is written here as the schema says (as 0024
-- did), so removing a person keeps the suggestions they would have got.
ALTER TABLE `wish` ADD `hold_for` text REFERENCES person(id) ON DELETE set null;
