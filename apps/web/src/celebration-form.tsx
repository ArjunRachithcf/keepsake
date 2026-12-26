// A celebration's form (spec §4): its name, day, place and whom it is for, ticked one by one or a group at a time, and for
// a new one its draw. Opened by the plus, the year's own slot and the front page (adding.tsx), and by a celebration's page.
import { useId, useState } from 'react';
import { api, message, type Celebration, type CelebrationInput, type Person } from './api';
import { DrawFields, bigBudgetOk, defaultDrawOptions, drawInput, type DrawOptions } from './draw';
import { nextOn, today } from './format';
import { useHousehold } from './household';
import { Icon } from './icons';
import { Check, Field, Notice, Switch, useBusy, useConfirm } from './ui';

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Whom one tap ticks: everyone, the grown-ups, the kids. Nothing where ticking one by one is as quick. */
export function groupsOf(people: Pick<Person, 'id' | 'role'>[]): { label: string; ids: string[] }[] {
  if (people.length < 3) return [];
  const of = (kid: boolean) => people.filter((p) => (p.role === 'kid') === kid).map((p) => p.id);
  const all = { label: 'Everyone', ids: people.map((p) => p.id) };
  return of(true).length && of(false).length ? [all, { label: 'Adults only', ids: of(false) }, { label: 'Kids only', ids: of(true) }] : [all];
}

const YEARLY = /birthday|christmas|xmas|easter|secret santa|anniversary|name day|hanukkah|diwali|eid/i;

/** The names many families start from; the last comes with its draw. */
const COMMON = ['Christmas', 'Easter', 'Secret Santa'];

export function CelebrationForm({ celebration, onDone }: { celebration?: Celebration; onDone: (c?: Celebration) => void }) {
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
  const ask = useConfirm();
  // The celebration was made but its draw was refused: why, and the way to its page.
  const [made, setMade] = useState<{ c: Celebration; why: string } | null>(null);
  const kids = new Set(household.people.filter((p) => p.role === 'kid').map((p) => p.id));
  const [drawing, setDrawing] = useState(false);
  const [draw, setDraw] = useState<DrawOptions>(() => defaultDrawOptions([], kids, ''));
  // The draw's day: the typed one, or for a yearly one typed in the past its next return (as the server works it out).
  const next = date ? nextOn(date, yearly, today(undefined, household.timeZone)) : '';
  // The draw's people follow the celebration's until the host picks them.
  const drawOpts: DrawOptions = { ...draw, people: draw.people.filter((p) => people.includes(p)), revealOn: draw.revealOn || (next ? defaultDrawOptions([], kids, next).revealOn : '') };
  const pick = (next: string[]) => {
    setPeople(next);
    setDraw({ ...draw, people: next.filter((p) => draw.kidsDraw || !kids.has(p)) });
  };
  const drawOn = (v: boolean) => {
    setDrawing(v);
    if (v) setDraw({ ...draw, people: people.filter((p) => !kids.has(p) || draw.kidsDraw) });
  };
  const call = (n: string) => {
    setName(n);
    if (!touchedYearly) setYearly(YEARLY.test(n) || n.trim() === '');
  };
  const groups = groupsOf(household.people);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: CelebrationInput = { name: name.trim(), date, place: place.trim() || null, poster: celebration?.poster ?? 'pine', recurrence: yearly ? 'yearly' : 'none', people };
    // the reveal day is checked against the draw's day: the typed one, or a yearly one's next return
    const drawBody = drawing ? drawInput(drawOpts, household.currency, next ? { on: next } : undefined) : null;
    if (typeof drawBody === 'string') { setError(drawBody); return; }
    if (drawBody && !(await bigBudgetOk(ask, drawBody, null, household.currency))) return;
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
        <input className="input" id={`${id}-n`} value={name} maxLength={60} required onChange={(e) => call(e.target.value)} />
      </Field>
      {!celebration && <div className="ks-picks" role="group" aria-label="Common names">
        {COMMON.map((n) => <button key={n} type="button" className="chip" aria-pressed={name === n} onClick={() => { call(n); if (n === 'Secret Santa') drawOn(true); }}>{n}</button>)}
      </div>}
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
        {!called && groups.length > 0 && <div className="ks-picks" role="group" aria-label="Tick a group">
          {groups.map((g) => {
            const on = same(g.ids, people);
            return <button key={g.label} type="button" className="chip" aria-pressed={on} onClick={() => pick(on ? [me.id] : g.ids)}><Icon name="check" className="icon chip-check" />{g.label}</button>;
          })}
        </div>}
        <span className="ks-checks-row">
          {household.people.map((p) => (
            <Check key={p.id} label={p.id === me.id ? `${p.name} (you)` : p.name} checked={people.includes(p.id)} disabled={called && !celebration?.people.includes(p.id)} onChange={(on) => {
              setPeople(on ? [...people, p.id] : people.filter((x) => x !== p.id));
              if (on && (p.role !== 'kid' || draw.kidsDraw)) setDraw({ ...draw, people: [...draw.people, p.id] });
            }} />
          ))}
        </span>
        {same(people, [me.id]) && household.people.length > 1 && <p className="hint">Only you for now: nobody else can put wishes on it.</p>}
      </fieldset>}
      {!celebration && !called && (
        <>
          <Switch label="Draw names" hint={drawing ? 'On: each person draws someone to give to; only they learn who.' : 'Off: no draw (you can set one up later).'} checked={drawing} onChange={drawOn} />
          {drawing && <DrawFields value={drawOpts} onChange={setDraw} people={people} yearly={yearly} on={next || undefined} />}
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (!celebration && called) || !name.trim() || !date || people.length === 0}>{celebration ? 'Save' : 'Add the celebration'}</button>
    </form>
  );
}
