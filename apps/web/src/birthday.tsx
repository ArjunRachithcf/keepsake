// A birthday (ADR 0007): the day, the month and, if they like, the year. Saving it makes their yearly celebration.
// Three plain boxes rather than the phone's date wheel: nobody should have to spin back to 1948.
import { useId, useState } from 'react';
import { api, message, type Person } from './api';
import { birthdayText, MONTHS_LONG, today } from './format';
import { useHousehold } from './household';
import { Field, Notice, useBusy, useConfirm } from './ui';

/** What the three boxes say as the API's birthday (YYYY-MM-DD, or MM-DD without a year), or why not. */
export function readBirthday(day: string, month: string, year: string, now = today()): { birthday: string } | { error: string } {
  if (!day || !month) return { error: 'Choose the day and the month.' };
  const y = year.trim();
  if (y && !/^(19|20)\d{2}$/.test(y)) return { error: 'Write the year with four digits, like 1985, or leave it empty.' };
  const md = `${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const last = new Date(Date.UTC(Number(y || 2000), Number(month), 0)).getUTCDate();
  if (Number(day) > last) return { error: `${MONTHS_LONG[Number(month) - 1]}${y ? ` ${y}` : ''} has only ${last} days.` };
  if (y && `${y}-${md}` > now) return { error: 'That day has not come yet: check the year.' };
  return { birthday: y ? `${y}-${md}` : md };
}

/** The person, a kid's parents and the admins set it (the server decides). */
export function BirthdayForm({ person, onDone }: { person: Person; onDone: () => void }) {
  const { me, reload } = useHousehold();
  const ask = useConfirm();
  const id = useId();
  const was = person.birthday;
  const [day, setDay] = useState(was ? String(Number(was.slice(-2))) : '');
  const [month, setMonth] = useState(was ? String(Number(was.slice(-5, -3))) : '');
  const [year, setYear] = useState(was?.length === 10 ? was.slice(0, 4) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const self = person.id === me.id;
  const put = async (birthday: string | null) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(`/people/${person.id}/birthday`, { method: 'PUT', body: { birthday } }); await reload(); onDone(); }
    catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = readBirthday(day, month, year);
    if ('error' in r) setError(r.error); else void put(r.birthday);
  };
  const clear = async () => {
    if (await ask({ title: `Remove ${self ? 'your' : `${person.name}’s`} birthday?`, body: 'Its celebration goes too. Wishes for it stay, for any time.', confirm: 'Remove birthday', dismiss: 'Keep it', destructive: true })) void put(null);
  };
  return (
    <form className="ks-birthday-form" onSubmit={save} noValidate>
      <div className="ks-birthday">
        <Field label="Day" id={`${id}-d`}>
          <select className="select" id={`${id}-d`} value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">–</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </Field>
        <Field label="Month" id={`${id}-m`}>
          <select className="select" id={`${id}-m`} value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">–</option>{MONTHS_LONG.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label="Year" id={`${id}-y`}>
          <input className="input" id={`${id}-y`} inputMode="numeric" maxLength={4} autoComplete="off" value={year} onChange={(e) => setYear(e.target.value)} aria-describedby={`${id}-hint`} />
        </Field>
      </div>
      <p className="hint" id={`${id}-hint`}>It becomes a celebration every year. The year is optional: with it, the family sees the age {self ? 'you turn' : 'they turn'}.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>Save</button>
      {was && <button type="button" className="btn btn-destructive btn-block" disabled={busy} onClick={() => void clear()}>Remove birthday</button>}
    </form>
  );
}

/** Your own, in the account sheet: the day, or the form in its place. */
export function YourBirthday() {
  const { me } = useHousehold();
  const [open, setOpen] = useState(false);
  return (
    <section className="ks-section" aria-labelledby="your-birthday">
      <div className="group-head"><h2 id="your-birthday">Your birthday</h2></div>
      {open ? <BirthdayForm person={me} onDone={() => setOpen(false)} /> : (
        <button type="button" className="btn btn-block" onClick={() => setOpen(true)}>
          {me.birthday ? <>{birthdayText(me.birthday)}<span className="sr-only">: change your birthday</span></> : 'Add your birthday'}
        </button>
      )}
    </section>
  );
}
