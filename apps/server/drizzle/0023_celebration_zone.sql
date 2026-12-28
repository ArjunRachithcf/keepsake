-- A celebration's own time zone (slice 3.8, ADR 0017): its slot times, calendar entries and Google hand-off are in it.
-- Null, as every celebration starts here, is the household's (KEEPSAKE_TZ): nothing changes until a host picks one.
ALTER TABLE `celebration` ADD `time_zone` text;