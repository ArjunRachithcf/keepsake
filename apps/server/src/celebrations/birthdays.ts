// Birthdays (ADR 0007): a person's birthday is a yearly celebration marked as theirs (`birthday_of`), and nothing else
// is stored, so the two cannot disagree. Everyone has one and sets their own (the app asks before anything else). The
// year is optional (slice 4.3, ADR 0018): YYYY-MM-DD, whose year gives the age they turn (`birth_year`), or MM-DD without
// one. Who reads the year is view.ts's to say (`readsAge`): the person and whoever keeps them always, others while the
// person shows their age (`person.show_age`, on by default).
import { and, eq, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { ulid } from 'ulid';
import { LANGUAGES, type Language } from '@keepsake/contracts';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { goesBy, household, isKeptOrKid, keepsFor, managersOf, mustGetPerson, type Person } from '../household/people';
import { canChange, celebrationsOfPerson, clearDays, getCelebration, joinersOf, mustGetCelebration, peopleOf, withYears, withYearsOf, type Celebration } from './celebrations';
import { isDate } from './dates';
import { birthdayName } from '../words';

/**
 * YYYY-MM-DD, a day that year has; or MM-DD without the year (slice 4.3), a day some year has (29 February too). Whether
 * a whole date has come yet is setBirthday's to say.
 */
export const isBirthday = (v: unknown): v is string => typeof v === 'string' && (isDate(v) || (/^\d{2}-\d{2}$/.test(v) && isDate(`2000-${v}`)));

/** A birthday without its year, MM-DD: what a reader who may not read someone's age gets (view.ts `readsAge`). */
export const withoutYear = (birthday: string) => birthday.slice(-5);

/** The day a yearly celebration comes back on, MM-DD. */
export const dayOfYear = (c: Pick<Celebration, 'date'>) => c.date.slice(5);

/** The year they were born, if it is known and had that day (its celebration may have been moved to 29 February since). */
const bornIn = (c: Celebration): number | null => (c.birthdayOf && c.birthYear && isDate(`${c.birthYear}-${dayOfYear(c)}`) ? c.birthYear : null);

/** Every birthday that is set: person to YYYY-MM-DD, or MM-DD without a year. */
export function birthdays(db: Db): Map<string, string> {
  return new Map(withYears(db, db.select().from(t.celebration).all().filter((c) => c.birthdayOf)).map((c) => [c.birthdayOf!, [bornIn(c), dayOfYear(c)].filter(Boolean).join('-')]));
}

/** One person's birthday as `birthdays` gives it (YYYY-MM-DD or MM-DD), or null while none is set. */
export function birthdateOf(db: Db, personId: string): string | null {
  const c = withYearsOf(db, db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, personId)).get());
  return c ? [bornIn(c), dayOfYear(c)].filter(Boolean).join('-') : null;
}

/** The age they turn on that day, or null without a year (or on the day they were born). */
export function turns(c: Celebration, on: string): number | null {
  const y = bornIn(c);
  const age = y ? Number(on.slice(0, 4)) - y : 0;
  return age > 0 ? age : null;
}

export function birthdayOf(db: Db, personId: string): Celebration | undefined {
  return withYearsOf(db, db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, personId)).get());
}

/**
 * The person; and for a kid, the kid's parents (the admins when none is set) too, signed in or not, so a parent can
 * correct a kid's birthdate (slice 1.13, ADR 0018); for a kept person, their keepers (slice 4.5). A grown-up's is
 * theirs alone.
 */
export const maySetBirthday = (db: Db, me: Pick<Person, 'id' | 'role'>, p: Pick<Person, 'id' | 'role' | 'kept'>) =>
  me.id === p.id || keepsFor(db, me, p);


/**
 * The last time that day came, on or before today: the celebration's first date, so its next return is the next one.
 * It depends on the day, the month and today alone, never on a year someone was born (view.ts `hidesYear`).
 */
export function lastTime(day: string, today: string): string {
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

/**
 * A birthday is for one person's gifts: anyone else in it leaves, and keeps their wishes for it, now for any time; its
 * person is celebrated on it (slice 6.1), whatever they were on the one made by hand.
 */
function onlyTheirs(db: Db, c: Celebration, personId: string): void {
  db.delete(t.celebrationPerson).where(and(eq(t.celebrationPerson.celebrationId, c.id), ne(t.celebrationPerson.personId, personId))).run();
  db.update(t.celebrationPerson).set({ role: 'celebrated' }).where(and(eq(t.celebrationPerson.celebrationId, c.id), eq(t.celebrationPerson.personId, personId))).run();
  db.update(t.wish).set({ celebrationId: null }).where(and(eq(t.wish.celebrationId, c.id), ne(t.wish.personId, personId))).run();
}

/** The celebration a new birthday would be: theirs already, or one made by hand. */
export const birthdayCelebration = (db: Db, p: Person, day: string) => birthdayOf(db, p.id) ?? madeByHand(db, p, day);

/**
 * Sets a birthday: its celebration is made, or moved to that day. Everything else about it stays as it is. MM-DD sets it
 * without a year (slice 4.3): one known before is dropped, so nobody turns an age any more.
 */
export function setBirthday(db: Db, me: Person, personId: string, birthday: string, today: string): void {
  const day = withoutYear(birthday);
  const birthYear = birthday.length === 10 ? Number(birthday.slice(0, 4)) : null;
  if (birthYear !== null && birthday > today) throw new Refused(400, 'birthday_has_come');
  const p = mustGetPerson(db, personId);
  const c = birthdayCelebration(db, p, day);
  if (c) {
    if (!c.birthdayOf) onlyTheirs(db, c, p.id);
    else if (dayOfYear(c) !== day) splitBirthday(db, c); // another day: no longer a shared one
    if (dayOfYear(c) !== day) { clearDays(db, c.id); clearAsks(db, c.id); }
    db.update(t.celebration).set({ birthdayOf: p.id, birthYear, ...(dayOfYear(c) === day ? {} : { date: lastTime(day, today) }) }).where(eq(t.celebration.id, c.id)).run();
    return;
  }
  // Grown-ups host their own; a kid's (or a kept person's) is hosted by whoever set it, or a parent when the kid did.
  const host = !isKeptOrKid(p) ? p.id : me.role !== 'kid' ? me.id : managersOf(db, p.id)[0] ?? null;
  const id = ulid();
  db.transaction((tx) => {
    tx.insert(t.celebration).values({ id, name: birthdayName('en', [p.name]), date: lastTime(day, today), place: null, poster: 'berry', recurrence: 'yearly', hostId: host, birthdayOf: p.id, birthYear, createdAt: new Date().toISOString() }).run();
    tx.insert(t.celebrationPerson).values({ celebrationId: id, personId: p.id }).run();
  });
}

/** A birthday is not removed: everyone has one. It goes when the person leaves. */
export function checkBirthdayKept(db: Db, id: string): void {
  if (getCelebration(db, id)?.birthdayOf) throw new Refused(409, 'birthday_not_removed');
}

const hasDraw = (db: Db, celebrationId: string) => Boolean(db.select({ id: t.draw.id }).from(t.draw).where(eq(t.draw.celebrationId, celebrationId)).get());

/*
 * Shared birthdays: two people born on the same day have a birthday each, and may make them one celebration. Each keeps
 * their own row (their birthdate is only there); the merged one points at the other (`merged_into`), is not shown, and
 * its person and wishes are in the other meanwhile. So it is undone at any time, and by itself when a day changes.
 * It takes a yes from both (2026-12-25): one asks (`birthday_ask`), the other says yes. Only the people themselves, and
 * for a kid a parent; no admin decides it for them. Whoever speaks for both does it at once. In one that is shared
 * already, the yes of anyone in it counts, as any of them may split it.
 */
const mergedIn = (db: Db, id: string) => withYears(db, db.select().from(t.celebration).where(eq(t.celebration.mergedInto, id)).all());
/** The birthdays a celebration is: its own, and any merged into it. */
export const birthdaysIn = (db: Db, c: Celebration): Celebration[] => (c.birthdayOf ? [c, ...mergedIn(db, c.id)] : []);
/** The celebration a birthday is shown as. */
export const shownAs = (db: Db, id: string): string => db.select({ into: t.celebration.mergedInto }).from(t.celebration).where(eq(t.celebration.id, id)).get()?.into ?? id;

/** Whose birthday it is, by name (`was`: a person's name before it changed). */
const namesIn = (db: Db, c: Celebration, was?: { id: string; name: string }) =>
  birthdaysIn(db, c).map((b) => (was?.id === b.birthdayOf ? was.name : mustGetPerson(db, b.birthdayOf!).name));
/**
 * "Robin and Sam’s birthday": the name Keepsake gives it, as stored. The stored name is English and only marks that
 * Keepsake names it (until `name_auto`, slice 6.2a): it is read in the reader's language (`shownName`), never as stored.
 */
const givenName = (db: Db, c: Celebration, was?: { id: string; name: string }): string => birthdayName('en', namesIn(db, c, was));

/** Whose birthday a celebration is, by name, while Keepsake names it; null when it is no birthday or has a name of its own. */
export function autoNamed(db: Db, c: Celebration): string[] | null {
  if (!c.birthdayOf) return null;
  const names = namesIn(db, c);
  return c.name === birthdayName('en', names) ? names : null;
}
/** A celebration's name as a reader of this language reads it: a birthday Keepsake names in their language (ADR 0015). */
export function shownName(db: Db, c: Celebration, lang: Language): string {
  return naming(db, c, lang).name;
}
/**
 * Whose birthday it is, by the names they go by (slice 4.7): a display name where one was chosen. The stored name keeps
 * their own names (`autoNamed` compares with it), so choosing or dropping a display name renames nothing in the database.
 */
const goByIn = (db: Db, c: Celebration): string[] => birthdaysIn(db, c).map((b) => goesBy(mustGetPerson(db, b.birthdayOf!)));
/** shownName, and whether Keepsake names it, from one look at the birthdays. */
export function naming(db: Db, c: Celebration, lang: Language): { name: string; autoName: boolean } {
  const names = autoNamed(db, c);
  return names ? { name: birthdayName(lang, goByIn(db, c)), autoName: true } : { name: c.name, autoName: false };
}
/**
 * Whether a name sent for a birthday is the one Keepsake gives it, in any of the languages: a form that sends back the
 * name it was shown ("L’anniversaire de Robin") leaves it named by Keepsake, so it follows names and languages still.
 * `seen`: the people the sender sees (ADR 0018). Two birthdays made one before circles parted them are shown to each
 * with only the people of it they see (view.ts `namingOf`), and that name sent back is the one Keepsake gives it too.
 */
export function isGivenName(db: Db, id: string, name: string, seen?: ReadonlySet<string>, called?: ReadonlyMap<string, string>): boolean {
  const c = getCelebration(db, id);
  const own = c && autoNamed(db, c);
  if (!c || !own) return false;
  const whose = birthdaysIn(db, c).map((b) => b.birthdayOf!);
  // Their own names, the names they go by (slice 4.7), and what the sender calls them (`called`, their nicknames): any
  // of these is how a form may have shown it.
  const goBy = goByIn(db, c);
  const calledBy = whose.map((p, i) => called?.get(p) ?? goBy[i]!);
  const given = [own, goBy, calledBy].flatMap((names) => {
    const shown = seen ? names.filter((_, i) => seen.has(whose[i]!)) : names;
    return shown.length && shown.length < names.length ? [names, shown] : [names];
  });
  return LANGUAGES.some((l) => given.some((ns) => birthdayName(l, ns) === name.trim()));
}
/** Runs `f`, and lets the name follow what changed unless it was given one of its own. */
function named(db: Db, c: Celebration, f: () => void, was?: { id: string; name: string }): void {
  const own = c.name !== givenName(db, c, was);
  f();
  if (!own) db.update(t.celebration).set({ name: givenName(db, c) }).where(eq(t.celebration.id, c.id)).run();
}
/** A person and their wishes for it, from one birthday to another, where it is theirs: they are celebrated on it (slice 6.1). */
function carry(db: Db, personId: string, from: string, to: string): void {
  db.delete(t.celebrationPerson).where(and(eq(t.celebrationPerson.celebrationId, from), eq(t.celebrationPerson.personId, personId))).run();
  db.insert(t.celebrationPerson).values({ celebrationId: to, personId, role: 'celebrated' })
    .onConflictDoUpdate({ target: [t.celebrationPerson.celebrationId, t.celebrationPerson.personId], set: { role: 'celebrated' } }).run();
  db.update(t.wish).set({ celebrationId: to }).where(and(eq(t.wish.celebrationId, from), eq(t.wish.personId, personId))).run();
}

/** Whether someone's yes counts for a birthday: a grown-up's own (or one they share), or a kid's or kept person's they keep. */
const speaksFor = (db: Db, me: Person, c: Celebration) => me.role !== 'kid'
  && birthdaysIn(db, c).some((b) => b.birthdayOf === me.id || keepsFor(db, me, mustGetPerson(db, b.birthdayOf!)));
/** Whoever's yes counts for a birthday. */
export const askedFor = (db: Db, c: Celebration): string[] => household(db).filter((p) => speaksFor(db, p, c)).map((p) => p.id);

/** Two birthdays on one day, as someone who speaks for one sees them: theirs, the other, and who asked whom so far. */
export interface SameDay { mine: Celebration; other: Celebration; ask: 'none' | 'sent' | 'received'; both: boolean }
const asked = (db: Db, from: string, to: string) => Boolean(db.select().from(t.birthdayAsk).where(and(eq(t.birthdayAsk.fromId, from), eq(t.birthdayAsk.toId, to))).get());
/** Every ask from or to a birthday goes: its day changed, or it is with others now. */
const clearAsks = (db: Db, id: string) => db.delete(t.birthdayAsk).where(or(eq(t.birthdayAsk.fromId, id), eq(t.birthdayAsk.toId, id))).run();

/** The birthdays on the same day that could be one with it, for someone who speaks for either. */
export function sameDay(db: Db, me: Person, c: Celebration): SameDay[] {
  const here = speaksFor(db, me, c);
  return onSameDay(db, c).flatMap((o): SameDay[] => {
    const there = speaksFor(db, me, o);
    if (!here && !there) return [];
    const [mine, other] = here ? [c, o] : [o, c];
    return [{ mine, other, both: here && there, ask: asked(db, mine.id, other.id) ? 'sent' : asked(db, other.id, mine.id) ? 'received' : 'none' }];
  });
}
/** Asks waiting for someone's yes, for their own birthday and their kids'. */
export const asksFor = (db: Db, me: Person): SameDay[] => db.select().from(t.birthdayAsk).all().flatMap((a) => {
  const c = getCelebration(db, a.toId);
  return c && speaksFor(db, me, c) ? sameDay(db, me, c).filter((s) => s.mine.id === c.id && s.other.id === a.fromId && s.ask === 'received' && !s.both) : [];
});
function onSameDay(db: Db, c: Celebration): Celebration[] {
  if (!c.birthdayOf || c.mergedInto || hasDraw(db, c.id)) return [];
  return withYears(db, db.select().from(t.celebration).where(and(isNotNull(t.celebration.birthdayOf), isNull(t.celebration.mergedInto), ne(t.celebration.id, c.id))).all())
    .filter((o) => dayOfYear(o) === dayOfYear(c) && !hasDraw(db, o.id));
}
/** Anyone whose birthday it is (a kid's parent), whoever hosts it; and whoever may change either. */
const splits = (db: Db, me: Person, c: Celebration) => speaksFor(db, me, c) || birthdaysIn(db, c).some((b) => canChange(me, b));
export const maySplit = (db: Db, me: Person, c: Celebration) => birthdaysIn(db, c).length > 1 && splits(db, me, c);

/** What someone who speaks for either has between two birthdays; refuses everyone else, and other days. */
function between(db: Db, me: Person, id: string, withId: string): SameDay {
  const c = mustGetCelebration(db, id);
  const o = mustGetCelebration(db, withId);
  if (!speaksFor(db, me, c) && !speaksFor(db, me, o)) throw new Refused(403, 'merge_theirs');
  const s = c.id === o.id ? undefined : sameDay(db, me, c).find((x) => x.mine.id === o.id || x.other.id === o.id);
  if (!s) throw new Refused(409, 'merge_same_day');
  return s;
}

/**
 * One celebration for two birthdays: asked for, or, when the other side asked already, agreed to. Returns what became of
 * it and who is told, if anyone.
 */
export function togetherBirthdays(db: Db, me: Person, id: string, withId: string, today: string): { kind: 'birthday_asked' | 'birthday_joined'; id: string; people: string[] } | null {
  const s = between(db, me, id, withId);
  if (s.both) { merge(db, s.mine, s.other); return null; }
  if (s.ask === 'received') {
    const people = askedFor(db, s.other);
    merge(db, s.other, s.mine);
    return { kind: 'birthday_joined', id: s.other.id, people };
  }
  if (s.ask === 'sent') return null;
  db.insert(t.birthdayAsk).values({ fromId: s.mine.id, toId: s.other.id, askedOn: today }).run();
  return { kind: 'birthday_asked', id: s.mine.id, people: askedFor(db, s.other) };
}
/** Taken back by whoever asked, or "Not this time": the ask is gone, and nobody is told. */
export function dropBirthdayAsk(db: Db, me: Person, id: string, withId: string): void {
  const { mine, other } = between(db, me, id, withId);
  for (const [from, to] of [[mine.id, other.id], [other.id, mine.id]] as const) db.delete(t.birthdayAsk).where(and(eq(t.birthdayAsk.fromId, from), eq(t.birthdayAsk.toId, to))).run();
}

/** Two birthdays on the same day as one celebration: `o` goes into `c`. */
function merge(db: Db, c: Celebration, o: Celebration): void {
  db.transaction((x) => {
    const tx = x as unknown as Db;
    for (const x of [c, o]) { clearDays(tx, x.id); clearAsks(tx, x.id); } // chosen for one of them, not for both
    named(tx, c, () => {
      for (const b of birthdaysIn(tx, o)) {
        carry(tx, b.birthdayOf!, o.id, c.id);
        tx.update(t.celebration).set({ mergedInto: c.id }).where(eq(t.celebration.id, b.id)).run();
      }
    });
  });
}

/** Each their own again. */
export function splitBirthdays(db: Db, me: Person, id: string): void {
  const c = mustGetCelebration(db, id);
  if (!splits(db, me, c)) throw new Refused(403, 'celebration_change_not_yours');
  splitBirthday(db, c);
}

/** One merged into another leaves it; one others are merged into lets them go. Alone already: nothing. */
function splitBirthday(db: Db, b: Celebration): void {
  const c = b.mergedInto ? getCelebration(db, b.mergedInto) : b;
  if (!c) return;
  clearAsks(db, c.id); // asked of all of them together
  db.transaction((x) => {
    const tx = x as unknown as Db;
    named(tx, c, () => {
      for (const m of b.mergedInto ? [b] : mergedIn(tx, b.id)) {
        carry(tx, m.birthdayOf!, c.id, m.id);
        tx.update(t.celebration).set({ mergedInto: null }).where(eq(t.celebration.id, m.id)).run();
      }
    });
  });
}

/** Someone's new name (theirs already): their birthday follows it, and the one it is part of. */
export function renameBirthday(db: Db, personId: string, was: string): void {
  const b = birthdayOf(db, personId);
  if (!b) return;
  const before = { id: personId, name: was };
  named(db, b, () => undefined, before);
  const c = b.mergedInto ? getCelebration(db, b.mergedInto) : undefined;
  if (c) named(db, c, () => undefined, before);
}

/** Before someone leaves the household: a birthday that was theirs alone goes with them (one with others or a draw stays). */
export function dropBirthday(db: Db, personId: string): void {
  const b = birthdayOf(db, personId);
  if (!b) return;
  splitBirthday(db, b);
  if (peopleOf(db, b.id).every((id) => id === personId) && !hasDraw(db, b.id)) db.delete(t.celebration).where(eq(t.celebration.id, b.id)).run();
}

/**
 * A change to a celebration that is someone's birthday: it stays yearly, nobody else joins it (their own wishes would),
 * and its day is their birthdate, which its host or an admin does not change here.
 */
export function checkBirthdayStays(db: Db, id: string, patch: { date?: string; recurrence?: string; people?: string[]; joins?: string[] }): void {
  const c = getCelebration(db, id);
  const of = c?.birthdayOf;
  if (!of) return;
  if (patch.date && patch.date.slice(5) !== dayOfYear(c)) throw new Refused(409, 'birthday_day_theirs');
  const now = peopleOf(db, id);
  if ((patch.recurrence !== undefined && patch.recurrence !== 'yearly') || (patch.people && (birthdaysIn(db, c).some((b) => !patch.people!.includes(b.birthdayOf!)) || patch.people.some((p) => !now.includes(p))))) throw new Refused(409, 'birthday_stays');
  // Whose birthday it is is celebrated, anyone else on it joins in (slice 6.1): nobody changes that by hand.
  const joining = new Set(joinersOf(db, id));
  const sent = new Set(patch.joins);
  if (patch.joins && (sent.size !== joining.size || [...sent].some((p) => !joining.has(p)))) throw new Refused(409, 'birthday_stays');
}
