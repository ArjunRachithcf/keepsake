// Celebrations (spec §3, ADR 0007): household objects with a date, place, poster and people. Adults host them; the
// host or an admin changes them. The draw (M3) is not here yet.
import { and, eq, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import type { CelebrationRole } from '../db/schema';
import { Refused } from '../errors';
import { seenBy } from '../household/circles';
import type { Person } from '../household/people';
import { isFestival } from '@keepsake/contracts';
import { calendarInstead, dateIn, ianaZone, today, type CalendarDate, type DateSource, type Dated, type Holidays, type Years } from './dates';
import { loadHolidays } from './holidays';

type Row = typeof t.celebration.$inferSelect;
/**
 * A celebration as read: its row, and a movable one's dates by year (slice 6.2a; empty for the others) with where each
 * came from (slice 6.2b; `withYears` fills it, a celebration made by hand in a test may leave it out: then `host`),
 * the country of each fixed from a public calendar, and, for one that follows a festival, the public calendars read
 * (slice 6.2c, `holidays`: celebrations/dates.ts takes a festival's date from them before its rule or table).
 */
export type Celebration = Row & { years: Years; sources?: Readonly<Record<number, DateSource>>; countries?: Readonly<Record<number, string | null>>; holidays?: Holidays };
export const POSTERS = ['pine', 'berry', 'night', 'gold'] as const;
export type Poster = (typeof POSTERS)[number];

export interface CelebrationInput {
  /**
   * `date`: its first date; for a movable one (slice 6.2a) the date in that date's year, which a change adds or
   * corrects (its other years stay).
   */
  name: string; date: string; place: string | null; poster: Poster; recurrence: t.Recurrence; people: string[];
  /**
   * Who of `people` joins in (slice 6.1, ADR 0019): they give and may be in its draw, with no list for it; the others
   * are celebrated. Left out, whoever is on it already keeps their role and anyone new is celebrated.
   */
  joins?: string[];
  /** Its own IANA zone (slice 3.8, ADR 0017), as validate.ts resolves it; null: the household's. */
  timeZone: string | null;
  /**
   * A movable one's festival (slice 6.2b): a key of packages/contracts festivals.ts, whose rule or table gives the
   * dates of the years its host gives none; null (or left out on a new one): its host gives each. Stored only for a
   * movable one. A change of it leaves out what it does not change.
   */
  festival?: string | null;
}
/**
 * A change of a celebration. `replacesDate`: a movable one that stays movable, the date of its own this `date`
 * corrects (the one its form showed, review of 6.2a): when that is in another year, that year's date goes.
 */
export type CelebrationPatch = Partial<CelebrationInput> & { replacesDate?: string };

/**
 * A celebration's own zone as stored: null when it is the household's (`houseZone`, KEEPSAKE_TZ), so that one in the
 * household's place follows the household's clock and only one held elsewhere names its own.
 */
export const ownZone = (zone: string | null | undefined, houseZone: string): string | null => (zone && zone !== (ianaZone(houseZone) ?? houseZone) ? zone : null);

/**
 * Celebrations as read, with a movable one's dates (slice 6.2a): every celebration row passes through here, so that
 * celebrations/dates.ts `dateIn` has them wherever a date is worked out.
 */
export function withYears(db: Db, rows: Row[]): Celebration[] {
  const movable = rows.filter((r) => r.recurrence === 'movable').map((r) => r.id);
  const years = new Map<string, Record<number, string>>();
  const sources = new Map<string, Record<number, DateSource>>();
  const countries = new Map<string, Record<number, string | null>>();
  if (movable.length) {
    for (const d of db.select().from(t.celebrationDate).where(inArray(t.celebrationDate.celebrationId, movable)).all()) {
      years.set(d.celebrationId, { ...years.get(d.celebrationId), [d.year]: d.date });
      sources.set(d.celebrationId, { ...sources.get(d.celebrationId), [d.year]: d.source });
      countries.set(d.celebrationId, { ...countries.get(d.celebrationId), [d.year]: d.country });
    }
  }
  // The public calendars (slice 6.2c), read at most once for every celebration here, when a festival's date is first
  // asked for: a change of festival, or a yearly one made movable (`datedAfter`), reads the new one's from the same.
  let read: Holidays | undefined;
  const holidays: Holidays = (festival, year) => (read ??= loadHolidays(db))(festival, year);
  return rows.map((r) => ({ ...r, years: years.get(r.id) ?? {}, sources: sources.get(r.id) ?? {}, countries: countries.get(r.id) ?? {}, holidays }));
}
export const withYearsOf = (db: Db, row: Row | undefined): Celebration | undefined => (row ? withYears(db, [row])[0] : undefined);

/** Every celebration there is to see: a birthday merged into another is not one of its own (birthdays.ts). */
export function allCelebrations(db: Db): Celebration[] {
  return withYears(db, db.select().from(t.celebration).where(isNull(t.celebration.mergedInto)).all());
}

export function getCelebration(db: Db, id: string): Celebration | undefined {
  return withYearsOf(db, db.select().from(t.celebration).where(and(eq(t.celebration.id, id), isNull(t.celebration.mergedInto))).get());
}

export function mustGetCelebration(db: Db, id: string): Celebration {
  const c = getCelebration(db, id);
  if (!c) throw new Refused(404, 'no_such_celebration');
  return c;
}

export function peopleOf(db: Db, celebrationId: string): string[] {
  return db.select({ id: t.celebrationPerson.personId }).from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, celebrationId)).all().map((r) => r.id);
}

/** Every celebration's people, at once. */
export function peopleByCelebration(db: Db): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of db.select().from(t.celebrationPerson).all()) m.set(r.celebrationId, [...(m.get(r.celebrationId) ?? []), r.personId]);
  return m;
}

/** Who joins in on a celebration (slice 6.1, ADR 0019): on it, with no list for it; the others are celebrated. */
export function joinersOf(db: Db, celebrationId: string): string[] {
  return db.select({ id: t.celebrationPerson.personId }).from(t.celebrationPerson)
    .where(and(eq(t.celebrationPerson.celebrationId, celebrationId), eq(t.celebrationPerson.role, 'joins'))).all().map((r) => r.id);
}

/** Every celebration's celebrated people, at once, in the order `peopleByCelebration` gives its people. */
export function celebratedByCelebration(db: Db): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of db.select().from(t.celebrationPerson).all()) if (r.role === 'celebrated') m.set(r.celebrationId, [...(m.get(r.celebrationId) ?? []), r.personId]);
  return m;
}

/** The celebrations a person is part of. */
export function celebrationsOfPerson(db: Db, personId: string): Celebration[] {
  return withYears(db, db.select({ c: t.celebration }).from(t.celebration).innerJoin(t.celebrationPerson, eq(t.celebrationPerson.celebrationId, t.celebration.id))
    .where(eq(t.celebrationPerson.personId, personId)).all().map((r) => r.c));
}

/** Whether someone has a list for a celebration: they are on it and celebrated (slice 6.1). A wish is only for one of those. */
export function isCelebrated(db: Db, celebrationId: string, personId: string): boolean {
  return Boolean(db.select().from(t.celebrationPerson)
    .where(and(eq(t.celebrationPerson.celebrationId, celebrationId), eq(t.celebrationPerson.personId, personId), eq(t.celebrationPerson.role, 'celebrated'))).get());
}

/**
 * Who of a celebration's people joins in, checked (slice 6.1): some of them, never all, as someone is celebrated on every
 * celebration. Left out (`joins` undefined), whoever stays keeps the role they had (`was`) and anyone new is celebrated.
 */
function checkJoins(people: readonly string[], joins: readonly string[] | undefined, was: ReadonlyMap<string, CelebrationRole> = new Map()): Set<string> {
  const out = new Set(joins ?? people.filter((p) => was.get(p) === 'joins'));
  if ([...out].some((p) => !people.includes(p))) throw new Refused(400, 'joins_in_people');
  if (people.every((p) => out.has(p))) throw new Refused(400, 'celebrated_at_least_one');
  return out;
}

/**
 * Who joins in as sent back by someone shown only some of its people (slice 6.1, the review's first finding): the sent
 * ones they see, and whoever joins in now whom they do not see. A role is changed only for someone the caller sees, as
 * `keepUnseen` keeps the people of it they do not; an id they do not see is left out, so nothing says they exist.
 */
export function keepUnseenJoins(sent: readonly string[], joinsNow: readonly string[], seen: ReadonlySet<string>): string[] {
  return [...new Set([...sent.filter((id) => seen.has(id)), ...joinsNow.filter((id) => !seen.has(id))])];
}

/**
 * Someone is celebrated, decided over the people of it the caller is shown (`shown`: whom they see, and the
 * co-celebrants its page names), so the answer never depends on someone hidden from them (the review's first finding);
 * the roles of those hidden do not change (`keepUnseenJoins`). `people` and `joins` as they will be once changed, both
 * left out where the change does not touch them.
 */
export function checkCelebratedShown(db: Db, id: string, change: { people?: readonly string[]; joins?: readonly string[] }, shown: (personId: string) => boolean): void {
  const was = rolesOf(db, id);
  const people = change.people ?? [...was.keys()];
  const joins = new Set(change.joins ?? people.filter((p) => was.get(p) === 'joins'));
  const seen = people.filter(shown);
  if (seen.length && seen.every((p) => joins.has(p))) throw new Refused(400, 'celebrated_at_least_one');
}

/** Each person's role on a celebration, as it is now. */
export function rolesOf(db: Db, celebrationId: string): Map<string, CelebrationRole> {
  return new Map(db.select().from(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, celebrationId)).all().map((r) => [r.personId, r.role]));
}

/**
 * A celebration's people as sent, checked: someone of the household each, and (ADR 0018, slice 4.1c) whoever joins it
 * now someone the caller sees: a host only adds people they already see. Whoever is in it already stays, seen or not
 * (data.ts keeps whom the form could not show, circles.ts `keepUnseen`). Someone unseen is refused as someone not in
 * the household, so nothing says they exist.
 */
function checkPeople(db: Db, me: Pick<Person, 'id' | 'role'>, ids: string[], already: readonly string[] = []): string[] {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new Refused(400, 'people_at_least_one');
  const found = db.select({ id: t.person.id }).from(t.person).where(inArray(t.person.id, unique)).all();
  if (found.length !== unique.length) throw new Refused(400, 'people_not_in_household');
  const was = new Set(already);
  const seen = seenBy(db, me);
  if (unique.some((id) => !was.has(id) && !seen.has(id))) throw new Refused(400, 'people_not_in_household');
  return unique;
}

/** Hosting is for adults; changing a celebration is for its host and the admins. */
export function canChange(me: Pick<Person, 'id' | 'role'>, c: Pick<Celebration, 'hostId'>): boolean {
  return me.role === 'admin' || (me.role === 'adult' && c.hostId === me.id);
}

/** A grown-up hosts at most this many celebrations (Gate routes, Info: as wishes, links, ideas and guests are capped). */
export const MAX_HOSTED = 100; // the message says it

export function addCelebration(db: Db, me: Person, i: CelebrationInput, houseZone: string): Celebration {
  if (me.role === 'kid') throw new Refused(403, 'hosts_grown_up');
  const hosted = db.select({ id: t.celebration.id }).from(t.celebration).where(eq(t.celebration.hostId, me.id)).all().length;
  if (hosted >= MAX_HOSTED) throw new Refused(409, 'celebrations_full');
  const people = checkPeople(db, me, i.people);
  const joins = checkJoins(people, i.joins);
  const id = ulid();
  const festival = festivalOf(i.recurrence, i.festival);
  // The date its festival's rule or table gives, as the form fills it in, is the public calendar's when that has
  // another that year (review of 6.2c): it starts on the calendar's, which says so.
  const cal = festival ? calendarInstead({ festival, holidays: loadHolidays(db, [festival]) }, i.date, today(houseZone)) : null;
  const date = cal?.date ?? i.date;
  db.transaction((tx) => {
    tx.insert(t.celebration).values({ id, name: i.name.trim(), date, place: i.place?.trim() || null, poster: i.poster, recurrence: i.recurrence, hostId: me.id, createdAt: new Date().toISOString(), timeZone: ownZone(i.timeZone, houseZone), festival }).run();
    if (i.recurrence === 'movable') writeYears(tx as unknown as Db, id, {}, { [yearOf(date)]: date }, cal);
    for (const p of people) tx.insert(t.celebrationPerson).values({ celebrationId: id, personId: p, role: joins.has(p) ? 'joins' : 'celebrated' }).run();
  });
  return getCelebration(db, id)!;
}

const yearOf = (day: string) => Number(day.slice(0, 4));

/** A festival as stored (slice 6.2b): only on a movable one, and only one Keepsake knows (400 `festival_unknown`). */
function festivalOf(recurrence: t.Recurrence, festival: string | null | undefined): string | null {
  if (recurrence !== 'movable' || festival === null || festival === undefined) return null;
  if (!isFestival(festival)) throw new Refused(400, 'festival_unknown');
  return festival;
}

/**
 * What a change of a celebration's days says: its date, how it comes back, the date it corrects (`CelebrationPatch`)
 * and its festival (slice 6.2b).
 */
export type DatesPatch = { date?: string; recurrence?: t.Recurrence; replacesDate?: string; festival?: string | null };
/**
 * A movable one's festival after a change: the one sent (checked), else the one it had, as it is stored, so a festival
 * this release does not know (a later release's, after a rollback) neither blocks another change nor goes (review of
 * 6.2b); none for any other.
 */
function festivalAfter(c: Pick<Celebration, 'recurrence' | 'festival'>, patch: DatesPatch): string | null {
  const recurrence = patch.recurrence ?? c.recurrence;
  if (patch.festival !== undefined) return festivalOf(recurrence, patch.festival);
  return recurrence === 'movable' && c.recurrence === 'movable' ? c.festival ?? null : null;
}
/** Whether a change gives a movable one another festival (or none, or one), so other dates for the years it computes. */
const festivalChanges = (c: Pick<Celebration, 'recurrence' | 'festival'>, patch: DatesPatch): boolean =>
  (patch.recurrence ?? c.recurrence) === 'movable' && c.recurrence === 'movable' && festivalAfter(c, patch) !== (c.festival ?? null);
/**
 * The year whose date a change of a movable one drops (review of 6.2a): the year of the date it corrects
 * (`replacesDate`), when the new date is in another year. Null for any other change. `checkReplaces` has checked it.
 */
function droppedYear(c: Pick<Celebration, 'recurrence'>, patch: DatesPatch): number | null {
  if (c.recurrence !== 'movable' || (patch.recurrence ?? c.recurrence) !== 'movable' || patch.date === undefined || patch.replacesDate === undefined) return null;
  return yearOf(patch.replacesDate) === yearOf(patch.date) ? null : yearOf(patch.replacesDate);
}
/**
 * A movable one's `replacesDate` names one of its own dates (the one the form showed): else the page is behind it
 * (409 `movable_replaces_gone`). Only read for one that stays movable and is given a date.
 */
export function checkReplaces(c: Pick<Celebration, 'date' | 'recurrence' | 'years'>, patch: DatesPatch): void {
  if (patch.replacesDate === undefined || c.recurrence !== 'movable' || (patch.recurrence ?? c.recurrence) !== 'movable' || patch.date === undefined) return;
  if (dateIn(c, yearOf(patch.replacesDate)) !== patch.replacesDate) throw new Refused(409, 'movable_replaces_gone');
}
/**
 * A celebration's days after a change (slice 6.2a): a movable one given a date adds or corrects that year's (and drops
 * the year of the date it replaces, `replacesDate`, when that is another), and its first date is the earliest it has;
 * one becoming movable starts from the date given (else its first date) alone; one no longer movable drops its years.
 */
export function datedAfter(c: Pick<Celebration, 'date' | 'recurrence' | 'years' | 'festival' | 'sources' | 'holidays'>, patch: DatesPatch, today: string): Pick<Dated, 'date' | 'recurrence' | 'festival' | 'holidays'> & { years: Years; calendar?: CalendarDate } {
  // the public calendars read (slice 6.2c) stay with it, for whichever festival it follows after
  const { holidays } = c;
  const recurrence = patch.recurrence ?? c.recurrence;
  const date = patch.date ?? c.date;
  const festival = festivalAfter(c, patch);
  if (recurrence !== 'movable') return { date, recurrence, years: {}, festival, holidays };
  if (c.recurrence !== 'movable') {
    // made movable on the date its festival's rule or table gives, still to come: the public calendar's, as one made so
    const cal = calendarInstead({ festival, holidays }, date, today);
    const first = cal?.date ?? date;
    return { date: first, recurrence, years: { [yearOf(first)]: first }, festival, holidays, ...(cal ? { calendar: cal } : {}) };
  }
  // Another festival (slice 6.2b): the dates the last one fixed that are still to come go, so the new one's count; a
  // date of its host's, and one that has come, stay.
  const kept = festivalChanges(c, patch)
    ? Object.fromEntries(Object.entries(c.years).filter(([y, d]) => (c.sources?.[Number(y)] ?? 'host') === 'host' || d <= today)) : c.years;
  if (patch.date === undefined) return { date: c.date, recurrence, years: kept, festival, holidays };
  // The date its festival gives that year already, sent for a year with none of its own (a page sending back the date
  // it showed, an older one's too): nothing given, so it stays its festival's, never its host's (review of 6.2b).
  const y = yearOf(patch.date);
  if (festival && y > yearOf(c.date) && !(y in kept) && droppedYear(c, patch) === null
    && dateIn({ date: c.date, recurrence, years: kept, festival, holidays }, y) === patch.date) return { date: c.date, recurrence, years: kept, festival, holidays };
  const years: Record<number, string> = { ...kept, [yearOf(c.date)]: dateIn(c, yearOf(c.date))! };
  const gone = droppedYear(c, patch);
  if (gone !== null) delete years[gone];
  years[yearOf(patch.date)] = patch.date;
  return { date: Object.values(years).sort()[0]!, recurrence, years, festival, holidays };
}
/**
 * Which of its days a change gives other days of its own: none, every one, or, a movable one given a date (slice
 * 6.2a), only that year's (and the year whose date it replaces). Another festival (slice 6.2b): the years whose date
 * it changes, from its first to next year's (or the last it has a date or a moved day for); a year with a date of its
 * host's, or one that has come, keeps its day and what was planned for it (review of 6.2b).
 */
export function changedDays(c: Pick<Celebration, 'date' | 'recurrence' | 'years' | 'festival' | 'sources' | 'movedFor'>, patch: DatesPatch, today: string): 'none' | 'all' | number[] {
  if (patch.recurrence !== undefined && patch.recurrence !== c.recurrence) return 'all';
  if (festivalChanges(c, patch)) {
    const after = datedAfter(c, patch, today);
    const known = [...Object.keys(c.years), ...Object.keys(after.years)].map(Number);
    const last = Math.max(yearOf(today) + 1, ...known, ...(c.movedFor ? [yearOf(c.movedFor)] : []));
    const years: number[] = [];
    for (let y = Math.min(yearOf(c.date), yearOf(after.date)); y <= last; y++) if (dateIn(c, y) !== dateIn(after, y)) years.push(y);
    return years.length ? years : 'none';
  }
  if (patch.date === undefined) return 'none';
  if (c.recurrence === 'movable') {
    const gone = droppedYear(c, patch);
    const years = [...(gone === null ? [] : [gone]), ...(dateIn(c, yearOf(patch.date)) === patch.date ? [] : [yearOf(patch.date)])];
    return years.length ? years : 'none';
  }
  return patch.date === c.date ? 'none' : 'all';
}

/**
 * A movable one's dates as they are to be: rows for every year now given, none for a year no longer (`was`). Each is its
 * host's, but the one a public calendar gave in place of the festival's date sent (`calendar`, review of 6.2c), kept
 * with its country as the morning batch fixes one.
 */
function writeYears(db: Db, id: string, was: Years, years: Years, calendar?: CalendarDate | null): void {
  for (const y of Object.keys(was)) if (!(y in years)) db.delete(t.celebrationDate).where(and(eq(t.celebrationDate.celebrationId, id), eq(t.celebrationDate.year, Number(y)))).run();
  for (const [y, date] of Object.entries(years)) {
    if (was[Number(y)] === date) continue;
    const from = calendar?.date === date
      ? { source: 'calendar' as const, fetchedAt: calendar.fetchedAt, country: calendar.country } : { source: 'host' as const, fetchedAt: null, country: null };
    db.insert(t.celebrationDate).values({ celebrationId: id, year: Number(y), date, ...from })
      .onConflictDoUpdate({ target: [t.celebrationDate.celebrationId, t.celebrationDate.year], set: { date, ...from } }).run();
  }
}

/**
 * Its own day changed: the day chosen or asked for no longer stands (days.ts). `year`: only that year's (a movable
 * one given another date for one year, slice 6.2a).
 */
export function clearDays(db: Db, id: string, year?: number): void {
  if (year === undefined) {
    db.delete(t.dayPlan).where(eq(t.dayPlan.celebrationId, id)).run();
    db.update(t.celebration).set({ movedFor: null, movedTo: null }).where(eq(t.celebration.id, id)).run();
    return;
  }
  db.delete(t.dayPlan).where(and(eq(t.dayPlan.celebrationId, id), sql`substr(${t.dayPlan.forDate}, 1, 4) = ${String(year)}`)).run();
  db.update(t.celebration).set({ movedFor: null, movedTo: null }).where(and(eq(t.celebration.id, id), sql`substr(${t.celebration.movedFor}, 1, 4) = ${String(year)}`)).run();
}

export function editCelebration(db: Db, me: Person, id: string, patch: CelebrationPatch, houseZone: string): Celebration {
  const c = mustGetCelebration(db, id);
  if (!canChange(me, c)) throw new Refused(403, 'celebration_change_not_yours');
  checkReplaces(c, patch);
  const was = rolesOf(db, id);
  const people = patch.people ? checkPeople(db, me, patch.people, [...was.keys()]) : patch.joins ? [...was.keys()] : null;
  const joins = people ? checkJoins(people, patch.joins, was) : null;
  const days = datedAfter(c, patch, today(houseZone));
  const which = changedDays(c, patch, today(houseZone));
  db.transaction((tx) => {
    tx.update(t.celebration).set({
      name: patch.name?.trim() ?? c.name,
      date: days.date,
      place: patch.place === undefined ? c.place : patch.place?.trim() || null,
      poster: patch.poster ?? c.poster,
      recurrence: patch.recurrence ?? c.recurrence,
      // A slot time already chosen keeps its wall-clock time in the new zone (it is "18:00 there", days.ts).
      timeZone: patch.timeZone === undefined ? c.timeZone : ownZone(patch.timeZone, houseZone),
      festival: days.festival,
      // Made movable or a one-off, it is not asked again to let its date move (slice 6.2b).
      festivalOffer: (patch.recurrence ?? c.recurrence) === c.recurrence ? c.festivalOffer : null,
    }).where(eq(t.celebration.id, id)).run();
    writeYears(tx as unknown as Db, id, c.years, days.years, days.calendar);

    if (which === 'all') clearDays(tx as unknown as Db, id);
    else if (which !== 'none') for (const year of which) clearDays(tx as unknown as Db, id, year);
    if (people && joins) {
      tx.delete(t.celebrationPerson).where(eq(t.celebrationPerson.celebrationId, id)).run();
      for (const p of people) tx.insert(t.celebrationPerson).values({ celebrationId: id, personId: p, role: joins.has(p) ? 'joins' : 'celebrated' }).run();
      // Someone no longer in it, or who now joins in (slice 6.1), keeps their wishes for it, now for any time (ADR 0007:
      // moving keeps everything else): only the celebrated have a list for it.
      tx.update(t.wish).set({ celebrationId: null }).where(and(eq(t.wish.celebrationId, id), notInArray(t.wish.personId, people.filter((p) => !joins.has(p))))).run();
    }
  });
  return getCelebration(db, id)!;
}

/**
 * "Keep it on this date" (slice 6.2b): the host (or an admin) answers the offer to let a yearly one's date move, which
 * is not made again. Nothing changes for one not asked (an older page's tap, or asked and answered already).
 */
export function keepDate(db: Db, me: Person, id: string): void {
  const c = mustGetCelebration(db, id);
  if (!canChange(me, c)) throw new Refused(403, 'celebration_change_not_yours');
  db.update(t.celebration).set({ festivalOffer: 'kept' }).where(and(eq(t.celebration.id, id), eq(t.celebration.festivalOffer, 'asked'))).run();
}

/** Its wishes stay, for any time (the foreign key sets them free). */
export function removeCelebration(db: Db, me: Person, id: string): void {
  const c = mustGetCelebration(db, id);
  if (!canChange(me, c)) throw new Refused(403, 'celebration_remove_not_yours');
  db.delete(t.celebration).where(eq(t.celebration.id, id)).run();
}

/**
 * ADR 0007: once a one-off celebration's day has passed, its wishes are for any time, given or not (the wish's row
 * never depends on its gifts, ADR 0003); `was_for` remembers that day's celebration, so a late gift still counts for it
 * (gifts/gifts.ts). Yearly ones roll on to their next date and keep theirs. `today` is the household's day. Returns
 * whether any wish moved.
 */
export function settlePastCelebrations(db: Db, today: string): boolean {
  const past = db.select({ id: t.celebration.id }).from(t.celebration).where(and(eq(t.celebration.recurrence, 'none'), lt(t.celebration.date, today))).all().map((c) => c.id);
  return past.length > 0 && db.update(t.wish).set({ wasFor: sql`${t.wish.celebrationId}`, celebrationId: null }).where(inArray(t.wish.celebrationId, past)).run().changes > 0;
}
