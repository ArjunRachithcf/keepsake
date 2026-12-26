// Hindi and Malayalam line heights (slice 0.7c): the marks above and below their letters need taller lines than the
// Latin ratios of keepsake.css and the kit, so in those languages every line height under 1.5 is raised, titles (under
// 1.2) to 1.3 and the rest to 1.5. The stylesheet lists the selectors by hand; this keeps the lists complete, so a new
// rule with a tight line height fails here until it is added.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { all, rules, selectors, type Rule } from './css-rules';

const kit = rules(readFileSync(join(import.meta.dirname, '../src/vendor/homerslab/components.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
const LANG = ':is(:lang(hi), :lang(ml))';
const langRules = all.filter((r) => r.sel.endsWith(`)${LANG}`) && r.sel.startsWith(':is('));
/** The selectors of `:is(a, b, c)` + LANG. */
const listOf = (r: Rule) => selectors(r.sel.slice(':is('.length, -(LANG.length + 1)));
/** A unitless line height, set alone or in a `font:` shorthand after the size's slash (`var(--fs-body)/1.3`). */
const lineHeight = (body: string) => {
  const m = /(?:^|;)\s*line-height:\s*([\d.]+)\s*(?:;|$)/.exec(body) ?? /(?:^|;)\s*font:[^;]*\/\s*([\d.]+)(?=\s)/.exec(body);
  return m ? parseFloat(m[1]!) : null;
};

describe('Hindi and Malayalam line heights', () => {
  it('raise titles to 1.3 and the rest to 1.5, as two lists, outside every query', () => {
    expect(langRules.map((r) => lineHeight(r.body)).sort()).toEqual([1.3, 1.5]);
    for (const r of langRules) expect(r.at).toEqual([]);
  });
  it('list every selector of keepsake.css and the kit with a line height under 1.5', () => {
    const raised = new Map<string, number>();
    for (const r of langRules) for (const s of listOf(r)) raised.set(s, lineHeight(r.body)!);
    const missing: string[] = [];
    for (const r of [...kit, ...all]) {
      if (r.sel.startsWith('@') || r.sel.includes(':lang(')) continue;
      const v = lineHeight(r.body);
      if (v === null || v <= 1 || v >= 1.5) continue; // 1: one glyph in a box (a badge, a letter in a square)
      for (const s of selectors(r.sel)) if (!((raised.get(s) ?? 0) >= (v < 1.2 ? 1.3 : 1.5))) missing.push(`${s} (${v})`);
    }
    expect(missing).toEqual([]);
  });
  it('find a line height in a font shorthand, and none set in a length a ratio list cannot raise', () => {
    expect(lineHeight('color: red; font: var(--weight-regular) var(--fs-body)/1.3 var(--font);')).toBe(1.3);
    for (const r of [...kit, ...all]) expect(r.body, r.sel).not.toMatch(/(?:^|;)\s*line-height:\s*[\d.]+(?:px|r?em)\b|(?:^|;)\s*font:[^;]*\/\s*[\d.]+(?:px|r?em)\b/);
  });
  it('raise the kit\'s line-height tokens too', () => {
    const root = all.find((r) => r.sel === `:root${LANG}`)!;
    expect(root.body).toMatch(/--lh-title:\s*1\.3/);
    expect(root.body).toMatch(/--lh-body:\s*1\.6/);
  });
});
