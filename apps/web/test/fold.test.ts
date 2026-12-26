// @vitest-environment happy-dom
// A person's tile unfolds into their page (fold.ts). Beside other tiles the name wraps between its words (slice 0.7c),
// where the page's header has it on one line: moved and scaled, the header's name would start as one line running out
// of the tile and snap from two lines to one. Then the tile's name stands where it is, wrapped as it is, and fades
// while the header's comes in.
import { afterEach, describe, expect, it } from 'vitest';
import { folded, opened, untwin } from '../src/fold';

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
const at = (e: Element, r: DOMRect) => { e.getBoundingClientRect = () => r; };

/** A page with its header, and a tile whose name is `tileLines` lines of 40 px type; the header's is one line of 80 px. */
function scene(tileLines: number) {
  document.body.innerHTML = `
    <a class="ks-block" href="/family/luc"><span class="ks-large" style="font-size: 40px; line-height: 1.02">Luc Venkataraman</span><span class="ks-block-sub">Your cousin</span></a>
    <div class="ks-page" id="main"><div class="ks-hero"><div class="ks-inner"><h1 class="ks-large" style="font-size: 80px; line-height: 1.02">Luc Venkataraman</h1><p class="ks-block-title">Your cousin</p></div></div></div>`;
  const block = document.querySelector<HTMLElement>('.ks-block')!, page = document.querySelector<HTMLElement>('.ks-page')!;
  at(block, rect(700, 400, 360, 240));
  at(block.querySelector('.ks-large')!, rect(728, 520, 300, 41 * tileLines));
  at(block.querySelector('.ks-block-sub')!, rect(728, 520 + 41 * tileLines + 6, 300, 24));
  at(page, rect(0, 0, 1440, 2000));
  at(page.querySelector('.ks-hero')!, rect(0, 0, 1440, 330));
  at(page.querySelector('h1')!, rect(130, 130, 760, 82));
  at(page.querySelector('.ks-block-title')!, rect(130, 218, 400, 24));
  return { block, page, hero: page.querySelector<HTMLElement>('.ks-hero')!, name: page.querySelector<HTMLElement>('h1')! };
}
afterEach(() => { document.body.innerHTML = ''; });

describe('a person\'s tile unfolding into their page', () => {
  it('moves and scales the header\'s name onto the tile\'s when both are one line, with nothing fading', () => {
    const { block, page, hero, name } = scene(1);
    const parts = folded(page, block);
    const look = parts.find(([e]) => e === name)![1];
    expect(look.transform).toBe('translate(598px, -10px) scale(0.5)');
    expect('opacity' in look).toBe(false);
    expect(hero.querySelector('.ks-fold-name')).toBeNull();
    expect(opened(name, look)).toEqual({ transform: 'none' });
  });
  it('fades from the tile\'s wrapped name, standing where it stands, to the header\'s', () => {
    const { block, page, hero, name } = scene(2);
    const parts = folded(page, block);
    const twin = hero.querySelector<HTMLElement>('.ks-fold-name')!;
    expect(twin.textContent).toBe('Luc Venkataraman');
    expect(twin.getAttribute('aria-hidden')).toBe('true');
    // in the header, moved to the tile's top: where the tile's name is, as wide, in its type, free to wrap
    expect(twin.style.position).toBe('absolute');
    expect(twin.style.left).toBe('728px');
    expect(twin.style.top).toBe('120px');
    expect(twin.style.width).toBe('301px');
    expect(twin.style.fontSize).toBe('40px');
    expect(twin.style.whiteSpace).toBe('normal');
    const tw = parts.find(([e]) => e === twin)![1], look = parts.find(([e]) => e === name)![1];
    expect(tw).toEqual({ opacity: 1 });
    expect(look.opacity).toBe(0);
    expect(opened(twin, tw)).toEqual({ opacity: 0 });
    expect(opened(name, look)).toEqual({ transform: 'none', opacity: 1 });
  });
  it('keeps one twin when it folds again halfway, and takes it away once done', () => {
    const { block, page, hero } = scene(2);
    folded(page, block);
    folded(page, block);
    expect(hero.querySelectorAll('.ks-fold-name').length).toBe(1);
    untwin(page);
    expect(hero.querySelector('.ks-fold-name')).toBeNull();
  });
});
