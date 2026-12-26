// @vitest-environment happy-dom
// The movements (spec §4): each has a plain way beside it, and what they decide (where a row lands, which day climbs,
// which gifts are still wrapped, when the countdown rolls) is decided here, without a screen.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DayPlan } from '../src/api';
import { firstToday, untilWords } from '../src/countdown';
import { counted, ranked } from '../src/days';
import { HoldToOpen } from '../src/hold';
import { MotionPick } from '../src/account';
import { currentMotion, savedMotion, setMotion } from '../src/motion';
import { inPlaces, landing, moved } from '../src/reorder';
import { FAR, follow } from '../src/swipe';
import { CountUp, Typed } from '../src/typed';
import { isWrapped, keepUnwrapped, unwrapped } from '../src/unwrap';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { localStorage.clear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });

describe('moving a wish', () => {
  const rows = [{ top: 0, height: 70 }, { top: 70, height: 100 }, { top: 170, height: 70 }];
  it('takes a place once its middle passes that row\'s', () => {
    expect(landing(rows, 0, 80)).toBe(0);
    expect(landing(rows, 0, 90)).toBe(1);
    expect(landing(rows, 0, 900)).toBe(2);
    expect(landing(rows, 2, -90)).toBe(1);
    expect(landing(rows, 2, -900)).toBe(0);
    expect(landing(rows, 1, 0)).toBe(1);
  });
  it('changes only the places of its own list in the one order over all wishes', () => {
    const part = moved(['a', 'c', 'd'], 0, 2);
    expect(part).toEqual(['c', 'd', 'a']);
    expect(inPlaces(['a', 'b', 'c', 'd', 'e'], part)).toEqual(['c', 'b', 'd', 'a', 'e']);
  });
});

describe('the days as they are answered', () => {
  type Option = DayPlan['options'][number];
  const day = (id: string, date: string, yes: string[], maybe: string[] = [], no: string[] = []): Option => ({ id, date, from: null, to: null, yes, maybe, no });
  it('counts what is being said in place of what was sent, once', () => {
    const o = counted(day('1', '2027-01-15', ['me', 'sam'], [], ['kid']), { me: 'no', kid: undefined });
    expect([o.yes, o.maybe, o.no]).toEqual([['sam'], [], ['kid', 'me']]);
  });
  it('puts the day that suits most on top, and of two alike the earlier one', () => {
    const list = [day('fri', '2027-01-15', ['a']), day('sat', '2027-01-16', ['a', 'b'], ['c']), day('thu', '2027-01-14', ['b']), day('sun', '2027-01-17', [], ['a', 'b'])];
    expect(ranked(list).map((o) => o.id)).toEqual(['sat', 'thu', 'fri', 'sun']);
  });
});

describe('a gift in its paper', () => {
  const gift = (id: string, on: string, sent: unknown = null) => ({ wish: { id }, on, sent } as Parameters<typeof isWrapped>[0]);
  it('stays unwrapped on this device, and one thanked for or long given is never wrapped', () => {
    const now = '2026-12-25';
    expect(isWrapped(gift('a', '2026-12-24'), [], now)).toBe(true);
    keepUnwrapped(['a']);
    keepUnwrapped(['a', 'b']);
    expect(unwrapped()).toEqual(['a', 'b']);
    expect(isWrapped(gift('a', '2026-12-24'), unwrapped(), now)).toBe(false);
    expect(isWrapped(gift('c', '2026-12-24', { text: 'Thanks' }), [], now)).toBe(false);
    expect(isWrapped(gift('d', '2026-11-01'), [], now)).toBe(false);
  });
  it('reads a broken store as nothing unwrapped', () => {
    localStorage.setItem('keepsake.unwrapped', '{oops');
    expect(unwrapped()).toEqual([]);
  });
});

describe('the countdown', () => {
  it('says the days, and rolls once a day', () => {
    expect([2, 1, 0].map(untilWords)).toEqual(['2 days', 'tomorrow', 'today']);
    expect(firstToday('c', '2026-12-25')).toBe(true);
    expect(firstToday('c', '2026-12-25')).toBe(false);
    expect(firstToday('c', '2026-12-26')).toBe(true);
  });
});

it('a swiped wish follows the finger, then resists, and never goes left', () => {
  expect([follow(-40), follow(60), follow(150)]).toEqual([0, 60, 120]);
  expect(FAR).toBeLessThan(110);
});

describe('holding to open', () => {
  const button = () => host.querySelector('button')!;
  const pointer = (type: string) => act(() => { button().dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0 })); });
  const click = (detail: number) => act(() => { button().dispatchEvent(new MouseEvent('click', { bubbles: true, detail })); });
  it('opens on a tap and from the keyboard, and once on a hold', async () => {
    const open = vi.fn();
    act(() => root.render(h(HoldToOpen, { onOpen: open, children: 'Tap to see who you drew' })));
    pointer('pointerdown'); pointer('pointerup'); click(1);
    expect(open).toHaveBeenCalledTimes(1);
    click(0);
    expect(open).toHaveBeenCalledTimes(2);
    pointer('pointerdown');
    await wait(900);
    expect(open).toHaveBeenCalledTimes(3);
    pointer('pointerup'); click(1);
    expect(open).toHaveBeenCalledTimes(3);
  });
  it('a slow tap opens it on letting go, once; a finger that slides off or is taken by a scroll closes it unopened', async () => {
    const open = vi.fn();
    act(() => root.render(h(HoldToOpen, { onOpen: open, children: 'Tap to see who you drew' })));
    pointer('pointerdown');
    expect(button().className).toContain('is-holding');
    await wait(400);
    pointer('pointerup'); click(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(button().className).not.toContain('is-holding');
    pointer('pointerdown');
    await wait(300);
    pointer('pointercancel');
    expect(button().className).not.toContain('is-holding');
    await wait(700);
    click(1);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

it('a name that writes itself and a price that counts up are read whole at once, and end exact', async () => {
  act(() => root.render(h('div', null, h('p', null, h(Typed, { text: 'Espresso cups' })), h('p', null, h(CountUp, { to: 12950, show: (n: number) => `CHF ${(n / 100).toFixed(2)}` })))));
  expect([...host.querySelectorAll('.sr-only')].map((x) => x.textContent)).toEqual(['Espresso cups', 'CHF 129.50']);
  await wait(1100);
  expect([...host.querySelectorAll('p')].map((x) => x.textContent)).toEqual(['Espresso cups', 'CHF 129.50']);
});

describe('the motion on this device', () => {
  afterEach(() => { delete document.documentElement.dataset.motion; });
  it('keeps Reduced in this browser and says so on <html>, which everything that moves watches; Full takes it away', () => {
    expect(savedMotion()).toBe('full');
    setMotion('reduce');
    expect(document.documentElement.dataset.motion).toBe('reduce');
    expect(savedMotion()).toBe('reduce');
    setMotion('full');
    expect(document.documentElement.dataset.motion).toBeUndefined();
    expect(savedMotion()).toBe('full');
  });
  it('shows Reduced where <html> already asks for it, even if this device never chose', () => {
    document.documentElement.dataset.motion = 'reduce';
    expect(currentMotion()).toBe('reduce');
  });
  it('leaves a data-motion="reduce" that something else set before the app started (only Reduced is applied at start)', async () => {
    const [{ readFileSync }, { join }] = await Promise.all([import('node:fs'), import('node:path')]);
    const main = readFileSync(join(import.meta.dirname, '../src/main.tsx'), 'utf8');
    expect(main).toMatch(/if \(savedMotion\(\) === 'reduce'\) setMotion\('reduce', false\)/);
    expect(main).not.toMatch(/setMotion\(savedMotion\(\)/);
  });
  it('is a switch in the account sheet: Reduced stops the motion at once', () => {
    act(() => root.render(h(MotionPick)));
    const [full, reduced] = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(full!.getAttribute('aria-checked')).toBe('true');
    act(() => reduced!.click());
    expect(reduced!.getAttribute('aria-checked')).toBe('true');
    expect(document.documentElement.dataset.motion).toBe('reduce');
    act(() => full!.click());
    expect(document.documentElement.dataset.motion).toBeUndefined();
  });
});
