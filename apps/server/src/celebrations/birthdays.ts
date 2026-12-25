// Birthdays (ADR 0007): a person's birthday is a yearly celebration marked as theirs (`birthday_of`), and nothing else
// is stored, so the two cannot disagree. It is a day, YYYY-MM-DD, or MM-DD when they would rather not say the year; the
// year gives the age they turn, and is kept on that celebration (`birth_year`), so it goes when the birthday does.
import { and, eq, ne } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { household, keeps, managersOf, mustGetPerson, type Person } from '../household/people';
import { celebrationsOfPerson, getCelebration, peopleOf, type Celebration } from './celebrations';
import { isDate } from './dates';

/** YYYY-MM-DD, or MM-DD: a day some year has (29 February too). Whether it has come yet is setBirthday's to say. */
export const isBirthday = (v: unknown): v is string => typeof v === 'string' && isDate(v.length === 5 ? `2000-${v}` : v);

/** The day a yearly celebration comes back on, MM-DD. */
export const dayOfYear = (c: Pick<Celebration, 'date'>) => c.date.slice(5);

/** The year they were born, if it is known and had that day (its celebration may have been moved to 29 February since). */
const bornIn = (c: Celebration): number | null => (c.birthdayOf && c.birthYear && isDate(`${c.birthYear}-${dayOfYear(c)}`) ? c.birthYear : null);

/** Every birthday that is set: person to YYYY-MM-DD, or MM-DD without a year. */
export function birthdays(db: Db): Map<string, string> {
  return new Map(db.select().from(t.celebration).all().filter((c) => c.birthdayOf).map((c) => [c.birthdayOf!, [bornIn(c), dayOfYear(c)].filter(Boolean).join('-')]));
}

/** The age they turn on that day, or null without a year (or on the day they were born). */
export function turns(c: Celebration, on: string): number | null {
  const y = bornIn(c);
  const age = y ? Number(on.slice(0, 4)) - y : 0;
  return age > 0 ? age : null;
}

export function birthdayOf(db: Db, personId: string): Celebration | undefined {
  return db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, personId)).get();
}

/** The person, a kid's managers, and any admin (they set the household up). */
export const maySetBirthday = (db: Db, me: Pick<Person, 'id' | 'role'>, p: Pick<Person, 'id' | 'role'>) => me.role === 'admin' || keeps(db, me, p);

/** "Robin’s birthday", in the 60 characters a celebration's name has. */
export const birthdayName = (name: string) => `${[...name].slice(0, 40).join('').trim()}’s birthday`;

/** The last time that day came, on or before today: the celebration's first date, so its next return is the next one. */
function lastTime(day: string, today: string): string {
  let y = Number(today.slice(0, 4));
  while (!isDate(`${y}-${day}`) || `${y}-${day}` > today) y--;
  return `${y}-${day}`;
}

/**
 * A birthday celebration someone made by hand before: yearly, called a birthday, without a draw, and named after this
 * person and nobody else here (or "My birthday" that they host), or theirs alone on that very day. It becomes their
 * birthday instead of standing beside a second one.
 */
function madeByHand(db: Db, p: Person, day: string): Celebration | undefined {
  const words = (s: string) => ` ${s.toLowerCase().replace(/[’']s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const others = household(db).filter((o) => o.id !== p.id).map((o) => words(o.name)).filter((n) => n !== words(p.name));
  const theirs = (c: Celebration) => (words(c.name).includes(words(p.name)) && !others.some((n) => words(c.name).includes(n)))
    || (c.hostId === p.id && /^\s*my birthday/i.test(c.name));
  const alone = (c: Celebration) => peopleOf(db, c.id).length === 1;
  const found = celebrationsOfPerson(db, p.id).filter((c) => !c.birthdayOf && c.recurrence === 'yearly' && /birthday/i.test(c.name) && !hasDraw(db, c.id));
  return found.find((c) => alone(c) && dayOfYear(c) === day) ?? found.find((c) => alone(c) && theirs(c)) ?? found.find(theirs);
}

/** A birthday is for one person's gifts: anyone else in it leaves, and keeps their wishes for it, now for any time. */
function onlyTheirs(db: Db, c: Celebration, personId: string): void {
  db.delete(t.celebrationPerson).where(and(eq(t.celebrationPerson.celebrationId, c.id), ne(t.celebrationPerson.personId, personId))).run();
  db.update(t.wish).set({ celebrationId: null }).where(and(eq(t.wish.celebrationId, c.id), ne(t.wish.personId, personId))).run();
}

/** The celebration a new birthday would be: theirs already, or one made by hand. */
export const birthdayCelebration = (db: Db, p: Person, day: string) => birthdayOf(db, p.id) ?? madeByHand(db, p, day);

/** Sets a birthday: its celebration is made, or moved to that day. Everything else about it stays as it is. */
export function setBirthday(db: Db, me: Person, personId: string, birthday: string, today: string): void {
  const day = birthday.slice(-5);
  const birthYear = birthday.length === 10 ? Number(birthday.slice(0, 4)) : null;
  if (birthYear && birthday > today) throw new Refused(400, 'birthday: a day that has come');
  const p = mustGetPerson(db, personId);
  const c = birthdayCelebration(db, p, day);
  if (c) {
    if (!c.birthdayOf) onlyTheirs(db, c, p.id);
    db.update(t.celebration).set({ birthdayOf: p.id, birthYear, ...(dayOfYear(c) === day ? {} : { date: lastTime(day, today) }) }).where(eq(t.celebration.id, c.id)).run();
    return;
  }
  // Grown-ups host their own; a kid's is hosted by whoever set it, or a parent when the kid did.
  const host = p.role !== 'kid' ? p.id : me.role !== 'kid' ? me.id : managersOf(db, p.id)[0] ?? null;
  const id = ulid();
  db.transaction((tx) => {
    tx.insert(t.celebration).values({ id, name: birthdayName(p.name), date: lastTime(day, today), place: null, poster: 'berry', recurrence: 'yearly', hostId: host, birthdayOf: p.id, birthYear, createdAt: new Date().toISOString() }).run();
    tx.insert(t.celebrationPerson).values({ celebrationId: id, personId: p.id }).run();
  });
}

/** Clears a birthday: its celebration goes, its wishes stay for any time. One names were drawn for is not this small a step. */
export function clearBirthday(db: Db, personId: string): void {
  const c = birthdayOf(db, personId);
  if (!c) return;
  if (hasDraw(db, c.id)) throw new Refused(409, 'their birthday has a draw: remove it on its own page');
  db.delete(t.celebration).where(eq(t.celebration.id, c.id)).run();
}

const hasDraw = (db: Db, celebrationId: string) => Boolean(db.select({ id: t.draw.id }).from(t.draw).where(eq(t.draw.celebrationId, celebrationId)).get());

/** Someone's new name: their birthday follows it, unless it was given a name of its own. */
export function renameBirthday(db: Db, personId: string, was: string, name: string): void {
  const c = birthdayOf(db, personId);
  if (c && c.name === birthdayName(was)) db.update(t.celebration).set({ name: birthdayName(name) }).where(eq(t.celebration.id, c.id)).run();
}

/** Before someone leaves the household: a birthday that was theirs alone goes with them (one with others or a draw stays). */
export function dropBirthday(db: Db, personId: string): void {
  const c = birthdayOf(db, personId);
  if (c && peopleOf(db, c.id).every((id) => id === personId) && !hasDraw(db, c.id)) db.delete(t.celebration).where(eq(t.celebration.id, c.id)).run();
}

/** A change to a celebration that is someone's birthday: it stays yearly, and nobody else joins it (their own wishes would). */
export function checkBirthdayStays(db: Db, id: string, patch: { recurrence?: string; people?: string[] }): void {
  const of = getCelebration(db, id)?.birthdayOf;
  if (!of) return;
  const now = peopleOf(db, id);
  if (patch.recurrence === 'none' || (patch.people && (!patch.people.includes(of) || patch.people.some((p) => !now.includes(p))))) throw new Refused(409, 'it is their birthday: it stays every year, and theirs alone');
}
