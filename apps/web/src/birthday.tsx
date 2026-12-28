// A birthday (ADR 0007): the day, the month and the year. Saving it makes their yearly celebration.
// Three plain boxes rather than the phone's date wheel: nobody should have to spin back to 1948.
import { useEffect, useId, useState } from 'react';
import { api, keepFailure, message, type Failure, type Person } from './api';
import { monthNames, houseToday } from './format';
import { useHousehold } from './household';
import { Field, Notice, tabTitle, useBusy, Balls } from './ui';
import { Logo } from './logo';
import { toast } from './toast';
import { choosePersonLanguage, t, useLocale } from './i18n';
import { AuthFoot } from './language-pick';

/** What the three boxes say as the API's birthday (YYYY-MM-DD), or why not, in the page's language. */
export function readBirthday(day: string, month: string, year: string, now = houseToday()): { birthday: string } | { error: string } {
  if (!day || !month) return { error: t('birthdayForm.dayMonth') };
  if (!year.trim()) return { error: t('birthdayForm.yearToo') };
  const y = year.trim();
  if (!/^(19|20)\d{2}$/.test(y)) return { error: t('birthdayForm.fourDigits') };
  const md = `${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const last = new Date(Date.UTC(Number(y), Number(month), 0)).getUTCDate();
  // the year as written, never a number the language would group ("1,985")
  if (Number(day) > last) return { error: t('birthdayForm.shortMonth', { month: monthNames()[Number(month) - 1]!, year: y, days: last }) };
  if (`${y}-${md}` > now) return { error: t('birthdayForm.notYet') };
  return { birthday: `${y}-${md}` };
}

export interface Boxes { day: string; month: string; year: string }

/** Why the boxes as sent are no birthday, in the page's language. */
const mistake = (b: Boxes) => {
  const r = readBirthday(b.day, b.month, b.year);
  return 'error' in r ? r.error : '';
};

/** The three boxes; `hint` is read out with the year. */
export function BirthdayBoxes({ value, onChange, hint }: { value: Boxes; onChange: (v: Boxes) => void; hint: string }) {
  useLocale();
  const id = useId();
  return (
    <>
      <div className="ks-birthday">
        <Field label={t('birthdayForm.day')} id={`${id}-d`}>
          <select className="select" id={`${id}-d`} value={value.day} onChange={(e) => onChange({ ...value, day: e.target.value })}>
            <option value="">–</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </Field>
        <Field label={t('birthdayForm.month')} id={`${id}-m`}>
          <select className="select" id={`${id}-m`} value={value.month} onChange={(e) => onChange({ ...value, month: e.target.value })}>
            <option value="">–</option>{monthNames().map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </Field>
        <Field label={t('birthdayForm.year')} id={`${id}-y`}>
          <input className="input" id={`${id}-y`} inputMode="numeric" maxLength={4} autoComplete="off" value={value.year} onChange={(e) => onChange({ ...value, year: e.target.value })} aria-describedby={`${id}-hint`} />
        </Field>
      </div>
      <p className="hint" id={`${id}-hint`}>{hint}</p>
    </>
  );
}

/** Theirs to set, or for a kid their parents' too, signed in or not (`setsBirthday`: the server decides). `save` is the
 *  button's words, "Save" when not given. */
export function BirthdayForm({ person, onDone, save: saveWord }: { person: Person; onDone: () => void; save?: string }) {
  useLocale();
  const { me, reload } = useHousehold();
  const was = person.birthday;
  const [boxes, setBoxes] = useState<Boxes>({
    day: was ? String(Number(was.slice(-2))) : '', month: was ? String(Number(was.slice(-5, -3))) : '', year: was?.length === 10 ? was.slice(0, 4) : '',
  });
  // what went wrong, written when shown so a change of language rewrites it: the boxes as they were sent, or the save's failure
  const [error, setError] = useState<{ boxes: Boxes } | Failure | null>(null);
  const [busy, guard] = useBusy();
  const self = person.id === me.id;
  const put = async (birthday: string) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(`/people/${person.id}/birthday`, { method: 'PUT', body: { birthday } }); await reload(); onDone(); toast({ text: t('toast.birthdaySaved') }); }
    catch (e) { setError(keepFailure(e)); } finally { guard.end(); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const r = readBirthday(boxes.day, boxes.month, boxes.year);
    if ('error' in r) setError({ boxes }); else void put(r.birthday);
  };
  return (
    <form className="ks-birthday-form" onSubmit={save} noValidate>
      <BirthdayBoxes value={boxes} onChange={setBoxes} hint={t(self ? 'birthdayForm.hintSelf' : 'birthdayForm.hintOther')} />
      {error && <Notice kind="error">{'boxes' in error ? mistake(error.boxes) : message(error.e)}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>{saveWord ?? t('birthdayForm.save')}</button>
    </form>
  );
}

/** A birthday still to be set, or one from before without its year. */
export const needsBirthday = (p: Person) => p.birthday?.length !== 10;

/** Before anything else, once: the last step of signing up, and for someone who was here before it was asked. */
export function AskBirthday({ onSignOut }: { onSignOut?: () => void }) {
  const { language } = useLocale();
  const { me, reload } = useHousehold();
  useEffect(() => { document.title = tabTitle(t('askBirthday.tab')); }, [language]);
  // signed in: a language chosen here is theirs, saved first (a failed save changes nothing and says why); the server's
  // own words follow from the household's next answer
  const choose = async (code: Parameters<typeof choosePersonLanguage>[0]) => {
    await choosePersonLanguage(code, (l) => api('/me/settings', { method: 'PATCH', body: { language: l } }));
    void reload().catch(() => undefined);
  };
  const lede = t('askBirthday.lede');
  return (
    <main className="ks-auth tone-deep has-orbs" id="main">
      <Balls n={2} />
      <div className="ks-auth-inner">
        <div className="ks-auth-bar"><span className="ks-narrow"><Logo size="sm" /></span><span className="ks-wide" aria-hidden="true" /></div>
        <div className="ks-auth-split">
          <div className="ks-auth-intro"><Logo size="lg" /><p className="ks-auth-display" aria-hidden="true">{t('askBirthday.display')}</p></div>
          <section className="glass-thick ks-auth-card" aria-labelledby="ask-birthday">
            <div className="ks-center">
              <h1 className="ks-auth-title" id="ask-birthday">{t('askBirthday.title', { name: me.name })}</h1>
              <p className="ks-auth-lede">{lede}</p>
            </div>
            <BirthdayForm person={me} save={t('askBirthday.continue')} onDone={() => undefined} />
            {onSignOut && <button type="button" className="btn btn-plain" onClick={onSignOut}>{t('askBirthday.notYou', { name: me.name })}</button>}
          </section>
        </div>
        <AuthFoot choose={choose} />
      </div>
    </main>
  );
}
