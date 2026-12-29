// What a kid removed from their list (slice 1.13), on the kid's page for whoever keeps them, and on "About you" (/you,
// slice 4.8) for the person themselves once they are no longer a kid.
import { useState } from 'react';
import { api, message, type RemovedWish, type Wish } from './api';
import { ago } from './format';
import { t } from './i18n';
import { toast } from './toast';
import { Group, useBusy } from './ui';

/**
 * What a kid removed from their list, for whoever keeps the kid (slice 1.13): each with "Put it back", which returns it
 * to the list as it was, with anything someone was getting for it. The server sends it to those keepers only, and to
 * the person themselves (`self`) once they are no longer a kid.
 */
export function RemovedGroup({ kid, self, removed, onChanged }: { kid: string; self: boolean; removed: RemovedWish[]; onChanged: () => Promise<unknown> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const putBack = async (w: RemovedWish) => {
    if (!guard.start()) return;
    setError(null);
    try {
      const back = await api<Wish>(`/wishes/${w.id}/restore`, { method: 'POST' });
      await onChanged();
      // One removed while it waited comes back waiting for the keeper's yes, not yet on the list its givers see.
      const key = back.state === 'awaiting_parent' ? 'removed.backWaitingToast' : self ? 'removed.backToastSelf' : 'removed.backToast';
      toast({ text: t(key, { wish: w.name, name: kid }) });
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Group title={t(self ? 'removed.titleSelf' : 'removed.title', { name: kid })} footer={t(self ? 'removed.footSelf' : 'removed.foot', { name: kid })}>
      {removed.map((w) => (
        <li className="row" key={w.id} data-row={w.id}>
          <span className="row-main">
            <span className="row-title">{w.name}</span>
            <span className="row-sub">{w.celebration ? t('removed.subFor', { list: w.celebration.name, when: ago(w.removedOn) }) : t('removed.subAny', { when: ago(w.removedOn) })}</span>
          </span>
          <span className="row-trail">
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={t(self ? 'removed.putBackLabelSelf' : 'removed.putBackLabel', { wish: w.name, name: kid })} onClick={() => void putBack(w)}>{t('removed.putBack')}</button>
          </span>
        </li>
      ))}
      {error && <li className="row"><span className="row-error" role="alert">{error}</span></li>}
    </Group>
  );
}
