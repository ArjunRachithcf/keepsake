// Kept people (slice 4.5, ADR 0018; spec §15): someone without an account, an older relative say, kept by family
// members, who keep their list and birthday. "Add someone" offers it; their page says who keeps them; and when someone
// signs up with their name, their keepers and the admins are asked whether it is the same person (`samePerson` on the
// page, `same_person` in the news): yes makes the two one, no leaves them apart. An admin may join them by hand too.
import { useId, useState } from 'react';
import { api, message, refused, type Person, type PersonRef } from './api';
import { BirthdayBoxes, readBirthday, type Boxes } from './birthday';
import { parentNames, useHousehold } from './household';
import { t } from './i18n';
import { useGo } from './router';
import { toast } from './toast';
import { Check, Group, Level, Notice, Sheet, useBusy, useConfirm } from './ui';

/** "Someone without an account" from "Add someone": their name, birthday, who else keeps them and, where there is a choice, their circles. */
export function AddKept({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (id: string) => void }) {
  return <Sheet full title={t('kept.title')} open={open} onClose={onClose}>{open && <KeptForm onAdded={onAdded} />}</Sheet>;
}

function KeptForm({ onAdded }: { onAdded: (id: string) => void }) {
  const { household, me, reload } = useHousehold();
  const id = useId();
  const ask = useConfirm();
  const [name, setName] = useState('');
  const [born, setBorn] = useState<Boxes>({ day: '', month: '', year: '' });
  const [others, setOthers] = useState<string[]>([]);
  const [circles, setCircles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const n = name.trim();
  // keepers sign in: grown-ups with an account
  const grownUps = household.people.filter((p) => p.role !== 'kid' && !p.kept && p.id !== me.id);
  // circles to place them in besides those that take new people: an admin's any, anyone else's those they steward
  // (ADR 0018 "Who edits": only admins and its stewards set a circle's people)
  const offered = (household.circles ?? []).filter((c) => !c.autoJoin && (me.role === 'admin' || c.members.some((m) => m.personId === me.id && m.steward)));

  const add = async (birthday: string): Promise<Person | null> => {
    const body = { name: n, birthday, keeperIds: others, circleIds: circles };
    try { return await api<Person>('/people/kept', { method: 'POST', body }); } catch (e) {
      if (!(refused(e, 409, 'member_name_like') || refused(e, 409, 'member_name_guest_like'))) throw e;
      if (!(await ask({ title: t('newPerson.anywayTitle', { name: n }), body: t('child.anywayBody', { name: n }), confirm: t('newPerson.anywayYes', { name: n }), dismiss: t('newPerson.changeName') }))) return null;
      return api<Person>('/people/kept', { method: 'POST', body: { ...body, confirmName: true } });
    }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!n) return setError(t('child.writeName'));
    const r = readBirthday(born.day, born.month, born.year);
    if ('error' in r) return setError(r.error);
    if (!guard.start()) return;
    setError(null);
    try {
      const p = await add(r.birthday);
      if (!p) return;
      await reload();
      onAdded(p.id);
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  const home = (cid: string) => household.circles?.find((c) => c.id === cid)?.kind === 'home';
  const tick = (cid: string, on: boolean) => setCircles(on ? [...circles.filter((x) => !(home(cid) && home(x))), cid] : circles.filter((x) => x !== cid));

  return (
    <form className="ks-steps" onSubmit={submit} noValidate>
      <div className="ks-step">
        {/* one title: the sheet's heading names it to a screen reader; this is it on the screen */}
        <p className="ks-step-title" aria-hidden="true">{t('kept.title')}</p>
        <p className="ks-step-sub">{t('kept.sub')}</p>
        <label className="ks-step-label" htmlFor={`${id}-name`}>{t('child.name')}</label>
        <input className="ks-box" id={`${id}-name`} value={name} maxLength={60} autoComplete="off" onChange={(e) => { setName(e.target.value); setError(null); }} />
        <div className="ks-child-born" role="group" aria-label={t('child.born')}>
          <BirthdayBoxes value={born} onChange={(b) => { setBorn(b); setError(null); }} hint={t('child.bornHint')} />
        </div>
        <p className="ks-step-label" id={`${id}-keep`}>{t('kept.keepers')}</p>
        <div className="ks-child-yes" role="group" aria-labelledby={`${id}-keep`}>
          {/* whoever adds them always keeps them: a ticked box like the others', that cannot be unticked */}
          <Check label={t('person.you')} checked disabled onChange={() => undefined} />
          {grownUps.map((g) => <Check key={g.id} label={g.name} checked={others.includes(g.id)} onChange={(on) => setOthers(on ? [...others, g.id] : others.filter((o) => o !== g.id))} />)}
        </div>
        {offered.length > 0 && (
          <>
            <p className="ks-step-label" id={`${id}-in`}>{t('kept.circles')}</p>
            <div className="ks-child-yes" role="group" aria-labelledby={`${id}-in`}>
              {offered.map((c) => <Check key={c.id} label={c.name} checked={circles.includes(c.id)} onChange={(on) => tick(c.id, on)} />)}
            </div>
          </>
        )}
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="submit" className="ks-cta" disabled={busy} aria-busy={busy}><span>{n ? t('newPerson.anywayYes', { name: n }) : t('kept.add')}</span></button>
      </Level>
    </form>
  );
}

/**
 * A kept grown-up's keepers on their page (slice 4.5), for everyone who sees them: who keeps their list, as a kid's
 * Parents group says it; an admin changes them here, one tick at a time.
 */
export function KeepersGroup({ person, onChanged }: { person: Person; onChanged: () => Promise<unknown> }) {
  const { household, me } = useHousehold();
  const [open, setOpen] = useState(false);
  const admin = me.role === 'admin';
  const names = person.managers.length ? parentNames(person.managers, me.id, household, t('person.you')) : null;
  return (
    <>
      <Group title={t('kept.keepersTitle')} footer={t('kept.foot', { name: person.name })}
        head={admin ? <button type="button" className="btn btn-plain" aria-label={t('kept.changeLabel', { name: person.name })} onClick={() => setOpen(true)}>{t('parents.change')}</button> : undefined}>
        <li className="row"><span className="row-main"><span className="row-label">{names ?? t('kept.admins')}</span></span></li>
      </Group>
      {admin && <KeepersSheet person={person} open={open} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </>
  );
}

function KeepersSheet({ person, open, onClose, onChanged }: { person: Person; open: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const { household, me } = useHousehold();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const grownUps = household.people.filter((p) => p.role !== 'kid' && !p.kept);
  const set = async (g: Person, on: boolean) => {
    if (!guard.start()) return;
    setError(null);
    try {
      const next = on ? [...person.managers, g.id] : person.managers.filter((m) => m !== g.id);
      await api(`/people/${person.id}/managers`, { method: 'PUT', body: { managerIds: next } });
      toast({ text: t('toast.saved') });
      await onChanged();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Sheet title={t('kept.sheetTitle', { name: person.name })} open={open} onClose={() => { setError(null); onClose(); }}>
      <fieldset className="ks-checks ks-parents-pick">
        <legend className="sr-only">{t('kept.sheetTitle', { name: person.name })}</legend>
        <p className="hint">{t('kept.sheetHint', { name: person.name })}</p>
        <span className="ks-checks-row">
          {grownUps.map((g) => <Check key={g.id} label={g.id === me.id ? t('settings.you', { name: g.name }) : g.name} checked={person.managers.includes(g.id)} disabled={busy} onChange={(on) => void set(g, on)} />)}
        </span>
      </fieldset>
      {error && <Notice kind="error">{error}</Notice>}
    </Sheet>
  );
}

/**
 * "The same person?" on a kept person's page (slice 4.5): for their keepers and the admins, each account whose name
 * matched theirs, with Yes and No; and for an admin, joining them with someone who has an account by hand. Yes asks
 * once more, since the two become one for good.
 */
export function SamePerson({ person, asked, onChanged }: { person: Person; asked: PersonRef[]; onChanged: () => Promise<unknown> }) {
  const { household, me, reload } = useHousehold();
  const go = useGo();
  const rowId = useId();
  const ask = useConfirm();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const admin = me.role === 'admin';
  const join = async (a: PersonRef) => {
    if (!(await ask({ title: t('same.joinTitle', { account: a.name, name: person.name }), body: t('same.joinBody', { account: a.name, name: person.name }), confirm: t('same.joinYes'), dismiss: t('same.notNow') }))) return;
    if (!guard.start()) return;
    setError(null);
    try {
      await api(`/people/${person.id}/join`, { method: 'POST', body: { accountId: a.id } });
      setPicking(false);
      toast({ text: t('same.joined', { account: a.name, name: person.name }) });
    } catch (e) { setError(message(e)); guard.end(); return; }
    // the joined person keeps the kept one's page; a keeper of a grown-up keeps them no longer, and may not see them any
    // more (no circle shared): the page is then gone for the reader, who goes back to Family
    try {
      await reload();
      const still = await api(`/people/${person.id}`).then(() => true, () => false);
      if (still) await onChanged(); else go('/family');
    } finally { guard.end(); }
  };
  const apart = async (a: PersonRef) => {
    if (!guard.start()) return;
    setError(null);
    try {
      await api(`/people/${person.id}/join/${a.id}`, { method: 'DELETE' });
      toast({ text: t('same.apart', { account: a.name, name: person.name }) });
      await onChanged();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  if (!asked.length && !admin) return null;
  // accounts an admin may join them with: anyone who has one, but the admin themselves
  const accounts = household.people.filter((p) => !p.kept && p.id !== me.id && p.id !== person.id);
  return (
    <>
      <Group title={t('same.title')} footer={asked.length ? t('same.foot', { name: person.name }) : undefined}>
        {asked.map((a) => (
          <li key={a.id} className="row ks-same">
            {/* each row's buttons say which account they answer about, as there may be several */}
            <span className="row-main"><span className="row-title wrap" id={`${rowId}-${a.id}`}>{t('same.ask', { account: a.name, name: person.name })}</span></span>
            <span className="ks-same-act">
              <button type="button" className="btn" disabled={busy} aria-describedby={`${rowId}-${a.id}`} onClick={() => void join(a)}>{t('same.yes')}</button>
              <button type="button" className="btn" disabled={busy} aria-describedby={`${rowId}-${a.id}`} onClick={() => void apart(a)}>{t('same.no')}</button>
            </span>
          </li>
        ))}
        {admin && accounts.length > 0 && (
          <li className="row"><button type="button" className="btn btn-plain" onClick={() => setPicking(true)}>{t('same.byHand', { name: person.name })}</button></li>
        )}
      </Group>
      {error && <Notice kind="error">{error}</Notice>}
      {admin && (
        <Sheet title={t('same.pickTitle', { name: person.name })} open={picking} onClose={() => setPicking(false)}>
          <p className="hint">{t('same.pickHint', { name: person.name })}</p>
          <div className="ks-buttons ks-same-pick">
            {accounts.map((a) => <button key={a.id} type="button" className="btn btn-block" disabled={busy} onClick={() => void join(a)}>{a.name}</button>)}
          </div>
        </Sheet>
      )}
    </>
  );
}
