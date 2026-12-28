// Whether a viewer sees a celebration (ADR 0018, slice 4.1b): the one rule, for the view layer's answers (view.ts) and
// for the writes that change a celebration, its days and its draw (data.ts), so that one it does not show is one that
// cannot be changed either.
import type { Db } from '../db/open';
import { seenBy } from '../household/circles';
import type { Person } from '../household/people';
import { birthdaysIn } from './birthdays';
import { peopleOf, type Celebration } from './celebrations';

/**
 * An admin; its host; or someone of its people the viewer sees (themselves included). One with nobody in it, whoever
 * sees its host (anyone, when it has none). A birthday (one person's, or two made one) only through whose it is:
 * hosting it says nobody's name or age (review of 4.1b, 4). `seen` and `people`: what the caller already read (the
 * people the viewer sees, the celebration's people), else read here.
 */
export function seesCelebration(db: Db, viewer: Pick<Person, 'id' | 'role'>, c: Celebration, o: { seen?: ReadonlySet<string>; people?: readonly string[] } = {}): boolean {
  if (viewer.role === 'admin') return true;
  const seen = o.seen ?? seenBy(db, viewer);
  const sees = (id: string | null) => id !== null && seen.has(id);
  const whose = birthdaysIn(db, c).map((b) => b.birthdayOf);
  if (c.birthdayOf !== null || whose.length) return whose.some(sees) || sees(c.birthdayOf);
  const its = o.people ?? peopleOf(db, c.id);
  return c.hostId === viewer.id || its.some(sees) || (its.length === 0 && (c.hostId === null || sees(c.hostId)));
}
