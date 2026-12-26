// Motion and glass through HomersLab's motion.js (vendored, it sets window.HL): screens push, pop and fade with the View
// Transitions API, rows glide when a list gains or loses one, the tab bar's lens slides, and the glass level. Where
// motion.js or the API is missing (tests, an older browser) every change simply happens; under reduced motion
// motion.js cross-fades screens and changes lists at once.
import { useCallback, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { MessageKey } from './i18n';

interface HL {
  still: () => boolean;
  run: (update: () => void, opts?: { type?: 'push' | 'pop' | 'fade' | 'list' }) => Promise<void>;
  list: (update: () => void, scope?: ParentNode) => Promise<void>;
  lens: (bar: Element | null) => void;
  glass: (v: string) => string | number;
  glassValue: () => string | number;
}

declare global {
  interface Window { HL?: HL; HL_ICONS?: Record<string, string> }
}

const hl = (): HL | undefined => (typeof window === 'undefined' ? undefined : window.HL);

export type ScreenMove = 'push' | 'pop' | 'fade';

/** A screen change: React renders it inside the transition (flushSync), so the new screen is what animates in. */
export function screen(update: () => void, type: ScreenMove): void {
  const m = hl();
  if (!m) { update(); return; }
  void m.run(() => flushSync(update), { type });
}

/** A list that gains or loses rows (rows carry data-row="<id>"): the others glide, the row fades in or out. */
export function rows(update: () => void, tries = 8): void {
  const m = hl();
  if (!m) { update(); return; }
  // A sheet in the way: the moving rows would be drawn over it. One that is leaving is waited for (a moment); one that
  // stays open gets the change without the glide.
  if (document.querySelector('dialog.ks-dialog')) {
    if (tries > 0) setTimeout(() => rows(update, tries - 1), 80); else update();
    return;
  }
  void m.list(() => flushSync(update));
}

/**
 * State whose later changes are a list's (a reload after a claim, a removal): the first value is simply there, every
 * one after it goes through rows(), so the rows that came or went glide. The third sets it as it is, for a change that
 * moves its rows itself.
 */
export function useRows<T>(): [T | null, (next: T) => void, (next: T) => void] {
  const [v, set] = useState<T | null>(null);
  const had = useRef(false);
  const put = useCallback((next: T) => {
    if (had.current) rows(() => set(next)); else set(next);
    had.current = true;
  }, []);
  return [v, put, set];
}

/** The tab bar's lens, slid to the current tab. */
export const lens = (bar: Element | null) => hl()?.lens(bar);

/** Whether motion is reduced (the system setting). */
export const still = () => hl()?.still() ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

// ---------- small movements of one element (the Web Animations API) ----------
export const SPRING = 'cubic-bezier(.3,1.5,.5,1)';
const OUT = 'cubic-bezier(.2,.8,.2,1)';

/** Plays an element from the first frame to how it is; nothing under reduced motion or where the browser cannot. */
export function play(el: Element | null | undefined, frames: Keyframe[], ms: number, o: KeyframeAnimationOptions = {}): Animation | null {
  if (!el || still() || typeof el.animate !== 'function') return null;
  return el.animate(frames, { duration: ms, easing: OUT, fill: 'backwards', ...o });
}

/** Elements that change places: each glides from where it was to where `change` puts it. */
export function glide(els: Iterable<HTMLElement>, change: () => void): void {
  const was = [...els].map((e) => [e, e.getBoundingClientRect().top] as const);
  flushSync(change);
  for (const [e, top] of was) {
    const by = top - e.getBoundingClientRect().top;
    if (by) play(e, [{ transform: `translateY(${by}px)` }, { transform: 'none' }], 480, { easing: 'cubic-bezier(.3,1.2,.5,1)' });
  }
}

// ---------- the glass level: per device, kept in this browser only ----------
// (labels are catalogue keys: account.tsx writes them in the page's language)
export const GLASS_LEVELS = [
  { id: 'clear', label: 'glass.clear' }, { id: 'balanced', label: 'glass.balanced' }, { id: 'frosted', label: 'glass.frosted' }, { id: 'solid', label: 'glass.solid' },
] as const satisfies readonly { id: string; label: MessageKey }[];
export type GlassLevel = (typeof GLASS_LEVELS)[number]['id'];
const KEY = 'keepsake.glass';
const isLevel = (v: unknown): v is GlassLevel => GLASS_LEVELS.some((l) => l.id === v);

export function savedGlass(): GlassLevel {
  try { const v = localStorage.getItem(KEY); return isLevel(v) ? v : 'balanced'; } catch { return 'balanced'; }
}

/** Sets the level on <html> (it glides there on the smooth spring) and keeps it for this device. */
export function setGlass(v: GlassLevel, keep = true): void {
  const m = hl();
  if (m) m.glass(v); else document.documentElement.dataset.glass = v;
  if (keep) { try { localStorage.setItem(KEY, v); } catch { /* private mode: the level holds until the page closes */ } }
}

// ---------- motion: per device, kept in this browser only ----------
// Reduced stops every movement Keepsake makes on its own (the orbs, the stretch at an edge, a tab's lean, the screens'
// slides), as the system's Reduce motion setting does: data-motion="reduce" on <html>, which every one of them watches.
// The system's setting always wins; this only adds a way to ask for less on one device.
export const MOTION_LEVELS = [{ id: 'full', label: 'motion.full' }, { id: 'reduce', label: 'motion.reduce' }] as const satisfies readonly { id: string; label: MessageKey }[];
export type MotionLevel = (typeof MOTION_LEVELS)[number]['id'];
const MOTION_KEY = 'keepsake.motion';

export function savedMotion(): MotionLevel {
  try { return localStorage.getItem(MOTION_KEY) === 'reduce' ? 'reduce' : 'full'; } catch { return 'full'; }
}

/** The motion this page runs with now: reduced where this device asked for it or <html> already says so. */
export const currentMotion = (): MotionLevel => (savedMotion() === 'reduce' || document.documentElement.dataset.motion === 'reduce' ? 'reduce' : 'full');

/** Sets the motion on <html> (everything that moves stops or starts at once) and keeps it for this device. */
export function setMotion(v: MotionLevel, keep = true): void {
  if (v === 'reduce') document.documentElement.dataset.motion = 'reduce';
  else delete document.documentElement.dataset.motion;
  if (keep) { try { localStorage.setItem(MOTION_KEY, v); } catch { /* private mode: it holds until the page closes */ } }
}
