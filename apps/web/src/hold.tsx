// The card of a draw, for the household and for a guest: held, its button grows the orb until the name springs out of
// it; let go early, it closes again. A quick tap opens it too (and Enter, and a tap under reduced motion). Only the
// button listens, so the page still scrolls.
import { Balls } from './ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { still } from './motion';

const HOLD_MS = 850;
const TAP_MS = 250;

export function DrawStage({ open, sealed, revealing, children }: { open: boolean; /** It can be opened now: the orb waits in the middle. */ sealed: boolean; revealing: boolean; children: ReactNode }) {
  return (
    <section className={`ks-draw ${open ? 'tone-violet is-open' : 'tone-teal has-orbs'}${sealed ? ' is-sealed' : ''}${revealing ? ' is-revealing' : ''}`} aria-label="Your draw">
      {!open && <Balls />}
      {(open || sealed) && <i className="ks-draw-orb" aria-hidden="true" />}
      {children}
    </section>
  );
}

export function HoldToOpen({ children, disabled, onOpen }: { children: string; disabled?: boolean; onOpen: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const since = useRef(0);
  /** The click that ends a hold is not a press of its own. */
  const spent = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const down = (e: React.PointerEvent) => {
    spent.current = false;
    if (e.button !== 0 || disabled || still()) return;
    since.current = performance.now();
    setHolding(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      spent.current = true;
      setHolding(false);
      navigator.vibrate?.(12);
      onOpen();
    }, HOLD_MS);
  };
  const up = (e: React.PointerEvent) => {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
    spent.current = e.type !== 'pointerup' || performance.now() - since.current > TAP_MS;
  };
  const click = (e: React.MouseEvent) => { if (spent.current && e.detail) { spent.current = false; return; } onOpen(); };
  return (
    <button type="button" className={`ks-cta ks-hold${holding ? ' is-holding' : ''}`} disabled={disabled} onPointerDown={down} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
      onContextMenu={(e) => e.preventDefault()} onClick={click}><span>{children}</span></button>
  );
}
