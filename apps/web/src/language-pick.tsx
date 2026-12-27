// The language switch at the foot of every page that has no account sheet (slice 2.5, ADR 0015): the welcome, signing
// in, a one-time link, the birthday asked first, the error screen and the guest page, each with the text size under it
// (slice 0.7b). The account sheet has its own (account.tsx). Each page says what a choice does: signed out it is this
// device's, and saved to the person at their next sign-in; signed in (the birthday asked first) it is saved to them;
// a guest's is this device's and is kept on their link too. The guest page also says which currency its prices are
// read in.
import { useId, useMemo, useState, type ReactNode } from 'react';
import { LANGUAGES } from '@keepsake/contracts';
import { LANGUAGE_NAMES, READY } from '@keepsake/i18n';
import { keepFailure, message, Unreachable, type Failure, type Language } from './api';
import { currencyOptions, SavingSelect } from './account';
import { language, locale, t, useLocale } from './i18n';
import { TextSizePick } from './text-size';

/** A failure in words, written when shown (keepFailure): Keepsake out of reach is the catalogue's sentence. */
const words = (f: Failure) => (f.e instanceof Unreachable ? t('shell.noAnswer') : message(f.e));

/** The five languages, each in its own name and script, a language not ready yet marked beta (as in the account sheet). */
export const languageOptions = () => LANGUAGES.map((code) => (
  <option key={code} value={code} lang={code}>{READY.includes(code) ? LANGUAGE_NAMES[code] : t('account.languageBeta', { name: LANGUAGE_NAMES[code] })}</option>
));

/** One small labelled box at a page's foot: its heading names it, and why its last choice failed shows right under it. */
function FootPick({ className, title, value, save, foot, children }: { className: string; title: string; value: string; save: (v: string) => Promise<void>; foot?: string; children: ReactNode }) {
  const id = useId();
  const [error, setError] = useState<Failure | null>(null);
  const described = [error ? `${id}-e` : null, foot ? `${id}-f` : null].filter(Boolean).join(' ') || undefined;
  return (
    <section className={`ks-foot-pick ${className}`} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}><label htmlFor={id}>{title}</label></h2>
      <SavingSelect id={id} value={value} describedBy={described} save={async (v) => {
        setError(null);
        try { await save(v); } catch (e) { setError(keepFailure(e)); }
      }}>{children}</SavingSelect>
      {error && <p className="ks-foot-error" id={`${id}-e`} role="alert">{words(error)}</p>}
      {foot && <p className="ks-foot-note" id={`${id}-f`}>{foot}</p>}
    </section>
  );
}

/** The page's language: `choose` keeps it as the page needs (this device's, the person's, or a guest's) and changes the page. */
export function LanguagePick({ choose }: { choose: (code: Language) => Promise<void> }) {
  useLocale();
  const lang = language();
  return (
    <FootPick className="ks-language-foot" title={t('account.language')} value={lang === 'pseudo' ? 'en' : lang} save={(v) => choose(v as Language)}>
      {languageOptions()}
    </FootPick>
  );
}

/**
 * The currency a guest reads prices in (slice 2.5, ADR 0016): the household's, or another, kept on their link. Prices
 * keep the currency they were written in; slice 3.2 adds "about" amounts in this one.
 */
export function PricesPick({ value, family, choose }: { value: string | null; family: string | null; choose: (currency: string | null) => Promise<void> }) {
  useLocale();
  const lang = language();
  const currencies = useMemo(() => currencyOptions(value, locale()), [value, lang]);
  return (
    <FootPick className="ks-prices-foot" title={t('account.pricesIn')} value={value ?? ''} save={(v) => choose(v || null)} foot={t('guest.pricesInFoot')}>
      <option value="">{family ? t('account.pricesInFamily', { currency: family }) : t('account.pricesInFamilyUnset')}</option>
      {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
    </FootPick>
  );
}

/** The foot of a page before an account (and of the birthday asked first and the error screen): the language, then the text size. */
export function AuthFoot({ choose }: { choose: (code: Language) => Promise<void> }) {
  return (
    <div className="ks-page-foot">
      <LanguagePick choose={choose} />
      <TextSizePick />
    </div>
  );
}
