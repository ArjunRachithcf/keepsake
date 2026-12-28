// The currency a price is typed in (slice 3.1, ADR 0016): the chip beside a wish's price opens this list, searched by
// name or code, the currencies the person most likely means first (the one shown, the household's, their own). Every
// code the browser knows is offered, as the server checks the same list (money/currencies.ts). Which of them convert
// to "about" amounts is marked once rates arrive (slice 3.2).
import { useEffect, useMemo, useRef, useState } from 'react';
import { currencyOptions } from './account';
import { language, locale, t, useLocale } from './i18n';

/** Letters without accents, in lower case: "Złoty" is found by "zloty", "Real brésilien" by "bresil". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Whether every word searched starts a word of the currency's name ("ru" finds the rupee and the rouble, not Aruba's florin). */
const found = (label: string, words: string[]) => {
  const own = fold(label).split(/[^\p{L}\p{N}]+/u);
  return words.every((w) => own.some((x) => x.startsWith(w)));
};

export function CurrencyList({ id, value, first, onPick, onClose }: {
  id: string; value: string | null;
  /** Offered at the top before anything is searched, in this order (nulls and repeats skipped). */
  first: readonly (string | null | undefined)[];
  onPick: (code: string) => void; onClose: () => void;
}) {
  useLocale();
  const lang = language();
  const all = useMemo(() => currencyOptions(value, locale()), [value, lang]);
  const [q, setQ] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { search.current?.focus(); }, []);
  const top = [...new Set(first.filter((c): c is string => !!c))];
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  const shown = words.length
    ? all.filter((o) => found(o.label, words))
    : [...top.flatMap((c) => all.filter((o) => o.code === c)), ...all.filter((o) => !top.includes(o.code))];
  return (
    <div className="ks-curs" id={id} role="group" aria-label={t('price.currencyList')}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose(); } }}>
      <label className="sr-only" htmlFor={`${id}-q`}>{t('price.currencySearch')}</label>
      <input className="ks-box ks-curs-search" id={`${id}-q`} ref={search} type="search" value={q} maxLength={40} autoComplete="off"
        placeholder={t('price.currencySearch')} onChange={(e) => setQ(e.target.value)} />
      <ul className="ks-curs-list">
        {shown.map((o) => (
          <li key={o.code}><button type="button" aria-pressed={o.code === value} onClick={() => onPick(o.code)}>{o.label}</button></li>
        ))}
      </ul>
      {!shown.length && <p className="ks-step-hint" role="status">{t('price.currencyNotFound', { typed: q.trim() })}</p>}
    </div>
  );
}
