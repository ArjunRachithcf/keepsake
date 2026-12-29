// Suggestion outcomes (slice 5.1b, ADR 0019): whoever suggested a wish learns whether it became listed or was said no
// to, and a kid learns the same of a wish of theirs that waited for a parent. Nothing happens silently any more.
//
// - `suggestion_declined` (subject: the no's audit row, `wish_said_no`): to the suggester (`suggestedBy`: a wish added
//   as a suggestion, never a keeper's own addition sent back by a kid's new picture), with the word said with the no
//   when the no was to the suggestion itself; not with a word written for the kid, for a wish that waited for a parent. A batch kind (push.ts `BATCH_KINDS`): it reaches them with their morning batch and its cover push, never at the
//   next tick, whoever said no, since a kid may say no alone and must not learn who suggested the wish from a phone
//   lighting up just after the tap (ADR 0018). Not while the no is under two minutes old (`UNDO_GRACE_MS`: its Undo may
//   still take it back; a batch inside those minutes leaves it for the next one) and not once it is brought back.
// - `suggestion_approved` (subject: the wish): to the suggester, once a yes lists it, leading to the wish where "I'll get
//   it" is. A batch kind too: the yes that lists a kid's suggestion is a parent's, and the kid may be watching. From
//   slice 5.1c it reads "and you're getting it" while they give it (`Notice.gettingIt`), as when the yes claimed it for
//   them ("I'll get it myself if it's a yes").
// - `wish_declined` (subject: the no's audit row): to a kid whose wish waited for a parent and was said no to (their own,
//   or a suggestion they said yes to), with who said no and the word; at the next tick, but not while the no is under
//   two minutes old. A kid never learns of a parent's no to a suggestion they had not said yes to (slice 5.1a).
// - `wish_approved` (subject: the wish): to the kid, when a parent's yes lists a wish that waited for one; next tick.
//
// Each is told, and listed, only while what it says still holds: the no not taken back (the wish still declined by that
// very no), the wish still listed and seen by the reader. Someone kept (no account) is told nothing (notices.ts).
import type { Db } from '../db/open';
import { getPerson, type Person } from '../household/people';
import { sees } from '../household/circles';
import { canSee, getWish, suggestedBy, type Wish } from '../wishes/wishes';
import { auditRow } from './kid-did';

type Audit = NonNullable<ReturnType<typeof auditRow>>;

/** A no is told only once its Undo is long past (the toast's is 10 seconds). */
export const UNDO_GRACE_MS = 2 * 60_000;

/** The wish a no (audit `wish_said_no`) declined, while that no stands: still declined, and by this no. */
export function noStands(db: Db, a: Audit): Wish | undefined {
  if (a.action !== 'wish_said_no') return undefined;
  const w = getWish(db, a.subjectId);
  return w && w.state === 'declined' && w.decidedAt === a.at ? w : undefined;
}

/** Who suggested a wish (`suggestedBy`: added as a suggestion, not merely by someone else), while they are still here. */
export function suggesterOf(db: Db, w: Wish): Person | undefined {
  const id = suggestedBy(w);
  return id !== null ? getPerson(db, id) : undefined;
}

/** `suggestion_declined`: the suggester, while the no stands, unless they said it, and while they still see its person. */
export function suggestionDeclinedTold(db: Db, auditId: string): string[] {
  const a = auditRow(db, auditId);
  const w = a && noStands(db, a);
  const s = w && suggesterOf(db, w);
  const owner = w && getPerson(db, w.personId);
  return w && s && owner && s.id !== w.decidedBy && sees(db, s, owner) ? [s.id] : [];
}

/** `wish_declined`: the kid whose waiting wish it was, while the no stands and they are still a kid. */
export function wishDeclinedTold(db: Db, auditId: string): string[] {
  const a = auditRow(db, auditId);
  const w = a && noStands(db, a);
  const owner = w && getPerson(db, w.personId);
  return w && owner && w.declinedFrom === 'awaiting_parent' && owner.role === 'kid' && w.decidedBy !== owner.id ? [owner.id] : [];
}

/**
 * `suggestion_approved`: the suggester, while the wish is listed and they see it, unless they said the yes themselves
 * (a suggester who has since become one of the kid's parents, saying yes to it once it waited for one).
 */
export function suggestionApprovedTold(db: Db, wishId: string): string[] {
  const w = getWish(db, wishId);
  const s = w && suggesterOf(db, w);
  return w && s && w.state === 'listed' && s.id !== w.decidedBy && canSee(db, s, w) ? [s.id] : [];
}

/** `wish_approved`: the kid, while the wish is listed. */
export function wishApprovedTold(db: Db, wishId: string): string[] {
  const w = getWish(db, wishId);
  const owner = w && getPerson(db, w.personId);
  return w && owner && w.state === 'listed' && owner.role === 'kid' ? [owner.id] : [];
}
