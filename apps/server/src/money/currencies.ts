// Currencies (ADR 0016): ISO 4217 codes as the runtime's Intl knows them, so no list is kept by hand. Slice 0.2 reads a
// person's currency with it; slice 0.3b adds `minorDigits` here and checks every price's currency the same way.

const KNOWN = new Set(Intl.supportedValuesOf('currency'));

/** Whether `code` is an ISO 4217 currency the runtime knows: three capital letters, and not a made-up one. */
export const isCurrency = (code: unknown): code is string => typeof code === 'string' && /^[A-Z]{3}$/.test(code) && KNOWN.has(code);
