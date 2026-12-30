// The circles module (household/circles.ts; ADR 0018, slice 4.1a): the one rule (`sees`, `seenBy`), the co-celebrant
// grant and its window, homes and where parcels go, and who changes circles. Nothing calls it for an answer yet
// (test/circles.contract.test.ts); people added join the circles that take new people. Fictional names only.
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { asDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { Refused } from '../src/errors';
import {
  addCircle, allCircles, circleName, circlesOf, coCelebrant, editCircle, homeOf, inCoCelebrantWindow, joinAutoCircles, livesIn, membersOf,
  parcelFor, removeCircle, sees, seenBy, setMembers, type Circle, type CircleInput,
} from '../src/household/circles';
import { withYearsOf } from '../src/celebrations/celebrations';
import { addPerson, editPerson, getPerson, removePerson, syncHomersLabPerson, type Person } from '../src/household/people';
import { household as theHousehold } from './helpers';

const NOW = '2026-11-01T10:00:00.000Z';
/** The tests' household with nobody in a circle (as `addPerson` is not how its people came): each test places them. */
const household = () => theHousehold({ joinsCircles: false });
const ALL = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone'];
const who = (db: Db, id: string): Person => getPerson(db, id)!;
const refused = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof Refused) return `${e.status} ${e.code}`; throw e; }
  return 'not refused';
};
const circle = (db: Db, id: string, o: Partial<Circle> = {}) => db.insert(t.circle).values({ id, name: id, kind: 'kin', createdAt: NOW, ...o }).run();
const members = (db: Db, circleId: string, ids: string[], stewards: string[] = []) =>
  db.insert(t.circleMember).values(ids.map((personId) => ({ circleId, personId, steward: stewards.includes(personId) ? 1 : 0 }))).run();

/**
 * household() in circles: a home (Alex, the admin; Sam; Mia, Sam's kid), kin (Sam, who keeps it, and Robin). Leo (a kid
 * whose parent is Robin) and Pat are in none. The home says where parcels go.
 */
function placed(): Db {
  const db = household();
  db.insert(t.manager).values({ kidId: 'p_leo', managerId: 'p_robin' }).run();
  circle(db, 'ci_home', { name: 'Household', kind: 'home', place: 'Lakeside', parcelNote: 'Ring twice' });
  circle(db, 'ci_kin', { name: 'Cousins' });
  members(db, 'ci_home', ['p_alex', 'p_sam', 'p_mia']);
  members(db, 'ci_kin', ['p_sam', 'p_robin'], ['p_sam']);
  return db;
}

describe('the one rule: you see whoever shares a circle with you, an admin everyone, a keeper whom they keep', () => {
  it('sees and seenBy agree for every pair', () => {
    const db = placed();
    const seen = Object.fromEntries(ALL.map((v) => [v, [...seenBy(db, who(db, v))].sort()]));
    for (const v of ALL) for (const p of ALL) expect(sees(db, who(db, v), who(db, p)), `${v} sees ${p}`).toBe(seen[v]!.includes(p));
    expect(seen).toEqual({
      p_alex: [...ALL].sort(), // an admin
      p_sam: ['p_alex', 'p_mia', 'p_robin', 'p_sam'], // the home and the kin
      p_robin: ['p_leo', 'p_robin', 'p_sam'], // the kin, and Leo, whom she keeps
      p_mia: ['p_alex', 'p_mia', 'p_sam'], // a kid sees her circles too
      p_leo: ['p_leo'], // in none: himself (his parent keeps him; he does not keep her)
      p_gone: ['p_gone'],
    });
  });

  it('on the day circles ship, one circle holds everyone, and everyone sees everyone', () => {
    const db = household();
    // A new install: the circle the migration made, unnamed, taking new people, dated the release's day (the same in
    // every copy of a database, so twin households stay byte for byte alike).
    expect(allCircles(db)).toEqual([{ id: t.FAMILY_CIRCLE, name: '', kind: 'kin', autoJoin: 1, place: null, parcelNote: null, createdAt: '2026-12-28T00:00:00.000Z' }]);
    members(db, t.FAMILY_CIRCLE, ALL);
    for (const v of ALL) expect([...seenBy(db, who(db, v))].sort(), v).toEqual([...ALL].sort());
  });

  it('answers the same inside a transaction, where its callers (4.1b, 4.1c) ask it', () => {
    const db = placed();
    const outside = { sees: sees(db, who(db, 'p_robin'), who(db, 'p_sam')), seen: [...seenBy(db, who(db, 'p_robin'))].sort(), parcel: parcelFor(db, who(db, 'p_robin'), 'p_sam') };
    const inside = db.transaction((tx) => {
      const d = asDb(tx);
      return { sees: sees(d, who(d, 'p_robin'), who(d, 'p_sam')), seen: [...seenBy(d, who(d, 'p_robin'))].sort(), parcel: parcelFor(d, who(d, 'p_robin'), 'p_sam') };
    });
    expect(inside).toEqual(outside);
    expect(outside).toEqual({ sees: true, seen: ['p_leo', 'p_robin', 'p_sam'], parcel: { circleId: 'ci_home', place: 'Lakeside', note: 'Ring twice' } });
    db.transaction((tx) => setMembers(asDb(tx), who(asDb(tx), 'p_sam'), 'ci_kin', [{ personId: 'p_sam', steward: true }, { personId: 'p_mia', steward: false }]));
    expect(membersOf(db, 'ci_kin').map((m) => m.personId)).toEqual(['p_mia', 'p_sam']);
  });
});

describe('co-celebrants who share no circle: that celebration\'s wishes of each other, in its window', () => {
  const lantern = (db: Db, o: Partial<typeof t.celebration.$inferInsert> = {}) => {
    db.insert(t.celebration).values({ id: 'c_lantern', name: 'Lantern festival', date: '2024-12-30', poster: 'night', recurrence: 'yearly', hostId: 'p_alex', createdAt: NOW, ...o }).run();
    db.insert(t.celebrationPerson).values([{ celebrationId: 'c_lantern', personId: 'p_robin' }, { celebrationId: 'c_lantern', personId: 'p_mia' }]).run();
    return withYearsOf(db, db.select().from(t.celebration).where(eq(t.celebration.id, 'c_lantern')).get())!;
  };

  it('from 60 days before its day to 7 after, each year for a yearly one', () => {
    const db = placed();
    const c = lantern(db);
    expect(sees(db, who(db, 'p_robin'), who(db, 'p_mia'))).toBe(false);
    const on = (day: string) => coCelebrant(db, who(db, 'p_robin'), 'p_mia', c, day);
    expect([on('2026-10-30'), on('2026-10-31'), on('2026-12-30'), on('2027-01-06'), on('2027-01-07')]).toEqual([false, true, true, true, false]);
    expect([on('2027-10-31'), on('2028-01-06'), on('2027-06-01')]).toEqual([true, true, false]);
    // Both ways, and never through someone who is not one of its people, or oneself.
    expect(coCelebrant(db, who(db, 'p_mia'), 'p_robin', c, '2026-12-01')).toBe(true);
    expect(coCelebrant(db, who(db, 'p_sam'), 'p_robin', c, '2026-12-01')).toBe(false);
    expect(coCelebrant(db, who(db, 'p_robin'), 'p_sam', c, '2026-12-01')).toBe(false);
    expect(coCelebrant(db, who(db, 'p_robin'), 'p_robin', c, '2026-12-01')).toBe(false);
  });

  it('a one-off has one window; a day moved this once moves it', () => {
    const oneOff = { date: '2026-12-20', recurrence: 'none' as const, years: {}, movedFor: null, movedTo: null };
    expect(['2026-10-20', '2026-10-21', '2026-12-27', '2026-12-28', '2027-12-20'].map((d) => inCoCelebrantWindow(oneOff, d))).toEqual([false, true, true, false, false]);
    const moved = { date: '2024-12-30', recurrence: 'yearly' as const, years: {}, movedFor: '2026-12-30', movedTo: '2027-02-10' };
    // 60 days before 10 February, 7 after; its own day (30 December) counts no more this time; next year's as ever.
    expect(['2026-12-11', '2026-12-12', '2027-02-17', '2027-02-18', '2027-11-01'].map((d) => inCoCelebrantWindow(moved, d))).toEqual([false, true, true, false, true]);
  });

  it('a movable one has a window for each year\'s date given, read from its years (slice 6.2a)', () => {
    const movable = { date: '2026-04-05', recurrence: 'movable' as const, years: { 2026: '2026-04-05', 2027: '2027-03-28' }, movedFor: null, movedTo: null };
    // 60 days before 28 March 2027 and 7 after, not around 5 April as its first date alone would say
    expect(['2027-01-26', '2027-01-27', '2027-04-04', '2027-04-05', '2027-04-12'].map((d) => inCoCelebrantWindow(movable, d))).toEqual([false, true, true, false, false]);
  });

  it('never for a birthday, one\'s own or shared', () => {
    const db = placed();
    const c = lantern(db, { birthdayOf: 'p_robin', birthYear: 1990 });
    expect(coCelebrant(db, who(db, 'p_mia'), 'p_robin', c, '2026-12-30')).toBe(false);
    db.update(t.celebration).set({ birthdayOf: null, mergedInto: 'c_mia' }).where(eq(t.celebration.id, 'c_lantern')).run();
    expect(coCelebrant(db, who(db, 'p_mia'), 'p_robin', { ...c, birthdayOf: null, mergedInto: 'c_mia' }, '2026-12-30')).toBe(false);
  });
});

describe('homes: where people live and where parcels go', () => {
  it('a person\'s home and its place', () => {
    const db = placed();
    expect([homeOf(db, 'p_sam')?.id, livesIn(db, 'p_sam'), homeOf(db, 'p_robin'), livesIn(db, 'p_robin')]).toEqual(['ci_home', 'Lakeside', undefined, null]);
    expect(circlesOf(db, 'p_sam').map((c) => c.id)).toEqual(['ci_home', 'ci_kin']);
  });

  it('the parcel note is for grown-ups who share a circle with someone of the home; never a kid; admins no more than anyone', () => {
    const db = placed();
    const note = (viewer: string, of = 'p_sam') => parcelFor(db, who(db, viewer), of)?.note ?? null;
    expect(ALL.map((v) => note(v))).toEqual(['Ring twice', 'Ring twice', 'Ring twice', null, null, null]); // Robin through the kin
    expect(note('p_robin', 'p_mia')).toBe(null); // Robin does not see Mia: nothing about her home, though Sam's is hers
    members(db, 'ci_kin', ['p_mia']);
    expect(note('p_robin', 'p_mia')).toBe('Ring twice'); // now she does
    db.delete(t.circleMember).where(eq(t.circleMember.personId, 'p_alex')).run();
    expect(note('p_alex')).toBeNull(); // an admin outside every circle of the home's people
    db.update(t.circle).set({ parcelNote: null }).where(eq(t.circle.id, 'ci_home')).run();
    expect(note('p_sam')).toBeNull();
  });
});

describe('changing circles: admins; a circle\'s stewards for its members', () => {
  const kin: CircleInput = { name: 'Relatives abroad', kind: 'kin', autoJoin: false, place: null, parcelNote: null };

  it('an admin makes, changes and removes a circle, each change audited; nobody else does', () => {
    const db = placed();
    for (const p of ['p_sam', 'p_robin', 'p_mia']) expect(refused(() => addCircle(db, who(db, p), kin)), p).toBe('403 admins_only');
    const c = addCircle(db, who(db, 'p_alex'), { ...kin, name: '  Relatives abroad ' });
    expect([c.name, c.kind, c.autoJoin, membersOf(db, c.id)]).toEqual(['Relatives abroad', 'kin', 0, []]);
    expect(refused(() => editCircle(db, who(db, 'p_sam'), c.id, { name: 'Cousins' }))).toBe('403 admins_only');
    expect(editCircle(db, who(db, 'p_alex'), c.id, { name: 'Cousins abroad' }).name).toBe('Cousins abroad');
    expect(refused(() => removeCircle(db, who(db, 'p_sam'), c.id))).toBe('403 admins_only');
    removeCircle(db, who(db, 'p_alex'), c.id);
    expect(refused(() => removeCircle(db, who(db, 'p_alex'), c.id))).toBe('404 no_such_circle');
    expect(db.select({ action: t.audit.action }).from(t.audit).where(eq(t.audit.subjectId, c.id)).all().map((a) => a.action)).toEqual(['circle_created', 'circle_changed', 'circle_removed']);
  });

  it('a name is needed; a place and a parcel note belong to a home, and a home made kin drops them', () => {
    const db = placed();
    const alex = who(db, 'p_alex');
    expect(refused(() => addCircle(db, alex, { ...kin, name: '  ' }))).toBe('400 field_required');
    expect(refused(() => addCircle(db, alex, { ...kin, place: 'Hillside' }))).toBe('400 circle_home_only');
    expect(refused(() => editCircle(db, alex, 'ci_kin', { parcelNote: 'Back door' }))).toBe('400 circle_home_only');
    expect(refused(() => editCircle(db, alex, 'ci_kin', { name: '' }))).toBe('400 field_required');
    // A blank place or note is none: a kin given one is not refused for it, and keeps none.
    expect([addCircle(db, alex, { ...kin, place: ' ', parcelNote: '' })].map((c) => [c.place, c.parcelNote])).toEqual([[null, null]]);
    const kinNow = editCircle(db, alex, 'ci_home', { kind: 'kin' });
    expect([kinNow.kind, kinNow.place, kinNow.parcelNote]).toEqual(['kin', null, null]);
  });

  it('a person lives in one home: no second home through members, a kin made a home, or new people joining', () => {
    const db = placed();
    const alex = who(db, 'p_alex');
    const other = addCircle(db, alex, { name: 'Cousins', kind: 'home', autoJoin: false, place: 'Hillside', parcelNote: null });
    expect(refused(() => setMembers(db, alex, other.id, [{ personId: 'p_sam', steward: false }]))).toBe('409 circle_one_home');
    setMembers(db, alex, other.id, [{ personId: 'p_robin', steward: true }]);
    // The kin holds Sam (in the home) and Robin (in the other one now).
    expect(refused(() => editCircle(db, alex, 'ci_kin', { kind: 'home' }))).toBe('409 circle_one_home');
    editCircle(db, alex, 'ci_home', { autoJoin: true });
    expect(refused(() => editCircle(db, alex, other.id, { autoJoin: true }))).toBe('409 circle_one_auto_home');
    expect(refused(() => addCircle(db, alex, { name: 'Household two', kind: 'home', autoJoin: true, place: null, parcelNote: null }))).toBe('409 circle_one_auto_home');
    // Someone already in a home joins no other home that takes new people, but every other circle that does ("Family").
    joinAutoCircles(db, 'p_robin');
    expect(circlesOf(db, 'p_robin').map((c) => c.id).sort()).toEqual([other.id, 'ci_kin', t.FAMILY_CIRCLE].sort());
  });

  it('who is in a circle: an admin sets anyone and the stewards, grown-ups only; someone unknown is refused', () => {
    const db = placed();
    const alex = who(db, 'p_alex');
    expect(refused(() => setMembers(db, alex, 'ci_kin', [{ personId: 'p_mia', steward: true }]))).toBe('400 circle_steward_grown_up');
    expect(refused(() => setMembers(db, alex, 'ci_kin', [{ personId: 'p_nobody', steward: false }]))).toBe('400 people_not_in_household');
    expect(refused(() => setMembers(db, alex, 'ci_nowhere', []))).toBe('404 no_such_circle');
    setMembers(db, alex, 'ci_kin', [{ personId: 'p_robin', steward: true }, { personId: 'p_leo', steward: false }, { personId: 'p_robin', steward: false }]);
    expect(membersOf(db, 'ci_kin')).toEqual([{ personId: 'p_leo', steward: false }, { personId: 'p_robin', steward: true }]);
  });

  it('a steward changes the members among the people they see, and leaves the stewards as they are', () => {
    const db = placed();
    const sam = who(db, 'p_sam');
    // Mia is someone Sam sees (the home); Leo is not: refused as someone not in the household, like nobody at all.
    setMembers(db, sam, 'ci_kin', [{ personId: 'p_sam', steward: true }, { personId: 'p_robin', steward: false }, { personId: 'p_mia', steward: false }]);
    expect(membersOf(db, 'ci_kin').map((m) => m.personId)).toEqual(['p_mia', 'p_robin', 'p_sam']);
    const leo = refused(() => setMembers(db, sam, 'ci_kin', [{ personId: 'p_sam', steward: true }, { personId: 'p_leo', steward: false }]));
    expect(leo).toBe(refused(() => setMembers(db, sam, 'ci_kin', [{ personId: 'p_sam', steward: true }, { personId: 'p_nobody', steward: false }])));
    expect(leo).toBe('400 people_not_in_household');
    expect(refused(() => setMembers(db, sam, 'ci_kin', [{ personId: 'p_sam', steward: true }, { personId: 'p_robin', steward: true }]))).toBe('403 circle_stewards_by_admin');
    expect(refused(() => setMembers(db, sam, 'ci_kin', [{ personId: 'p_robin', steward: false }]))).toBe('403 circle_stewards_by_admin');
    // Not a steward of it, or a steward of another circle: refused.
    expect(refused(() => setMembers(db, who(db, 'p_robin'), 'ci_kin', []))).toBe('403 circle_admins_stewards');
    expect(refused(() => setMembers(db, sam, 'ci_home', []))).toBe('403 circle_admins_stewards');
    // Someone not in a circle learns nothing of it: refused as for a circle that does not exist.
    expect(refused(() => setMembers(db, who(db, 'p_robin'), 'ci_home', []))).toBe('404 no_such_circle');
    expect(refused(() => setMembers(db, who(db, 'p_robin'), 'ci_nowhere', []))).toBe('404 no_such_circle');
    expect(db.select({ action: t.audit.action }).from(t.audit).all().map((a) => a.action)).toEqual(['circle_members_set']);
  });

  it('someone who becomes a kid keeps no circle; someone removed leaves every circle; a removed circle leaves its people', () => {
    const db = placed();
    db.delete(t.manager).run(); // Sam keeps no kid, so may become one
    editPerson(db, 'p_sam', { role: 'kid' });
    expect(membersOf(db, 'ci_kin')).toEqual([{ personId: 'p_robin', steward: false }, { personId: 'p_sam', steward: false }]);
    removePerson(db, 'p_robin', 'p_alex');
    expect(membersOf(db, 'ci_kin').map((m) => m.personId)).toEqual(['p_sam']);
    removeCircle(db, who(db, 'p_alex'), 'ci_home');
    expect([allCircles(db).map((c) => c.id), Boolean(getPerson(db, 'p_mia'))]).toEqual([[t.FAMILY_CIRCLE, 'ci_kin'], true]);
  });
});

describe('new people join the circles that take them', () => {
  it('added here or brought by the edge, they join "Family", as everyone did when circles shipped', () => {
    const db = household();
    const jo = addPerson(db, { name: 'Jordan', role: 'adult' });
    const edge = syncHomersLabPerson(db, { externalId: 'hl-new', name: 'Noor', role: 'kid' });
    for (const p of [jo, edge]) expect(circlesOf(db, p.id).map((c) => c.id), p.name).toEqual([t.FAMILY_CIRCLE]);
    // Once a home takes new people too, they join both; a circle that does not, they do not.
    db.insert(t.circle).values([{ id: 'ci_home', name: 'Household', kind: 'home', autoJoin: 1, createdAt: NOW }, { id: 'ci_kin', name: 'Cousins', kind: 'kin', createdAt: NOW }]).run();
    const kid = addPerson(db, { name: 'Ada', role: 'kid' });
    expect(circlesOf(db, kid.id).map((c) => c.id)).toEqual(['ci_home', t.FAMILY_CIRCLE]);
  });
});

describe('a circle\'s name', () => {
  it('is its own, or "Family" in the reader\'s language for the one the migration made', () => {
    expect([circleName({ name: '' }, 'en'), circleName({ name: '' }, 'fr'), circleName({ name: '' }, 'de'), circleName({ name: 'Cousins' }, 'fr')]).toEqual(['Family', 'Famille', 'Familie', 'Cousins']);
  });
});
