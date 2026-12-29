// "When will you give it?": the day a giver gives a gift (ADR 0003, decided 2026-12-24). From the day after, its person
// sees it as received, for good; up to and on that day the giver may change it. Only the giver sees the day. A day is
// the household's: where this device's clock reads another time, the sheet says when that day ends here (ADR 0017).
//
// A member's "I'll get it" opens the calendar at the occasion's day, with "I don't know the day yet" as a button as large
// as "Give it on …"; a guest's takes the gift on the tap and then offers the day as a few chips (slice 1.10): one job per
// screen, and never a button that is there but does nothing.
//
// How it gets there (slice 5.3, ADR 0019): I bring it, I post it, someone brings it, seen by givers only. With "I post
// it", where parcels for its person go (the home's note, sent only to grown-ups who may read it) shows with Copy.
import { useContext, useEffect, useId, useState } from 'react';
import { api, message, type ClaimHow, type GuestOccasion, type Wish } from './api';
import { parcelFor } from './circles';
import { HouseholdContext } from './household';
import { addDays, dayEnd, longDay, longWeekday, monthDays, monthName, houseToday, weekHeads } from './format';
import { rich, t } from './i18n';
import { Icon } from './icons';
import { toast } from './toast';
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

type WhenProps = {
  onDone: () => void; wish: Wish; to: string; occasion: Occasion | null; guest?: boolean; onShare?: () => void;
  /** The gift is the giver's already, though `wish` was read before they took it (a guest's "Another day"): only the day is sent. */
  held?: boolean;
};
export function WhenSheet({ open, onClose, ...rest }: { open: boolean; onClose: () => void } & WhenProps) {
  return <Sheet full title={t('claim.when')} open={open} onClose={onClose}>{open && <When {...rest} />}</Sheet>;
}

function When({ wish, to, occasion, guest, onDone, onShare, held }: WhenProps) {
  const id = useId();
  const mine = held || wish.gift?.claims.some((c) => c.mine);
  const said = wish.gift?.mine?.giveOn ?? null;
  const saidHow = wish.gift?.mine?.how ?? null;
  const [how, setHow] = useState<ClaimHow | null>(saidHow);
  const now = houseToday();
  const last = addDays(now, AHEAD);
  const [day, setDay] = useState<string | null>(() => startDay(said, occasion, now));
  const [month, setMonth] = useState((day ?? now).slice(0, 7));
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const days = monthDays(month);
  // the day flips at the household's midnight: said in this device's time where its clock reads another (ADR 0017)
  const ends = dayEnd(day ?? now);
  const step = (n: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };

  const save = async (giveOn: string | null) => {
    if (!guard.start()) return; setError(null);
    const url = `${guest ? '/guest' : ''}/wishes/${wish.id}/claim`;
    try {
      // taking it first: a day is only ever said about a gift that is yours
      if (!mine) await api(url, { method: 'PUT', body: { quantity: 1 } });
      const patch = { ...(giveOn !== said ? { giveOn } : {}), ...(how !== saidHow ? { how } : {}) };
      if (Object.keys(patch).length) await api(url, { method: 'PATCH', body: patch });
      onDone();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };

  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-lead">{t('when.lead', { name: to, wish: wish.name })}</h3>
        <p className="ks-day" aria-live="polite">{day ? longDay(day) : t('when.pick')}</p>
        <p className="ks-step-sub">{day ? (occasion?.date === day ? t('when.weekdayFor', { weekday: longWeekday(day), occasion: occasion.name }) : longWeekday(day)) : t('when.later')}</p>
        <div className="ks-cal">
          <div className="ks-cal-head">
            <button type="button" aria-label={t('when.prevMonth')} disabled={month <= now.slice(0, 7)} onClick={() => step(-1)}><Icon name="chevronLeft" /></button>
            <b aria-live="polite" id={`${id}-m`}>{monthName(month)}</b>
            <button type="button" aria-label={t('when.nextMonth')} disabled={month >= last.slice(0, 7)} onClick={() => step(1)}><Icon name="chevronRight" /></button>
          </div>
          <div className="ks-cal-grid" role="group" aria-labelledby={`${id}-m`}>
            {weekHeads().map((w, i) => <span key={i} className="ks-cal-week" aria-hidden="true">{w}</span>)}
            {days.map((d, i) => (
              <button key={d.date} type="button" disabled={d.date < now || d.date > last} aria-pressed={d.date === day} aria-label={t(d.date === now ? 'when.dayLabelToday' : 'when.dayLabel', { weekday: longWeekday(d.date), date: longDay(d.date) })}
                className={[d.date === day ? 'is-day' : day && d.date > day ? 'is-after' : '', d.date === now ? 'is-today' : '', d.column === 1 || i === 0 || (day && d.date === addDays(day, 1)) ? 'is-first' : '', d.column === 7 || i === days.length - 1 ? 'is-last' : ''].filter(Boolean).join(' ') || undefined}
                style={i === 0 ? { gridColumnStart: d.column } : undefined} onClick={() => setDay(d.date)}>{Number(d.date.slice(8))}</button>
            ))}
          </div>
          <p className="ks-cal-key"><span><i className="is-day" aria-hidden="true" />{t('when.keyGive')}</span><span><i className="is-after" aria-hidden="true" />{t('when.keyHas', { name: to })}</span></p>
        </div>
        <p className="ks-step-hint ks-cal-foot">{day
          ? rich('when.footDay', { weekday: longWeekday(addDays(day, 1)), date: longDay(addDays(day, 1)), name: to, day: longDay(day) }, { b: (c) => <b key="b">{c}</b> })
          : t('when.footNone', { name: to })}{ends && <> {ends}</>}</p>
        <HowPick how={how} onPick={setHow} personId={wish.personId} to={to} />
      </div>
      {/* Two equal ways on: the day chosen, or none yet. Until a day is tapped there is only the second, never a button that waits. */}
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        {day && <button type="button" className="ks-cta" disabled={busy} aria-busy={busy} onClick={() => void save(day)}><span>{t('when.giveOn', { date: longDay(day) })}</span></button>}
        <button type="button" className="ks-cta is-second" disabled={busy} onClick={() => void save(null)}><span>{t('when.unknown')}</span></button>
        {onShare && <button type="button" className="ks-level-text" disabled={busy} onClick={onShare}>{t('group.title')}</button>}
      </Level>
    </div>
  );
}

/** The ways a gift gets there, in the order offered, and what a guest's tap on one says (slice 5.3). */
const WAYS = { bring: 'how.bring', post: 'how.post', someone: 'how.someone' } as const;
const TOLD = { bring: 'how.bringToast', post: 'how.postToast', someone: 'how.someoneToast' } as const;

/**
 * "How will it get there?" (slice 5.3): three chips, the one said pressed (a tap on it again unsays it); with "I post
 * it", where parcels for its person go, when the household sends the reader that note (never to a guest or a kid).
 */
export function HowPick({ how, onPick, personId, to, disabled }: { how: ClaimHow | null; onPick: (h: ClaimHow | null) => void; personId: string; to: string; disabled?: boolean }) {
  const id = useId();
  const ctx = useContext(HouseholdContext);
  const parcel = how === 'post' && ctx && ctx.household.me.role !== 'kid' ? parcelFor(personId, ctx.household) : undefined;
  const [copied, setCopied] = useState(false);
  const canCopy = typeof navigator !== 'undefined' && 'clipboard' in navigator;
  return (
    <div className="ks-how">
      <p className="ks-how-lead" id={`${id}-how`}>{t('how.title')}</p>
      <div className="ks-give-days ks-how-picks" role="group" aria-labelledby={`${id}-how`}>
        {(Object.keys(WAYS) as ClaimHow[]).map((h) => (
          <button key={h} type="button" disabled={disabled} aria-pressed={how === h} onClick={() => onPick(how === h ? null : h)}><b>{t(WAYS[h])}</b></button>
        ))}
      </div>
      {how === 'post' && (parcel ? (
        <div className="ks-post-note">
          <p className="ks-how-lead">{t('how.parcels', { name: to })}</p>
          {parcel.place && <p className="ks-step-sub">{parcel.place}</p>}
          <p className="ks-parcel-note">{parcel.note}</p>
          {canCopy && (
            <button type="button" className={`btn btn-sm ks-copy${copied ? ' is-copied' : ''}`} onClick={() => void navigator.clipboard.writeText(parcel.note).then(() => setCopied(true), () => undefined)}>
              <Icon name={copied ? 'check' : 'copy'} />{rich(copied ? 'made.copied' : 'made.copy', {}, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}
            </button>
          )}
        </div>
      ) : <p className="ks-step-sub">{t('how.postFoot', { name: to })}</p>)}
    </div>
  );
}

/**
 * The chips a guest is offered for the day (slice 1.10): the day the wish is for (an any-time wish: the soonest of its
 * person's celebrations, the one its gift counts for), then the person's own birthday when that is another. A day that
 * can no longer be said (gone, or beyond a year) is left out.
 */
export function giveChips(wish: Pick<Wish, 'celebrationId'>, occasions: readonly GuestOccasion[], now = houseToday()): GuestOccasion[] {
  const ok = (o: GuestOccasion | undefined) => (o && o.date >= now && o.date <= addDays(now, AHEAD) ? [o] : []);
  const own = wish.celebrationId ? occasions.find((o) => o.id === wish.celebrationId) : occasions[0];
  const birthday = occasions.find((o) => o.birthday && o.id !== own?.id);
  return [...ok(own), ...ok(birthday)];
}

/**
 * A guest's day, as chips (slice 1.10), under the short title "When will you give it?". `taken`: right after the tap
 * that took the gift, a sentence in the body says so and "Not me after all" takes it back; otherwise it is the guest's
 * "Say when you give it" or "Change the day", the wish's name first in the body. Anything as long as a wish's name
 * stays in the body, which scrolls, so at 200% on a phone a long one never pushes the chips out of the sheet. A chip
 * says the day at once; "I don't know yet" leaves it unsaid (or unsays it); "Another day" opens the calendar.
 */
export function GiveDaySheet({ open, taken, wish, to, chips, onClose, onOther, onDone }: {
  open: boolean; taken: boolean; wish: Wish; to: string; chips: readonly GuestOccasion[];
  /** Closed without a choice, or after one (`onDone` first). */
  onClose: () => void;
  /** "Another day": the calendar, in its place. */
  onOther: () => void;
  /** Something was said: the day or none (`kept`), or the gift let go. */
  onDone: (kept: boolean) => void;
}) {
  const [busy, guard] = useBusy();
  const ask = useId();
  const [error, setError] = useState<string | null>(null);
  // The sheet stays with its row: what went wrong the last time it was open is not news the next.
  useEffect(() => { if (open) setError(null); }, [open]);
  const said = taken ? null : wish.gift?.mine?.giveOn ?? null;
  const url = `/guest/wishes/${wish.id}/claim`;
  const run = async (f: () => Promise<unknown>, done: string, kept = true) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); onDone(kept); toast({ text: done }); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const give = (giveOn: string | null) => {
    const done = giveOn ? t('claim.dayToast', { day: longDay(giveOn) }) : t('claim.laterToast');
    if (giveOn === said) { onDone(true); toast({ text: done }); return; }
    void run(() => api(url, { method: 'PATCH', body: { giveOn } }), done);
  };
  const other = said !== null && !chips.some((c) => c.date === said);
  // How it gets there, said at once and kept here until the list is read again (when the sheet closes).
  const [how, setHow] = useState<ClaimHow | null>(wish.gift?.mine?.how ?? null);
  useEffect(() => { if (open) setHow(wish.gift?.mine?.how ?? null); }, [open, wish]);
  const sayHow = async (h: ClaimHow | null) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(url, { method: 'PATCH', body: { how: h } }); setHow(h); toast({ text: t(h ? TOLD[h] : 'how.unsaidToast') }); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Sheet title={t('claim.when')} open={open} onClose={onClose} describedBy={ask}>
      {/* The dialog's description, not a live region: one inserted already filled in is often not announced. */}
      <p className="ks-give-ask" id={ask}>{taken ? t('claim.taken', { name: to, wish: wish.name }) : wish.name}</p>
      <div className="ks-give-days" role="group" aria-label={t('claim.when')}>
        {chips.map((c) => (
          <button key={c.id} type="button" disabled={busy} aria-pressed={said === c.date} onClick={() => give(c.date)}>
            <b>{c.name}</b><small>{longDay(c.date)}</small>
          </button>
        ))}
        <button type="button" disabled={busy} aria-pressed={!taken && said === null} onClick={() => give(null)}><b>{t('claim.unknown')}</b></button>
        {/* Opens the calendar: no toggle, so no pressed state; a day said there shows under it, in its name too. */}
        <button type="button" className={other ? 'is-said' : undefined} disabled={busy} onClick={onOther}><b>{t('claim.other')}</b>{other && <small>{longDay(said!)}</small>}</button>
      </div>
      {/* how it gets there, said at once (slice 5.3); never a parcel note on a guest's page */}
      {!taken && <HowPick how={how} personId={wish.personId} to={to} disabled={busy} onPick={(h) => void sayHow(h)} />}
      {error && <Notice kind="error">{error}</Notice>}
      <p className="ks-step-sub">{t('claim.foot', { name: to })}</p>
      {taken && <p><button type="button" className="ks-text" disabled={busy} onClick={() => void run(() => api(url, { method: 'DELETE' }), t('claim.letGoToast'), false)}>{t('claim.notMe')}</button></p>}
    </Sheet>
  );
}
