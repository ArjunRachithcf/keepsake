// A birthday (ADR 0007): the day, the month and the year. Saving it makes their yearly celebration.
// Three plain boxes rather than the phone's date wheel: nobody should have to spin back to 1948.
import { useEffect, useId, useState } from 'react';
import { api, message, type Person } from './api';
import { birthdayText, monthNames, today } from './format';
import { useHousehold } from './household';
import { Field, Notice, tabTitle, useBusy, Balls } from './ui';
import { Logo } from './logo';
import { toast } from './toast';
import { t } from './i18n';

/** What the three boxes say as the API's birthday (YYYY-MM-DD), or why not. */
export function readBirthday(day: string, month: string, year: string, now = today()): { birthday: string } | { error: string } {
  if (!day || !month) return { error: 'Choose the day and the month.' };
  if (!year.trim()) return { error: 'Write the year too.' };
  const y = year.trim();
  if (!/^(19|20)\d{2}$/.test(y)) return { error: 'Write the year with four digits, like 1985.' };
  const md = `${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const last = new Date(Date.UTC(Number(y), Number(month), 0)).getUTCDate();
  if (Number(day) > last) return { error: `${monthNames()[Number(month) - 1]} ${y} has only ${last} days.` };
  if (`${y}-${md}` > now) return { error: 'That day has not come yet: check the year.' };
  return { birthday: `${y}-${md}` };
}

export interface Boxes { day: string; month: string; year: string }

/** The three boxes; `hint` is read out with the year. */
export function BirthdayBoxes({ value, onChange, hint }: { value: Boxes; onChange: (v: Boxes) => void; hint: string }) {
  const id = useId();
  return (
    <>
      <div className="ks-birthday">
        <Field label="Day" id={`${id}-d`}>
          <select className="select" id={`${id}-d`} value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value })}>
            <option value="">–</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </Field>
        <Field label="Month" id={`${id}-m`}>
          <select className="select" id={`${id}-m`} value={value.month} onChange={(e) => onChange({ ...value, month: e.target.value })}>
            <option value="">–</option>{monthNames().map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label="Year" id={`${id}-y`}>
          <input className="input" id={`${id}-y`} inputMode="numeric" maxLength={4} autoComplete="off" value={value.year} onChange={(e) => onChange({ ...value, year: e.target.value })} aria-describedby={`${id}-hint`} />
        </Field>
      </div>
      <p className="hint" id={`${id}-hint`}>{hint}</p>
    </>
  );
}

/** Theirs to set, or a parent's for a kid who has never signed in (`setsBirthday`: the server decides). */
export function BirthdayForm({ person, onDone, save: saveWord = 'Save' }: { person: Person; onDone: () => void; save?: string }) {
  const { me, reload } = useHousehold();
  const was = person.birthday;
  const [boxes, setBoxes] = useState<Boxes>({
    day: was ? String(Number(was.slice(-2))) : '', month: was ? String(Number(was.slice(-5, -3))) : '', year: was?.length === 10 ? was.slice(0, 4) : '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const self = person.id === me.id;
  const put = async (birthday: string) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(`/people/${person.id}/birthday`, { method: 'PUT', body: { birthday } }); await reload(); onDone(); toast({ text: t('toast.birthdaySaved') }); }
    catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = readBirthday(boxes.day, boxes.month, boxes.year);
    if ('error' in r) setError(r.error); else void put(r.birthday);
  };
  return (
    <form className="ks-birthday-form" onSubmit={save} noValidate>
      <BirthdayBoxes value={boxes} onChange={setBoxes} hint={`It becomes a celebration every year. The family sees the day and the age ${self ? 'you turn' : 'they turn'}; guests never do.`} />
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>{saveWord}</button>
    </form>
  );
}

/** A birthday still to be set, or one from before without its year. */
export const needsBirthday = (p: Person) => p.birthday?.length !== 10;

/** Before anything else, once: the last step of signing up, and for someone who was here before it was asked. */
export function AskBirthday({ onSignOut }: { onSignOut?: () => void }) {
  const { me } = useHousehold();
  useEffect(() => { document.title = tabTitle('Your birthday'); }, []);
  const lede = 'Everyone in the family has one here, so nobody’s day is missed. Only you can set or change yours.';
  return (
    <main className="ks-auth tone-deep has-orbs" id="main">
      <Balls n={2} />
      <div className="ks-auth-inner">
        <div className="ks-auth-bar"><span className="ks-narrow"><Logo size="sm" /></span><span className="ks-wide" aria-hidden="true" /></div>
        <div className="ks-auth-split">
          <div className="ks-auth-intro"><Logo size="lg" /><p className="ks-auth-display" aria-hidden="true">Nobody’s day is missed.</p></div>
          <section className="glass-thick ks-auth-card" aria-labelledby="ask-birthday">
            <div className="ks-center">
              <h1 className="ks-auth-title" id="ask-birthday">When were you born, {me.name}?</h1>
              <p className="ks-auth-lede">{lede}</p>
            </div>
            <BirthdayForm person={me} save="Continue" onDone={() => undefined} />
            {onSignOut && <button type="button" className="btn btn-plain" onClick={onSignOut}>Not {me.name}? Sign out</button>}
          </section>
        </div>
      </div>
    </main>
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
