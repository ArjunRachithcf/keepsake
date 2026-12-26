// A person's block unfolds into their page, and the page folds back into the block (Back, their name, or the coloured
// header). The page that leaves stays as a still copy for as long as that takes: under the opening one, over the one
// it closes to. Closing starts from wherever the opening had got to, so one can turn round halfway. Where it cannot be
// done (reduced motion, no block to go to) the caller changes the screen the usual way.
import { flushSync } from 'react-dom';
import { play, still } from './motion';

const MS = 460;
const EASE = 'cubic-bezier(.3,.1,.1,1)';
const FULL = 'polygon(0px 0px, 100% 0px, 100% 100%, 0px 100%)';

let ghost: HTMLElement | null = null;
let familyAt = 0;
let openedAt = -Infinity;

const blockOf = (path: string) => document.querySelector<HTMLElement>(`#main a.ks-block[href="${path}"]`);
const page = () => document.getElementById('main');
/** The parts move as one: a browser that hands some of these movements to another thread draws those a frame apart, and a
 * line of page shows between them. A property no other thread takes keeps all of them on this one. */
const together = (k: Keyframe, at: number): Keyframe => ({ ...k, outlineOffset: `${at}px` });
const parts = (root: Element | null, name: string, sub: string) => ({ name: root?.querySelector<HTMLElement>(name) ?? null, sub: root?.querySelector<HTMLElement>(sub) ?? null });
const able = () => !still() && typeof document.body.animate === 'function';

/** A still copy of the page as it stands, that nothing can press, read or find. */
function copy(of: HTMLElement, over: boolean): { box: HTMLElement; page: HTMLElement } {
  ghost?.remove();
  const box = document.createElement('div');
  box.className = `ks-ghost${over ? ' is-over' : ''}`;
  box.inert = true;
  box.setAttribute('aria-hidden', 'true');
  const c = of.cloneNode(true) as HTMLElement;
  for (const e of [c, ...c.querySelectorAll<HTMLElement>('[id], [data-row], [aria-live], [role="status"]')]) for (const a of ['id', 'data-row', 'aria-live', 'role']) e.removeAttribute(a);
  c.style.viewTransitionName = 'none';
  c.style.top = `${of.getBoundingClientRect().top}px`;
  box.append(c);
  of.after(box);
  ghost = box;
  return { box, page: c };
}
const drop = (box: HTMLElement) => { box.remove(); if (ghost === box) ghost = null; };

const cut = (r: DOMRect, top: number) => {
  const [t, b] = [r.top - top, r.bottom - top];
  return `polygon(${r.left}px ${t}px, ${r.right}px ${t}px, ${r.right}px ${b}px, ${r.left}px ${b}px)`;
};

const TWIN = 'ks-fold-name';
/** The block's name as it stands in the block, in the header: a name the block wraps onto more lines than the header's
 *  one cannot be moved and scaled into it, so this stands where the block's is and fades as the header's comes. */
function twin(name: HTMLElement, at: DOMRect, hero: DOMRect, block: DOMRect): HTMLElement {
  const s = getComputedStyle(name), e = document.createElement('span');
  e.className = TWIN;
  e.setAttribute('aria-hidden', 'true');
  e.textContent = name.textContent;
  // the header has moved to the block's top, not sideways: its corner is (hero.left, block.top)
  e.style.cssText = `position: absolute; left: ${at.left - hero.left}px; top: ${at.top - block.top}px; width: ${at.width + 1}px; margin: 0; pointer-events: none;`;
  for (const p of ['font-size', 'font-weight', 'line-height', 'letter-spacing', 'font-variant-numeric', 'text-wrap', 'overflow-wrap', 'hyphens']) e.style.setProperty(p, s.getPropertyValue(p));
  e.style.whiteSpace = 'normal';
  return e;
}
/** Takes the block's name away again once the header's stands alone. */
export const untwin = (root: ParentNode | null) => root?.querySelectorAll(`.${TWIN}`).forEach((e) => e.remove());

/** Where each part of a page stands when it is its block: [the element, its look then]. Exported for its test. */
export function folded(root: HTMLElement, block: HTMLElement): [HTMLElement, Keyframe][] {
  const hero = root.querySelector<HTMLElement>('.ks-hero')!;
  const b = block.getBoundingClientRect(), h = hero.getBoundingClientRect();
  const from = parts(block, '.ks-large', '.ks-block-sub'), to = parts(hero, '.ks-large', '.ks-block-title');
  const out: [HTMLElement, Keyframe][] = [
    [root, { clipPath: cut(b, root.getBoundingClientRect().top) }],
    // a block taller than the header keeps its colour to its end
    [hero, { transform: `translateY(${b.top - h.top}px)`, boxShadow: `0 ${Math.max(0, b.height - h.height)}px 0 0 ${getComputedStyle(hero).backgroundColor}` }],
  ];
  for (const k of ['name', 'sub'] as const) {
    const x = from[k]?.getBoundingClientRect(), y = to[k]?.getBoundingClientRect();
    if (!x || !y) continue;
    const ratio = k === 'name' ? parseFloat(getComputedStyle(from[k]!).fontSize) / parseFloat(getComputedStyle(to[k]!).fontSize) || 1 : 1;
    const look: Keyframe = { transform: `translate(${x.left - y.left}px, ${x.top - b.top - (y.top - h.top)}px)${k === 'name' ? ` scale(${ratio})` : ''}` };
    // a tile beside others wraps its name (slice 0.7c); the header, as wide as the page, has it on one line
    if (k === 'name' && x.height > y.height * ratio * 1.25) {
      const e = twin(from.name!, x, h, b);
      untwin(hero);
      hero.append(e);
      out.push([e, { opacity: 1 }]);
      look.opacity = 0;
    }
    out.push([to[k]!, look]);
  }
  return out;
}
const open = (e: HTMLElement): Keyframe => (e.classList.contains(TWIN) ? { opacity: 0 } : e.classList.contains('ks-hero') ? { transform: 'none', boxShadow: `0 0px 0 0 ${getComputedStyle(e).backgroundColor}` } : e.classList.contains('ks-page') ? { clipPath: FULL } : { transform: 'none' });
/** Its look on the open page; a name that fades in from its twin ends seen. Exported for its test. */
export const opened = (e: HTMLElement, k: Keyframe): Keyframe => ('opacity' in k && !e.classList.contains(TWIN) ? { ...open(e), opacity: 1 } : open(e));

/** Opens a person's page (`path`) out of their block; false when it cannot. */
export function unfold(path: string, update: () => void): boolean {
  const from = page(), block = blockOf(path);
  if (!able() || !from || !block) return false;
  familyAt = scrollY;
  const { box, page: old } = copy(from, false);
  const mirror = old.querySelector<HTMLElement>(`a.ks-block[href="${path}"]`)!;
  flushSync(update);
  const now = page();
  if (!now?.querySelector('.ks-hero')) { drop(box); return true; }
  openedAt = performance.now();
  now.classList.add('is-folding');
  const all = folded(now, mirror).map(([e, k]) => play(e, [together(k, 0), together(opened(e, k), 1)], MS, { easing: EASE }));
  play(now.querySelector('.ks-back'), [{ opacity: 0 }, { opacity: 1 }], 200, { delay: 200 });
  const done = () => { now.classList.remove('is-folding'); untwin(now); drop(box); };
  void all[0]?.finished.then(done, done);
  return true;
}

/** Folds a person's page (`path`) back into their block on the page `update` shows; false when it cannot. */
export function fold(path: string, update: () => void): boolean {
  const from = page(), hero = from?.querySelector<HTMLElement>('.ks-hero');
  if (!able() || !from || !hero || hero.getBoundingClientRect().bottom <= 0) return false;
  const { box, page: old } = copy(from, true);
  // where it is now: halfway through opening, or fully open
  const was = [from, hero, ...Object.values(parts(hero, '.ks-large', '.ks-block-title'))].map((e) => {
    const s = e && getComputedStyle(e);
    return s ? { clipPath: s.clipPath, transform: s.transform, boxShadow: s.boxShadow } : null;
  });
  flushSync(update);
  scrollTo({ top: familyAt });
  const block = blockOf(path);
  const end = () => drop(box);
  if (!block) {
    const a = play(old, [{ opacity: 1 }, { opacity: 0 }], 200, { fill: 'both' });
    if (a) void a.finished.then(end, end); else end();
    return true;
  }
  const all = folded(old, block).map(([e, k]) => {
    const at = e === old ? 0 : e.classList.contains('ks-hero') ? 1 : e.classList.contains('ks-large') ? 2 : e.classList.contains(TWIN) ? -1 : 3;
    const now = opened(e, k);
    for (const p of Object.keys(k)) { const v = was[at]?.[p as 'transform']; if (v && v !== 'none') now[p] = v; }
    return play(e, [together(now, 0), together(k, 1)], MS, { easing: EASE, fill: 'both' });
  });
  play(old.querySelector('.ks-back'), [{ opacity: 1 }, { opacity: 0 }], 160, { fill: 'both' });
  void all[0]?.finished.then(end, end);
  return true;
}

/** What a page that has just unfolded shows once it has loaded comes up line by line. */
export function rise(root: ParentNode | null | undefined): void {
  if (performance.now() - openedAt > 1500) return;
  root?.querySelectorAll('.ks-quick, .ks-chips, .row').forEach((e, i) => { if (i < 12) play(e, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], 300, { delay: 60 + i * 45 }); });
}
