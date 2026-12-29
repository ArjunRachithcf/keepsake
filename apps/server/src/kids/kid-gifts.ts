// "I'm making or buying something for {name}" (slice 4.6c, ADR 0018). Kids see no claims and make none (spec, M2), so
// a kid records a gift of their own here instead: free text, read by the kid and the kid's parents (the admins when
// none is set: `managesKid`), never by the person it is for, though they keep the kid or are an admin. Not a claim: no
// wish, count, feed or notice reads this table, so the person it is for and every giver read the same whatever kids
// noted (test/kid-gifts.test.ts). Every refusal is decided from the caller and the person alone, before a note is read;
// who the caller may name at all (they see them, they are not sealed from them) is data.ts `about`.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { randomId } from '../auth/tokens';
import { Refused } from '../errors';
import { asThePerson, managesKid, mustGetPerson, type Person } from '../household/people';

export type KidGift = typeof t.kidGift.$inferSelect;
/**
 * At most this many notes a kid reads on their own page at once (the message says it: "remove one first"). Only those
 * count: a note for someone the kid no longer sees, or is sealed from, is kept but hidden, so they could not remove it.
 */
export const MAX_KID_GIFTS = 50;
/** Every note of a kid's, hidden ones too: a kid adding in a loop, as people come and go, still leaves no more rows. */
export const MAX_KID_GIFT_ROWS = 200;

/**
 * A kid notes a gift for someone else; a grown-up gives by claiming, so is refused. `shown`: whether a note for that
 * person is on the kid's own page now (they see them and are not sealed from them, view.ts `kidGiftsOf`).
 */
export function addKidGift(db: Db, me: Person, forId: string, text: string, shown: (forId: string) => boolean): string {
  const p = mustGetPerson(db, forId);
  if (me.role !== 'kid') throw new Refused(403, 'kid_gifts_kids');
  if (asThePerson(me, p.id)) throw new Refused(403, 'kid_gifts_for_others');
  const mine = db.select({ forId: t.kidGift.forId }).from(t.kidGift).where(eq(t.kidGift.kidId, me.id)).all();
  if (mine.length >= MAX_KID_GIFT_ROWS || mine.filter((g) => shown(g.forId)).length >= MAX_KID_GIFTS) throw new Refused(409, 'kid_gifts_full');
  // Random, not a ULID: an id carries no moment (as an idea's, review L4).
  const id = randomId();
  db.insert(t.kidGift).values({ id, kidId: me.id, forId: p.id, text: text.trim(), createdAt: new Date().toISOString() }).run();
  return id;
}

/** Only the kid who wrote it removes it (a grown-up who was that kid too); to anyone else it does not exist (404). */
export function removeKidGift(db: Db, me: Person, id: string): void {
  const g = getKidGift(db, id);
  if (!g || g.kidId !== me.id) throw new Refused(404, 'no_such_kid_gift');
  db.delete(t.kidGift).where(and(eq(t.kidGift.id, g.id), eq(t.kidGift.kidId, me.id))).run();
}

export const getKidGift = (db: Db, id: string): KidGift | undefined => db.select().from(t.kidGift).where(eq(t.kidGift.id, id)).get();

/**
 * The notes a viewer reads on `p`'s page, before the view layer drops those naming someone the viewer does not see:
 * - a kid on someone else's page: their own notes for that person;
 * - anyone on their own page: what they noted for others (a kid who has grown up still reads and removes theirs);
 * - whoever keeps a kid (`managesKid`), on the kid's page: the kid's notes, but those for the reader.
 * Nobody else reads any, so a note never reaches the person it is for: they read only notes they wrote themselves.
 */
export function kidGiftsOn(db: Db, viewer: Person, p: Pick<Person, 'id' | 'role'>): KidGift[] {
  const by = (kidId: string) => db.select().from(t.kidGift).where(eq(t.kidGift.kidId, kidId)).all();
  if (viewer.id === p.id) return by(viewer.id);
  if (viewer.role === 'kid') return db.select().from(t.kidGift).where(and(eq(t.kidGift.kidId, viewer.id), eq(t.kidGift.forId, p.id))).all();
  if (managesKid(db, viewer, p)) return by(p.id).filter((g) => !asThePerson(viewer, g.forId));
  return [];
}
