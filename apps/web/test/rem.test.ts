// Text sizes in rem (slice 0.7a, ADR 0015): no px font size takes effect in the CSS the build ships, so the reader's
// text size applies everywhere. The vendored kit stays as Homeward has it, so its px sizes are still in the bundle;
// each one must be overridden by a later rule for the same selector, in the same at-rules, with a size that is not in
// px. Keepsake's own CSS has no px font size at all, besides the width in a fit-to-the-screen formula (`calc()` with
// vw inside a min() or clamp() capped in rem: the words fit the screen's width whatever the text size). Line heights are
// unitless. text-size-adjust stays the kit's 100% until a real Android phone says otherwise (ADR 0015).
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build, type Rollup } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { Large } from '../src/blocks';
import { css as own, rules, selectors, type Rule } from './css-rules';

const root = new URL('..', import.meta.url).pathname;
let shipped = '';
beforeAll(async () => {
  const out = (await build({ root, logLevel: 'silent', build: { write: false } })) as Rollup.RollupOutput | Rollup.RollupOutput[];
  shipped = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output)
    .flatMap((f) => (f.type === 'asset' && f.fileName.endsWith('.css') ? [String(f.source)] : [])).join('\n');
}, 120_000);

/** A min() or clamp() value's own arguments, split at its top-level commas; none for anything else. */
const capArgs = (value: string) => {
  const m = /^(min|clamp)\((.*)\)$/.exec(value.trim());
  if (!m) return [];
  const out: string[] = [];
  let depth = 0, from = 0;
  const body = m[2]!;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '(') depth++; else if (body[i] === ')') depth--;
    else if (body[i] === ',' && !depth) { out.push(body.slice(from, i).trim()); from = i + 1; }
  }
  return [...out, body.slice(from).trim()];
};
/** A value's px. The px inside a calc() that also holds vw are a width (a fit to the screen's width), left out only
 *  when the whole value is a min() or clamp() capped in rem (or by a custom property, as a Large's rem cap is), so the
 *  size still follows the reader's text size; `calc(14px + 0.1vw)` on its own is a px size. */
const px = (value: string) => {
  let v = value, m: RegExpExecArray | null;
  if (capArgs(value).some((a) => /^[\d.]+rem$|^var\(--[\w-]+\)$/.test(a))) {
    const fit = /calc\(/g;
    while ((m = fit.exec(v))) {
      let depth = 0, j = m.index + 4;
      for (; j < v.length; j++) { if (v[j] === '(') depth++; else if (v[j] === ')' && !--depth) break; }
      const inner = v.slice(m.index, j + 1);
      if (/vw/.test(inner)) { v = v.slice(0, m.index) + v.slice(j + 1); fit.lastIndex = m.index; }
    }
  }
  return /\d(\.\d+)?px/.test(v);
};
/** A rule's declarations, by property (the last of each), split at semicolons outside parentheses. */
const decls = (body: string) => {
  const out = new Map<string, string>();
  let depth = 0, from = 0;
  const take = (s: string) => { const i = s.indexOf(':'); if (i > 0) out.set(s.slice(0, i).trim(), s.slice(i + 1).trim()); };
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '(') depth++; else if (body[i] === ')') depth--;
    else if (body[i] === ';' && !depth) { take(body.slice(from, i)); from = i + 1; }
  }
  take(body.slice(from));
  return out;
};
/** The size a font shorthand sets: the part before a slash, or the length just before the family. */
const shorthandPx = (font: string) => px(font.split('/')[0]!.replace(/var\(--font\)$/, ''));
const sizing = (p: string, v: string) =>
  (p === 'font-size' || /^--fs-/.test(p)) ? px(v) : p === 'font' ? shorthandPx(v) : false;

interface Found { at: string; sel: string; prop: string; value: string; i: number }
function pxSizes(list: Rule[]): Found[] {
  return list.flatMap((r, i) => [...decls(r.body)].filter(([p, v]) => sizing(p, v))
    .flatMap(([prop, value]) => selectors(r.sel).map((sel) => ({ at: r.at.join(' '), sel, prop, value, i }))));
}
/** Whether a later rule for the same selector, in the same at-rules, sets that size without px. */
function overridden(f: Found, list: Rule[]) {
  return list.slice(f.i + 1).some((r) => {
    if (r.at.join(' ') !== f.at || !selectors(r.sel).includes(f.sel)) return false;
    const d = decls(r.body);
    const props = f.prop === 'font' || f.prop === 'font-size' ? ['font-size', 'font'] : [f.prop];
    return props.some((p) => d.has(p) && !sizing(p, d.get(p)!));
  });
}

describe('text sizes in rem', () => {
  it('the built CSS has no px font size that takes effect', () => {
    const list = rules(shipped.replace(/\/\*[\s\S]*?\*\//g, ''));
    expect(list.length).toBeGreaterThan(500);
    const found = pxSizes(list);
    expect(found.length).toBeGreaterThan(0);  // the kit's own, still in the bundle: the check sees them
    expect(found.filter((f) => !overridden(f, list)).map((f) => `${f.at} ${f.sel} { ${f.prop}: ${f.value} }`)).toEqual([]);
  });

  it('includes the type tokens, the two a phone gets inside their own query too', () => {
    const list = rules(shipped);
    const tokens = pxSizes(list).filter((f) => f.prop.startsWith('--fs-'));
    expect(tokens.map((f) => `${f.at} ${f.prop}`).sort()).toEqual([
      ...['body', 'foot', 'headline', 'large-title', 'sub', 'tab', 'title', 'value'].map((t) => ` --fs-${t}`),
      '@media (width<=640px) --fs-large-title', '@media (width<=640px) --fs-value',
    ].sort());
  });

  it('keepsake.css has no px font size and no px line height', () => {
    const list = rules(own);
    expect(pxSizes(list).map((f) => `${f.sel} { ${f.prop}: ${f.value} }`)).toEqual([]);
    expect(list.filter((r) => /line-height\s*:\s*[^;]*\dpx/.test(r.body) || /(^|;)\s*font\s*:[^;]*\/\s*[\d.]+px/.test(r.body)).map((r) => r.sel)).toEqual([]);
  });

  it('lets px widths into a size only inside a min() or clamp() capped in rem', () => {
    expect(px('min(5rem, calc((min(100vw, 520px) - 44px) / var(--n) / 0.6))')).toBe(false);
    expect(px('min(var(--max), calc((100vw - 2 * var(--k-side)) / var(--n) / 0.58))')).toBe(false);
    expect(px('calc(14px + 0.1vw)')).toBe(true);
    expect(px('min(80px, calc(10px + 2vw))')).toBe(true);
    expect(px('clamp(24px, 3vw, 32px)')).toBe(true);
    expect(px('max(2rem, calc(14px + 1vw))')).toBe(true);
  });

  it('rounds each line-height ratio up, so no line box falls a hair short of its px and moves a line by a pixel', () => {
    // A ratio such as 22 / 17 written to 4 places must be 1.2942, not 1.2941: 1.2941 × 17 = 21.9997 px, and Chrome
    // lays that line out a pixel higher than the 22 px it replaced.
    const short = [...own.matchAll(/line-height\s*:\s*(\d+\.\d{4,})(?=\s*[;}]|$)/gm)].map((m) => m[1]!).filter((r) => {
      const x = Number(r);
      for (let b = 8; b <= 96; b++) { const a = Math.round(x * b); if (a / b - x > 1e-9 && a / b - x < 0.0001) return true; }
      return false;
    });
    expect([...new Set(short)]).toEqual([]);
  });

  it('a badge in a row title keeps the 24 px line box it had from the title (12 px × 2)', () => {
    const badge = rules(own).filter((r) => selectors(r.sel).some((s) => /\.row-title \.badge$/.test(s)));
    expect(badge.map((r) => decls(r.body).get('line-height'))).toEqual(['2']);
  });

  it('no line height in the built CSS is in px', () => {
    expect(shipped).not.toMatch(/line-height:[^;}]*\dpx/);
    expect(shipped).not.toMatch(/font:[^;}]*\/[\d.]+px/);
  });

  it('keeps the kit\'s text-size-adjust (100%) until a real Android phone shows auto inflates evenly (ADR 0015)', () => {
    expect(own).not.toMatch(/text-size-adjust/);
    expect(shipped).toMatch(/html\{[^}]*text-size-adjust:100%/);
  });

  it('a Large caps its size in rem, so the cap follows the reader\'s text size', () => {
    const html = renderToStaticMarkup(h(Large, { max: 72, wide: 120 }, 'Christmas'));
    expect(html).toContain('--max:4.5rem');
    expect(html).toContain('--wide:7.5rem');
  });
});
