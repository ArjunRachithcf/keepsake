// @vitest-environment happy-dom
// The elastic edges (elastic.ts): the rubber band's resistance, the edge a drag pushes into, the spread of the blocks
// (gaps open, never close, the block under the finger moves most), and that nothing runs without a touch screen or
// under reduced motion, where the browser's own overscroll stays.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blocksOf, edgeOf, LAG, REACH, RUBBER, rubber, scrolls, spread, startElastic, STRETCH, unrubber } from '../src/elastic';
import { all, selectors } from './css-rules';

describe('the rubber band', () => {
  const d = 844 * REACH;
  it('follows the finger 1:1 at first, then ever more slowly, never past its reach', () => {
    expect(RUBBER).toBe(1);
    expect(rubber(0, d)).toBe(0);
    expect(rubber(2, d) / 2).toBeGreaterThan(0.99);
    // what the owner asked for: under the finger, with resistance (about 34 / 68 / 113 / 169 px was the target)
    expect(rubber(40, d)).toBeGreaterThan(34); expect(rubber(40, d)).toBeLessThan(40);
    expect(rubber(100, d)).toBeGreaterThan(68); expect(rubber(100, d)).toBeLessThan(90);
    expect(rubber(200, d)).toBeGreaterThan(105); expect(rubber(200, d)).toBeLessThan(140);
    expect(rubber(400, d)).toBeGreaterThan(160); expect(rubber(400, d)).toBeLessThan(200);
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
    // a stretch at or past the reach (the view shrank as the phone turned) is picked up just inside it, not miles away
    expect(unrubber(d * 1.5, d)).toBeLessThan(d * 10);
    expect(unrubber(d * 1.5, d)).toBeGreaterThan(0);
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
  it('counts the lag over the way from the finger to the edge: the block at the edge lags exactly LAG', () => {
    const edgeBlock = [{ start: -10, size: 20 }, { start: 400, size: 20 }];
    const p = spread(edgeBlock, 410, 100, view);
    expect(p[0]!.t).toBeCloseTo(100 * (1 - LAG), 1);
    expect(p[1]!.t).toBe(100);
    // the same in a list whose view starts lower on the screen
    const q = spread([{ start: 190, size: 20 }, { start: 500, size: 20 }], 510, 100, 600, 200);
    expect(q[0]!.t).toBeCloseTo(100 * (1 - LAG), 1);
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

describe('what scrolls and what moves', () => {
  const sized = (el: HTMLElement, o: Partial<Record<'scrollHeight' | 'clientHeight' | 'scrollWidth' | 'clientWidth', number>>) => {
    for (const [k, v] of Object.entries(o)) Object.defineProperty(el, k, { configurable: true, value: v });
    return el;
  };
  const rect = (el: Element, top: number, height: number, pos = '') => {
    if (pos) (el as HTMLElement).style.position = pos;
    (el as HTMLElement).getBoundingClientRect = () => ({ top, bottom: top + height, left: 0, right: 390, width: 390, height, x: 0, y: top, toJSON() {} }) as DOMRect;
  };
  afterEach(() => { document.body.innerHTML = ''; });
  it('counts a box as a scroller only along an axis it overflows on (a sheet\'s list always, up and down)', () => {
    const box = document.createElement('div');
    box.style.overflowX = 'auto'; box.style.overflowY = 'auto'; // (happy-dom does not expand the shorthand)
    document.body.append(box);
    sized(box, { scrollHeight: 300, clientHeight: 300, scrollWidth: 374, clientWidth: 374 });
    expect(scrolls(box, 'y')).toBe(false);
    expect(scrolls(box, 'x')).toBe(false);
    sized(box, { scrollHeight: 900, scrollWidth: 600 });
    expect(scrolls(box, 'y')).toBe(true);
    expect(scrolls(box, 'x')).toBe(true);
    const list = sized(document.createElement('div'), { scrollHeight: 200, clientHeight: 200, scrollWidth: 374, clientWidth: 374 });
    list.className = 'sheet-body'; list.style.overflowX = 'auto'; list.style.overflowY = 'auto';
    document.body.append(list);
    expect(scrolls(list, 'y')).toBe(true);
    expect(scrolls(list, 'x')).toBe(false); // a sideways drag in a sheet never slides its rows
    const hidden = sized(document.createElement('div'), { scrollHeight: 900, clientHeight: 300 });
    document.body.append(hidden);
    expect(scrolls(hidden, 'y')).toBe(false);
  });
  it('never moves an orb\'s ball, a sliding thumb or anything decorative as a block of its own', () => {
    document.body.innerHTML = '<div id="list"><span class="ks-ball"></span><span class="thumb"></span><i aria-hidden="true"></i><div class="a"></div><div class="b"></div></div>';
    const list = document.getElementById('list')!;
    rect(list, 0, 600);
    const [ball, thumb, deco, a, b] = [...list.children];
    rect(ball!, 10, 40, 'absolute'); rect(thumb!, 10, 40, 'absolute'); rect(deco!, 10, 20); rect(a!, 0, 200); rect(b!, 200, 200);
    expect(blocksOf(list, 'y').map((e) => e.className)).toEqual(['a', 'b']);
  });
});

describe('a finger at an edge', () => {
  let now = 1000;
  const media = () => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {} }));
  const touch = (type: string, el: Element, y: number, cancelable = true) => {
    const t = new Touch({ identifier: 1, target: el, clientX: 100, clientY: y });
    const e = new TouchEvent(type, { touches: type === 'touchend' ? [] : [t], changedTouches: [t], cancelable, bubbles: true });
    el.dispatchEvent(e);
    return e;
  };
  let list: HTMLElement, rows: HTMLElement[];
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // drawn at once, with nothing left pending
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(now); return 0; });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    media();
    document.body.innerHTML = '<dialog open><div class="sheet-body" style="overflow-x:auto;overflow-y:auto"><div class="r"></div><div class="r"></div><div class="r"></div></div></dialog>';
    list = document.querySelector('.sheet-body')!;
    for (const [k, v] of Object.entries({ scrollHeight: 900, clientHeight: 400, scrollWidth: 374, clientWidth: 374 })) Object.defineProperty(list, k, { configurable: true, value: v });
    list.getBoundingClientRect = () => ({ top: 100, bottom: 500, left: 0, right: 374, width: 374, height: 400, x: 0, y: 100, toJSON() {} }) as DOMRect;
    rows = [...list.children] as HTMLElement[];
    rows.forEach((r, i) => { r.getBoundingClientRect = () => ({ top: 100 + i * 150, bottom: 250 + i * 150, left: 0, right: 374, width: 374, height: 150, x: 0, y: 100 + i * 150, toJSON() {} }) as DOMRect; });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.documentElement.dataset.motion; document.documentElement.className = ''; document.body.innerHTML = ''; });

  it('stretches a list pulled past its start, and only then stops the browser scrolling it', () => {
    const stop = startElastic();
    list.scrollTop = 0;
    touch('touchstart', rows[1]!, 200);
    expect(touch('touchmove', rows[1]!, 204).defaultPrevented).toBe(false); // within the slop
    expect(touch('touchmove', rows[1]!, 220).defaultPrevented).toBe(true);
    expect(touch('touchmove', rows[1]!, 260).defaultPrevented).toBe(true);
    expect(rows[1]!.style.translate).toMatch(/^0 [1-9]/);
    expect(rows[1]!.style.willChange).toBe('translate, scale');
    expect(list.style.overscrollBehavior).toBe('none');
    touch('touchend', rows[1]!, 260);
    expect(rows[1]!.style.transition).toMatch(/var\(--spring-smooth\)/);
    // the spring back goes one after another from the finger toward the edge: the block nearer the edge waits
    expect(rows[0]!.style.transition).toMatch(/16ms/);
    expect(rows[1]!.style.transition).toMatch(/ 0ms/);
    stop();
  });

  it('a touch on a spring back stops each block where it is, not where it is going', () => {
    const stop = startElastic();
    list.scrollTop = 0;
    touch('touchstart', rows[1]!, 200); touch('touchmove', rows[1]!, 220); touch('touchmove', rows[1]!, 300); touch('touchend', rows[1]!, 300);
    // mid-way back: a computed style is live, and reads the end (0) as soon as the transition is taken off
    const real = window.getComputedStyle.bind(window);
    vi.stubGlobal('getComputedStyle', (el: HTMLElement) => {
      const cs = real(el);
      return new Proxy(cs, { get: (t, k) => (k === 'translate' ? (el.style.transition && el.style.transition !== 'none' ? '0px 40px' : el.style.translate) : k === 'scale' ? '1 1.01' : Reflect.get(t, k)) });
    });
    touch('touchstart', rows[1]!, 260);
    expect(rows.map((r) => r.style.translate)).toEqual(['0px 40px', '0px 40px', '0px 40px']);
    expect(rows[1]!.style.transition).toBe('none');
    stop();
  });

  it('never touches a drag that scrolls the list', () => {
    const stop = startElastic();
    Object.defineProperty(list, 'scrollTop', { configurable: true, value: 120 });
    touch('touchstart', rows[1]!, 200);
    touch('touchmove', rows[1]!, 220);
    expect(touch('touchmove', rows[1]!, 260).defaultPrevented).toBe(false);
    expect(rows.every((r) => !r.style.translate)).toBe(true);
    stop();
  });

  it('leaves a long press then a drag alone (selecting words, dragging something)', () => {
    const stop = startElastic();
    list.scrollTop = 0;
    touch('touchstart', rows[1]!, 200);
    now += 700;
    expect(touch('touchmove', rows[1]!, 230).defaultPrevented).toBe(false);
    expect(touch('touchmove', rows[1]!, 260).defaultPrevented).toBe(false);
    expect(rows.every((r) => !r.style.translate)).toBe(true);
    stop();
  });

  it('gives a list it tuned its own overscroll back when reduced motion comes on', async () => {
    const stop = startElastic();
    list.scrollTop = 0;
    touch('touchstart', rows[1]!, 200); touch('touchmove', rows[1]!, 220); touch('touchend', rows[1]!, 220);
    expect(list.style.overscrollBehavior).toBe('none');
    document.documentElement.dataset.motion = 'reduce';
    await new Promise((r) => setTimeout(r, 0));
    expect(list.style.overscrollBehavior).toBe('');
    expect(rows.every((r) => !r.style.translate && !r.style.willChange)).toBe(true);
    stop();
  });

  it('listens to touchmove (which makes a scroll wait) only while it can matter', () => {
    document.body.innerHTML = '<main id="main"></main>';
    const page = document.scrollingElement as HTMLElement;
    Object.defineProperty(page, 'scrollHeight', { configurable: true, value: 3000 });
    let top = 600;
    Object.defineProperty(page, 'scrollTop', { configurable: true, get: () => top });
    const added = vi.spyOn(window, 'addEventListener'), removed = vi.spyOn(window, 'removeEventListener');
    const stop = startElastic();
    expect(added.mock.calls.some(([t]) => t === 'touchmove')).toBe(false); // the middle of a page: never waited for
    top = 0;
    document.dispatchEvent(new Event('scroll'));
    expect(added.mock.calls.some(([t, , o]) => t === 'touchmove' && (o as AddEventListenerOptions).passive === false)).toBe(true);
    top = 400;
    document.dispatchEvent(new Event('scroll'));
    expect(removed.mock.calls.some(([t]) => t === 'touchmove')).toBe(true);
    stop();
  });

  describe('a fling into the top of the page', () => {
    let top = 0, blocks: HTMLElement[];
    const scrollTo = (y: number) => { now += 16; top = y; document.dispatchEvent(new Event('scroll')); };
    beforeEach(() => {
      document.body.innerHTML = '<main id="main"><div class="b"></div><div class="b"></div></main>';
      const page = document.scrollingElement as HTMLElement;
      Object.defineProperty(page, 'scrollHeight', { configurable: true, value: 3000 });
      Object.defineProperty(page, 'scrollTop', { configurable: true, get: () => top });
      blocks = [...document.querySelectorAll<HTMLElement>('.b')];
      blocks.forEach((b, i) => { b.getBoundingClientRect = () => ({ top: 20 + i * 300, bottom: 300 + i * 300, left: 0, right: 390, width: 390, height: 280, x: 0, y: 20 + i * 300, toJSON() {} }) as DOMRect; });
    });
    const main = () => document.getElementById('main')!;

    it('bumps the blocks there when it coasts into it after the finger lifted', () => {
      const stop = startElastic();
      top = 400;
      touch('touchstart', main(), 300); now += 40; touch('touchend', main(), 300);
      for (const y of [300, 200, 100, 20, 0]) scrollTo(y);
      expect(blocks[0]!.style.translate).toMatch(/^0 [1-9]/);
      expect(blocks[0]!.style.willChange).toBe('translate, scale');
      stop();
    });

    it('bumps them too when a quick drag reaches it just as the finger lifts', () => {
      const stop = startElastic();
      top = 300;
      touch('touchstart', main(), 200);
      for (const y of [220, 140, 60, 0]) scrollTo(y);
      touch('touchend', main(), 400);
      expect(blocks[0]!.style.translate).toMatch(/^0 [1-9]/);
      stop();
    });

    it('does nothing for a slow scroll that reaches it, or a finger that rests there before it lifts', () => {
      const stop = startElastic();
      top = 40;
      touch('touchstart', main(), 300); now += 40; touch('touchend', main(), 300);
      for (const y of [36, 32, 28, 24, 20, 16, 12, 8, 4, 0]) { now += 100; scrollTo(y); }
      expect(blocks.every((b) => !b.style.translate)).toBe(true);
      top = 300;
      touch('touchstart', main(), 200);
      for (const y of [200, 100, 0]) scrollTo(y);
      now += 500;
      touch('touchend', main(), 400);
      expect(blocks.every((b) => !b.style.translate)).toBe(true);
      stop();
    });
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
