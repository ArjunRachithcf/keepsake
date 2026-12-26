// The day to celebrate on: another day than the celebration's own, with a time, asked of the family or picked. What a
// birthday's own person is not to know is never sent to them (the server's celebrations/days.ts); nothing here hides it.
import { useEffect, useId, useRef, useState } from 'react';
import { api, message, type Celebration, type DayPlan, type DaySlot } from './api';
import { addDays, clockDiffers, dayMonthShort, daysText, listOf, longDay, longWeekday, monthDays, monthName, ordinal, placeName, shortWeekday, slotTime, today, weekHeads } from './format';
import { useHousehold } from './household';
import { t } from './i18n';
import { Icon } from './icons';
import { glide, play, SPRING } from './motion';
import { Level, Notice, Sheet, Switch, useBusy, useConfirm } from './ui';

type Option = DayPlan['options'][number];
type Answer = 'yes' | 'maybe' | 'no';
interface Time { from: string | null; to: string | null }

/** As the server takes them (celebrations/days.ts NEAR_DAYS, AHEAD_DAYS). */
const NEAR = 60;
const AHEAD = 366;
const MAX_DAYS = 12;

const PARTS = [
  { label: 'Morning', from: '09:00', to: '12:00' },
  { label: 'Lunch', from: '12:00', to: '15:00' },
  { label: 'Afternoon', from: '15:00', to: '18:00' },
  { label: 'Evening', from: '18:00', to: '22:00' },
] as const;
const partOf = (t: Time) => (t.from === null ? 'All day' : PARTS.find((p) => p.from === t.from && p.to === t.to)?.label ?? 'Own time');
/** "Afternoon, 15:00 to 18:00"; given the day, both clocks where this device's reads another time (ADR 0017). */
const timeText = (t: Time, date?: string) => { const p = partOf(t); return p === 'All day' ? p : p === 'Own time' ? slotTime(t, date) : `${p}, ${slotTime(t, date)}`; };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const the = (d: string) => `the ${ordinal(Number(d.slice(8)))}`;
const dayOf = (d: string) => `${longWeekday(d)} ${longDay(d)}`;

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
export const countsText = (o: Option) => [o.yes.length ? `${o.yes.length} can` : null, o.maybe.length ? `${o.maybe.length} maybe` : null, o.no.length ? `${o.no.length} can’t` : null].filter(Boolean).join(', ') || 'No answers yet';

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
          <h2>{c.birthdays.length ? 'Celebrating on another day?' : 'Not sure of the day?'}</h2>
          <p>{c.birthdays.length ? `The birthday stays on ${the(c.ownDate)}. Choose the day and time you get together, or ask the family.` : 'Ask the family which day suits, or set another day and time.'}</p>
          <button type="button" className="ks-days-go" onClick={() => setOpen({ what: 'plan', plan: null })}>Choose the day and time</button>
        </section>
      )}
      <Sheet full title={open?.what === 'answer' ? 'Which days can you come?' : open?.what === 'results' ? 'The answers' : 'When do you celebrate?'} open={open !== null} onClose={close}>
        {open?.what === 'plan' && <PlanForm c={c} plan={live} onDone={done} />}
        {open?.what === 'answer' && live && <AnswerForm c={c} p={live} onDone={done} />}
        {open?.what === 'results' && live && <Results c={c} p={live} onChanged={onChanged} onDone={done} onEdit={() => setOpen({ what: 'plan', plan: live })} />}
      </Sheet>
    </>
  );
}

/** Whoever's birthday it is, as one reads it: "Robin", "Robin and Sam", "you". */
function useTheirs(c: Celebration) {
  const { me, name } = useHousehold();
  const ids = c.birthdays.map((b) => b.personId);
  return { mine: ids.includes(me.id), names: listOf(ids.map(name)), many: ids.length > 1 };
}

function Asked({ c, p, open }: { c: Celebration; p: DayPlan; open: (o: Open) => void }) {
  const { me } = useHousehold();
  const theirs = useTheirs(c);
  const answers = p.answersFor.length > 0;
  const todo = p.answersFor.some((id) => p.waiting.includes(id));
  const by = p.askedBy ? (p.askedBy.id === me.id ? 'You' : p.askedBy.name) : 'Someone';
  const n = p.asked.length - p.waiting.length;
  return (
    <section className="ks-days-card">
      <h2>{todo ? 'Which days can you come?' : 'Asking the family for a day'}</h2>
      <p>{p.options.length ? `${by} asked about ${p.options.length === 1 ? '1 day' : `${p.options.length} days`}. ${n} of ${p.asked.length} answered.` : `${by} asked the grown-ups which day suits.`}{p.hidden && ` Hidden from ${theirs.names}.`}</p>
      {answers && todo && <button type="button" className="ks-days-go" onClick={() => open({ what: 'answer', plan: p })}>Say when you can come</button>}
      {p.options.length > 0 && <button type="button" className={answers && todo ? 'ks-days-more' : 'ks-days-go'} onClick={() => open({ what: 'results', plan: p })}>See the answers</button>}
      {answers && !todo && <button type="button" className="ks-days-more" onClick={() => open({ what: 'answer', plan: p })}>Change my answers</button>}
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
  const hint = !counts ? `${theirs.names} does not know about the other day.` : [
        p.hidden ? `Hidden from ${theirs.names}: you tell them when you like.` : null,
        moved ? `Gifts and reminders follow ${the(s.date)}.` : null,
        moved && c.birthdays.length ? (theirs.mine ? `You see what you got from ${next}.` : `${theirs.names} ${theirs.many ? 'see' : 'sees'} what they got from ${next}.`) : null,
        moved && c.recurrence === 'yearly' ? `Next year is on ${the(c.ownDate)} again.` : null,
      ].filter(Boolean).join(' ');
  return (
    <section className="ks-days-set" aria-label="The day you celebrate">
      <div className={`ks-days-tiles${moved ? '' : ' is-one'}`}>
        {moved && <div><span>{c.birthdays.length ? 'Born on' : 'Its own day'}</span><b>{dayMonthShort(c.ownDate)}</b><span>{longWeekday(c.ownDate)}{age ? `, turns ${age}` : ''}</span></div>}
        <div className="is-set"><span>{counts ? 'Celebrating' : `${theirs.names} chose`}</span><b>{dayMonthShort(s.date)}</b><span>{shortWeekday(s.date)}, {s.from ? slotTime(s, s.date) : 'all day'}</span></div>
      </div>
      {hint && <p className="ks-step-hint">{hint}</p>}
      {p.canManage && !p.open && <button type="button" className="ks-days-change" onClick={onChange}>Change the day or time</button>}
    </section>
  );
}

/** Asking or picking: the day or days, then the time. */
function PlanForm({ c, plan, onDone }: { c: Celebration; plan: DayPlan | null; onDone: () => Promise<void> }) {
  const { household, name } = useHousehold();
  const theirs = useTheirs(c);
  const confirm = useConfirm();
  const now = today();
  const first = c.recurrence === 'yearly' && addDays(c.ownDate, -NEAR) > now ? addDays(c.ownDate, -NEAR) : now;
  const last = c.recurrence === 'yearly' ? addDays(c.ownDate, NEAR) : addDays(now, AHEAD);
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
  const kidNames = household.people.filter((p) => p.role === 'kid' && (c.birthdays.length ? visible || !c.birthdays.some((b) => b.personId === p.id) : c.people.includes(p.id))).map((p) => name(p.id));
  const mayHide = c.birthdays.length > 0 && !theirs.mine && !c.draw;

  const tap = (d: string) => {
    setError(null);
    if (!asking) return setDays([d]);
    if (days.includes(d)) return setDays(days.filter((x) => x !== d));
    if (days.length >= MAX_DAYS) return setError(`At most ${MAX_DAYS} days.`);
    setDays([...days, d].sort());
  };
  /** A stroke over the days sets each one it crosses the same way; one day at a time as a day is picked. */
  const paint = (d: string, on: boolean) => {
    setError(null);
    if (!asking) return setDays([d]);
    setDays((now) => (now.includes(d) === on ? now : !on ? now.filter((x) => x !== d) : now.length >= MAX_DAYS ? now : [...now, d].sort()));
    if (on && !days.includes(d) && days.length >= MAX_DAYS) setError(`At most ${MAX_DAYS} days.`);
  };
  const send = async (f: () => Promise<unknown>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await onDone(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const save = () => {
    for (const d of picks) {
      const t = timeOf(d);
      if (t.from !== null && (!t.from || !t.to)) return setError(`Set both times${many && !same ? ` for ${longDay(d)}` : ''}, or choose All day.`);
      if (t.from !== null && t.from === t.to) return setError('It ends when it starts. Change one of the times.');
    }
    const slots = picks.map((d) => ({ date: d, ...timeOf(d) }));
    const more = { hidden: mayHide && !visible, replaces: plan?.id ?? null };
    void send(() => (asking ? api(`/celebrations/${c.id}/day`, { method: 'POST', body: { options: slots, kids, ...more } }) : api(`/celebrations/${c.id}/day`, { method: 'PUT', body: { ...slots[0], ...more } })));
  };
  const drop = async () => {
    if (await confirm({ title: plan!.open ? 'Stop asking?' : `Back to ${longDay(c.ownDate)}?`, body: plan!.open ? 'The days and their answers go.' : 'The day and time you chose go.', confirm: plan!.open ? 'Stop asking' : 'Go back', dismiss: 'Keep it' })) void send(() => api(`/celebrations/${c.id}/day/${plan!.id}`, { method: 'DELETE' }));
  };
  const wrong = error ? <Notice kind="error">{error}</Notice> : undefined;

  // Each step is read from its top, also when the one before was scrolled down.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { for (let e: Element | null = top.current; e; e = e.parentElement) if (e.scrollTop) e.scrollTo({ top: 0 }); }, [step]);

  if (step === 'time') return (
    <div className="ks-steps" ref={top}>
      <div className="ks-step">
        <h3 className="ks-step-title">From when to when?</h3>
        {many ? <div className="ks-step-row is-switch"><Switch label="Same time every day" hint={same ? `${daysText(picks)}.` : 'Tap a day to set its time.'} checked={same} onChange={(v) => { setSame(v); setEditing(null); setError(null); }} /></div>
          : <p className="ks-step-sub">{dayOf(picks[0]!)}</p>}
        {same || !many ? <TimePick value={all} onChange={(t) => { setAll(t); setError(null); }} /> : picks.map((d) => (
          <div key={d} className="ks-days-time">
            <button type="button" className="ks-step-row" aria-expanded={editing === d} onClick={() => setEditing(editing === d ? null : d)}>
              <span className="ks-step-main"><b>{dayOf(d)}</b><span>{timeText(timeOf(d), d)}</span></span><Icon name="chevronRight" />
            </button>
            {editing === d && <TimePick value={timeOf(d)} onChange={(t) => { setTimes({ ...times, [d]: t }); setError(null); }} />}
          </div>
        ))}
      </div>
      <Level error={wrong}>
        <button type="button" className="ks-cta" disabled={busy} aria-busy={busy} onClick={save}><span>{asking ? `Ask about ${many ? `${picks.length} days` : '1 day'}` : `Celebrate on ${longDay(picks[0]!)}`}</span></button>
        <button type="button" className="ks-level-text" disabled={busy} onClick={() => { setStep('days'); setError(null); }}>{asking ? 'Change the days' : 'Change the day'}</button>
      </Level>
    </div>
  );
  return (
    <div className="ks-steps" ref={top}>
      <div className="ks-step">
        <h3 className="ks-step-title">When do you celebrate?</h3>
        <div className="ks-pick ks-days-gap" role="group" aria-label="Ask or pick">
          <button type="button" aria-pressed={asking} onClick={() => { setAsking(true); setError(null); }}>Ask the family</button>
          <button type="button" aria-pressed={!asking} onClick={() => { setAsking(false); setDays(days.slice(0, 1)); setError(null); }}>I’ll pick it</button>
        </div>
        <p className="ks-step-sub ks-days-say">{asking ? 'Tap the days that could work, or draw across them.' : 'Tap the day.'} {c.birthdays.length ? (theirs.mine ? 'Your day is ringed.' : `${theirs.names}’s day is ringed.`) : 'Its own day is ringed.'}</p>
        <DaysCalendar days={picks} own={c.ownDate} first={first} last={last} onTap={tap} onPaint={asking ? paint : undefined} />
        <div className="ks-days-who">
          {mayHide && <div className="ks-step-row is-switch"><Switch label={`${theirs.names} can see ${asking ? 'the poll' : 'the day'}`} checked={visible} onChange={setVisible}
            hint={visible ? (asking ? `${theirs.names} ${theirs.many ? 'are' : 'is'} asked too, and ${theirs.many ? 'see' : 'sees'} the answers.` : `${theirs.names} ${theirs.many ? 'know' : 'knows'} when you celebrate.`) : `Hidden from ${theirs.names}. You tell them when you like.`} /></div>}
          {asking && kidNames.length > 0 && <div className="ks-step-row is-switch"><Switch label="Kids answer too" checked={kids} onChange={setKids}
            hint={kids ? `${listOf(kidNames)} ${kidNames.length > 1 ? 'are' : 'is'} asked too.` : 'Only grown-ups are asked.'} /></div>}
        </div>
      </div>
      <Level error={wrong}>
        <button type="button" className="ks-cta" disabled={busy || !picks.length} onClick={() => { setStep('time'); setError(null); }}><span>{picks.length ? 'Next: the time' : asking ? 'Tap the days above' : 'Tap a day above'}</span></button>
        {plan && <button type="button" className="ks-level-text" disabled={busy} onClick={() => void drop()}>{plan.open ? 'Stop asking' : `Back to ${longDay(c.ownDate)}`}</button>}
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
        <button type="button" aria-label="The month before" disabled={month <= first.slice(0, 7)} onClick={() => step(-1)}><Icon name="chevronLeft" /></button>
        <b aria-live="polite" id={`${id}-m`}>{monthName(month)}</b>
        <button type="button" aria-label="The next month" disabled={month >= last.slice(0, 7)} onClick={() => step(1)}><Icon name="chevronRight" /></button>
      </div>
      <div className="ks-cal-grid" role="group" aria-labelledby={`${id}-m`} {...stroke}>
        {weekHeads().map((w, i) => <span key={i} className="ks-cal-week" aria-hidden="true">{w}</span>)}
        {monthDays(month).map((d, i) => (
          <button key={d.date} type="button" data-day={d.date} disabled={d.date < first || d.date > last} aria-pressed={days.includes(d.date)} aria-label={`${dayOf(d.date)}${d.date === own ? ', its own day' : ''}`}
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

function TimePick({ value, onChange }: { value: Time; onChange: (t: Time) => void }) {
  const id = useId();
  // "Own time" stays chosen while it happens to be a part of the day.
  const [own, setOwn] = useState(partOf(value) === 'Own time');
  const on = own ? 'Own time' : partOf(value);
  const differs = clockDiffers();
  const pill = (label: string, t: Time | null) => (
    <button key={label} type="button" aria-pressed={on === label} onClick={() => { setOwn(!t); onChange(t ?? (value.from === null ? { from: '14:00', to: '18:00' } : value)); }}>{label}</button>
  );
  return (
    <div className="ks-days-when">
      <div className="ks-days-pills" role="group" aria-label="Part of the day">
        {PARTS.map((p) => pill(p.label, { from: p.from, to: p.to }))}{pill('All day', { from: null, to: null })}{pill('Own time', null)}
      </div>
      {value.from !== null && (
        <div className="ks-days-times">
          {(['from', 'to'] as const).map((k) => (
            <div key={k}><label className="ks-step-label" htmlFor={`${id}-${k}`}>{k === 'from' ? 'From' : 'To'}</label>
              <input className="ks-box" id={`${id}-${k}`} type="time" value={value[k] ?? ''} onChange={(e) => { setOwn(true); onChange({ ...value, [k]: e.target.value }); }} aria-describedby={differs ? `${id}-zone` : undefined} /></div>
          ))}
          {differs && <p className="ks-step-hint" id={`${id}-zone`} style={{ gridColumn: '1 / -1' }}>{t('clock.placeTime', { place: placeName() })}</p>}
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
  const { me, name } = useHousehold();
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
  const picker = p.askedBy ? (p.askedBy.id === me.id ? 'you pick' : `${p.askedBy.name} picks`) : 'the day is picked';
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
    const t = setTimeout(() => {
      const held = document.activeElement as HTMLElement | null;
      const order = ranked(now.current);
      glide(list.current?.querySelectorAll<HTMLElement>('.ks-days-answer') ?? [], () => setPlace({ ids: order.map((o) => o.id), best: bestOf(now.current)?.id ?? null }));
      if (held?.isConnected && held !== document.activeElement) held.focus({ preventScroll: true });
    }, CLIMB_MS);
    return () => clearTimeout(t);
  }, [given]);
  const shown = place.ids.flatMap((id) => live.find((o) => o.id === id) ?? []);
  const best = live.find((o) => o.id === place.best);
  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">Which days can {own ? 'you' : name(who)} come?</h3>
        <p className="ks-step-sub">{c.name}. {cap(picker)} from the answers.</p>
        {p.answersFor.length > 1 && <div className="ks-pick is-many ks-days-gap" role="group" aria-label="Who you answer for">
          {p.answersFor.map((id) => <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)}>{name(id)}</button>)}
        </div>}
        <p className="sr-only" aria-live="polite">{best ? `Best so far: ${dayOf(best.date)}` : ''}</p>
        <div className="ks-days-list" ref={list}>
        {shown.map((o) => (
          <div key={o.id} className={`ks-days-answer${o.id === place.best ? ' is-best' : ''}`} role="group" aria-label={`${dayOf(o.date)}, ${timeText(o, o.date)}`}>
            {o.id === place.best && <em aria-hidden="true">Best so far</em>}
            <span className="ks-days-top"><b>{dayOf(o.date)}</b><Letters o={o} order={p.asked} /></span><span>{timeText(o, o.date)}. {countsText(o)}</span>
            <Bar o={o} asked={p.asked.length} />
            <div>
              {([['yes', own ? 'I can' : 'Can'], ['maybe', 'Maybe'], ['no', own ? 'I can’t' : 'Can’t']] as const).map(([a, label]) => (
                <button key={a} type="button" className={`is-${a}`} aria-pressed={given[who]?.[o.id] === a} onClick={() => { pressed.current = true; setGiven({ ...given, [who]: { ...given[who], [o.id]: a } }); setError(null); }}>{label}</button>
              ))}
            </div>
          </div>
        ))}
        </div>
        <p className="ks-step-hint">The others see {own ? 'your' : 'these'} answers. You can change them until {picker}.</p>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="button" className="ks-cta" disabled={busy || left > 0} aria-busy={busy} onClick={() => void send()}><span>{left ? (left === 1 ? 'One more day to answer' : `${left} days to answer`) : ready.length > 1 || !own ? 'Send the answers' : 'Send my answers'}</span></button>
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
  const { me, name } = useHousehold();
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const best = bestOf(p.options);
  const rest = p.options.filter((o) => o.id !== best?.id).sort((a, b) => b.yes.length + b.maybe.length / 2 - a.yes.length - a.maybe.length / 2 || a.date.localeCompare(b.date));
  const n = p.asked.length - p.waiting.length;
  // Two days alike in number may be in different months: the month is said then.
  const short = (d: string) => (p.options.some((o) => o.date.slice(8) === d.slice(8) && o.date !== d) ? longDay(d) : the(d));
  const run = async (f: () => Promise<unknown>, then: () => Promise<void>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await then(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const pick = (o: Option) => void run(() => api(`/celebrations/${c.id}/day`, { method: 'PUT', body: { date: o.date, from: o.from, to: o.to, hidden: p.hidden, replaces: p.id } }), onDone);
  // "you" within a sentence, after the others
  const who = (ids: string[]) => listOf([...ids.filter((x) => x !== me.id).map(name), ...(ids.includes(me.id) ? ['you'] : [])]);
  const says = (o: Option, all: boolean) => { const t = [all && o.yes.length ? `${who(o.yes)} can` : null, o.no.length ? `${who(o.no)} can’t` : null, o.maybe.length ? `${who(o.maybe)} maybe` : null].filter(Boolean).join(', '); return cap(t); };
  const title = !best ? 'No answers yet' : `${cap(short(best.date))} suits ${best.yes.length === p.asked.length ? 'everyone' : best.yes.length * 2 > p.asked.length ? 'most of you' : 'best so far'}`;
  const late = p.waiting.filter((x) => x !== me.id);
  return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">{title}</h3>
        <p className="ks-step-sub">{n} of {p.asked.length} answered.{p.waiting.length && p.waiting.length < p.asked.length ? ` ${cap(who(p.waiting))} ${p.waiting.length > 1 || p.waiting[0] === me.id ? 'have' : 'has'} not yet.` : ''}</p>
        {best && <section className="ks-days-best">
          <b>{dayOf(best.date)}</b><span>{best.from ? slotTime(best, best.date) : 'All day'}</span><strong>{countsText(best)}</strong>
          <Bar o={best} asked={p.asked.length} />
          <span>{says(best, true)}</span>
          {p.canManage && <button type="button" disabled={busy} onClick={() => pick(best)}>Celebrate on {short(best.date)}</button>}
        </section>}
        {rest.map((o) => (
          <div key={o.id} className="ks-days-option">
            <div><b>{dayOf(o.date)}</b><span>{o.from ? slotTime(o, o.date) : 'All day'}</span><strong>{countsText(o)}</strong><Bar o={o} asked={p.asked.length} />{says(o, false) && <span>{says(o, false)}</span>}</div>
            {p.canManage && <button type="button" disabled={busy} onClick={() => pick(o)}>Pick<span className="sr-only"> {dayOf(o.date)}</span></button>}
          </div>
        ))}
        {error && <Notice kind="error">{error}</Notice>}
        {p.canManage && <div className="ks-days-foot">
          {late.length > 0 && <button type="button" className="ks-days-change" disabled={busy || p.reminded} onClick={() => void run(() => api(`/celebrations/${c.id}/day/${p.id}/remind`, { method: 'POST' }), onChanged)}>{p.reminded ? 'Reminded today' : late.length > 2 ? `Remind the ${late.length} who have not answered` : `Remind ${listOf(late.map(name))}`}</button>}
          <button type="button" className="ks-days-change" disabled={busy} onClick={onEdit}>Change what you ask</button>
        </div>}
      </div>
    </div>
  );
}
