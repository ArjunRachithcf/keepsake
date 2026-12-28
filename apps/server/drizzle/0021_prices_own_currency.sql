-- Prices keep the currency they are typed in from this release (slice 3.1, ADR 0016). The moment it first ran: a price
-- written before it, in the household's currency, that looks typed in another is listed for the admins to relabel.
INSERT OR IGNORE INTO `setting` (`key`, `value`) VALUES ('prices_own_from', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
