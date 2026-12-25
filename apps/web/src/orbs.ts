// The orbs keep moving, gently: in every card with orbs (#main .has-orbs) and on the pages before an account
// (.ks-auth.has-orbs), the small balls (the card's ::after and the .ks-ball spans beside it) drift, bounce off the big
// circle (::before), off the card's edges and off each other, and a soft spring always pulls each back toward where the
// design puts it, so the layout never wanders off.
//
// How it is drawn: the stylesheet places every orb where it rests and gives it `translate: var(--orb-...-off)`; this file only
// sets those offsets, once a frame, for the cards on screen. Without it (tests, reduced motion) every orb simply rests.
//
// The big circle joins as a kinematic body: it drifts on its own slow path (what its CSS drift did before) and is not
// pushed back, but the balls collide with where it really is, so a ball never slides through a circle that moved.
// It is far heavier to the eye (and mostly off the card), so letting the small balls shove it would read wrong.
//
// Designed resting places sometimes overlap (a lilac ball half over the teal circle on the welcome page; the small orb
// hanging over a card's edge). Those overlaps are the design, so a pair only collides when it comes closer than it rests
// (contact distance = the smaller of the radii summed and the distance between their homes), and an edge only stops a
// ball where it would go further out than its home.
//
// Stepping is a fixed timestep (STEP), deterministic and DOM-free, so the tests can drive it.

/** One step, in seconds: 120 a second, so a 120 Hz screen gets a step a frame and a 60 Hz one two. */
export const STEP = 1 / 120;

export const TUNING = {
  /** The spring home: a period of about 4.5 s. */
  stiffness: (2 * Math.PI / 4.5) ** 2,
  /** Damping ratio of that spring: soft, so a knock rings a little before it settles. */
  damping: 0.3,
  /** How much speed a bounce keeps. */
  restitution: 0.55,
  /** The fastest a ball ever goes, px/s: far below a radius a step, so nothing tunnels through anything. */
  vmax: 46,
  /** Seconds the wander takes to grow in, so the motion starts from rest, right after the orbs' entrance. */
  ramp: 2,
};

export interface Ball {
  x: number; y: number; vx: number; vy: number; r: number;
  /** Home, where the design puts it. */
  hx: number; hy: number;
  /** Its wander: how far its anchor sways around home (px), and the sway's angular speeds and phases. */
  amp: number; wx: number; wy: number; px: number; py: number;
}
export interface Circle {
  x: number; y: number; vx: number; vy: number; r: number; hx: number; hy: number;
  amp: number; wx: number; wy: number; px: number; py: number;
}
export interface World {
  w: number; h: number; t: number;
  balls: Ball[];
  circle: Circle | null;
  /** Contact distance of each pair of balls, and of each ball with the circle (0: they never meet). */
  pair: number[][];
  withCircle: number[];
}

export interface Disc { x: number; y: number; r: number }

/** A small, repeatable random in [0, 1) from a seed, so each card sways on its own periods and phases. */
const rand = (seed: number) => { const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };

/** How far a ball's anchor sways: about half its radius, 7 to 22 px. */
export const swayOf = (r: number) => Math.max(7, Math.min(22, r * 0.45));
/** How far the big circle drifts: 4% of its size, 6 to 24 px (its CSS drift was 3 to 5%). */
export const driftOf = (r: number) => Math.max(6, Math.min(24, r * 0.08));

/** A world of a w by h card: its big circle (if any) and its balls, all at home and at rest. */
export function makeWorld(w: number, h: number, circle: Disc | null, balls: Disc[], seed = 0): World {
  const ang = (i: number, k: number, lo: number, hi: number) => (2 * Math.PI) / (lo + (hi - lo) * rand(seed * 31 + i * 7 + k));
  const bs: Ball[] = balls.map((b, i) => ({
    x: b.x, y: b.y, vx: 0, vy: 0, r: b.r, hx: b.x, hy: b.y, amp: swayOf(b.r),
    // periods of 6 to 11 s, each axis its own, so the path never closes into a visible loop
    wx: ang(i, 1, 6, 11), wy: ang(i, 2, 6, 11), px: 2 * Math.PI * rand(seed * 17 + i * 3 + 1), py: 2 * Math.PI * rand(seed * 19 + i * 5 + 2),
  }));
  const c: Circle | null = circle && {
    x: circle.x, y: circle.y, vx: 0, vy: 0, r: circle.r, hx: circle.x, hy: circle.y, amp: driftOf(circle.r),
    // the circle's drift is slower: 18 to 28 s a sway, as before
    wx: ang(99, 3, 18, 28), wy: ang(99, 4, 18, 28), px: 2 * Math.PI * rand(seed * 23 + 4), py: 2 * Math.PI * rand(seed * 29 + 5),
  };
  const contact = (a: Disc, b: Disc) => Math.min(a.r + b.r, Math.hypot(a.x - b.x, a.y - b.y));
  return {
    w, h, t: 0, balls: bs, circle: c,
    pair: bs.map((a) => bs.map((b) => (a === b ? 0 : contact(a, b)))),
    // a ball whose home is well inside the circle sits on it by design: it never collides with it
    withCircle: bs.map((b) => (c && Math.hypot(b.x - c.x, b.y - c.y) > c.r * 0.5 ? contact(b, c) : 0)),
  };
}

/** The ramp of the wander, 0 to 1 over TUNING.ramp seconds, eased at both ends. */
const ramp = (t: number) => { const u = Math.max(0, Math.min(1, t / TUNING.ramp)); return u * u * (3 - 2 * u); };

/**
 * Moves the world on by one fixed step. `drive` scales the wander and the circle's drift: 1 as designed, 0 for none (the
 * balls then settle home).
 */
export function step(world: World, drive = 1, dt = STEP): void {
  const { balls, circle } = world;
  world.t += dt;
  const t = world.t, env = ramp(t) * drive;
  if (circle) {
    const a = circle.amp * env;
    const nx = circle.hx + a * Math.sin(circle.wx * t + circle.px);
    const ny = circle.hy + a * Math.sin(circle.wy * t + circle.py);
    circle.vx = (nx - circle.x) / dt; circle.vy = (ny - circle.y) / dt;
    circle.x = nx; circle.y = ny;
  }
  const k = TUNING.stiffness, c = 2 * TUNING.damping * Math.sqrt(k), vmax = TUNING.vmax;
  for (const b of balls) {
    const a = b.amp * env;
    const ax = b.hx + a * Math.sin(b.wx * t + b.px), ay = b.hy + a * Math.sin(b.wy * t + b.py);
    b.vx += (k * (ax - b.x) - c * b.vx) * dt;
    b.vy += (k * (ay - b.y) - c * b.vy) * dt;
    const v = Math.hypot(b.vx, b.vy);
    if (v > vmax) { b.vx *= vmax / v; b.vy *= vmax / v; }
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  // two passes settle a ball caught between two others
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) collide(balls[i]!, balls[j]!, world.pair[i]![j]!);
      if (circle && world.withCircle[i]) hitCircle(balls[i]!, circle, world.withCircle[i]!);
      edges(balls[i]!, world.w, world.h);
    }
  }
}

const e = () => TUNING.restitution;

/** Two balls closer than their contact distance part (by their sizes) and, if they were closing, bounce. */
function collide(a: Ball, b: Ball, d: number): void {
  if (!d) return;
  let dx = b.x - a.x, dy = b.y - a.y;
  let dist = Math.hypot(dx, dy);
  if (dist >= d) return;
  if (dist < 1e-6) { dx = 1; dy = 0; dist = 1e-6; }
  const nx = dx / dist, ny = dy / dist;
  const ma = a.r * a.r, mb = b.r * b.r, sum = ma + mb;
  const push = d - dist;
  a.x -= nx * push * (mb / sum); a.y -= ny * push * (mb / sum);
  b.x += nx * push * (ma / sum); b.y += ny * push * (ma / sum);
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (vn >= 0) return;
  const j = (-(1 + e()) * vn) / (1 / ma + 1 / mb);
  a.vx -= (j / ma) * nx; a.vy -= (j / ma) * ny;
  b.vx += (j / mb) * nx; b.vy += (j / mb) * ny;
}

/** A ball and the big circle: only the ball moves, and it bounces off the circle as the circle moves. */
function hitCircle(b: Ball, c: Circle, d: number): void {
  let dx = b.x - c.x, dy = b.y - c.y;
  let dist = Math.hypot(dx, dy);
  if (dist >= d) return;
  if (dist < 1e-6) { dx = 0; dy = 1; dist = 1e-6; }
  const nx = dx / dist, ny = dy / dist;
  b.x = c.x + nx * d; b.y = c.y + ny * d;
  const vn = (b.vx - c.vx) * nx + (b.vy - c.vy) * ny;
  if (vn < 0) { b.vx -= (1 + e()) * vn * nx; b.vy -= (1 + e()) * vn * ny; }
}

/** The card's edges, or the ball's own overhang where its home lies past them. */
function edges(b: Ball, w: number, h: number): void {
  const minX = Math.min(b.r, b.hx), maxX = Math.max(w - b.r, b.hx);
  const minY = Math.min(b.r, b.hy), maxY = Math.max(h - b.r, b.hy);
  if (b.x < minX) { b.x = minX; if (b.vx < 0) b.vx = -b.vx * e(); }
  else if (b.x > maxX) { b.x = maxX; if (b.vx > 0) b.vx = -b.vx * e(); }
  if (b.y < minY) { b.y = minY; if (b.vy < 0) b.vy = -b.vy * e(); }
  else if (b.y > maxY) { b.y = maxY; if (b.vy > 0) b.vy = -b.vy * e(); }
}

/** Kinetic energy plus what the springs hold (unit masses scaled by size), to show the motion stays bounded. */
export function energy(world: World): number {
  let sum = 0;
  for (const b of world.balls) {
    const m = b.r * b.r;
    sum += 0.5 * m * (b.vx * b.vx + b.vy * b.vy) + 0.5 * m * TUNING.stiffness * ((b.x - b.hx) ** 2 + (b.y - b.hy) ** 2);
  }
  return sum;
}

// ---------- in the page ----------

const AREAS = '.ks-auth.has-orbs, #main .has-orbs';

interface Live {
  el: HTMLElement;
  world: World;
  /** The class it was measured with: a change of tone or kind moves its orbs, so it is measured again. */
  cls: string;
  /** What each body writes to: the circle (--orb-a-off on the card), the small orb (--orb-b-off) and each .ks-ball (--orb-off); --orb-a and --orb-b are the orbs' colours. */
  circle: boolean;
  outs: { el: HTMLElement; prop: string }[];
  last: string[];
  seen: boolean;
}

/** The discs of a card: its ::before, its ::after and its .ks-ball spans where shown, in the card's own px. */
function measure(el: HTMLElement): { w: number; h: number; circle: Disc | null; balls: Disc[]; outs: { el: HTMLElement; prop: string }[] } {
  const disc = (s: CSSStyleDeclaration): Disc | null => {
    // (not the opacity: an orb growing in starts at 0, and one the stylesheet hides only moves unseen, with nothing to meet)
    if (s.display === 'none' || s.content === 'none' || s.visibility === 'hidden') return null;
    const w = parseFloat(s.width), h = parseFloat(s.height), x = parseFloat(s.left), y = parseFloat(s.top);
    if (!(w > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x: x + w / 2, y: y + h / 2, r: Math.min(w, h) / 2 };
  };
  const circle = disc(getComputedStyle(el, '::before'));
  const balls: Disc[] = [];
  const outs: { el: HTMLElement; prop: string }[] = [];
  const small = disc(getComputedStyle(el, '::after'));
  if (small) { balls.push(small); outs.push({ el, prop: '--orb-b-off' }); }
  for (const s of el.querySelectorAll<HTMLElement>(':scope > .ks-ball')) {
    const d = disc(getComputedStyle(s));
    if (d) { balls.push(d); outs.push({ el: s, prop: '--orb-off' }); }
  }
  return { w: el.clientWidth, h: el.clientHeight, circle, balls, outs };
}

const round = (v: number) => Math.round(v * 10) / 10 || 0;

/**
 * Starts the orbs moving wherever they are, now and as pages come and go; returns how to stop. One loop for every card
 * on screen, at a fixed step; a card off screen does not move, nothing moves while the page is hidden, and nothing at
 * all under reduced motion (the system's or data-motion="reduce"), where every orb rests where the design puts it.
 */
export function startOrbs(): () => void {
  if (typeof window === 'undefined' || typeof matchMedia !== 'function' || typeof IntersectionObserver !== 'function') return () => undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => reduced.matches || document.documentElement.dataset.motion === 'reduce';
  const live = new Map<HTMLElement, Live>();
  let seed = 0, frame = 0, scan = 0, last = 0, acc = 0, on = false;

  const clear = (l: Live) => {
    l.el.style.removeProperty('--orb-a-off');
    for (const o of l.outs) o.el.style.removeProperty(o.prop);
    delete l.el.dataset.orbs;
  };
  const build = (el: HTMLElement, keep?: Live): Live => {
    const m = measure(el);
    const world = makeWorld(m.w, m.h, m.circle, m.balls, keep ? 0 : ++seed);
    if (keep) {
      // measured again (a resize, a new tone): keep the sway and how far each ball is from home, at its new home
      world.t = keep.world.t;
      world.balls.forEach((b, i) => {
        const was = keep.world.balls[i];
        if (!was) return;
        Object.assign(b, { wx: was.wx, wy: was.wy, px: was.px, py: was.py, vx: was.vx, vy: was.vy, x: b.hx + (was.x - was.hx), y: b.hy + (was.y - was.hy) });
      });
      if (world.circle && keep.world.circle) Object.assign(world.circle, { wx: keep.world.circle.wx, wy: keep.world.circle.wy, px: keep.world.circle.px, py: keep.world.circle.py });
      clear(keep);
    }
    return { el, world, cls: el.className, circle: !!m.circle, outs: m.outs, last: [], seen: keep?.seen ?? false };
  };

  const io = new IntersectionObserver((entries) => {
    for (const en of entries) { const l = live.get(en.target as HTMLElement); if (l) l.seen = en.isIntersecting; }
    wake();
  });
  const ro = new ResizeObserver((entries) => {
    for (const en of entries) {
      const l = live.get(en.target as HTMLElement);
      if (l && (l.world.w !== l.el.clientWidth || l.world.h !== l.el.clientHeight)) live.set(l.el, build(l.el, l));
    }
  });

  const rescan = () => {
    scan = 0;
    if (!on) return;
    const now = new Set(document.querySelectorAll<HTMLElement>(AREAS));
    for (const [el, l] of live) {
      if (!now.has(el)) { clear(l); io.unobserve(el); ro.unobserve(el); live.delete(el); }
      else if (l.cls !== el.className) live.set(el, build(el, l));
    }
    for (const el of now) {
      if (live.has(el)) continue;
      live.set(el, build(el));
      io.observe(el); ro.observe(el);
    }
    wake();
  };
  const later = () => { if (!scan && on) scan = requestAnimationFrame(rescan); };
  const mo = new MutationObserver(later);

  const tick = (now: number) => {
    frame = 0;
    if (!on || document.hidden) return;
    const shown = [...live.values()].filter((l) => l.seen);
    if (!shown.length) { last = 0; return; }
    // a long gap (the first frame, a stall) is not caught up: the orbs move on from where they were
    acc = last ? Math.min(acc + (now - last) / 1000, STEP * 6) : STEP;
    last = now;
    while (acc >= STEP) { for (const l of shown) step(l.world); acc -= STEP; }
    for (const l of shown) {
      const w = l.world;
      if (l.el.dataset.orbs !== 'live') l.el.dataset.orbs = 'live';
      if (l.circle && w.circle) {
        const v = `${round(w.circle.x - w.circle.hx)}px ${round(w.circle.y - w.circle.hy)}px`;
        if (l.last[0] !== v) { l.el.style.setProperty('--orb-a-off', v); l.last[0] = v; }
      }
      w.balls.forEach((b, i) => {
        const v = `${round(b.x - b.hx)}px ${round(b.y - b.hy)}px`;
        if (l.last[i + 1] !== v) { l.outs[i]!.el.style.setProperty(l.outs[i]!.prop, v); l.last[i + 1] = v; }
      });
    }
    frame = requestAnimationFrame(tick);
  };
  const wake = () => { if (on && !frame && !document.hidden) { last = 0; frame = requestAnimationFrame(tick); } };

  const start = () => {
    if (on) return;
    on = true;
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    rescan();
  };
  const stop = () => {
    on = false;
    if (frame) cancelAnimationFrame(frame);
    if (scan) cancelAnimationFrame(scan);
    frame = scan = 0;
    mo.disconnect(); io.disconnect(); ro.disconnect();
    for (const l of live.values()) clear(l);
    live.clear();
  };
  const apply = () => { if (still()) stop(); else start(); };
  const motion = new MutationObserver(apply);
  motion.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  reduced.addEventListener('change', apply);
  const shown = () => { if (!document.hidden) wake(); };
  document.addEventListener('visibilitychange', shown);
  apply();
  return () => {
    stop();
    motion.disconnect();
    reduced.removeEventListener('change', apply);
    document.removeEventListener('visibilitychange', shown);
  };
}
