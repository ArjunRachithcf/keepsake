// Names on a person's page (slice 4.7): the name someone goes by in Keepsake (a display name: theirs to choose, or their
// keepers' for a kid or someone without an account; everyone reads it, guests too), what the reader calls them (a
// nickname, "Papa": the reader's alone, beside their name and in running copy), and, for whoever decides for a kid,
// what the kid calls them (the server lists those kids: `PersonPage.kidsCall`). Each opens a small sheet with one field.
import { useId, useState } from 'react';
import { api, message, type PersonPage } from './api';
import { useHousehold } from './household';
import { rich, t } from './i18n';
import { toast } from './toast';
import { Field, Group, Notice, SR, Sheet, useBusy } from './ui';

type Editing = { kind: 'goesBy' } | { kind: 'call'; kidId: string | null };

export function NamesGroup({ page, onChanged }: { page: PersonPage; onChanged: () => Promise<unknown> | void }) {
  const { me, called, who } = useHousehold();
  const [editing, setEditing] = useState<Editing | null>(null);
  const p = page.person;
  const self = p.id === me.id;
  // their own name here, never the reader's word for them: "What you call Léo: Tonton"
  const name = called(p, { ownName: true });
  // a kid's name is their parents' to choose (the server refuses the kid's own change)
  const setsName = self ? me.role !== 'kid' : page.keeps;
  const kids = page.kidsCall ?? [];
  if (!setsName && self && !kids.length) return null;
  const row = (label: string, value: string | null, open: Editing, key: string) => (
    <li className="row" key={key}>
      <span className="row-main"><span className="row-label">{label}</span><span className={value ? 'row-sub wrap' : 'row-sub'}>{value ?? t('names.notSet')}</span></span>
      <span className="row-trail">
        {/* the visible word starts what a screen reader hears ("Add: What you call Anne"), so a voice naming it reaches it */}
        <button type="button" className="btn btn-sm" onClick={() => setEditing(open)}>{rich(value ? 'names.changeFor' : 'names.addFor', { what: label }, SR)}</button>
      </span>
    </li>
  );
  const kidLabel = (kidId: string) => (self ? t('names.kidCallsYou', { kid: who(kidId).name }) : t('names.kidCalls', { kid: who(kidId).name, name }));
  const title = !editing ? '' : editing.kind === 'goesBy' ? (self ? t('names.goesByTitleSelf') : t('names.goesByTitle', { name }))
    : editing.kidId ? kidLabel(editing.kidId) : t('names.youCall', { name });
  const current = !editing ? null : editing.kind === 'goesBy' ? (p.displayName ?? null)
    : editing.kidId ? kids.find((k) => k.kidId === editing.kidId)?.name ?? null : p.callName ?? null;
  return (
    <>
      <Group title={t('names.title')} footer={self ? undefined : kids.length ? t('names.footKids', { name }) : t('names.foot', { name })}>
        {setsName && row(self ? t('names.goesBySelf') : t('names.goesBy'), p.name, { kind: 'goesBy' }, 'goesBy')}
        {!self && row(t('names.youCall', { name }), p.callName ?? null, { kind: 'call', kidId: null }, 'call')}
        {kids.map((k) => row(kidLabel(k.kidId), k.name, { kind: 'call', kidId: k.kidId }, `kid-${k.kidId}`))}
      </Group>
      <Sheet title={title} open={editing !== null} onClose={() => setEditing(null)}>
        {editing && <NameForm key={`${editing.kind}-${editing.kind === 'call' ? editing.kidId : ''}`} editing={editing} page={page} current={current} name={name}
          onDone={async () => { setEditing(null); await onChanged(); }} />}
      </Sheet>
    </>
  );
}

function NameForm({ editing, page, current, name, onDone }: { editing: Editing; page: PersonPage; current: string | null; name: string; onDone: () => Promise<void> }) {
  const id = useId();
  const { me, reload, who } = useHousehold();
  const p = page.person;
  const self = p.id === me.id;
  const [value, setValue] = useState(current ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, guard] = useBusy();
  const goesBy = editing.kind === 'goesBy';
  const kidId = editing.kind === 'call' ? editing.kidId : null;
  const hint = goesBy ? (self ? t('names.goesByHintSelf') : t('names.goesByHint', { name }))
    : kidId ? (self ? t('names.callHintKidYou', { kid: who(kidId).name }) : t('names.callHintKid', { kid: who(kidId).name, name })) : t('names.callHint', { name });
  const save = async (to: string | null) => {
    if (!guard.start()) return;
    setError(null);
    try {
      if (goesBy) await api(self ? '/me/settings' : `/people/${p.id}/settings`, { method: 'PATCH', body: { displayName: to } });
      else await api(`/people/${p.id}/nickname`, { method: 'PUT', body: kidId ? { name: to, kidId } : { name: to } });
      // every page names them from the household: read it again
      await reload();
      await onDone();
      toast({ text: t(goesBy ? 'toast.nameSaved' : 'toast.callSaved') });
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void save(value.trim() || null); }}>
      <Field label={t(goesBy ? 'names.goesByField' : 'names.callField')} id={id} hint={hint}>
        <input className="input" id={id} value={value} maxLength={60} autoComplete="off" aria-describedby={`${id}-hint`} onChange={(e) => setValue(e.target.value)} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>{t('names.save')}</button>
      {current !== null && <button type="button" className="btn btn-plain btn-block" disabled={saving} onClick={() => void save(null)}>{goesBy ? (self ? t('names.useOwnSelf') : t('names.useOwn', { name })) : t('names.forget')}</button>}
    </form>
  );
}
