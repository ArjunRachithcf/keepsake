// A kid's parents, chosen by admins (spec, Family answer 4; slice 4.4): one tick at a time, each asked first, since a
// parent says yes to the kid's wishes and answers for them (and the one made a parent is told), then "Saved." Family
// settings has the ticks under each kid's row; a kid's page, which everyone who sees the kid reads its parents on, has
// them in a sheet for an admin. The server lets admins only (`PUT /people/{id}/managers`). The kid's page and the kid's
// own "About you" (/you, slice 4.8) read who they are (ParentsGroup).
import { useId, useState } from 'react';
import { api, message, type Person, type PersonPage } from './api';
import { listOf } from './format';
import { decidersOf, parentNames, useHousehold } from './household';
import { t } from './i18n';
import { toast } from './toast';
import { Check, Group, Notice, Sheet, useBusy, useConfirm } from './ui';

/**
 * Ticks or unticks `g` as a parent of `kid`, once the admin says yes: true when it was saved, false when they said no.
 * A refusal is thrown, for the page to say.
 */
export function useParentTick(): (kid: Pick<Person, 'id' | 'name' | 'managers'>, g: Pick<Person, 'id' | 'name'>, on: boolean) => Promise<boolean> {
  const { me } = useHousehold();
  const ask = useConfirm();
  return async (kid, g, on) => {
    const you = g.id === me.id;
    const next = on ? [...kid.managers, g.id] : kid.managers.filter((m) => m !== g.id);
    const p = { name: g.name, kid: kid.name };
    const extra = on && kid.managers.length === 0 ? ` ${t('parents.first')}` : !on && next.length === 0 ? ` ${t('parents.last')}` : '';
    const yes = await ask(on
      ? { title: t(you ? 'parents.makeTitleYou' : 'parents.makeTitle', p), body: t(you ? 'parents.makeBodyYou' : 'parents.makeBody', p) + extra,
        confirm: t(you ? 'parents.makeYesYou' : 'parents.makeYes', p), dismiss: t('parents.no') }
      : { title: t(you ? 'parents.dropTitleYou' : 'parents.dropTitle', p), body: t(you ? 'parents.dropBodyYou' : 'parents.dropBody', p) + extra,
        confirm: t('parents.dropYes'), dismiss: t('parents.no') });
    if (!yes) return false;
    await api(`/people/${kid.id}/managers`, { method: 'PUT', body: { managerIds: next } });
    toast({ text: t('toast.saved') });
    return true;
  };
}

/**
 * On a kid's page, for an admin: the household's grown-ups, each a tick, as under the kid's row in Family settings.
 * `onChanged` reads the household and the page again, so the ticks and the Parents group follow at once.
 */
export function ParentsSheet({ kid, open, onClose, onChanged }: { kid: Pick<Person, 'id' | 'name' | 'managers'>; open: boolean; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const { household, me } = useHousehold();
  const id = useId();
  const tick = useParentTick();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const grownUps = household.people.filter((p) => p.role !== 'kid');
  const set = async (g: Person, on: boolean) => {
    if (!guard.start()) return;
    setError(null);
    try { if (await tick(kid, g, on)) await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Sheet title={t('parents.sheetTitle', { kid: kid.name })} open={open} onClose={() => { setError(null); onClose(); }} describedBy={`${id}-hint`}>
      <fieldset className="ks-checks ks-parents-pick">
        <legend className="sr-only">{t('parents.sheetTitle', { kid: kid.name })}</legend>
        <p className="hint" id={`${id}-hint`}>{t('settings.parentsHint', { kid: kid.name })}</p>
        <span className="ks-checks-row">
          {grownUps.map((g) => <Check key={g.id} label={g.id === me.id ? t('settings.you', { name: g.name }) : g.name} checked={kid.managers.includes(g.id)} disabled={busy} onChange={(on) => void set(g, on)} />)}
        </span>
      </fieldset>
      {error && <Notice kind="error">{error}</Notice>}
    </Sheet>
  );
}

/**
 * A kid's parents, for everyone who sees the kid's page (slice 1.8): who keeps the kid's list and says yes to what
 * others suggest, or, with none chosen, that the admins do; said as "you" to the reader who keeps the list, and to the
 * kid on their own page about "your list". Admins choose them right here, in a sheet (slice 4.4, Family answer 4), as
 * under the kid's row in Family settings; to everyone else it is read-only.
 */
export function ParentsGroup({ kid, onChanged }: { kid: PersonPage['person']; onChanged: () => Promise<unknown> }) {
  const { me, household, who, reload } = useHousehold();
  const [open, setOpen] = useState(false);
  const d = decidersOf(kid, household.people);
  // parents chosen, whether or not any of them is still a grown-up (`who` is `anyone` when none is)
  const chosen = kid.managers.length > 0;
  const admin = me.role === 'admin';
  const change = admin ? <button type="button" className="btn btn-plain" aria-label={t(chosen ? 'parents.changeLabel' : 'parents.chooseLabel', { kid: kid.name })} onClick={() => setOpen(true)}>{t(chosen ? 'parents.change' : 'parents.choose')}</button> : undefined;
  const names = chosen && d.ids.length ? parentNames(d.ids, me.id, household, t('person.you')) : null;
  // on the kid's own page it is said to the kid, about their list; to a reader who keeps it, it says "you"
  const own = kid.id === me.id;
  const keeper = !own && d.ids.includes(me.id);
  const others = d.ids.filter((x) => x !== me.id).map((x) => who(x).name);
  const keepers = { kid: kid.name, others: others.length ? 'some' : 'none', names: listOf(others) };
  // chosen, but none of them a grown-up any more (a role changed since): nobody keeps the list, admins included
  const left = chosen && !d.ids.length;
  const foot = left ? t('parents.footNoneLeft')
    : names ? (own ? t('parents.footOwn', { who: d.who, names }) : keeper ? t('parents.footKeeper', keepers) : t('parents.foot', { kid: kid.name, who: d.who }))
    : own ? t('parents.footNoneOwn', { who: d.who }) : keeper ? t('parents.footNoneKeeper', keepers) : t('parents.footNone', { kid: kid.name, who: d.who });
  return (
    <>
      <Group title={t('parents.title')} head={change} footer={foot}>
        <li className="row"><span className="row-main"><span className="row-label">{names ?? (left ? t('parents.noneLeft') : own ? t('parents.none') : t('parents.noneFor', { kid: kid.name }))}</span></span></li>
      </Group>
      {admin && <ParentsSheet kid={kid} open={open} onClose={() => setOpen(false)} onChanged={() => Promise.all([reload(), onChanged()])} />}
    </>
  );
}
