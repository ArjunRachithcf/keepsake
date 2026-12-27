// A page before an account (.ks-auth: sign-in, setup, the welcome) is always on the deep teal, in both schemes. Its text
// must not take a colour from a token that flips with the scheme: --k-soft is mint by day but dark teal at night, and on
// --k-deep that was 1.37:1, the intro's soft sentence all but gone. The soft text uses --k-soft-on-deep, set once.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../src/keepsake.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const token = (name: string) => [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`, 'g'))].map((m) => m[1]!);
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('text on a page before an account', () => {
  it('has one soft colour on deep, the same in both schemes, at least 4.5:1 on --k-deep', () => {
    const [deep] = token('--k-deep');
    const soft = token('--k-soft-on-deep');
    expect(soft).toHaveLength(1);
    expect(contrast(soft[0]!, deep!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(soft[0]!, deep!)).toBeLessThan(contrast('#FFFFFF', deep!)); // still softer than the white headline
  });

  it('takes no text colour from a token that flips with the scheme', () => {
    const rules = [...css.matchAll(/([^{}]*\.ks-auth[^{}]*)\{([^}]*)\}/g)];
    const colours = rules.flatMap(([, sel, body]) => [...body!.matchAll(/(?:^|;)\s*color:\s*([^;]+)/g)].map((m) => `${sel!.trim()} -> ${m[1]!.trim()}`));
    expect(colours.some((c) => c.includes('.ks-auth-intro') && c.includes('var(--k-soft-on-deep)'))).toBe(true);
    expect(colours.filter((c) => /var\(--k-(soft|on-soft|ink|bg)\)/.test(c))).toEqual([]);
  });

  it('the outline button (the welcome\'s sign-in while someone waits) is white words on the deep teal, its edge at least 3:1', () => {
    const body = css.match(/\.ks-auth \.ks-auth-card \.btn\.ks-btn-outline\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(body).toMatch(/background:\s*transparent/);
    expect(body).toMatch(/(?:^|;)\s*color:\s*#FFFFFF/);
    const edge = body.match(/border:\s*[\d.]+px solid rgba\(255, 255, 255, ([\d.]+)\)/);
    expect(edge, body).not.toBeNull();
    const [deep] = token('--k-deep');
    const a = Number(edge![1]);
    const mix = '#' + [1, 3, 5].map((i) => Math.round(255 * a + parseInt(deep!.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
    expect(contrast(mix, deep!)).toBeGreaterThanOrEqual(3);
  });
});
