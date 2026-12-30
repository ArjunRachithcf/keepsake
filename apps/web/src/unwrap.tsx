// What you received comes wrapped: a tap sends the ribbon off, opens the paper and the gift springs out. Which ones are
// open is kept on this device only (the server never hears of it): on another device they are still in their paper. A
// gift thanked for, and one from more than two weeks ago, is simply there. Opened, it shows its picture (slice 5.7).
import { useEffect, useRef, useState } from 'react';
import type { Home } from './api';
import { listOf, houseToday } from './format';
import { useHousehold } from './household';
import { play, SPRING, still } from './motion';
import { ThankYou } from './notify';
import { WishPictureLarge } from './picture';
import { t, useLocale } from './i18n';

type Thanks = Home['thanks'][number];
/** How long what you received is new. */
export const RECEIVED_DAYS = 14;
const KEY = 'keepsake.unwrapped';
/** As many as are remembered: far more than can still be wrapped. */
const KEEP = 300;

export function unwrapped(): string[] {
  try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}
export function keepUnwrapped(ids: string[]): void {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set([...unwrapped(), ...ids])].slice(-KEEP))); } catch { /* private mode: wrapped again next time */ }
}
export const isFresh = (on: string, now = houseToday()) => (Date.parse(now) - Date.parse(on.slice(0, 10))) / 86_400_000 <= RECEIVED_DAYS;
export const isWrapped = (x: Pick<Thanks, 'on' | 'sent'> & { wish: { id: string } }, open: string[], now = houseToday()) => !x.sent && isFresh(x.on, now) && !open.includes(x.wish.id);

/** Whom a gift is from, as far as they said, and for whom when it is not yours. */
export function useFrom() {
  const { me, who } = useHousehold();
  return (x: Thanks) => {
    const names = listOf(x.from.map((p) => p.name));
    if (x.wish.personId === me.id) return x.from.length ? t('unwrap.from', { names }) : t('unwrap.surprise');
    const name = who(x.wish.personId).name;
    return x.from.length ? t('unwrap.fromFor', { names, name }) : t('unwrap.surpriseFor', { name });
  };
}

/** The gifts still wrapped, one at a time. `current` is the one just opened, which stays until the next. */
export function Unwrap({ gifts, current, onOpen, onNext, onAll, onChanged }: { gifts: Thanks[]; current: Thanks | null; onOpen: (id: string) => void; onNext: () => void; onAll: () => void; onChanged: () => void }) {
  const from = useFrom();
  const x = current ?? gifts[0];
  useLocale();
  // the button holds the gift and its caption, so a tap on the words unwraps too (slice 1.6); `box` is the gift itself
  const tap = useRef<HTMLButtonElement>(null), box = useRef<HTMLSpanElement>(null), name = useRef<HTMLParagraphElement>(null), inner = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const at = current?.wish.id;
  useEffect(() => {
    if (!at) return;
    play(inner.current, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], 520, { easing: SPRING });
    name.current?.focus({ preventScroll: true });
  }, [at]);
  const next = gifts[0]?.wish.id;
  useEffect(() => { if (!at) play(box.current, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, { easing: SPRING }); }, [at, next]);
  if (!x) return null;

  const open = () => {
    if (opening) return;
    const id = x.wish.id;
    keepUnwrapped([id]);
    if (still()) { onOpen(id); return; }
    setOpening(id);
    const b = box.current!;
    play(b, [{ transform: 'none' }, { transform: 'scale(1.06) rotate(-3deg)' }, { transform: 'none' }], 220);
    play(b.querySelector('.is-down'), [{ transform: 'none' }, { transform: 'translateY(-340px) rotate(20deg)' }], 520, { delay: 180, fill: 'both' });
    play(b.querySelector('.is-across'), [{ transform: 'none' }, { transform: 'translateX(560px) rotate(-16deg)' }], 520, { delay: 240, fill: 'both' });
    play(b, [{ transform: 'none', opacity: 1 }, { transform: 'scale(2.6)', opacity: 0 }], 300, { delay: 520, fill: 'both' });
    timer.current = setTimeout(() => { setOpening(null); onOpen(id); }, 760);
  };
  return (
    <section className="ks-unwrap tone-soft" aria-label={t('unwrap.region')}>
      {current ? (
        <div ref={inner} className="ks-unwrapped">
          <p className="ks-block-title">{from(x)}</p>
          {/* the gift's picture (slice 5.7): a child who does not read yet sees what came out of the paper */}
          <WishPictureLarge wish={x.wish} className="is-unwrapped" />
          <p className="ks-draw-title" ref={name} tabIndex={-1}>{x.wish.name}</p>
          <ThankYou thanks={x} onChanged={onChanged} />
          {gifts.length > 0 && <button type="button" className="btn" onClick={() => { onNext(); requestAnimationFrame(() => tap.current?.focus({ preventScroll: true })); }}>{t('unwrap.next')}</button>}
        </div>
      ) : <>
        {/* its name begins with the caption a sighted reader sees, so a voice command of those words finds it (WCAG
            2.5.3), and goes on with how many are still wrapped (PR #58 review) */}
        <button key={x.wish.id} ref={tap} type="button" className="ks-gift-tap" onClick={open} aria-label={t('unwrap.label', { n: gifts.length, tap: t('unwrap.tap') })}>
          <span ref={box} className={`ks-gift is-${gifts.length % 3}`} aria-hidden="true"><i className="is-down" /><i className="is-across" /></span>
          <span className="ks-block-title" aria-hidden="true">{opening ? '\u00a0' : t('unwrap.tap')}</span>
        </button>
        {gifts.length > 1 && <button type="button" className="ks-text" onClick={onAll}>{t('unwrap.all')}</button>}
      </>}
    </section>
  );
}
