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
// hanging over a card's edge). Those overlaps are the design, so a ball resting against something gets a little slack
// there: it may sway a little into it (SLACK of its sway) before it bounces, so it meets it only at the far end of a sway,
// briefly, instead of pressing on it half the time. Where nothing is in the way, a pair collides when the two touch,
// and an edge stops a ball as it reaches it.
//
// The words are walls without slack: a ball never comes closer to a line of text than it rests (white words on a lilac
// ball would be unreadable), and no ball ever strays further from home than ROOM of its sway.
//
// Stepping is a fixed timestep (STEP), deterministic and DOM-free, so the tests can drive it.

/** One step, in seconds: 120 a second, so a 120 Hz screen gets a step a frame and a 60 Hz one two. */
export const STEP = 1 / 120;

export const TUNING = {
  /** The spring home: a period of about 4.5 s. */
  stiffness: (2 * Math.PI / 4.5) ** 2,
  /** Damping ratio of that spring: a knock rings once or twice, and the sway is barely amplified. */
  damping: 0.5,
  /** How much speed a bounce keeps: enough that a touch reads as a bounce, not a press. */
  restitution: 0.7,
  /** The fastest a ball ever goes, px/s: far below a radius a step, so nothing tunnels through anything. */
  vmax: 46,
  /** Seconds the wander takes to grow in, so the motion starts from rest, right after the orbs' entrance. */
  ramp: 2,
  /** How far into something it rests against a ball may sway before it bounces, as a share of its sway. */
  slack: 0.65,
  /**
   * The most of the big circle's drift that counts in that slack, px: all of a phone circle's (12 px at most), but only
   * half of the wide welcome page's 24 px, or a ball beside it would meet it only when both swing toward each other at
   * once, and then sink far into it first; with half, the circle's swing brings it up against a ball, which bounces off.
   */
  drift: 12,
  /** The farthest a ball ever goes from home, as a share of its sway. */
  room: 1.45,
  /** How far its sway's centre moves away from what a ball rests against, as a share of its sway. */
  bias: 0.4,
};

export interface Ball {
  x: number; y: number; vx: number; vy: number; r: number;
  /** Home, where the design puts it. */
  hx: number; hy: number;
  /** Its wander: how far its anchor sways around home (px), and the sway's angular speeds and phases. */
  amp: number; wx: number; wy: number; px: number; py: number;
  /** Where its sway is centred, from home: a little away from what it rests against, so it meets it only now and then. */
  ox: number; oy: number;
}
export interface Circle {
  x: number; y: number; vx: number; vy: number; r: number; hx: number; hy: number;
  amp: number; wx: number; wy: number; px: number; py: number;
}
/** A box a ball must keep clear of (a line of words), in the card's own px. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface World {
  w: number; h: number; t: number;
  balls: Ball[];
  circle: Circle | null;
  /** Contact distance of each pair of balls, and of each ball with the circle (0: they never meet). */
  pair: number[][];
  withCircle: number[];
  /** Each ball's limits in the card: its edges, or a little past its home where its home lies at or past them. */
  box: { minX: number; maxX: number; minY: number; maxY: number }[];
  walls: Rect[];
  /** How close each ball may come to each wall (a gap; negative where it overlaps at rest), or null: never meets it. */
  withWall: (number | null)[][];
}

export interface Disc { x: number; y: number; r: number }

/** A small, repeatable random in [0, 1) from a seed, so each card sways on its own periods and phases. */
const rand = (seed: number) => { const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453; return s - Math.floor(s); };

/** How far a ball's anchor sways: about half its radius, 7 to 18 px. */
export const swayOf = (r: number) => Math.max(7, Math.min(18, r * 0.45));
/** How far the big circle drifts: 4% of its size, 6 to 24 px (its CSS drift was 3 to 5%). */
export const driftOf = (r: number) => Math.max(6, Math.min(24, r * 0.08));

/** The gap between a disc and a box: how far its edge is outside it (negative: overlapping), or null if its centre is inside. */
export function gapTo(b: { x: number; y: number; r: number }, w: Rect): number | null {
  const qx = Math.max(w.x, Math.min(b.x, w.x + w.w)), qy = Math.max(w.y, Math.min(b.y, w.y + w.h));
  const d = Math.hypot(b.x - qx, b.y - qy);
  return d === 0 ? null : d - b.r;
}

/** A world of a w by h card: its big circle (if any), its balls and the words they keep clear of, all at home and at rest. */
export function makeWorld(w: number, h: number, circle: Disc | null, balls: Disc[], seed = 0, walls: Rect[] = []): World {
  const ang = (i: number, k: number, lo: number, hi: number) => (2 * Math.PI) / (lo + (hi - lo) * rand(seed * 31 + i * 7 + k));
  const bs: Ball[] = balls.map((b, i) => ({
    x: b.x, y: b.y, vx: 0, vy: 0, r: b.r, hx: b.x, hy: b.y, amp: swayOf(b.r), ox: 0, oy: 0,
    // periods of 8 to 14 s, each axis its own, so the path never closes into a visible loop; well away from the
    // spring's own 4.5 s, so the spring does not swell the sway
    wx: ang(i, 1, 8, 14), wy: ang(i, 2, 8, 14), px: 2 * Math.PI * rand(seed * 17 + i * 3 + 1), py: 2 * Math.PI * rand(seed * 19 + i * 5 + 2),
  }));
  const c: Circle | null = circle && {
    x: circle.x, y: circle.y, vx: 0, vy: 0, r: circle.r, hx: circle.x, hy: circle.y, amp: driftOf(circle.r),
    // the circle's drift is slower: 18 to 28 s a sway, as before
    wx: ang(99, 3, 18, 28), wy: ang(99, 4, 18, 28), px: 2 * Math.PI * rand(seed * 23 + 4), py: 2 * Math.PI * rand(seed * 29 + 5),
  };
  // touching (or closer, by design) at home: the contact gives way by `slack` px, so a sway reaches it only at its end
  const contact = (sum: number, home: number, slack: number) => (home - slack >= sum ? sum : Math.max(0, Math.min(sum, home - slack)));
  const S = TUNING.slack;
  // the sway's centre moves a little away from each thing a ball rests against (the circle, another ball, an edge it
  // reaches or hangs over), so half of every sway does not push into it
  for (const b of bs) {
    let nx = 0, ny = 0;
    const near = S * b.amp + 1;
    const away = (ox: number, oy: number, d: number, sum: number) => { if (d - sum <= near && d > 1e-6) { nx += ox / d; ny += oy / d; } };
    if (c && Math.hypot(b.x - c.x, b.y - c.y) > c.r * 0.5) away(b.x - c.x, b.y - c.y, Math.hypot(b.x - c.x, b.y - c.y), b.r + c.r + c.amp);
    for (const o of bs) if (o !== b) away(b.x - o.x, b.y - o.y, Math.hypot(b.x - o.x, b.y - o.y), b.r + o.r);
    if (b.hx - b.r <= near) nx += 1; if (w - b.hx - b.r <= near) nx -= 1;
    if (b.hy - b.r <= near) ny += 1; if (h - b.hy - b.r <= near) ny -= 1;
    const n = Math.hypot(nx, ny);
    if (n > 1e-6) { b.ox = (nx / n) * TUNING.bias * b.amp; b.oy = (ny / n) * TUNING.bias * b.amp; }
  }
  return {
    w, h, t: 0, balls: bs, circle: c,
    pair: bs.map((a) => bs.map((b) => (a === b ? 0 : contact(a.r + b.r, Math.hypot(a.x - b.x, a.y - b.y), S * Math.max(a.amp, b.amp))))),
    // a ball whose home is well inside the circle sits on it by design: it never collides with it; the circle's own
    // drift counts in the slack (up to TUNING.drift), so a small circle's drift alone never shoves a ball
    withCircle: bs.map((b) => (c && Math.hypot(b.x - c.x, b.y - c.y) > c.r * 0.5 ? contact(b.r + c.r, Math.hypot(b.x - c.x, b.y - c.y), S * b.amp + Math.min(c.amp, TUNING.drift)) : 0)),
    box: bs.map((b) => {
      const s = S * b.amp;
      return {
        minX: b.hx - b.r <= s ? Math.min(b.r, b.hx - s) : b.r, maxX: w - b.hx - b.r <= s ? Math.max(w - b.r, b.hx + s) : w - b.r,
        minY: b.hy - b.r <= s ? Math.min(b.r, b.hy - s) : b.r, maxY: h - b.hy - b.r <= s ? Math.max(h - b.r, b.hy + s) : h - b.r,
      };
    }),
    walls,
    withWall: wallGaps(bs, walls),
  };
}

/** How close each ball may come to each wall: no closer than at home, and never over it if it is clear of it there. */
const wallGaps = (bs: Ball[], walls: Rect[]) => bs.map((b) => walls.map((r) => { const g = gapTo({ x: b.hx, y: b.hy, r: b.r }, r); return g === null ? null : Math.min(g, 0); }));

/** Puts new walls in a world (the words measured again, once they are in place). */
export function setWalls(world: World, walls: Rect[]): void {
  world.walls = walls;
  world.withWall = wallGaps(world.balls, walls);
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
    // each axis sways by amp/√2, so the sway's reach in any direction is amp
    const a = b.amp * env * Math.SQRT1_2;
    const ax = b.hx + b.ox * env + a * Math.sin(b.wx * t + b.px), ay = b.hy + b.oy * env + a * Math.sin(b.wy * t + b.py);
    b.vx += (k * (ax - b.x) - c * b.vx) * dt;
    b.vy += (k * (ay - b.y) - c * b.vy) * dt;
    const v = Math.hypot(b.vx, b.vy);
    if (v > vmax) { b.vx *= vmax / v; b.vy *= vmax / v; }
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  // two passes settle a ball caught between two others
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!;
      for (let j = i + 1; j < balls.length; j++) collide(b, balls[j]!, world.pair[i]![j]!);
      if (circle && world.withCircle[i]) hitCircle(b, circle, world.withCircle[i]!);
      edges(b, world.box[i]!);
      tether(b);
      world.walls.forEach((r, j) => { const g = world.withWall[i]![j]; if (g !== null && g !== undefined) hitWall(b, r, g); });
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

/** The card's edges, or a little past the ball's home where its home lies at or past them. */
function edges(b: Ball, box: World['box'][number]): void {
  if (b.x < box.minX) { b.x = box.minX; if (b.vx < 0) b.vx = -b.vx * e(); }
  else if (b.x > box.maxX) { b.x = box.maxX; if (b.vx > 0) b.vx = -b.vx * e(); }
  if (b.y < box.minY) { b.y = box.minY; if (b.vy < 0) b.vy = -b.vy * e(); }
  else if (b.y > box.maxY) { b.y = box.maxY; if (b.vy > 0) b.vy = -b.vy * e(); }
}

/** Never further from home than ROOM of its sway: brought back to it, its outward speed taken away. */
function tether(b: Ball): void {
  const room = Math.max(4, b.amp * TUNING.room);
  const dx = b.x - b.hx, dy = b.y - b.hy, d = Math.hypot(dx, dy);
  if (d <= room) return;
  const nx = dx / d, ny = dy / d;
  b.x = b.hx + nx * room; b.y = b.hy + ny * room;
  const vn = b.vx * nx + b.vy * ny;
  if (vn > 0) { b.vx -= vn * nx; b.vy -= vn * ny; }
}

/** A line of words: a ball comes no closer to it than `g` (its gap at rest, or touching), and bounces off it. */
function hitWall(b: Ball, r: Rect, g: number): void {
  const qx = Math.max(r.x, Math.min(b.x, r.x + r.w)), qy = Math.max(r.y, Math.min(b.y, r.y + r.h));
  let dx = b.x - qx, dy = b.y - qy, d = Math.hypot(dx, dy);
  if (d - b.r >= g) return;
  if (d < 1e-6) {
    // its centre got inside the box: out the nearest side
    const opts = [[b.x - r.x, -1, 0], [r.x + r.w - b.x, 1, 0], [b.y - r.y, 0, -1], [r.y + r.h - b.y, 0, 1]] as const;
    const [, ox, oy] = opts.reduce((m, o) => (o[0] < m[0] ? o : m));
    dx = ox; dy = oy; d = 1;
    b.x = ox ? (ox < 0 ? r.x : r.x + r.w) : b.x; b.y = oy ? (oy < 0 ? r.y : r.y + r.h) : b.y;
  }
  const nx = dx / d, ny = dy / d;
  const qx2 = Math.max(r.x, Math.min(b.x, r.x + r.w)), qy2 = Math.max(r.y, Math.min(b.y, r.y + r.h));
  b.x = qx2 + nx * (b.r + g); b.y = qy2 + ny * (b.r + g);
  const vn = b.vx * nx + b.vy * ny;
  if (vn < 0) { b.vx -= (1 + e()) * vn * nx; b.vy -= (1 + e()) * vn * ny; }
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
/** The words a ball keeps clear of. */
const WORDS = 'h1, h2, h3, h4, p, li, label, blockquote, .ks-block-title, .ks-block-sub, .ks-draw-sub';
/** Without a pointer, a key or a scroll for this long, the balls settle home and the loop stops until the next one. */
export const IDLE = 120_000;
/** Seconds the wander takes to fade out when idle, and to come back. */
const FADE = 4;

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
  /** When its words are measured again, once their entrance is over. */
  remeasure: number;
}

/** The lines of words in a card that a ball could reach, as boxes in the card's own px (one per line of text). */
function wordsOf(el: HTMLElement, balls: Disc[]): Rect[] {
  if (!balls.length) return [];
  const card = el.getBoundingClientRect();
  const ox = card.left + el.clientLeft, oy = card.top + el.clientTop;
  const reach = (r: Rect) => balls.some((b) => { const g = gapTo({ ...b, r: b.r + 2.5 * swayOf(b.r) }, r); return g === null || g < 0; });
  const out: Rect[] = [];
  const range = document.createRange();
  for (const w of el.querySelectorAll<HTMLElement>(WORDS)) {
    if (out.length >= 24) break;
    const outer = w.parentElement?.closest(WORDS);
    if (outer && el.contains(outer)) continue; // its lines are counted with the outer one's
    range.selectNodeContents(w);
    const lines: Rect[] = [];
    for (const q of range.getClientRects()) {
      if (q.width < 1 || q.height < 1) continue;
      const r = { x: q.left - ox, y: q.top - oy, w: q.width, h: q.height };
      const same = lines.find((l) => Math.abs(l.y - r.y) < 3 && Math.abs(l.h - r.h) < 6);
      if (same) { const x1 = Math.max(same.x + same.w, r.x + r.w); same.x = Math.min(same.x, r.x); same.w = x1 - same.x; }
      else lines.push(r);
    }
    for (const l of lines) if (reach(l)) out.push(l);
  }
  return out;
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
 * all under reduced motion (the system's or data-motion="reduce") or where the person asked to save data, where every
 * orb rests where the design puts it. Left alone for IDLE, the balls settle home and the loop stops until the next
 * pointer, key or scroll.
 */
export function startOrbs(): () => void {
  if (typeof window === 'undefined' || typeof matchMedia !== 'function' || typeof IntersectionObserver !== 'function') return () => undefined;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const saveData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const still = () => reduced.matches || document.documentElement.dataset.motion === 'reduce' || saveData();
  const live = new Map<HTMLElement, Live>();
  // (the first card, the welcome page when signed out, gets seed 6: phases on which its balls meet within seconds, on
  // a phone and on a wide screen, rather than after half a minute)
  let seed = 5, frame = 0, scan = 0, last = 0, acc = 0, on = false;
  /** The wander's strength (0 to 1), easing toward 1 while someone is about and toward 0 once idle. */
  let drive = 1, active = performance.now(), rest = false;

  const clear = (l: Live) => {
    l.el.style.removeProperty('--orb-a-off');
    for (const o of l.outs) o.el.style.removeProperty(o.prop);
    delete l.el.dataset.orbs;
  };
  const build = (el: HTMLElement, keep?: Live): Live => {
    const m = measure(el);
    const world = makeWorld(m.w, m.h, m.circle, m.balls, keep ? 0 : ++seed, wordsOf(el, m.balls));
    if (keep) {
      // measured again (a resize, a new tone): keep the sway and how far each body is from home, at its new home
      world.t = keep.world.t;
      world.balls.forEach((b, i) => {
        const was = keep.world.balls[i];
        if (!was) return;
        Object.assign(b, { wx: was.wx, wy: was.wy, px: was.px, py: was.py, vx: was.vx, vy: was.vy, x: b.hx + (was.x - was.hx), y: b.hy + (was.y - was.hy) });
      });
      const c = world.circle, kc = keep.world.circle;
      if (c && kc) Object.assign(c, { wx: kc.wx, wy: kc.wy, px: kc.px, py: kc.py, x: c.hx + (kc.x - kc.hx), y: c.hy + (kc.y - kc.hy) });
      clear(keep);
    }
    return { el, world, cls: el.className, circle: !!m.circle, outs: m.outs, last: [], seen: keep?.seen ?? false, remeasure: performance.now() + 1500 };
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
    const dt = last ? Math.min((now - last) / 1000, STEP * 6) : STEP;
    acc = last ? acc + dt : STEP;
    last = now;
    const target = now - active < IDLE ? 1 : 0;
    drive = target > drive ? Math.min(1, drive + dt / FADE) : Math.max(0, drive - dt / FADE);
    while (acc >= STEP) { for (const l of shown) step(l.world, drive); acc -= STEP; }
    let moving = drive > 0;
    for (const l of shown) {
      const w = l.world;
      // the words are measured again once their entrance is over (they rise into place)
      if (l.remeasure && now >= l.remeasure) { l.remeasure = 0; setWalls(w, wordsOf(l.el, w.balls.map((b) => ({ x: b.hx, y: b.hy, r: b.r })))); }
      if (l.el.dataset.orbs !== 'live') l.el.dataset.orbs = 'live';
      if (l.circle && w.circle) {
        const v = `${round(w.circle.x - w.circle.hx)}px ${round(w.circle.y - w.circle.hy)}px`;
        if (l.last[0] !== v) { l.el.style.setProperty('--orb-a-off', v); l.last[0] = v; moving = true; }
      }
      w.balls.forEach((b, i) => {
        const v = `${round(b.x - b.hx)}px ${round(b.y - b.hy)}px`;
        if (l.last[i + 1] !== v) { l.outs[i]!.el.style.setProperty(l.outs[i]!.prop, v); l.last[i + 1] = v; moving = true; }
        if (Math.hypot(b.vx, b.vy) > 0.05) moving = true;
      });
    }
    // idle and settled: put each body exactly home (it is within a fraction of a pixel) and draw nothing more until
    // someone comes back
    if (!moving) {
      for (const l of shown) {
        const w = l.world;
        for (const b of [...w.balls, ...(w.circle ? [w.circle] : [])]) Object.assign(b, { x: b.hx, y: b.hy, vx: 0, vy: 0 });
        if (l.circle && w.circle && l.last[0] !== '0px 0px') { l.el.style.setProperty('--orb-a-off', '0px 0px'); l.last[0] = '0px 0px'; }
        w.balls.forEach((_, i) => { if (l.last[i + 1] !== '0px 0px') { l.outs[i]!.el.style.setProperty(l.outs[i]!.prop, '0px 0px'); l.last[i + 1] = '0px 0px'; } });
      }
      rest = true; last = 0; return;
    }
    frame = requestAnimationFrame(tick);
  };
  const wake = () => { if (on && !frame && !document.hidden) { last = 0; frame = requestAnimationFrame(tick); } };
  /** Someone is about: the wander comes back (if it had faded) and the loop runs. */
  const about = () => { active = performance.now(); if (rest) { rest = false; wake(); } };
  const INPUT = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
  const quiet = { passive: true, capture: true } as const;

  const start = () => {
    if (on) return;
    on = true;
    active = performance.now(); drive = 1; rest = false;
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    for (const t of INPUT) addEventListener(t, about, quiet);
    rescan();
  };
  const stop = () => {
    on = false;
    if (frame) cancelAnimationFrame(frame);
    if (scan) cancelAnimationFrame(scan);
    frame = scan = 0;
    mo.disconnect(); io.disconnect(); ro.disconnect();
    for (const t of INPUT) removeEventListener(t, about, quiet);
    for (const l of live.values()) clear(l);
    live.clear();
  };
  const apply = () => { if (still()) stop(); else start(); };
  const motion = new MutationObserver(apply);
  motion.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  reduced.addEventListener('change', apply);
  // A new text size (text-size.tsx) moves the words, and above Default takes the small balls away, often without
  // changing a card's size: every card on screen is measured again.
  const sized = new MutationObserver(() => { if (!on) return; for (const [el, l] of live) live.set(el, build(el, l)); wake(); });
  sized.observe(document.documentElement, { attributes: true, attributeFilter: ['data-text-size'] });
  const shown = () => { if (!document.hidden) wake(); };
  document.addEventListener('visibilitychange', shown);
  apply();
  return () => {
    stop();
    motion.disconnect();
    sized.disconnect();
    reduced.removeEventListener('change', apply);
    document.removeEventListener('visibilitychange', shown);
  };
}
