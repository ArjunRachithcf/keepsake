-- Where a wish came from (slice 4.6d review, ADR 0018): 1 for a wish someone added as a suggestion for its person, kept
-- whatever its state since, so a kid never learns who suggested a wish of theirs even once the suggester keeps the kid.
-- Filled for the rows that tell: a wish someone else added for its person (`added_by` neither empty nor the person) is
-- a suggestion if it is one still, waits for a parent (a keeper's is listed at once, and a kid's own names the kid), was
-- said no to or decided on (a keeper's never is: `decided_at` is set only by a yes or a no, from 0024), was removed by
-- its kid while waiting, or has a no or a Bring back in the audit trail. A suggestion said yes to before 0024, never
-- said no to since, cannot be told from a keeper's wish: it stays 0, and the view keeps hiding the adder from the kid
-- while they do not keep the kid.
ALTER TABLE `wish` ADD `was_suggestion` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE `wish` SET `was_suggestion` = 1 WHERE `added_by` IS NOT NULL AND `added_by` <> `person_id` AND (
	`state` IN ('suggested', 'awaiting_parent') OR `declined_from` IS NOT NULL OR `decided_at` IS NOT NULL OR `removed_from` = 'awaiting_parent'
	OR `id` IN (SELECT `subject_id` FROM `audit` WHERE `action` IN ('wish_said_no', 'wish_brought_back'))
);
