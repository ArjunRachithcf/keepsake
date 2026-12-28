// "About" amounts (ADR 0016, slice 3.3a): a price in another currency than the reader's, with a hint of what it is in
// theirs. Built in view/view.ts for each reader (a person: their own currency, else the household's; a guest: the
// link's, else the household's), from the rates kept (money/rates.ts). Rounded so it reads as a hint and never as a
// price: whole units below 200, three significant figures from 200 on (¥1,299 is "about €8", CHF 12.50 "about ¥2,340"
// where the exact figure is ¥2,341). Never stored, never used in a rule, never sent without a rate.
import type * as api from '@keepsake/contracts';
import { minorDigits } from './currencies';
import { convert, type Rates } from './rates';

/** Below this many whole units an "about" amount is rounded to the unit; from it on, to three significant figures. */
export const WHOLE_BELOW = 200;

/**
 * `minor` of `currency` rounded as an "about" amount: to whole units below `WHOLE_BELOW`, else to three significant
 * figures (1,234.56 is 1,230; 999.50 is 1,000). In integers throughout, so no float drifts a figure.
 */
export function roughly(minor: number, currency: string): number {
  const unit = 10 ** minorDigits(currency);
  const units = Math.round(minor / unit);
  if (units < WHOLE_BELOW) return units * unit;
  const step = 10 ** Math.max(0, String(units).length - 3) * unit;
  return Math.round(minor / step) * step;
}

/**
 * What `minor` of `from` is about in `to`, for a reader of `to`: null when there is nothing to show (no reader currency,
 * the same currency, either without a rate, rates off, or an amount that rounds to nothing). `rateOf` is the bank's day
 * of the older rate when it is not fresh ("about CHF 14 (rate of 12 Dec)"), else null.
 */
export function approxOf(rates: Rates, minor: number | null, from: string | null, to: string | null, now: Date): api.Approx | null {
  if (minor === null || from === null || to === null) return null;
  const c = convert(rates, minor, from, to, now);
  if (!c) return null;
  const amountMinor = roughly(c.minor, to);
  if (amountMinor <= 0) return null;
  return { amountMinor, currency: to, rateOf: c.fresh ? null : c.asOf };
}
