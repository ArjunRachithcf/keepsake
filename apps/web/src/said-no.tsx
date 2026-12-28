// "Said no" (slice 5.1a, ADR 0019): what was said no to, kept 30 days, each with "Bring back", which returns it to
// waiting for a yes. The server sends it only to whoever could have said yes or no to each (their home: their own and
// their kids'; a kid's page: the kid's), never who suggested it. On the home screen and on a kid's page.
import { useState } from 'react';
import { api, message, type DeclinedWish } from './api';
import { ago } from './format';
import { useHousehold } from './household';
import { toast } from './toast';
import { Group, useBusy } from './ui';
import { t } from './i18n';

/** Who said no and when, and what it was for: "You said no today, for Christmas." */
function byLine(w: DeclinedWish, meId: string): string {
  const when = ago(w.declinedOn);
  const you = w.declinedBy?.id === meId;
  if (w.celebration) {
    return you ? t('saidNo.byYou', { when, list: w.celebration.name })
      : w.declinedBy ? t('saidNo.by', { name: w.declinedBy.name, when, list: w.celebration.name }) : t('saidNo.byNobody', { when, list: w.celebration.name });
  }
  return you ? t('saidNo.byYouAny', { when }) : w.declinedBy ? t('saidNo.byAny', { name: w.declinedBy.name, when }) : t('saidNo.byNobodyAny', { when });
}

/** Whose it is, where that is not the reader: "A suggestion for Mia", "Mia’s own wish". */
function whose(w: DeclinedWish, meId: string): string | null {
  if (w.person.id === meId) return null;
  return w.suggestion ? t('saidNo.suggestionFor', { name: w.person.name }) : t('saidNo.ownWish', { name: w.person.name });
}

export function SaidNoGroup({ wishes, onChanged }: { wishes: DeclinedWish[]; onChanged: () => unknown }) {
  const { me } = useHousehold();
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const back = async (w: DeclinedWish) => {
    if (!guard.start()) return;
    setError(null);
    try {
      await api(`/wishes/${w.id}/restore`, { method: 'POST' });
      await onChanged();
      toast({ text: t('saidNo.backToast', { wish: w.name }) });
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Group title={t('saidNo.title')} footer={t('saidNo.foot')}>
      {wishes.map((w) => (
        <li className="row" key={w.id} data-row={w.id}>
          <span className="row-main">
            <span className="row-title">{w.name}</span>
            <span className="row-sub">{[whose(w, me.id), byLine(w, me.id)].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="row-trail">
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={t('saidNo.bringBackLabel', { wish: w.name })} onClick={() => void back(w)}>{t('saidNo.bringBack')}</button>
          </span>
        </li>
      ))}
      {error && <li className="row"><span className="row-error" role="alert">{error}</span></li>}
    </Group>
  );
}
