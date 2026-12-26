// The days until the next celebration. Once a day the number rolls over from yesterday's; on the day itself the header is
// deep teal and orbs go up behind it. What has rolled is kept on this device. The days are the household's: where this
// device's day is another, a line under the number says which day it is there (ADR 0017).
import { useLayoutEffect, useRef, useState } from 'react';
import { Large } from './blocks';
import { deviceZone, inDays, placeName, timeZone, today } from './format';
import { t } from './i18n';
import { play, still } from './motion';

const KEY = 'keepsake.rolled';
/** "9 days", "tomorrow", "today" */
export const untilWords = (n: number) => (n > 1 ? t('countdown.days', { n }) : inDays(n));

/** Whether today's number has not been shown yet on this device; from now on it has. */
export function firstToday(id: string, now = today()): boolean {
  try { const v = `${now} ${id}`; if (localStorage.getItem(KEY) === v) return false; localStorage.setItem(KEY, v); return true; } catch { return false; }
}

const SIZE = { max: 88, wide: 180 };

/**
 * Where this device's day is not the household's (ADR 0017): "It is already the 25th in Zurich." (or "still"), the
 * household's day said as it is there, which stays true whichever day the count follows; null where the days are one.
 */
export function countedIn(now = new Date()): string | null {
  const zone = timeZone();
  const theirs = today(now);
  const mine = today(now, deviceZone() ?? zone);
  if (!zone || mine === theirs) return null;
  return t(theirs > mine ? 'clock.alreadyThere' : 'clock.stillThere', { day: Number(theirs.slice(8)), place: placeName() });
}

export function Countdown({ id, days }: { id: string; days: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const counted = countedIn();
  const [rolling, setRolling] = useState(false);
  useLayoutEffect(() => { if (!still() && firstToday(id)) setRolling(true); }, [id]);
  useLayoutEffect(() => {
    if (!rolling) return;
    const o = { easing: 'cubic-bezier(.3,1.2,.5,1)', delay: 350 };
    play(ref.current!.firstElementChild, [{ transform: 'none' }, { transform: 'translateY(-130%)' }], 700, { ...o, fill: 'both' });
    const a = play(ref.current!.lastElementChild, [{ transform: 'translateY(130%)' }, { transform: 'none' }], 700, o);
    if (!a) { setRolling(false); return; }
    let live = true;
    const done = () => { if (live) setRolling(false); };
    void a.finished.then(done, done);
    return () => { live = false; a.cancel(); };
  }, [rolling]);
  return (
    <>
      <div ref={ref} className={`ks-reel${rolling ? ' is-rolling' : ''}`}>
        {rolling && <div className="ks-reel-was" aria-hidden="true"><Large {...SIZE}>{untilWords(days + 1)}</Large></div>}
        <Large as="p" {...SIZE}>{untilWords(days)}</Large>
      </div>
      {counted && <p className="ks-reel-zone">{counted}</p>}
    </>
  );
}

const COLOURS = ['#CDEDE6', '#A99BFF', '#6F5BEA', '#2A8C82'];
/** The orbs of the day itself: they go up once, behind the words. */
export function Orbs() {
  return (
    <span className="ks-rising" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 96}%`, width: 14 + (i * 23) % 46, height: 14 + (i * 23) % 46, background: COLOURS[i % 4], animationDelay: `${i * 60}ms`, animationDuration: `${1700 + (i * 317) % 900}ms` }} />)}
    </span>
  );
}
