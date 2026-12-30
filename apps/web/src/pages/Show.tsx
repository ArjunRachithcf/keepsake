// "Show {kid} their list" (slice 5.7, persona review BR4): the whole screen for a small child on a grown-up's lap, their
// wishes as big pictures with their names, the star on the most wanted and the hourglass on one waiting for a yes. The
// server builds it as the kid sees their own list (GET /people/{id}/show, their keepers only), so it holds nothing of
// gifts, prices, notes or givers. No tab bar and no Back: Back on the phone stays here, and the grown-up leaves by
// holding the corner for two seconds (a press, or Enter or Space held), so a tap or a swipe of the child's does not.
import { useEffect, useRef, useState } from 'react';
import { api, message, type ShowList } from '../api';
import { Icon, Star } from '../icons';
import { useHousehold } from '../household';
import { WishPicture } from '../picture';
import type { Arrival } from '../router';
import { Notice, usePageTitle } from '../ui';
import { Loading } from '../logo';
import { t } from '../i18n';

/** How long the corner is held to leave. */
export const LEAVE_MS = 2000;
/** The mark on the history entry that keeps Back here (one, whatever React's development mode runs twice). */
const GUARD = 'keepsake-show';

export function Show({ id, arrival, leave }: { id: string; arrival: Arrival; leave: (how: 'back' | 'over' | 'replace', to: string) => void }) {
  const { called, person } = useHousehold();
  const [list, setList] = useState<ShowList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const h1 = useRef<HTMLHeadingElement>(null);
  const known = person(id);
  const name = known ? called(known) : list?.person.name ?? '';
  usePageTitle(t('show.title', { name }), h1);
  useEffect(() => {
    let live = true;
    api<ShowList>(`/people/${id}/show`).then((x) => { if (live) { setList(x); setError(null); } }, (e) => { if (live) setError(message(e)); });
    return () => { live = false; };
  }, [id]);
  // Back on the phone stays: an entry of this page's own on top, put back each time Back takes it
  const leaving = useRef(false);
  useEffect(() => {
    const guard = () => { if (!leaving.current && location.pathname === `/show/${id}` && (history.state as { [GUARD]?: string } | null)?.[GUARD] !== id) history.pushState({ [GUARD]: id }, '', location.pathname); };
    guard();
    addEventListener('popstate', guard);
    return () => removeEventListener('popstate', guard);
  }, [id]);
  const out = () => {
    leaving.current = true;
    // come from their page: back past this page's own entry to it. Opened here first (or reloaded): back over its own
    // entry, then their page in the place of the one under it, so Back from their page never opens this again (5.7 review)
    const guarded = (history.state as { [GUARD]?: string } | null)?.[GUARD] === id;
    leave(arrival === 'push' ? 'back' : guarded ? 'over' : 'replace', `/family/${id}`);
  };
  return (
    <main className="ks-show" id="main">
      <header className="ks-show-head">
        <h1 ref={h1} tabIndex={-1}>{t('show.title', { name })}</h1>
        <HoldToLeave onLeave={out} />
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {!list && !error && <Loading />}
      {list && list.wishes.length === 0 && <p className="ks-show-none">{t('show.none')}</p>}
      {list && list.wishes.length > 0 && (
        <ul className="ks-show-list">
          {list.wishes.map((w) => (
            <li key={w.id} className={`ks-show-card${w.waiting ? ' is-waiting' : ''}`}>
              <WishPicture wish={w} />
              <p className="ks-show-name">
                {w.mostWanted && <Star />}
                <span>{w.name}</span>
                {w.waiting && <span className="ks-show-state"><Icon name="hourglass" className="icon ks-state-icon" /><span className="sr-only">{t('show.waiting')}</span></span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

/**
 * The way out, in a corner: held for two seconds, by a finger or the mouse, or with Enter or Space held down; let go
 * before then, nothing happens. Its ring fills while it is held, and only stays still under reduced motion: the hold
 * is what keeps a child's tap from leaving, not the motion.
 */
export function HoldToLeave({ onLeave }: { onLeave: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const start = () => {
    if (timer.current !== undefined) return;
    setHolding(true);
    timer.current = setTimeout(() => { timer.current = undefined; setHolding(false); navigator.vibrate?.(12); onLeave(); }, LEAVE_MS);
  };
  const stop = () => {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  return (
    <button type="button" className={`ks-show-leave${holding ? ' is-holding' : ''}`} aria-label={t('show.leave')}
      onPointerDown={(e) => { if (e.button === 0) start(); }} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } }} onKeyUp={stop} onBlur={stop}
      onClick={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      <svg viewBox="0 0 44 44" aria-hidden="true" focusable="false"><circle className="ks-show-ring" cx="22" cy="22" r="19" /></svg>
      <Icon name="x" />
    </button>
  );
}
