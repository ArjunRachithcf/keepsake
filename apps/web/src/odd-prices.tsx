// "Prices that look like another currency" (slice 3.1, ADR 0016), on Family settings for admins, once: before prices
// kept the currency they were typed in, "₹1,299" could only be saved as 1,299 of the family's currency. The server
// lists the prices of then that look like that (money/odd-prices.ts); an admin chooses the currency each was really
// in (its figure as written never changes: the server rescales its minor units, so "45,000" in francs becomes ¥45,000,
// and the toast says the amount it answers), or says the rest are right, and the list is gone for good. Choosing a
// currency only changes the select: Save relabels (3.1 review: in most browsers an arrow key on a closed select changes
// it, and a relabel is no one else's to put right). A relabelled price stays on the list, marked, to be chosen again.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, message, type OddPrices as List } from './api';
import { currencyOptions } from './account';
import { shortMoney } from './format';
import { useHousehold } from './household';
import { language, locale, t, useLocale } from './i18n';
import { toast } from './toast';
import { Notice, useConfirm } from './ui';

export function OddPrices() {
  const { reload } = useHousehold();
  const ask = useConfirm();
  const id = useId();
  useLocale();
  const lang = language();
  const [list, setList] = useState<List | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The currency chosen in each row's select, not saved yet. */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const rows = useRef<HTMLUListElement>(null);
  const finish = useRef<HTMLButtonElement>(null);
  /** After a relabel, its Save is off: the focus goes on to the next price's select, or to closing the list after the
   *  last, once the controls are on again (a disabled one takes no focus). */
  const focusNext = useRef<number | null>(null);
  useEffect(() => {
    if (busy || focusNext.current === null) return;
    const next = rows.current?.querySelectorAll('select')[focusNext.current];
    focusNext.current = null;
    (next ?? finish.current)?.focus();
  }, [busy]);
  // a list that cannot be read leaves the section out, as an empty one does: it comes back with the next visit
  useEffect(() => { api<List>('/household/odd-prices').then(setList, () => undefined); }, []);
  const currencies = useMemo(() => currencyOptions(null, locale()), [lang]);
  if (!list?.open || !list.prices.length) return null;

  const act = async (f: () => Promise<List>, said: (l: List) => string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setError(null);
    try { const l = await f(); setList(l); toast({ text: said(l) }); await reload(); return true; } catch (e) { setError(message(e)); return false; } finally { setBusy(false); }
  };
  const relabel = async (at: number, wishId: string, currency: string) => {
    focusNext.current = at + 1;
    // the amount as the server now keeps it (its minor units follow the currency's digits), from the list it answers
    const now = (l: List) => l.prices.find((p) => p.wishId === wishId);
    const ok = await act(
      () => api<List>(`/household/odd-prices/${wishId}`, { method: 'PUT', body: { currency } }),
      (l) => { const p = now(l); return t('toast.oddRelabelled', { amount: p ? shortMoney(p.priceMinor, p.priceCurrency) : currency }); },
    );
    if (ok) setChosen(({ [wishId]: _saved, ...rest }) => rest); else focusNext.current = null;
  };
  // every price on the list relabelled: closing it leaves nothing "as it is"
  const allChanged = list.total === list.prices.length && list.prices.every((p) => p.relabelled);
  const done = async () => {
    const words = allChanged
      ? { title: t('odd.finishTitle'), body: t('odd.doneBody'), confirm: t('odd.finishYes'), dismiss: t('odd.doneNo') }
      : { title: t('odd.doneTitle'), body: t('odd.doneBody'), confirm: t('odd.doneYes'), dismiss: t('odd.doneNo') };
    if (!(await ask(words))) return;
    await act(() => api<List>('/household/odd-prices', { method: 'DELETE' }), () => t('toast.oddDone'));
  };

  return (
    <section className="sec" aria-labelledby={`${id}-h`}>
      <div className="sec-head"><h2 id={`${id}-h`}>{t('odd.title')}</h2><p>{t('odd.sub')}</p></div>
      <div className="sec-body">
        {error && <Notice kind="error">{error}</Notice>}
        <ul className="group glass" ref={rows}>
          {list.prices.map((p, at) => {
            const value = chosen[p.wishId] ?? p.priceCurrency;
            const words = { name: p.person.name, amount: shortMoney(p.priceMinor, p.priceCurrency) };
            return (
              <li className="row ks-odd" key={p.wishId}>
                <span className="row-main">
                  <span className="row-title">{p.name}</span>
                  <span className="row-sub">{p.relabelled ? t('odd.rowRelabelled', words) : t('odd.row', words)}</span>
                </span>
                <select className="select" aria-label={t('odd.currencyOf', { wish: p.name })} value={value} disabled={busy}
                  onChange={(e) => { const v = e.target.value; setChosen((c) => ({ ...c, [p.wishId]: v })); }}>
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
                <button type="button" className="btn btn-sm" aria-label={t('odd.saveOf', { wish: p.name })} disabled={busy || value === p.priceCurrency}
                  onClick={() => void relabel(at, p.wishId, value)}>{t('odd.save')}</button>
              </li>
            );
          })}
        </ul>
        {list.total > list.prices.length && <p className="group-foot">{t('odd.more', { n: list.total - list.prices.length })}</p>}
        <p className="group-foot"><button type="button" className="btn btn-sm" ref={finish} disabled={busy} onClick={() => void done()}>{allChanged ? t('odd.finish') : t('odd.done')}</button></p>
      </div>
    </section>
  );
}
