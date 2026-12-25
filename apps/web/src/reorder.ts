// Moving a row by its two lines: held, it lifts and follows the finger while the others make room, and let go it drops
// into place. Nothing changes place in the page until then (a row that leaves it mid-drag would lose the finger). Only
// the two lines listen, so the page scrolls everywhere else; near an edge of the screen the page scrolls by itself.
import { useEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { play, SPRING } from './motion';

/** `list` with the item at `from` moved to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}
/** `all` with the ids of `part` in their new order, on the places they had. */
export function inPlaces(all: string[], part: string[]): string[] {
  const mine = new Set(part);
  let i = 0;
  return all.map((id) => (mine.has(id) ? part[i++]! : id));
}
/** Where the row at `i` lands when dragged by `dy`: it takes a place once its middle passes that row's. */
export function landing(rows: { top: number; height: number }[], i: number, dy: number): number {
  const mid = (r: { top: number; height: number }) => r.top + r.height / 2;
  const at = mid(rows[i]!) + dy;
  let to = i;
  rows.forEach((r, k) => { if (k > i && at > mid(r)) to = k; });
  for (let k = i - 1; k >= 0; k--) if (at < mid(rows[k]!)) to = k;
  return to;
}

const EDGE = 90;

export interface Grip { onPointerDown: (e: React.PointerEvent<HTMLElement>) => void; onClick: () => void; onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void }

/** The handlers of the two lines of row `i` in `list` (its rows carry data-row); `put` changes the order. */
export function useReorder(list: RefObject<HTMLElement | null>, put: (from: number, to: number) => void): (i: number) => Grip {
  const latest = useRef(put);
  latest.current = put;
  const dragged = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? [])];

  const step = (i: number, to: number) => {
    const all = rows();
    const li = all[i];
    if (!li || !all[to]) return;
    const was = all.map((r) => [r, r.getBoundingClientRect().top] as const);
    flushSync(() => latest.current(i, to));
    for (const [r, top] of was) { const by = top - r.getBoundingClientRect().top; if (by) play(r, [{ transform: `translateY(${by}px)` }, { transform: 'none' }], 320, { easing: SPRING }); }
    li.querySelector<HTMLElement>('.ks-grip')?.focus({ preventScroll: true });
  };

  return (i) => ({
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      dragged.current = false;
      const grip = e.currentTarget, all = rows(), li = all[i], y = e.clientY + scrollY;
      if (!li || all.length < 2) return;
      const box = all.map((r) => { const b = r.getBoundingClientRect(); return { top: b.top + scrollY, height: b.height }; });
      let at = e.clientY, to = i, frame = 0;
      grip.setPointerCapture?.(e.pointerId);
      li.classList.add('is-held');
      const place = () => {
        const dy = at + scrollY - y;
        if (!dragged.current && Math.abs(dy) < 5) return;
        dragged.current = true;
        list.current?.classList.add('is-sorting');
        to = landing(box, i, dy);
        li.style.transform = `translateY(${dy}px)`;
        all.forEach((r, k) => { if (r !== li) r.style.transform = k > i && k <= to ? `translateY(${-box[i]!.height}px)` : k < i && k >= to ? `translateY(${box[i]!.height}px)` : ''; });
      };
      const scroll = () => {
        const by = at < EDGE ? at - EDGE : at > innerHeight - EDGE ? at - innerHeight + EDGE : 0;
        if (by && dragged.current) { scrollBy(0, by / 7); place(); }
        frame = requestAnimationFrame(scroll);
      };
      frame = requestAnimationFrame(scroll);
      const move = (m: PointerEvent) => { if (m.pointerId === e.pointerId) { at = m.clientY; place(); } };
      const end = (keep: boolean) => {
        stop.current = null;
        cancelAnimationFrame(frame);
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', cancel);
        const was = li.getBoundingClientRect().top;
        list.current?.classList.remove('is-sorting');
        li.classList.remove('is-held');
        all.forEach((r) => { r.style.transform = ''; });
        if (keep && dragged.current && to !== i) flushSync(() => latest.current(i, to));
        const by = was - li.getBoundingClientRect().top;
        if (by) play(li, [{ transform: `translateY(${by}px)` }, { transform: 'none' }], 320, { easing: SPRING });
      };
      const up = () => end(true);
      const cancel = () => end(false);
      stop.current?.();
      stop.current = cancel;
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', cancel);
    },
    // a tap moves it up one
    onClick: () => { if (dragged.current) dragged.current = false; else step(i, i - 1); },
    onKeyDown: (e) => {
      const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (by) { e.preventDefault(); step(i, i + by); }
    },
  });
}
