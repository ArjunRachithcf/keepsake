// Names (slice 4.7): the name someone goes by in Keepsake, and what each person calls the others.
//
// - A display name (`person.display_name`, set in settings.ts) replaces the name the account or whoever added them gave,
//   for everyone who reads their name, guests too. The edge's sync changes `name` only (people.ts `syncHomersLabPerson`), so a
//   name chosen in Keepsake stays; a birthday Keepsake names follows it (birthdays.ts `naming`).
// - A nickname ("Papa", "Mamie", "Granny Ada") is one viewer's word for one person: it reaches that viewer only, as
//   `callName` beside the name (view.ts), and whoever keeps the viewer (a kid's parents, who may set it for the kid, read
//   what they set), in the viewer's answers and their own calendar feed: a birthday Keepsake names reads "Papa's
//   birthday" to them (view.ts `namingOf`). Never the person it names, anyone else, a guest or a push. A viewer names
//   only someone they see (ADR 0018), and nobody names themselves; once circles part them it stays, unread, until they
//   share one again.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { seenBy } from './circles';
import { managesKid, mustGetPerson, type Person } from './people';

export { goesBy } from './people';

/** What `viewerId` calls each person they named, by the person's id. */
export function callNamesOf(db: Db, viewerId: string): Map<string, string> {
  return new Map(db.select().from(t.nickname).where(eq(t.nickname.viewerId, viewerId)).all().map((n) => [n.personId, n.name]));
}

/** What `viewerId` calls `personId`, or null. */
export function callNameOf(db: Db, viewerId: string, personId: string): string | null {
  return db.select({ name: t.nickname.name }).from(t.nickname).where(and(eq(t.nickname.viewerId, viewerId), eq(t.nickname.personId, personId))).get()?.name ?? null;
}

/**
 * The kids `me` decides for (`managesKid`: their parents, the admins while a kid has none) who see `personId` too, so
 * `me` may say what each calls them: the kid's page is the kid's own, and nobody names themselves.
 */
export function kidsWhoCall(db: Db, me: Pick<Person, 'id' | 'role'>, personId: string): Person[] {
  if (me.role === 'kid') return [];
  return db.select().from(t.person).where(eq(t.person.role, 'kid')).all()
    .filter((k) => k.id !== personId && k.id !== me.id && managesKid(db, me, k) && seenBy(db, k).has(personId));
}

/**
 * Says what `me` calls `personId` (`kidId`: what that kid calls them, said by one of the kid's parents); null forgets
 * it. A person neither of them sees answers as one that does not exist (404), as everywhere (ADR 0018).
 */
export function setNickname(db: Db, me: Pick<Person, 'id' | 'role'>, personId: string, name: string | null, kidId: string | null): void {
  const seen = seenBy(db, me);
  // a kid the caller does not see is the 404 of no one too, before the 403 that would tell they exist (review of 4.7, 2)
  if (kidId !== null && !seen.has(kidId)) throw new Refused(404, 'no_such_person');
  const viewer = kidId === null ? me : mustGetPerson(db, kidId);
  if (kidId !== null && (viewer.id === me.id || !managesKid(db, me, viewer))) throw new Refused(403, 'nickname_not_yours');
  if (!seen.has(personId) || !seenBy(db, viewer).has(personId)) throw new Refused(404, 'no_such_person');
  if (viewer.id === personId) throw new Refused(409, 'nickname_self');
  if (name === null) {
    db.delete(t.nickname).where(and(eq(t.nickname.viewerId, viewer.id), eq(t.nickname.personId, personId))).run();
    return;
  }
  db.insert(t.nickname).values({ viewerId: viewer.id, personId, name })
    .onConflictDoUpdate({ target: [t.nickname.viewerId, t.nickname.personId], set: { name } }).run();
}
