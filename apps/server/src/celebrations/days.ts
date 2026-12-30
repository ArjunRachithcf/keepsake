// The day to celebrate on (docs/spec.md, 2026-12-25): a celebration may be celebrated on another day than its own, with a
// time. The family is asked which days suit (`open`: options, each answered yes, maybe or no), and whoever asked picks;
// or someone just picks. It is for one time it comes: a yearly one is on its own day again next year.
//
// - A birthday: any grown-up may ask or pick. It may be hidden from whoever was born that day (`hidden`): they are not
//   asked and not told, and every answer of theirs keeps to their birthday as if there were nothing (`asSeenBy`; the view
//   and the morning batch go through it). They may choose a day of their own meanwhile, so asking never says "taken":
//   the others then see both, and the hidden one counts.
// - Any other: its host or an admin, as for changing it.
// Gifts, draws and reminders follow the day chosen (dates.ts `occurrence`): a yearly celebration's row says which of its
// days moved where; a one-off's own date moves.
import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import { asDb, type Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { household, keepsFor, managersOf, mustGetPerson, type Person } from '../household/people';
import { birthdaysIn } from './birthdays';
import { canChange, mustGetCelebration, peopleOf, type Celebration } from './celebrations';
import { addDays, dateNeeded, daysBetween, occurrence } from './dates';
import { seesCelebration } from './seen';

export type DayPlan = typeof t.dayPlan.$inferSelect;
export type DayOption = typeof t.dayOption.$inferSelect;
export type DayAnswer = (typeof t.DAY_ANSWERS)[number];
/** A day, all of it or from when to when (to before from: into the night). */
export interface Slot { date: string; from: string | null; to: string | null }

/** A yearly one is celebrated at most this many days from its own day; a one-off within the next year. */
export const NEAR_DAYS = 60;
const AHEAD_DAYS = 366;

const born = (db: Db, c: Celebration): string[] => birthdaysIn(db, c).map((b) => b.birthdayOf!);
const plansOf = (db: Db, id: string) => db.select().from(t.dayPlan).where(eq(t.dayPlan.celebrationId, id)).all();
export const optionsOf = (db: Db, planId: string): DayOption[] => db.select().from(t.dayOption).where(eq(t.dayOption.planId, planId)).all()
  .sort((a, b) => a.date.localeCompare(b.date) || (a.fromTime ?? '').localeCompare(b.fromTime ?? '') || a.id.localeCompare(b.id));
export const answersOf = (db: Db, optionId: string) => db.select().from(t.dayAnswer).where(eq(t.dayAnswer.optionId, optionId)).all();

/** The celebration as this person knows it: on a birthday of theirs, without the day that is kept from them. */
export function asSeenBy(db: Db, c: Celebration, personId: string): Celebration {
  if (!c.movedFor || !c.birthdayOf || !born(db, c).includes(personId)) return c;
  const plans = plansOf(db, c.id);
  if (!plans.some((p) => p.hidden && p.date)) return c;
  const own = plans.find((p) => !p.hidden && p.date && p.forDate === c.movedFor);
  return { ...c, movedFor: own ? own.forDate : null, movedTo: own ? own.date : null };
}

/** What this person may know is asked or chosen for the next time it comes; the hidden one first (it counts). */
export function plansFor(db: Db, me: Pick<Person, 'id'>, c: Celebration, today: string): DayPlan[] {
  const { on } = occurrence(asSeenBy(db, c, me.id), today);
  const theirs = born(db, c).includes(me.id);
  return plansOf(db, c.id).filter((p) => p.forDate === on && !(p.hidden && theirs)).sort((a, b) => b.hidden - a.hidden);
}

/** The time of day chosen for one time it comes, as this person may know it: null for all day, or nothing chosen. */
export function timeOn(db: Db, me: Pick<Person, 'id'>, c: Celebration, on: string, day: string): { from: string; to: string } | null {
  const theirs = born(db, c).includes(me.id);
  const p = plansOf(db, c.id).filter((x) => x.forDate === on && x.date === day && !(x.hidden && theirs)).sort((a, b) => b.hidden - a.hidden)[0];
  return p?.fromTime && p.toTime ? { from: p.fromTime, to: p.toTime } : null;
}

/**
 * Everyone it concerns: for a birthday, whoever in the household sees it (seen.ts; review of 4.1c, 1: someone in another
 * circle is neither asked, waited on, told nor reminded), else its people and its host; never whom it is hidden from.
 */
export function concerned(db: Db, c: Celebration, p: Pick<DayPlan, 'hidden'>): string[] {
  const theirs = born(db, c);
  const its = new Set(peopleOf(db, c.id));
  const all = theirs.length ? household(db).filter((x) => seesCelebration(db, x, c)).map((x) => x.id)
    : household(db).map((x) => x.id).filter((id) => id === c.hostId || its.has(id));
  return p.hidden ? all.filter((id) => !theirs.includes(id)) : all;
}
/** Who is asked: the same, without the kids unless they answer too. */
export function askedOf(db: Db, c: Celebration, p: Pick<DayPlan, 'hidden' | 'kids'>): string[] {
  const ids = concerned(db, c, p);
  return p.kids ? ids : ids.filter((id) => mustGetPerson(db, id).role !== 'kid');
}
/** Who has not answered every day yet. */
export function waitingOn(db: Db, c: Celebration, p: DayPlan): string[] {
  const options = optionsOf(db, p.id);
  const done = options.map((o) => new Set(answersOf(db, o.id).map((a) => a.personId)));
  return p.open ? askedOf(db, c, p).filter((id) => done.some((d) => !d.has(id))) : [];
}

/**
 * Whom a change of the celebration's own zone is news to (slice 3.8 review, 1): a time chosen, or times asked about,
 * keep their hour on its new clock, so the moment they name moves. Told as when it was chosen (`day_set`: whoever it
 * concerns) or asked (`day_asked`: whoever is asked, with their parents); only for days still to come, and never whom a
 * plan is hidden from (`concerned`).
 */
export function zoneNews(db: Db, c: Celebration, today: string): { set: string[]; asked: string[] } {
  const set = new Set<string>();
  const asked = new Set<string>();
  for (const p of plansOf(db, c.id)) {
    const all = concerned(db, c, p);
    if (p.date && p.fromTime && p.date >= today) for (const id of all) set.add(id);
    else if (p.open && optionsOf(db, p.id).some((o) => o.fromTime && o.date >= today)) {
      for (const id of withParents(db, askedOf(db, c, p))) if (all.includes(id)) asked.add(id);
    }
  }
  return { set: [...set], asked: [...asked] };
}

export const mayPlan = (db: Db, me: Person, c: Celebration): boolean => me.role !== 'kid' && (c.birthdayOf !== null || canChange(me, c));
export const managesPlan = (me: Person, c: Celebration, p: DayPlan): boolean => me.role !== 'kid' && (p.askedBy === me.id || canChange(me, c));

function planned(db: Db, me: Person, id: string, planId: string, today: string): { c: Celebration; p: DayPlan } {
  const c = mustGetCelebration(db, id);
  const p = plansFor(db, me, c, today).find((x) => x.id === planId);
  if (!p) throw new Refused(404, 'no_such_day');
  return { c, p };
}
const managing = (db: Db, me: Person, id: string, planId: string, today: string) => {
  const x = planned(db, me, id, planId, today);
  if (!managesPlan(me, x.c, x.p)) throw new Refused(403, 'pick_day_not_yours');
  return x;
};

export interface PlanInput { hidden: boolean; replaces: string | null }
/** The plan to write into: this person may, the days are near enough, and one that is there is theirs to change. */
function plan(db: Db, me: Person, id: string, i: PlanInput & { kids?: boolean }, slots: Slot[], today: string): { c: Celebration; p: DayPlan } {
  const c = mustGetCelebration(db, id);
  if (!mayPlan(db, me, c)) throw new Refused(403, me.role === 'kid' ? 'hosts_grown_up' : 'celebration_change_not_yours');
  if (i.hidden) {
    const theirs = born(db, c);
    if (!theirs.length) throw new Refused(400, 'hidden_birthday_only');
    if (theirs.includes(me.id)) throw new Refused(400, 'hidden_own_birthday');
    if (db.select({ id: t.draw.id }).from(t.draw).where(eq(t.draw.celebrationId, c.id)).get()) throw new Refused(409, 'day_draw_open');
  }
  const { on } = occurrence(asSeenBy(db, c, me.id), today);
  if (on < today && c.recurrence === 'none') throw new Refused(409, 'day_has_come');
  // A date that moves and is not given yet for its next time (slice 6.2a): nothing to move from.
  if (dateNeeded(c, today)) throw new Refused(409, 'movable_date_needed');
  for (const s of slots) {
    if (s.date < today) throw new Refused(400, 'date_from_today');
    if (c.recurrence !== 'none' ? Math.abs(daysBetween(on, s.date)) > NEAR_DAYS : s.date > addDays(today, AHEAD_DAYS)) throw new Refused(400, 'date_within_reach');
  }
  const seen = plansFor(db, me, c, today);
  const old = i.replaces ? seen.find((p) => p.id === i.replaces) : undefined;
  if (i.replaces && !old) throw new Refused(404, 'no_such_day');
  const there = seen.find((p) => Boolean(p.hidden) === i.hidden);
  for (const p of [old, there]) if (p && !managesPlan(me, c, p)) throw new Refused(403, 'pick_day_not_yours');
  if (there) {
    if (old && old.id !== there.id) db.delete(t.dayPlan).where(eq(t.dayPlan.id, old.id)).run();
    return { c, p: there };
  }
  // One left from an earlier year goes; one changed between hidden and not stays the same one.
  db.delete(t.dayPlan).where(and(eq(t.dayPlan.celebrationId, c.id), eq(t.dayPlan.hidden, i.hidden ? 1 : 0))).run();
  if (old) db.update(t.dayPlan).set({ hidden: i.hidden ? 1 : 0 }).where(eq(t.dayPlan.id, old.id)).run();
  const pid = old?.id ?? ulid();
  if (!old) db.insert(t.dayPlan).values({ id: pid, celebrationId: c.id, forDate: on, was: on, hidden: i.hidden ? 1 : 0, askedBy: me.id, createdAt: new Date().toISOString() }).run();
  return { c, p: db.select().from(t.dayPlan).where(eq(t.dayPlan.id, pid)).get()! };
}

const slotOf = (o: Pick<DayOption, 'date' | 'fromTime' | 'toTime'>) => `${o.date} ${o.fromTime ?? ''} ${o.toTime ?? ''}`;

/** What a plan's change leaves the celebration at: the hidden day if one is chosen, else the one everybody sees. */
export interface Move { date?: string; movedFor?: string | null; movedTo?: string | null }
function moveOf(db: Db, c: Celebration): Move {
  if (c.recurrence === 'none') return {};
  const chosen = plansOf(db, c.id).filter((p) => p.date).sort((a, b) => b.forDate.localeCompare(a.forDate) || b.hidden - a.hidden)[0];
  return { movedFor: chosen?.forDate ?? null, movedTo: chosen?.date ?? null };
}
/** `check`: what the move means for its draws (draws.ts drawsMoved), before it is made. */
type Check = (c: Celebration, m: Move) => void;
function move(db: Db, c: Celebration, m: Move, check: Check): void {
  if (m.date === undefined && m.movedFor === undefined) return;
  check(c, m);
  db.update(t.celebration).set(m).where(eq(t.celebration.id, c.id)).run();
}

/** Asks the family which of these days suit. A day chosen before stands until another is. Same days keep their answers. */
export function askDays(db: Db, me: Person, id: string, i: PlanInput & { kids: boolean; options: Slot[] }, today: string, check: Check): DayPlan {
  return db.transaction((x) => {
    const tx = asDb(x);
    const { c, p } = plan(tx, me, id, i, i.options, today);
    const before = optionsOf(tx, p.id).map((o) => ({ slot: slotOf(o), answers: answersOf(tx, o.id) }));
    tx.delete(t.dayOption).where(eq(t.dayOption.planId, p.id)).run();
    for (const s of i.options) {
      const o = { id: ulid(), planId: p.id, date: s.date, fromTime: s.from, toTime: s.to };
      tx.insert(t.dayOption).values(o).run();
      for (const a of before.find((b) => b.slot === slotOf(o))?.answers ?? []) tx.insert(t.dayAnswer).values({ ...a, optionId: o.id }).run();
    }
    tx.update(t.dayPlan).set({ open: 1, kids: i.kids ? 1 : 0, remindedOn: null }).where(eq(t.dayPlan.id, p.id)).run();
    move(tx, c, moveOf(tx, c), check);
    return tx.select().from(t.dayPlan).where(eq(t.dayPlan.id, p.id)).get()!;
  });
}

/** The day it is: one that was asked about, or any. */
export function pickDay(db: Db, me: Person, id: string, i: PlanInput & Slot, today: string, check: Check): DayPlan {
  return db.transaction((x) => {
    const tx = asDb(x);
    const { c, p } = plan(tx, me, id, i, [i], today);
    const once = c.recurrence === 'none';
    tx.update(t.dayPlan).set({ open: 0, date: i.date, fromTime: i.from, toTime: i.to, ...(once ? { forDate: i.date } : {}) }).where(eq(t.dayPlan.id, p.id)).run();
    move(tx, c, once ? { date: i.date } : moveOf(tx, c), check);
    return tx.select().from(t.dayPlan).where(eq(t.dayPlan.id, p.id)).get()!;
  });
}

/** No longer asked, and on its own day again. */
export function dropDay(db: Db, me: Person, id: string, planId: string, today: string, check: Check): void {
  db.transaction((x) => {
    const tx = asDb(x);
    const { c, p } = managing(tx, me, id, planId, today);
    const once = c.recurrence === 'none' && p.was !== c.date;
    if (once && p.was < today) throw new Refused(409, 'first_day_passed');
    tx.delete(t.dayPlan).where(eq(t.dayPlan.id, p.id)).run();
    move(tx, c, once ? { date: p.was } : moveOf(tx, c), check);
  });
}

/** Someone's answers; a kid's parent answers for the kid too, and a keeper for whom they keep (slice 4.5). */
export function answerDays(db: Db, me: Person, id: string, planId: string, personId: string, answers: { option: string; answer: DayAnswer }[], today: string): void {
  const { c, p } = planned(db, me, id, planId, today);
  if (personId !== me.id && !keepsFor(db, me, mustGetPerson(db, personId))) throw new Refused(403, 'answer_yourself');
  if (!askedOf(db, c, p).includes(personId)) throw new Refused(403, 'not_asked');
  if (!p.open) throw new Refused(409, 'day_chosen');
  const known = new Set(optionsOf(db, p.id).map((o) => o.id));
  if (answers.some((a) => !known.has(a.option))) throw new Refused(409, 'days_changed');
  db.transaction((tx) => {
    for (const a of answers) {
      tx.insert(t.dayAnswer).values({ optionId: a.option, personId, answer: a.answer })
        .onConflictDoUpdate({ target: [t.dayAnswer.optionId, t.dayAnswer.personId], set: { answer: a.answer } }).run();
    }
  });
}

/** A kid's parents are told with the kid: they may answer for them. */
export const withParents = (db: Db, ids: string[]): string[] => [...new Set(ids.flatMap((id) => [id, ...managersOf(db, id)]))];

/** Who is still to answer, once a day at most. */
export function remindDays(db: Db, me: Person, id: string, planId: string, today: string): string[] {
  const { c, p } = managing(db, me, id, planId, today);
  if (!p.open) throw new Refused(409, 'day_chosen');
  if (p.remindedOn === today) throw new Refused(409, 'reminded_today');
  db.update(t.dayPlan).set({ remindedOn: today }).where(eq(t.dayPlan.id, p.id)).run();
  // Never whom it is hidden from, a parent included.
  const may = new Set(concerned(db, c, p));
  return withParents(db, waitingOn(db, c, p)).filter((x) => x !== me.id && may.has(x));
}
