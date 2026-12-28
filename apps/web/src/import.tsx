// The one-time import of the household's sheet (spec §5, ADR 0005), for admins: pick the "Gift List" tab saved as CSV,
// see the dry run (who each name is, which celebration each occasion is, the claims, the rows left out), map what is
// left, then import it all at once, after the app's own sheet says what it will make. The file stays in this page's
// memory only and is dropped once done.
import { useId, useRef, useState } from 'react';
import { api, message, type Celebration, type ImportDone, type ImportPlan } from './api';
import { useHousehold } from './household';
import { Icon } from './icons';
import { Notice, Sheet, useBusy } from './ui';
import { listOf } from './format';
import { t, type MessageKey } from './i18n';

const MAX = 512 * 1024;
/** The sheet's own names, as the file has them (never translated): its tab, its columns, and the statuses the import reads. */
export const SHEET = { tab: 'Gift List', columns: 'Person, Item, Link, Priority, Status, Bought by, Price, Occasion, Notes', boughtBy: 'Bought by', reserved: 'Reserved', bought: 'Bought' } as const;
/** Why rows were left out, and what an imported row lost, each by the catalogue key that counts it ("2 with no person"). */
const REASONS: Record<ImportPlan['skipped'][number]['reason'], MessageKey> = {
  no_person: 'import.noPerson', no_item: 'import.noItem', bought: 'import.bought', person_skipped: 'import.personSkipped', person_unmapped: 'import.personUnmapped',
  item_too_long: 'import.itemTooLong', list_full: 'import.listFull',
};
const WARNINGS: Record<ImportPlan['warnings'][number]['kind'], MessageKey> = {
  link_dropped: 'import.linkDropped', price_dropped: 'import.priceDropped',
  buyer_unknown: 'import.buyerUnknown', not_in_celebration: 'import.notInCelebration', note_cut: 'import.noteCut',
};
export const counted = <K extends string>(xs: K[], words: Record<K, MessageKey>) =>
  // a reason or warning this release has no words for is left out, not written as "undefined" (slice 0.8)
  Object.entries(xs.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}))
    .filter(([k]) => Object.hasOwn(words, k)).map(([k, n]) => t(words[k as K], { n, column: SHEET.boughtBy }));

/** "1 row", "2 rows"; "1 wish", "6 wishes"; "1 claim", "3 claims". */
export const count = (n: number, what: 'rows' | 'wishes' | 'claims') => t(`import.${what}`, { n });
export const rowsLeftOut = (n: number) => t('import.rowsLeftOut', { n });

export function ImportWizard({ celebrations }: { celebrations: Celebration[] }) {
  const { household } = useHousehold();
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [people, setPeople] = useState<Record<string, string | null>>({});
  const [occasions, setOccasions] = useState<Record<string, string | null>>({});
  const [done, setDone] = useState<ImportDone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // the import itself runs once: a second click (or one on the leaving sheet) does nothing
  const [importing, once] = useBusy();
  const check = async (text = csv, p = people, o = occasions) => {
    if (!text) return;
    setBusy(true); setError(null);
    try { setPlan(await api<ImportPlan>('/import/dry-run', { method: 'POST', body: { csv: text, people: p, occasions: o } })); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  const pick = async (f: File | undefined) => {
    setPlan(null); setDone(null); setPeople({}); setOccasions({});
    if (!f) return;
    if (f.size > MAX) return setError(t('import.tooBig', { tab: SHEET.tab }));
    const text = await f.text();
    setCsv(text); setFileName(f.name);
    await check(text, {}, {});
  };
  const apply = async () => {
    if (!csv || !once.start()) return;
    setAsking(false);
    setBusy(true); setError(null);
    try { setDone(await api<ImportDone>('/import', { method: 'POST', body: { csv, people, occasions } })); setCsv(null); setPlan(null); } catch (e) { setError(message(e)); } finally { setBusy(false); once.end(); }
  };
  const mapPerson = (name: string, v: string) => { const next = { ...people, [name]: v === 'skip' ? null : v }; setPeople(next); void check(csv, next, occasions); };
  const mapOccasion = (name: string, v: string) => { const next = { ...occasions, [name]: v || null }; setOccasions(next); void check(csv, people, next); };
  const whose = plan ? plan.people.filter((p) => p.status !== 'skipped' && p.personId).map((p) => household.people.find((x) => x.id === p.personId)?.name ?? p.name) : [];
  const skippedNames = plan ? plan.people.filter((p) => p.status === 'skipped').map((p) => p.name) : [];
  const what = plan ? t('import.what', { wishes: plan.wishes, claims: plan.claims }) : '';

  return (
    <div className="ks-stack">
      <input ref={file} className="sr-only" tabIndex={-1} aria-hidden="true" type="file" accept=".csv,text/csv" onChange={(e) => void pick(e.target.files?.[0])} />
      <ul className="group glass">
        <li className="row">
          <span className="row-lead"><Icon name="file" className="icon icon-md" /></span>
          <span className="row-main">
            <span className="row-title">{fileName || t('import.tab', { tab: SHEET.tab })}</span>
            <span className="row-sub wrap">{plan
              ? t('import.summary', { rows: plan.rows, wishes: plan.wishes, claims: plan.claims, left: plan.skipped.length })
              : t('import.columns', { columns: SHEET.columns })}</span>
          </span>
          <span className="row-trail"><button type="button" className="btn btn-sm" onClick={() => file.current?.click()}>{t(csv ? 'import.chooseAnother' : 'import.choose')}</button></span>
        </li>
        {plan?.people.map((p) => (
          <li key={`p-${p.name}`} className="row">
            <span className="row-main"><span className="row-label">{t('import.nameRows', { name: p.name, rows: p.rows })}</span></span>
            <label className="sr-only" htmlFor={`${id}-p-${p.name}`}>{t('import.who', { name: p.name })}</label>
            <select className="select" style={{ width: 180 }} id={`${id}-p-${p.name}`} value={p.status === 'skipped' ? 'skip' : p.personId ?? ''} onChange={(e) => mapPerson(p.name, e.target.value)}>
              {p.status === 'unmapped' && <option value="">{t('import.choosePerson')}</option>}
              {household.people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              <option value="skip">{t('import.skip')}</option>
            </select>
          </li>
        ))}
        {plan?.occasions.map((o) => (
          <li key={`o-${o.name}`} className="row">
            <span className="row-main"><span className="row-label">{t('import.nameRows', { name: o.name, rows: o.rows })}</span></span>
            <label className="sr-only" htmlFor={`${id}-o-${o.name}`}>{t('import.whatFor', { name: o.name })}</label>
            <select className="select" style={{ width: 180 }} id={`${id}-o-${o.name}`} value={o.celebrationId ?? ''} onChange={(e) => mapOccasion(o.name, e.target.value)}>
              {celebrations.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value="">{t('import.anyTime')}</option>
            </select>
          </li>
        ))}
      </ul>
      {plan && (
        <>
          {plan.buyers.some((b) => !b.personId) && <p className="hint">{t('import.buyersNone', { column: SHEET.boughtBy, names: listOf(plan.buyers.filter((b) => !b.personId).map((b) => b.name)) })}</p>}
          {plan.skipped.length > 0 && <p className="hint">{t('import.leftOut', {
            reasons: listOf(counted(plan.skipped.map((s) => s.reason), REASONS)), count: plan.skipped.length,
            list: `${plan.skipped.slice(0, 20).map((s) => s.row).join(', ')}${plan.skipped.length > 20 ? '…' : ''}`,
          })}</p>}
          {plan.warnings.length > 0 && <p className="hint">{t('import.changed', { warnings: listOf(counted(plan.warnings.map((w) => w.kind), WARNINGS)) })}</p>}
          {!plan.ready && <Notice>{t('import.notReady')}</Notice>}
          <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" disabled={!plan.ready || busy || importing || plan.wishes === 0} onClick={() => setAsking(true)}>{t('import.button', { what })}</button>
          </div>
          <Sheet title={t('import.ask', { what })} sub={t('import.once')} open={asking} onClose={() => setAsking(false)}
            footer={<>
              <button type="button" className="btn" onClick={() => setAsking(false)}>{t('import.notYet')}</button>
              <button type="button" className="btn btn-primary" disabled={busy || importing} onClick={() => void apply()}>{t('import.import')}</button>
            </>}>
            <ul className="group">
              <li className="row"><span className="row-lead"><Icon name="gift" className="icon icon-md" /></span><span className="row-main"><span className="row-title">{count(plan.wishes, 'wishes')}</span>{whose.length > 0 && <span className="row-sub wrap">{t('import.for', { names: listOf(whose) })}</span>}</span></li>
              {plan.claims > 0 && <li className="row"><span className="row-lead"><Icon name="check" className="icon icon-md" /></span><span className="row-main"><span className="row-title">{count(plan.claims, 'claims')}</span><span className="row-sub wrap">{t('import.claimsSub', { reserved: SHEET.reserved, bought: SHEET.bought })}</span></span></li>}
              {plan.skipped.length > 0 && <li className="row"><span className="row-lead"><Icon name="x" className="icon icon-md" /></span><span className="row-main"><span className="row-title">{rowsLeftOut(plan.skipped.length)}</span>{skippedNames.length > 0 && <span className="row-sub wrap">{t('import.skippedOf', { name: listOf(skippedNames) })}</span>}</span></li>}
            </ul>
          </Sheet>
        </>
      )}
      {done && <Notice kind="ok" title={t('import.done')}>{t('import.doneBody', { wishes: done.wishes, claims: done.claims, left: done.skipped })}</Notice>}
      {!household.currency && <p className="hint">{t('import.currencyFirst')}</p>}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  );
}
