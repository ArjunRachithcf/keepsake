ALTER TABLE `celebration` ADD `birthday_of` text REFERENCES person(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `celebration` ADD `birth_year` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `celebration_birthday_of` ON `celebration` (`birthday_of`);