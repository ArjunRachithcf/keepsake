// On a phone, a drag past the start or the end of anything that scrolls stretches it: the page, a sheet's list, a
// strip that scrolls sideways. The blocks follow the finger with growing resistance (rubber()), those between the
// finger and the edge lag a little behind it and stretch a touch, so the gaps open like a spring chain (spread()),
// and on release they spring back on the Keepsake spring. A new touch catches them where they are.
//
// Only at an edge and only for a finger: a drag that scrolls is never touched. touchstart and touchend are passive;
// touchmove is not, because it must stop the browser from also scrolling the content while the finger brings a stretch
// back (it calls preventDefault only while stretched, and only where the browser still lets it). The movement is
// transforms only (translate and scale, which do not inherit, so nothing but the block itself is restyled), written
// once a frame; the blocks are measured once, as a stretch starts.
//
// The browser's own overscroll (iOS's rubber band on the page, Chrome's stretch on Android) would bounce the same
// drag a second time, so while this runs the page and the lists it handles say overscroll-behavior: none (the
// stylesheet, under html.ks-elastic). That also ends Chrome's pull-to-refresh in a browser tab; an installed
// Keepsake has none, and a reload is in the browser's menu. Under reduced motion (the system's or data-motion=
// "reduce"), or without a touch screen, nothing here runs and the browser's own behaviour is back.

export type Axis = 'x' | 'y';
export type Edge = 'start' | 'end';

/** How far the lead block goes, at most, as a share of the scroller's size. */
export const REACH = 0.3;
/** The rubber band's stiffness (iOS's constant). */
export const RUBBER = 0.55;
/** How much less the block farthest from the finger moves than the one under it. */
export const LAG = 0.4;
/** The most a block stretches, at full reach. */
export const STRETCH = 0.05;

/** How far the content follows a finger `x` px past the edge: 1:1 at first, never beyond `d`. */
export const rubber = (x: number, d: number) => (d <= 0 ? 0 : Math.sign(x) * (1 - 1 / ((Math.abs(x) * RUBBER) / d + 1)) * d);
/** The finger travel that gives a stretch of `f` (the inverse of rubber), to pick a stretch up where it is. */
export const unrubber = (f: number, d: number) => {
  const a = Math.min(Math.abs(f), d * 0.999);
  return d <= 0 ? 0 : Math.sign(f) * (d / RUBBER) * (a / (d - a));
};

/**
 * The edge a drag pushes into, if it is at one: `pos` is how far the scroller is scrolled, `size` its content, `view`
 * what it shows, `delta` the finger's move (positive toward the end: down or right, which reveals the start).
 */
export function edgeOf(pos: number, size: number, view: number, delta: number): Edge | null {
  if (delta > 0 && pos <= 0.5) return 'start';
  if (delta < 0 && pos + view >= size - 1) return 'end';
  return null;
}

export interface Span { start: number; size: number }
export interface Place { t: number; s: number }

/**
 * Where each block goes for a stretch of `pull` px (positive toward the end) with the finger at `finger`, the blocks
 * given in order along the axis, in the same coordinates. The block under the finger and those beyond it (away from the
 * edge) move the whole pull; those between it and the edge lag, the more the farther, so gaps open and never close, and
 * each grows into the gap it opened, never past it. `view` is the scroller's size.
 */
export function spread(items: Span[], finger: number, pull: number, view: number): Place[] {
  const d = view * REACH;
  const edge: Edge = pull >= 0 ? 'start' : 'end';
  const w = items.map((it) => {
    const mid = it.start + it.size / 2;
    const behind = edge === 'start' ? finger - mid : mid - finger;
    return 1 - LAG * Math.max(0, Math.min(1, behind / Math.max(1, view)));
  });
  const t = w.map((k) => pull * k);
  const most = 1 + STRETCH * Math.min(1, Math.abs(pull) / Math.max(1, d));
  return items.map((it, i) => {
    // the gap this block opened on its far side from the edge ('start': below it, 'end': above it)
    const gap = edge === 'start' ? (i + 1 < items.length ? t[i + 1]! - t[i]! : Infinity) : (i > 0 ? t[i]! - t[i - 1]! : Infinity);
    const room = it.size > 0 ? 1 + Math.max(0, gap) / it.size : 1;
    const s = Math.min(most, room);
    return { t: Math.round(t[i]! * 100) / 100 || 0, s: Math.round(s * 10000) / 10000 };
  });
}

// ---------- in the page ----------

/** Where a drag never stretches anything: what takes the finger for itself. */
const MINE = '.ks-grip, .ks-hold, .ks-cal-grid, .is-sliding, input[type="range"], textarea, [contenteditable="true"], [data-elastic="off"]';
const SLOP = 6;

const scrolls = (el: Element, axis: Axis) => {
  const s = getComputedStyle(el);
  const o = axis === 'y' ? s.overflowY : s.overflowX;
  return o === 'auto' || o === 'scroll';
};

/** The scroller a drag along `axis` from `target` moves: the nearest that scrolls that way, or the page (up and down). */
function scrollerOf(target: Element, axis: Axis): HTMLElement | null {
  const modal = target.closest('dialog[open]');
  for (let el: Element | null = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el instanceof HTMLElement && scrolls(el, axis)) return el;
    if (el === modal) return null;
  }
  return axis === 'y' && !modal ? (document.scrollingElement as HTMLElement | null) : null;
}

const isPage = (el: HTMLElement) => el === document.scrollingElement;

/** The blocks of a scroller in view: its children, or theirs where a child is most of the view, at most three deep. */
function blocksOf(scroller: HTMLElement, axis: Axis): HTMLElement[] {
  const root = isPage(scroller) ? document.getElementById('main') : scroller;
  if (!root) return [];
  const view = isPage(scroller) ? { start: 0, end: axis === 'y' ? innerHeight : innerWidth } : (() => { const r = scroller.getBoundingClientRect(); return axis === 'y' ? { start: r.top, end: r.bottom } : { start: r.left, end: r.right }; })();
  const size = view.end - view.start;
  const out: HTMLElement[] = [];
  const walk = (el: Element, depth: number) => {
    for (const c of el.children) {
      if (!(c instanceof HTMLElement) || out.length >= 30) continue;
      const r = c.getBoundingClientRect();
      const [a, b] = axis === 'y' ? [r.top, r.bottom] : [r.left, r.right];
      if (b <= view.start || a >= view.end || r.width === 0 || r.height === 0) continue;
      const pos = getComputedStyle(c).position;
      if (pos === 'fixed' || pos === 'sticky') continue;
      if (depth < 3 && b - a > size * 0.6 && c.childElementCount > 1) walk(c, depth + 1);
      else out.push(c);
    }
  };
  walk(root, 0);
  return out;
}

interface Stretch {
  scroller: HTMLElement;
  axis: Axis;
  items: HTMLElement[];
  spans: Span[];
  view: number;
  /** Finger position where the stretch is zero. */
  anchor: number;
  sign: 1 | -1;
  pull: number;
}

/** Starts the elastic edges on a touch screen, where motion is welcome; returns how to stop. */
export function startElastic(): () => void {
  if (typeof window === 'undefined' || typeof matchMedia !== 'function') return () => undefined;
  const coarse = matchMedia('(pointer: coarse)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const able = () => coarse.matches && !reduced.matches && document.documentElement.dataset.motion !== 'reduce';
  let on = false;

  // the gesture
  let id: number | null = null, x0 = 0, y0 = 0, lx = 0, ly = 0, axis: Axis | null = null, target: Element | null = null;
  let scroller: HTMLElement | null = null;
  let st: Stretch | null = null;
  /** A spring back still playing: its blocks and the stretch it started from, for a touch that catches it. */
  let back: { items: HTMLElement[]; scroller: HTMLElement; axis: Axis; timer: number } | null = null;
  let caught: { pull: number; scroller: HTMLElement; axis: Axis; items: HTMLElement[] } | null = null;
  let frame = 0;

  const put = (items: HTMLElement[], places: Place[], ax: Axis, edge: Edge) => {
    items.forEach((el, i) => {
      const p = places[i]!;
      el.style.translate = ax === 'y' ? `0 ${p.t}px` : `${p.t}px 0`;
      el.style.scale = ax === 'y' ? `1 ${p.s}` : `${p.s} 1`;
      el.style.transformOrigin = ax === 'y' ? (edge === 'start' ? 'top' : 'bottom') : (edge === 'start' ? 'left' : 'right');
    });
  };
  const wipe = (items: HTMLElement[]) => { for (const el of items) for (const p of ['translate', 'scale', 'transform-origin', 'transition']) el.style.removeProperty(p); };
  const draw = () => {
    frame = 0;
    if (!st) return;
    const finger = st.axis === 'y' ? ly : lx;
    put(st.items, spread(st.spans, finger, st.pull, st.view), st.axis, st.pull >= 0 ? 'start' : 'end');
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(draw); };

  /** Lets go: the blocks spring back on the spring tokens, then lose every trace. */
  const release = (items: HTMLElement[], sc: HTMLElement, ax: Axis) => {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (!items.length) return;
    for (const el of items) {
      el.style.transition = 'translate var(--dur-spring) var(--spring), scale var(--dur-spring) var(--spring)';
      el.style.translate = '0 0';
      el.style.scale = '1 1';
    }
    const timer = window.setTimeout(() => { wipe(items); back = null; }, 520);
    back = { items, scroller: sc, axis: ax, timer };
  };
  /** A touch on a spring back stops it where it is. */
  const catchBack = () => {
    if (!back) return;
    clearTimeout(back.timer);
    let pull = 0;
    for (const el of back.items) {
      const cs = getComputedStyle(el);
      const t = parseFloat((cs.translate.split(' ')[back.axis === 'y' ? 1 : 0] ?? '0')) || 0;
      if (Math.abs(t) > Math.abs(pull)) pull = t;
      el.style.transition = 'none';
      el.style.translate = cs.translate === 'none' ? '0 0' : cs.translate;
      el.style.scale = cs.scale === 'none' ? '1 1' : cs.scale;
    }
    caught = { pull, scroller: back.scroller, axis: back.axis, items: back.items };
    back = null;
  };
  const letCaughtGo = () => { if (caught) { release(caught.items, caught.scroller, caught.axis); caught = null; } };

  const begin = (sc: HTMLElement, ax: Axis, edge: Edge, finger: number) => {
    const view = isPage(sc) ? (ax === 'y' ? innerHeight : innerWidth) : (ax === 'y' ? sc.clientHeight : sc.clientWidth);
    const resume = caught && caught.scroller === sc && caught.axis === ax && Math.sign(caught.pull) === (edge === 'start' ? 1 : -1) ? caught : null;
    if (caught && !resume) letCaughtGo();
    const items = resume ? resume.items : blocksOf(sc, ax);
    caught = null;
    if (!items.length) return;
    for (const el of items) el.style.transition = 'none';
    // measured without the stretch (a caught one is still on them): the transform is taken off for the measure
    const saved = items.map((el) => [el.style.translate, el.style.scale] as const);
    for (const el of items) { el.style.translate = ''; el.style.scale = ''; }
    const spans = items.map((el) => { const r = el.getBoundingClientRect(); return ax === 'y' ? { start: r.top, size: r.height } : { start: r.left, size: r.width }; });
    items.forEach((el, i) => { el.style.translate = saved[i]![0]; el.style.scale = saved[i]![1]; });
    const sign = edge === 'start' ? 1 : -1;
    const d = view * REACH;
    const from = resume ? unrubber(resume.pull, d) : 0;
    st = { scroller: sc, axis: ax, items, spans, view, anchor: finger - from, sign, pull: resume ? resume.pull : 0 };
  };

  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) { end(); return; }
    catchBack();
    const t = e.touches[0]!;
    id = t.identifier; x0 = lx = t.clientX; y0 = ly = t.clientY; axis = null; scroller = null;
    target = e.target instanceof Element ? e.target : null;
    if (target?.closest(MINE)) id = null;
  };
  const move = (e: TouchEvent) => {
    if (id === null) return;
    const t = [...e.touches].find((x) => x.identifier === id);
    if (!t || e.touches.length !== 1) { end(); return; }
    const dx = t.clientX - lx, dy = t.clientY - ly;
    lx = t.clientX; ly = t.clientY;
    if (!axis) {
      const ax = Math.abs(t.clientX - x0), ay = Math.abs(t.clientY - y0);
      if (Math.max(ax, ay) < SLOP) return;
      axis = ay >= ax ? 'y' : 'x';
      scroller = target ? scrollerOf(target, axis) : null;
      if (!scroller) { id = null; letCaughtGo(); return; }
      // a list inside (a sheet's, a strip's) gives up the browser's own overscroll too, as the page does in the stylesheet
      if (!isPage(scroller) && scroller.style.overscrollBehavior !== 'none') scroller.style.overscrollBehavior = 'none';
    }
    if (!scroller) return;
    const finger = axis === 'y' ? t.clientY : t.clientX;
    if (!st) {
      const delta = axis === 'y' ? dy : dx;
      const pos = axis === 'y' ? scroller.scrollTop : scroller.scrollLeft;
      const size = axis === 'y' ? scroller.scrollHeight : scroller.scrollWidth;
      const view = isPage(scroller) ? (axis === 'y' ? innerHeight : innerWidth) : (axis === 'y' ? scroller.clientHeight : scroller.clientWidth);
      const edge = edgeOf(pos, size, view, delta);
      if (!edge) { letCaughtGo(); return; }
      begin(scroller, axis, edge, finger - delta);
      if (!st) return;
    }
    const s = st as Stretch;
    const x = (finger - s.anchor) * s.sign;
    if (x <= 0) {
      // the finger brought it all the way back: from here the drag scrolls as usual
      wipe(s.items); st = null;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      return;
    }
    const pull = s.sign * rubber(x, s.view * REACH);
    if (!e.cancelable && Math.abs(pull) < Math.abs(s.pull)) {
      // the browser is scrolling already and would move the content too: let the stretch spring back instead
      release(s.items, s.scroller, s.axis); st = null; id = null;
      return;
    }
    if (e.cancelable) e.preventDefault();
    s.pull = pull;
    later();
  };
  const end = () => {
    id = null;
    if (st) { release(st.items, st.scroller, st.axis); st = null; }
    letCaughtGo();
  };

  const opts = { passive: true, capture: true } as const;
  const enable = () => {
    if (on) return;
    on = true;
    document.documentElement.classList.add('ks-elastic');
    addEventListener('touchstart', start, opts);
    addEventListener('touchmove', move, { passive: false, capture: true });
    addEventListener('touchend', end, opts);
    addEventListener('touchcancel', end, opts);
  };
  const disable = () => {
    if (!on) return;
    on = false;
    document.documentElement.classList.remove('ks-elastic');
    removeEventListener('touchstart', start, opts);
    removeEventListener('touchmove', move, { capture: true });
    removeEventListener('touchend', end, opts);
    removeEventListener('touchcancel', end, opts);
    if (st) wipe(st.items);
    if (back) { clearTimeout(back.timer); wipe(back.items); }
    if (caught) wipe(caught.items);
    st = null; back = null; caught = null; id = null;
  };
  const apply = () => { if (able()) enable(); else disable(); };
  const watch = new MutationObserver(apply);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  coarse.addEventListener('change', apply);
  reduced.addEventListener('change', apply);
  apply();
  return () => { disable(); watch.disconnect(); coarse.removeEventListener('change', apply); reduced.removeEventListener('change', apply); };
}
