// "I'm bringing something else" (slice 5.5, ADR 0019): on someone else's page, a grown-up who gives to them says they
// bring something that is not on the list. The server keeps it as a wish in state `offlist` with the giver's claim on
// it, and sends it to the grown-ups who may give to the person, so nobody brings the same thing, never to the person, a
// kid or a guest before the day; after it, the person reads it among what they received, as any gift. Its giver acts
// on it on its row as on any gift they give (the gift line: bought, the day, how, and "Not me after all", which takes it
// away), and alone changes what it is and the day it is for.
import { useId, useState } from 'react';
import { api, message, type Celebration, type Wish } from './api';
import { celebratedOn, nameFor } from './blocks';
import { useHousehold } from './household';
import { t } from './i18n';
import { toast } from './toast';
import { AddRow, Group, Level, Notice, Sheet, useBusy } from './ui';
import { WishRow } from './wish';

/** An off-list gift: drawn in its own group on a person's page, never among the wishes of their list. */
export const isOffList = (w: Pick<Wish, 'state'>): boolean => w.state === 'offlist';
/**
 * Whether a person's page offers "I'm bringing something else": to whom the server takes one from (review of 5.5, 4).
 * A grown-up who is not the person, nor an account still asked whether it is them: the readers of the person's gift
 * ideas, which the page carries for them alone (`ideas`, server ideas.ts `seesIdeas`).
 */
export const offersOffList = (me: { id: string; role: string }, page: { person: { id: string }; ideas?: unknown }): boolean =>
  me.role !== 'kid' && page.person.id !== me.id && page.ideas !== undefined;

/**
 * What the reader and the other grown-ups bring someone off their list, and "I'm bringing something else". `wishes`:
 * the page's off-list gifts (the server sends them to grown-ups only); `celebrations`: the person's, to say which day it
 * is for; `all`: every celebration the reader sees, as a row reads them.
 */
export function OffListGroup({ personId, name, wishes, celebrations, all, onChanged }: {
  personId: string; name: string; wishes: Wish[]; celebrations: Celebration[]; all: Celebration[]; onChanged: () => unknown;
}) {
  const [open, setOpen] = useState<{ wish?: Wish } | null>(null);
  return (
    <>
      <Group title={t('offList.title')} footer={t('offList.foot', { name })}>
        {wishes.map((w) => <WishRow key={w.id} wish={w} celebrations={all} onChanged={onChanged} onEdit={(x) => setOpen({ wish: x })} />)}
        <AddRow label={t('offList.add')} onClick={() => setOpen({})} />
      </Group>
      <Sheet title={open?.wish ? t('offList.change') : t('offList.add')} open={open !== null} onClose={() => setOpen(null)}>
        {open && <OffListForm key={open.wish?.id ?? 'new'} personId={personId} name={name} wish={open.wish} celebrations={celebrations}
          onDone={() => { setOpen(null); void onChanged(); }} />}
      </Sheet>
    </>
  );
}

/** What it is and the day it is for: a new one (`POST /people/{id}/offlist`), or its giver's change (`PATCH /wishes/{id}`). */
function OffListForm({ personId, name, wish, celebrations, onDone }: {
  personId: string; name: string; wish?: Wish; celebrations: Celebration[]; onDone: () => void;
}) {
  const id = useId();
  const { me } = useHousehold();
  const [text, setText] = useState(wish?.name ?? '');
  // the days still to come, soonest first, and the one it is for already when that has gone
  // the days they are celebrated on (slice 6.1): a gift is never for a day they only join in
  const days = celebrations.filter((c) => (c.upcoming && celebratedOn(c).includes(personId)) || c.id === wish?.celebrationId).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const [forId, setFor] = useState<string>(wish?.celebrationId ?? days[0]?.id ?? 'any');
  const options = [...days.map((c) => ({ id: c.id, label: nameFor(c, me.id) })), { id: 'any', label: t('person.anyTime') }];
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const save = async () => {
    if (!guard.start()) return;
    setError(null);
    try {
      const celebrationId = forId === 'any' ? null : forId;
      if (wish) await api(`/wishes/${wish.id}`, { method: 'PATCH', body: { name: text.trim(), celebrationId } });
      else {
        await api(`/people/${personId}/offlist`, { method: 'POST', body: { text: text.trim(), celebrationId } });
        toast({ text: t('offList.added', { name }) });
      }
      onDone();
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate className="ks-steps">
      <div className="ks-step">
        <label className="ks-step-label" htmlFor={`${id}-text`}>{t('offList.label', { name })}</label>
        <textarea className="ks-box is-name" id={`${id}-text`} rows={2} value={text} maxLength={120} placeholder={t('offList.placeholder')} autoComplete="off"
          onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
        <p className="ks-step-label" id={`${id}-for`}>{t('offList.for')}</p>
        <div className={`ks-pick${options.length > 2 ? ' is-many' : ''}`} role="group" aria-labelledby={`${id}-for`}>
          {options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === forId} onClick={() => setFor(o.id)}>{o.label}</button>)}
        </div>
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="submit" className="ks-cta" disabled={busy || !text.trim()} aria-busy={busy}><span>{wish ? t('offList.saveChange') : t('offList.save')}</span></button>
      </Level>
    </form>
  );
}
