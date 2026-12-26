// @vitest-environment happy-dom
// The tolerant shell (slice 0.8): a newer server may send a notice kind or a wish state this release does not know, to a
// page the service worker kept or a tab left open across a release. Such a notice or wish renders nothing; the known
// ones around it render as before, and nothing throws.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household, Notice, Wish } from '../src/api';
import { HouseholdContext } from '../src/household';
import { NoticesGroup, noticeText } from '../src/notify';
import { listsOf } from '../src/pages/MyWishes';
import { knownState, knownWishes, WishRow } from '../src/wish';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

const me = { id: 'p_alex', name: 'Alex', role: 'adult', managers: [], signsIn: true };
const robin = { ...me, id: 'p_robin', name: 'Robin' };
const household = { me, people: [me, robin], currency: 'CHF', addFromLink: true, mode: 'standalone', timeZone: 'UTC' } as unknown as Household;
const notice = (id: string, kind: string, read = false) =>
  ({ id, kind, read, on: '2026-12-20', guest: null, celebration: null, person: { id: 'p_robin', name: 'Robin' }, question: null, by: null }) as unknown as Notice;
const wish = (id: string, state: string, name: string) =>
  ({ id, personId: 'p_robin', celebrationId: null, name, link: null, priceMinor: null, priceCurrency: null, quantity: 1, note: null, mostWanted: false,
    picture: null, state, addedBy: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', canEdit: false, canApprove: false }) as unknown as Wish;

let root: Root;
let notices: Notice[];
const errors: unknown[] = [];
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  vi.stubGlobal('fetch', async () => ({ status: 200, ok: true, json: async () => ({ notices, unread: notices.filter((n) => !n.read).length }) }));
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { errors.push(a); });
  errors.length = 0;
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const show = (el: ReturnType<typeof h>) => act(() => root.render(h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, el)));

describe('a notice of a kind this release does not know', () => {
  it('has no text', () => {
    expect(noticeText(notice('n1', 'x'), () => false)).toBeNull();
    expect(noticeText(notice('n2', 'thanked'), () => false)?.text).toBe('Robin thanked you');
  });

  it('renders nothing, and is not counted as new', async () => {
    notices = [notice('n1', 'x'), notice('n2', 'thanked')];
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(20);
    expect(document.body.textContent).toContain('Robin thanked you');
    expect(document.body.textContent).toContain('New · 1');
    expect(document.querySelectorAll('li[data-row]')).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it('alone, shows no group at all', async () => {
    notices = [notice('n1', 'x')];
    show(h('ul', null, h(NoticesGroup, { refresh: 0 })));
    await wait(20);
    expect(document.body.textContent).toBe('');
    expect(errors).toEqual([]);
  });
});

describe('a wish of a state this release does not know', () => {
  it('is not a known state', () => {
    expect(knownState('x')).toBe(false);
    expect(knownState('toString')).toBe(false);
    for (const s of ['listed', 'awaiting_parent', 'suggested']) expect(knownState(s)).toBe(true);
  });

  it('renders nothing, and the wishes around it render as before', () => {
    show(h('ul', null,
      h(WishRow, { wish: wish('w1', 'x', 'A tombstone'), celebrations: [], onChanged: () => undefined }),
      h(WishRow, { wish: wish('w2', 'listed', 'A red kite'), celebrations: [], onChanged: () => undefined }),
      h(WishRow, { wish: wish('w3', 'awaiting_parent', 'A drum'), celebrations: [], onChanged: () => undefined })));
    expect(document.body.textContent).not.toContain('A tombstone');
    expect(document.body.textContent).toContain('A red kite');
    // this household has no admin and Robin no parents, so the tag names nobody (slice 1.3)
    expect(document.body.textContent).toContain('Waiting for a grown-up');
    expect(document.querySelectorAll('li[data-row]')).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it('is in no list, count or name of the lists', () => {
    const ws = [wish('w1', 'x', 'A tombstone'), wish('w2', 'listed', 'A red kite')];
    expect(knownWishes(ws).map((w) => w.id)).toEqual(['w2']);
    const lists = listsOf({ celebrations: [], wishes: ws });
    expect(lists.map((l) => [l.id, l.wishes.map((w) => w.name)])).toEqual([['any', ['A red kite']]]);
  });
});
