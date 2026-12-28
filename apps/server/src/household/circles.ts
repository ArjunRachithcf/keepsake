// Circles (ADR 0018, Model R; slice 4.1a): named groups of the family that decide who sees whom. One rule: you see a
// person if it is you, you are an admin, you share a circle with them, or you keep them (`sees`). Two narrower grants
// sit beside it and are not `sees`: co-celebrants of one celebration that is not a birthday see that celebration's
// wishes of each other in its window (`coCelebrant`), and a giver keeps seeing the wish they promised (wishes.ts
// `giverSees`). A home also says where its people live and where parcels go (`homeOf`, `parcelFor`).
//
// Slice 4.1a added this module; 4.1b puts `sees` behind the view layer (view.ts `people()`, `mustSee`, through
// `seenBy`; a receiver the giver does not see reads as someone who left), wishes.ts `canSee` (with `coCelebrant` given
// the day), asking, ideas and reminders (data.ts `about`), and keeps whom a form could not show (`keepUnseen`); 4.1c
// behind who joins a celebration or a draw, who is drawn together (`seeEachOther`), the calendar feed, the morning's
// reminders, member and guest names, the import's buyers, share links and a child's parents, with the circles API
// (routes/circles.ts; `circlesSeenBy`, `parcelsFor`). With everyone in the one circle the migration made, every answer
// is what it was, with the circles added (test/circles.contract.test.ts).
import { and, eq, inArray, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { ulid } from 'ulid';
import { LANGUAGES, type Language } from '@keepsake/contracts';
import type { Celebration } from '../celebrations/celebrations';
import { addDays, daysBetween, occurrence } from '../celebrations/dates';
import type { Db } from '../db/open';
import { asDb } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { WORDS } from '../words';
import { keeps, type Person } from './people';

export type Circle = typeof t.circle.$inferSelect;
export type CircleKind = t.CircleKind;
export interface Member { personId: string; steward: boolean }
type Viewer = Pick<Person, 'id' | 'role'>;

// --- Reading ---------------------------------------------------------------------------------------------------------

/**
 * The circles a viewer may read (slice 4.1c): every one for an admin, who makes and changes them; anyone else the ones
 * they are in, whose people they all see. Never a circle's parcel note (`parcelsFor` says who reads one).
 */
export function circlesSeenBy(db: Db, viewer: Viewer): Circle[] {
  return viewer.role === 'admin' ? allCircles(db) : circlesOf(db, viewer.id);
}

/** Every circle: homes first, then by name (the circle holding everyone, unnamed, first of the kin). */
export function allCircles(db: Db): Circle[] {
  return db.select().from(t.circle).all().sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'home' ? -1 : 1) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function getCircle(db: Db, id: string): Circle | undefined {
  return db.select().from(t.circle).where(eq(t.circle.id, id)).get();
}

export function mustGetCircle(db: Db, id: string): Circle {
  const c = getCircle(db, id);
  if (!c) throw new Refused(404, 'no_such_circle');
  return c;
}

/** A circle's name in the reader's language: its own, or "Family" for the one the migration made, until it is named. */
export const circleName = (c: Pick<Circle, 'name'>, lang: Language): string => c.name || WORDS[lang].family;

/** The circles a person is in. */
export function circlesOf(db: Db, personId: string): Circle[] {
  const ids = new Set(db.select({ id: t.circleMember.circleId }).from(t.circleMember).where(eq(t.circleMember.personId, personId)).all().map((r) => r.id));
  return allCircles(db).filter((c) => ids.has(c.id));
}

/** Who is in a circle, and who keeps it, in a fixed order. */
export function membersOf(db: Db, circleId: string): Member[] {
  return db.select().from(t.circleMember).where(eq(t.circleMember.circleId, circleId)).all()
    .map((m) => ({ personId: m.personId, steward: m.steward === 1 }))
    .sort((a, b) => a.personId.localeCompare(b.personId));
}

// Second and third copies of circle_member, to join it with itself. Queries go through drizzle, never `db.$client`:
// these functions are also called with a transaction (`asDb(tx)`), which has no `$client`.
const other = alias(t.circleMember, 'other');
const ofHome = alias(t.circleMember, 'of_home');

/** Whether two people are in one circle together (someone is in every circle they are in with themselves). */
export function shareACircle(db: Db, a: string, b: string): boolean {
  return Boolean(db.select({ id: other.personId }).from(t.circleMember).innerJoin(other, eq(other.circleId, t.circleMember.circleId))
    .where(and(eq(t.circleMember.personId, a), eq(other.personId, b))).limit(1).get());
}

/** Whether a person is in a circle. */
export const inCircle = (db: Db, personId: string, circleId: string): boolean =>
  Boolean(db.select({ id: t.circleMember.personId }).from(t.circleMember)
    .where(and(eq(t.circleMember.circleId, circleId), eq(t.circleMember.personId, personId))).get());

/** Whether `me` keeps a circle's members: a grown-up marked as its steward. */
export function stewards(db: Db, me: Viewer, circleId: string): boolean {
  if (me.role === 'kid') return false;
  return Boolean(db.select().from(t.circleMember)
    .where(and(eq(t.circleMember.circleId, circleId), eq(t.circleMember.personId, me.id), eq(t.circleMember.steward, 1))).get());
}

// --- Who sees whom ---------------------------------------------------------------------------------------------------

/**
 * The one rule (ADR 0018): `viewer` sees `p` when it is the same person, the viewer is an admin, they share a circle, or
 * the viewer keeps `p` (a kid's parent; for kept people, slice 4.5). Everything that shows a person goes through it
 * (the view layer from 4.1b, the rest from 4.1c): Family blocks, person pages, ages, celebrations on the Year, the calendar feed, who can be added to a
 * celebration or a draw, suggesting, claiming, asking and reminders.
 */
export function sees(db: Db, viewer: Viewer, p: Pick<Person, 'id' | 'role'>): boolean {
  return viewer.id === p.id || viewer.role === 'admin' || shareACircle(db, viewer.id, p.id) || keeps(db, viewer, p);
}

/** The ids of everyone `viewer` sees: exactly the people `sees` is true for, at once. */
export function seenBy(db: Db, viewer: Viewer): Set<string> {
  const everyone = db.select({ id: t.person.id, role: t.person.role }).from(t.person).all();
  if (viewer.role === 'admin') return new Set(everyone.map((p) => p.id));
  const out = new Set<string>([viewer.id]);
  const together = db.selectDistinct({ id: other.personId }).from(t.circleMember).innerJoin(other, eq(other.circleId, t.circleMember.circleId))
    .where(eq(t.circleMember.personId, viewer.id)).all();
  for (const r of together) out.add(r.id);
  for (const p of everyone) if (!out.has(p.id) && keeps(db, viewer, p)) out.add(p.id);
  return out;
}

/**
 * Whether two people see each other, both ways (slice 4.1c): who may be drawn together. A draw's pairs are read by the
 * giver and, once revealed, by both, so each must see the other (an admin sees everyone, but a giver must see the admin).
 */
export function seeEachOther(db: Db, a: Pick<Person, 'id' | 'role'>, b: Pick<Person, 'id' | 'role'>): boolean {
  return sees(db, a, b) && sees(db, b, a);
}

/**
 * A full list of people sent back by someone who was shown only the people they see (view.ts `people()`): the list as
 * sent, and the ones of `existing` they do not see, kept (review of 4.1b, 1). A celebration's or a draw's form sends its
 * people whole, so leaving out whom the viewer could not see would remove them. Adding someone unseen is refused where
 * the list is checked (celebrations.ts `checkPeople`, draws.ts `checked`, slice 4.1c).
 */
export function keepUnseen(db: Db, viewer: Viewer, sent: readonly string[], existing: readonly string[]): string[] {
  const seen = seenBy(db, viewer);
  return [...new Set([...sent, ...existing.filter((id) => !seen.has(id))])];
}

/** How many days before a celebration's day co-celebrants who share no circle see its wishes of each other. */
export const CO_CELEBRANTS_BEFORE_DAYS = 60;
/** And how many days after it. */
export const CO_CELEBRANTS_AFTER_DAYS = 7;

/**
 * Whether `today` (YYYY-MM-DD) is in a celebration's co-celebrant window: from 60 days before the day it is celebrated
 * on (moved this once or not) to 7 days after. A yearly one has a window each year; a one-off, one.
 */
export function inCoCelebrantWindow(c: Pick<Celebration, 'date' | 'recurrence' | 'movedFor' | 'movedTo'>, today: string): boolean {
  const { day } = occurrence(c, addDays(today, -CO_CELEBRANTS_AFTER_DAYS));
  const until = daysBetween(today, day);
  return until >= -CO_CELEBRANTS_AFTER_DAYS && until <= CO_CELEBRANTS_BEFORE_DAYS;
}

/**
 * The co-celebrant grant (ADR 0018), which is not `sees`: two people of one celebration that is not a birthday see
 * that celebration's wishes of each other, on its page, in its window; no age, no any-time wishes, no person page, no
 * Family block. True whether or not they also share a circle (callers ask `sees` first); false for oneself, for a
 * birthday (one's own or shared), and for a viewer or person who is not one of its people.
 */
export function coCelebrant(db: Db, viewer: Pick<Person, 'id'>, personId: string, c: Celebration, today: string): boolean {
  if (viewer.id === personId || c.birthdayOf !== null || c.mergedInto !== null) return false;
  if (!inCoCelebrantWindow(c, today)) return false;
  const people = db.select({ id: t.celebrationPerson.personId }).from(t.celebrationPerson)
    .where(and(eq(t.celebrationPerson.celebrationId, c.id), inArray(t.celebrationPerson.personId, [viewer.id, personId]))).all();
  return people.length === 2;
}

// --- Homes -----------------------------------------------------------------------------------------------------------

/** The home a person is in, if any (at most one: `setMembers`, `editCircle` and `joinAutoCircles` hold to it). */
export function homeOf(db: Db, personId: string): Circle | undefined {
  return circlesOf(db, personId).find((c) => c.kind === 'home');
}

/** Where a person lives, as their home's place says; null when they have no home or it names no place. */
export const livesIn = (db: Db, personId: string): string | null => homeOf(db, personId)?.place ?? null;

/**
 * A person's home's "Where parcels go", for a viewer who may read it (ADR 0018): a grown-up who sees that person and
 * shares a circle with someone of their home (its own people included). Never a kid; never a guest or anyone signed
 * out, who are not viewers here; never about someone the viewer does not see, whose home it would name. Null when
 * there is no note or the viewer may not read it. Never logged or put in a notice, push, feed or guest answer.
 */
export function parcelFor(db: Db, viewer: Viewer, personId: string): { circleId: string; place: string | null; note: string } | null {
  if (viewer.role === 'kid') return null;
  const p = db.select({ id: t.person.id, role: t.person.role }).from(t.person).where(eq(t.person.id, personId)).get();
  if (!p || !sees(db, viewer, p)) return null;
  const home = homeOf(db, personId);
  if (!home?.parcelNote) return null;
  // Someone the viewer is in a circle with (`other`) is one of the home's people (`ofHome`).
  const reaches = db.select({ id: other.personId }).from(t.circleMember)
    .innerJoin(other, eq(other.circleId, t.circleMember.circleId))
    .innerJoin(ofHome, eq(ofHome.personId, other.personId))
    .where(and(eq(t.circleMember.personId, viewer.id), eq(ofHome.circleId, home.id))).limit(1).get();
  return reaches ? { circleId: home.id, place: home.place, note: home.parcelNote } : null;
}

/**
 * Every home's "Where parcels go" a viewer may read (ADR 0018): `parcelFor` for each home at once, with the people of it
 * they see. A grown-up who shares a circle with someone of the home (its own people included); being an admin is not
 * enough; never a kid. Empty for anyone else. Never logged or put in a notice, push, feed or guest answer.
 */
export function parcelsFor(db: Db, viewer: Viewer): { circleId: string; place: string | null; note: string; people: string[] }[] {
  if (viewer.role === 'kid') return [];
  const together = new Set(db.selectDistinct({ id: other.personId }).from(t.circleMember).innerJoin(other, eq(other.circleId, t.circleMember.circleId))
    .where(eq(t.circleMember.personId, viewer.id)).all().map((r) => r.id));
  const out: { circleId: string; place: string | null; note: string; people: string[] }[] = [];
  for (const home of allCircles(db).filter((c) => c.kind === 'home' && c.parcelNote)) {
    const members = membersOf(db, home.id).map((m) => m.personId);
    // Someone of the home shares a circle with the viewer: everyone the viewer shares a circle with, they see.
    if (!members.some((id) => together.has(id))) continue;
    const seen = seenBy(db, viewer);
    out.push({ circleId: home.id, place: home.place, note: home.parcelNote!, people: members.filter((id) => seen.has(id)) });
  }
  return out;
}

// --- Changing circles (admins; a circle's stewards for its members) -------------------------------------------------

export interface CircleInput {
  name: string;
  kind: CircleKind;
  /** New people join it when they arrive. */
  autoJoin: boolean;
  /** A home's only (`circle_home_only`). */
  place: string | null;
  parcelNote: string | null;
}

type Action = 'circle_created' | 'circle_changed' | 'circle_removed' | 'circle_members_set';
const audit = (db: Db, me: Viewer, action: Action, circleId: string) =>
  db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: me.id, action, subjectId: circleId }).run();

const adminOnly = (me: Viewer) => { if (me.role !== 'admin') throw new Refused(403, 'admins_only'); };

/** The circle's fields once a patch is applied, checked: a name, and a place or parcel note only on a home. */
function settled(db: Db, id: string | null, was: Omit<CircleInput, 'autoJoin'> & { autoJoin: boolean }, patch: Partial<CircleInput>): CircleInput {
  const kind = patch.kind ?? was.kind;
  const name = patch.name !== undefined ? patch.name.trim() : was.name;
  if (patch.name !== undefined && !name) throw Refused.field('name', 'required');
  const home = kind === 'home';
  // A blank place or note is none (as on a home), so a kin given '' is not refused for it.
  if (!home && (patch.place?.trim() || patch.parcelNote?.trim())) throw new Refused(400, 'circle_home_only');
  // Kin keeps no place or parcel note: a home turned kin drops both (the CHECK would refuse them).
  const place = home ? (patch.place !== undefined ? patch.place?.trim() || null : was.place) : null;
  const parcelNote = home ? (patch.parcelNote !== undefined ? patch.parcelNote?.trim() || null : was.parcelNote) : null;
  const autoJoin = patch.autoJoin ?? was.autoJoin;
  // New people join every circle that takes them, so at most one home may (a person is in one home).
  if (home && autoJoin) {
    const other = db.select({ id: t.circle.id }).from(t.circle)
      .where(and(eq(t.circle.kind, 'home'), eq(t.circle.autoJoin, 1), id ? ne(t.circle.id, id) : undefined)).get();
    if (other) throw new Refused(409, 'circle_one_auto_home');
  }
  return { name, kind, autoJoin, place, parcelNote };
}

/** People of `ids` who are in a home other than `circleId`. */
function inAnotherHome(db: Db, ids: string[], circleId: string | null): string[] {
  if (!ids.length) return [];
  return db.select({ id: t.circleMember.personId }).from(t.circleMember).innerJoin(t.circle, eq(t.circle.id, t.circleMember.circleId))
    .where(and(eq(t.circle.kind, 'home'), inArray(t.circleMember.personId, ids), circleId ? ne(t.circle.id, circleId) : undefined)).all().map((r) => r.id);
}

/** An admin makes a circle, with nobody in it yet (`setMembers` places people). */
export function addCircle(db: Db, me: Viewer, i: CircleInput): Circle {
  adminOnly(me);
  const v = settled(db, null, { name: '', kind: i.kind, autoJoin: false, place: null, parcelNote: null }, i);
  if (!v.name) throw Refused.field('name', 'required');
  const id = ulid();
  db.transaction((tx) => {
    tx.insert(t.circle).values({ id, name: v.name, kind: v.kind, autoJoin: v.autoJoin ? 1 : 0, place: v.place, parcelNote: v.parcelNote, createdAt: new Date().toISOString() }).run();
    audit(asDb(tx), me, 'circle_created', id);
  });
  return getCircle(db, id)!;
}

/**
 * An admin changes a circle: its name, kind, place, parcel note, and whether new people join it. Kin made a home needs
 * each of its people to be in no other home; a home made kin drops its place and parcel note.
 */
export function editCircle(db: Db, me: Viewer, id: string, patch: Partial<CircleInput>): Circle {
  adminOnly(me);
  const c = mustGetCircle(db, id);
  // The circle the migration made is unnamed, read as "Family" in each reader's language: a form that sends back the
  // name it was shown leaves it unnamed, so it still reads in each language (slice 4.1c).
  if (c.name === '' && patch.name !== undefined && LANGUAGES.some((l) => WORDS[l].family === patch.name!.trim())) patch = { ...patch, name: undefined };
  const v = settled(db, id, { ...c, autoJoin: c.autoJoin === 1 }, patch);
  if (v.kind === 'home' && c.kind !== 'home' && inAnotherHome(db, membersOf(db, id).map((m) => m.personId), id).length) throw new Refused(409, 'circle_one_home');
  db.transaction((tx) => {
    tx.update(t.circle).set({ name: v.name, kind: v.kind, autoJoin: v.autoJoin ? 1 : 0, place: v.place, parcelNote: v.parcelNote }).where(eq(t.circle.id, id)).run();
    audit(asDb(tx), me, 'circle_changed', id);
  });
  return getCircle(db, id)!;
}

/** An admin removes a circle; its people stay, in their other circles (someone left in none sees only themselves). */
export function removeCircle(db: Db, me: Viewer, id: string): void {
  adminOnly(me);
  mustGetCircle(db, id);
  db.transaction((tx) => {
    tx.delete(t.circle).where(eq(t.circle.id, id)).run();
    audit(asDb(tx), me, 'circle_removed', id);
  });
}

/**
 * Sets who is in a circle and who keeps it. An admin sets anyone of the household, and stewards (grown-ups only). A
 * steward of the circle changes its members among the people they see, and leaves its stewards as they are: someone
 * they do not see is refused as someone not in the household, so nothing says they exist. In a home, nobody may be in
 * another home. Someone who is not in the circle (and no admin) is refused as for a circle that does not exist, so
 * nothing says it does; one of its people who does not keep it is told only stewards may.
 */
export function setMembers(db: Db, me: Viewer, id: string, members: Member[]): void {
  const admin = me.role === 'admin';
  if (!admin && !inCircle(db, me.id, id)) throw new Refused(404, 'no_such_circle');
  const c = mustGetCircle(db, id);
  if (!admin && !stewards(db, me, id)) throw new Refused(403, 'circle_admins_stewards');
  const wanted = new Map<string, boolean>();
  for (const m of members) wanted.set(m.personId, (wanted.get(m.personId) ?? false) || m.steward);
  const ids = [...wanted.keys()];
  const found = ids.length ? db.select({ id: t.person.id, role: t.person.role }).from(t.person).where(inArray(t.person.id, ids)).all() : [];
  if (found.length !== ids.length) throw new Refused(400, 'people_not_in_household');
  if (!admin) {
    if (found.some((p) => !sees(db, me, p))) throw new Refused(400, 'people_not_in_household');
    const before = membersOf(db, id).filter((m) => m.steward).map((m) => m.personId).sort();
    const after = ids.filter((p) => wanted.get(p)).sort();
    if (before.join() !== after.join()) throw new Refused(403, 'circle_stewards_by_admin');
  }
  if (found.some((p) => p.role === 'kid' && wanted.get(p.id))) throw new Refused(400, 'circle_steward_grown_up');
  if (c.kind === 'home' && inAnotherHome(db, ids, id).length) throw new Refused(409, 'circle_one_home');
  db.transaction((tx) => {
    tx.delete(t.circleMember).where(eq(t.circleMember.circleId, id)).run();
    for (const personId of ids) tx.insert(t.circleMember).values({ circleId: id, personId, steward: wanted.get(personId) ? 1 : 0 }).run();
    audit(asDb(tx), me, 'circle_members_set', id);
  });
}

/**
 * Someone new joins every circle that takes new people (ADR 0018, spec §14: "new people join it"), but a home when
 * they are in one already. Called where a person is added (people.ts, auth/passkeys.ts), in the same transaction.
 */
export function joinAutoCircles(db: Db, personId: string): void {
  const inHome = Boolean(homeOf(db, personId));
  for (const c of db.select().from(t.circle).where(eq(t.circle.autoJoin, 1)).all()) {
    if (c.kind === 'home' && inHome) continue;
    db.insert(t.circleMember).values({ circleId: c.id, personId, steward: 0 }).onConflictDoNothing().run();
  }
}

/** A kid keeps no circle: someone who becomes a kid stops being a steward (people.ts, with the rest of a role change). */
export function noKidStewards(db: Db, personId: string): void {
  db.update(t.circleMember).set({ steward: 0 }).where(eq(t.circleMember.personId, personId)).run();
}
