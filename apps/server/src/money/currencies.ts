// Currencies (ADR 0016): ISO 4217 codes as the runtime's Intl knows them, so no list is kept by hand. A person's
// currency (slice 0.2), the household's and every amount's (slice 0.3b) are checked here, and an amount's minor units
// are counted with `minorDigits`, as the web counts them when it writes the amount.

const KNOWN = new Set(Intl.supportedValuesOf('currency'));

/** Whether `code` is an ISO 4217 currency the runtime knows: three capital letters, and not a made-up one. */
export const isCurrency = (code: unknown): code is string => typeof code === 'string' && /^[A-Z]{3}$/.test(code) && KNOWN.has(code);

/**
 * How many minor units a currency's amounts are written with, as Intl writes them: 2 for CHF and EUR, 0 for JPY, 3 for
 * KWD. A code Intl does not know counts as 2 (the most common), as Intl itself counts one.
 */
export function minorDigits(code: string): number {
  if (!/^[A-Z]{3}$/.test(code)) return 2;
  return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
}

/**
 * The largest amount Keepsake keeps, in minor units, whatever the currency: 1,000,000,000 francs, or 1,000,000,000
 * rupees in paise, or 100,000,000,000 yen. The CHECKs on group gift targets, shares and draw budgets, the request
 * validation and contracts/openapi.yaml say the same number.
 */
export const MONEY_MAX = 100_000_000_000;
