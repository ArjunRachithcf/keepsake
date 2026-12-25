// A page before an account (.ks-auth) moves as it opens: its orbs grow in and drift, its words rise into place. None of
// it may play under reduced motion (the system's setting or data-motion="reduce" on <html>), none of it may move the
// layout, and its movements stay on its page (the app's own orbs move in app-motion.test.ts).
import { describe, expect, it } from 'vitest';
import { animated, keyframes, names, selectors } from './css-rules';

describe('motion on a page before an account', () => {
  const auth = animated.filter((r) => r.sel.includes('.ks-auth'));

  it('has orbs and words that move', () => {
    expect(auth.some((r) => r.sel.includes('.has-orbs::before'))).toBe(true);
    expect(auth.some((r) => r.sel.includes('.has-orbs::after'))).toBe(true);
    expect(auth.some((r) => r.sel.includes('.ks-auth-intro'))).toBe(true);
    expect(auth.some((r) => r.sel.includes('.ks-auth-card'))).toBe(true);
  });

  it('plays none of it under reduced motion, the system setting or data-motion="reduce"', () => {
    for (const r of auth) {
      expect(r.at.some((a) => /prefers-reduced-motion:\s*no-preference/.test(a)), r.sel).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(':root:not([data-motion="reduce"])'), s).toBe(true);
    }
  });

  it('moves only transform, scale, translate and opacity, never the layout', () => {
    const used = [...new Set(auth.flatMap((r) => names(r.body)))];
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) {
      const frames = keyframes(name);
      expect(frames, name).toHaveLength(1);
      const props = [...frames[0]!.body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!);
      expect(props.length, name).toBeGreaterThan(0);
      for (const p of props) expect(['transform', 'scale', 'translate', 'opacity'], `${name}: ${p}`).toContain(p);
    }
  });

  it('keeps its movements on its page', () => {
    for (const r of animated.filter((r) => /ks-auth-(orb|rise|fade)/.test(r.body))) for (const s of selectors(r.sel)) expect(s).toContain('.ks-auth');
  });
});
