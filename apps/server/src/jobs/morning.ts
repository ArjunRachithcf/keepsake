// The morning batch (ADR 0008, 0010): once a day at 08:00 household time, for everyone at once, so when a notice
// arrives says nothing about who did what or was online. It tells:
// - the questions that reached their person this morning (a kid's go to the kid's parents);
// - the celebrations coming within a week, to their people; and "Remind me": a celebration of someone coming within
//   the `days` chosen, to whoever asked. Once for each time a celebration comes, at the first batch inside its lead
//   time (slice 1.6): a reminder set when its day is nearer than that, or a batch missed, still comes, the next
//   morning, never on the day itself. So the first batch of the release that brought this sent once every reminder
//   whose lead time had already begun. It is one notice for each person and time a celebration comes: their week
//   and their "Remind me"s about its people are told once, by the longest lead;
// - a draw whose reveal date has come, to its people and its host;
// - gifts that reached their person (the day after the celebration, as their thank-yous show them), to that person
//   and, for a kid, the kid's parents; a posted one on the day it is marked arrived, when that is later (slice 5.3);
// - a celebration whose date moves and has none for its next time, to its host about 60 days ahead (`date_needed`,
//   slice 6.2a);
// - a yearly celebration that was there when slice 6.2b came and looks like a festival whose date moves, to its host
//   once (`festival_offer`): never converted by itself;
// - "Still giving it?" after a claim's day, and "Did it arrive?" for a posted gift, to its giver (`give_check`, slice
//   5.3): once each time it is asked.
// It also deletes the wishes a kid removed more than 30 days ago that carry no gift (slice 1.13, ADR 0018), and fixes
// a festival's date (a public calendar's, slice 6.2c, or a computed one) once it is within 60 days or a draw is made
// for its year (slice 6.2b, `fixDates`).
// Each notice is made once (notices/notices.ts noticeId), so running it again, or after a restart, adds nothing. A
// batch missed (the server was off at 08:00) runs at the next start the same day; the questions and thank-yous of the
// last week are caught up too, and a reminder whose celebration has not come yet.
import { and, eq, gte, isNotNull, isNull, lte, ne, or } from 'drizzle-orm';
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { addDays, askDateOn, atHour, calendarIn, dateIn, daysBetween, looksLikeFestival, nextDay, sourceIn, today, ASK_DATE_DAYS } from '../celebrations/dates';
import { asSeenBy } from '../celebrations/days';
import { allCelebrations, peopleByCelebration, type Celebration } from '../celebrations/celebrations';
import { askOf, calendarOf, revealed } from '../gifts/gifts';
import { getPerson, household, isKeptOrKid, keepsFor, type Person } from '../household/people';
import { seenBy } from '../household/circles';
import { seesCelebration } from '../celebrations/seen';
import { answersFor, BATCH_HOUR } from '../questions/questions';
import { latestDraws, isRevealed, participantsOf, sealedMates } from '../draws/draws';
import { KEEP_DAYS, noticeId, pruneNotices, tell } from '../notices/notices';
import { canSee, purgeDeclined, purgeRemoved } from '../wishes/wishes';

/** A celebration's own people are reminded this many days before it. */
export const REMIND_DAYS = 7;
/** The longest "Remind me" lead (`PUT /people/{id}/reminder`). */
export const MAX_REMIND_DAYS = 60;
/** How far back a missed batch catches up questions, reveals and thank-yous. */
const CATCH_UP_DAYS = 7;

export const JOB = 'morning';

/** A reminder `lead` days ahead fires at a batch on `day` for a celebration on `on`: from `lead` days before to the day before. */
const within = (day: string, on: string, lead: number) => { const left = daysBetween(day, on); return left >= 1 && left <= lead; };

/** Whether today's batch is due at `now` and has not run. */
export function due(db: Db, cfg: Pick<Config, 'timezone'>, now: Date): boolean {
  const day = today(cfg.timezone, now);
  if (now < atHour(day, BATCH_HOUR, cfg.timezone)) return false;
  return !db.select().from(t.jobRun).where(and(eq(t.jobRun.name, JOB), eq(t.jobRun.day, day))).get();
}

/** The instant of the next batch after `now`. */
export function nextRun(cfg: Pick<Config, 'timezone'>, now: Date): Date {
  const day = today(cfg.timezone, now);
  const at = atHour(day, BATCH_HOUR, cfg.timezone);
  return now < at ? at : atHour(addDays(day, 1), BATCH_HOUR, cfg.timezone);
}

/** Runs the batch for `now` (from 08:00 on). Returns who was told something new, for the push queue. */
export function morning(db: Db, cfg: Pick<Config, 'timezone'>, now: Date): string[] {
  const day = today(cfg.timezone, now);
  if (now < atHour(day, BATCH_HOUR, cfg.timezone)) return [];
  const told = new Set<string>();
  const add = (ps: string[]) => { for (const p of ps) told.add(p); };
  const since = addDays(day, -CATCH_UP_DAYS);
  const people = household(db);
  const byId = new Map(people.map((p) => [p.id, p]));
  /** A person, or for a kid the kid's parents (the admins when none is set), as questions and thank-yous go. */
  const answerers = (p: Person) => people.filter((m) => answersFor(db, m, p)).map((m) => m.id);

  db.transaction(() => {
    // Questions that reached their person (at 08:00 the day after they were asked), still open. A named one (slice
    // 5.6) was delivered at once and told at the next tick, never here.
    const qs = db.select().from(t.question).where(and(eq(t.question.state, 'open'), eq(t.question.kind, 'anonymous'), lte(t.question.deliverAt, now.toISOString()),
      gte(t.question.deliverAt, atHour(since, BATCH_HOUR, cfg.timezone).toISOString()))).all();
    for (const q of qs) {
      const p = byId.get(q.personId);
      if (p) add(tell(db, answerers(p), 'question', q.id, today(cfg.timezone, new Date(q.deliverAt))));
    }

    // Celebrations coming: their people within a week; "Remind me" whoever asked, within the days they chose. The id
    // holds the day it comes (one notice each time), the notice is kept on today (listed with today's news).
    const celebrations = allCelebrations(db);
    const cPeople = peopleByCelebration(db);
    const reminders = db.select().from(t.reminder).all();
    const sealed = new Map<string, (personId: string) => boolean>();
    const sealedOf = (ownerId: string) => sealed.get(ownerId) ?? sealed.set(ownerId, sealedMates(db, byId.get(ownerId)!, day)).get(ownerId)!;
    // While reset and not confirmed (Gate re-attack 2, Q2), a "Remind me" about one of the owner's draw-mates is sealed:
    // it tells nothing (no hidden notice, no push), and comes once they confirm, if still inside its lead time. A notice
    // told about a draw-mate before the reset, hidden while sealed, is told again by whatever else reminds them of that
    // time, as theirs: so it comes when `nextReminder` says, which counts only what they may see (slice 1.6 review).
    const remind = (ownerId: string, c: string, on: string, aboutId: string | null) => {
      const hidden = sealedOf(ownerId);
      if (aboutId !== null && hidden(aboutId)) return;
      const id = noticeId(ownerId, 'remind', c, on);
      const was = db.select({ aboutId: t.notice.aboutId }).from(t.notice).where(eq(t.notice.id, id)).get();
      if (was?.aboutId && hidden(was.aboutId)) {
        db.update(t.notice).set({ aboutId, day, readAt: null }).where(eq(t.notice.id, id)).run();
        add([ownerId]);
      } else add(tell(db, [ownerId], 'remind', c, on, { aboutId, toldOn: day }));
    };
    // Circles (ADR 0018, slice 4.1c): a celebration reminds only whoever sees it (a birthday of someone in another circle
    // that has them among its people, as data from before circles can, does not), and a "Remind me" only while its owner
    // still sees whom it is about; one about someone their circles parted from them waits, and comes again if they meet.
    const seen = new Map<string, Set<string>>();
    const seenOf = (id: string) => seen.get(id) ?? seen.set(id, seenBy(db, byId.get(id)!)).get(id)!;
    for (const c of celebrations) {
      // Each as they know it: a day kept from whoever's birthday it is never moves their reminder (days.ts).
      const nextOf = (id: string) => nextDay(asSeenBy(db, c, id), day);
      const all = cPeople.get(c.id) ?? [];
      const sees = (id: string) => seesCelebration(db, byId.get(id)!, c, { seen: seenOf(id), people: all });
      const its = all.filter((id) => byId.has(id));
      for (const id of its) if (within(day, nextOf(id), REMIND_DAYS) && sees(id)) remind(id, c.id, nextOf(id), null);
      for (const r of reminders) {
        if (its.includes(r.aboutId) && byId.has(r.personId) && within(day, nextOf(r.personId), r.days) && seenOf(r.personId).has(r.aboutId) && sees(r.personId)) {
          remind(r.personId, c.id, nextOf(r.personId), r.aboutId);
        }
      }
    }

    // A movable celebration with no date for its next time (slice 6.2a, ADR 0019): its host, or the admins when it has
    // none, is asked about 60 days before the same day as its last, a year on; once for each time (the day of the ask is
    // in the notice's id), while nobody has given it. That day is never more than 60 days back, so a notice pruned
    // after KEEP_DAYS is not told again; the celebration's page asks too (`Celebration.dateNeeded`).
    const admins = people.filter((p) => p.role === 'admin').map((p) => p.id);
    for (const c of celebrations) {
      const ask = askDateOn(c, day);
      if (!ask || ask > day) continue;
      // As for its draw (draws.ts `managesDraw`): a host who left, or who is now a kid, leaves it to the admins.
      const host = c.hostId ? byId.get(c.hostId) : undefined;
      add(tell(db, host && host.role !== 'kid' ? [host.id] : admins, 'date_needed', c.id, ask, { toldOn: day }));
    }

    // A yearly celebration there was when 6.2b came (`festival_offer` due, from the migration) is checked once: one
    // whose name and date match a festival whose date moves is offered to its host, the admins when it has none ("This
    // looks like Easter. Let the date move?"), and never converted by itself; the others are never asked.
    for (const c of celebrations) {
      if (c.festivalOffer !== 'due') continue;
      const looks = looksLikeFestival(c, day) !== null;
      db.update(t.celebration).set({ festivalOffer: looks ? 'asked' : null }).where(eq(t.celebration.id, c.id)).run();
      if (!looks) continue;
      const host = c.hostId ? byId.get(c.hostId) : undefined;
      add(tell(db, host && host.role !== 'kid' ? [host.id] : admins, 'festival_offer', c.id, day));
    }
    fixDates(db, celebrations, day);

    // A draw's reveal date: its people and its host, once its pairs show.
    const draws = latestDraws(db);
    for (const c of celebrations) {
      const d = draws.get(c.id);
      if (!d || !d.drawnAt || !d.revealOn || d.revealOn > day || d.revealOn < since || !isRevealed(c, d, day)) continue;
      const ps = participantsOf(db, [d.id]).filter((p) => p.kind === 'person' && p.personId).map((p) => p.personId!);
      add(tell(db, [...ps, ...(c.hostId ? [c.hostId] : [])].filter((id) => byId.has(id)), 'reveal', c.id, d.revealOn));
    }

    // Gifts that reached their person: the person (and a kid's parents, a kept person's keepers) can say thank you. One
    // notice a celebration; someone kept is told nothing (notices.ts `tell`).
    // A posted gift marked arrived after its day is news on the day it arrived (slice 5.3), told as that day's.
    for (const o of revealed(db, day, cfg.timezone).over) {
      const came = o.arrivedAt ? today(cfg.timezone, new Date(o.arrivedAt)) : null;
      const on = came && came > o.on ? came : o.on;
      if (on > day || on < since) continue;
      const p = byId.get(o.personId);
      if (!p) continue;
      const to = isKeptOrKid(p) ? [p.id, ...people.filter((m) => keepsFor(db, m, p)).map((m) => m.id)] : [p.id];
      add(tell(db, to, 'say_thanks', o.celebrationId ?? 'any', on));
    }

    // "Still giving it?" and "Did it arrive?" (slice 5.3, ADR 0019): to a claim's giver, once each time it is asked (the
    // day the ask came is in the notice's id), while they see its wish and its person; nothing while the draw is sealed
    // for them. A guest's claim is asked on the guest page only. An ask that came more than KEEP_DAYS ago is not told
    // (again): its notice is pruned by then, and telling it would bring the same ask back as news (review of 5.3); it
    // stands on the gift itself (`Gift.mine.ask`).
    const cal = calendarOf(db);
    const open = db.select().from(t.claim).where(and(isNotNull(t.claim.giverId), or(ne(t.claim.state, 'given'),
      and(eq(t.claim.how, 'post'), isNull(t.claim.arrivedAt), isNull(t.claim.revealedOn))))).all();
    for (const c of open) {
      const giver = byId.get(c.giverId!);
      const w = giver ? db.select().from(t.wish).where(eq(t.wish.id, c.wishId)).get() : undefined;
      const a = w ? askOf(w, c, cal, day, cfg.timezone) : null;
      if (!giver || !w || !a || a.came < addDays(day, -KEEP_DAYS) || !canSee(db, giver, w) || !seenOf(giver.id).has(w.personId) || sealedOf(giver.id)(w.personId)) continue;
      add(tell(db, [giver.id], 'give_check', c.id, a.came, { toldOn: day }));
    }

    pruneNotices(db, addDays(day, -KEEP_DAYS));
    purgeRemoved(db, now);
    purgeDeclined(db, now);
    db.insert(t.jobRun).values({ name: JOB, day, at: now.toISOString() }).onConflictDoNothing().run();
  });
  return [...told];
}

/**
 * A festival's date is fixed (slice 6.2b, ADR 0019): kept as that year's date, with the source it had (`calendar`, with
 * the country and when that calendar came, slice 6.2c; `rule` or `table`), once it is within 60 days, or a draw is made
 * for its year, or a day is asked or chosen for it (a day plan for that year, or the day it is moved to: review of
 * 6.2c), so that a later calendar or a later release's table never moves a day the family is already planning for:
 * until then a public calendar's date wins over a computed one. A year whose date is kept already (its host's own
 * entry, or one fixed before) is left as it is.
 */
export function fixDates(db: Db, celebrations: readonly Celebration[], day: string): void {
  const movable = celebrations.filter((c) => c.recurrence === 'movable' && c.festival);
  if (!movable.length) return;
  // the years planned for, by celebration: drawn, or a day asked or chosen (`day_plan.for_date`, `moved_for`)
  const planned = new Map<string, Set<number>>();
  const plan = (id: string, year: number) => planned.set(id, (planned.get(id) ?? new Set()).add(year));
  for (const d of db.select({ celebrationId: t.draw.celebrationId, year: t.draw.year }).from(t.draw).all()) plan(d.celebrationId, d.year);
  for (const p of db.select({ celebrationId: t.dayPlan.celebrationId, forDate: t.dayPlan.forDate }).from(t.dayPlan).all()) plan(p.celebrationId, Number(p.forDate.slice(0, 4)));
  for (const c of movable) if (c.movedFor) plan(c.id, Number(c.movedFor.slice(0, 4)));
  const year = Number(day.slice(0, 4));
  for (const c of movable) {
    const years = new Set([year, year + 1, ...(planned.get(c.id) ?? [])]);
    for (const y of years) {
      // its date and where it comes from through dates.ts, as every date of a celebration (test/dates-callers.contract.test.ts)
      const source = sourceIn(c, y);
      const date = dateIn(c, y);
      if ((source !== 'calendar' && source !== 'rule' && source !== 'table') || !date) continue;
      const near = date >= day && daysBetween(day, date) <= ASK_DATE_DAYS;
      if (!near && !planned.get(c.id)?.has(y)) continue;
      const cal = source === 'calendar' ? calendarIn(c, y) : null;
      db.insert(t.celebrationDate).values({ celebrationId: c.id, year: y, date, source, fetchedAt: cal?.fetchedAt ?? null, country: cal?.country ?? null }).onConflictDoNothing().run();
    }
  }
}

/**
 * The dates fixed now, as the morning batch fixes them (`fixDates`, the household's day at `now`), before anything else
 * moves a public calendar's dates (review of 6.2c): a calendar that comes (jobs/holidays.ts), a country removed or the
 * countries' order changed, or calendars switched off at a start (celebrations/holidays.ts `syncHolidayFeeds`). A year
 * drawn for, planned for or within 60 days since the last batch is then never moved by them before the next.
 */
export function fixDatesNow(db: Db, cfg: Pick<Config, 'timezone'>, now: Date = new Date()): void {
  fixDates(db, allCelebrations(db), today(cfg.timezone, now));
}

/** The next reminder "Remind me" sends: for which celebration, the day it comes, and the batch that tells it. */
export interface NextReminder { celebrationId: string; date: string; on: string; at: Date }

/**
 * When a "Remind me" about `aboutId`, `days` before, next tells `ownerId` (slice 1.6), as the batch above decides it:
 * the first batch still to come (today's while it has not run, else tomorrow's), or the one `days` before a later
 * celebration. A time it comes that is already told, or that is that first batch's own day, is passed for the next.
 * The notice is one for each celebration and time it comes, whoever it is about: a celebration the owner is in tells
 * them a week before in any case, and their other "Remind me"s about its people are the same notice, so the longest of
 * those leads counts (slice 1.6 review). Today's batch, due but not run yet (a failed one waiting to be tried again), is
 * said to come now. Null when none of their celebrations is still to come.
 * `counts`: whether a reminder or notice about someone counts for the owner. While they are reset and not confirmed,
 * those about the people of their draws are sealed (Gate re-attack 2, Q2), so they neither lengthen the lead nor make
 * a time told: the answer is the one it would be without them, which the batch above keeps to (slice 1.6 review).
 */
export function nextReminder(db: Db, cfg: Pick<Config, 'timezone'>, now: Date, ownerId: string, aboutId: string, days: number,
  counts: (aboutId: string) => boolean = () => true): NextReminder | null {
  const day = today(cfg.timezone, now);
  const ran = db.select().from(t.jobRun).where(and(eq(t.jobRun.name, JOB), eq(t.jobRun.day, day))).get() !== undefined;
  const first = ran ? addDays(day, 1) : day;
  const cPeople = peopleByCelebration(db);
  // As the batch above: only celebrations the owner sees, and their "Remind me"s about people they still see (slice 4.1c).
  const owner = getPerson(db, ownerId);
  if (!owner) return null;
  const sees = seenBy(db, owner);
  const mine = db.select().from(t.reminder).where(eq(t.reminder.personId, ownerId)).all().filter((r) => counts(r.aboutId) && sees.has(r.aboutId));
  const told = (c: string, date: string) => {
    const n = db.select({ aboutId: t.notice.aboutId }).from(t.notice).where(eq(t.notice.id, noticeId(ownerId, 'remind', c, date))).get();
    return n !== undefined && (n.aboutId === null || counts(n.aboutId));
  };
  let best: NextReminder | null = null;
  for (const c of allCelebrations(db)) {
    const its = cPeople.get(c.id) ?? [];
    if (!its.includes(aboutId) || !sees.has(aboutId) || !seesCelebration(db, owner, c, { seen: sees, people: its })) continue;
    // One notice a celebration and time (its id names no one): whichever lead is longest tells it, for all of them.
    const lead = Math.max(days, its.includes(ownerId) ? REMIND_DAYS : 0, ...mine.filter((r) => its.includes(r.aboutId)).map((r) => r.days));
    const seen = asSeenBy(db, c, ownerId);
    // The next two times it comes: the first may be that batch's own day, or told already.
    for (let from = first, i = 0; i < 2; i++) {
      const date = nextDay(seen, from);
      if (date < from) break; // a one-off that has been
      if (date > first && !told(c.id, date)) {
        const back = addDays(date, -lead);
        const on = back > first ? back : first;
        if (!best || on < best.on || (on === best.on && (date < best.date || (date === best.date && c.id < best.celebrationId)))) {
          const at = atHour(on, BATCH_HOUR, cfg.timezone);
          best = { celebrationId: c.id, date, on, at: at < now ? now : at };
        }
        break;
      }
      from = addDays(date, 1);
    }
  }
  return best;
}

/** After a failed batch, it is tried again this much later, while it is still due (PR #12 review, L8). */
export const RETRY_MS = 15 * 60_000;

/** Runs the batch at every 08:00 (and now, if today's is due); a failed one again 15 minutes later. Returns a stop function. */
export function scheduleMorning(db: Db, cfg: Pick<Config, 'timezone'>, run: (now: Date) => void, failed: (e: unknown) => void = () => undefined): () => void {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const arm = () => {
    if (stopped) return;
    const now = new Date();
    let wait: number;
    try {
      if (due(db, cfg, now)) run(now);
      // At most a day ahead (timers cap at 24.8 days anyway), and a minute late rather than early.
      wait = Math.min(Math.max(nextRun(cfg, now).getTime() - Date.now(), 0) + 1000, 86_400_000);
    } catch (e) {
      failed(e);
      wait = RETRY_MS;
    }
    timer = setTimeout(arm, wait);
    timer.unref();
  };
  arm();
  return () => { stopped = true; clearTimeout(timer); };
}
