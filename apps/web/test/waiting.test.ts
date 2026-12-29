// @vitest-environment happy-dom
// Suggestion outcomes, b (slice 5.1b): a kid's own wish waiting for a grown-up's yes says so at body size, as a line
// under its name naming whom it waits for, not as a small tag; a parent reading the same wish keeps the tag. In English
// and in French. Fictional names only.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Household, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { setLocale, setReader } from '../src/i18n';
import { WishRow } from '../src/wish';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');

const anne = { id: 'p_anne', name: 'Anne', role: 'adult', managers: [], signsIn: true };
const leo = { id: 'p_leo', name: 'Léo', role: 'adult', managers: [], signsIn: true };
const ada = { id: 'p_ada', name: 'Ada', role: 'kid', managers: ['p_anne', 'p_leo'], signsIn: true };
const household = (me: typeof anne) => ({ me, people: [anne, leo, ada], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'UTC', placeName: null }) as unknown as Household;
const kite = { id: 'w1', personId: 'p_ada', name: 'A red kite', state: 'awaiting_parent', canApprove: false, canEdit: true, quantity: 1, mostWanted: false, priceMinor: null, link: null, note: null, celebrationId: null, addedBy: null, gift: null } as unknown as Wish;

let root: Root;
beforeEach(() => { document.body.innerHTML = ''; const host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { act(() => root.unmount()); setReader({ kid: false }); await setLocale('en'); });
const render = (me: typeof anne, wish = kite) => act(() => root.render(h(HouseholdContext.Provider, { value: { household: household(me), reload: async () => undefined } }, h('ul', null, h(WishRow, { wish, celebrations: [], onChanged: () => undefined })))));

describe('a kid\'s own wish waiting for a yes', () => {
  it('reads as a line at body size naming whom it waits for, not as a tag', async () => {
    setReader({ kid: true });
    render(ada as typeof anne);
    expect(text(document.querySelector('.row-waits'))).toBe('Waiting for a parent');
    expect(document.querySelector('.badge')).toBeNull();
    await setLocale('fr');
    render(ada as typeof anne);
    expect(text(document.querySelector('.row-waits'))).toBe('En attente d’un parent');
  });

  it('keeps its tag for a parent, who reads it among the kid\'s wishes', () => {
    render(anne);
    expect(text(document.querySelector('.badge'))).toBe('Waiting for a parent');
    expect(document.querySelector('.row-waits')).toBeNull();
  });

  it('is at body size in the style sheet, and the home lists them under "Waiting for a yes"', () => {
    const css = readFileSync(join(import.meta.dirname, '../src/keepsake.css'), 'utf8');
    expect(css).toMatch(/\.row-waits \{ font-size: var\(--fs-body\);/);
    const home = readFileSync(join(import.meta.dirname, '../src/pages/MyWishes.tsx'), 'utf8');
    expect(home).toMatch(/<Group title=\{t\('waiting\.title'\)\} footer=\{t\('waiting\.foot'\)\}>/);
  });
});
