// @vitest-environment happy-dom
// Pictures first (slice 5.7): "Show {kid} their list" (its route, its screen of pictures and names, Back that stays and a
// corner held for two seconds to leave), a kid's list read by their keeper with pictures that open large, the hourglass
// on a kid's own waiting wish, and a thank-you's photo or drawing. Fictional names only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, ShowList, Thanks, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { ThankYou } from '../src/notify';
import { ThanksPicture, WishPicture } from '../src/picture';
import { HoldToLeave, LEAVE_MS, Show } from '../src/pages/Show';
import { move, parse, pathOf, place, useRouter } from '../src/router';
import { WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
const wait = (ms: number) => act(() => new Promise<void>((ok) => setTimeout(ok, ms)));

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true, ownPhotos: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne'], signsIn: false, ownPhotos: false };
const household = (me: typeof anne) => ({ me, people: [anne, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const LIST: ShowList = {
  person: { id: 'p_ada', name: 'Ada' },
  wishes: [
    { id: 'w_kite', name: 'A red kite', picture: 'pic1', mostWanted: true, waiting: false },
    { id: 'w_drum', name: 'A drum', picture: null, mostWanted: false, waiting: true },
  ],
};

let root: Root;
let asked: string[];
let calls: { method: string; path: string; body: unknown }[];
beforeEach(() => {
  document.body.innerHTML = '';
  root = createRoot(document.body.appendChild(document.createElement('div')));
  asked = []; calls = [];
  vi.stubGlobal('IntersectionObserver', class { constructor(private f: (es: { isIntersecting: boolean }[]) => void) {} observe() { this.f([{ isIntersecting: true }]); } disconnect() {} });
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const path = url.replace(/^\/api/, '');
    const method = init?.method ?? 'GET';
    asked.push(`${method} ${path}`);
    if (method !== 'GET') calls.push({ method, path, body: init?.body ? JSON.parse(init.body) : null });
    const body = path === '/people/p_ada/show' ? LIST : path.endsWith('/picture') ? { image: 'data:image/jpeg;base64,AA' } : {};
    return { status: 200, ok: true, type: 'basic', json: async () => body };
  });
});
afterEach(async () => { act(() => root.unmount()); vi.unstubAllGlobals(); setReader({ kid: false }); await setLocale('en'); history.replaceState(null, '', '/'); });
const render = (me: typeof anne, el: React.ReactElement) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, el)));

describe('"Show {kid} their list": its place', () => {
  it('is /show/{id}, one step past the kid\'s page; without whose, the family', () => {
    expect(parse('/show/p_ada')).toEqual({ tab: 'show', person: 'p_ada' });
    expect(parse('/show')).toEqual({ tab: 'family' });
    expect(parse('/show/../x')).toEqual({ tab: 'family' });
    expect(pathOf({ tab: 'show', person: 'p_ada' })).toBe('/show/p_ada');
    expect(place('/show/p_ada')).toEqual({ section: 'family', depth: 2 });
    expect([move('/family/p_ada', '/show/p_ada'), move('/show/p_ada', '/family/p_ada')]).toEqual(['push', 'pop']);
  });
});

describe('"Show {kid} their list": the screen', () => {
  it('shows each wish as a big picture with its name, the star and the hourglass, and nothing else', async () => {
    history.pushState(null, '', '/show/p_ada');
    render(anne, h(Show, { id: 'p_ada', arrival: 'push', leave: () => undefined }));
    await wait(20);
    expect(asked).toContain('GET /people/p_ada/show');
    expect(text(document.querySelector('h1'))).toBe('Ada’s wishes');
    const cards = [...document.querySelectorAll('.ks-show-card')];
    expect(cards.map((c) => text(c.querySelector('.ks-show-name')))).toEqual(['A red kite', 'A drumWaiting for a yes']);
    expect(cards[0]!.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,AA');
    expect(cards[0]!.querySelector('.ks-star')).not.toBeNull();
    // the drum has no picture: its first letter, big
    expect(text(cards[1]!.querySelector('.ks-pic.is-blank'))).toBe('A');
    expect(cards[1]!.classList.contains('is-waiting')).toBe(true);
    // no tab bar, no Back link, no price or giver: only the way out in the corner
    expect(document.querySelectorAll('a, nav').length).toBe(0);
    expect([...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Hold for two seconds to go back']);
  });

  it('keeps Back here: an entry of its own on top, put back when Back takes it', async () => {
    history.pushState(null, '', '/show/p_ada');
    const before = history.length;
    render(anne, h(Show, { id: 'p_ada', arrival: 'push', leave: () => undefined }));
    await wait(10);
    expect(history.length).toBe(before + 1);
    expect(history.state).toEqual({ 'keepsake-show': 'p_ada' });
    // Back: the entry below it, still this page; the guard is put back
    history.replaceState(null, '', '/show/p_ada');
    act(() => { dispatchEvent(new PopStateEvent('popstate')); });
    expect(history.state).toEqual({ 'keepsake-show': 'p_ada' });
  });

  it('leaves only after the corner is held for two seconds, back to the kid\'s page the way it came', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const left: string[] = [];
      render(anne, h(Show, { id: 'p_ada', arrival: 'push', leave: (how: string, to: string) => left.push(`${how} ${to}`) }));
      const corner = document.querySelector<HTMLButtonElement>('.ks-show-leave')!;
      // a tap, or a press let go too soon, does nothing
      act(() => { corner.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); });
      expect(corner.classList.contains('is-holding')).toBe(true);
      act(() => { vi.advanceTimersByTime(LEAVE_MS - 100); corner.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
      act(() => { vi.advanceTimersByTime(500); });
      expect(left).toEqual([]);
      act(() => { corner.click(); });
      expect(left).toEqual([]);
      // held two seconds: out, back past this page's own entry
      act(() => { corner.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); });
      act(() => { vi.advanceTimersByTime(LEAVE_MS); });
      expect(left).toEqual(['back /family/p_ada']);
      // with the keyboard: Enter held down
      act(() => { corner.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })); });
      act(() => { vi.advanceTimersByTime(LEAVE_MS); });
      expect(left).toEqual(['back /family/p_ada', 'back /family/p_ada']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opened here first (or reloaded), it goes back over its own entry and puts the kid\'s page in the place of the one under it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const left: string[] = [];
      history.replaceState(null, '', '/show/p_ada');
      render(anne, h(Show, { id: 'p_ada', arrival: 'first', leave: (how: string, to: string) => left.push(`${how} ${to}`) }));
      expect(history.state).toEqual({ 'keepsake-show': 'p_ada' });
      const corner = document.querySelector<HTMLButtonElement>('.ks-show-leave')!;
      act(() => { corner.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); vi.advanceTimersByTime(LEAVE_MS); });
      // not 'replace': that would swap only its own entry and leave /show under the kid's page, for Back to open again (5.7 review)
      expect(left).toEqual(['over /family/p_ada']);
      // without its own entry on top (none could be kept), the kid's page in its place
      history.replaceState(null, '', '/family');
      render(anne, h(Show, { id: 'p_ada', arrival: 'first', leave: (how: string, to: string) => left.push(`${how} ${to}`) }));
      act(() => { document.querySelector<HTMLButtonElement>('.ks-show-leave')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); vi.advanceTimersByTime(LEAVE_MS); });
      expect(left).toEqual(['over /family/p_ada', 'replace /family/p_ada']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('back over its own entry: the entry Back lands on becomes the kid\'s page, which moves in as Back does, and Back never reaches Show again', () => {
    // as opened first: [/show/p_ada, /show/p_ada + its guard]
    history.replaceState(null, '', '/show/p_ada');
    let seen: ReturnType<typeof useRouter> | null = null;
    function Probe() { seen = useRouter(); return null; }
    render(anne, h(Probe));
    act(() => seen!.go('/show/p_ada'));
    history.pushState({ 'keepsake-show': 'p_ada' }, '', '/show/p_ada');
    const length = history.length;
    const back = vi.spyOn(history, 'back').mockImplementation(() => {
      // the browser: the entry under the guard, then popstate
      history.replaceState(null, '', '/show/p_ada');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    try {
      act(() => seen!.backThen('/family/p_ada'));
      expect(back).toHaveBeenCalledTimes(1);
      expect([location.pathname, history.state, history.length]).toEqual(['/family/p_ada', null, length]);
      expect([seen!.path, seen!.arrival]).toEqual(['/family/p_ada', 'pop']);
      // a later Back is a plain one again
      history.replaceState(null, '', '/family');
      act(() => { dispatchEvent(new PopStateEvent('popstate')); });
      expect([location.pathname, seen!.path]).toEqual(['/family', '/family']);
    } finally {
      back.mockRestore();
    }
  });

  it('the hold reads the same in French; its ring stays still under reduced motion, the hold does not', async () => {
    await setLocale('fr');
    expect(renderToStaticMarkup(h(HoldToLeave, { onLeave: () => undefined }))).toContain('aria-label="Restez appuyé deux secondes pour revenir"');
    const css = readFileSync(join(import.meta.dirname, '../src/keepsake.css'), 'utf8');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.ks-show-leave\.is-holding \.ks-show-ring \{ transition: none; \} \}/);
  });
});

describe('a kid\'s list, as their keeper reads it', () => {
  const kite = { id: 'w_kite', personId: 'p_ada', name: 'A red kite', state: 'listed', canApprove: false, canEdit: true, quantity: 1, mostWanted: false, priceMinor: null, link: null, note: null, celebrationId: null, addedBy: null, gift: null, picture: 'pic1' } as unknown as Wish;
  it('a picture there opens large; with none, the letter; elsewhere it opens nothing', () => {
    const big = renderToStaticMarkup(h(WishPicture, { wish: kite, onOpen: () => undefined }));
    expect(big).toMatch(/^<button type="button" class="ks-pic is-opens" aria-label="Open the picture of A red kite">/);
    expect(renderToStaticMarkup(h(WishPicture, { wish: { ...kite, picture: null }, onOpen: () => undefined }))).toMatch(/<span class="ks-pic is-blank" aria-hidden="true">A<\/span>/);
    expect(renderToStaticMarkup(h(WishPicture, { wish: kite }))).not.toContain('button');
  });
  it('its rows are tall, and pressing the picture names the wish', async () => {
    const opened: string[] = [];
    render(anne, h('ul', null, h(WishRow, { wish: kite, celebrations: [], onChanged: () => undefined, onPicture: (w: Wish) => opened.push(w.id) })));
    await wait(10);
    expect(document.querySelector('li')!.classList.contains('is-big-pic')).toBe(true);
    act(() => { document.querySelector<HTMLButtonElement>('button.ks-pic')!.click(); });
    expect(opened).toEqual(['w_kite']);
  });
  it('a kid\'s own wish waiting for a yes carries the hourglass beside its words', async () => {
    setReader({ kid: true });
    render(ada as typeof anne, h('ul', null, h(WishRow, { wish: { ...kite, state: 'awaiting_parent' } as Wish, celebrations: [], onChanged: () => undefined })));
    await wait(10);
    expect(document.querySelector('.row-waits svg.ks-state-icon')).not.toBeNull();
    expect(text(document.querySelector('.row-waits'))).toBe('Waiting for a parent');
  });
});

describe('a thank-you\'s photo or drawing', () => {
  const thanks = (sent: Thanks['sent']) => ({ wish: { id: 'w_mug', personId: 'p_anne', name: 'A blue mug', picture: null }, celebration: null, on: '2026-11-20', from: [], sent }) as unknown as Thanks;
  it('shows with the words sent, for whoever reads them, and nothing without one', async () => {
    expect(renderToStaticMarkup(h(ThanksPicture, { wishId: 'w_mug', picture: undefined }))).toBe('');
    render(anne, h(ThankYou, { thanks: thanks({ text: 'Thank you!', on: '2026-11-21', by: null, picture: 'tp1' }), onChanged: () => undefined }));
    await wait(20);
    expect(asked).toContain('GET /wishes/w_mug/thanks/picture');
    expect(document.querySelector('.ks-pic-big.is-thanks img')?.getAttribute('alt')).toBe('The photo or drawing sent with the thank-you');
    expect(text(document.body)).toContain('Another photo or drawing');
    // taken off
    act(() => { document.querySelector<HTMLButtonElement>('.ks-pic-big.is-thanks button')!.click(); });
    await wait(10);
    expect(calls).toEqual([{ method: 'DELETE', path: '/wishes/w_mug/thanks/picture', body: null }]);
  });
  it('a kid without leave for photos is offered none; a grown-up is, before sending and after', async () => {
    setReader({ kid: true });
    render(ada as typeof anne, h(ThankYou, { thanks: thanks({ text: 'Thanks', on: '2026-11-21', by: null }), onChanged: () => undefined }));
    expect(text(document.body)).not.toContain('photo or drawing');
    setReader({ kid: false });
    render(anne, h(ThankYou, { thanks: thanks({ text: 'Thanks', on: '2026-11-21', by: null }), onChanged: () => undefined }));
    expect(text(document.body)).toContain('Add a photo or drawing');
    render(anne, h(ThankYou, { thanks: thanks(null), onChanged: () => undefined }));
    act(() => { document.querySelector<HTMLButtonElement>('button')!.click(); });
    expect(text(document.body)).toContain('Add a photo or drawing');
  });
  it('a kid with leave sends one with the words, and after them is offered no change: their parents were told once (5.7 review)', async () => {
    setReader({ kid: true });
    const mia = { ...ada, ownPhotos: true };
    render(mia as typeof anne, h(ThankYou, { thanks: thanks(null), onChanged: () => undefined }));
    act(() => { document.querySelector<HTMLButtonElement>('button')!.click(); });
    expect(text(document.body)).toMatch(/photo or drawing/);
    render(mia as typeof anne, h(ThankYou, { thanks: thanks({ text: 'Thanks', on: '2026-11-21', by: null, picture: 'tp1' }), onChanged: () => undefined }));
    await wait(20);
    // the picture sent shows, with no way to change it or take it off
    expect(document.querySelector('.ks-pic-big.is-thanks img')).not.toBeNull();
    expect(document.querySelector('.ks-pic-big.is-thanks button')).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(text(document.body)).not.toMatch(/Another photo or drawing|Add a photo or drawing/);
  });
});

describe('a kid\'s wish form asks for the picture first', () => {
  const form = async (me: typeof anne, personId: string) => {
    const { WishForm } = await import('../src/wish-form');
    const { ConfirmHost, Sheet } = await import('../src/ui');
    act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } },
      h(ConfirmHost, null, h(Sheet, { full: true, title: 'A sheet', open: true, onClose: () => undefined, children: h(WishForm, { personId, celebrations: [], onDone: () => undefined }) })))));
    await wait(20);
  };
  it('on step 1, for whoever keeps the kid\'s list: "Take a photo", from the camera', async () => {
    await form(anne, 'p_ada');
    const take = [...document.querySelectorAll('button')].find((b) => text(b) === 'Take a photo');
    expect(take).toBeDefined();
    expect(document.querySelector('input[type="file"][capture="environment"]')).not.toBeNull();
    expect(text(document.body)).toContain('Or paste a link, or say it in your own words');
    // without a photo or words, Next waits
    expect(document.querySelector<HTMLButtonElement>('button.ks-cta')!.disabled).toBe(true);
  });
  it('not on a grown-up\'s own list, nor for a kid not allowed photos of their own', async () => {
    await form(anne, 'p_anne');
    expect(text(document.body)).not.toContain('Take a photo');
    setReader({ kid: true });
    await form(ada as typeof anne, 'p_ada');
    expect(text(document.body)).not.toContain('Take a photo');
  });
});
