// @vitest-environment happy-dom
// Inside the app: the orbs of blocks, heroes and the draw settle in and drift, a page's title rises as the page comes,
// and a tab under a mouse lifts and leans toward it. None of it may play under reduced motion (the system's setting or
// data-motion="reduce" on <html>), none of it may move the layout, a page's entrance plays once (how it came is fixed for
// as long as it is there), and the tilt does nothing for a finger or under reduced motion.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawStage } from '../src/hold';
import { useRouter } from '../src/router';
import { TILT, tiltOf, useTilt } from '../src/tilt';
import { all, animated, keyframes, moves, names, selectors } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PREFIX = ':root:not([data-motion="reduce"])';
const calm = (r: { at: string[] }) => r.at.some((a) => /prefers-reduced-motion:\s*no-preference/.test(a));
const app = animated.filter((r) => names(r.body).some((n) => /^ks-(orb|title)-/.test(n)));
/** Every rule that sets any part of an animation on the app's page. */
const onPage = all.filter((r) => /#main/.test(r.sel) && /(^|;)\s*animation[a-z-]*\s*:/.test(r.body) && !r.sel.includes('.ks-auth'));
const ms = (v: string) => (v.endsWith('ms') ? parseFloat(v) : v.endsWith('s') ? parseFloat(v) * 1000 : NaN);

describe('motion inside the app, in the stylesheet', () => {
  it('has orbs that come in and drift, and titles that rise', () => {
    const sels = app.flatMap((r) => selectors(r.sel));
    expect(sels).toContain(`${PREFIX} #main .has-orbs::before`);
    expect(sels).toContain(`${PREFIX} #main .has-orbs::after`);
    expect(app.some((r) => names(r.body).includes('ks-title-rise'))).toBe(true);
  });

  it('plays none of it under reduced motion, the system setting or data-motion="reduce"', () => {
    expect(app.length).toBeGreaterThan(5);
    expect(onPage.length).toBeGreaterThan(app.length);
    for (const r of [...app, ...onPage]) {
      expect(calm(r), r.sel).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(PREFIX), s).toBe(true);
    }
  });

  it('moves only transform, scale, translate and opacity, entrances by their first frame only', () => {
    const used = [...new Set(app.flatMap((r) => names(r.body)))];
    expect(used.sort()).toEqual(['ks-orb-a', 'ks-orb-b', 'ks-orb-in', 'ks-title-rise']);
    for (const name of used) {
      expect(keyframes(name), name).toHaveLength(1);
      for (const p of moves(name)) expect(['transform', 'scale', 'translate', 'opacity'], `${name}: ${p}`).toContain(p);
    }
    for (const name of ['ks-orb-in', 'ks-title-rise']) expect(keyframes(name)[0]!.body.trim(), name).toMatch(/^from\s*\{[^}]*\}$/);
  });

  it('drifts slowly, a few pixels at most, each card on its own period', () => {
    for (const name of ['ks-orb-a', 'ks-orb-b']) {
      for (const [, x, y] of keyframes(name)[0]!.body.matchAll(/translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/g)) {
        expect(Math.abs(Number(x)), name).toBeLessThanOrEqual(12);
        expect(Math.abs(Number(y)), name).toBeLessThanOrEqual(12);
      }
    }
    const periods = new Set<number>();
    for (const r of onPage.filter((r) => r.sel.includes('.has-orbs'))) {
      const shorthand = [...r.body.matchAll(/(?:^|;)\s*animation\s*:([^;]+)/g)].flatMap((m) => m[1]!.split(',')).filter((a) => /ks-orb-[ab]/.test(a)).map((a) => ms(a.trim().split(/\s+/)[1]!));
      const longhand = [...r.body.matchAll(/(?:^|;)\s*animation-duration\s*:([^;]+)/g)].map((m) => ms(m[1]!.split(',')[1]!.trim()));
      for (const p of [...shorthand, ...longhand]) { expect(p).toBeGreaterThanOrEqual(18000); expect(p).toBeLessThanOrEqual(30000); periods.add(p); }
    }
    expect(periods.size).toBeGreaterThanOrEqual(5);
  });

  it('keeps the orbs that came with the page when it comes back or folds, and its titles still but on the first page or a new tab', () => {
    const settled = all.filter((r) => /animation-name\s*:\s*none,/.test(r.body)).flatMap((r) => selectors(r.sel));
    expect(settled.some((s) => s.includes('[data-arrive="pop"]') && s.includes('[data-arrive="fold"]') && s.endsWith('::before'))).toBe(true);
    expect(settled.some((s) => s.includes('[data-arrive="pop"]') && s.includes('[data-arrive="fold"]') && s.endsWith('::after'))).toBe(true);
    const titles = app.filter((r) => names(r.body).includes('ks-title-rise')).flatMap((r) => selectors(r.sel));
    for (const s of titles) expect(s, s).toContain('#main:is([data-arrive="first"], [data-arrive="fade"]) > ');
    // section titles stay: they sit among rows that glide by themselves
    for (const s of titles) expect(s).not.toMatch(/group-head|sec-head|ks-section/);
  });

  it('never touches the orbs of a page before an account (that page is #main itself)', () => {
    for (const s of app.flatMap((r) => selectors(r.sel)).filter((s) => s.includes('.has-orbs'))) expect(s).toMatch(/#main(:is\([^)]*\))? \.has-orbs/);
  });

  it('lifts and leans a tab only where a fine pointer hovers, with motion; keyboard focus lifts it without the lean', () => {
    const tabs = all.filter((r) => r.sel.includes('.ks-tabbar a') && /transform\s*:/.test(r.body) && r.at.some((a) => a.includes('hover: hover')));
    expect(tabs.length).toBeGreaterThan(0);
    for (const r of tabs) {
      expect(r.at.some((a) => /\(hover: hover\) and \(pointer: fine\)/.test(a)), r.sel).toBe(true);
      expect(calm(r), r.sel).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(PREFIX), s).toBe(true);
    }
    const lean = tabs.filter((r) => r.body.includes('var(--tilt-'));
    expect(lean.length).toBe(1);
    expect(selectors(lean[0]!.sel)).toEqual([`${PREFIX} .ks-tabbar a:hover > .ks-tab-face`]);
    expect(tabs.some((r) => r.sel.includes(':focus-visible') && !r.body.includes('--tilt'))).toBe(true);
    // the plain highlight stands without motion
    expect(all.some((r) => r.sel.includes('.ks-tabbar a') && r.sel.includes(':hover') && !calm(r) && /--tab-fill/.test(r.body))).toBe(true);
  });

  it('moves only the face of a tab, never the link the pointer hits (it would flicker in and out of :hover)', () => {
    const onTab = all.filter((r) => selectors(r.sel).some((s) => /\.ks-tabbar a(:[a-z-]+|\[[^\]]*\]|:is\([^)]*\)|:not\([^)]*\))*$/.test(s)));
    expect(onTab.length).toBeGreaterThan(3);
    for (const r of onTab.filter((r) => r.at.some((a) => a.includes('hover: hover')))) {
      for (const [, v] of r.body.matchAll(/(?:^|;)\s*(?:transform|translate|rotate|scale)\s*:([^;]+)/g)) expect(v!.trim(), r.sel).toBe('none');
    }
    // the face paints the fill and the shadow the link asks for, so nothing is painted twice
    expect(all.some((r) => r.sel === '.ks-tab-face' && /background:\s*var\(--tab-fill/.test(r.body) && /box-shadow:\s*var\(--tab-shadow/.test(r.body))).toBe(true);
    for (const r of onTab) expect(r.body, r.sel).not.toMatch(/(?:^|;)\s*(background|box-shadow)\s*:/);
  });
});

describe('the draw', () => {
  it('keeps orbs only while it is closed, so its opening and its reveal are its own', () => {
    expect(renderToStaticMarkup(h(DrawStage, { open: false, sealed: true, revealing: false }, 'x'))).toContain('has-orbs');
    expect(renderToStaticMarkup(h(DrawStage, { open: true, sealed: false, revealing: true }, 'x'))).not.toContain('has-orbs');
  });
});

let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; delete document.documentElement.dataset.motion; vi.unstubAllGlobals(); });
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('how a page came', () => {
  it('is on the page itself: App puts data-arrive on <main id="main">', () => {
    const app = readFileSync(join(import.meta.dirname, '../src/App.tsx'), 'utf8');
    const main = app.match(/<main id="main"[^>]*>/g) ?? [];
    expect(main.length).toBe(1);
    expect(main[0]).toContain('data-arrive={arrival}');
    expect(app).toMatch(/const \{[^}]*\barrival\b[^}]*\} = useRouter\(\)/);
  });

  it('is first, then a fade between tabs, a push deeper and a pop back; the same page again keeps it', async () => {
    history.replaceState(null, '', '/');
    let seen: ReturnType<typeof useRouter> | null = null;
    function Probe() { seen = useRouter(); return null; }
    act(() => root.render(h(Probe)));
    expect(seen!.arrival).toBe('first');
    act(() => seen!.go('/family'));
    expect([seen!.path, seen!.arrival]).toEqual(['/family', 'fade']);
    act(() => seen!.go('/household'));
    expect(seen!.arrival).toBe('push');
    act(() => seen!.go('/household'));
    expect(seen!.arrival).toBe('push');
    act(() => seen!.go('/family'));
    expect(seen!.arrival).toBe('pop');
  });
});

describe('a tab leaning toward the mouse', () => {
  it('turns at most TILT degrees, the side under the pointer forward', () => {
    const box = { left: 100, top: 10, width: 200, height: 40 };
    expect(tiltOf(box, 200, 30)).toEqual([0, 0]);
    expect(tiltOf(box, 300, 50)).toEqual([-TILT, TILT]);
    expect(tiltOf(box, 100, 10)).toEqual([TILT, -TILT]);
    expect(tiltOf(box, 900, -90)).toEqual([-TILT, -TILT]);
    expect(tiltOf({ left: 0, top: 0, width: 0, height: 0 }, 5, 5)).toEqual([0, 0]);
  });

  const media = (fine: boolean, reduced: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduced-motion') ? reduced : q.includes('pointer: fine') ? fine : false,
    media: q, addEventListener() {}, removeEventListener() {},
  }));
  function Bar() {
    const ref = useTilt<HTMLElement>('a', 'span');
    return h('nav', { ref }, h('a', { href: '/a', id: 'a' }, h('span', { id: 'a-face' }, 'A')), h('a', { href: '/b', id: 'b' }, h('span', { id: 'b-face' }, 'B')));
  }
  const tab = (id: string) => {
    const el = document.getElementById(id)!;
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 40, right: 100, bottom: 40, x: 0, y: 0, toJSON() {} });
    // the face may be turned already: its box is never what the turn is measured on
    document.getElementById(`${id}-face`)!.getBoundingClientRect = () => ({ left: 40, top: 30, width: 10, height: 10, right: 50, bottom: 40, x: 40, y: 30, toJSON() {} });
    return el;
  };
  const face = (id: string) => document.getElementById(`${id}-face`)!;
  const point = (el: Element, type: string, x: number, y: number, pointerType = 'mouse') =>
    act(() => { el.dispatchEvent(new PointerEvent(type, { bubbles: type !== 'pointerleave', clientX: x, clientY: y, pointerType })); });
  const tilt = (el: HTMLElement) => [el.style.getPropertyValue('--tilt-x'), el.style.getPropertyValue('--tilt-y')];

  it('sets the tilt on the tab under the mouse once a frame, moves it to the next tab, and clears it on leaving', async () => {
    media(true, false);
    act(() => root.render(h(Bar)));
    const [a, b] = [tab('a'), tab('b')];
    point(face('a'), 'pointermove', 100, 40);
    point(face('a'), 'pointermove', 100, 40);
    expect(tilt(face('a'))).toEqual(['', '']);
    await wait(40);
    expect(tilt(face('a'))).toEqual([`${-TILT}deg`, `${TILT}deg`]);
    expect(tilt(a)).toEqual(['', '']);
    point(b, 'pointermove', 0, 0);
    expect(tilt(face('a'))).toEqual(['', '']);
    await wait(40);
    expect(tilt(face('b'))).toEqual([`${TILT}deg`, `${-TILT}deg`]);
    point(document.querySelector('nav')!, 'pointerleave', 0, 0);
    expect(tilt(face('b'))).toEqual(['', '']);
  });

  it('does nothing for a finger, on a screen without a fine pointer, or under reduced motion', async () => {
    for (const [fine, reduced, attr, type] of [[true, false, false, 'touch'], [false, false, false, 'mouse'], [true, true, false, 'mouse'], [true, false, true, 'mouse']] as const) {
      media(fine, reduced);
      if (attr) document.documentElement.dataset.motion = 'reduce'; else delete document.documentElement.dataset.motion;
      act(() => root.render(h(Bar, { key: `${fine}${reduced}${attr}${type}` })));
      tab('a');
      point(face('a'), 'pointermove', 100, 40, type);
      await wait(40);
      expect(tilt(face('a')), `${fine} ${reduced} ${attr} ${type}`).toEqual(['', '']);
    }
  });
});
