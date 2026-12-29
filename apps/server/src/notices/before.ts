// What something read before a kid changed it alone (slice 4.6b, ADR 0018): a listed wish's fields (`wish.before_json`)
// or the kid's profile (`profile.before_json`), kept for their parents' Undo, with what the kid left it reading.
//
// `was` is what the parents last accepted: it goes back to before the kid's first change not yet undone, across days.
// A kid fixing a typo on Monday and adding a note on Tuesday leaves one notice, Tuesday's, whose Undo takes back both
// (4.6b review, finding 1). One run a day: the first change of a household day starts a run, with the audit row that
// `kid_did` points at (an earlier day's notice is overtaken by it), and the kid's further changes that day keep it, so
// the parents are told at most once a day.
//
// `now` is what the kid left it reading. Anything else may write a wish meanwhile (an admin relabels a price, a
// birthday moves its wishes to the new celebration): Undo puts back only the parts that still read as the kid left
// them, and a part someone else wrote since becomes part of `was` at the kid's next change (4.6b review, finding 2).
// A parent's undo, or a keeper's own edit, clears it. Never sent in an answer.

export interface Before<T> {
  /** The audit row of the run's first change: the `kid_did` notice that offers the undo points at it. */
  audit: string;
  /** The household day the run started on. */
  day: string;
  /** What it read before the kid changed it, part by part. */
  was: T;
  /** What the kid left it reading. */
  now: T;
}

/** The parts that change together (a price and its currency): each is put back, or left, as a whole. */
export type Parts<T> = readonly (readonly (keyof T)[])[];

export function beforeOf<T>(json: string | null): Before<T> | null {
  if (!json) return null;
  try {
    const b = JSON.parse(json) as Before<T>;
    return typeof b?.audit === 'string' && typeof b.day === 'string' && b.was && typeof b.was === 'object' && b.now && typeof b.now === 'object' ? b : null;
  } catch { return null; }
}

const same = <T>(a: T, b: T, part: readonly (keyof T)[]) => part.every((k) => a[k] === b[k]);
const pick = <T>(into: Partial<T>, from: T, part: readonly (keyof T)[]) => { for (const k of part) into[k] = from[k]; };

/**
 * What `before_json` reads after a kid's change from `cur` to `next` on `today`: the same run when one started today
 * (`audit` stays), else a new one with `newAudit` (the caller writes its audit row). `was` keeps, part by part, what it
 * read before the kid, unless someone else has written that part since the kid left it.
 */
export function afterKidChange<T>(json: string | null, cur: T, next: T, parts: Parts<T>, today: string, newAudit: string): Before<T> {
  const prev = beforeOf<T>(json);
  const was: Partial<T> = {};
  for (const part of parts) pick(was, prev && same(cur, prev.now, part) ? prev.was : cur, part);
  const run = prev?.day === today ? prev : null;
  return { audit: run?.audit ?? newAudit, day: today, was: was as T, now: next };
}

/** What an undo writes (`cur` as it reads now): `was` for each part still as the kid left it, the rest as it is. */
export function undone<T>(b: Before<T>, cur: T, parts: Parts<T>): T {
  const out: T = { ...cur };
  for (const part of parts) if (same(cur, b.now, part)) pick(out, b.was, part);
  return out;
}

/** Whether any part of the kid's change still reads as they left it: else there is nothing to undo, or to tell. */
export const stillChanged = <T>(b: Before<T>, cur: T, parts: Parts<T>): boolean =>
  parts.some((part) => same(cur, b.now, part) && !same(b.was, b.now, part));
