// A toast: one sentence about what just happened ("Added to Robin's birthday"), sometimes with one thing to do next
// (See, Undo), then it goes. One at a time: a new one takes the place of the one shown. It stays 6 s, 10 s with an
// Undo, and longer while the pointer rests on it or the focus is in it (WCAG 2.2.1). It is read out politely
// (role="status"), never takes the focus, and sits above the tab bar on a phone, at the bottom of anything wider.
//
// A module store, not a context: anything calls `toast()`, the guest page included, which has none of the signed-in
// providers. `<Toasts />` (App.tsx, around every screen) draws it.
//
// Sheets are native modal <dialog>s: while one is open everything outside it is inert, hidden from a screen reader and
// deaf to a click, and under the browser's top layer. So the toast is drawn inside the topmost open sheet (ui.tsx's
// Sheet tells `layer()` when it opens, starts leaving and is gone), and in <body> otherwise. Each place has its live
// region from the start (a region inserted together with its words is often not read out). A new toast is placed a
// frame after it is asked for (a Save that closes its sheet has begun closing it by then), and waits while a
// sheet above where it goes is still leaving (at most its 420 ms), so it is never written into an inert region; one
// already shown in a sheet that leaves stays there until the sheet is gone, then moves to <body> without coming in again
// or being read out again. A sheet that opens takes the toast away (`layer`).
//
// Motion: it rises in on the bouncy spring and fades out; under reduced motion it appears and goes without moving
// (keepsake.css). It is out of the page (fixed, outside #main), so elastic.ts never stretches it and a drag that starts
// on it stretches nothing (data-elastic="off"), and it is in no card with orbs, so orbs.ts never takes its words for walls.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import { still } from './motion';
import { t } from './i18n';

/** How long a toast stays, and one with an Undo. */
export const TOAST_MS = 6000;
export const UNDO_MS = 10_000;
/** Its fade out (--dur-fast); nothing under reduced motion. */
const LEAVE_MS = 200;

export interface ToastAction { label: string; run: () => void }
export interface ToastInput {
  /** One whole sentence, from the catalogue. */
  text: string;
  /** One thing to do next: "See". */
  action?: ToastAction;
  /** Takes back what was just done; the toast then stays UNDO_MS. */
  undo?: () => void;
}
export interface Toast extends ToastInput { id: number; ms: number }

// ---------- the store ----------
let current: Toast | null = null;
let next = 1;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
/** The time left of the toast shown, and its timer (none until it is drawn, and while it is held). */
let left = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let since = 0;
let held = false;
const stop = () => { if (timer) { clearTimeout(timer); timer = null; left = Math.max(0, left - (Date.now() - since)); } };
const go = () => { if (timer || held || !current || left <= 0) return; since = Date.now(); const id = current.id; timer = setTimeout(() => { timer = null; dismissToast(id); }, left); };

/** Shows a toast in place of any other; its id. */
export function toast(input: ToastInput): number {
  if (timer) clearTimeout(timer);
  timer = null;
  held = false;
  current = { ...input, id: next++, ms: input.undo ? UNDO_MS : TOAST_MS };
  left = current.ms;
  emit();
  return current.id;
}

/** Takes the toast away: the one with this id, or whichever is shown. */
export function dismissToast(id?: number): void {
  if (!current || (id !== undefined && current.id !== id)) return;
  if (timer) clearTimeout(timer);
  timer = null;
  held = false;
  current = null;
  emit();
}

/** The toast shown, if any. */
export const currentToast = () => current;

/** The toast `id` is drawn where it can be seen and heard: its time starts (once; again after a hold). */
export function startToast(id: number): void { if (current?.id === id) go(); }

/** While the pointer rests on it or the focus is in it, its time stops; after, it goes on from where it was. */
export function holdToast(id: number, on: boolean): void {
  if (current?.id !== id || held === on) return;
  held = on;
  if (on) stop(); else go();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// ---------- where it can be seen: the open sheets ----------
interface Layer { el: HTMLElement; leaving: boolean }
/** The open sheets, in the order they opened (the last is on top). */
let layers: Layer[] = [];
let layersVersion = 0;
const layerListeners = new Set<() => void>();

/**
 * A sheet's dialog opened, started to leave, or is gone (ui.tsx's Sheet). A sheet that opens takes the toast away: the
 * reader has moved on, and a toast carried into the new sheet would sit over its Back button on a phone, and its See
 * would change the page behind a sheet that stays open.
 */
export function layer(el: HTMLElement, state: 'open' | 'leaving' | 'gone'): void {
  const was = layers.find((l) => l.el === el);
  if (state === 'open' && (!was || was.leaving)) dismissToast();
  if (state === 'gone') layers = layers.filter((l) => l.el !== el);
  else if (state === 'open') layers = [...layers.filter((l) => l.el !== el), { el, leaving: false }];
  else if (was && !was.leaving) layers = layers.map((l) => (l.el === el ? { el, leaving: true } : l));
  else return;
  layersVersion++;
  for (const l of layerListeners) l();
}

/**
 * Where a toast goes: in the topmost sheet that is not leaving, else in <body> (null). `wait`: a sheet above that place
 * is still leaving, and makes it inert until it is gone.
 */
export function placeOf(ls: readonly Layer[] = layers): { el: HTMLElement | null; wait: boolean } {
  let i = ls.length - 1;
  while (i >= 0 && ls[i]!.leaving) i--;
  return { el: i >= 0 ? ls[i]!.el : null, wait: i < ls.length - 1 };
}

// ---------- drawing it ----------
const useToast = () => useSyncExternalStore(subscribe, currentToast, currentToast);
const useLayers = () => {
  useSyncExternalStore((l) => { layerListeners.add(l); return () => { layerListeners.delete(l); }; }, () => layersVersion, () => layersVersion);
  return layers;
};

/**
 * The live region in one place, with the toast in it when it is shown there. A toast that moved here (out of a sheet that
 * left) has been read out already: it is drawn beside the region, in the same spot, so it is not read out again.
 */
function Region({ shown, moved, leaving }: { shown: Toast | null; moved: boolean; leaving: boolean }) {
  const card = shown && <Card key={shown.id} shown={shown} moved={moved} leaving={leaving} />;
  return (
    <>
      <div className="ks-toasts" role="status" data-elastic="off">{!moved && card}</div>
      {moved && card && <div className="ks-toasts" data-elastic="off">{card}</div>}
    </>
  );
}

function Card({ shown, moved, leaving }: { shown: Toast; moved: boolean; leaving: boolean }) {
  return (
    <div className={`toast toast-ok ks-toast${moved ? ' is-moved' : ''}${leaving ? ' is-leaving' : ''}`}
      onPointerEnter={() => holdToast(shown.id, true)} onPointerLeave={() => holdToast(shown.id, false)}
      onFocus={() => holdToast(shown.id, true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) holdToast(shown.id, false); }}>
      <Icon name="check" />
      <p className="ks-toast-text">{shown.text}</p>
      {(shown.action || shown.undo) && (
        <span className="ks-toast-acts">
          {shown.action && <button type="button" className="ks-toast-act" onClick={() => { const a = shown.action!; dismissToast(shown.id); a.run(); }}>{shown.action.label}</button>}
          {shown.undo && <button type="button" className="ks-toast-act" onClick={() => { const u = shown.undo!; dismissToast(shown.id); u(); }}>{t('toast.undo')}</button>}
        </span>
      )}
    </div>
  );
}

/** The app's one toast, wherever it can be seen; around every screen (App.tsx). */
export function Toasts() {
  const now = useToast();
  const ls = useLayers();
  const place = placeOf(ls);
  // where the toast shown now was drawn first, and whether it came in there (a toast that moves does not come in again)
  const [at, setAt] = useState<{ id: number; el: HTMLElement | null } | null>(null);
  // the toast that just went, while it fades out
  const [gone, setGone] = useState<{ toast: Toast; el: HTMLElement | null; moved: boolean } | null>(null);
  const last = useRef<{ toast: Toast; el: HTMLElement | null; moved: boolean } | null>(null);

  // a toast already drawn stays in its sheet while that sheet leaves; a new one waits for it
  // A new toast is placed a frame later: what was done with it (a sheet closing on Save) has started by then, so it
  // does not come into a sheet that is about to leave.
  const [ready, setReady] = useState<number | null>(null);
  useEffect(() => {
    if (!now) return;
    const id = now.id;
    if (typeof requestAnimationFrame !== 'function') { const t = setTimeout(() => setReady(id), 16); return () => clearTimeout(t); }
    const raf = requestAnimationFrame(() => setReady(id));
    return () => cancelAnimationFrame(raf);
  }, [now]);
  const placed = now !== null && (at?.id === now.id || ready === now.id);
  const kept = now && at?.id === now.id && at.el && ls.some((l) => l.el === at.el) ? at.el : null;
  const el = now && placed ? (kept ?? (place.wait && at?.id !== now.id ? undefined : place.el)) : undefined;

  useLayoutEffect(() => {
    if (!now || el === undefined) return;
    if (at?.id !== now.id) setAt({ id: now.id, el });
    startToast(now.id);
  }, [now, el, at]);

  useLayoutEffect(() => {
    if (now) { if (el !== undefined) last.current = { toast: now, el, moved: at !== null && at.id === now.id && at.el !== el }; return; }
    const was = last.current;
    last.current = null;
    if (!was || still()) return;
    setGone(was);
    const timer = setTimeout(() => setGone(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [now, el, at]);
  useEffect(() => { if (now) setGone(null); }, [now]);

  const top = place.el;
  const inSheet = (target: HTMLElement | null) => {
    if (now && el === target) return { shown: now, moved: at !== null && at.id === now.id && at.el !== target, leaving: false };
    if (!now && gone && gone.el === target) return { shown: gone.toast, moved: gone.moved, leaving: true };
    return { shown: null, moved: false, leaving: false };
  };
  // the sheet a toast is kept in while it leaves, if it is not the top one
  const extra = kept && kept !== top ? kept : null;
  return (
    <>
      {typeof document !== 'undefined' && createPortal(<Region {...inSheet(null)} />, document.body)}
      {top && createPortal(<Region {...inSheet(top)} />, top)}
      {extra && createPortal(<Region {...inSheet(extra)} />, extra)}
      {gone && gone.el && gone.el !== top && gone.el !== extra && ls.some((l) => l.el === gone.el) && createPortal(<Region {...inSheet(gone.el)} />, gone.el)}
    </>
  );
}
