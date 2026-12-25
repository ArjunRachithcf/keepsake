// A wish slid to the right says "I'll get it". Sideways only: an up or down stroke still scrolls the page. Touch and pen
// only (a mouse has the button). It asks for the day, as the button does, so a swipe by accident claims nothing.
import { useEffect, useRef, type RefObject } from 'react';
import { play, SPRING, still } from './motion';

/** How far counts as meant, in px; past PULL the row follows a quarter of the way. */
export const FAR = 90;
const PULL = 110;
/** How far the row follows a finger that went `dx` to the right. */
export const follow = (dx: number) => (dx <= 0 ? 0 : dx <= PULL ? dx : PULL + (dx - PULL) * 0.25);

/** Listens on the wish row `inside` is in, while `on`. */
export function useSwipe(inside: RefObject<HTMLElement | null>, on: boolean, run: () => void): void {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const li = inside.current?.closest<HTMLElement>('.ks-wish');
    if (!on || !li) return;
    let id: number | null = null, x = 0, y = 0, dx = 0, sliding = false, quiet = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      id = e.pointerId; x = e.clientX; y = e.clientY; dx = 0; sliding = false; quiet = false;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      dx = e.clientX - x;
      if (!sliding) {
        if (Math.abs(e.clientY - y) > 10 && Math.abs(e.clientY - y) > Math.abs(dx)) { id = null; return; }
        if (dx < 10) return;
        sliding = true;
        li.setPointerCapture?.(e.pointerId);
        li.classList.add('is-sliding');
      }
      li.style.setProperty('--x', `${follow(dx)}px`);
      li.classList.toggle('is-far', dx > FAR);
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (!sliding) return;
      sliding = false;
      quiet = true;
      setTimeout(() => { quiet = false; }, 350);
      const at = follow(dx);
      li.classList.remove('is-far');
      const done = () => { li.classList.remove('is-sliding'); li.style.removeProperty('--x'); };
      const back = still() ? null : play(li, [{ '--x': `${at}px` }, { '--x': '0px' }], 380, { easing: SPRING });
      if (back) void back.finished.then(done, done); else done();
      if (e.type === 'pointerup' && dx > FAR) latest.current();
    };
    // the finger that slid the row does not also press what it was on
    const click = (e: MouseEvent) => { if (quiet) { quiet = false; e.preventDefault(); e.stopPropagation(); } };
    li.classList.add('is-swiping');
    li.addEventListener('pointerdown', down); li.addEventListener('pointermove', move);
    li.addEventListener('pointerup', end); li.addEventListener('pointercancel', end); li.addEventListener('click', click, true);
    return () => {
      li.classList.remove('is-swiping', 'is-sliding', 'is-far'); li.style.removeProperty('--x');
      li.removeEventListener('pointerdown', down); li.removeEventListener('pointermove', move);
      li.removeEventListener('pointerup', end); li.removeEventListener('pointercancel', end); li.removeEventListener('click', click, true);
    };
  }, [inside, on]);
}
