// Adding a child (docs/security.md, POST /children): any grown-up, who says they are the parent or legal guardian. The
// child has a birthday and parents from the start; their own sign-in is a one-time link, now or later from their page.
import { useId, useState } from 'react';
import { api, message, refused, type OneTimeLink, type Person } from './api';
import { BirthdayBoxes, readBirthday, type Boxes } from './birthday';
import { useFreshSignIn } from './fresh';
import { weekdayDate } from './format';
import { useHousehold } from './household';
import { t } from './i18n';
import { Check, Level, MadeLink, Notice, Sheet, Switch, useBusy, useConfirm, useGroupHeading } from './ui';

export function AddChild({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  return <Sheet full title={t('child.title')} open={open} onClose={onClose}>{open && <ChildForm onAdded={onAdded} />}</Sheet>;
}

function ChildForm({ onAdded }: { onAdded: (id: string) => void }) {
  const { household, me, reload } = useHousehold();
  const id = useId();
  const ask = useConfirm();
  const freshly = useFreshSignIn();
  const standalone = household.mode === 'standalone';
  const [name, setName] = useState('');
  const [born, setBorn] = useState<Boxes>({ day: '', month: '', year: '' });
  const [others, setOthers] = useState<string[]>([]);
  const [signsIn, setSignsIn] = useState(false);
  const [guardian, setGuardian] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ child: Person; link: OneTimeLink } | null>(null);
  const [busy, guard] = useBusy();
  const n = name.trim();
  const grownUps = household.people.filter((p) => p.role !== 'kid' && p.id !== me.id);

  const add = async (birthday: string): Promise<Person | null> => {
    const body = { name: n, birthday, guardian, managerIds: others };
    try { return await api<Person>('/children', { method: 'POST', body }); } catch (e) {
      if (!(refused(e, 409, 'member_name_like') || refused(e, 409, 'member_name_guest_like'))) throw e;
      if (!(await ask({ title: t('newPerson.anywayTitle', { name: n }), body: t('child.anywayBody', { name: n }), confirm: t('newPerson.anywayYes', { name: n }), dismiss: t('newPerson.changeName') }))) return null;
      return api<Person>('/children', { method: 'POST', body: { ...body, confirmName: true } });
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!n) return setError(t('child.writeName'));
    const r = readBirthday(born.day, born.month, born.year);
    if ('error' in r) return setError(r.error);
    if (!guardian) return setError(t('child.onlyGuardian', { name: n }));
    if (!guard.start()) return;
    setError(null);
    try {
      const child = await add(r.birthday);
      if (!child) return;
      // From here the child is added, whatever becomes of the link: one can be made later on their page.
      const link = standalone && signsIn ? await freshly(() => api<OneTimeLink>(`/people/${child.id}/invites`, { method: 'POST' })).catch(() => undefined) : undefined;
      await reload();
      if (link) setMade({ child, link }); else onAdded(child.id);
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };

  if (made) return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">{t('child.inFamily', { name: made.child.name })}</h3>
        <p className="ks-step-sub">{t('child.openOn', { name: made.child.name })}</p>
        <ul className="ks-child-link"><LinkFor name={made.child.name} link={made.link} /></ul>
      </div>
      <Level><button type="button" className="ks-cta" onClick={() => onAdded(made.child.id)}><span>{t('child.done')}</span></button></Level>
    </div>
  );
  return (
    <form className="ks-steps" onSubmit={submit} noValidate>
      <div className="ks-step">
        {/* one title (slice 1.7): the sheet's heading, which names the dialog, says it to a screen reader; this is it on the screen */}
        <p className="ks-step-title" aria-hidden="true">{t('child.title')}</p>
        <p className="ks-step-sub">{t('child.onlyParents')}</p>
        <label className="ks-step-label" htmlFor={`${id}-name`}>{t('child.name')}</label>
        <input className="ks-box" id={`${id}-name`} value={name} maxLength={60} autoComplete="off" onChange={(e) => { setName(e.target.value); setError(null); }} />
        <div className="ks-child-born" role="group" aria-label={t('child.born')}>
          <BirthdayBoxes value={born} onChange={(b) => { setBorn(b); setError(null); }} hint={t('child.bornHint')} />
        </div>
        <p className="ks-step-label" id={`${id}-yes`}>{t('parents.title')}</p>
        <div className="ks-child-yes" role="group" aria-labelledby={`${id}-yes`}>
          {/* whoever adds a child is one of their parents: a ticked box like the others', that cannot be unticked */}
          <Check label={t('person.you')} checked disabled onChange={() => undefined} />
          {grownUps.map((g) => <Check key={g.id} label={g.name} checked={others.includes(g.id)} onChange={(on) => setOthers(on ? [...others, g.id] : others.filter((o) => o !== g.id))} />)}
        </div>
        {standalone && (
          <div className="ks-step-row is-switch ks-child-signs"><Switch label={n ? t('child.signsIn', { name: n }) : t('child.signsInNone')} checked={signsIn} onChange={setSignsIn}
            hint={t(signsIn ? 'child.signsInOn' : 'child.signsInOff')} /></div>
        )}
        <label className="ks-child-guardian">
          <input type="checkbox" checked={guardian} onChange={(e) => { setGuardian(e.target.checked); setError(null); }} />
          <span><b>{n ? t('child.iAm', { name: n }) : t('child.iAmTheir')}</b><span>{n ? t('child.everyoneSees', { name: n }) : t('child.everyoneSeesThem')}</span></span>
        </label>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="submit" className="ks-cta" disabled={busy} aria-busy={busy}><span>{n ? t('newPerson.anywayYes', { name: n }) : t('child.add')}</span></button>
      </Level>
    </form>
  );
}

function LinkFor({ name, link }: { name: string; link: OneTimeLink }) {
  return (
    <MadeLink title={t('signInLink.title', { name })} url={link.url}>
      <p>{t('child.linkBody', { date: weekdayDate(link.expiresAt), name })}</p>
    </MadeLink>
  );
}

/** On a kid's page, for their parent: a first sign-in of their own, while they have none. */
export function KidSignIn({ kid, onChanged }: { kid: Person; onChanged: () => void }) {
  const id = useId();
  const H = useGroupHeading();
  const ask = useConfirm();
  const freshly = useFreshSignIn();
  const [link, setLink] = useState<OneTimeLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    if (kid.invite && !(await ask({ title: t('signInLink.newTitle', { name: kid.name }), body: t('signInLink.newBody'), confirm: t('signInLink.newYes'), dismiss: t('signInLink.notNow') }))) return;
    setError(null);
    try {
      const l = await freshly(() => api<OneTimeLink>(`/people/${kid.id}/invites`, { method: 'POST' }));
      if (l) { setLink(l); onChanged(); }
    } catch (e) { setError(message(e)); }
  };
  const cancel = async () => {
    if (!(await ask({ title: t('signInLink.cancelTitle', { name: kid.name }), body: t('child.cancelBody'), confirm: t('signInLink.cancelYes'), dismiss: t('signInLink.keepIt'), destructive: true }))) return;
    try { await api(`/people/${kid.id}/invites`, { method: 'DELETE' }); setLink(null); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <section className="ks-section" aria-labelledby={`${id}-h`}>
      {/* h3 under "Manage {name}", like the groups beside it (4.9 review, finding 1) */}
      <div className="group-head"><H id={`${id}-h`}>{t('child.signIn', { name: kid.name })}</H></div>
      {error && <Notice kind="error">{error}</Notice>}
      {link ? <ul className="ks-child-link"><LinkFor name={kid.name} link={link} /></ul>
        : <p className="ks-step-hint">{kid.invite ? t('child.waits', { name: kid.name, date: weekdayDate(kid.invite.expiresAt) }) : t('child.noSignIn', { name: kid.name })}</p>}
      <div className="ks-buttons">
        <button type="button" className="btn ks-child-let" onClick={() => void make()}>{kid.invite ? t('signInLink.newYes') : t('child.let', { name: kid.name })}</button>
        {kid.invite && <button type="button" className="btn btn-destructive" onClick={() => void cancel()}>{t('signInLink.cancelYes')}</button>}
      </div>
    </section>
  );
}
