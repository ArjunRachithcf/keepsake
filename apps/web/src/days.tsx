// The day to celebrate on: another day than the celebration's own, with a time, asked of the family or picked. What a
// birthday's own person is not to know is never sent to them (the server's celebrations/days.ts); nothing here hides it.
import { useEffect, useId, useRef, useState } from 'react';
import { api, message, type Celebration, type DayPlan, type DaySlot } from './api';
import { addDays, clockDiffers, clockOf, dayMonthShort, daysText, listOf, longDay, longWeekday, monthDays, monthName, shortWeekday, slotTime, houseToday, timeZone, weekHeads, type Clock } from './format';
import { useHousehold } from './household';
import { rich, t, type MessageKey } from './i18n';
import { Icon } from './icons';
import { glide, play, SPRING } from './motion';
import { Level, Notice, SR, Sheet, Switch, useBusy, useConfirm } from './ui';

type Option = DayPlan['options'][number];
type Answer = 'yes' | 'maybe' | 'no';
interface Time { from: string | null; to: string | null }

/** As the server takes them (celebrations/days.ts NEAR_DAYS, AHEAD_DAYS). */
const NEAR = 60;
const AHEAD = 366;
const MAX_DAYS = 12;

// the parts of a day, by the catalogue key of their name
const PARTS = [
  { label: 'days.morning', from: '09:00', to: '12:00' },
  { label: 'days.lunch', from: '12:00', to: '15:00' },
  { label: 'days.afternoon', from: '15:00', to: '18:00' },
  { label: 'days.evening', from: '18:00', to: '22:00' },
] as const satisfies readonly { label: MessageKey; from: string; to: string }[];
type Part = (typeof PARTS)[number]['label'] | 'days.allDay' | 'days.ownTime';
const partOf = (t: Time): Part => (t.from === null ? 'days.allDay' : PARTS.find((p) => p.from === t.from && p.to === t.to)?.label ?? 'days.ownTime');
/**
 * "Afternoon, 15:00 to 18:00", on the celebration's clock (`c`, slice 3.8); given the day, both clocks where this
 * device's reads another time (ADR 0017).
 */
const timeText = (time: Time, date: string | undefined, c: Clock) => {
  const p = partOf(time);
  return p === 'days.allDay' ? t(p) : p === 'days.ownTime' ? slotTime(time, date, c) : t('days.partTime', { part: t(p), time: slotTime(time, date, c) });
};
/** A sentence that starts with a name or a day, given its first capital (a script without capitals keeps its letter). */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A day of the month as a sentence says it: "the 16th", "le 16". */
const the = (d: string) => t('days.the', { n: Number(d.slice(8)) });
/** "Saturday 16 January" */
const dayOf = (d: string) => t('days.weekdayDate', { weekday: longWeekday(d), date: longDay(d) });

/** The day that suits most: a yes counts one, a maybe half; the earlier of two alike. None before anybody can. */
export function bestOf(options: Option[]): Option | null {
  const score = (o: Option) => o.yes.length + o.maybe.length / 2;
  const best = [...options].sort((a, b) => score(b) - score(a) || b.yes.length - a.yes.length || a.date.localeCompare(b.date))[0];
  return best && score(best) > 0 ? best : null;
}
/** A day with the answers being given on this device in place of the ones sent before: what the family would see. */
export function counted(o: Option, given: Record<string, Answer | undefined>): Option {
  const without = (xs: string[], a: Answer) => [...xs.filter((id) => !given[id]), ...Object.keys(given).filter((id) => given[id] === a)];
  return { ...o, yes: without(o.yes, 'yes'), maybe: without(o.maybe, 'maybe'), no: without(o.no, 'no') };
}
/** The days with the one that suits most on top; alike, the earlier one. */
export const ranked = (options: Option[]): Option[] => [...options].sort((a, b) => b.yes.length + b.maybe.length / 2 - a.yes.length - a.maybe.length / 2 || b.yes.length - a.yes.length || a.date.localeCompare(b.date));

/** "3 can, 1 maybe, 1 can’t" */
export const countsText = (o: Option) => [o.yes.length ? t('days.can', { n: o.yes.length }) : null, o.maybe.length ? t('days.maybe', { n: o.maybe.length }) : null, o.no.length ? t('days.cant', { n: o.no.length }) : null].filter(Boolean).join(', ') || t('days.noAnswers');

type Open = { what: 'plan'; plan: DayPlan | null } | { what: 'answer' | 'results'; plan: DayPlan } | null;

/** On a celebration's page: its day asked about or chosen, or the way to choose one. */
export function DaySection({ c, onChanged }: { c: Celebration; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const done = async () => { close(); await onChanged(); };
  if (!c.plans.length && !c.canPlan) return null;
  // The sheet's plan as it is now, once an answer or a pick has changed it.
  const live = open?.plan ? c.plans.find((p) => p.id === open.plan!.id) ?? open.plan : null;
  return (
    <>
      {c.plans.map((p) => (
        <div key={p.id} className="ks-stack">
          {p.chosen && <Chosen c={c} p={p} onChange={() => setOpen({ what: 'plan', plan: p })} />}
          {p.open && <Asked c={c} p={p} open={setOpen} />}
        </div>
      ))}
      {!c.plans.length && (
        <section className="ks-days-card">
          <h2>{t(c.birthdays.length ? 'days.anotherDay' : 'days.notSure')}</h2>
          <p>{c.birthdays.length ? t('days.stays', { day: the(c.ownDate) }) : t('days.askOrSet')}</p>
          <button type="button" className="ks-days-go" onClick={() => setOpen({ what: 'plan', plan: null })}>{t('days.choose')}</button>
        </section>
      )}
      <Sheet full title={t(open?.what === 'answer' ? 'days.whichCome' : open?.what === 'results' ? 'days.answers' : 'days.when')} open={open !== null} onClose={close}>
        {open?.what === 'plan' && <PlanForm c={c} plan={live} onDone={done} />}
        {open?.what === 'answer' && live && <AnswerForm c={c} p={live} onDone={done} />}
        {open?.what === 'results' && live && <Results c={c} p={live} onChanged={onChanged} onDone={done} onEdit={() => setOpen({ what: 'plan', plan: live })} />}
      </Sheet>
    </>
  );
}

/** Whoever's birthday it is, as one reads it: "Robin", "Robin and Sam"; `n` is how many, for the sentences they are in. */
function useTheirs(c: Celebration) {
  const { me, who } = useHousehold();
  const ids = c.birthdays.map((b) => b.personId);
  return { mine: ids.includes(me.id), names: listOf(ids.map((id) => who(id).name)), n: ids.length };
}

function Asked({ c, p, open }: { c: Celebration; p: DayPlan; open: (o: Open) => void }) {
  const { me } = useHousehold();
  const theirs = useTheirs(c);
  const answers = p.answersFor.length > 0;
  const todo = p.answersFor.some((id) => p.waiting.includes(id));
  const by = { who: p.askedBy?.id === me.id ? 'me' : 'other', name: p.askedBy?.name ?? t('person.someone') };
  const n = p.asked.length - p.waiting.length;
  return (
    <section className="ks-days-card">
      <h2>{t(todo ? 'days.whichCome' : 'days.asking')}</h2>
      <p>{p.options.length ? t('days.askedDays', { ...by, days: p.options.length, answered: n, asked: p.asked.length }) : t('days.askedGrownUps', by)}{p.hidden && ` ${t('days.hiddenFrom', { names: theirs.names })}`}</p>
      {answers && todo && <button type="button" className="ks-days-go" onClick={() => open({ what: 'answer', plan: p })}>{t('days.sayWhen')}</button>}
      {p.options.length > 0 && <button type="button" className={answers && todo ? 'ks-days-more' : 'ks-days-go'} onClick={() => open({ what: 'results', plan: p })}>{t('days.seeAnswers')}</button>}
      {answers && !todo && <button type="button" className="ks-days-more" onClick={() => open({ what: 'answer', plan: p })}>{t('days.changeMine')}</button>}
    </section>
  );
}

function Chosen({ c, p, onChange }: { c: Celebration; p: DayPlan; onChange: () => void }) {
  const theirs = useTheirs(c);
  const s = p.chosen!;
  const counts = s.date === c.nextDate;
  const moved = s.date !== c.ownDate;
  const age = c.birthdays.length === 1 ? c.birthdays[0]!.turns : null;
  const next = the(addDays(s.date, 1));
  const hint = !counts ? t('days.notKnow', { names: theirs.names, n: theirs.n }) : [
        p.hidden ? t('days.hiddenTell', { names: theirs.names }) : null,
        moved ? t('days.follow', { day: the(s.date) }) : null,
        moved && c.birthdays.length ? (theirs.mine ? t('days.youSee', { day: next }) : t('days.theySee', { names: theirs.names, n: theirs.n, day: next })) : null,
        moved && c.recurrence === 'yearly' ? t('days.nextYear', { day: the(c.ownDate) }) : null,
      ].filter(Boolean).join(' ');
  return (
    <section className="ks-days-set" aria-label={t('days.setLabel')}>
      <div className={`ks-days-tiles${moved ? '' : ' is-one'}`}>
        {moved && <div><span>{t(c.birthdays.length ? 'days.bornOn' : 'days.ownDay')}</span><b>{dayMonthShort(c.ownDate)}</b><span>{age ? t('days.turns', { weekday: longWeekday(c.ownDate), age }) : longWeekday(c.ownDate)}</span></div>}
        <div className="is-set"><span>{counts ? t('days.celebrating') : t('days.chose', { names: theirs.names, n: theirs.n })}</span><b>{dayMonthShort(s.date)}</b><span>{s.from ? t('days.weekdayTime', { weekday: shortWeekday(s.date), time: slotTime(s, s.date, clockOf(c)) }) : t('days.weekdayAllDay', { weekday: shortWeekday(s.date) })}</span></div>
      </div>
      {hint && <p className="ks-step-hint">{hint}</p>}
      {p.canManage && !p.open && <button type="button" className="ks-days-change" onClick={onChange}>{t('days.change')}</button>}
    </section>
  );
}

/** Asking or picking: the day or days, then the time. */
function PlanForm({ c, plan, onDone }: { c: Celebration; plan: DayPlan | null; onDone: () => Promise<void> }) {
  const { household } = useHousehold();
  const theirs = useTheirs(c);
  const them = { names: theirs.names, n: theirs.n };
  const confirm = useConfirm();
  const now = houseToday();
  // a movable one (slice 6.2a) is moved within the same reach of its own day as a yearly one
  const first = c.recurrence !== 'none' && addDays(c.ownDate, -NEAR) > now ? addDays(c.ownDate, -NEAR) : now;
  const last = c.recurrence !== 'none' ? addDays(c.ownDate, NEAR) : addDays(now, AHEAD);
  const before: DaySlot[] = (plan?.open || (plan && !plan.chosen) ? plan.options : plan?.chosen ? [plan.chosen] : []).filter((s) => s.date >= first && s.date <= last);
  const [asking, setAsking] = useState(!plan || plan.open);
  const [days, setDays] = useState<string[]>([...new Set(before.map((s) => s.date))].sort());
  const [visible, setVisible] = useState(!plan?.hidden);
  const [kids, setKids] = useState(plan?.kids ?? true);
  const [step, setStep] = useState<'days' | 'time'>('days');
  const [times, setTimes] = useState<Record<string, Time>>(() => Object.fromEntries(before.map((s) => [s.date, { from: s.from, to: s.to }])));
  const [all, setAll] = useState<Time>(() => before[0] ? { from: before[0].from, to: before[0].to } : { from: '12:00', to: '15:00' });
  const [same, setSame] = useState(() => new Set(before.map((s) => `${s.from}-${s.to}`)).size < 2);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const picks = asking ? days : days.slice(0, 1);
  const many = picks.length > 1;
  const timeOf = (d: string): Time => (same || !many ? all : times[d] ?? all);
  const kidNames = household.people.filter((p) => p.role === 'kid' && (c.birthdays.length ? visible || !c.birthdays.some((b) => b.personId === p.id) : c.people.includes(p.id))).map((p) => p.name);
  const mayHide = c.birthdays.length > 0 && !theirs.mine && !c.draw;

  const tap = (d: string) => {
    setError(null);
    if (!asking) return setDays([d]);
    if (days.includes(d)) return setDays(days.filter((x) => x !== d));
    if (days.length >= MAX_DAYS) return setError(t('days.atMost', { n: MAX_DAYS }));
    setDays([...days, d].sort());
  };
  /** A stroke over the days sets each one it crosses the same way; one day at a time as a day is picked. */
  const paint = (d: string, on: boolean) => {
    setError(null);
    if (!asking) return setDays([d]);
    setDays((now) => (now.includes(d) === on ? now : !on ? now.filter((x) => x !== d) : now.length >= MAX_DAYS ? now : [...now, d].sort()));
    if (on && !days.includes(d) && days.length >= MAX_DAYS) setError(t('days.atMost', { n: MAX_DAYS }));
  };
  const send = async (f: () => Promise<unknown>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await onDone(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const save = () => {
    for (const d of picks) {
      const time = timeOf(d);
      if (time.from !== null && (!time.from || !time.to)) return setError(many && !same ? t('days.bothTimesFor', { date: longDay(d) }) : t('days.bothTimes'));
      if (time.from !== null && time.from === time.to) return setError(t('days.endsStarts'));
    }
    const slots = picks.map((d) => ({ date: d, ...timeOf(d) }));
    const more = { hidden: mayHide && !visible, replaces: plan?.id ?? null };
    void send(() => (asking ? api(`/celebrations/${c.id}/day`, { method: 'POST', body: { options: slots, kids, ...more } }) : api(`/celebrations/${c.id}/day`, { method: 'PUT', body: { ...slots[0], ...more } })));
  };
  const drop = async () => {
    if (await confirm({ title: plan!.open ? t('days.stopTitle') : t('days.backTitle', { date: longDay(c.ownDate) }), body: t(plan!.open ? 'days.stopBody' : 'days.backBody'), confirm: t(plan!.open ? 'days.stopYes' : 'days.backYes'), dismiss: t('days.keep') })) void send(() => api(`/celebrations/${c.id}/day/${plan!.id}`, { method: 'DELETE' }));
  };
  const wrong = error ? <Notice kind="error">{error}</Notice> : undefined;

  // Each step is read from its top, also when the one before was scrolled down.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { for (let e: Element | null = top.current; e; e = e.parentElement) if (e.scrollTop) e.scrollTo({ top: 0 }); }, [step]);

  if (step === 'time') return (
    <div className="ks-steps" ref={top}>
      <div className="ks-step">
        <h3 className="ks-step-title">{t('days.fromWhen')}</h3>
        {many ? <div className="ks-step-row is-switch"><Switch label={t('days.sameTime')} hint={same ? t('days.daysList', { days: daysText(picks) }) : t('days.tapDay')} checked={same} onChange={(v) => { setSame(v); setEditing(null); setError(null); }} /></div>
          : <p className="ks-step-sub">{dayOf(picks[0]!)}</p>}
        {same || !many ? <TimePick clock={clockOf(c)} value={all} onChange={(v) => { setAll(v); setError(null); }} /> : picks.map((d) => (
          <div key={d} className="ks-days-time">
            <button type="button" className="ks-step-row" aria-expanded={editing === d} onClick={() => setEditing(editing === d ? null : d)}>
              <span className="ks-step-main"><b>{dayOf(d)}</b><span>{timeText(timeOf(d), d, clockOf(c))}</span></span><Icon name="chevronRight" />
            </button>
            {editing === d && <TimePick clock={clockOf(c)} value={timeOf(d)} onChange={(v) => { setTimes({ ...times, [d]: v }); setError(null); }} />}
          </div>
        ))}
      </div>
      <Level error={wrong}>
        <button type="button" className="ks-cta" disabled={busy} aria-busy={busy} onClick={save}><span>{asking ? t('days.askAbout', { n: picks.length }) : t('days.celebrateOnDate', { date: longDay(picks[0]!) })}</span></button>
        <button type="button" className="ks-level-text" disabled={busy} onClick={() => { setStep('days'); setError(null); }}>{t(asking ? 'days.changeDays' : 'days.changeDay')}</button>
      </Level>
    </div>
  );
  return (
    <div className="ks-steps" ref={top}>
      <div className="ks-step">
        <h3 className="ks-step-title">{t('days.when')}</h3>
        <div className="ks-pick ks-days-gap" role="group" aria-label={t('days.askOrPick')}>
          <button type="button" aria-pressed={asking} onClick={() => { setAsking(true); setError(null); }}>{t('days.askFamily')}</button>
          <button type="button" aria-pressed={!asking} onClick={() => { setAsking(false); setDays(days.slice(0, 1)); setError(null); }}>{t('days.pickIt')}</button>
        </div>
        <p className="ks-step-sub ks-days-say">{t(asking ? 'days.tapDays' : 'days.tapTheDay')} {c.birthdays.length ? (theirs.mine ? t('days.yourRinged') : t('days.theirRinged', { name: theirs.names })) : t('days.ownRinged')}</p>
        <DaysCalendar days={picks} own={c.ownDate} first={first} last={last} onTap={tap} onPaint={asking ? paint : undefined} />
        <div className="ks-days-who">
          {mayHide && <div className="ks-step-row is-switch"><Switch label={t(asking ? 'days.canSeePoll' : 'days.canSeeDay', them)} checked={visible} onChange={setVisible}
            hint={visible ? t(asking ? 'days.askedTooSees' : 'days.knows', them) : t('days.hiddenYouTell', them)} /></div>}
          {asking && kidNames.length > 0 && <div className="ks-step-row is-switch"><Switch label={t('days.kidsToo')} checked={kids} onChange={setKids}
            hint={kids ? t('days.kidsAsked', { names: listOf(kidNames), n: kidNames.length }) : t('days.grownUpsOnly')} /></div>}
        </div>
      </div>
      <Level error={wrong}>
        <button type="button" className="ks-cta" disabled={busy || !picks.length} onClick={() => { setStep('time'); setError(null); }}><span>{t(picks.length ? 'days.nextTime' : asking ? 'days.tapAbove' : 'days.tapOneAbove')}</span></button>
        {plan && <button type="button" className="ks-level-text" disabled={busy} onClick={() => void drop()}>{plan.open ? t('days.stopYes') : t('days.backTo', { date: longDay(c.ownDate) })}</button>}
      </Level>
    </div>
  );
}

function DaysCalendar({ days, own, first, last, onTap, onPaint }: { days: string[]; own: string; first: string; last: string; onTap: (d: string) => void; onPaint?: (d: string, on: boolean) => void }) {
  const id = useId();
  const start = days[0] ?? (own < first ? first : own);
  const [month, setMonth] = useState(start.slice(0, 7));
  const step = (n: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)); };
  const stroke = useStroke(days, onPaint);
  return (
    <div className="ks-cal is-days">
      <div className="ks-cal-head">
        <button type="button" aria-label={t('days.monthBefore')} disabled={month <= first.slice(0, 7)} onClick={() => step(-1)}><Icon name="chevronLeft" /></button>
        <b aria-live="polite" id={`${id}-m`}>{monthName(month)}</b>
        <button type="button" aria-label={t('days.monthNext')} disabled={month >= last.slice(0, 7)} onClick={() => step(1)}><Icon name="chevronRight" /></button>
      </div>
      <div className="ks-cal-grid" role="group" aria-labelledby={`${id}-m`} {...stroke}>
        {weekHeads().map((w, i) => <span key={i} className="ks-cal-week" aria-hidden="true">{w}</span>)}
        {monthDays(month).map((d, i) => (
          <button key={d.date} type="button" data-day={d.date} disabled={d.date < first || d.date > last} aria-pressed={days.includes(d.date)} aria-label={d.date === own ? t('days.dayOwn', { day: dayOf(d.date) }) : dayOf(d.date)}
            className={[days.includes(d.date) ? 'is-day' : '', d.date === own ? 'is-own' : ''].filter(Boolean).join(' ') || undefined}
            style={i === 0 ? { gridColumnStart: d.column } : undefined} onClick={() => onTap(d.date)}>{Number(d.date.slice(8))}</button>
        ))}
      </div>
    </div>
  );
}

/**
 * A finger drawn sideways over the calendar chooses every day it crosses, and over chosen ones clears them (whichever the
 * first one was). An up or down stroke still scrolls, and a tap stays a tap.
 */
function useStroke(days: string[], paint?: (d: string, on: boolean) => void) {
  const s = useRef<{ id: number; x: number; y: number; from: string; on: boolean; last: string; drew: boolean } | null>(null);
  const spent = useRef(false);
  if (!paint) return {};
  const dayAt = (grid: Element, x: number, y: number) => {
    const b = document.elementFromPoint(x, y)?.closest<HTMLButtonElement>('button[data-day]');
    return b && !b.disabled && grid.contains(b) ? b : null;
  };
  const set = (b: HTMLElement, on: boolean) => { paint(b.dataset.day!, on); if (on) play(b, [{ transform: 'scale(.7)' }, { transform: 'none' }], 320, { easing: SPRING }); };
  return {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      spent.current = false;
      const b = e.button === 0 && e.isPrimary ? dayAt(e.currentTarget, e.clientX, e.clientY) : null;
      s.current = b ? { id: e.pointerId, x: e.clientX, y: e.clientY, from: b.dataset.day!, on: !days.includes(b.dataset.day!), last: b.dataset.day!, drew: false } : null;
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const t = s.current;
      if (!t || e.pointerId !== t.id) return;
      const grid = e.currentTarget;
      const [dx, dy] = [e.clientX - t.x, e.clientY - t.y];
      // a quick stroke skips over days: every one between the last point and this one counts
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 12));
      for (let i = 1; i <= steps; i++) {
        const b = dayAt(grid, t.x + (dx * i) / steps, t.y + (dy * i) / steps);
        if (!b || b.dataset.day === t.last) continue;
        if (!t.drew) {
          t.drew = true;
          grid.setPointerCapture?.(e.pointerId);
          const first = grid.querySelector<HTMLElement>(`[data-day="${t.from}"]`);
          if (first) set(first, t.on);
        }
        t.last = b.dataset.day!;
        set(b, t.on);
      }
      t.x = e.clientX; t.y = e.clientY;
    },
    onPointerUp: () => { spent.current = Boolean(s.current?.drew); s.current = null; },
    onPointerCancel: () => { s.current = null; },
    onClickCapture: (e: React.MouseEvent) => { if (spent.current) { spent.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
}

/** A time of day, typed on the celebration's clock (`clock`: its own zone, else the household's), which the field names where it is not this device's, or is a place of its own. */
function TimePick({ clock, value, onChange }: { clock: Clock; value: Time; onChange: (t: Time) => void }) {
  const id = useId();
  // "Own time" stays chosen while it happens to be a part of the day.
  const [own, setOwn] = useState(partOf(value) === 'days.ownTime');
  const on: Part = own ? 'days.ownTime' : partOf(value);
  const differs = clockDiffers(new Date(), clock) || clock.zone !== timeZone();
  const pill = (label: Part, time: Time | null) => (
    <button key={label} type="button" aria-pressed={on === label} onClick={() => { setOwn(!time); onChange(time ?? (value.from === null ? { from: '14:00', to: '18:00' } : value)); }}>{t(label)}</button>
  );
  return (
    <div className="ks-days-when">
      <div className="ks-days-pills" role="group" aria-label={t('days.partOfDay')}>
        {PARTS.map((p) => pill(p.label, { from: p.from, to: p.to }))}{pill('days.allDay', { from: null, to: null })}{pill('days.ownTime', null)}
      </div>
      {value.from !== null && (
        <div className="ks-days-times">
          {(['from', 'to'] as const).map((k) => (
            <div key={k}><label className="ks-step-label" htmlFor={`${id}-${k}`}>{t(k === 'from' ? 'days.from' : 'days.to')}</label>
              <input className="ks-box" id={`${id}-${k}`} type="time" value={value[k] ?? ''} onChange={(e) => { setOwn(true); onChange({ ...value, [k]: e.target.value }); }} aria-describedby={differs ? `${id}-zone` : undefined} /></div>
          ))}
          {differs && <p className="ks-step-hint" id={`${id}-zone`}>{t('clock.placeTime', { place: clock.place })}</p>}
        </div>
      )}
    </div>
  );
}

const answerOf = (o: Option, id: string): Answer | undefined => (o.yes.includes(id) ? 'yes' : o.maybe.includes(id) ? 'maybe' : o.no.includes(id) ? 'no' : undefined);

/** How long after the last press the days change places: no button slips away under a finger. */
const CLIMB_MS = 500;

/** Who said what about a day, as letters. */
function Letters({ o, order }: { o: Option; order: string[] }) {
  const { person } = useHousehold();
  const said = order.flatMap((id) => { const a = answerOf(o, id); return a ? [[id, a] as const] : []; });
  return <span className="ks-days-letters" aria-hidden="true">{said.slice(0, 6).map(([id, a]) => <i key={`${id}-${a}`} className={`is-${a}`}>{(person(id)?.name ?? '?').slice(0, 1).toUpperCase()}</i>)}{said.length > 6 && <i className="is-more">+{said.length - 6}</i>}</span>;
}

function AnswerForm({ c, p, onDone }: { c: Celebration; p: DayPlan; onDone: () => Promise<void> }) {
  const { me, who: whoIs } = useHousehold();
  /** Whom the answers are for, as the buttons and the title name them: "You" for the reader. */
  const name = (id: string) => (id === me.id ? t('person.you') : whoIs(id).name);
  const said = (id: string) => Object.fromEntries(p.options.flatMap((o) => { const a = answerOf(o, id); return a ? [[o.id, a]] : []; })) as Record<string, Answer>;
  // Whom it is for: oneself, or a kid of theirs; whoever has not answered first.
  const [who, setWho] = useState(() => (p.answersFor.includes(me.id) && (p.waiting.includes(me.id) || !p.answersFor.some((id) => p.waiting.includes(id))) ? me.id : p.answersFor.find((id) => p.waiting.includes(id)) ?? p.answersFor[0]!));
  const [given, setGiven] = useState<Record<string, Record<string, Answer>>>(() => Object.fromEntries(p.answersFor.map((id) => [id, said(id)])));
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const own = who === me.id;
  const full = (id: string) => p.options.every((o) => given[id]?.[o.id]);
  const changed = (id: string) => { const was = said(id); return p.options.some((o) => given[id]?.[o.id] !== was[o.id]); };
  // Everyone answered for in full is sent at once; one not filled in yet is simply still asked.
  const ready = p.answersFor.filter((id) => full(id) && (changed(id) || id === who));
  const send = async () => {
    if (!guard.start()) return;
    setError(null);
    try {
      for (const id of ready) await api(`/celebrations/${c.id}/day/${p.id}/answers`, { method: 'PUT', body: { answers: p.options.map((o) => ({ option: o.id, answer: given[id]![o.id] })), ...(id === me.id ? {} : { personId: id }) } });
      await onDone();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  // who picks the day from the answers, as the sentences that say it take it
  const picker = { who: !p.askedBy ? 'other' : p.askedBy.id === me.id ? 'me' : 'named', name: p.askedBy?.name ?? '' };
  const left = p.options.filter((o) => !given[who]?.[o.id]).length;
  // Each day with the answers as they are being given; a moment after the last press, the one that suits most climbs up.
  const live = p.options.map((o) => counted(o, Object.fromEntries(Object.entries(given).map(([id, a]) => [id, a[o.id]]))));
  const [place, setPlace] = useState<{ ids: string[]; best: string | null }>(() => ({ ids: p.options.map((o) => o.id), best: bestOf(p.options)?.id ?? null }));
  const list = useRef<HTMLDivElement>(null);
  const now = useRef(live);
  now.current = live;
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    const timer = setTimeout(() => {
      const held = document.activeElement as HTMLElement | null;
      const order = ranked(now.current);
      glide(list.current?.querySelectorAll<HTMLElement>('.ks-days-answer') ?? [], () => setPlace({ ids: order.map((o) => o.id), best: bestOf(now.current)?.id ?? null }));
      if (held?.isConnected && held !== document.activeElement) held.focus({ preventScroll: true });
    }, CLIMB_MS);
    return () => clearTimeout(timer);
  }, [given]);
  const shown = place.ids.flatMap((id) => live.find((o) => o.id === id) ?? []);
  const best = live.find((o) => o.id === place.best);
  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">{own ? t('days.whichCome') : t('days.whichCanCome', { name: name(who) })}</h3>
        <p className="ks-step-sub">{t('days.picker', { celebration: c.name, ...picker })}</p>
        {p.answersFor.length > 1 && <div className="ks-pick is-many ks-days-gap" role="group" aria-label={t('days.answerFor')}>
          {p.answersFor.map((id) => <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)}>{name(id)}</button>)}
        </div>}
        <p className="sr-only" aria-live="polite">{best ? t('days.bestSoFarLive', { day: dayOf(best.date) }) : ''}</p>
        <div className="ks-days-list" ref={list}>
        {shown.map((o) => (
          <div key={o.id} className={`ks-days-answer${o.id === place.best ? ' is-best' : ''}`} role="group" aria-label={t('days.dayTime', { day: dayOf(o.date), time: timeText(o, o.date, clockOf(c)) })}>
            {o.id === place.best && <em aria-hidden="true">{t('days.bestSoFar')}</em>}
            <span className="ks-days-top"><b>{dayOf(o.date)}</b><Letters o={o} order={p.asked} /></span><span>{t('days.timeCounts', { time: timeText(o, o.date, clockOf(c)), counts: countsText(o) })}</span>
            <Bar o={o} asked={p.asked.length} />
            <div>
              {([['yes', own ? 'days.iCan' : 'days.canOther'], ['maybe', 'days.maybeAnswer'], ['no', own ? 'days.iCant' : 'days.cantOther']] as const).map(([a, label]) => (
                <button key={a} type="button" className={`is-${a}`} aria-pressed={given[who]?.[o.id] === a} onClick={() => { pressed.current = true; setGiven({ ...given, [who]: { ...given[who], [o.id]: a } }); setError(null); }}>{t(label)}</button>
              ))}
            </div>
          </div>
        ))}
        </div>
        <p className="ks-step-hint">{t('days.othersSee', { own: own ? 'yes' : 'no', ...picker })}</p>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="button" className="ks-cta" disabled={busy || left > 0} aria-busy={busy} onClick={() => void send()}><span>{left ? t('days.left', { n: left }) : t(ready.length > 1 || !own ? 'days.sendAll' : 'days.sendMine')}</span></button>
      </Level>
    </div>
  );
}

function Bar({ o, asked }: { o: Option; asked: number }) {
  const part = (n: number, c: string) => (n ? <i className={c} style={{ flexGrow: n }} /> : null);
  const open = asked - o.yes.length - o.maybe.length - o.no.length;
  return <span className="ks-days-bar" aria-hidden="true">{part(o.yes.length, 'is-yes')}{part(o.maybe.length, 'is-maybe')}{part(o.no.length + open, 'is-no')}</span>;
}

function Results({ c, p, onChanged, onDone, onEdit }: { c: Celebration; p: DayPlan; onChanged: () => Promise<void>; onDone: () => Promise<void>; onEdit: () => void }) {
  const { me, who: whoIs } = useHousehold();
  const name = (id: string) => whoIs(id).name;
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const best = bestOf(p.options);
  const rest = p.options.filter((o) => o.id !== best?.id).sort((a, b) => b.yes.length + b.maybe.length / 2 - a.yes.length - a.maybe.length / 2 || a.date.localeCompare(b.date));
  const n = p.asked.length - p.waiting.length;
  // Two days alike in number may be in different months: the month is said then.
  const short = (d: string) => (p.options.some((o) => o.date.slice(8) === d.slice(8) && o.date !== d) ? t('days.theDate', { date: longDay(d) }) : the(d));
  const run = async (f: () => Promise<unknown>, then: () => Promise<void>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await then(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const pick = (o: Option) => void run(() => api(`/celebrations/${c.id}/day`, { method: 'PUT', body: { date: o.date, from: o.from, to: o.to, hidden: p.hidden, replaces: p.id } }), onDone);
  // the others by name, and "you" last in the same list ("Anne, Sam and you"): which form of the sentence says it
  // (the verb agrees with "you")
  const who = (ids: string[]) => {
    const others = ids.filter((x) => x !== me.id);
    const mine = ids.includes(me.id);
    const names = others.map(name);
    return { form: !others.length ? 'me' : mine ? 'withMe' : others.length === 1 ? 'one' : 'other', names: listOf(mine ? [...names, t('days.you')] : names) };
  };
  const says = (o: Option, all: boolean) => cap([all && o.yes.length ? t('days.saysCan', who(o.yes)) : null, o.no.length ? t('days.saysCant', who(o.no)) : null, o.maybe.length ? t('days.saysMaybe', who(o.maybe)) : null].filter(Boolean).join(', '));
  const title = !best ? t('days.noAnswers') : cap(t('days.suits', { day: short(best.date), how: best.yes.length === p.asked.length ? 'all' : best.yes.length * 2 > p.asked.length ? 'most' : 'other' }));
  const late = p.waiting.filter((x) => x !== me.id);
  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">{title}</h3>
        <p className="ks-step-sub">{t('days.answered', { answered: n, asked: p.asked.length })}{p.waiting.length && p.waiting.length < p.asked.length ? ` ${t('days.notAnswered', who(p.waiting))}` : ''}</p>
        {best && <section className="ks-days-best">
          <b>{dayOf(best.date)}</b><span>{best.from ? slotTime(best, best.date, clockOf(c)) : t('days.allDay')}</span><strong>{countsText(best)}</strong>
          <Bar o={best} asked={p.asked.length} />
          <span>{says(best, true)}</span>
          {p.canManage && <button type="button" disabled={busy} onClick={() => pick(best)}>{t('days.celebrateOn', { day: short(best.date) })}</button>}
        </section>}
        {rest.map((o) => (
          <div key={o.id} className="ks-days-option">
            <div><b>{dayOf(o.date)}</b><span>{o.from ? slotTime(o, o.date, clockOf(c)) : t('days.allDay')}</span><strong>{countsText(o)}</strong><Bar o={o} asked={p.asked.length} />{says(o, false) && <span>{says(o, false)}</span>}</div>
            {p.canManage && <button type="button" disabled={busy} onClick={() => pick(o)}>{rich('days.pick', { day: dayOf(o.date) }, SR)}</button>}
          </div>
        ))}
        {error && <Notice kind="error">{error}</Notice>}
        {p.canManage && <div className="ks-days-foot">
          {late.length > 0 && <button type="button" className="ks-days-change" disabled={busy || p.reminded} onClick={() => void run(() => api(`/celebrations/${c.id}/day/${p.id}/remind`, { method: 'POST' }), onChanged)}>{p.reminded ? t('days.reminded') : late.length > 2 ? t('days.remindMany', { n: late.length }) : t('days.remind', { names: listOf(late.map(name)) })}</button>}
          <button type="button" className="ks-days-change" disabled={busy} onClick={onEdit}>{t('days.changeAsk')}</button>
        </div>}
      </div>
    </div>
  );
}
