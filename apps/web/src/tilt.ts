// A tab under a mouse leans toward it: the stylesheet lifts the tab's face on hover (and on keyboard focus), and this
// sets how far it turns, as --tilt-x (its rotateY) and --tilt-y (its rotateX), at most TILT degrees at its edges: the
// side under the pointer comes toward it. At most once a frame, cleared when the pointer leaves the tab. Nothing is set
// for a finger or a pen, on a screen without a fine pointer that hovers, or under reduced motion (the system's or
// data-motion="reduce"), where the tab simply highlights.
// The link itself never moves (only its face inside does), so what the pointer hits stays put: a lifted, leaning box
// under the pointer would flicker in and out of :hover at its edges. The turn is measured on the link's box for the same
// reason: it is the face's box before any transform.
import { useEffect, useRef, type RefObject } from 'react';

/** Degrees a tab turns with the pointer at its edge. */
export const TILT = 6;

/** How far a box turns toward a point over it: [rotateY, rotateX], in degrees. */
export function tiltOf(box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, x: number, y: number): [number, number] {
  if (!box.width || !box.height) return [0, 0];
  const at = (v: number) => Math.max(-1, Math.min(1, v * 2 - 1));
  const round = (v: number) => Math.round(v * 100) / 100 || 0;
  // the side under the pointer comes forward: a negative rotateY brings the right edge out, a positive rotateX the bottom
  return [round(-at((x - box.left) / box.width) * TILT), round(at((y - box.top) / box.height) * TILT)];
}

const PROPS = ['--tilt-x', '--tilt-y'] as const;
const clear = (el: HTMLElement) => { for (const p of PROPS) el.style.removeProperty(p); };

/**
 * The ref for a bar whose `items` (a selector) lean toward the mouse. With `face`, the turn is set on the element it
 * selects inside the item (what moves), and measured on the item (what the pointer hits, never moved).
 */
export function useTilt<T extends HTMLElement>(items: string, face?: string): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const bar = ref.current;
    if (!bar || typeof matchMedia !== 'function') return;
    const hovers = matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const able = () => hovers.matches && !reduced.matches && document.documentElement.dataset.motion !== 'reduce';
    let on: HTMLElement | null = null;
    let moving: HTMLElement | null = null;
    let at: [number, number] = [0, 0];
    let frame = 0;
    const leave = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (moving) clear(moving);
      on = moving = null;
    };
    const draw = () => {
      frame = 0;
      if (!on || !moving) return;
      const [x, y] = tiltOf(on.getBoundingClientRect(), at[0], at[1]);
      moving.style.setProperty('--tilt-x', `${x}deg`);
      moving.style.setProperty('--tilt-y', `${y}deg`);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !able()) { leave(); return; }
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(items) : null;
      const next = el && bar.contains(el) ? el : null;
      if (next !== on) { leave(); on = next; moving = next && face ? next.querySelector<HTMLElement>(face) ?? next : next; }
      if (!on) return;
      at = [e.clientX, e.clientY];
      if (!frame) frame = requestAnimationFrame(draw);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerleave', leave);
    return () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerleave', leave);
      leave();
    };
  }, [items, face]);
  return ref;
}
