// "Said no" (slice 5.1a, ADR 0019): what was said no to, kept 30 days, each with "Bring back", which returns it to
// waiting for a yes. The server sends it only to whoever could have said yes or no to each (their home: their own and
// their kids'; a kid's page: the kid's), never who suggested it. On the home screen and on a kid's page.
//
// The word that may follow a no (slice 5.1b): whoever said no may add one, or change it, from their row; it goes to the
// one who suggested the wish (with their morning batch), or to the kid whose own wish it was. The no itself is sent at
// once, with nothing asked first (slice 5.1a); the word is sent as `POST /wishes/{id}/decline { word }` on the wish
// already said no to.
import { useEffect, useId, useRef, useState } from 'react';
import { api, message, type DeclinedWish } from './api';
import { ago } from './format';
import { useHousehold } from './household';
import { toast } from './toast';
import { Group, Notice, useBusy } from './ui';
import { t } from './i18n';

/** Whoever said no writes the word that goes with it: to the suggester, or to the kid whose own wish it was. */
function WordForm({ w, onDone, onCancel }: { w: DeclinedWish; onDone: () => unknown; onCancel: () => void }) {
  const id = useId();
  const [text, setText] = useState(w.word ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const box = useRef<HTMLTextAreaElement>(null);
  // the form takes the place of the button that opened it: focus goes to its text box, not to the page
  useEffect(() => { box.current?.focus(); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    try {
      await api(`/wishes/${w.id}/decline`, { method: 'POST', body: { word: text.trim() || null } });
      await onDone();
      toast({ text: t('saidNo.wordSaved') });
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form className="ks-stack" onSubmit={save} style={{ marginTop: 10 }}>
      <label className="field-label" htmlFor={id}>{w.suggestion ? t('saidNo.wordFor') : t('saidNo.wordForKid', { name: w.person.name })}</label>
      <textarea ref={box} className="textarea" id={id} rows={2} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-hint`} />
      <p className="hint" id={`${id}-hint`}>{w.suggestion ? t('saidNo.wordHint') : t('saidNo.wordHintKid', { name: w.person.name })}</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="btn-row">
        <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy}>{t('saidNo.saveWord')}</button>
        <button type="button" className="btn btn-plain" onClick={onCancel}>{t('saidNo.cancelWord')}</button>
      </div>
    </form>
  );
}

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
  const [writing, setWriting] = useState<string | null>(null);
  // The row whose form just closed (Save or Cancel): focus goes back to its "Add a word" / "Change the word" button.
  const closed = useRef<string | null>(null);
  useEffect(() => {
    if (writing !== null || closed.current === null) return;
    document.querySelector<HTMLElement>(`[data-row="${CSS.escape(closed.current)}"] [data-word]`)?.focus();
    closed.current = null;
  }, [writing]);
  const close = (id: string) => { closed.current = id; setWriting(null); };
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
          <div className="row-main">
            <span className="row-title">{w.name}</span>
            <span className="row-sub">{[whose(w, me.id), byLine(w, me.id)].filter(Boolean).join(' · ')}</span>
            {w.word && <span className="row-note">{t('saidNo.yourWord', { word: w.word })}</span>}
            {/* only whoever said no gets their word back, and may write it (slice 5.1b) */}
            {w.declinedBy?.id === me.id && (writing === w.id
              ? <WordForm w={w} onCancel={() => close(w.id)} onDone={async () => { close(w.id); await onChanged(); }} />
              : <span className="ks-wish-actions"><button type="button" className="btn btn-sm btn-plain" data-word onClick={() => setWriting(w.id)}>{t(w.word ? 'saidNo.changeWord' : 'saidNo.addWord')}<span className="sr-only">: {w.name}</span></button></span>)}
          </div>
          <span className="row-trail">
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={t('saidNo.bringBackLabel', { wish: w.name })} onClick={() => void back(w)}>{t('saidNo.bringBack')}</button>
          </span>
        </li>
      ))}
      {error && <li className="row"><span className="row-error" role="alert">{error}</span></li>}
    </Group>
  );
}
