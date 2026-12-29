-- Named questions and answers told at once (slice 5.6, ADR 0019). `answer_to`: whom a named question's answer is for,
-- 'asker' (only them) or 'givers' (everyone giving to its person), chosen by the answerer; null on an anonymous
-- question, whose answer is for everyone giving, and on one not answered. Checked in TypeScript, as columns added by
-- ALTER TABLE are. `answer_edited_at`: when an answerer or an admin last changed the answer (audited). Nothing that
-- exists changes: every question so far is anonymous.
ALTER TABLE `question` ADD `answer_to` text;--> statement-breakpoint
ALTER TABLE `question` ADD `answer_edited_at` text;
