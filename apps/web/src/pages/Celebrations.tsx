// The year (spec §4): every celebration on its month; a celebration's page with your draw (sealed, then a short reveal),
// the draw's state and the host's part, and everyone's list for it; a new celebration (the host: date, place, for whom,
// and the draw's options). On a desktop the lists are the left column and the draw's state beside them.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api, message, type Celebration, type CelebrationInput, type CelebrationPage, type Celebrations as List } from '../api';
import { usePlus } from '../adding';
import { Large, isOwnDay, listsWords, tones, turnsText, type Tone } from '../blocks';
import { AddToCalendar, YearInCalendar } from '../calendar';
import { DaySection } from '../days';
import { celebrationLine, inDays, longDay, longWeekday, monthName, slotTime, today } from '../format';
import { useHousehold } from '../household';
import { Icon } from '../icons';
import { useRows } from '../motion';
import { useGo } from '../router';
import { AddRow, Check, Field, Group, Link, Notice, Sheet, Switch, TopLine, usePageTitle, useConfirm, useBusy } from '../ui';
import { Loading } from '../logo';
import { WishForm } from '../wish-form';
import { DrawCard, DrawFields, DrawRest, defaultDrawOptions, drawInput, useDraw, useManagesDraw, type DrawOptions } from '../draw';

/** A celebration's draw, in a few words, for its row. */
const drawLine = (c: Celebration) => {
  const d = c.draw;
  if (!d || !c.upcoming) return '';
  if (d.mine === 'ready') return 'Your draw is ready to open';
  if (d.drawn) return `${d.opened} of ${d.total} opened their draw`;
  return 'Names to draw';
};

/** The months to show, "2026-12" first: a year from this one, longer when something is planned later. */
export function monthsOf(upcoming: Pick<Celebration, 'nextDate'>[], now = today()): string[] {
  const last = upcoming.map((c) => c.nextDate.slice(0, 7)).sort().at(-1) ?? '';
  const out: string[] = [];
  let y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7));
  for (let n = 0; n < 12 || (out.at(-1)! < last && n < 36); n++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** A celebration on the year: its colour says whose day it is (violet someone's own, soft yours). */
function OnTheYear({ c, tone }: { c: Celebration; tone: Tone }) {
  const { name } = useHousehold();
  // On another day than their own nobody turns anything: the page's tile says it.
  const turns = c.nextDate === c.ownDate ? turnsText(c, name) : '';
  const more = [c.draw && c.upcoming ? drawLine(c) : '', c.toApprove ? `${c.toApprove} waiting for your yes` : '', c.sameDay[0] ? `Same day as ${c.sameDay[0].name}` : ''].filter(Boolean);
  return (
    <Link to={`/celebrations/${c.id}`} className={`ks-date tone-${tone}`}>
      <b>{c.name}</b><span>{longDay(c.nextDate)}</span>{turns && <span>{turns}</span>}{more.map((x) => <span key={x}>{x}</span>)}
    </Link>
  );
}

/** The family's year: months from this one down, what everyone shares on the left, someone's own days on the right. */
export function Celebrations() {
  const { me } = useHousehold();
  const [list, setList] = useRows<List>();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const go = useGo();
  const load = useCallback(() => api<List>('/celebrations').then(setList, (e) => setError(message(e))), [setList]);
  useEffect(() => { void load(); }, [load]);
  const canAdd = me.role !== 'kid';
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle('The family’s year', h1);
  const tone = tones(list?.upcoming ?? []);
  const of = (c: Celebration): Tone => (isOwnDay(c) && c.people.includes(me.id) ? 'soft' : tone.get(c.id) ?? 'deep');
  return (
    <>
      <header className="ks-year-head">
        <h1 className="ks-step-title" ref={h1} tabIndex={-1}>The family’s year</h1>
        <div className="ks-year-acts">
          {canAdd && <button type="button" className="btn" onClick={() => setAdding(true)}>New celebration</button>}
          <YearInCalendar />
        </div>
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {!list && !error && <Loading />}
      {list && <>
        <div className="ks-year">
          <div className="ks-year-cols" aria-hidden="true"><span /><span>Together</span><span>Own days</span></div>
          <ol>
            {monthsOf(list.upcoming).map((m, i) => {
              const here = list.upcoming.filter((c) => c.nextDate.startsWith(m));
              const [shared, own] = [here.filter((c) => !isOwnDay(c)), here.filter(isOwnDay)];
              return (
                <li key={m} className={here.length ? '' : 'is-empty'} aria-hidden={here.length ? undefined : true}>
                  <h2 aria-label={monthName(m)} className={i === 0 ? 'is-now' : ''}>{monthName(m).slice(0, 3)}{(i > 0 && m.endsWith('-01')) && <small>{m.slice(0, 4)}</small>}</h2>
                  <div>{shared.map((c) => <OnTheYear key={c.id} c={c} tone={of(c)} />)}</div>
                  <div>{own.map((c) => <OnTheYear key={c.id} c={c} tone={of(c)} />)}</div>
                </li>
              );
            })}
          </ol>
        </div>
        {list.upcoming.length === 0 && <p className="ks-step-sub">Nothing planned yet.</p>}
        {list.past.length > 0 && <Group title="Past">{list.past.map((c) => (
          <li key={c.id} data-row={c.id}><Link to={`/celebrations/${c.id}`} className="row row-link">
            <span className="row-main"><span className="row-title">{c.name}</span><span className="row-sub wrap">{celebrationLine(c)}</span></span><Icon name="chevronRight" className="icon row-chev" />
          </Link></li>
        ))}</Group>}
      </>}
      <Sheet title="New celebration" open={adding} onClose={() => setAdding(false)}>
        <CelebrationForm onDone={(c) => { setAdding(false); if (c) go(`/celebrations/${c.id}`); else void load(); }} />
      </Sheet>
    </>
  );
}

export function CelebrationView({ id }: { id: string }) {
  const { me, person } = useHousehold();
  const go = useGo();
  const ask = useConfirm();
  const [page, setPage] = useRows<CelebrationPage>();
  const [all, setAll] = useState<Celebration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'wish' | 'edit' | null>(null);
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(page?.celebration.name ?? 'Celebration', h1);
  const load = useCallback(async () => {
    try {
      const [p, l] = await Promise.all([api<CelebrationPage>(`/celebrations/${id}`), api<List>('/celebrations')]);
      setAll(l.upcoming);
      setPage(p);
      setError(null);
    } catch (e) { setError(message(e)); }
  }, [id, setPage]);
  useEffect(() => { void load(); }, [load]);
  const back = { to: '/celebrations', label: 'The year' };
  if (error && !page) return <><TopLine back={back} /><div className="ks-plain"><Notice kind="error">{error}</Notice></div></>;
  if (!page) return <><TopLine back={back} /><div className="ks-plain"><Loading /></div></>;
  return <CelebrationBody page={page} all={all} error={error} setError={setError} load={load} sheet={sheet} setSheet={setSheet} h1={h1}
    remove={async () => {
      const c = page.celebration;
      if (!(await ask({ title: `Remove ${c.name}?`, body: `Its wishes stay, for any time. Its draw goes with it.`, confirm: `Remove ${c.name}`, dismiss: 'Keep it', destructive: true }))) return;
      try { await api(`/celebrations/${c.id}`, { method: 'DELETE' }); go('/celebrations'); } catch (e) { setError(message(e)); }
    }}
    meId={me.id} known={(pid) => Boolean(person(pid))} />;
}

function CelebrationBody({ page, all, error, setError, load, sheet, setSheet, h1, remove, meId, known }: {
  page: CelebrationPage; all: Celebration[]; error: string | null; setError: (e: string | null) => void; load: () => Promise<void>;
  sheet: 'wish' | 'edit' | null; setSheet: (s: 'wish' | 'edit' | null) => void; h1: React.RefObject<HTMLHeadingElement | null>;
  remove: () => Promise<void>; meId: string; known: (id: string) => boolean;
}) {
  const c = page.celebration;
  const { name } = useHousehold();
  // On another day than their own nobody turns anything: the page's tile says it.
  const turns = c.nextDate === c.ownDate ? turnsText(c, name) : '';
  const lists = listsWords(c, meId, name);
  const draw = useDraw(c);
  const inIt = c.people.includes(meId);
  const line = [`${longWeekday(c.nextDate)} ${longDay(c.nextDate)}`, c.time ? slotTime(c.time) : null, c.upcoming ? inDays(c.daysUntil) : null].filter(Boolean).join(', ');
  const more = [turns ? (c.birthdays.length > 1 ? turns : turns.toLowerCase()) : null, c.place, c.recurrence === 'yearly' ? 'every year' : null, c.host ? (c.host.id === meId ? 'you host' : `${c.host.name} hosts`) : null].filter(Boolean).join(', ');
  const tone: Tone = isOwnDay(c) ? 'violet' : 'deep';
  usePlus(inIt ? `Add a wish for ${c.name}` : null, () => setSheet('wish'));
  const back = { to: '/celebrations', label: 'The year' };
  const manages = useManagesDraw(c);
  // the rail only when there is a draw to show (or to set up, for its host)
  const hasDraw = draw.error !== null || (draw.draw !== null && (draw.draw !== 'none' || (manages && c.upcoming && !c.birthdays.length)));
  return (
    <>
      <TopLine back={back} />
      <header className={`ks-hero tone-${tone} has-orbs`}>
        <div className="ks-inner">
          <h1 ref={h1} tabIndex={-1}><Large max={72} wide={120}>{c.name}</Large></h1>
          <p className="ks-block-title">{line}{more && <><br /><span className="ks-regular">{more.charAt(0).toUpperCase() + more.slice(1)}</span></>}</p>
          {c.upcoming && <AddToCalendar event={{ name: c.name, date: c.nextDate, time: c.time, place: c.place, url: `${location.origin}/celebrations/${c.id}` }} file={`/api/celebrations/${c.id}/event.ics`}
            yearly={c.recurrence === 'yearly' ? { date: c.ownDate, hint: c.birthdays.length === 1 ? `Repeats on ${inIt ? 'your' : `${name(c.birthdays[0]!.personId)}’s`} own day, all day` : 'Repeats on its own day, all day' } : undefined} />}
          {c.canEdit && <button type="button" className="ks-hero-edit" onClick={() => setSheet('edit')}>Change<span className="sr-only">{c.birthdays.length ? '' : ' or remove'} {c.name}</span></button>}
        </div>
      </header>
      {hasDraw && <DrawCard {...draw} celebration={c} onChanged={() => void load()} />}
      <div className="ks-body">
      {error && <Notice kind="error">{error}</Notice>}
      <DaySection c={c} onChanged={load} />
      <div className={hasDraw ? 'ks-two is-wide-rail' : 'ks-stack'}>
        <div>
          <Group title={lists.title} footer={lists.footer}>
            {page.lists.length === 0 && <li className="row"><span className="row-sub">Nobody’s list yet.</span></li>}
            {page.lists.map((l) => {
              const mine = l.person.id === meId;
              const forIt = l.wishes.filter((w) => w.celebrationId === c.id).length;
              const any = l.wishes.length - forIt;
              const counts = l.wishes.length === 0 ? 'No wishes for it yet' : [forIt ? `${forIt} for ${c.name}` : `Nothing for ${c.name} yet`, any ? `${any} any time` : null].filter(Boolean).join(' · ');
              const body = <>
                <span className="row-main">
                  <span className="row-title">{mine ? 'Your list' : l.person.name}</span>
                  <span className="row-sub ks-narrow">{counts}</span>
                  <span className="row-sub ks-wide">{l.wishes.length ? l.wishes.map((w) => w.name).join(', ') : counts}</span>
                </span>
                {l.wishes.length > 0 && <span className="row-value ks-wide">{l.wishes.length}</span>}
              </>;
              const to = mine ? '/' : known(l.person.id) ? `/family/${l.person.id}` : null;
              return (
                <li key={l.person.id} data-row={l.person.id}>
                  {to ? <Link to={to} className="row row-link">{body}<Icon name="chevronRight" className="icon row-chev" /></Link> : <div className="row">{body}</div>}
                </li>
              );
            })}
            {inIt && <AddRow label={`Add a wish for ${c.name}`} onClick={() => setSheet('wish')} />}
          </Group>
        </div>
        {hasDraw && (
          <div>
            <DrawRest {...draw} celebration={c} onChanged={() => void load()} />
          </div>
        )}
      </div>
      {(c.sameDay.length > 0 || c.canSplit) && <SharedDay c={c} onChanged={load} />}
      </div>
      <Sheet full={sheet === 'wish'} title={sheet === 'edit' ? `Change ${c.name}` : `A wish for ${c.name}`} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'edit' && <>
          <CelebrationForm celebration={c} onDone={() => { setSheet(null); void load(); }} />
          {!c.birthdays.length && <button type="button" className="btn btn-destructive btn-block" onClick={() => { setSheet(null); void remove(); }}>Remove {c.name}</button>}
        </>}
        {sheet === 'wish' && <WishForm personId={meId} celebrations={all.some((x) => x.id === c.id) ? all : [...all, c]} initialFor={c.id}
          onDone={() => { setSheet(null); setError(null); void load(); }} />}
      </Sheet>
    </>
  );
}

/** Birthdays on the same day: two celebrations, which may be made one and split again. */
function SharedDay({ c, onChanged }: { c: Celebration; onChanged: () => Promise<void> }) {
  const ask = useConfirm();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const run = async (f: () => Promise<unknown>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const merge = async (o: { id: string; name: string }) => {
    if (await ask({ title: `One celebration with ${o.name}?`, body: 'Both people and their wishes are on it. You can split it again any time.', confirm: 'Celebrate together', dismiss: 'Not now' })) void run(() => api(`/celebrations/${c.id}/merge`, { method: 'POST', body: { with: o.id } }));
  };
  const split = async () => {
    if (await ask({ title: 'Split into separate birthdays?', body: 'Each person gets their own again, with their wishes.', confirm: 'Split it', dismiss: 'Keep it together' })) void run(() => api(`/celebrations/${c.id}/merge`, { method: 'DELETE' }));
  };
  return (
    <section className="ks-stack" aria-label="Birthdays on the same day">
      {error && <Notice kind="error">{error}</Notice>}
      {c.sameDay.map((o) => (
        <div key={o.id} className="ks-stack">
          <p>{o.name} is on the same day.</p>
          <button type="button" className="btn btn-block" disabled={busy} onClick={() => void merge(o)}>Celebrate together<span className="sr-only"> with {o.name}</span></button>
        </div>
      ))}
      {c.canSplit && <button type="button" className="btn btn-block" disabled={busy} onClick={() => void split()}>Split into separate birthdays</button>}
    </section>
  );
}

const YEARLY = /birthday|christmas|xmas|anniversary|name day|hanukkah|diwali|eid/i;

function CelebrationForm({ celebration, onDone }: { celebration?: Celebration; onDone: (c?: Celebration) => void }) {
  const { household, me, reload } = useHousehold();
  const id = useId();
  const birthday = Boolean(celebration?.birthdays.length);
  const [name, setName] = useState(celebration?.name ?? '');
  // Birthdays make themselves: none is made by hand, and nobody is added to one made by hand before.
  const called = /birthday/i.test(name);
  const [date, setDate] = useState(celebration?.date ?? '');
  const [place, setPlace] = useState(celebration?.place ?? '');
  const [yearly, setYearly] = useState(celebration ? celebration.recurrence === 'yearly' : true);
  const [touchedYearly, setTouchedYearly] = useState(Boolean(celebration));
  const [people, setPeople] = useState<string[]>(celebration?.people ?? [me.id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  // The celebration was made but its draw was refused: why, and the way to its page.
  const [made, setMade] = useState<{ c: Celebration; why: string } | null>(null);
  const kids = new Set(household.people.filter((p) => p.role === 'kid').map((p) => p.id));
  const [drawing, setDrawing] = useState(false);
  const [draw, setDraw] = useState<DrawOptions>(() => defaultDrawOptions([], kids, ''));
  // The draw's people follow the celebration's until the host picks them.
  const drawOpts: DrawOptions = { ...draw, people: draw.people.filter((p) => people.includes(p)), revealOn: draw.revealOn || (date ? defaultDrawOptions([], kids, date).revealOn : '') };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: CelebrationInput = { name: name.trim(), date, place: place.trim() || null, poster: celebration?.poster ?? 'pine', recurrence: yearly ? 'yearly' : 'none', people };
    const drawBody = drawing ? drawInput(drawOpts, household.currency) : null;
    if (typeof drawBody === 'string') { setError(drawBody); return; }
    if (!guard.start()) return; setError(null);
    try {
      const c = celebration ? await api<Celebration>(`/celebrations/${celebration.id}`, { method: 'PATCH', body: birthday ? { ...body, date: undefined, people: undefined } : body })
        : await api<Celebration>('/celebrations', { method: 'POST', body });
      // The celebration is made; if its draw is refused, the form says why and the host sets it up on its page.
      if (!celebration && drawBody) {
        try { await api(`/celebrations/${c.id}/draw`, { method: 'POST', body: drawBody }); } catch (err) { setMade({ c, why: message(err) }); return; }
      }
      if (birthday) await reload();
      onDone(celebration ? undefined : c);
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  if (made) {
    return (
      <>
        <Notice kind="error" title={`${made.c.name} is added, without its draw`}>{made.why}</Notice>
        <p className="hint">Set up the draw on the celebration’s page with other options.</p>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => onDone(made.c)}>Open {made.c.name}</button>
      </>
    );
  }
  return (
    <form onSubmit={save} noValidate>
      <Field label="Name" id={`${id}-n`}>
        <input className="input" id={`${id}-n`} value={name} maxLength={60} required onChange={(e) => {
          setName(e.target.value);
          if (!touchedYearly) setYearly(YEARLY.test(e.target.value) || e.target.value.trim() === '');
        }} />
      </Field>
      <div className="fields fields-2">
        {!birthday && <Field label="Date" id={`${id}-d`}><input className="input" id={`${id}-d`} type="date" value={date} required onChange={(e) => setDate(e.target.value)} /></Field>}
        <Field label="Place" id={`${id}-p`} hint="Optional."><input className="input" id={`${id}-p`} value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} aria-describedby={`${id}-p-hint`} /></Field>
      </div>
      {/* a birthday stays yearly, and theirs */}
      {!birthday && <Switch label="Every year" hint={yearly ? 'On: it comes back each year, and its wishes follow.' : 'Off: once, on this day.'} checked={yearly} onChange={(v) => { setYearly(v); setTouchedYearly(true); }} />}
      {birthday ? <p className="hint">Only for whoever was born that day: nobody else’s wishes are on it. Its date follows their birthdate.</p>
        : !celebration && called ? <Notice title="Birthdays come by themselves.">Everyone in the family sets their own birthdate, and it becomes a celebration here. For any other day, give it another name.</Notice>
        : <fieldset className="ks-checks">
        <legend className="field-label">For whom</legend>
        <p className="hint">Whose wishes it has: whoever is ticked can put their own wishes on it.</p>
        <span className="ks-checks-row">
          {household.people.map((p) => (
            <Check key={p.id} label={p.id === me.id ? `${p.name} (you)` : p.name} checked={people.includes(p.id)} disabled={called && !celebration?.people.includes(p.id)} onChange={(on) => {
              setPeople(on ? [...people, p.id] : people.filter((x) => x !== p.id));
              if (on && (p.role !== 'kid' || draw.kidsDraw)) setDraw({ ...draw, people: [...draw.people, p.id] });
            }} />
          ))}
        </span>
      </fieldset>}
      {!celebration && !called && (
        <>
          <Switch label="Draw names" hint={drawing ? 'On: each person draws someone to give to; only they learn who.' : 'Off: no draw (you can set one up later).'} checked={drawing} onChange={(v) => {
            setDrawing(v);
            if (v) setDraw({ ...draw, people: people.filter((p) => !kids.has(p) || draw.kidsDraw) });
          }} />
          {drawing && <DrawFields value={drawOpts} onChange={setDraw} people={people} yearly={yearly} />}
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (!celebration && called) || !name.trim() || !date || people.length === 0}>{celebration ? 'Save' : 'Add the celebration'}</button>
    </form>
  );
}
