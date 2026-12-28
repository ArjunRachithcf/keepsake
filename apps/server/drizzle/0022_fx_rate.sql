-- Exchange rates (slice 3.2, ADR 0016): the European Central Bank's reference rates against EUR, asked for once a day
-- (money/rates.ts). Public data; empty until the first answer, and with KEEPSAKE_RATES or KEEPSAKE_EGRESS off.
CREATE TABLE `fx_rate` (
	`code` text PRIMARY KEY NOT NULL,
	`per_eur` real NOT NULL,
	`as_of` text NOT NULL,
	`fetched_at` text NOT NULL,
	CONSTRAINT "fx_rate_per_eur" CHECK("fx_rate"."per_eur" > 0)
);
