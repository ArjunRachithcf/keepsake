// The orbs' gentle physics (orbs.ts): balls collide with the big circle, the card's edges and each other, a spring pulls
// each home, the energy stays bounded, nothing tunnels, and with the wander taken away everything settles home. The
// stylesheet only lets orbs.ts move them where motion is welcome.
import { describe, expect, it } from 'vitest';
import { energy, makeWorld, step, STEP, TUNING, type World } from '../src/orbs';
import { all, selectors } from './css-rules';

const run = (w: World, seconds: number, drive = 1, each?: (w: World) => void) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) { step(w, drive); each?.(w); }
};
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The phone's Christmas hero: the big circle, the small orb hanging over the right edge, and its smaller company. */
const hero = (seed = 1) => makeWorld(390, 282, { x: 372, y: 36, r: 110 }, [{ x: 370, y: 174, r: 46 }, { x: 361, y: 101, r: 17 }], seed);
/** The welcome page on a phone: the lilac orb half over the teal circle, and two balls beside it. */
const welcome = (seed = 2) => makeWorld(390, 844, { x: 370, y: 60, r: 150 }, [{ x: 322, y: 192, r: 42 }, { x: 360, y: 262, r: 20 }, { x: 248, y: 172, r: 13 }], seed);

describe('the orbs moving', () => {
  it('starts at rest, at home, and grows its sway in from nothing (no jump after the entrance)', () => {
    const w = hero();
    step(w);
    for (const b of w.balls) expect(dist(b, { x: b.hx, y: b.hy })).toBeLessThan(0.01);
    expect(dist(w.circle!, { x: w.circle!.hx, y: w.circle!.hy })).toBeLessThan(0.01);
  });

  it('keeps moving, gently: never faster than vmax, never far from home', () => {
    for (const w of [hero(), welcome(), hero(7), welcome(9)]) {
      let moved = 0;
      run(w, 120, 1, (w) => {
        for (const b of w.balls) {
          expect(Math.hypot(b.vx, b.vy)).toBeLessThanOrEqual(TUNING.vmax + 1e-9);
          expect(dist(b, { x: b.hx, y: b.hy })).toBeLessThan(b.amp * 2 + 30);
          moved = Math.max(moved, dist(b, { x: b.hx, y: b.hy }));
        }
      });
      expect(moved).toBeGreaterThan(5);
      // still moving after two minutes
      const before = w.balls.map((b) => [b.x, b.y]);
      run(w, 1);
      expect(w.balls.some((b, i) => dist(b, { x: before[i]![0]!, y: before[i]![1]! }) > 0.5)).toBe(true);
    }
  });

  it('keeps its energy bounded over a long run', () => {
    const w = welcome();
    let top = 0;
    run(w, 10); const early = energy(w);
    run(w, 600, 1, (w) => { top = Math.max(top, energy(w)); });
    expect(Number.isFinite(top)).toBe(true);
    expect(top).toBeLessThan(Math.max(early, 1) * 50);
  });

  it('settles home once the wander is taken away', () => {
    const w = welcome();
    run(w, 30);
    run(w, 40, 0);
    for (const b of w.balls) expect(dist(b, { x: b.hx, y: b.hy })).toBeLessThan(0.5);
    expect(energy(w)).toBeLessThan(1);
  });

  it('bounces two balls apart that meet, and never lets them pass through each other', () => {
    const w = makeWorld(400, 300, null, [{ x: 175, y: 150, r: 20 }, { x: 225, y: 150, r: 20 }]);
    w.balls[0]!.vx = TUNING.vmax; w.balls[1]!.vx = -TUNING.vmax;
    let met = false;
    run(w, 4, 0, (w) => {
      const [a, b] = w.balls;
      expect(b!.x - a!.x).toBeGreaterThan(40 - 1e-6); // never overlapping, never swapped
      if (b!.x - a!.x < 40.5) met = true;
    });
    expect(met).toBe(true);
  });

  it('bounces a ball off the big circle, which it never enters further than where it rests', () => {
    const w = makeWorld(400, 400, { x: 100, y: 200, r: 80 }, [{ x: 250, y: 200, r: 20 }]);
    w.balls[0]!.vx = -TUNING.vmax;
    let back = false;
    run(w, 6, 0, (w) => {
      expect(dist(w.balls[0]!, w.circle!)).toBeGreaterThanOrEqual(100 - 1e-6);
      if (w.balls[0]!.vx > 0) back = true;
    });
    expect(back).toBe(true);
  });

  it('keeps an overlap the design draws (a ball half over the circle) and only stops it going deeper', () => {
    const w = welcome();
    const rest = dist(w.balls[0]!, w.circle!);
    expect(rest).toBeLessThan(42 + 150);
    run(w, 60, 1, (w) => expect(dist(w.balls[0]!, w.circle!)).toBeGreaterThanOrEqual(rest - 1e-6));
  });

  it('keeps a ball inside the card, or no further out than its home hangs over the edge', () => {
    const w = hero();
    w.balls[1]!.vx = TUNING.vmax; w.balls[1]!.vy = -TUNING.vmax;
    run(w, 60, 1, (w) => {
      for (const b of w.balls) {
        expect(b.x).toBeLessThanOrEqual(Math.max(390 - b.r, b.hx) + 1e-6);
        expect(b.x).toBeGreaterThanOrEqual(Math.min(b.r, b.hx) - 1e-6);
        expect(b.y).toBeLessThanOrEqual(Math.max(282 - b.r, b.hy) + 1e-6);
        expect(b.y).toBeGreaterThanOrEqual(Math.min(b.r, b.hy) - 1e-6);
      }
    });
  });

  it('moves less than a radius a step, so nothing can tunnel', () => {
    expect(TUNING.vmax * STEP).toBeLessThan(7 / 4);
  });

  it('is deterministic: the same card sways the same way, another card its own way', () => {
    const [a, b, c] = [hero(3), hero(3), hero(4)];
    run(a, 20); run(b, 20); run(c, 20);
    expect(a.balls.map((x) => [x.x, x.y])).toEqual(b.balls.map((x) => [x.x, x.y]));
    expect(a.balls.map((x) => [x.x, x.y])).not.toEqual(c.balls.map((x) => [x.x, x.y]));
  });
});

describe('the orbs in the stylesheet', () => {
  const PREFIX = ':root:not([data-motion="reduce"])';
  const moving = all.filter((r) => /translate\s*:\s*var\(--orb-[a-z-]*off/.test(r.body));
  it('moves them only by orbs.ts offsets, only where motion is welcome', () => {
    expect(moving.length).toBe(3);
    for (const r of moving) {
      expect(r.at.some((a) => /prefers-reduced-motion:\s*no-preference/.test(a)), r.sel).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(PREFIX), s).toBe(true);
    }
  });
  it('drifts no orb by a CSS animation any more (the physics does)', () => {
    for (const r of all.filter((r) => r.sel.startsWith('@keyframes ks-') && /orb/.test(r.sel))) expect(r.sel).toMatch(/-orb-in$/);
  });
  it('gives the extra balls the small orb\'s colour and keeps them out of the way of a pointer and the words', () => {
    const ball = all.find((r) => r.sel === '.has-orbs > .ks-ball')!;
    expect(ball.body).toMatch(/background:\s*var\(--orb-b\)/);
    expect(ball.body).toMatch(/pointer-events:\s*none/);
    expect(ball.body).toMatch(/z-index:\s*0/);
  });
});
