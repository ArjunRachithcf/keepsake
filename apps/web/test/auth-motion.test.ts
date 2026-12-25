// A page before an account (.ks-auth) moves as it opens: its orbs grow in and drift, its words rise into place. None of
// it may play under reduced motion (the system's setting or data-motion="reduce" on <html>), none of it may move the
// layout, and the orbs of cards, blocks and the draw stay still.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../src/keepsake.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Rule { at: string[]; sel: string; body: string }
/** Every rule with the at-rules it sits in, innermost last. */
function rules(src: string): Rule[] {
  const out: Rule[] = [];
  const walk = (text: string, at: string[]) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const head = text.slice(i, open).replace(/^[\s;]+/, '').trim();
      let depth = 1, j = open + 1;
      while (depth && j < text.length) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const inner = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(inner, [...at, head]);
      else out.push({ at, sel: head, body: inner });
      i = j;
    }
  };
  walk(src, []);
  return out;
}

const all = rules(css);
const animated = all.filter((r) => !r.sel.startsWith('@') && /(^|;)\s*animation(-name)?\s*:/.test(r.body));
const keyframes = (name: string) => all.filter((r) => r.sel === `@keyframes ${name}`);
/** The selectors of a list, split at its own commas (not those inside :is() or :not()). */
const selectors = (sel: string) => {
  const out: string[] = [];
  let depth = 0, from = 0;
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] === '(') depth++; else if (sel[i] === ')') depth--;
    else if (sel[i] === ',' && !depth) { out.push(sel.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, sel.slice(from).trim()];
};
const names = (body: string) => [...body.matchAll(/(?:^|;)\s*animation\s*:([^;]+)/g)].flatMap((m) => m[1]!.split(',').map((a) => a.trim().split(/\s+/)[0]!));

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

  it('leaves the orbs of cards, blocks and the draw still', () => {
    const orbs = animated.flatMap((r) => selectors(r.sel)).filter((s) => s.includes('.has-orbs'));
    expect(orbs.length).toBeGreaterThan(0);
    for (const s of orbs) expect(s).toContain('.ks-auth.has-orbs');
    // and the page's own movements stay on the page
    for (const r of animated.filter((r) => /ks-auth-(orb|rise|fade)/.test(r.body))) for (const s of selectors(r.sel)) expect(s).toContain('.ks-auth');
  });
});
