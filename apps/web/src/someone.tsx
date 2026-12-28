// "Add someone" (slice 4.4, Family board F; spec §15): one chooser, under "Manage" on Family, under the plus on Family
// and on Family settings, between a child (any grown-up who is their parent or legal guardian, spec 2026-12-25) and a
// grown-up who signs in. Standalone an admin adds the grown-up and makes their one-time sign-in link at once; under
// HomersLab grown-ups join at the edge, through its invitation when Family settings has one. Where the reader cannot
// add a grown-up, the choice says why and whom to ask instead of leading nowhere. Someone without an account (kept
// people, slice 4.5): any grown-up, in both modes, who keeps them then (kept.tsx).
import { useId, useState } from 'react';
import { api, DEFAULT_EDGE_NAME, message, refused, type OneTimeLink, type Person } from './api';
import { AddChild } from './child';
import { AddKept } from './kept';
import { withEdgeLanguage } from './edge-language';
import { useFreshSignIn } from './fresh';
import { eitherOf, weekdayDate } from './format';
import { useHousehold } from './household';
import { language, t } from './i18n';
import { Icon } from './icons';
import { Level, MadeLink, Notice, Sheet, Switch, useBusy, useConfirm } from './ui';

type Step = 'choose' | 'child' | 'grownUp' | 'kept';

/**
 * What "A grown-up who signs in" does for this reader: a form (standalone, an admin), the edge's invitation (under
 * HomersLab, when Family settings has one: only admins are sent its address), or a reason with whom to ask.
 */
export type GrownUpWay = { form: true } | { invite: string } | { why: string };
export function grownUpWay(h: { mode: string; inviteUrl?: string | null; edgeName?: string | null; me: Pick<Person, 'role'>; people: Pick<Person, 'name' | 'role'>[] }): GrownUpWay {
  const admin = h.me.role === 'admin';
  const admins = h.people.filter((p) => p.role === 'admin').map((p) => p.name);
  const asked = { who: admins.length ? 'some' : 'none', names: eitherOf(admins) };
  const edge = h.edgeName ?? DEFAULT_EDGE_NAME;
  if (h.mode === 'standalone') return admin ? { form: true } : { why: t('someone.grownUpAsk', asked) };
  if (admin) return h.inviteUrl ? { invite: h.inviteUrl } : { why: t('someone.grownUpEdgeNone', { edge }) };
  return { why: t('someone.grownUpEdgeAsk', { ...asked, edge }) };
}

/** The chooser, then the form chosen; `onAdded` once someone is in the family, with their id. */
export function AddSomeone({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  const { household, me } = useHousehold();
  const [step, setStep] = useState<Step>('choose');
  // each time it opens, it starts at the choice
  const [was, setWas] = useState(open);
  if (open !== was) { setWas(open); if (open) setStep('choose'); }
  const way = grownUpWay({ ...household, me });
  const edge = household.edgeName ?? DEFAULT_EDGE_NAME;
  const done = (id: string) => { onClose(); onAdded(id); };
  return (
    <>
      <Sheet title={t('someone.title')} open={open && step === 'choose'} onClose={onClose}>
        <div className="ks-ask ks-someone">
          <button type="button" className="is-child" onClick={() => setStep('child')}><Icon name="plus" /><span><b>{t('someone.child')}</b>{t('someone.childSub', { mode: household.mode === 'standalone' ? 'standalone' : 'other' })}</span></button>
          {'form' in way && <button type="button" className="is-grown" onClick={() => setStep('grownUp')}><Icon name="plus" /><span><b>{t('someone.grownUp')}</b>{t('someone.grownUpLink')}</span></button>}
          {'invite' in way && (
            // another site, so a new tab, asking the edge's flow page for the reader's language (slice 2.5)
            <a className="is-grown" href={withEdgeLanguage(way.invite, language())} target="_blank" rel="noopener noreferrer" onClick={onClose}>
              <Icon name="external" /><span><b>{t('someone.grownUp')}</b>{t('household.inviteSub', { edge })}</span>
            </a>
          )}
          {'why' in way && <div className="is-grown is-off"><Icon name="info" /><span><b>{t('someone.grownUp')}</b>{way.why}</span></div>}
          <button type="button" className="is-kept" onClick={() => setStep('kept')}><Icon name="plus" /><span><b>{t('someone.kept')}</b>{t('someone.keptSub')}</span></button>
        </div>
      </Sheet>
      <AddChild open={open && step === 'child'} onClose={onClose} onAdded={done} />
      <AddKept open={open && step === 'kept'} onClose={onClose} onAdded={done} />
      {'form' in way && (
        <Sheet full title={t('someone.grownUp')} open={open && step === 'grownUp'} onClose={onClose}>
          {open && step === 'grownUp' && <GrownUpForm onAdded={done} />}
        </Sheet>
      )}
    </>
  );
}

/**
 * Standalone, for an admin: a grown-up by name (an admin too, if ticked), then their one-time sign-in link, as Family
 * settings makes it. Once they are added they stay, whatever becomes of the link: a new one is made in Family settings.
 */
function GrownUpForm({ onAdded }: { onAdded: (id: string) => void }) {
  const { reload } = useHousehold();
  const id = useId();
  const ask = useConfirm();
  const freshly = useFreshSignIn();
  const [name, setName] = useState('');
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ person: Person; link?: OneTimeLink } | null>(null);
  const [busy, guard] = useBusy();
  const n = name.trim();

  const add = async (): Promise<Person | null> => {
    const body = { name: n, role: admin ? 'admin' : 'adult' };
    try { return await api<Person>('/people', { method: 'POST', body }); } catch (e) {
      const guest = refused(e, 409, 'member_name_guest_like');
      if (!guest && !refused(e, 409, 'member_name_like')) throw e;
      if (!(await ask({ title: t('newPerson.anywayTitle', { name: n }), body: t(guest ? 'household.anywayBody' : 'child.anywayBody', { name: n }), confirm: t('newPerson.anywayYes', { name: n }), dismiss: t('newPerson.changeName') }))) return null;
      return api<Person>('/people', { method: 'POST', body: { ...body, confirmName: true } });
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!n) return setError(t('child.writeName'));
    if (!guard.start()) return;
    setError(null);
    try {
      const person = await add();
      if (!person) return;
      const link = await freshly(() => api<OneTimeLink>(`/people/${person.id}/invites`, { method: 'POST' })).catch(() => undefined);
      await reload();
      setMade({ person, link });
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };

  if (made) return (
    <div className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-title">{t('child.inFamily', { name: made.person.name })}</h3>
        {made.link ? (
          <ul className="ks-child-link">
            <MadeLink title={t('signInLink.title', { name: made.person.name })} url={made.link.url}>
              <p>{t('household.linkSend', { name: made.person.name, date: weekdayDate(made.link.expiresAt) })}</p>
            </MadeLink>
          </ul>
        ) : <p className="ks-step-sub">{t('someone.linkLater', { name: made.person.name })}</p>}
      </div>
      <Level><button type="button" className="ks-cta" onClick={() => onAdded(made.person.id)}><span>{t('child.done')}</span></button></Level>
    </div>
  );
  return (
    <form className="ks-steps" onSubmit={submit} noValidate>
      <div className="ks-step">
        {/* one title: the sheet's heading names it to a screen reader; this is it on the screen */}
        <p className="ks-step-title" aria-hidden="true">{t('someone.grownUp')}</p>
        <p className="ks-step-sub">{t('someone.grownUpLink')}</p>
        <label className="ks-step-label" htmlFor={`${id}-name`}>{t('child.name')}</label>
        <input className="ks-box" id={`${id}-name`} value={name} maxLength={60} autoComplete="off" onChange={(e) => { setName(e.target.value); setError(null); }} />
        <div className="ks-step-row is-switch"><Switch label={t('someone.admin')} hint={t('someone.adminHint')} checked={admin} onChange={setAdmin} /></div>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="submit" className="ks-cta" disabled={busy} aria-busy={busy}><span>{n ? t('newPerson.anywayYes', { name: n }) : t('child.add')}</span></button>
      </Level>
    </form>
  );
}
