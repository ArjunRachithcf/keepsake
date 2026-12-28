// A kid's parents, chosen by admins (spec, Family answer 4; slice 4.4): one tick at a time, each asked first, since a
// parent says yes to the kid's wishes and answers for them (and the one made a parent is told), then "Saved." Family
// settings has the ticks under each kid's row; a kid's page, which everyone who sees the kid reads its parents on, has
// them in a sheet for an admin. The server lets admins only (`PUT /people/{id}/managers`).
import { useId, useState } from 'react';
import { api, message, type Person } from './api';
import { useHousehold } from './household';
import { t } from './i18n';
import { toast } from './toast';
import { Check, Notice, Sheet, useBusy, useConfirm } from './ui';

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
