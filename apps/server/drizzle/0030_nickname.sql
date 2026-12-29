-- Nicknames (slice 4.7, ADR 0018): what someone calls a person in the family ("Papa", "Mamie"), read by that viewer
-- only and by whoever keeps the viewer (a kid's parents, who may set it for the kid); never by the person it names,
-- anyone else or a guest. One per viewer and person; nobody names themselves. Removing either person removes it.
CREATE TABLE `nickname` (
	`viewer_id` text NOT NULL,
	`person_id` text NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`viewer_id`, `person_id`),
	FOREIGN KEY (`viewer_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "nickname_not_self" CHECK("nickname"."viewer_id" <> "nickname"."person_id")
);
