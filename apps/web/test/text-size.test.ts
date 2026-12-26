// @vitest-environment happy-dom
// The text size on this device (slice 0.7b, ADR 0015): Default, Large or Larger, kept in this browser, set on <html>
// before the first paint, offered in the account sheet, on the guest page and on the pages before an account; one root
// size scales every rem; above Default the small balls go, as they do at 360 px or less; breakpoints stay in px.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFUSALS } from '../../server/src/errors';
import { setLocale } from '../src/i18n';
import { Guest, GUESTS_OFF } from '../src/pages/Guest';
import { Welcome } from '../src/pages/SignIn';
import { currentTextSize, savedTextSize, setTextSize, TEXT_SIZES, textScale, TextSizePick } from '../src/text-size';
import { all, selectors } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { localStorage.clear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  delete document.documentElement.dataset.textSize;
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});
const radios = () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
const html = () => document.documentElement;

describe('the text size on this device', () => {
  it('is Default, Large or Larger, each larger than the one before', () => {
    expect(TEXT_SIZES.map((s) => s.id)).toEqual(['default', 'large', 'larger']);
    expect(textScale('default')).toBe(1);
    expect(textScale('large')).toBeGreaterThan(1);
    expect(textScale('larger')).toBeGreaterThan(textScale('large'));
  });

  it('is kept in this browser and said on <html> above Default only', () => {
    expect(savedTextSize()).toBe('default');
    setTextSize('larger');
    expect(html().dataset.textSize).toBe('larger');
    expect(savedTextSize()).toBe('larger');
    setTextSize('default');
    expect(html().dataset.textSize).toBeUndefined();
    expect(savedTextSize()).toBe('default');
  });

  it('reads anything else kept under its name as Default, and a size set without keeping is not kept', () => {
    localStorage.setItem('keepsake.text-size', 'huge');
    expect(savedTextSize()).toBe('default');
    setTextSize('large', false);
    expect(html().dataset.textSize).toBe('large');
    expect(localStorage.getItem('keepsake.text-size')).toBe('huge');
  });

  it('is set before the app is drawn, from what this device kept', () => {
    const main = readFileSync(join(import.meta.dirname, '../src/main.tsx'), 'utf8');
    const at = main.indexOf('setTextSize(savedTextSize(), false)');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(main.indexOf('createRoot('));
  });

  it('is a choice of three: picking one sizes the page at once, and the choice shows', () => {
    act(() => root.render(h(TextSizePick)));
    const [def, large, larger] = radios();
    expect(radios().map((b) => b.textContent)).toEqual(['Default', 'Large', 'Larger']);
    expect(def!.getAttribute('aria-checked')).toBe('true');
    act(() => larger!.click());
    expect(larger!.getAttribute('aria-checked')).toBe('true');
    expect(html().dataset.textSize).toBe('larger');
    act(() => large!.click());
    expect(html().dataset.textSize).toBe('large');
    act(() => def!.click());
    expect(html().dataset.textSize).toBeUndefined();
    const group = host.querySelector('[role="radiogroup"]')!;
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Text size');
  });

  // review of 0.7b: where the browser keeps nothing, a picker drawn again (the sheet reopened, the guest page's next
  // state) showed Default while the page stayed at Larger
  it('starts on the size the page is at where the browser keeps nothing', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
    act(() => root.render(h(TextSizePick)));
    act(() => radios()[2]!.click());
    expect(html().dataset.textSize).toBe('larger');
    expect(savedTextSize()).toBe('default');
    expect(currentTextSize()).toBe('larger');
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(h(TextSizePick, { sheet: true })));
    expect(radios()[2]!.getAttribute('aria-checked')).toBe('true');
  });

  it('starts on what this device kept', () => {
    setTextSize('large');
    act(() => root.render(h(TextSizePick)));
    expect(radios()[1]!.getAttribute('aria-checked')).toBe('true');
  });

  it('in the account sheet says that the browser\'s own text size applies too', () => {
    act(() => root.render(h(TextSizePick, { sheet: true })));
    expect(host.querySelector('.ks-text-size-pick .group-foot')!.textContent).toContain('Your browser’s own text size applies too.');
  });

  it('reads in French', async () => {
    await setLocale('fr');
    try {
      act(() => root.render(h(TextSizePick)));
      expect(host.querySelector('h2')!.textContent).toBe('Taille du texte');
      expect(radios().map((b) => b.textContent)).toEqual(['Normale', 'Grande', 'Plus grande']);
    } finally { await setLocale('en'); }
  });

  it('is in the account sheet, before the glass level', () => {
    const src = readFileSync(join(import.meta.dirname, '../src/account.tsx'), 'utf8');
    expect(src.indexOf('<TextSizePick sheet />')).toBeGreaterThan(0);
    expect(src.indexOf('<TextSizePick sheet />')).toBeLessThan(src.indexOf('<GlassLevel />'));
  });

  it('is on the welcome page (and every page before an account)', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ mode: 'homerslab', signInUrl: '/start', edgeName: null }), { status: 200, headers: { 'content-type': 'application/json' } }));
    await act(async () => { root.render(h(Welcome)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(host.querySelector('.ks-auth .ks-text-size [role="radiogroup"]')).not.toBeNull();
    act(() => radios()[2]!.click());
    expect(html().dataset.textSize).toBe('larger');
  });

  it('is on the guest page before its list opens, whatever the page says', async () => {
    history.replaceState(null, '', `/guest#${'a'.repeat(43)}`);
    await act(async () => { root.render(h(Guest)); });
    expect(host.querySelector('.is-guest .ks-text-size [role="radiogroup"]')).not.toBeNull();
    vi.stubGlobal('fetch', async () => ({ status: 409, ok: false, type: 'basic', json: async () => ({ error: (REFUSALS as Record<string, string>)[GUESTS_OFF], code: GUESTS_OFF }) }));
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
    await act(async () => { open.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(host.textContent).toContain('Guests can’t come in yet');
    expect(host.querySelector('.is-guest .ks-text-size [role="radiogroup"]')).not.toBeNull();
  });
});

describe('the stylesheet', () => {
  const root = (size: string) => all.filter((r) => r.at.length === 0 && r.sel === `:root[data-text-size="${size}"]`);
  it('scales the root size, on top of the browser\'s own (a percentage), and sets nothing at Default', () => {
    expect(root('large').map((r) => r.body.trim())).toEqual([`font-size: ${Math.round(textScale('large') * 100)}%;`]);
    expect(root('larger').map((r) => r.body.trim())).toEqual([`font-size: ${Math.round(textScale('larger') * 100)}%;`]);
    expect(all.some((r) => r.sel.includes('data-text-size="default"'))).toBe(false);
  });

  it('hides the small balls above Default, at every width, as at 360 px or less', () => {
    const hide = (r: (typeof all)[number]) => /display:\s*none/.test(r.body);
    expect(all.some((r) => r.at.length === 0 && hide(r) && selectors(r.sel).includes(':root[data-text-size] .has-orbs > .ks-ball'))).toBe(true);
    expect(all.some((r) => r.at.join() === '@media (max-width: 360px)' && hide(r) && selectors(r.sel).includes('.has-orbs > .ks-ball'))).toBe(true);
  });

  it('keeps every breakpoint in px, so a larger text never changes which layout a screen gets', () => {
    const queries = new Set(all.flatMap((r) => r.at).filter((a) => a.startsWith('@media') && /width/.test(a)));
    expect(queries.size).toBeGreaterThan(0);
    for (const q of queries) expect(q, q).not.toMatch(/\d(r?em)\b/);
  });

  it('measures in em only inside a part too narrow for its words (slice 0.7c): a wish row, the year, the tab bar, the bar', () => {
    const parts = new Set(all.flatMap((r) => r.at).filter((a) => a.startsWith('@container')).map((a) => /^@container (\w+) /.exec(a)?.[1]));
    expect([...parts].sort()).toEqual(['bar', 'tabs', 'wish', 'year']);
  });

  it('gives each of the three a 44 px target on the guest page and the pages before an account', () => {
    expect(all.some((r) => r.sel === '.ks-text-size .segmented button' && /min-height:\s*44px/.test(r.body))).toBe(true);
  });

  // review of 0.7b: at Larger on a 390 px phone "Balanced" was cut (86 px of words in an 83 px button)
  it('puts the four glass levels in two rows on a phone above Default, and on a 320 px phone at Default', () => {
    const twoRows = (at: string, sel: string) => all.some((r) => r.at.join() === at && selectors(r.sel).includes(sel) && /grid-template-columns:\s*1fr 1fr/.test(r.body));
    const noThumb = (at: string, sel: string) => all.some((r) => r.at.join() === at && selectors(r.sel).includes(sel) && /display:\s*none/.test(r.body));
    expect(twoRows('@media (max-width: 480px)', ':root[data-text-size] .ks-glass-pick .segmented')).toBe(true);
    expect(noThumb('@media (max-width: 480px)', ':root[data-text-size] .ks-glass-pick .segmented-thumb')).toBe(true);
    expect(twoRows('@media (max-width: 340px)', '.ks-glass-pick .segmented')).toBe(true);
    expect(noThumb('@media (max-width: 340px)', '.ks-glass-pick .segmented-thumb')).toBe(true);
  });

  // review of 0.7b: the 360 px rule set an uncapped 2.75rem, 57.2 px at Larger, past a 320 px phone's content edge
  it('caps the welcome title by the screen\'s width at every width where it is set in rem', () => {
    const titles = all.filter((r) => selectors(r.sel).includes('.ks-auth .ks-auth-title') && /font-size:/.test(r.body));
    expect(titles.length).toBeGreaterThan(1);
    for (const r of titles) {
      const size = /font-size:\s*([^;]+);/.exec(r.body)![1].trim();
      if (r.at.join() === '@media (max-width: 280px)') continue; // 1.6875rem: 35 px at Larger, well inside 280 px
      expect(size, `${r.at.join()} ${size}`).toMatch(/^min\([\d.]+rem, [\d.]+vw\)$/);
    }
  });

  // review of 0.7b: "Sign in with a passkey" did not wrap, so at Larger it was 315 px wide in a 288 px column and the
  // sign-in page ran past a 320 px phone's right edge
  it('lets a button on a page before an account wrap inside its card, whatever the text size', () => {
    const wraps = all.filter((r) => !r.at.length && selectors(r.sel).includes('.ks-auth .ks-auth-card .btn'));
    expect(wraps.length).toBe(1);
    const body = wraps[0]!.body;
    expect(body).toMatch(/max-width:\s*100%/);
    expect(body).toMatch(/height:\s*auto/);
    expect(body).toMatch(/white-space:\s*normal/);
    expect(body).toMatch(/min-height:\s*44px/);
    // the primary button's own height comes after it, so it stays the 60 px pill when its words fit
    const order = (sel: string) => all.findIndex((r) => !r.at.length && selectors(r.sel).includes(sel) && /min-height:\s*60px/.test(r.body));
    expect(order('.ks-auth .ks-auth-card .btn-primary')).toBeGreaterThan(all.indexOf(wraps[0]!));
  });

  // review of 0.7b: "Plus grande" ran over its neighbour at Larger, at the foot of a page and in the account sheet
  it('lets a text size segment wrap in its third instead of running over its neighbour', () => {
    for (const sel of ['.ks-text-size .segmented button', '.ks-text-size-pick .segmented button']) {
      const r = all.find((x) => !x.at.length && selectors(x.sel).includes(sel) && /white-space:/.test(x.body));
      expect(r, sel).toBeDefined();
      expect(r!.body).toMatch(/white-space:\s*normal/);
      expect(r!.body).toMatch(/height:\s*auto/);
      expect(r!.body).toMatch(/min-height:\s*44px/);
    }
  });

  // review of 0.7b: on a phone the pages before an account are start-aligned, so their text size is too
  it('aligns the text size on the pages before an account to the start on a phone, as their words are', () => {
    expect(all.some((r) => r.at.join() === '@media (max-width: 640px)' && r.sel === '.ks-auth .ks-text-size' && /justify-self:\s*start/.test(r.body) && /justify-items:\s*start/.test(r.body))).toBe(true);
  });
});
