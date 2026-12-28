// "Prices that look like another currency" (slice 3.1, ADR 0016), on Family settings for admins, once: before prices
// kept the currency they were typed in, "₹1,299" could only be saved as 1,299 of the family's currency. The server
// lists the prices of then that look like that (money/odd-prices.ts); an admin chooses the currency each was really
// in (its figure never changes), or says the rest are right, and the list is gone for good.
import { useEffect, useId, useMemo, useState } from 'react';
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
  // a list that cannot be read leaves the section out, as an empty one does: it comes back with the next visit
  useEffect(() => { api<List>('/household/odd-prices').then(setList, () => undefined); }, []);
  const currencies = useMemo(() => currencyOptions(null, locale()), [lang]);
  if (!list?.open || !list.prices.length) return null;

  const act = async (f: () => Promise<List>, said: (l: List) => string) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { const l = await f(); setList(l); toast({ text: said(l) }); await reload(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const relabel = (wishId: string, currency: string, minor: number) => act(
    () => api<List>(`/household/odd-prices/${wishId}`, { method: 'PUT', body: { currency } }),
    () => t('toast.oddRelabelled', { amount: shortMoney(minor, currency) }),
  );
  const done = async () => {
    if (!(await ask({ title: t('odd.doneTitle'), body: t('odd.doneBody'), confirm: t('odd.doneYes'), dismiss: t('odd.doneNo') }))) return;
    await act(() => api<List>('/household/odd-prices', { method: 'DELETE' }), () => t('toast.oddDone'));
  };

  return (
    <section className="sec" aria-labelledby={`${id}-h`}>
      <div className="sec-head"><h2 id={`${id}-h`}>{t('odd.title')}</h2><p>{t('odd.sub')}</p></div>
      <div className="sec-body">
        {error && <Notice kind="error">{error}</Notice>}
        <ul className="group glass">
          {list.prices.map((p) => (
            <li className="row ks-odd" key={p.wishId}>
              <span className="row-main">
                <span className="row-title">{p.name}</span>
                <span className="row-sub">{t('odd.row', { name: p.person.name, amount: shortMoney(p.priceMinor, p.priceCurrency) })}</span>
              </span>
              <select className="select" aria-label={t('odd.currencyOf', { wish: p.name })} value={p.priceCurrency} disabled={busy}
                onChange={(e) => { if (e.target.value !== p.priceCurrency) void relabel(p.wishId, e.target.value, p.priceMinor); }}>
                {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
            </li>
          ))}
        </ul>
        {list.total > list.prices.length && <p className="group-foot">{t('odd.more', { n: list.total - list.prices.length })}</p>}
        <p className="group-foot"><button type="button" className="btn btn-sm" disabled={busy} onClick={() => void done()}>{t('odd.done')}</button></p>
      </div>
    </section>
  );
}
