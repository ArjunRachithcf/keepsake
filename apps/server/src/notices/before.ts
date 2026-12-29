// What something read before a kid changed it alone (slice 4.6b, ADR 0018): a listed wish's fields (`wish.before_json`)
// or the kid's profile (`profile.before_json`), kept for their parents' Undo. One run a day: the first change of a
// household day writes it, with the audit row that `kid_did` points at, and the kid's further changes that day keep
// it, so the parents are told once and Undo takes back the whole day's change. A parent's undo, or a change by anyone
// else, clears it. Never sent in an answer.

export interface Before<T> {
  /** The audit row of the run's first change: the `kid_did` notice that offers the undo points at it. */
  audit: string;
  /** The household day the run started on. */
  day: string;
  was: T;
}

export function beforeOf<T>(json: string | null): Before<T> | null {
  if (!json) return null;
  try {
    const b = JSON.parse(json) as Before<T>;
    return typeof b?.audit === 'string' && typeof b.day === 'string' && b.was && typeof b.was === 'object' ? b : null;
  } catch { return null; }
}

/** Whether a change today starts a new run (and so a new audit row and notice), or goes on with today's. */
export const startsRun = (json: string | null, today: string): boolean => beforeOf(json)?.day !== today;
