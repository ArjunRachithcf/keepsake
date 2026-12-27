// @vitest-environment happy-dom
// The orbs' gentle physics (orbs.ts): balls collide with the big circle, the card's edges and each other, a spring pulls
// each home, the energy stays bounded, nothing tunnels, and with the wander taken away everything settles home. The
// stylesheet only lets orbs.ts move them where motion is welcome.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driftOf, energy, gapTo, IDLE, makeWorld, startOrbs, step, STEP, swayOf, TUNING, type World } from '../src/orbs';
import { all, selectors } from './css-rules';

const run = (w: World, seconds: number, drive = 1, each?: (w: World) => void) => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) { step(w, drive); each?.(w); }
};
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** The phone's Christmas hero: the big circle, the small orb hanging over the right edge, and its smaller company. */
const hero = (seed = 1) => makeWorld(390, 282, { x: 372, y: 36, r: 110 }, [{ x: 370, y: 174, r: 46 }, { x: 361, y: 101, r: 17 }], seed);
/** A block on Wishes (phone): the small orb's home hangs past the right and bottom edges and touches the big circle. */
const block = (seed = 1) => makeWorld(390, 177, { x: 372, y: 36, r: 110 }, [{ x: 370, y: 174, r: 46 }], seed, [{ x: 20, y: 24, w: 290, h: 30 }, { x: 20, y: 62, w: 270, h: 22 }]);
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
          expect(dist(b, { x: b.hx, y: b.hy })).toBeLessThanOrEqual(b.amp * TUNING.room + 1e-6);
          moved = Math.max(moved, dist(b, { x: b.hx, y: b.hy }));
        }
      });
      expect(moved).toBeGreaterThan(4);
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

  it('keeps an overlap the design draws (a ball half over the circle): it sways into it only by its slack, then bounces', () => {
    const w = welcome();
    const rest = dist(w.balls[0]!, w.circle!);
    expect(rest).toBeLessThan(42 + 150);
    const slack = TUNING.slack * w.balls[0]!.amp + w.circle!.amp;
    let deepest = Infinity;
    run(w, 120, 1, (w) => { const d = dist(w.balls[0]!, w.circle!); deepest = Math.min(deepest, d); expect(d).toBeGreaterThanOrEqual(rest - slack - 1e-6); });
    expect(deepest).toBeLessThan(rest); // it does meet it now and then
  });

  it('keeps a ball inside the card, or no further out than a little past where its home hangs over the edge', () => {
    const w = hero();
    w.balls[1]!.vx = TUNING.vmax; w.balls[1]!.vy = -TUNING.vmax;
    run(w, 60, 1, (w) => {
      for (const b of w.balls) {
        const s = TUNING.slack * b.amp + 1e-6;
        expect(b.x).toBeLessThanOrEqual(Math.max(390 - b.r, b.hx + s));
        expect(b.x).toBeGreaterThanOrEqual(Math.min(b.r, b.hx - s));
        expect(b.y).toBeLessThanOrEqual(Math.max(282 - b.r, b.hy + s));
        expect(b.y).toBeGreaterThanOrEqual(Math.min(b.r, b.hy - s));
      }
    });
  });

  it('bounces now and then instead of pressing: a ball boxed in on three sides is against something under a fifth of the time', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const w = block(seed), b = w.balls[0]!, c = w.circle!, box = w.box[0]!;
      let frames = 0, against = 0, touches = 0, was = false;
      run(w, 5);
      run(w, 120, 1, () => {
        frames++;
        const now = dist(b, c) < w.withCircle[0]! + 0.3 || b.x > box.maxX - 0.3 || b.y > box.maxY - 0.3 || b.x < box.minX + 0.3 || b.y < box.minY + 0.3;
        if (now) against++;
        if (now && !was) touches++;
        was = now;
      });
      expect(against / frames, `seed ${seed}`).toBeLessThan(0.2);
      expect(touches, `seed ${seed}`).toBeGreaterThanOrEqual(4); // at least one touch every 30 s
      // and it never presses along an edge: nowhere near the 54 px slides it once made, for its sway of 18
      expect(Math.abs(b.x - b.hx)).toBeLessThanOrEqual(b.amp * TUNING.room);
    }
  });

  it('never crosses the words: a ball comes no closer to a line of text than it rests', () => {
    // a ball resting just below a title, swaying toward it
    const w = makeWorld(390, 300, null, [{ x: 200, y: 110, r: 30 }], 3, [{ x: 40, y: 40, w: 300, h: 34 }]);
    const rest = gapTo({ x: 200, y: 110, r: 30 }, w.walls[0]!)!;
    expect(rest).toBeGreaterThan(0);
    let nearest = Infinity;
    run(w, 120, 1, (w) => { const g = gapTo(w.balls[0]!, w.walls[0]!)!; nearest = Math.min(nearest, g); expect(g).toBeGreaterThanOrEqual(-1e-6); });
    expect(nearest).toBeLessThan(1); // it does reach the line, and stops there
    // one already over a line at rest goes no deeper
    const v = makeWorld(390, 300, null, [{ x: 200, y: 90, r: 30 }], 4, [{ x: 40, y: 40, w: 300, h: 34 }]);
    const over = gapTo({ x: 200, y: 90, r: 30 }, v.walls[0]!)!;
    expect(over).toBeLessThan(0);
    run(v, 120, 1, (v) => expect(gapTo(v.balls[0]!, v.walls[0]!)!).toBeGreaterThanOrEqual(over - 1e-6));
  });

  it('strays from home no more than its sway in open space, give or take the spring', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const w = makeWorld(1000, 1000, null, [{ x: 500, y: 500, r: 46 }], seed);
      let most = 0;
      run(w, 120, 1, (w) => { most = Math.max(most, dist(w.balls[0]!, { x: 500, y: 500 })); });
      expect(most).toBeLessThanOrEqual(w.balls[0]!.amp * 1.3);
      expect(w.balls[0]!.amp).toBeLessThanOrEqual(18);
    }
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
  // the wide welcome page, as the stylesheet places its orbs from 901 px: each disc in page px for a given width (the
  // big circle and the cluster are placed from the top right, so only the width moves them)
  const wideRule = (sel: string) => {
    const r = all.filter((x) => x.sel === sel && x.at.some((a) => /min-width:\s*901px/.test(a)) && /(?:^|;|\s)top:/.test(x.body)).pop()!;
    const n = (p: string) => parseFloat(new RegExp(`(?:^|;|\\s)${p}:\\s*(-?[\\d.]+)px`).exec(r.body)![1]!);
    expect(r.body, sel).not.toMatch(/bottom:\s*\d/);
    return { size: n('width'), right: n('right'), top: n('top') };
  };
  const wide = (W: number) => {
    const disc = (d: { size: number; right: number; top: number }) => ({ x: W - d.right - d.size / 2, y: d.top + d.size / 2, r: d.size / 2 });
    return {
      circle: disc(wideRule('.ks-auth.has-orbs::before')),
      orb: disc(wideRule('.ks-auth.has-orbs::after')),
      b1: disc(wideRule('.ks-auth > .ks-ball')),
      b2: disc(wideRule('.ks-auth > .ks-ball + .ks-ball')),
    };
  };
  it('rests the welcome page\'s balls on a wide screen close enough to the small orb that they meet it now and then', () => {
    const W = 1440, H = 900;
    const { circle, orb, b1, b2 } = wide(W);
    for (const b of [b1, b2]) {
      const gap = dist(b, orb) - b.r - orb.r;
      expect(gap).toBeGreaterThan(0); // clear of it at rest
      expect(gap).toBeLessThan(18); // and within a sway of it
    }
    let touches = 0;
    for (const seed of [1, 2, 3, 4]) {
      const w = makeWorld(W, H, circle, [orb, b1, b2], seed);
      const was = [false, false];
      run(w, 120, 1, (w) => [1, 2].forEach((j, k) => {
        const now = dist(w.balls[0]!, w.balls[j]!) < w.pair[0]![j]! + 0.3;
        if (now && !was[k]) touches++;
        was[k] = now;
      }));
    }
    expect(touches / 4 / 4).toBeGreaterThanOrEqual(2); // two touches or more every 30 s, on average
  });
  it('keeps the wide welcome\'s card, tall with its three doors, from rising into the cluster: its words start below 252 px (slice 1.11)', () => {
    // where the split starts: the page's top padding, the bar, the inner gap and the split's own padding (keepsake.css)
    const px = (sel: string, prop: string, at?: RegExp) => {
      const r = all.filter((x) => x.sel === sel && (at ? x.at.some((a) => at.test(a)) : !x.at.length) && new RegExp(`(?:^|;|\\s)${prop}:`).test(x.body)).pop()!;
      return parseFloat(new RegExp(`(?:^|;|\\s)${prop}:\\s*(?:calc\\()?(-?[\\d.]+)px`).exec(r.body)![1]!);
    };
    const top = px('.ks-auth', 'padding') + px('.ks-auth-bar', 'min-height') + px('.ks-auth-inner', 'gap') + px('.ks-auth-split', 'padding-top');
    const card = all.filter((x) => x.sel === '.ks-auth .ks-auth-card.ks-welcome' && x.at.some((a) => /min-width:\s*901px/.test(a))).pop()!;
    expect(card.body).toMatch(/align-self:\s*start/);
    const pad = px('.ks-auth-card', 'padding');
    expect(top + px('.ks-auth .ks-auth-card.ks-welcome', 'margin-top', /min-width:\s*901px/) + pad).toBeGreaterThanOrEqual(252 + 26);
  });

  it('rests the wide welcome page\'s cluster against the big circle, as on a phone, so its balls bounce off it there too', () => {
    for (const W of [901, 1024, 1280, 1440, 1920]) {
      const { circle, orb, b1, b2 } = wide(W);
      const w = makeWorld(W, 900, circle, [orb, b1, b2], 6);
      const gapOf = (b: { x: number; y: number; r: number }) => dist(b, circle) - b.r - circle.r;
      // the small orb half over the circle's edge (its centre on it, give or take a sway), as on a phone
      expect(Math.abs(dist(orb, circle) - circle.r), `${W}`).toBeLessThan(swayOf(orb.r));
      // the two balls rest just off its edge, closer than a sway and the circle's drift, not across the page
      for (const b of [b1, b2]) {
        expect(gapOf(b), `${W}`).toBeGreaterThan(0);
        expect(gapOf(b), `${W}`).toBeLessThan(swayOf(b.r) + w.circle!.amp);
      }
      // and they bounce off it when they touch it, give or take 3 px: not after sinking into it
      [1, 2].forEach((i) => {
        const b = w.balls[i]!;
        expect(w.withCircle[i]! - b.r - circle.r, `${W} ${i}`).toBeGreaterThan(-3);
        expect(w.withCircle[i]! - b.r - circle.r, `${W} ${i}`).toBeLessThanOrEqual(0);
      });
      // clear of the logo (left of W - 595 above 232 px) and the headline and the card (from 252 px down)
      for (const b of [orb, b1, b2]) {
        expect(b.y + b.r + TUNING.room * swayOf(b.r), `${W}`).toBeLessThan(252 + 26);
        expect(b.x - b.r, `${W}`).toBeGreaterThan(306 + 4);
      }
    }
    // on the page (seed 6, the welcome page's), the circle's swing brings it up against both balls, which bounce off
    // it, within 15 s for the small one; and on any seed both balls bounce off it every half minute or so
    const { circle, orb, b1, b2 } = wide(1440);
    for (const seed of [6, 1, 2, 3]) {
      const w = makeWorld(1440, 900, circle, [orb, b1, b2], seed);
      const hits = [0, 0, 0], first = [-1, -1, -1], was = [false, false, false];
      run(w, 120, 1, (w) => w.balls.forEach((b, i) => {
        const d = dist(b, w.circle!);
        const now = w.withCircle[i]! > 0 && d <= w.withCircle[i]! + 0.01;
        if (now && !was[i]) { hits[i]!++; if (first[i]! < 0) first[i] = w.t; }
        was[i] = now;
      }));
      if (seed === 6) { expect(first[2]).toBeGreaterThan(0); expect(first[2]).toBeLessThan(15); }
      expect(hits[1]! + hits[2]!, `${seed}`).toBeGreaterThanOrEqual(8);
      expect(Math.min(hits[1]!, hits[2]!), `${seed}`).toBeGreaterThanOrEqual(3);
    }
  });
  it('counts all of a phone circle\'s drift in the slack, and only TUNING.drift of a bigger one', () => {
    const ball = { x: 0, y: 0, r: 13 };
    for (const r of [110, 150, 310]) {
      const c = { x: r + 13 + 2, y: 0, r }; // the ball 2 px off its edge
      const w = makeWorld(800, 800, c, [ball], 1);
      const slack = dist(ball, c) - w.withCircle[0]!;
      expect(slack).toBeCloseTo(TUNING.slack * swayOf(13) + Math.min(driftOf(r), TUNING.drift), 6);
      if (r <= 150) expect(Math.min(driftOf(r), TUNING.drift)).toBe(driftOf(r));
    }
  });
});

describe('the orbs in the page', () => {
  // a fake frame clock, observers that report every card on screen, and a card with one ball
  let frames: Map<number, FrameRequestCallback>, nextId: number, now: number;
  const flush = (ms = 16) => { now += ms; const f = [...frames.values()]; frames.clear(); for (const cb of f) cb(now); };
  const media = (reduced: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') ? reduced : false, media: q, addEventListener() {}, removeEventListener() {} }));
  beforeEach(() => {
    frames = new Map(); nextId = 1; now = 1000;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { const id = nextId++; frames.set(id, cb); return id; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('IntersectionObserver', class { constructor(private cb: IntersectionObserverCallback) {} observe(el: Element) { this.cb([{ target: el, isIntersecting: true } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); } unobserve() {} disconnect() {} });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="main" class="ks-auth has-orbs" style="width:390px;height:844px;position:relative"><span class="ks-ball" style="position:absolute;width:40px;height:40px;left:200px;top:200px"></span></main>';
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete document.documentElement.dataset.motion; delete document.documentElement.dataset.textSize; document.body.innerHTML = ''; });
  const ball = () => document.querySelector<HTMLElement>('.ks-ball')!;
  const settle = async () => { await new Promise((r) => setTimeout(r, 0)); };

  it('moves the balls where motion is welcome', () => {
    media(false);
    const stop = startOrbs();
    for (let i = 0; i < 200; i++) flush();
    expect(ball().style.getPropertyValue('--orb-off')).toMatch(/px/);
    expect(frames.size).toBe(1);
    stop();
    expect(frames.size).toBe(0);
    expect(ball().style.getPropertyValue('--orb-off')).toBe('');
  });

  it('asks for no frame at all and sets no offset under reduced motion, the system\'s or data-motion="reduce"', () => {
    for (const [sys, attr] of [[true, false], [false, true]] as const) {
      media(sys);
      if (attr) document.documentElement.dataset.motion = 'reduce';
      const stop = startOrbs();
      expect(frames.size, `${sys} ${attr}`).toBe(0);
      flush();
      expect(ball().style.getPropertyValue('--orb-off')).toBe('');
      expect(document.querySelector('#main')!.hasAttribute('data-orbs')).toBe(false);
      stop();
      delete document.documentElement.dataset.motion;
    }
  });

  it('stops at once and clears every offset when data-motion="reduce" is set while moving', async () => {
    media(false);
    const stop = startOrbs();
    for (let i = 0; i < 200; i++) flush();
    expect(ball().style.getPropertyValue('--orb-off')).toMatch(/px/);
    document.documentElement.dataset.motion = 'reduce';
    await settle();
    expect(frames.size).toBe(0);
    expect(ball().style.getPropertyValue('--orb-off')).toBe('');
    stop();
  });

  it('measures every card again when the text size changes, so a ball the larger text hides moves no more (slice 0.7b)', async () => {
    media(false);
    const stop = startOrbs();
    for (let i = 0; i < 200; i++) flush();
    expect(ball().style.getPropertyValue('--orb-off')).toMatch(/px/);
    // what :root[data-text-size] .has-orbs > .ks-ball does in the stylesheet
    ball().style.display = 'none';
    document.documentElement.dataset.textSize = 'larger';
    await settle();
    expect(ball().style.getPropertyValue('--orb-off')).toBe('');
    for (let i = 0; i < 200; i++) flush();
    expect(ball().style.getPropertyValue('--orb-off')).toBe('');
    // back to Default: the ball is there again and moves
    ball().style.display = '';
    delete document.documentElement.dataset.textSize;
    await settle();
    for (let i = 0; i < 200; i++) flush();
    expect(ball().style.getPropertyValue('--orb-off')).toMatch(/px/);
    stop();
  });

  it('does not start where the person asked to save data', () => {
    media(false);
    vi.stubGlobal('navigator', { ...navigator, connection: { saveData: true } });
    const stop = startOrbs();
    expect(frames.size).toBe(0);
    stop();
  });

  it('left alone, settles home and stops asking for frames; the next touch brings it back', () => {
    media(false);
    const stop = startOrbs();
    for (let i = 0; i < 200; i++) flush();
    // two minutes and more without a pointer, a key or a scroll, frame by frame
    let n = 0;
    while (frames.size && n < (IDLE + 60_000) / 16) { flush(); n++; }
    expect(frames.size).toBe(0);
    expect(ball().style.getPropertyValue('--orb-off')).toBe('0px 0px');
    dispatchEvent(new Event('pointerdown'));
    expect(frames.size).toBe(1);
    stop();
  });
});
