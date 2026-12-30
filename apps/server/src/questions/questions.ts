// Questions (spec §3, ADR 0008, ADR 0019): a giver asks a person one question about their wishes; one answer, no chat.
// Anonymous unless its asker signs it (a named question, below).
//
// - The asker is kept (so they find theirs and so the limits hold). For an anonymous question nothing here returns
//   it: `isAsker` compares it with the caller and says yes or no, and only the view layer asks (for "yours"), never for
//   anyone but the caller. A named question's asker is the exception: `readsAsker` lets those who answer for its
//   person read it (as `from`), and `toldOfAnswer` compares it with each member of the household to tell an answer
//   kept for its asker to that asker.
// - Delivery: 08:00 household time on the day after it was asked (`deliveryOf`), computed when read. Until then only
//   its asker sees it, so when a question shows up says nothing about who was online. Ids are random, not ULIDs, so
//   no id carries the moment it was asked.
// - Who asks: grown-ups (not the person, not a kid's own parent: they keep the kid's list) and guests with a link to
//   the person. A question to a kid goes to the kid's parents, who answer it (the kid does not see questions).
// - Who sees an anonymous one once delivered: the person (to answer), and everyone giving to them (grown-ups, guests
//   with a link to them), without its asker; its asker sees theirs marked "yours". A declined one only its asker.
// - Admins remove an abusive one; that says nothing about the asker either (audited as who removed which question).
// - Named questions (slice 5.6, ADR 0019): a grown-up of the household may sign one. It is delivered at once to whoever
//   answers for the person, who reads the asker's name (and nobody else does); the answerer chooses whom the answer is
//   for: only the asker, or everyone giving. Until it is answered for everyone giving, other givers do not see it.
// - Answers at once (ADR 0019, amending 0008 and 0010): an answer is told at the next tick to everyone who reads it but
//   those who answer for the person (`toldOfAnswer`), a set that is the same whoever asked. One who answers for the
//   person, or an admin who reads the answer, may change or delete it (audited); a deleted answer leaves the question
//   open again with no trace of its words.
import { BATCH_HOUR } from '@keepsake/contracts';
import { and, count, eq, inArray, lte } from 'drizzle-orm';
import { ulid } from 'ulid';
import { asDb, type Db } from '../db/open';
import * as t from '../db/schema';
import { randomId } from '../auth/tokens';
import { addDays, atHour, today } from '../celebrations/dates';
import { Refused } from '../errors';
import { sees } from '../household/circles';
import { getPerson, household, isKeptOrKid, keepsFor, mustGetPerson, type Person } from '../household/people';
import { addWish, type WishInput } from '../wishes/wishes';

export type Question = typeof t.question.$inferSelect;
/** Who asks: someone of the household, or a guest (their link). */
export type Asker = { personId: string } | { guestId: string };
export type AnswerTo = t.QuestionAnswerTo;
export const isNamed = (q: Pick<Question, 'kind'>) => q.kind === 'named';
/** Whom an answer is for: a named question's as its answerer chose; an anonymous one's always everyone giving. */
export const answerToOf = (q: Pick<Question, 'kind' | 'answerTo'>): AnswerTo => (isNamed(q) ? q.answerTo ?? 'asker' : 'givers');

/**
 * Open questions one asker may have waiting for one person, and delivered open ones a person may have waiting in all
 * (only delivered ones count: anyone may see those, so the refusal tells nobody about questions still on their way).
 */
export const MAX_OPEN_PER_ASKER = 3; // the messages say these numbers
export const MAX_OPEN_PER_PERSON = 30;
export { BATCH_HOUR };

/** When a question asked at `at` reaches its person: 08:00 household time the next day. */
export const deliveryOf = (at: Date, timeZone: string): Date => atHour(addDays(today(timeZone, at), 1), BATCH_HOUR, timeZone);
export const isDelivered = (q: Pick<Question, 'deliverAt'>, now: Date) => q.deliverAt <= now.toISOString();
/** Whether the caller asked it. The only reading of the asker, and it answers only about the caller. */
export const isAsker = (q: Pick<Question, 'askerId' | 'askerGuestId'>, who: Asker) =>
  'personId' in who ? q.askerId !== null && q.askerId === who.personId : q.askerGuestId !== null && q.askerGuestId === who.guestId;

/** Who answers a person's questions: the person (a grown-up), a kid's parents, or a kept person's keepers (slice 4.5). */
export function answersFor(db: Db, me: Pick<Person, 'id' | 'role'>, person: Pick<Person, 'id' | 'role' | 'kept'>): boolean {
  return isKeptOrKid(person) ? keepsFor(db, me, person) : me.id === person.id;
}
/** Who sees a person's delivered questions as a giver: grown-ups other than the person. */
export const givesTo = (me: Pick<Person, 'id' | 'role'>, personId: string) => me.role !== 'kid' && me.id !== personId;

/** What a household viewer may see of a question: theirs always; once delivered, the answerers' and givers' (not a declined one). */
/** `asAsker: false`: as anyone else sees it, the viewer's own included (a sealed viewer's, Gate re-attack R2). */
export function seesQuestion(db: Db, me: Person, q: Question, now: Date, o: { asAsker?: boolean } = {}): boolean {
  // A kid never asks and sees no question, not even one answered for them (answers are for the givers).
  if (me.role === 'kid') return false;
  if (o.asAsker !== false && isAsker(q, { personId: me.id })) return true;
  if (!isDelivered(q, now)) return false;
  const p = getPerson(db, q.personId);
  if (!p) return false;
  if (answersFor(db, me, p)) return q.state === 'open' || q.state === 'answered';
  // A named question reaches the other givers only once answered for everyone giving (slice 5.6).
  if (isNamed(q)) return q.state === 'answered' && answerToOf(q) === 'givers' && givesTo(me, p.id);
  return q.state === 'answered' || (q.state === 'open' && givesTo(me, p.id));
}

/** Whether the viewer reads who asked: a named question, to whoever answers for its person (slice 5.6); nobody else. */
export function readsAsker(db: Db, me: Person, q: Question): boolean {
  if (!isNamed(q) || !q.askerId || me.role === 'kid') return false;
  const p = getPerson(db, q.personId);
  return Boolean(p && answersFor(db, me, p));
}

/** Who answers a person's questions, among everyone in the household: told of a question when it reaches them. */
export function answerersOf(db: Db, personId: string): string[] {
  const p = getPerson(db, personId);
  return p ? household(db).filter((m) => answersFor(db, m, p)).map((m) => m.id) : [];
}

/**
 * Who is told that a question was answered (ADR 0019, at the next tick): everyone in the household who sees its person
 * and reads the answer as anyone but its asker does, but those who answer for the person (they gave it). For a named
 * question answered for its asker only, that is its asker alone, whom the answerer read. For any other the set does not
 * depend on who asked: an anonymous question's asker is told only as one of the givers.
 */
export function toldOfAnswer(db: Db, questionId: string, now = new Date()): string[] {
  const q = get(db, questionId);
  const p = q && q.state === 'answered' ? getPerson(db, q.personId) : undefined;
  if (!q || !p) return [];
  return household(db).filter((m) => !answersFor(db, m, p) && sees(db, m, p)
    && (seesQuestion(db, m, q, now, { asAsker: false }) || (isNamed(q) && isAsker(q, { personId: m.id })))).map((m) => m.id);
}

export function questionsFor(db: Db, personIds: string[]): Question[] {
  return personIds.length ? db.select().from(t.question).where(inArray(t.question.personId, personIds)).all() : [];
}

/**
 * Asks a person a question. Returns its id. `named`: the asker signs it (a grown-up of the household only; slice 5.6):
 * delivered at once, so the moment it arrives tells the answerer nothing the name does not.
 */
export function ask(db: Db, timeZone: string, who: Asker & { role?: Person['role'] }, personId: string, text: string, now = new Date(), o: { named?: boolean } = {}): string {
  const p = mustGetPerson(db, personId);
  if (o.named && !('personId' in who)) throw new Refused(403, 'asks_grown_up');
  if ('personId' in who) {
    if (who.role === 'kid') throw new Refused(403, 'asks_grown_up');
    if (who.personId === p.id) throw new Refused(403, 'own_wish_ask');
    if (keepsFor(db, { id: who.personId, role: who.role ?? 'adult' }, p)) throw new Refused(403, 'keeper_knows');
  }
  const open = and(eq(t.question.personId, p.id), eq(t.question.state, 'open'));
  const mine = 'personId' in who ? eq(t.question.askerId, who.personId) : eq(t.question.askerGuestId, who.guestId);
  if ((db.select({ n: count() }).from(t.question).where(and(open, mine)).get()?.n ?? 0) >= MAX_OPEN_PER_ASKER) {
    throw new Refused(409, 'questions_waiting_yours');
  }
  // Only anonymous ones count toward the person's limit: everyone giving sees those once delivered (ADR 0008). A named
  // one is hidden from them until answered for everyone giving, so counting it would tell them it exists (5.6 review).
  const seenByAll = and(open, eq(t.question.kind, 'anonymous'), lte(t.question.deliverAt, now.toISOString()));
  if ((db.select({ n: count() }).from(t.question).where(seenByAll).get()?.n ?? 0) >= MAX_OPEN_PER_PERSON) {
    throw new Refused(409, 'questions_waiting_many');
  }
  const id = randomId();
  db.insert(t.question).values({
    id, personId: p.id, askerId: 'personId' in who ? who.personId : null, askerGuestId: 'guestId' in who ? who.guestId : null,
    text: text.trim(), askedAt: now.toISOString(), deliverAt: (o.named ? now : deliveryOf(now, timeZone)).toISOString(), state: 'open',
    kind: o.named ? 'named' : 'anonymous',
  }).run();
  return id;
}

const get = (db: Db, id: string) => db.select().from(t.question).where(eq(t.question.id, id)).get();

/** A delivered, open question the caller answers (the person, a kid's parent); 404 for one they cannot see. */
function answerable(db: Db, me: Person, id: string, now: Date): Question {
  const q = get(db, id);
  if (!q || !seesQuestion(db, me, q, now)) throw new Refused(404, 'no_such_question');
  const p = mustGetPerson(db, q.personId);
  if (!isDelivered(q, now) || !answersFor(db, me, p)) throw new Refused(403, 'answer_theirs');
  if (q.state !== 'open') throw new Refused(409, 'answered_already');
  return q;
}

/**
 * That a question was answered (or declined), ADR 0010: handed to the push queue the same way for every answer, guest
 * asker or not (PR #12 review, L6); the queue finds who is told at the tick (`askersOf` for a decline, `toldOfAnswer`
 * for an answer, slice 5.6). The id goes to their own notices and nowhere else: no answer carries it.
 */
export type TellAsker = () => void;
const tellAsker = (_q: Question, tellIt?: TellAsker) => { tellIt?.(); };

/** Who is told that a question was answered: its asker, if someone of the household (a guest has no inbox). */
export function askersOf(db: Db, questionId: string): string[] {
  const q = db.select({ askerId: t.question.askerId }).from(t.question).where(eq(t.question.id, questionId)).get();
  return q?.askerId ? [q.askerId] : [];
}

/** Whom a new answer is for: chosen on a named question (only its asker unless said); none on an anonymous one. */
function answerToFor(q: Question, to: AnswerTo | undefined): AnswerTo | null {
  if (!isNamed(q)) {
    if (to === 'asker') throw new Refused(400, 'answer_to_named');
    return null;
  }
  return to ?? 'asker';
}

export function answerQuestion(db: Db, me: Person, id: string, text: string, now = new Date(), tellIt?: TellAsker, to?: AnswerTo): string {
  const q = answerable(db, me, id, now);
  const answerTo = answerToFor(q, to);
  db.update(t.question).set({ state: 'answered', answer: text.trim(), answeredAt: now.toISOString(), answerTo }).where(eq(t.question.id, q.id)).run();
  tellAsker(q, tellIt);
  return q.personId;
}

export function declineQuestion(db: Db, me: Person, id: string, now = new Date(), tellIt?: TellAsker): string {
  const q = answerable(db, me, id, now);
  db.update(t.question).set({ state: 'declined', answeredAt: now.toISOString() }).where(eq(t.question.id, q.id)).run();
  tellAsker(q, tellIt);
  return q.personId;
}

/** "Add a wish instead": the wish joins their list (as the person or a kid's parent adds it) and answers the question. */
export function answerWithWish(db: Db, me: Person, id: string, i: WishInput, now = new Date(), tellIt?: TellAsker): string {
  const q = answerable(db, me, id, now);
  const wishId = db.transaction((tx0) => {
    const tx = asDb(tx0);
    const w = addWish(tx, me, q.personId, i);
    tx.update(t.question).set({ state: 'answered', answerWishId: w.id, answeredAt: now.toISOString(), answerTo: answerToFor(q, undefined) }).where(eq(t.question.id, q.id)).run();
    return w.id;
  });
  tellAsker(q, tellIt);
  return wishId;
}

/**
 * Its asker takes it back before it is delivered; an admin removes one they can see (abuse). Anyone else who can see
 * it gets a 403, anyone who cannot a 404. An admin's removal is audited (who removed which question, never who asked).
 */
export function removeQuestion(db: Db, me: Person, id: string, now = new Date()): void {
  const q = get(db, id);
  if (!q || !seesQuestion(db, me, q, now)) throw new Refused(404, 'no_such_question');
  const mine = isAsker(q, { personId: me.id });
  if (mine && !isDelivered(q, now)) {
    db.delete(t.question).where(eq(t.question.id, q.id)).run();
    return;
  }
  if (me.role !== 'admin') throw new Refused(mine ? 409 : 403, mine ? 'question_reached' : 'questions_admins_remove');
  db.transaction((tx) => {
    tx.delete(t.question).where(eq(t.question.id, q.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now.toISOString(), actorId: me.id, action: 'question_removed', subjectId: q.id }).run();
  });
}

/**
 * Who may change or delete an answer (slice 5.6): whoever answers for its person; an admin too, for moderation, but never
 * on a question they asked themselves (an answer given to them is not theirs to rewrite or remove; they may still remove
 * the whole question) and never whom it is for: only the answerer chooses that.
 */
function mayTouch(db: Db, me: Person, q: Question, o: { to?: boolean } = {}): boolean {
  if (me.role === 'kid') return false;
  if (answersFor(db, me, mustGetPerson(db, q.personId))) return true;
  return !o.to && me.role === 'admin' && !isAsker(q, { personId: me.id });
}

/**
 * An answer one may change or delete: one the caller reads, given, and `mayTouch` allows. One they cannot read is a 404,
 * as for none; one they read but may not change (or whose `to` they may not change) a 403.
 */
function editable(db: Db, me: Person, id: string, now: Date, o: { to?: boolean } = {}): Question {
  const q = get(db, id);
  if (!q || !seesQuestion(db, me, q, now)) throw new Refused(404, 'no_such_question');
  if (q.state !== 'answered') throw new Refused(409, 'no_answer_yet');
  if (!mayTouch(db, me, q, o)) throw new Refused(403, 'answer_theirs');
  return q;
}
export const mayEditAnswer = (db: Db, me: Person, q: Question): boolean => q.state === 'answered' && mayTouch(db, me, q);
/**
 * Whether the caller chooses whom a named answer is for: they answer for its person (5.6 review). Said by the server, so
 * an answerer who no longer reads the asker's name (they left, or a circle parts them) still may.
 */
export const choosesAnswerTo = (db: Db, me: Person, q: Question): boolean => q.state === 'answered' && isNamed(q) && mayTouch(db, me, q, { to: true });

/**
 * Changes an answer's words, or whom a named question's answer is for. Audited. Returns whether more people read it
 * now (a named answer opened to everyone giving), for whom the change is news, told as an answer is. Only new words
 * mark it changed ("Changed", `edited`): those a named answer is opened to never read it before, so for them it is not
 * changed (5.6 review). A patch that changes nothing writes nothing, not even an audit row.
 */
export function editAnswer(db: Db, me: Person, id: string, patch: { text?: string; to?: AnswerTo }, now = new Date()): { personId: string; widened: boolean } {
  const q = editable(db, me, id, now, { to: patch.to !== undefined });
  if (patch.text !== undefined && q.answer === null) throw new Refused(409, 'answer_is_wish');
  if (patch.to !== undefined && !isNamed(q)) throw new Refused(400, 'answer_to_named');
  const words = patch.text !== undefined && patch.text.trim() !== q.answer ? patch.text.trim() : undefined;
  const to = patch.to !== undefined && patch.to !== answerToOf(q) ? patch.to : undefined;
  if (words === undefined && to === undefined) return { personId: q.personId, widened: false };
  const widened = to === 'givers';
  db.transaction((tx) => {
    tx.update(t.question).set({ ...(words !== undefined ? { answer: words, answerEditedAt: now.toISOString() } : {}), ...(to ? { answerTo: to } : {}) })
      .where(eq(t.question.id, q.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now.toISOString(), actorId: me.id, action: 'answer_edited', subjectId: q.id }).run();
  });
  return { personId: q.personId, widened };
}

/**
 * Deletes an answer: the question is open again, its words (or the wish it pointed at; the wish stays on the list) gone
 * from every answer. Audited, never with what it said.
 */
export function removeAnswer(db: Db, me: Person, id: string, now = new Date()): string {
  const q = editable(db, me, id, now);
  db.transaction((tx) => {
    tx.update(t.question).set({ state: 'open', answer: null, answerWishId: null, answeredAt: null, answerTo: null, answerEditedAt: null })
      .where(eq(t.question.id, q.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now.toISOString(), actorId: me.id, action: 'answer_removed', subjectId: q.id }).run();
  });
  return q.personId;
}

export const getQuestion = (db: Db, id: string): Question | undefined => get(db, id);
