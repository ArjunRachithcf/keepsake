// Two birthdays on one day (ADR 0007): one side asks for one celebration, the other says yes; for a kid, a parent does.
// Asked on the birthday's page, answered there or on the front page. Nothing changes until the yes, and it can be split.
import { useState } from 'react';
import { api, message, type Celebration, type SameDay } from './api';
import { listOf, longDay } from './format';
import { useHousehold } from './household';
import { t } from './i18n';
import { useGo } from './router';
import { Notice, useBusy, useConfirm } from './ui';

/**
 * The other birthday, as a row or a page about birthday `here` names it. Where the reader speaks only for the other one,
 * the server's `mine` is that other one and `id` is `here` itself, so its name would be the row's own: then the other is
 * `mine`, named from what the page already has. "Your birthday" (`yours`) where the other is the reader's alone; null
 * where its name is not known.
 */
export function otherDay(s: SameDay, here: string, meId: string, nameOf: (id: string) => string | undefined): { yours: boolean; name: string } | null {
  const [id, people, name] = s.id === here ? [s.mine, s.ours, nameOf(s.mine)] : [s.id, s.theirs, s.name];
  if (people.length === 1 && people[0] === meId) return { yours: true, name: name ?? '' };
  return id === here || name === undefined ? null : { yours: false, name };
}

/** One other birthday on the same day: ask, take it back, or answer. */
export function SameDayCard({ s, onChanged, go, other }: { s: SameDay; onChanged: () => void | Promise<void>; go?: (id: string) => void; other?: { yours: boolean; name: string } | null }) {
  const { me, who, person } = useHousehold();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const name = (id: string) => who(id).name;
  // {names} (and {name}, where French puts "de" before it): the other birthday's people, {n} how many (their verb
  // agrees), {others}: whom the reader speaks for
  const names = listOf(s.theirs.map(name));
  const them = { names, name: names, n: s.theirs.length, others: listOf(s.ours.map(name)) };
  const mine = s.ours.includes(me.id);
  const kids = s.theirs.every((id) => person(id)?.role === 'kid');
  const yes = t(kids ? 'sameDay.yesKids' : 'sameDay.yes', them);
  const run = async (f: () => Promise<unknown>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const together = () => void run(async () => {
    const c = await api<Celebration>(`/celebrations/${s.mine}/merge`, { method: 'POST', body: { with: s.id } });
    if (s.ask === 'received') go?.(c.id);
  });
  const drop = () => void run(() => api(`/celebrations/${s.mine}/merge/${s.id}`, { method: 'DELETE' }));
  // on a birthday's page, the other one; on the front page (no page to be about), the one that asked
  const o = other === undefined ? { yours: false, name: s.name } : other;
  const heading = !o ? t('sameDay.headingOther') : o.yours ? t('sameDay.headingYours') : t('sameDay.heading', { name: o.name });
  return (
    <section className="ks-days-card" aria-label={heading}>
      {s.ask === 'received' && !s.both ? <>
        <h2>{t(mine ? 'sameDay.asks' : 'sameDay.asksWith', them)}</h2>
        <p>{t(mine ? 'sameDay.oneOnYours' : 'sameDay.oneOn', { date: longDay(s.date) })}</p>
        <button type="button" className="ks-days-go" disabled={busy} onClick={together}>{t('sameDay.yesTogether')}</button>
        <button type="button" className="ks-days-more" disabled={busy} onClick={drop}>{t('sameDay.notNow')}</button>
      </> : s.ask === 'sent' && !s.both ? <>
        <h2>{t(mine ? 'sameDay.youAsked' : 'sameDay.wasAsked', them)}</h2>
        <p>{t(kids ? 'sameDay.untilKids' : 'sameDay.until', them)}</p>
        <button type="button" className="ks-days-more" disabled={busy} onClick={drop}>{t('sameDay.takeBack')}</button>
      </> : <>
        <h2>{heading}</h2>
        <p>{s.both ? t('sameDay.bothAgain') : t('sameDay.both', { yes })}</p>
        <button type="button" className="ks-days-go" disabled={busy} onClick={together}>{s.both ? t('sameDay.together') : t(kids ? 'sameDay.askParents' : 'sameDay.ask', them)}</button>
      </>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/** On the front page: whoever would like to celebrate together, waiting for your yes. */
export function TogetherAsks({ asks, onChanged }: { asks: SameDay[]; onChanged: () => void | Promise<void> }) {
  const go = useGo();
  return <>{asks.map((s) => <SameDayCard key={`${s.mine}-${s.id}`} s={s} onChanged={onChanged} go={(id) => go(`/celebrations/${id}`)} />)}</>;
}

/** On a birthday's page: the others on the same day. */
export function SameDayCards({ c, onChanged, nameOf }: { c: Celebration; onChanged: () => Promise<void>; nameOf: (id: string) => string | undefined }) {
  const go = useGo();
  const { me } = useHousehold();
  return <>{c.sameDay.map((s) => <SameDayCard key={s.id === c.id ? s.mine : s.id} s={s} other={otherDay(s, c.id, me.id, nameOf)} onChanged={onChanged} go={(id) => { if (id !== c.id) go(`/celebrations/${id}`); }} />)}</>;
}

/** A shared birthday, split again. */
export function SplitDay({ c, onChanged }: { c: Celebration; onChanged: () => Promise<void> }) {
  const ask = useConfirm();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const split = async () => {
    if (!(await ask({ title: t('sameDay.splitTitle'), body: t('sameDay.splitBody'), confirm: t('sameDay.splitYes'), dismiss: t('sameDay.splitNo') })) || !guard.start()) return;
    setError(null);
    try { await api(`/celebrations/${c.id}/merge`, { method: 'DELETE' }); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <section className="ks-stack" aria-label={t('sameDay.splitLabel')}>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="button" className="btn btn-block" disabled={busy} onClick={() => void split()}>{t('sameDay.split')}</button>
    </section>
  );
}
