// @vitest-environment happy-dom
// Layout at any text size and zoom (slice 0.7c): a price wraps whole, a word breaks only where it may be hyphenated, a
// wish row too narrow for its words puts what to do under them, the calendar's level is not sticky on a short screen,
// a Family tile's name wraps between its words and fits the tile, the plus shows short words below about 1000 px with
// the long label as its name, and the stylesheet uses logical properties, so a right-to-left language needs only its
// catalogue and `dir`.
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { en, translator } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import { PlusButton } from '../src/adding';
import { Large } from '../src/blocks';
import { Chips } from '../src/ui';
import { all, selectors, type Rule } from './css-rules';

const inAt = (r: Rule, re: RegExp) => r.at.some((a) => re.test(a));
const decl = (body: string, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim();

describe('the plus below about 1000 px', () => {
  const run = () => undefined;
  it('shows short words with the long label as its name', () => {
    const html = renderToStaticMarkup(h(PlusButton, { plus: { label: 'Suggest a wish for Ida Vandermeulen', short: 'Suggest a wish', run } }));
    expect(html).toContain('aria-label="Suggest a wish for Ida Vandermeulen"');
    expect(html).toContain('<span class="ks-plus-long">Suggest a wish for Ida Vandermeulen</span>');
    expect(html).toContain('<span class="ks-plus-short">Suggest a wish</span>');
  });
  it('has one set of words where there is no short label', () => {
    const html = renderToStaticMarkup(h(PlusButton, { plus: { label: 'Add a wish', run } }));
    expect(html).not.toContain('ks-plus-short');
    expect(html).toContain('<span class="ks-wide">Add a wish</span>');
  });
  it('switches the words at 1000 px, in px like every breakpoint', () => {
    expect(all.some((r) => r.sel === '.ks-plus-long' && inAt(r, /max-width:\s*999px/) && /display:\s*none/.test(r.body))).toBe(true);
    expect(all.some((r) => r.sel === '.ks-plus-short' && inAt(r, /min-width:\s*1000px/) && /display:\s*none/.test(r.body))).toBe(true);
  });
  it('has its short words in English and French', () => {
    for (const k of ['plus.wish', 'plus.suggest'] as const) {
      expect(en.messages[k]).toBeTruthy();
      expect(fr.messages[k]).toBeTruthy();
    }
  });
  it('is named with the words it shows, in each language (WCAG 2.5.3 Label in Name)', () => {
    for (const cat of [en, fr]) {
      const tr = translator(cat, en, { kid: false });
      for (const [short, long] of [['plus.wish', 'plus.wishFor'], ['plus.suggest', 'plus.suggestFor']] as const) {
        const label = tr.text(long, { name: 'Noël à Reykjavík' }), words = tr.text(short);
        expect(label, cat.code).toContain('Noël à Reykjavík');
        expect(label.toLowerCase().startsWith(words.toLowerCase()), `${cat.code}: "${label}" starts with "${words}"`).toBe(true);
        const html = renderToStaticMarkup(h(PlusButton, { plus: { label, short: words, run } }));
        expect(html).toContain(`aria-label="${label.replace(/'/g, '&#x27;')}"`);
      }
    }
  });
  it('takes its long label from the catalogue on every page that gives it short words', () => {
    for (const page of ['Celebrations', 'Person']) {
      const src = readFileSync(join(import.meta.dirname, `../src/pages/${page}.tsx`), 'utf8');
      const calls = [...src.matchAll(/usePlus\(([\s\S]*?)\);\n/g)].map((m) => m[1]!).filter((c) => /t\('plus\.(?:wish|suggest)'\)/.test(c));
      expect(calls.length, page).toBeGreaterThan(0);
      for (const c of calls) {
        expect(c, page).not.toMatch(/`/);
        expect(c, page).toMatch(/t\((?:'plus\.(?:wish|suggest)For'|page\.keeps \? 'plus\.wishFor' : 'plus\.suggestFor')/);
      }
    }
  });
});

describe('a wish row', () => {
  it('lets the price wrap whole, never cut to "119 C…"', () => {
    const r = all.find((x) => x.sel === '.ks-wish .row-sub')!;
    expect(decl(r.body, 'overflow')).toBe('visible');
    expect(decl(r.body, 'text-overflow')).toBe('clip');
    expect(decl(r.body, 'white-space')).toBe('normal');
  });
  it('is a container, and too narrow for its words in its own em, puts what to do and the price under them', () => {
    expect(all.some((r) => r.sel === '.ks-page .row.ks-wish' && /container:\s*wish\s*\/\s*inline-size/.test(r.body))).toBe(true);
    const narrow = all.filter((r) => inAt(r, /^@container wish \(width < [\d.]+em\)$/));
    const moved = narrow.find((r) => selectors(r.sel).includes('.ks-page .row.ks-wish > .row-main > .ks-wish-do'))!;
    expect(selectors(moved.sel)).toContain('.ks-page .row.ks-wish > .ks-wish-price');
    expect(decl(moved.body, 'grid-row')).toBe('auto');
    // under the words: in the words' column and the one beside it, so the empty column takes no room
    expect(narrow.some((r) => /grid-column:\s*2\s*\/\s*-1/.test(r.body) && selectors(r.sel).some((s) => s.endsWith('.ks-pic + .row-main > *')))).toBe(true);
  });
});

describe('the year', () => {
  it('is one column where two would break its words, measured in its em', () => {
    expect(all.some((r) => r.sel === '.ks-year' && /container:\s*year\s*\/\s*inline-size/.test(r.body))).toBe(true);
    const one = all.filter((r) => inAt(r, /^@container year \(width < [\d.]+em\)$/));
    expect(one.find((r) => selectors(r.sel).includes('.ks-year li'))?.body).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
    expect(one.find((r) => r.sel === '.ks-year-cols')?.body).toMatch(/display:\s*none/);
  });
});

describe('a word longer than its column', () => {
  // overflow-wrap: break-word, unlike anywhere, leaves a word's min-content whole: a grid or flex item holding it must be
  // free to be narrower than the word, or "Vandermeulen's" widens the year past a 360 px phone (slice 0.7c review)
  it('breaks inside a year card, which never widens its column', () => {
    const card = all.find((r) => r.sel === '.ks-date' && !r.at.length)!;
    expect(decl(card.body, 'min-width')).toBe('0');
    expect(decl(card.body, 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(decl(all.find((r) => r.sel === '.ks-year li > div' && !r.at.length)!.body, 'grid-template-columns')).toBe('minmax(0, 1fr)');
    expect(decl(all.find((r) => r.sel === '.ks-date b')!.body, 'overflow-wrap')).toBe('break-word');
  });
  it('breaks inside a row\'s title or label, which never pushes its chevron off a 195 px screen', () => {
    // a grid item of .row-main: with overflow visible its automatic minimum is its longest word (slice 0.7c review)
    const label = all.find((r) => r.sel === '.ks-page :is(.row-title, .row-label)' && !r.at.length)!;
    expect(decl(label.body, 'min-width')).toBe('0');
    expect(decl(label.body, 'overflow-wrap')).toBe('break-word');
  });
  it('puts a label and its short field on two lines when the row is too narrow for both, never one over the other', () => {
    // the reminder's label is the row's main part (flex: 1 from 0) and was squeezed to nothing beside its select
    expect(decl(all.find((r) => r.sel === '.ks-page .row:has(> .row-main + .input-short)')!.body, 'flex-wrap')).toBe('wrap');
    expect(decl(all.find((r) => r.sel === '.ks-page .row > .row-main:has(+ .input-short)')!.body, 'flex')).toBe('1 1 8em');
    expect(decl(all.find((r) => r.sel === '.ks-page .row > .row-main + .input-short')!.body, 'flex')).toBe('1 1 8em');
  });
  it('breaks inside a filter chip, whose row of chips never widens the page', () => {
    expect(decl(all.find((r) => r.sel === '.ks-page .ks-chips' && !r.at.length)!.body, 'min-width')).toBe('0');
    const words = all.find((r) => r.sel === '.ks-page .ks-chips .chip > .ks-chip-words')!;
    expect(decl(words.body, 'min-width')).toBe('0');
    expect(decl(words.body, 'overflow-wrap')).toBe('break-word');
    // the chip is a flex box: its words need an element of their own to be given min-width: 0
    const html = renderToStaticMarkup(h(Chips, { label: 'Celebrations', value: 'a', options: [{ id: 'a', label: 'All' }], onChange: () => undefined }));
    expect(html).toContain('<span class="ks-chip-words">All</span>');
  });
  it('keeps a label\'s word whole beside its value only while the word fits the row', () => {
    const main = all.find((r) => r.sel === '.ks-page .row:has(> .row-value) > .row-main')!;
    expect(main.body).toMatch(/min-width:\s*min-content;\s*min-width:\s*calc-size\(min-content,\s*min\(size,\s*100%\)\)/);
  });
  it('breaks inside a tile\'s row beside a figure that never wraps', () => {
    expect(decl(all.find((r) => r.sel === '.ks-block-rows > span > span:first-child')!.body, 'min-width')).toBe('0');
  });
});

describe('the calendar on a short screen', () => {
  it('has its level after the words, not stuck over half the screen', () => {
    const base = all.find((r) => r.sel === '.ks-level' && !r.at.length)!;
    expect(decl(base.body, 'position')).toBe('sticky');
    const short = all.filter((r) => r.sel === '.ks-level' && inAt(r, /max-height:\s*[\d.]+em/));
    expect(short.length).toBe(1);
    expect(decl(short[0]!.body, 'position')).toBe('static');
    expect(all.some((r) => r.sel === ':root[data-text-size] .ks-level' && inAt(r, /max-height/) && /position:\s*static/.test(r.body))).toBe(true);
  });
});

describe('a Family tile beside others', () => {
  it('wraps its name between words and fits the tile by its longest word', () => {
    const r = all.find((x) => x.sel === '.ks-blocks.is-people > .ks-block .ks-large' && inAt(x, /min-width:\s*641px/))!;
    expect(decl(r.body, 'white-space')).toBe('normal');
    expect(decl(r.body, 'font-size')).toBe('min(var(--wide), 100cqi / var(--w) / 0.58)');
    expect(all.some((x) => x.sel === '.ks-blocks.is-people > .ks-block' && /container-type:\s*inline-size/.test(x.body))).toBe(true);
  });
  it('is given its longest word as well as its whole length', () => {
    const html = renderToStaticMarkup(h(Large, { max: 72 }, 'Ida Vandermeulen'));
    expect(html).toContain('--n:16');
    expect(html).toContain('--w:12');
    expect(renderToStaticMarkup(h(Large, { max: 72 }, 'Mia'))).toContain('--w:3');
  });
});

describe('words', () => {
  it('break anywhere only in a link or a code to copy; elsewhere at a hyphenation or, past a whole line, as a last resort', () => {
    const anywhere = all.filter((r) => /overflow-wrap:\s*anywhere/.test(r.body)).map((r) => r.sel);
    expect(anywhere.sort()).toEqual(['.ks-box.is-link', '.ks-cal-link code', '.ks-page .row.ks-wish a']);
    const hyph = all.filter((r) => /hyphens:\s*auto/.test(r.body));
    expect(hyph.length).toBeGreaterThan(8);
    for (const r of hyph) expect(r.body, r.sel).toMatch(/overflow-wrap:\s*break-word/);
    const root = all.find((r) => r.sel === ':root' && /hyphenate-limit-chars/.test(r.body))!;
    expect(decl(root.body, 'hyphenate-limit-chars')).toBe('8 4 3');
    // Safari knows only the prefixed limits
    expect(decl(root.body, '-webkit-hyphenate-limit-before')).toBe('4');
    expect(decl(root.body, '-webkit-hyphenate-limit-after')).toBe('3');
  });
});

describe('logical properties (slice 0.7)', () => {
  // physical on purpose: the orbs and balls (placed from the top right in px, orbs.ts measures them so), the drawn gift
  // ribbon, the draw's centred orb, the swipe that follows the finger to the right, the safe-area paddings (the
  // device's edges), and a date select's arrow (its background sits on the right)
  const exempt = /has-orbs|ks-ball|ks-gift|ks-draw-orb|ks-swipe|ks-fill|ks-birthday \.select/;
  it('lays out the inline direction with logical properties', () => {
    for (const r of all) {
      if (r.sel.startsWith('@') || selectors(r.sel).every((s) => exempt.test(s))) continue;
      expect(r.body, r.sel).not.toMatch(/(^|[;\s])((margin|padding)-(left|right)|left|right)\s*:/);
      expect(r.body, r.sel).not.toMatch(/text-align:\s*(left|right)/);
      expect(r.body, r.sel).not.toMatch(/border-(top|bottom)-(left|right)-radius/);
    }
  });
  it('slides a switch on toward the inline end in a right-to-left language too', () => {
    expect(all.some((r) => r.sel === '.ks-full .switch:checked:dir(rtl)::after' && /translateX\(-24px\)/.test(r.body))).toBe(true);
  });
});
