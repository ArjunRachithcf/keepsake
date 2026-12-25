// On a phone, a drag past the start or the end of anything that scrolls stretches it: the page, a sheet's list, a
// strip that scrolls sideways. The blocks follow the finger 1:1 at first, then with growing resistance (rubber()); those
// between the finger and the edge lag a little behind it, the more the nearer the edge, like a spring chain, and each
// coloured block grows into the room it opens behind it, so no gap ever shows between two blocks (spread()). On release
// they spring back on the Keepsake smooth spring, one after another from the finger toward the edge. A new touch
// catches them where they are. A fling that runs into the edge gives the blocks a small bump there instead (the
// browser's own bounce is off while this runs, see below).
//
// A block grows by a scale along the axis from its side toward the edge, so it stays a compositor transform; what is in
// it is scaled back by as much (--ks-un, in the stylesheet), so its words, numbers and orbs keep their shape and only
// spread a little with it. A block with no colour of its own (words on the page) does not grow: the room it opens is
// the page's own colour, like the block itself, and its words are never stretched.
//
// Only at an edge and only for a finger: a drag that scrolls is never touched. touchstart and touchend are passive;
// touchmove is not, because it must stop the browser from also scrolling the content while the finger brings a stretch
// back (it calls preventDefault only while stretched, and only where the browser still lets it). That listener is only
// there while it can matter (the page at an edge, a dialog open, a stretch on), so a scroll in the middle of the page
// never waits for the main thread. The movement is transforms only (translate and scale on the block, and the scale
// back on what is directly in it, through --ks-un: no layout, each block on its own layer while it moves), written
// once a frame; the blocks are measured once, as a stretch starts.
//
// The browser's own overscroll (iOS's rubber band on the page, Chrome's stretch on Android) would bounce the same
// drag a second time, so while this runs the page and the lists it handles say overscroll-behavior: none (the
// stylesheet, under html.ks-elastic, and inline on any other list it stretched). That also ends Chrome's
// pull-to-refresh in a browser tab; an installed Keepsake has none, and a reload is in the browser's menu. Under reduced
// motion (the system's or data-motion="reduce"), or without a touch screen, nothing here runs and the browser's own
// behaviour is back, inline settings included.

export type Axis = 'x' | 'y';
export type Edge = 'start' | 'end';

/** How far the lead block goes, at most, as a share of the scroller's size. */
export const REACH = 0.4;
/** The rubber band's slope at its start: 1, so the blocks first follow the finger exactly, then ever more slowly. */
export const RUBBER = 1;
/** How much less the block at the edge moves than the one under the finger. */
export const LAG = 0.45;
/** How far (px) a growing block reaches over the next one, so no hairline of the page shows at the seam. */
export const SEAM = 0.5;
/** The spring back: each block this much after the one before it, from the finger toward the edge, at most MAX_DELAY. */
export const DELAY = 16;
export const MAX_DELAY = 64;

/** How far the content follows a finger `x` px past the edge: 1:1 at first (slope RUBBER), never beyond `d`. */
export const rubber = (x: number, d: number) => (d <= 0 ? 0 : Math.sign(x) * (1 - 1 / ((Math.abs(x) * RUBBER) / d + 1)) * d);
/** The finger travel that gives a stretch of `f` (the inverse of rubber), to pick a stretch up where it is. */
export const unrubber = (f: number, d: number) => {
  // (a stretch at or past the reach, after the view shrank, is picked up just inside it)
  const a = Math.min(Math.abs(f), d * 0.9);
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

/** A block along the axis; `fill`: it grows into the room it opens (a block with a colour of its own; the default). */
export interface Span { start: number; size: number; fill?: boolean }
export interface Place { t: number; s: number }

/**
 * Where each block goes for a stretch of `pull` px (positive toward the end) with the finger at `finger`, the blocks
 * given in order along the axis, in the same coordinates. The block under the finger and those beyond it (away from the
 * edge) move the whole pull; those between it and the edge lag, the more the farther, so room opens between them, and
 * each block that fills grows into the room on its far side from the edge (its scale `s`, from its side toward the
 * edge) to meet the next block exactly, SEAM px over it; whatever space the design leaves between two blocks stays as
 * it is. `view` is the scroller's size and `from` where it starts, so the lag is counted over the way from the finger
 * to the edge.
 */
export function spread(items: Span[], finger: number, pull: number, view: number, from = 0): Place[] {
  const edge: Edge = pull >= 0 ? 'start' : 'end';
  const edgeAt = edge === 'start' ? from : from + view;
  const w = items.map((it) => {
    const mid = it.start + it.size / 2;
    // how far toward the edge from the finger, as a share of the way to the edge: the block at the edge lags LAG
    const behind = edge === 'start' ? finger - mid : mid - finger;
    const toEdge = edge === 'start' ? finger - edgeAt : edgeAt - finger;
    return 1 - LAG * Math.max(0, Math.min(1, behind / Math.max(1, toEdge)));
  });
  const t = w.map((k) => Math.round(pull * k * 100) / 100 || 0);
  return items.map((it, i) => {
    // the room this block opened on its far side from the edge ('start': below it, 'end': above it), from the rounded
    // moves, so it meets the next block exactly as drawn
    const room = Math.max(0, edge === 'start' ? (i + 1 < items.length ? t[i + 1]! - t[i]! : 0) : (i > 0 ? t[i]! - t[i - 1]! : 0));
    const s = it.fill !== false && it.size >= 1 && room > 0 ? 1 + (room + Math.min(room, SEAM)) / it.size : 1;
    return { t: t[i]!, s };
  });
}

// ---------- in the page ----------

/** Where a drag never stretches anything: what takes the finger for itself. */
const MINE = '.ks-grip, .ks-hold, .ks-cal-grid, .is-sliding, input[type="range"], textarea, [contenteditable="true"], [data-elastic="off"]';
const SLOP = 6;
/** A finger that rests this long before it moves is selecting or dragging something, not scrolling: left alone. */
const HOLD = 400;
/** A fling that reaches an edge faster than this (px/s) bumps the blocks there. */
const FLING = 300;
/** The spring back: the smooth spring's length (--dur-smooth), and when every trace is wiped after it. */
const BACK = 558;

/**
 * Whether an element scrolls along `axis`: its overflow allows it and its content is larger than it. A sheet's list
 * counts even when it all fits, so a short sheet still gives at its ends.
 */
export function scrolls(el: Element, axis: Axis): boolean {
  const s = getComputedStyle(el);
  const o = axis === 'y' ? s.overflowY : s.overflowX;
  if (o !== 'auto' && o !== 'scroll') return false;
  const more = axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
  return more || (axis === 'y' && el.matches('.sheet-body'));
}

/** The scroller a drag along `axis` from `target` moves: the nearest that scrolls that way, or the page (up and down). */
export function scrollerOf(target: Element, axis: Axis): HTMLElement | null {
  const modal = target.closest('dialog[open]');
  for (let el: Element | null = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el instanceof HTMLElement && scrolls(el, axis)) return el;
    if (el === modal) return null;
  }
  return axis === 'y' && !modal ? (document.scrollingElement as HTMLElement | null) : null;
}

const isPage = (el: HTMLElement) => el === document.scrollingElement;

/**
 * The blocks of a scroller in view: its children, or theirs where a child is most of the view, at most three deep.
 * What is out of the flow (fixed, sticky or absolutely placed, like the orbs' balls or a control's sliding thumb) and
 * what is only decoration (aria-hidden) moves with its parent or not at all, never on its own.
 */
export function blocksOf(scroller: HTMLElement, axis: Axis): HTMLElement[] {
  const root = isPage(scroller) ? document.getElementById('main') : scroller;
  if (!root) return [];
  const view = isPage(scroller) ? { start: 0, end: axis === 'y' ? innerHeight : innerWidth } : (() => { const r = scroller.getBoundingClientRect(); return axis === 'y' ? { start: r.top, end: r.bottom } : { start: r.left, end: r.right }; })();
  const size = view.end - view.start;
  const out: HTMLElement[] = [];
  const walk = (el: Element, depth: number) => {
    for (const c of el.children) {
      if (!(c instanceof HTMLElement) || out.length >= 30) continue;
      if (c.matches('.ks-ball, [aria-hidden="true"]')) continue;
      const r = c.getBoundingClientRect();
      const [a, b] = axis === 'y' ? [r.top, r.bottom] : [r.left, r.right];
      if (b <= view.start || a >= view.end || r.width === 0 || r.height === 0) continue;
      const pos = getComputedStyle(c).position;
      if (pos === 'fixed' || pos === 'sticky' || pos === 'absolute') continue;
      if (depth < 3 && b - a > size * 0.6 && c.childElementCount > 1) walk(c, depth + 1);
      else out.push(c);
    }
  };
  walk(root, 0);
  return out;
}

/** Whether an element has a colour of its own: a background colour that shows, or a background image. */
export function painted(el: Element): boolean {
  const s = getComputedStyle(el);
  const c = (s.backgroundColor || '').replace(/\s/g, '');
  return (!!c && c !== 'transparent' && !/^rgba\(\d+,\d+,\d+,0(\.0+)?\)$/.test(c)) || (!!s.backgroundImage && s.backgroundImage !== 'none');
}

/**
 * Gets blocks ready to grow along `axis`, measured without any stretch; says which do. A block grows if it has a colour
 * of its own, or holds one that covers nearly all of it (a card in a wrapper): that colour is its surface. What is in a
 * surface, and the rest of the block, is marked to be scaled back (data-unstretch, --ks-un in the stylesheet), so its
 * words, numbers and orbs keep their shape. A block with no colour of its own does not grow, nor one whose surface has
 * words straight in it (they could not be scaled back), and nothing in it is marked.
 */
export function ready(items: HTMLElement[], axis: Axis): boolean[] {
  return items.map((el) => {
    const r = el.getBoundingClientRect();
    const size = axis === 'y' ? r.height : r.width;
    // (an icon is an <svg>, not an HTMLElement: it is scaled back too, or its circle turns into an oval)
    const kids = [...el.children].filter((c): c is HTMLElement | SVGElement => c instanceof HTMLElement || c instanceof SVGElement);
    const surfaces = painted(el) ? [el] : kids.filter((c) => { const q = c.getBoundingClientRect(); return (axis === 'y' ? q.height : q.width) >= size * 0.8 && painted(c); });
    // (words written straight into a surface could not be scaled back: such a block does not grow, like a button)
    if (!surfaces.length || surfaces.some(bare)) return false;
    el.dataset.stretch = axis;
    for (const sf of surfaces) {
      sf.dataset.surface = '';
      for (const c of sf.children) if (c instanceof HTMLElement || c instanceof SVGElement) c.dataset.unstretch = '';
    }
    if (surfaces[0] !== el) for (const c of kids) if (!surfaces.includes(c as HTMLElement)) c.dataset.unstretch = '';
    return true;
  });
}

/** Whether an element has words straight in it, not in an element of their own. */
const bare = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && !!n.textContent?.trim());

/** Takes every trace of ready() off a block. */
function unready(el: HTMLElement): void {
  delete el.dataset.stretch; delete el.dataset.surface;
  for (const c of el.querySelectorAll<HTMLElement | SVGElement>('[data-surface], [data-unstretch]')) { delete c.dataset.surface; delete c.dataset.unstretch; }
}

interface Stretch {
  scroller: HTMLElement;
  axis: Axis;
  items: HTMLElement[];
  spans: Span[];
  view: number;
  /** Where the scroller's view starts, along the axis. */
  from: number;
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
  let id: number | null = null, x0 = 0, y0 = 0, lx = 0, ly = 0, t0 = 0, axis: Axis | null = null, target: Element | null = null;
  let scroller: HTMLElement | null = null;
  let st: Stretch | null = null;
  /** A spring back (or a bump) still playing: its blocks, for a touch that catches it. */
  let back: { items: HTMLElement[]; scroller: HTMLElement; axis: Axis; timer: number } | null = null;
  let caught: { pull: number; scroller: HTMLElement; axis: Axis; items: HTMLElement[] } | null = null;
  let frame = 0;
  /** The lists given overscroll-behavior: none inline, to give back when this stops. */
  const tuned = new Set<HTMLElement>();
  /** The last finger lifted (a fling only follows one), and each scroller's last position, for its speed. */
  let lifted = -Infinity;
  const was = new WeakMap<Element, { pos: number; t: number; v: number }>();

  const viewOf = (sc: HTMLElement, ax: Axis) => (isPage(sc) ? { from: 0, size: ax === 'y' ? innerHeight : innerWidth } : (() => { const r = sc.getBoundingClientRect(); return ax === 'y' ? { from: r.top, size: sc.clientHeight } : { from: r.left, size: sc.clientWidth }; })());
  const put = (items: HTMLElement[], places: Place[], ax: Axis, edge: Edge) => {
    items.forEach((el, i) => {
      const p = places[i]!;
      el.style.translate = ax === 'y' ? `0 ${p.t}px` : `${p.t}px 0`;
      el.style.scale = ax === 'y' ? `1 ${p.s}` : `${p.s} 1`;
      // what is in it is scaled back by as much, so it keeps its shape
      if (el.dataset.stretch) el.style.setProperty('--ks-un', String(1 / p.s));
      el.style.transformOrigin = ax === 'y' ? (edge === 'start' ? 'top' : 'bottom') : (edge === 'start' ? 'left' : 'right');
    });
  };
  const wipe = (items: HTMLElement[]) => { for (const el of items) { for (const p of ['translate', 'scale', 'transform-origin', 'transition', 'will-change', '--ks-un']) el.style.removeProperty(p); unready(el); } };
  const draw = () => {
    frame = 0;
    if (!st) return;
    const finger = st.axis === 'y' ? ly : lx;
    put(st.items, spread(st.spans, finger, st.pull, st.view, st.from), st.axis, st.pull >= 0 ? 'start' : 'end');
  };
  const later = () => { if (!frame) frame = requestAnimationFrame(draw); };

  /**
   * Lets go: the blocks spring back on the smooth spring, one after another from `lead` (the block under the finger,
   * or the one farthest from the edge) toward the edge, then lose every trace.
   */
  const release = (items: HTMLElement[], sc: HTMLElement, ax: Axis, lead = -1) => {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (!items.length) return;
    const pulled = (el: HTMLElement) => parseFloat(el.style.translate.split(' ')[ax === 'y' ? 1 : 0] ?? '0') || 0;
    // toward the edge: down the list for a stretch at the start (it moved down), up it at the end
    const sign = Math.sign(items.reduce((m, el) => (Math.abs(pulled(el)) > Math.abs(m) ? pulled(el) : m), 0)) || 1;
    const first = lead >= 0 ? lead : sign > 0 ? items.length - 1 : 0;
    items.forEach((el, i) => {
      const delay = Math.min(MAX_DELAY, Math.max(0, (first - i) * sign) * DELAY);
      el.style.transition = ['translate', 'scale', '--ks-un'].map((p) => `${p} var(--dur-smooth) var(--spring-smooth) ${delay}ms`).join(', ');
      el.style.translate = '0 0';
      el.style.scale = '1 1';
      if (el.dataset.stretch) el.style.setProperty('--ks-un', '1');
    });
    const timer = window.setTimeout(() => { wipe(items); back = null; arm(); }, BACK + MAX_DELAY + 60);
    back = { items, scroller: sc, axis: ax, timer };
  };
  /** A touch on a spring back stops it where it is. */
  const catchBack = () => {
    if (!back) return;
    clearTimeout(back.timer);
    let pull = 0;
    // read every block where it is first: a computed style is live, and once its transition is off it reads the end
    const at = back.items.map((el) => { const cs = getComputedStyle(el); return [cs.translate, cs.scale] as const; });
    back.items.forEach((el, i) => {
      const [tr, sc] = at[i]!;
      const t = parseFloat((tr.split(' ')[back!.axis === 'y' ? 1 : 0] ?? '0')) || 0;
      if (Math.abs(t) > Math.abs(pull)) pull = t;
      el.style.transition = 'none';
      el.style.translate = tr === 'none' ? '0 0' : tr;
      el.style.scale = sc === 'none' ? '1 1' : sc;
      // what is in it, scaled back by as much as the block is scaled where it stopped
      const k = sc === 'none' ? 1 : parseFloat(sc.split(' ')[back!.axis === 'y' ? 1 : 0] ?? sc) || 1;
      if (el.dataset.stretch) el.style.setProperty('--ks-un', String(1 / k));
    });
    caught = { pull, scroller: back.scroller, axis: back.axis, items: back.items };
    back = null;
  };
  const letCaughtGo = () => { if (caught) { release(caught.items, caught.scroller, caught.axis); caught = null; } };

  const begin = (sc: HTMLElement, ax: Axis, edge: Edge, finger: number) => {
    const v = viewOf(sc, ax);
    const resume = caught && caught.scroller === sc && caught.axis === ax && Math.sign(caught.pull) === (edge === 'start' ? 1 : -1) ? caught : null;
    if (caught && !resume) letCaughtGo();
    const items = resume ? resume.items : blocksOf(sc, ax);
    caught = null;
    // (a scroller with nothing but text in it, like an address that scrolls sideways, has no blocks: left as it is)
    if (!items.length) return;
    // a list inside (a sheet's, a strip's) gives up the browser's own overscroll too, as the page does in the stylesheet
    if (!isPage(sc) && sc.style.overscrollBehavior !== 'none') { sc.style.overscrollBehavior = 'none'; tuned.add(sc); }
    // each block on its own layer while it moves, so a stretch is never painted again frame after frame
    for (const el of items) { el.style.transition = 'none'; el.style.willChange = 'translate, scale'; }
    // measured without the stretch (a caught one is still on them): the transform is taken off for the measure
    const saved = items.map((el) => [el.style.translate, el.style.scale] as const);
    for (const el of items) { el.style.translate = ''; el.style.scale = ''; }
    const fills = ready(items, ax);
    const spans = items.map((el, i) => { const r = el.getBoundingClientRect(); return ax === 'y' ? { start: r.top, size: r.height, fill: fills[i] } : { start: r.left, size: r.width, fill: fills[i] }; });
    items.forEach((el, i) => { el.style.translate = saved[i]![0]; el.style.scale = saved[i]![1]; });
    const sign = edge === 'start' ? 1 : -1;
    const d = v.size * REACH;
    const from = resume ? unrubber(resume.pull, d) : 0;
    st = { scroller: sc, axis: ax, items, spans, view: v.size, from: v.from, anchor: finger - from, sign, pull: resume ? resume.pull : 0 };
  };
  /** The block under the finger, for the order of the spring back. */
  const under = (s: Stretch) => { const f = s.axis === 'y' ? ly : lx; const i = s.spans.findIndex((p) => f >= p.start && f < p.start + p.size); return i; };

  const start = (e: TouchEvent) => {
    if (e.touches.length !== 1) { end(); return; }
    catchBack();
    const t = e.touches[0]!;
    id = t.identifier; x0 = lx = t.clientX; y0 = ly = t.clientY; t0 = e.timeStamp || performance.now(); axis = null; scroller = null;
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
      // a long press then a drag selects words or drags something: never a stretch
      const sel = typeof getSelection === 'function' ? getSelection() : null;
      if ((e.timeStamp || performance.now()) - t0 > HOLD || (sel && !sel.isCollapsed)) { id = null; letCaughtGo(); return; }
      axis = ay >= ax ? 'y' : 'x';
      scroller = target ? scrollerOf(target, axis) : null;
      if (!scroller) { id = null; letCaughtGo(); return; }
    }
    if (!scroller) return;
    const finger = axis === 'y' ? t.clientY : t.clientX;
    if (!st) {
      const delta = axis === 'y' ? dy : dx;
      const pos = axis === 'y' ? scroller.scrollTop : scroller.scrollLeft;
      const size = axis === 'y' ? scroller.scrollHeight : scroller.scrollWidth;
      const edge = edgeOf(pos, size, viewOf(scroller, axis).size, delta);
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
      release(s.items, s.scroller, s.axis, under(s)); st = null; id = null;
      return;
    }
    if (e.cancelable) e.preventDefault();
    s.pull = pull;
    later();
  };
  const end = () => {
    id = null;
    lifted = performance.now();
    if (st) { release(st.items, st.scroller, st.axis, under(st)); st = null; }
    letCaughtGo();
  };

  /** A fling that runs into an edge, with no finger down: a small bump of the blocks there, then the spring back. */
  const bump = (sc: HTMLElement, edge: Edge, v: number) => {
    if (st || back || caught) return;
    const items = blocksOf(sc, 'y');
    if (!items.length) return;
    const view = viewOf(sc, 'y');
    const fills = ready(items, 'y');
    const spans = items.map((el, i) => { const r = el.getBoundingClientRect(); return { start: r.top, size: r.height, fill: fills[i] }; });
    const amp = Math.min(Math.abs(v) * 0.012, view.size * 0.12) * (edge === 'start' ? 1 : -1);
    const finger = edge === 'start' ? view.from : view.from + view.size;
    for (const el of items) { el.style.willChange = 'translate, scale'; el.style.transition = ['translate', 'scale', '--ks-un'].map((p) => `${p} 120ms cubic-bezier(0.2, 0.8, 0.3, 1)`).join(', '); }
    put(items, spread(spans, finger, amp, view.size, view.from), 'y', edge);
    back = { items, scroller: sc, axis: 'y', timer: window.setTimeout(() => { back = null; release(items, sc, 'y'); }, 120) };
  };
  /** Each scroll: its speed, a fling's bump at an edge, and whether touchmove needs to be able to stop it. */
  const scrolled = (e: Event) => {
    const sc = e.target === document ? (document.scrollingElement as HTMLElement | null) : e.target instanceof HTMLElement ? e.target : null;
    if (sc) {
      const now = e.timeStamp || performance.now();
      const pos = sc.scrollTop, before = was.get(sc);
      const v = before && now > before.t ? (pos - before.pos) / ((now - before.t) / 1000) : 0;
      // (smoothed a little: a scroll event's own speed is noisy)
      was.set(sc, { pos, t: now, v: before ? 0.5 * v + 0.5 * before.v : v });
      const fling = id === null && now - lifted < 1500 && before;
      if (fling && (isPage(sc) || sc.closest('dialog[open]'))) {
        const size = sc.scrollHeight, view = viewOf(sc, 'y').size, speed = was.get(sc)!.v;
        if (pos <= 0.5 && before.pos > 0.5 && speed < -FLING) bump(sc, 'start', speed);
        else if (pos + view >= size - 1 && before.pos + view < size - 1 && speed > FLING) bump(sc, 'end', speed);
      }
    }
    armLater();
  };

  // touchmove can stop a scroll, so the browser waits for it before it scrolls; it is only listened to while that can
  // matter: the page at an edge, a dialog open (its lists), or a stretch, a spring back or a caught one on
  let armed = false, armFrame = 0;
  const moveOpts = { passive: false, capture: true } as const;
  const needed = () => {
    if (st || back || caught) return true;
    if (document.querySelector('dialog[open]')) return true;
    const pg = document.scrollingElement;
    if (!pg) return true;
    return pg.scrollTop <= 0.5 || pg.scrollTop + innerHeight >= pg.scrollHeight - 1;
  };
  const arm = () => {
    armFrame = 0;
    const want = on && needed();
    if (want === armed) return;
    armed = want;
    if (want) addEventListener('touchmove', move, moveOpts); else removeEventListener('touchmove', move, moveOpts);
  };
  const armLater = () => { if (!armFrame) armFrame = requestAnimationFrame(arm); };
  const dialogs = new MutationObserver(armLater);

  const opts = { passive: true, capture: true } as const;
  /** A finger that lifts just as a quick drag brings the page to an edge (it got there under the finger): a bump too. */
  const lift = () => {
    const stretched = !!st || !!caught;
    end(); armLater();
    const pg = document.scrollingElement as HTMLElement | null, w = pg && was.get(pg);
    if (stretched || !pg || !w || performance.now() - w.t > 80 || document.querySelector('dialog[open]')) return;
    const view = innerHeight;
    if (pg.scrollTop <= 0.5 && w.v < -FLING) bump(pg, 'start', w.v);
    else if (pg.scrollTop + view >= pg.scrollHeight - 1 && w.v > FLING) bump(pg, 'end', w.v);
  };
  const enable = () => {
    if (on) return;
    on = true;
    document.documentElement.classList.add('ks-elastic');
    addEventListener('touchstart', start, opts);
    addEventListener('touchend', lift, opts);
    addEventListener('touchcancel', lift, opts);
    document.addEventListener('scroll', scrolled, opts);
    dialogs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true });
    arm();
  };
  const disable = () => {
    if (!on) return;
    on = false;
    document.documentElement.classList.remove('ks-elastic');
    removeEventListener('touchstart', start, opts);
    removeEventListener('touchend', lift, opts);
    removeEventListener('touchcancel', lift, opts);
    document.removeEventListener('scroll', scrolled, opts);
    dialogs.disconnect();
    if (armFrame) { cancelAnimationFrame(armFrame); armFrame = 0; }
    arm();
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    if (st) wipe(st.items);
    if (back) { clearTimeout(back.timer); wipe(back.items); }
    if (caught) wipe(caught.items);
    // the lists it tuned get the browser's own overscroll back
    for (const el of tuned) el.style.removeProperty('overscroll-behavior');
    tuned.clear();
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
