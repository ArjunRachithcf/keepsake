// The rates job (ADR 0016, slice 3.2): its own daily job, apart from the morning batch, so a slow or broken rate
// service never holds up a notice. Once a day from 06:00 household time (before the 08:00 batch), and at a start with
// no rate kept yet; a try that fails (the service down, an answer refused) is tried again three hours later while
// today's has not succeeded. A good answer marks the day in `job_run`, so a restart asks nothing more that day. Not
// scheduled at all with KEEPSAKE_RATES or KEEPSAKE_EGRESS off (main.ts), and `refreshRates` sends nothing then anyway.
import { and, eq } from 'drizzle-orm';
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { addDays, atHour, today } from '../celebrations/dates';
import { hasRates, type Refreshed } from '../money/rates';

export const RATES_JOB = 'rates';
/** The hour, household time, the rates are asked for each day. */
export const RATES_HOUR = 6;
/** After a failed try, the next one this much later (while today's is still due). */
export const RATES_RETRY_MS = 3 * 3_600_000;

/** Whether a try is due at `now`: none kept at all, or today's not done and its hour come. */
export function ratesDue(db: Db, cfg: Pick<Config, 'timezone'>, now: Date): boolean {
  const day = today(cfg.timezone, now);
  if (db.select().from(t.jobRun).where(and(eq(t.jobRun.name, RATES_JOB), eq(t.jobRun.day, day))).get()) return false;
  return !hasRates(db) || now >= atHour(day, RATES_HOUR, cfg.timezone);
}

/** The instant of the next day's try after `now`. */
export function nextRatesRun(cfg: Pick<Config, 'timezone'>, now: Date): Date {
  const day = today(cfg.timezone, now);
  const at = atHour(day, RATES_HOUR, cfg.timezone);
  return now < at ? at : atHour(addDays(day, 1), RATES_HOUR, cfg.timezone);
}

/** Marks today's rates as done (a good answer), so neither a restart nor the timer asks again today. */
export function ratesDone(db: Db, cfg: Pick<Config, 'timezone'>, now: Date): void {
  db.insert(t.jobRun).values({ name: RATES_JOB, day: today(cfg.timezone, now), at: now.toISOString() }).onConflictDoNothing().run();
}

/**
 * Runs `refresh` when due and again at each day's hour; a failed one three hours later. `failed` hears what went
 * wrong (never a rate or a household detail: the reason only). Returns a stop function.
 */
export function scheduleRates(db: Db, cfg: Pick<Config, 'timezone'>, refresh: (now: Date) => Promise<Refreshed>, failed: (why: string) => void = () => undefined): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const later = (ms: number) => {
    if (stopped) return;
    // At most a day ahead, and a second late rather than early.
    timer = setTimeout(() => void arm(), Math.min(Math.max(ms, 0) + 1000, 86_400_000));
    timer.unref();
  };
  const arm = async () => {
    if (stopped) return;
    const now = new Date();
    let retry = false;
    try {
      if (ratesDue(db, cfg, now)) {
        const r = await refresh(now);
        if (r.ok) ratesDone(db, cfg, now);
        else if (r.reason !== 'off') { failed(r.reason); retry = true; }
      }
    } catch (e) {
      failed(e instanceof Error ? e.message : 'the rates could not be kept');
      retry = true;
    }
    const next = nextRatesRun(cfg, new Date()).getTime() - Date.now();
    later(retry ? Math.min(RATES_RETRY_MS, next) : next);
  };
  void arm();
  return () => { stopped = true; clearTimeout(timer); };
}
