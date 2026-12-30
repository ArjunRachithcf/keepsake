// Kept people and "the same person?" (slice 4.5, ADR 0018; spec §15).
//
// A kept person has no account: an older relative, a small child. Family members keep them (`manager` generalised:
// people.ts `keepsFor`): their list, birthday (the year optional) and profile. They are in circles, on Family and the
// Year like anyone; they get no notices (notices.ts `tell`) and never meet the birthday gate, since they never sign in.
//
// When a new account's first request carries a name that matches a kept person's, their keepers and the admins are
// asked whether it is the same person (`same_person`), and the newcomer skips the birthday gate until it is answered.
// Yes joins the two rows (`joinPeople`), in one transaction: the kept row stays, with its birthday, parents, wishes and
// circles, and takes the account's sign-in (its edge id, passkeys and sessions) and whatever else the account made.
// No clears the mark. Admins may join any account with a kept person by hand. A guest link's "as" person (ADR 0020)
// plays no part in any of it.
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm';
import { birthdayOf, dropBirthday, renameBirthday, setBirthday } from '../celebrations/birthdays';
import { addDays } from '../celebrations/dates';
import type { Db } from '../db/open';
import { asDb } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { noticeId, type Notice } from '../notices/notices';
import { nameSkeleton } from '../guests/guests';
import { homeOf, inCircle, seenBy, stewards } from './circles';
import { addPerson, getPerson, keepersOf, keepsFor, mustGetPerson, setManagers, settleKidWishes, type Person } from './people';

export interface KeptInput { name: string; birthday: string; keeperIds: string[]; circleIds: string[] }

/**
 * Someone without an account (`POST /people/kept`, both modes), by any grown-up: a grown-up kept by whoever adds them
 * and the keepers named (people the adder sees), with their birthday, in the circles named (an admin: any; anyone
 * else: circles they steward, as on /circles/{id}/members), at most one of them a home, and in the circles that take
 * new people.
 */
export function addKept(db: Db, me: Person, i: KeptInput, today: string): Person {
  if (me.role === 'kid') throw new Refused(403, 'kept_by_grown_up');
  const seen = seenBy(db, me);
  if (i.keeperIds.some((m) => !seen.has(m))) throw new Refused(400, 'manager_not_in_household');
  const circles = [...new Set(i.circleIds)].map((id) => db.select().from(t.circle).where(eq(t.circle.id, id)).get());
  // a circle the adder is not in reads as one that does not exist, as on /circles (ADR 0018); one they are in but do
  // not steward is theirs to read, not to set (ADR 0018 "Who edits": admins and its stewards set its people)
  if (circles.some((c) => !c || (me.role !== 'admin' && !inCircle(db, me.id, c.id)))) throw new Refused(404, 'no_such_circle');
  if (me.role !== 'admin' && circles.some((c) => !stewards(db, me, c!.id))) throw new Refused(403, 'circle_admins_stewards');
  const homes = circles.filter((c) => c!.kind === 'home');
  if (homes.length > 1) throw new Refused(409, 'circle_one_home');
  let id = '';
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    const p = addPerson(tx, { name: i.name, role: 'adult', kept: true }, homes[0]?.id);
    id = p.id;
    for (const c of circles) tx.insert(t.circleMember).values({ circleId: c!.id, personId: p.id, steward: 0 }).onConflictDoNothing().run();
    setManagers(tx, p.id, [me.id, ...i.keeperIds]);
    setBirthday(tx, me, p.id, i.birthday, today);
  });
  return getPerson(db, id)!;
}

/**
 * Whether a new account's name matches a kept person's: the same letters (`nameSkeleton`: case, accents and look-alikes
 * aside), or a kept person known by one name that is the account's first ("Ada" and "Ada Lovelace"). A name nobody
 * gave matches nothing.
 */
export function namesMatch(keptName: string, accountName: string): 'same' | 'first' | null {
  const k = nameSkeleton(keptName);
  const a = nameSkeleton(accountName);
  if (!k || !a) return null;
  if (k === a) return 'same';
  return !k.includes(' ') && a.split(' ')[0] === k ? 'first' : null;
}

/**
 * On a new account's first request (auth/hook.ts): under HomersLab when the edge first brings them, standalone their
 * session's first request. When their name matches a kept person who was here before them, that one is marked as
 * theirs to answer about, and their keepers and the admins are told (`same_person`, at the next tick: `samePersonAsked`
 * says who). The same name exactly comes before a first name alone; then the person kept longest.
 */
export function askSamePerson(db: Db, account: Person, day: string, now = new Date()): void {
  if (account.kept === 1 || account.joinCandidateOf) return;
  const found = db.select().from(t.person).where(and(eq(t.person.kept, 1), ne(t.person.id, account.id))).all()
    .flatMap((k) => {
      const how = k.createdAt <= account.createdAt ? namesMatch(k.name, account.name) : null;
      return how ? [{ k, how }] : [];
    })
    .sort((a, b) => Number(a.how !== 'same') - Number(b.how !== 'same') || a.k.createdAt.localeCompare(b.k.createdAt));
  const k = found[0]?.k;
  if (!k) return;
  db.transaction((tx) => {
    tx.update(t.person).set({ joinCandidateOf: k.id }).where(eq(t.person.id, account.id)).run();
    // as the push queue's `tell` writes it (push.ts): one durable row, its people found at the tick
    tx.insert(t.pendingNotice).values({ id: randomUUID(), kind: 'same_person', subjectId: account.id, day, again: 0, people: null, createdAt: now.toISOString() }).run();
  });
  account.joinCandidateOf = k.id;
}

/** Who is asked about an account: the keepers of the kept person it may be (the admins while none is set) and the admins. */
export function samePersonAsked(db: Db, accountId: string): string[] {
  const a = getPerson(db, accountId);
  const k = a?.joinCandidateOf ? getPerson(db, a.joinCandidateOf) : undefined;
  if (!a || !k || k.kept !== 1) return [];
  const admins = db.select({ id: t.person.id }).from(t.person).where(eq(t.person.role, 'admin')).all().map((p) => p.id);
  return [...new Set([...keepersOf(db, k), ...admins])].filter((id) => id !== a.id);
}

/** Whether `me` answers "the same person?" for the kept person `kept`: an admin, or one of their keepers. */
export const answersSame = (db: Db, me: Pick<Person, 'id' | 'role'>, kept: Person): boolean =>
  kept.kept === 1 && me.id !== kept.id && (me.role === 'admin' || keepsFor(db, me, kept));

/** The accounts waiting for an answer about a kept person, for whoever answers it; none for anyone else. */
export function askedAbout(db: Db, me: Pick<Person, 'id' | 'role'>, kept: Person): Person[] {
  if (!answersSame(db, me, kept)) return [];
  return db.select().from(t.person).where(eq(t.person.joinCandidateOf, kept.id)).all().filter((a) => a.id !== me.id);
}

/**
 * No: the account is someone else. Its mark goes (it is asked about once, on its first request), and the birthday gate
 * meets it at its next request.
 */
export function notSamePerson(db: Db, me: Person, keptId: string, accountId: string): void {
  const k = mustGetPerson(db, keptId);
  if (!answersSame(db, me, k)) throw new Refused(403, 'join_admins_keepers');
  const a = getPerson(db, accountId);
  if (!a || a.joinCandidateOf !== k.id) throw new Refused(409, 'join_not_asked');
  db.update(t.person).set({ joinCandidateOf: null }).where(eq(t.person.id, a.id)).run();
}

/** How `joinPeople` carries each column that names a person (`JOIN_RULES`). */
export type JoinHow =
  /** to the kept row */
  | 'move'
  /** to the kept row, unless the kept row has the same already (a key would repeat): then the account's goes */
  | 'merge'
  /** the kept row's, when it has one; the account's otherwise */
  | 'keptFirst'
  /** handled on its own, before the rest (the comment says how) */
  | 'own';

/**
 * Every column that names a person by a foreign key, and the text columns that name one by id without a key, and how
 * a join carries it. test/kept.test.ts reads every foreign key to `person` from the database and fails when one is
 * missing here, so a new table cannot be forgotten. Columns holding a JSON list of ids are in `JOIN_JSON`.
 */
export const JOIN_RULES: Record<string, JoinHow> = {
  // a kid's parents, or a kept person's keepers: the kept row's stay, the account's join them (`own`: none is the
  // person themselves; a grown-up with an account has none, below)
  'manager.kid_id': 'own',
  'manager.manager_id': 'own',
  // circles: the kept row's stay; the account's join them, but a second home (a person is in one at most)
  'circle_member.person_id': 'own',
  'passkey_reset.person_id': 'move',
  'passkey_reset.asked_by': 'move',
  'passkey_reset.approved_by': 'move',
  'passkey_reset.done_by': 'move',
  // the sign-in: passkeys and sessions, so the newcomer stays signed in (standalone); the edge id is the person's own column
  'passkey.person_id': 'move',
  'passkey.invited_by': 'move',
  'session.person_id': 'move',
  'invite.person_id': 'move',
  'invite.created_by': 'move',
  'invite.invited_by': 'move',
  'celebration.host_id': 'move',
  // the kept row keeps its birthday: the account's goes (its wishes for it move to the kept one's), else it moves
  'celebration.birthday_of': 'own',
  'celebration_person.person_id': 'merge',
  'day_plan.asked_by': 'move',
  'day_answer.person_id': 'merge',
  // the account's wishes join the list after the kept row's (`own`: positions)
  'wish.person_id': 'own',
  'wish.added_by': 'move',
  'wish.removed_by': 'move',
  'wish.decided_by': 'move',
  // "I'll get it myself" (slice 5.1c): the account's holds are the kept person's; one on their own list went above
  'wish.hold_for': 'move',
  'profile.person_id': 'keptFirst',
  'claim.giver_id': 'move',
  // giving a claim with its giver (slice 5.4): someone kept is never added, so the account's rows move
  'claim_with.person_id': 'merge',
  'claim_with.added_by': 'move',
  'group_gift.organizer_id': 'move',
  'share.giver_id': 'move',
  'share_change.giver_id': 'move',
  'draw.created_by': 'move',
  'draw_participant.person_id': 'move',
  // a share link of the kept person's made by the account would be the person's own: revoked (`own`)
  'guest_link.person_id': 'move',
  'guest_link.created_by': 'own',
  // a question, an idea or a reminder the account had about the kept person would be about themselves: they go (`own`)
  'question.person_id': 'move',
  'question.asker_id': 'own',
  'idea.person_id': 'move',
  'idea.author_id': 'own',
  // a kid's note of a gift (slice 4.6c) between the account and the kept person would be for themselves: it goes (`own`)
  'kid_gift.kid_id': 'own',
  'kid_gift.for_id': 'move',
  // what someone calls them, and what they call others (slice 4.7): the kept row's first; one either had for the
  // other would name themselves, which the CHECK leaves behind (`merge` ignores it) and the join then drops
  'nickname.viewer_id': 'merge',
  'nickname.person_id': 'merge',
  // a notice's id names its person and subject: renameNotices gives them the kept person's first
  'notice.person_id': 'move',
  'notice.about_id': 'move',
  'push_subscription.person_id': 'move',
  'calendar_feed.person_id': 'keptFirst',
  'reminder.person_id': 'own',
  'reminder.about_id': 'merge',
  'thank_you.written_by': 'move',
  'pending_push.person_id': 'merge',
  // the account's own question goes with it
  'person.join_candidate_of': 'own',
  // history follows the person (no foreign key: `subject_id` names other things too, never by a person's id)
  'audit.actor_id': 'move',
  'audit.subject_id': 'move',
  // a notice about the account (`new_admin`, `same_person`), made or still to be made: about the person now (no
  // foreign key, as for audit: a subject is a person, a wish, an audit row… by its own id)
  'notice.subject_id': 'move',
  'pending_notice.subject_id': 'move',
};

/**
 * The columns holding a JSON list of person ids (no foreign key can say so): the account's id becomes the kept one's,
 * once, in order. A draw's veil (draws.ts `veil`) keeps the gifts its people made each other unnamed; a notice still to
 * be made (`pending_notice.people`) names whom it tells. test/kept.test.ts checks each names a real column.
 */
export const JOIN_JSON = ['draw_veil.people_json', 'pending_notice.people'] as const;

/** One column of JOIN_JSON carried. The names are ours, never input. */
function carryJson(db: Db, table: string, column: string, keptId: string, accountId: string): void {
  const tbl = sql.identifier(table);
  const col = sql.identifier(column);
  const rows = db.all<{ id: number; v: string }>(sql`SELECT rowid AS id, ${col} AS v FROM ${tbl} WHERE instr(${col}, ${JSON.stringify(accountId)}) > 0`);
  for (const r of rows) {
    const ids = JSON.parse(r.v) as string[];
    if (!ids.includes(accountId)) continue;
    const next = [...new Set(ids.map((x) => (x === accountId ? keptId : x)))].sort();
    db.run(sql`UPDATE ${tbl} SET ${col} = ${JSON.stringify(next)} WHERE rowid = ${r.id}`);
  }
}

/**
 * The day a notice's id was made with (notices.ts `noticeId`): its own day, or for a reminder, which is kept on the day
 * it was told, the day its celebration came (at most 60 days later, a year at the very most); null when none fits.
 */
function idDay(n: Pick<Notice, 'id' | 'personId' | 'kind' | 'subjectId' | 'day'>): string | null {
  const reach = n.kind === 'remind' ? 366 : 0;
  for (let i = 0; i <= reach; i++) {
    const day = addDays(n.day, i);
    if (noticeId(n.personId, n.kind, n.subjectId, day) === n.id) return day;
  }
  return null;
}

/**
 * The notices of the account and about it (`subject_id`) take the ids they would have had as the kept person's, before
 * JOIN_RULES moves them: the same news told again later is then made once (`tell` finds it), not listed twice. One the
 * kept person already has is the same news: the account's copy goes. One whose day cannot be found keeps its id.
 */
function renameNotices(db: Db, keptId: string, accountId: string): void {
  const rows = db.select().from(t.notice).where(or(eq(t.notice.personId, accountId), eq(t.notice.subjectId, accountId))).all();
  const as = (id: string) => (id === accountId ? keptId : id);
  for (const n of rows) {
    const day = idDay(n);
    if (day === null) continue;
    const id = noticeId(as(n.personId), n.kind, as(n.subjectId), day);
    if (id === n.id) continue;
    if (db.select({ id: t.notice.id }).from(t.notice).where(eq(t.notice.id, id)).get()) db.delete(t.notice).where(eq(t.notice.id, n.id)).run();
    else db.update(t.notice).set({ id }).where(eq(t.notice.id, n.id)).run();
  }
}

/** One column of JOIN_RULES carried (`move`, `merge`, `keptFirst`). The names are ours, never input. */
function carry(db: Db, table: string, column: string, how: Exclude<JoinHow, 'own'>, keptId: string, accountId: string): void {
  const tbl = sql.identifier(table);
  const col = sql.identifier(column);
  if (how === 'keptFirst' && db.get<{ n: number }>(sql`SELECT count(*) AS n FROM ${tbl} WHERE ${col} = ${keptId}`).n > 0) {
    db.run(sql`DELETE FROM ${tbl} WHERE ${col} = ${accountId}`);
    return;
  }
  db.run(how === 'move' ? sql`UPDATE ${tbl} SET ${col} = ${keptId} WHERE ${col} = ${accountId}` : sql`UPDATE OR IGNORE ${tbl} SET ${col} = ${keptId} WHERE ${col} = ${accountId}`);
  if (how !== 'move') db.run(sql`DELETE FROM ${tbl} WHERE ${col} = ${accountId}`);
}

/**
 * Yes, the same person: the account joins the kept row, in one transaction (`JOIN_RULES` says how each column goes).
 * The kept row stays, with its birthday, parents (while a kid), wishes, profile and circles; it takes the account's
 * name, role and sign-in (edge id, passkeys, sessions), its settings where the account chose one, and everything the
 * account made; then the account's row goes. Refused while the account has a gift on one of the kept person's wishes
 * (they would be giving to themselves) or both are in one draw (two names drawn for one person).
 */
export function joinPeople(db: Db, keptId: string, accountId: string, now = new Date()): void {
  db.transaction((tx0) => {
    const tx = asDb(tx0);
    const k = mustGetPerson(tx, keptId);
    const a = mustGetPerson(tx, accountId);
    if (k.kept !== 1) throw new Refused(409, 'join_not_kept');
    if (a.kept === 1 || a.id === k.id) throw new Refused(409, 'join_account');
    const theirs = tx.select({ id: t.wish.id }).from(t.wish).where(eq(t.wish.personId, k.id));
    const gives = tx.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.giverId, a.id), inArray(t.claim.wishId, theirs))).get()
      ?? tx.select({ id: t.claimWith.id }).from(t.claimWith).innerJoin(t.claim, eq(t.claim.id, t.claimWith.claimId))
        .where(and(eq(t.claimWith.personId, a.id), inArray(t.claim.wishId, theirs))).get()
      ?? tx.select({ id: t.share.id }).from(t.share).where(and(eq(t.share.giverId, a.id), inArray(t.share.wishId, theirs))).get()
      ?? tx.select({ id: t.groupGift.wishId }).from(t.groupGift).where(and(eq(t.groupGift.organizerId, a.id), inArray(t.groupGift.wishId, theirs))).get();
    if (gives) throw new Refused(409, 'join_own_gift');
    const drawsOf = (id: string) => new Set(tx.select({ d: t.drawParticipant.drawId }).from(t.drawParticipant).where(eq(t.drawParticipant.personId, id)).all().map((r) => r.d));
    const kd = drawsOf(k.id);
    if ([...drawsOf(a.id)].some((d) => kd.has(d))) throw new Refused(409, 'join_same_draw');

    // the person's own columns: the edge id first (it is unique), then the rest
    tx.update(t.person).set({ externalId: null }).where(eq(t.person.id, a.id)).run();
    const own = <T>(x: T | null, y: T | null) => x ?? y;
    tx.update(t.person).set({
      externalId: a.externalId, name: a.name, role: a.role, lastSeenAt: a.lastSeenAt, seenWeekBefore: a.seenWeekBefore,
      adminUntil: a.adminUntil, drawsSealedAt: a.drawsSealedAt, adminSince: a.adminSince,
      language: own(a.language, k.language), timeZone: own(a.timeZone, k.timeZone), currency: own(a.currency, k.currency),
      timeZoneAuto: a.timeZone !== null ? a.timeZoneAuto : k.timeZoneAuto, displayName: own(a.displayName, k.displayName),
      nightPush: a.nightPush, kidNotices: a.kidNotices, kept: 0, joinCandidateOf: null,
      // the age stays hidden when either side hid it: the account's choice (slice 4.3) holds over the kept row's
      // birth year, and a keeper's choice for the kept person is not undone by an account that never set one
      showAge: Math.min(a.showAge, k.showAge),
    }).where(eq(t.person.id, k.id)).run();
    if (a.name !== k.name) renameBirthday(tx, k.id, k.name);

    // manager: the account's keepers and kids join the kept row's; nobody keeps themselves
    tx.run(sql`UPDATE OR IGNORE manager SET kid_id = ${k.id} WHERE kid_id = ${a.id} AND manager_id <> ${k.id}`);
    tx.run(sql`UPDATE OR IGNORE manager SET manager_id = ${k.id} WHERE manager_id = ${a.id} AND kid_id <> ${k.id}`);
    tx.delete(t.manager).where(or(eq(t.manager.kidId, a.id), eq(t.manager.managerId, a.id))).run();
    // circles: the kept row's home stays; the account's other circles join
    const home = homeOf(tx, k.id);
    if (home) {
      const homes = tx.select({ id: t.circle.id }).from(t.circle).where(eq(t.circle.kind, 'home'));
      tx.delete(t.circleMember).where(and(eq(t.circleMember.personId, a.id), inArray(t.circleMember.circleId, homes))).run();
    }
    // a circle both are in: the kept row's stays, a steward when either was one
    tx.run(sql`UPDATE circle_member SET steward = 1 WHERE person_id = ${k.id} AND steward = 0
      AND circle_id IN (SELECT circle_id FROM circle_member WHERE person_id = ${a.id} AND steward = 1)`);
    carry(tx, 'circle_member', 'person_id', 'merge', k.id, a.id);
    // the birthday: the kept row's, the account's wishes for its own moving to it; else the account's becomes theirs
    const kb = birthdayOf(tx, k.id);
    const ab = birthdayOf(tx, a.id);
    if (kb && ab) {
      tx.update(t.wish).set({ celebrationId: kb.id }).where(and(eq(t.wish.personId, a.id), eq(t.wish.celebrationId, ab.id))).run();
      // gone when it was theirs alone; one shared with others or with a draw stays, as nobody's birthday
      dropBirthday(tx, a.id);
      tx.update(t.celebration).set({ birthdayOf: null }).where(eq(t.celebration.birthdayOf, a.id)).run();
    } else tx.update(t.celebration).set({ birthdayOf: k.id }).where(eq(t.celebration.birthdayOf, a.id)).run();
    // who is celebrated (slice 6.1, the review's third finding): before the generic merge keeps the kept row's role, the
    // person is celebrated wherever the account was, and always on their own birthday (one merged into another too)
    tx.run(sql`UPDATE celebration_person SET role = 'celebrated' WHERE person_id = ${k.id} AND role = 'joins' AND (
      celebration_id IN (SELECT celebration_id FROM celebration_person WHERE person_id = ${a.id} AND role = 'celebrated')
      OR celebration_id IN (SELECT id FROM celebration WHERE birthday_of = ${k.id})
      OR celebration_id IN (SELECT merged_into FROM celebration WHERE birthday_of = ${k.id} AND merged_into IS NOT NULL))`);
    // wishes: the account's after the kept row's, in their order (a tombstone keeps no position)
    const last = tx.select({ p: max(t.wish.position) }).from(t.wish).where(and(eq(t.wish.personId, k.id), inArray(t.wish.state, t.WISH_LIVE))).get()?.p ?? -1;
    tx.update(t.wish).set({ personId: k.id, position: sql`${t.wish.position} + ${last + 1}` }).where(eq(t.wish.personId, a.id)).run();
    // a share link of the kept person's by the account would be their own: stopped; any other moves
    tx.update(t.guestLink).set({ revokedAt: now.toISOString() }).where(and(eq(t.guestLink.createdBy, a.id), eq(t.guestLink.personId, k.id), isNull(t.guestLink.revokedAt))).run();
    tx.update(t.guestLink).set({ createdBy: k.id }).where(eq(t.guestLink.createdBy, a.id)).run();
    // what the account asked, thought, noted (a kid's "I'm making something") or set a reminder about for the kept
    // person, or the kept person noted for the account: about themselves now, so it goes
    tx.delete(t.question).where(and(eq(t.question.askerId, a.id), eq(t.question.personId, k.id))).run();
    tx.update(t.question).set({ askerId: k.id }).where(eq(t.question.askerId, a.id)).run();
    tx.delete(t.idea).where(and(eq(t.idea.authorId, a.id), eq(t.idea.personId, k.id))).run();
    tx.update(t.idea).set({ authorId: k.id }).where(eq(t.idea.authorId, a.id)).run();
    tx.delete(t.kidGift).where(or(and(eq(t.kidGift.kidId, a.id), eq(t.kidGift.forId, k.id)), and(eq(t.kidGift.kidId, k.id), eq(t.kidGift.forId, a.id)))).run();
    tx.update(t.kidGift).set({ kidId: k.id }).where(eq(t.kidGift.kidId, a.id)).run();
    tx.delete(t.reminder).where(and(eq(t.reminder.personId, a.id), eq(t.reminder.aboutId, k.id))).run();
    carry(tx, 'reminder', 'person_id', 'merge', k.id, a.id);
    // the questions still open about the kept person (other accounts that matched) go with its being kept: a mark only
    // ever names someone kept (people.ts `asThePerson`); those accounts meet the birthday gate at their next request
    tx.update(t.person).set({ joinCandidateOf: null }).where(or(eq(t.person.joinCandidateOf, a.id), eq(t.person.joinCandidateOf, k.id))).run();
    // the account's suggestions for the kept person's list are the person's own wishes now: listed (a kid's waits for a
    // parent), not left among the suggestions for them to say yes to; the generic `wish.added_by` move follows
    const at = now.toISOString();
    // (nobody gets their own wish: a hold of theirs on one goes, slice 5.1c)
    tx.update(t.wish).set({ state: a.role === 'kid' ? 'awaiting_parent' : 'listed', decidedAt: at, decidedBy: k.id, updatedAt: at, holdFor: null })
      .where(and(eq(t.wish.personId, k.id), eq(t.wish.addedBy, a.id), eq(t.wish.state, 'suggested'))).run();
    tx.update(t.wish).set({ holdFor: null }).where(and(eq(t.wish.personId, k.id), eq(t.wish.holdFor, a.id))).run();

    renameNotices(tx, k.id, a.id);
    for (const [key, how] of Object.entries(JOIN_RULES)) {
      if (how === 'own') continue;
      const [table, column] = key.split('.') as [string, string];
      carry(tx, table, column, how, k.id, a.id);
    }
    for (const key of JOIN_JSON) {
      const [table, column] = key.split('.') as [string, string];
      carryJson(tx, table, column, k.id, a.id);
    }

    // a grown-up with an account keeps no keepers; a kid who has become one lists the wishes that waited for a parent
    if (a.role !== 'kid') tx.delete(t.manager).where(eq(t.manager.kidId, k.id)).run();
    if (a.role !== 'kid' && k.role === 'kid') settleKidWishes(tx, k.id);
    tx.delete(t.person).where(eq(t.person.id, a.id)).run();
  });
}
