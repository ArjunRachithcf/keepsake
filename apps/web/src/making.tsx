// "I'm making or buying something for {name}" (slice 4.6c, ADR 0018): a kid's own note of a gift, free text. Kids see
// no claims and make none, so this is how a kid says what they are giving. The server sends the notes only to the kid
// and the kid's parents (the admins when none is set), never to the person a note is for (`PersonPage.making`):
// - on someone else's page, a kid reads their own notes for that person and writes a new one (`MakingFor`);
// - on their own page, anyone reads what they noted for others and removes it (`MakingGroup`, `self`);
// - on a kid's page, whoever keeps the kid reads the kid's notes, but those for themselves (`MakingGroup`).
import { useEffect, useId, useRef, useState } from 'react';
import { api, message, type KidGift } from './api';
import { ago } from './format';
import { rich, t } from './i18n';
import { toast } from './toast';
import { Group, useBusy } from './ui';

const sr = (c: React.ReactNode[]) => <span key="sr" className="sr-only">{c}</span>;

/**
 * A kid on someone else's page: their own notes for them, and the box to write one. `start`: words for the box, which
 * takes the focus (a wish's name, from "I'm making or buying this" in its detail, slice 4.9), a new one for each press;
 * they go in only while the box is empty, so what the kid had typed there stays (4.9 review, finding 3).
 */
export function MakingFor({ personId, name, notes, onChanged, start }: { personId: string; name: string; notes: KidGift[]; onChanged: () => Promise<unknown> | void; start?: { text: string } }) {
  const id = useId();
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!start) return;
    setText((was) => (was.trim() ? was : start.text));
    // in the middle of the screen, never under the tab bar, which stays over the page's foot on a phone
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: 'center' });
  }, [start]);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const run = async (f: () => Promise<unknown>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const add = () => run(async () => {
    await api<KidGift>(`/people/${personId}/kid-gifts`, { method: 'POST', body: { text: text.trim() } });
    setText('');
    toast({ text: t('making.noted', { name }) });
  });
  return (
    <Group title={t('making.titleFor', { name })} footer={t('making.footFor', { name })}>
      {notes.map((n) => <NoteRow key={n.id} note={n} sub={t('making.on', { when: ago(n.on) })} busy={busy} onRemove={() => void run(() => api(`/kid-gifts/${n.id}`, { method: 'DELETE' }))} />)}
      <li className="row">
        <form className="row-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <label className="sr-only" htmlFor={`${id}-m`}>{t('making.label', { name })}</label>
          <input ref={box} className="input" id={`${id}-m`} maxLength={200} placeholder={t('making.placeholder')} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          <button type="submit" className="btn btn-sm" disabled={busy || !text.trim()}>{t('making.keep')}</button>
        </form>
      </li>
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

/**
 * What a kid is making or buying, each with whom it is for: on one's own page (`self`: theirs, to remove), or on a
 * kid's page to whoever keeps the kid (read-only: the kid's own words).
 */
export function MakingGroup({ kid, self, notes, onChanged }: { kid: string; self: boolean; notes: KidGift[]; onChanged: () => Promise<unknown> | void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const remove = async (n: KidGift) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(`/kid-gifts/${n.id}`, { method: 'DELETE' }); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Group title={self ? t('making.titleSelf') : t('making.titleKid', { name: kid })} footer={self ? t('making.footSelf') : t('making.footKid', { name: kid })}>
      {notes.map((n) => <NoteRow key={n.id} note={n} sub={t('making.subFor', { name: n.for.name, when: ago(n.on) })} busy={busy} onRemove={self && n.mine ? () => void remove(n) : undefined} />)}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

function NoteRow({ note, sub, busy, onRemove }: { note: KidGift; sub: string; busy: boolean; onRemove?: () => void }) {
  return (
    <li className="row" data-row={note.id}>
      <span className="row-main">
        <span className="row-title wrap">{note.text}</span>
        <span className="row-sub">{sub}</span>
      </span>
      {onRemove && note.mine && <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" disabled={busy} onClick={onRemove}>{rich('making.remove', { text: note.text }, { sr })}</button></span>}
    </li>
  );
}
