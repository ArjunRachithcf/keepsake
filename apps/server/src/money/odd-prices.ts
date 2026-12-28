// "Prices that look like another currency" (slice 3.1, ADR 0016): before prices kept the currency they were typed in,
// "₹1,299" could only be saved as 1,299 of the household's currency. The admins get a one-time list of the prices
// written before then (setting `prices_own_from`, the moment migration 0021 ran) that look typed in another currency:
// over the amount a typist is asked about (`askedOver`, slice 1.1), or over `OVER_BUDGET` times a budget its list's
// draw had in that currency (so CHF 1,299 for a 30-franc draw is listed). They relabel each by hand, or say the rest
// are right, after which the list is gone for good (setting `odd_prices_done`). Nothing is relabelled by itself, and a
// relabel changes the currency, never the figure as written: "45,000" saved as CHF 45,000.00 becomes ¥45,000, its minor
// units rescaled to the new currency's digits (`sameFigure`; review of 3.1: kept as they were, they made it ¥4,500,000),
// and a currency that cannot write the figure (CHF 12.50 in yen) is refused, never rounded. A relabelled price stays on
// the list, marked, until then: a wrong currency chosen can be chosen again (3.1 review), as no one else could put it
// right (an admin does not edit another adult's wish, and its person is not told).
import { OVER_BUDGET, askedOver } from '@keepsake/contracts';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import type { Person } from '../household/people';
import { getWish, type Wish } from '../wishes/wishes';
import { minorDigits, sameFigure } from './currencies';

const FROM = 'prices_own_from';
const DONE = 'odd_prices_done';

const setting = (db: Db, key: string) => db.select().from(t.setting).where(eq(t.setting.key, key)).get()?.value ?? null;

/**
 * Whether an amount looks typed in another currency than its own: over `askedOver` of its units (slice 1.1), or over
 * `OVER_BUDGET` times `budget`, the smallest budget its list's draws had in that same currency (none: not compared).
 */
export const looksOther = (minor: number, code: string, budget: number | null = null) =>
  minor > askedOver(code) * 10 ** minorDigits(code) || (budget !== null && budget > 0 && minor > OVER_BUDGET * budget);

/** The wishes relabelled from the list: they stay on it, marked, while it is open. */
export const oddRelabelled = (db: Db): Set<string> =>
  new Set(db.select({ id: t.audit.subjectId }).from(t.audit).where(eq(t.audit.action, 'price_relabelled')).all().map((r) => r.id));

/**
 * The prices on the list, before anyone's visibility is applied (view.ts keeps those the admin sees): written before
 * `prices_own_from`, and either looking typed in another currency or relabelled from the list already; none once the
 * admins said the rest are right. A wish in a tombstone state is not listed (nobody reads its price).
 */
export function oddCandidates(db: Db): Wish[] {
  const from = setting(db, FROM);
  if (!from || setting(db, DONE)) return [];
  // a database begun with this slice has no price from before it: nothing to scan (review of 3.1)
  if (!db.select({ id: t.wish.id }).from(t.wish).where(and(isNotNull(t.wish.priceMinor), lt(t.wish.createdAt, from))).limit(1).get()) return [];
  const relabelled = oddRelabelled(db);
  // the smallest budget each celebration's draws had, per currency (a draw's budget is in its own, frozen currency)
  const budgets = new Map<string, number>();
  for (const d of db.select({ c: t.draw.celebrationId, minor: t.draw.budgetMinor, code: t.draw.budgetCurrency }).from(t.draw).all()) {
    if (d.minor === null || d.code === null) continue;
    const k = `${d.c} ${d.code}`;
    budgets.set(k, Math.min(budgets.get(k) ?? Infinity, d.minor));
  }
  return db.select().from(t.wish).where(and(isNotNull(t.wish.priceMinor), lt(t.wish.createdAt, from))).all()
    .filter((w) => w.priceCurrency !== null && !(t.WISH_TOMBSTONES as readonly string[]).includes(w.state)
      && (relabelled.has(w.id) || looksOther(w.priceMinor!, w.priceCurrency, w.celebrationId ? budgets.get(`${w.celebrationId} ${w.priceCurrency}`) ?? null : null)));
}

/** Whether the list is still there for the admins to go through (not said to be done). */
export const oddListOpen = (db: Db) => setting(db, FROM) !== null && setting(db, DONE) === null;

/**
 * An admin relabels one listed price (`shown`: the ids of the list as this admin sees it, view.ts), audited; it stays
 * on the list, marked, whatever currency it now has, so a wrong choice can be made again. The figure as written stays:
 * its minor units follow the new currency's digits (`sameFigure`), and 409 `price_not_in_currency` when that currency
 * cannot write it. 404 for a price not on their list.
 */
export function relabelOdd(db: Db, me: Person, wishId: string, code: string, shown: ReadonlySet<string>): void {
  if (me.role !== 'admin') throw new Refused(403, 'admins_only');
  const w = getWish(db, wishId);
  if (!w || !shown.has(w.id)) throw new Refused(404, 'no_such_wish');
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const was = tx.select({ minor: t.wish.priceMinor, code: t.wish.priceCurrency }).from(t.wish).where(eq(t.wish.id, w.id)).get();
    const priceMinor = was?.minor != null && was.code ? sameFigure(was.minor, was.code, code) : null;
    if (priceMinor === null) throw new Refused(409, 'price_not_in_currency');
    tx.update(t.wish).set({ priceMinor, priceCurrency: code, updatedAt: now }).where(eq(t.wish.id, w.id)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now, actorId: me.id, action: 'price_relabelled', subjectId: w.id }).run();
  });
}

/** An admin says the prices left on the list are right: it is gone for every admin, for good. */
export function oddDone(db: Db, me: Person): void {
  if (me.role !== 'admin') throw new Refused(403, 'admins_only');
  if (!oddListOpen(db)) return;
  db.insert(t.setting).values({ key: DONE, value: new Date().toISOString() }).onConflictDoNothing().run();
  db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: me.id, action: 'odd_prices_checked', subjectId: me.id }).run();
}
