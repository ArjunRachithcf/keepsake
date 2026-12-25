// Text sizes in rem (slice 0.7a, ADR 0015): no px font size takes effect in the CSS the build ships, so the reader's
// text size applies everywhere. The vendored kit stays as Homeward has it, so its px sizes are still in the bundle;
// each one must be overridden by a later rule for the same selector, in the same at-rules, with a size that is not in
// px. Keepsake's own CSS has no px font size at all, besides the width in a fit-to-the-screen formula (`calc()` with
// vw: the words fit the screen's width whatever the text size, and the formula's cap is in rem). Line heights are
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

/** A value's px, leaving out those inside a calc() that also holds vw (a fit to the screen's width). */
const px = (value: string) => {
  let v = value, m: RegExpExecArray | null;
  const fit = /calc\(/g;
  while ((m = fit.exec(v))) {
    let depth = 0, j = m.index + 4;
    for (; j < v.length; j++) { if (v[j] === '(') depth++; else if (v[j] === ')' && !--depth) break; }
    const inner = v.slice(m.index, j + 1);
    if (/vw/.test(inner)) { v = v.slice(0, m.index) + v.slice(j + 1); fit.lastIndex = m.index; }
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
