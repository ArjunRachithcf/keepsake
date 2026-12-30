// What is new for a person (ADR 0010): in the app, and by a Web Push that says only "Something new in Keepsake".
//
// A notice is a pointer: its kind and what it is about (a celebration, a question, a thank-you), never its content.
// The view layer builds each from what its person may see when they read it, through the same rules as every other
// answer, and drops one that no longer points at anything they may see.
//
// Only things the person may know make a notice, so neither the notices nor the pushes (whether one comes, when)
// follow a gift, an idea, a question on its way or its asker, someone else's reminder, or whom anyone drew:
// - `question`: a question reached its person (a kid's: their parents), an anonymous one at the morning batch, a named
//   one at the next tick (slice 5.6);
// - `answered`: the person would rather not answer the caller's question, at the morning batch;
// - `answer_posted`: an answer the reader reads (slice 5.6), told at the next tick to everyone who reads it but those who
//   answer for its person; for a named answer opened later to everyone giving, to them but not its asker again;
// - `draw`: names were drawn, drawn again, or the draw went back to not drawn, for its people;
// - `remind`: a celebration is coming (theirs, a week before; or someone's they asked "Remind me" about), told at the
//   first batch inside that lead time, so one set late, or a batch missed, still comes once (slice 1.6);
// - `reveal`: a draw's reveal date has come, for its people and its host;
// - `say_thanks`: gifts reached their person (after the celebration, as `GET /home` `thanks` shows them);
// - `thanked`: someone thanked the caller for a gift the caller gave;
// - `same_person`: a new account's name matched a kept person's (slice 4.5), to their keepers and the admins;
// - `kid_did`: a kid of the caller's did something alone, first a wish removed (slice 4.6a, notices/kid-did.ts);
// - `claim_lost`: a wish the caller has a gift on left its kid's list (slice 4.6a), or, from slice 5.1b, any listed wish
//   its person or a keeper removed, at the morning batch;
// - `suggestion_declined`, `suggestion_approved`: a no to a wish the caller suggested, or the yes that listed it, at the
//   morning batch (slice 5.1b, notices/outcomes.ts);
// - `wish_declined`, `wish_approved`: a parent's no or yes to the caller's wish that waited for one (slice 5.1b).
// - `give_check`: the caller's claim, after its day: "Still giving it?", or for a posted gift "Did it arrive?" (slice 5.3),
//   at the morning batch, once each time it is asked.
// - `giving_with`: a claim's giver added the caller to give it with them (slice 5.4), at the next tick, while they do.
// - `date_needed`: a celebration the caller may change moves every year and has no date for its next time (slice 6.2a),
//   at the morning batch about 60 days ahead, while that is so.
// - `festival_offer`: a yearly celebration the caller may change looks like a festival whose date moves (slice 6.2b):
//   "This looks like Easter. Let the date move?", once, at the morning batch, while it is not answered.
// Someone kept (no account, slice 4.5) is told nothing.
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { Db } from '../db/open';
import * as t from '../db/schema';

export type Notice = typeof t.notice.$inferSelect;
export type NoticeKind = Notice['kind'];

/** One id per (person, kind, subject, day): the same notice is made once, however often the batch runs. */
export const noticeId = (personId: string, kind: NoticeKind, subjectId: string, day: string) =>
  createHash('sha256').update(`keepsake-notice:v1:${personId}:${kind}:${subjectId}:${day}`).digest('base64url').slice(0, 22);

/** At most this many notices are listed, and none older than this many days are kept. */
export const MAX_LISTED = 100;
export const KEEP_DAYS = 120;
/** A notice is new for this many days at most, read or not (slice 1.6): older ones are earlier news. */
export const NEW_DAYS = 7;

/**
 * Tells these people about one thing. Returns those it was new for (only they get a push). `day`: the day of the
 * thing itself (when the question arrived, the day a celebration comes), so a batch run again later finds it made.
 * `toldOn`: the day kept with it when that is not `day` (a reminder is kept on the day it is told, so it is listed with
 * that day's news and is no longer new a week later, while its id holds the celebration's day: one per time it comes).
 */
export function tell(db: Db, personIds: Iterable<string>, kind: NoticeKind, subjectId: string, day: string, o: { aboutId?: string | null; again?: boolean; toldOn?: string } = {}): string[] {
  const told: string[] = [];
  const ids = [...new Set(personIds)];
  // Someone kept has no account (slice 4.5, ADR 0018): no notices; their keepers are told where it concerns them.
  const kept = new Set(ids.length ? db.select({ id: t.person.id }).from(t.person).where(and(inArray(t.person.id, ids), eq(t.person.kept, 1))).all().map((p) => p.id) : []);
  for (const personId of ids) {
    if (kept.has(personId)) continue;
    const q = db.insert(t.notice).values({ id: noticeId(personId, kind, subjectId, day), personId, kind, subjectId, aboutId: o.aboutId ?? null, day: o.toldOn ?? day });
    // `again`: a draw drawn again the same day is news again (unread, and a push).
    const r = o.again ? q.onConflictDoUpdate({ target: t.notice.id, set: { readAt: null } }).run() : q.onConflictDoNothing().run();
    if (r.changes) told.push(personId);
  }
  return told;
}

/**
 * A person's notices, newest first: at most `limit` of them, or all that are kept (`null`, for `GET /notices`, which cuts
 * at `MAX_LISTED` only after dropping those that point at nothing, so they never push the others out: 4.6a review).
 */
export function noticesOf(db: Db, personId: string, limit: number | null = MAX_LISTED): Notice[] {
  const q = db.select().from(t.notice).where(eq(t.notice.personId, personId)).orderBy(desc(t.notice.day), t.notice.id);
  return (limit === null ? q : q.limit(limit)).all();
}

/** The caller has seen their notices ("Mark seen"), or followed one of them (`id`: that one only; another's id changes nothing). */
export function markRead(db: Db, personId: string, now = new Date(), id?: string): void {
  db.update(t.notice).set({ readAt: now.toISOString() })
    .where(and(eq(t.notice.personId, personId), isNull(t.notice.readAt), id === undefined ? undefined : eq(t.notice.id, id))).run();
}

export function pruneNotices(db: Db, oldest: string): void {
  db.delete(t.notice).where(lt(t.notice.day, oldest)).run();
}

/** Drawn, drawn again, or back to not drawn: one stamp per draw, compared before and after a change (data.ts). */
export type DrawStamps = Map<string, string>;
export function drawStamps(db: Db): DrawStamps {
  return new Map(db.select({ id: t.draw.id, drawnAt: t.draw.drawnAt, redrawnAt: t.draw.redrawnAt }).from(t.draw).all()
    .map((d) => [d.id, `${d.drawnAt ?? ''}|${d.redrawnAt ?? ''}`]));
}
/**
 * The draws whose names were drawn, drawn again or cleared between two stamps, with their people (persons only:
 * guests have no notices) and celebration. A draw that went entirely tells nobody.
 */
export function drawsChanged(db: Db, before: DrawStamps): { celebrationId: string; people: string[] }[] {
  const after = drawStamps(db);
  const ids = [...after].filter(([id, s]) => (before.get(id) ?? '|') !== s).map(([id]) => id);
  if (!ids.length) return [];
  const draws = db.select({ id: t.draw.id, celebrationId: t.draw.celebrationId }).from(t.draw).where(inArray(t.draw.id, ids)).all();
  const ps = db.select({ drawId: t.drawParticipant.drawId, personId: t.drawParticipant.personId }).from(t.drawParticipant)
    .where(and(inArray(t.drawParticipant.drawId, ids), eq(t.drawParticipant.kind, 'person'))).all();
  return draws.map((d) => ({ celebrationId: d.celebrationId, people: ps.filter((p) => p.drawId === d.id && p.personId).map((p) => p.personId!) }));
}
