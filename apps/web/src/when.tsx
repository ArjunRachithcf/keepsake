// "When will you give it?": the day a giver gives a gift (ADR 0003, decided 2026-12-24). From the day after, its person
// sees it as received, for good; up to and on that day the giver may change it. Only the giver sees the day. A day is
// the household's: where this device's clock reads another time, the sheet says when that day ends here (ADR 0017).
import { useId, useState } from 'react';
import { api, message, type Wish } from './api';
import { addDays, fromZoned, longDay, longWeekday, monthDays, monthName, placeName, timeZone, today, weekHeads, yourClock } from './format';
import { t } from './i18n';
import { Icon } from './icons';
import { Level, Notice, Sheet, useBusy } from './ui';

/** How far ahead the server takes a day (apps/server/src/gifts/gifts.ts, GIVE_AHEAD_DAYS). */
const AHEAD = 366;

/** The occasion a gift is most likely for: what the day starts at. */
export interface Occasion { name: string; date: string }

/** The day it starts at: the one said before, else the occasion's, when it can still be chosen; else none. */
export function startDay(said: string | null, occasion: Occasion | null, now: string): string | null {
  const ok = (d: string | null | undefined) => (d && d >= now && d <= addDays(now, AHEAD) ? d : null);
  return ok(said) ?? ok(occasion?.date) ?? null;
}

export function WhenSheet({ open, ...rest }: { open: boolean; onClose: () => void; onDone: () => void; wish: Wish; to: string; occasion: Occasion | null; guest?: boolean; onShare?: () => void }) {
  return <Sheet full title="When will you give it?" open={open} onClose={rest.onClose}>{open && <When {...rest} />}</Sheet>;
}

function When({ wish, to, occasion, guest, onDone, onShare }: { wish: Wish; to: string; occasion: Occasion | null; guest?: boolean; onDone: () => void; onShare?: () => void }) {
  const id = useId();
  const mine = wish.gift?.claims.find((c) => c.mine);
  const said = wish.gift?.mine?.giveOn ?? null;
  const now = today();
  const last = addDays(now, AHEAD);
  const [day, setDay] = useState<string | null>(() => startDay(said, occasion, now));
  const [month, setMonth] = useState((day ?? now).slice(0, 7));
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const days = monthDays(month);
  // the day flips at the household's midnight: said in this device's time where its clock reads another (ADR 0017)
  const zone = timeZone();
  const ends = zone ? yourClock(fromZoned(`${addDays(day ?? now, 1)}T00:00`, zone)) : null;
  const step = (n: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };

  const save = async (giveOn: string | null) => {
    if (!guard.start()) return; setError(null);
    const url = `${guest ? '/guest' : ''}/wishes/${wish.id}/claim`;
    try {
      // taking it first: a day is only ever said about a gift that is yours
      if (!mine) await api(url, { method: 'PUT', body: { quantity: 1 } });
      if (giveOn !== said) await api(url, { method: 'PATCH', body: { giveOn } });
      onDone();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };

  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-lead">When will you give {to} “{wish.name}”?</h3>
        <p className="ks-day" aria-live="polite">{day ? longDay(day) : 'Pick a day'}</p>
        <p className="ks-step-sub">{day ? [longWeekday(day), occasion?.date === day ? occasion.name : null].filter(Boolean).join(', ') : 'Or say it later.'}</p>
        <div className="ks-cal">
          <div className="ks-cal-head">
            <button type="button" aria-label="The month before" disabled={month <= now.slice(0, 7)} onClick={() => step(-1)}><Icon name="chevronLeft" /></button>
            <b aria-live="polite" id={`${id}-m`}>{monthName(month)}</b>
            <button type="button" aria-label="The next month" disabled={month >= last.slice(0, 7)} onClick={() => step(1)}><Icon name="chevronRight" /></button>
          </div>
          <div className="ks-cal-grid" role="group" aria-labelledby={`${id}-m`}>
            {weekHeads().map((w, i) => <span key={i} className="ks-cal-week" aria-hidden="true">{w}</span>)}
            {days.map((d, i) => (
              <button key={d.date} type="button" disabled={d.date < now || d.date > last} aria-pressed={d.date === day} aria-label={`${longWeekday(d.date)} ${longDay(d.date)}${d.date === now ? ', today' : ''}`}
                className={[d.date === day ? 'is-day' : day && d.date > day ? 'is-after' : '', d.date === now ? 'is-today' : '', d.column === 1 || i === 0 || (day && d.date === addDays(day, 1)) ? 'is-first' : '', d.column === 7 || i === days.length - 1 ? 'is-last' : ''].filter(Boolean).join(' ') || undefined}
                style={i === 0 ? { gridColumnStart: d.column } : undefined} onClick={() => setDay(d.date)}>{Number(d.date.slice(8))}</button>
            ))}
          </div>
          <p className="ks-cal-key"><span><i className="is-day" aria-hidden="true" />You give it</span><span><i className="is-after" aria-hidden="true" />{to} has it</span></p>
        </div>
        <p className="ks-step-hint ks-cal-foot">{day
          ? <><b>From {longWeekday(addDays(day, 1))} {longDay(addDays(day, 1))} {to} sees it as received.</b> Until the end of {longDay(day)} you can change the day or let the wish go.</>
          : <>The day after you give it, {to} sees it as received. Only you see the day you choose.</>}{ends && <> {t('clock.dayEnds', { place: placeName(), time: ends })}</>}</p>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="button" className="ks-cta" disabled={busy || !day} aria-busy={busy} onClick={() => void save(day)}><span>{day ? `Give it on ${longDay(day)}` : 'Pick a day above'}</span></button>
        <button type="button" className="ks-level-text" disabled={busy} onClick={() => void save(null)}>I don’t know the day yet</button>
        {onShare && <button type="button" className="ks-level-text" disabled={busy} onClick={onShare}>{t('group.title')}</button>}
      </Level>
    </div>
  );
}
