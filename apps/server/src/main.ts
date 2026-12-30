import { buildApp } from './app';
import { ensureSetupLink, watchSetupLink } from './auth/invites';
import { pruneSessions } from './auth/sessions';
import { loadConfig } from './config';
import { StartRefused, openDb } from './db/open';
import { SealError, keyFileWarning, sealingKey } from './draws/sealed';
import { scheduleMorning } from './jobs/morning';
import { scheduleRates } from './jobs/rates';
import { scheduleHolidays } from './jobs/holidays';
import { vapidKey } from './push/keys';

// Everything Keepsake writes (the database, its WAL, the setup link) is for its own user only. Imports write nothing,
// so this runs before any file is made.
process.umask(0o077);
const cfg = loadConfig(); // refuses to start in homerslab mode without its settings
// Creates and migrates the database in the data folder. A start it refuses (StartRefused) says why for whoever runs
// Keepsake, so that message is all they see, not a stack trace around it.
const db = (() => {
  try {
    return openDb(cfg.dbFile);
  } catch (e) {
    if (!(e instanceof StartRefused)) throw e;
    console.error(e.message);
    process.exit(1);
  }
})();
const { app, morning, rates, holidays } = await buildApp(cfg, db, { logger: true });
pruneSessions(db);
// The draws' key (ADR 0004): standalone makes its file once here; without a usable key Keepsake runs, but draws are
// refused. Only the reason is logged, never the key.
try {
  if (!sealingKey(cfg)) app.log.warn('no sealing key (KEEPSAKE_SEALING_KEY): draws are off until it is set');
} catch (e) {
  app.log.warn(`the sealing key is not usable (${e instanceof SealError ? e.message : 'it cannot be read'}): draws are off until it is fixed`);
}
// Web Push's key (ADR 0010): standalone makes its file once here, like the sealing key; without one, no push.
try {
  if (!cfg.egress) app.log.warn('KEEPSAKE_EGRESS=off: no push, no page read from a shop link, no exchange rates and no public holiday calendars');
  else if (!vapidKey(cfg)) app.log.warn('no VAPID key (KEEPSAKE_VAPID_KEY): push is off until it is set');
} catch (e) {
  app.log.warn(`the VAPID key is not usable (${e instanceof Error ? e.message : 'it cannot be read'}): push is off until it is fixed`);
}
const keyWarning = keyFileWarning(cfg);
if (keyWarning) app.log.warn(keyWarning);
const setupFile = ensureSetupLink(db, cfg);
const setupWarning = (file: string) => app.log.warn(`Keepsake needs its first admin: open the link in ${file} (once, 24 hours)`);
if (setupFile) setupWarning(setupFile);
// One that expires while Keepsake runs is replaced in the file (PR #17 review, L2); only where it is goes to the log.
const stopSetupWatch = watchSetupLink(db, cfg, { written: setupWarning, failed: (e) => app.log.error(e, 'the setup link could not be checked') });
app.addHook('onClose', async () => stopSetupWatch());
await app.listen({ host: cfg.host, port: cfg.port });
// The morning batch (ADR 0008, 0010): 08:00 household time, and now if today's has not run.
scheduleMorning(db, cfg, (now) => morning(now), (e) => app.log.error(e, 'the morning batch failed; trying again in 15 minutes'));
// The exchange rates (ADR 0016): once a day from 06:00, apart from the batch; never with KEEPSAKE_RATES or egress off.
if (cfg.rates) scheduleRates(db, cfg, rates, (why) => app.log.warn(`the exchange rates could not be updated (${why}); the last ones stay, trying again in 3 hours`));
else if (cfg.egress) app.log.info('KEEPSAKE_RATES=off: no exchange rates, so prices show in their own currency only');
// The public holiday calendars (slice 6.2c): each listed country's about once a month, looked for every hour; never with
// KEEPSAKE_HOLIDAYS or egress off. Only the country and the reason reach the log.
if (cfg.holidays) scheduleHolidays(holidays, (country, why) => app.log.warn(`the public holiday calendar for ${country} could not be read (${why}); the dates it gave before stay, trying again later`));
else if (cfg.egress) app.log.info('KEEPSAKE_HOLIDAYS=off: no public holiday calendars, so festivals take their dates from Keepsake\'s rules and table, or their host');
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
