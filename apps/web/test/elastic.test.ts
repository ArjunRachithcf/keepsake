// @vitest-environment happy-dom
// The elastic edges (elastic.ts): the rubber band's resistance, the edge a drag pushes into, the spread of the blocks
// (gaps open, never close, the block under the finger moves most), and that nothing runs without a touch screen or
// under reduced motion, where the browser's own overscroll stays.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { edgeOf, LAG, REACH, RUBBER, rubber, spread, startElastic, STRETCH, unrubber } from '../src/elastic';
import { all, selectors } from './css-rules';

describe('the rubber band', () => {
  const d = 844 * REACH;
  it('follows every pixel of the finger, at RUBBER of its travel at first, then ever more slowly, never past its reach', () => {
    expect(rubber(0, d)).toBe(0);
    expect(rubber(4, d) / 4).toBeCloseTo(RUBBER, 2);
    let was = 0, slope = Infinity;
    for (let x = 10; x <= 3000; x += 10) {
      const f = rubber(x, d);
      expect(f).toBeGreaterThan(was);
      expect(f - was).toBeLessThanOrEqual(slope + 1e-9);
      expect(f).toBeLessThan(d);
      slope = f - was; was = f;
    }
    expect(rubber(-100, d)).toBe(-rubber(100, d));
  });
  it('can be picked up where it is (unrubber inverts it)', () => {
    for (const x of [1, 30, 120, 400, -250]) expect(unrubber(rubber(x, d), d)).toBeCloseTo(x, 6);
  });
});

describe('the edge a drag pushes into', () => {
  it('is the start when at the top and the finger goes down, the end at the bottom going up, else none', () => {
    expect(edgeOf(0, 2000, 800, 5)).toBe('start');
    expect(edgeOf(0, 2000, 800, -5)).toBe(null); // scrolls down as usual
    expect(edgeOf(600, 2000, 800, 5)).toBe(null); // mid-page: a plain scroll
    expect(edgeOf(600, 2000, 800, -5)).toBe(null);
    expect(edgeOf(1200, 2000, 800, -5)).toBe('end');
    expect(edgeOf(1199.6, 2000, 800, -5)).toBe('end'); // a fractional scroll position still counts
    expect(edgeOf(1200, 2000, 800, 5)).toBe(null);
    expect(edgeOf(0, 500, 800, -5)).toBe('end'); // content shorter than the view: both edges
    expect(edgeOf(0, 500, 800, 5)).toBe('start');
    expect(edgeOf(0, 2000, 800, 0)).toBe(null);
  });
});

describe('the blocks spreading', () => {
  const blocks = [0, 150, 300, 450, 600, 750].map((start) => ({ start, size: 150 }));
  const view = 844;
  it('moves the block under the finger and those beyond it the whole pull, those toward the edge less', () => {
    const p = spread(blocks, 520, 60, view);
    expect(p[3]!.t).toBe(60); expect(p[4]!.t).toBe(60); expect(p[5]!.t).toBe(60);
    expect(p[0]!.t).toBeLessThan(p[1]!.t); expect(p[1]!.t).toBeLessThan(p[2]!.t);
    expect(p[0]!.t).toBeGreaterThanOrEqual(60 * (1 - LAG));
    // at the end edge it is the mirror: the blocks below the finger lag
    const q = spread(blocks, 300, -60, view);
    expect(q[0]!.t).toBe(-60); expect(q[1]!.t).toBe(-60);
    expect(q[5]!.t).toBeGreaterThan(q[4]!.t); expect(q[4]!.t).toBeGreaterThan(q[3]!.t);
  });
  it('opens gaps and never closes one: no block runs into the next, its stretch included', () => {
    for (const [finger, pull] of [[520, 60], [40, 90], [800, 120], [300, -80], [820, -40], [100, -150]] as const) {
      const p = spread(blocks, finger, pull, view);
      for (let i = 0; i + 1 < blocks.length; i++) {
        // with the scale's origin at the edge's side, a block grows away from it
        const endOfThis = blocks[i]!.start + p[i]!.t + (pull > 0 ? blocks[i]!.size * p[i]!.s : blocks[i]!.size);
        const startOfNext = blocks[i + 1]!.start + p[i + 1]!.t + (pull < 0 ? blocks[i + 1]!.size * (1 - p[i + 1]!.s) : 0);
        expect(endOfThis, `${finger} ${pull} ${i}`).toBeLessThanOrEqual(startOfNext + 0.02);
      }
    }
  });
  it('stretches a little, more with the pull, never past STRETCH, and not at all with no pull', () => {
    const small = spread(blocks, 700, 20, view), big = spread(blocks, 700, 400, view);
    expect(Math.max(...small.map((p) => p.s))).toBeLessThan(Math.max(...big.map((p) => p.s)));
    for (const p of big) { expect(p.s).toBeGreaterThanOrEqual(1); expect(p.s).toBeLessThanOrEqual(1 + STRETCH + 1e-9); }
    for (const p of spread(blocks, 700, 0, view)) expect(p).toEqual({ t: 0, s: 1 });
  });
});

describe('where it runs', () => {
  afterEach(() => { vi.unstubAllGlobals(); delete document.documentElement.dataset.motion; document.documentElement.className = ''; });
  const media = (coarse: boolean, reduced: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduced-motion') ? reduced : q.includes('coarse') ? coarse : false,
    media: q, addEventListener() {}, removeEventListener() {},
  }));
  it('only on a touch screen where motion is welcome: elsewhere the browser keeps its own overscroll', () => {
    for (const [coarse, reduced, attr, runs] of [[true, false, false, true], [false, false, false, false], [true, true, false, false], [true, false, true, false]] as const) {
      media(coarse, reduced);
      if (attr) document.documentElement.dataset.motion = 'reduce';
      const stop = startElastic();
      expect(document.documentElement.classList.contains('ks-elastic'), `${coarse} ${reduced} ${attr}`).toBe(runs);
      stop();
      expect(document.documentElement.classList.contains('ks-elastic')).toBe(false);
      delete document.documentElement.dataset.motion;
    }
  });
  it('turns off at once when data-motion="reduce" is set', async () => {
    media(true, false);
    const stop = startElastic();
    expect(document.documentElement.classList.contains('ks-elastic')).toBe(true);
    document.documentElement.dataset.motion = 'reduce';
    await new Promise((r) => setTimeout(r, 0));
    expect(document.documentElement.classList.contains('ks-elastic')).toBe(false);
    stop();
  });
  it('gives up the browser\'s overscroll only while it runs and only where motion is welcome', () => {
    const rules = all.filter((r) => /overscroll-behavior/.test(r.body) && r.sel.includes('ks-elastic'));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) {
      expect(r.at.some((a) => /prefers-reduced-motion:\s*no-preference/.test(a))).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(':root.ks-elastic:not([data-motion="reduce"])'), s).toBe(true);
    }
  });
});
