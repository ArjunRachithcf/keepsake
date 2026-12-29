// @vitest-environment happy-dom
// The toast (toast.tsx, slice 0.6): one at a time, 6 s or 10 s with Undo, held while pointed at or focused, read out
// politely, drawn on a page with no signed-in providers (a guest's), inside the topmost open sheet (everything outside a
// modal dialog is inert), out of the page's stretch (elastic.ts) and of the orbs' cards (orbs.ts), above the phone's
// tab bar, and still under reduced motion. Then what a new wish's toast says.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement as h, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blocksOf } from '../src/elastic';
import { currentToast, dismissToast, holdToast, layer, placeOf, startToast, toast, Toasts, TOAST_MS, UNDO_MS } from '../src/toast';
import { Sheet } from '../src/ui';
import { addedNote } from '../src/wish-form';
import { setLocale } from '../src/i18n';
import { all, keyframes, moves, names, selectors } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { act(() => dismissToast()); vi.useRealTimers(); });

describe('the toast store', () => {
  it('shows one at a time: a new one takes the place of the one shown', () => {
    const a = toast({ text: 'One' });
    const b = toast({ text: 'Two' });
    expect(currentToast()?.id).toBe(b);
    expect(currentToast()?.text).toBe('Two');
    dismissToast(a);
    expect(currentToast()?.id).toBe(b);
    dismissToast(b);
    expect(currentToast()).toBeNull();
  });

  it('stays 6 s from when it is drawn, 10 s with an Undo', () => {
    vi.useFakeTimers();
    const a = toast({ text: 'Saved.' });
    expect(currentToast()?.ms).toBe(TOAST_MS);
    expect(TOAST_MS).toBe(6000);
    vi.advanceTimersByTime(20_000);
    expect(currentToast()?.id).toBe(a); // not drawn yet: its time has not started
    startToast(a);
    startToast(a); // once
    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(currentToast()?.id).toBe(a);
    vi.advanceTimersByTime(1);
    expect(currentToast()).toBeNull();

    const b = toast({ text: 'Said no.', undo: () => undefined });
    expect(currentToast()?.ms).toBe(UNDO_MS);
    expect(UNDO_MS).toBe(10_000);
    startToast(b);
    vi.advanceTimersByTime(9999);
    expect(currentToast()?.id).toBe(b);
    vi.advanceTimersByTime(1);
    expect(currentToast()).toBeNull();
  });

  it('stops its time while held, and goes on from where it was', () => {
    vi.useFakeTimers();
    const a = toast({ text: 'Saved.' });
    startToast(a);
    vi.advanceTimersByTime(4000);
    holdToast(a, true);
    vi.advanceTimersByTime(60_000);
    expect(currentToast()?.id).toBe(a);
    holdToast(a, false);
    vi.advanceTimersByTime(1999);
    expect(currentToast()?.id).toBe(a);
    vi.advanceTimersByTime(1);
    expect(currentToast()).toBeNull();
  });

  it('goes in the topmost sheet that is not leaving, and waits while one above that place leaves', () => {
    const a = document.createElement('dialog'), b = document.createElement('dialog');
    expect(placeOf([])).toEqual({ el: null, wait: false });
    expect(placeOf([{ el: a, leaving: false }])).toEqual({ el: a, wait: false });
    expect(placeOf([{ el: a, leaving: false }, { el: b, leaving: false }])).toEqual({ el: b, wait: false });
    expect(placeOf([{ el: a, leaving: false }, { el: b, leaving: true }])).toEqual({ el: a, wait: true });
    expect(placeOf([{ el: b, leaving: true }])).toEqual({ el: null, wait: true });
  });
});

describe('the toast on the page', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });
  const regions = () => [...document.querySelectorAll<HTMLElement>('.ks-toasts')];
  const shown = () => document.querySelector<HTMLElement>('.ks-toast');
  /** A toast is placed a frame after it is asked for. */
  const frame = () => act(() => new Promise<void>((r) => setTimeout(r, 40)));

  it('is drawn with no provider at all (a guest\'s page), in a polite live region that is there before it', async () => {
    act(() => root.render(h(Toasts)));
    expect(regions()).toHaveLength(1);
    const region = regions()[0]!;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.parentElement).toBe(document.body);
    expect(region.textContent).toBe('');
    act(() => { toast({ text: 'Added to Robin’s birthday.' }); });
    await frame();
    expect(regions()[0]).toBe(region);
    expect(region.textContent).toContain('Added to Robin’s birthday.');
    // it never takes the focus
    expect(region.contains(document.activeElement)).toBe(false);
  });

  it('runs its action or its Undo once, and goes', async () => {
    const log: string[] = [];
    act(() => root.render(h(Toasts)));
    act(() => { toast({ text: 'Added.', action: { label: 'See', run: () => log.push('see') } }); });
    await frame();
    const see = [...shown()!.querySelectorAll('button')].find((b) => b.textContent === 'See')!;
    act(() => see.click());
    expect(log).toEqual(['see']);
    expect(currentToast()).toBeNull();
    act(() => { toast({ text: 'Said no.', undo: () => log.push('undo') }); });
    await frame();
    const undo = [...shown()!.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!;
    act(() => undo.click());
    expect(log).toEqual(['see', 'undo']);
    expect(currentToast()).toBeNull();
  });

  it('goes by itself after its time, and is held while the pointer is on it', () => {
    vi.useFakeTimers();
    act(() => root.render(h(Toasts)));
    act(() => { toast({ text: 'Saved.' }); });
    act(() => { vi.advanceTimersByTime(40); });
    expect(shown()?.textContent).toContain('Saved.');
    act(() => { shown()!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); shown()!.dispatchEvent(new PointerEvent('pointerenter')); });
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(currentToast()?.text).toBe('Saved.');
    act(() => { shown()!.dispatchEvent(new PointerEvent('pointerout', { bubbles: true })); shown()!.dispatchEvent(new PointerEvent('pointerleave')); });
    act(() => { vi.advanceTimersByTime(TOAST_MS); });
    expect(currentToast()).toBeNull();
    // it fades out, then is gone
    expect(shown()?.classList.contains('is-leaving')).toBe(true);
    act(() => { vi.advanceTimersByTime(250); });
    expect(shown()).toBeNull();
  });

  function WithSheet({ open }: { open: boolean }) {
    return h('div', null, h(Toasts), h(Sheet, { title: 'A link', open, onClose: () => undefined }, h('p', null, 'The address')));
  }

  it('is drawn inside an open sheet, where it can be seen, heard and pressed, and in Tab\'s round', async () => {
    act(() => root.render(h(WithSheet, { open: true })));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    const dialog = document.querySelector('dialog.ks-dialog')!;
    const inSheet = dialog.querySelector(':scope > .ks-toasts')!;
    expect(inSheet.getAttribute('role')).toBe('status');
    act(() => { toast({ text: 'Link made for Godmother.', undo: () => undefined }); });
    await frame();
    expect(inSheet.textContent).toContain('Link made for Godmother.');
    expect(document.body.querySelector(':scope > .ks-toasts')!.textContent).toBe('');
    // the toast's Undo is the last stop of Tab's round in the sheet: Shift+Tab from the first control reaches it, Tab from it wraps
    const close = dialog.querySelector<HTMLButtonElement>('.sheet-close')!;
    const tab = (el: Element, shiftKey: boolean) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })); });
    close.focus();
    tab(close, true);
    expect(document.activeElement?.textContent).toBe('Undo');
    tab(document.activeElement!, false);
    expect(document.activeElement).toBe(close);
  });

  it('stays in a sheet that leaves until it is gone, then moves to the page without coming in again; a new one waits for it', async () => {
    act(() => root.render(h(WithSheet, { open: true })));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    const dialog = document.querySelector('dialog.ks-dialog')!;
    act(() => { toast({ text: 'Saved.' }); });
    await frame();
    act(() => root.render(h(WithSheet, { open: false })));
    expect(dialog.querySelector('.ks-toast')?.textContent).toContain('Saved.');
    await act(() => new Promise<void>((r) => setTimeout(r, 500)));
    expect(document.querySelector('dialog.ks-dialog')).toBeNull();
    const moved = document.body.querySelector(':scope > .ks-toasts > .ks-toast')!;
    expect(moved.textContent).toContain('Saved.');
    expect(moved.classList.contains('is-moved')).toBe(true);
    // read out once: the moved toast is beside the page's live region, not in it, and stays out of it as it fades
    const live = document.body.querySelector(':scope > .ks-toasts[role="status"]')!;
    expect(live.textContent).toBe('');
    expect(moved.parentElement!.hasAttribute('role')).toBe(false);
    act(() => dismissToast());
    expect(live.textContent).toBe('');
    expect(document.body.querySelector('.ks-toast.is-leaving')?.closest('[role="status"]')).toBeNull();
    await act(() => new Promise<void>((r) => setTimeout(r, 300)));
    expect(document.querySelector('.ks-toast')).toBeNull();

    // a new toast while a sheet leaves: drawn nowhere (the page is still inert) until the sheet is gone
    act(() => root.render(h(WithSheet, { open: true })));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    act(() => root.render(h(WithSheet, { open: false })));
    act(() => { toast({ text: 'Sizes and likes saved.' }); });
    await frame();
    expect(document.body.textContent).not.toContain('Sizes and likes saved.');
    await act(() => new Promise<void>((r) => setTimeout(r, 500)));
    const fresh = document.body.querySelector(':scope > .ks-toasts > .ks-toast')!;
    expect(fresh.textContent).toContain('Sizes and likes saved.');
    expect(fresh.classList.contains('is-moved')).toBe(false);

    // asked for as its sheet is told to close (a Save that closes the sheet): never drawn in the sheet that leaves
    act(() => root.render(h(WithSheet, { open: true })));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    act(() => { toast({ text: 'Added to your wishes for any time.' }); root.render(h(WithSheet, { open: false })); });
    await frame();
    expect(document.querySelector('dialog.ks-dialog .ks-toast')).toBeNull();
    await act(() => new Promise<void>((r) => setTimeout(r, 500)));
    const after = document.body.querySelector(':scope > .ks-toasts > .ks-toast')!;
    expect(after.textContent).toContain('Added to your wishes for any time.');
    expect(after.classList.contains('is-moved')).toBe(false);
  });

  it('goes when a sheet opens: never carried over a new sheet\'s Back button, and its See never runs behind a sheet', async () => {
    const log: string[] = [];
    act(() => root.render(h(WithSheet, { open: false })));
    act(() => { toast({ text: 'Added to Sam’s birthday.', action: { label: 'See', run: () => log.push('see') } }); });
    await frame();
    expect(document.body.querySelector(':scope > .ks-toasts .ks-toast')?.textContent).toContain('Added to Sam’s birthday.');
    act(() => root.render(h(WithSheet, { open: true })));
    await frame();
    expect(currentToast()).toBeNull();
    expect(document.querySelector('dialog.ks-dialog .ks-toast')).toBeNull();
    expect(document.querySelector('.ks-toast:not(.is-leaving)')).toBeNull();
    expect(log).toEqual([]);
    // one asked for while the sheet is open is drawn in it, as before
    act(() => { toast({ text: 'Link made for Godmother.' }); });
    await frame();
    expect(document.querySelector('dialog.ks-dialog > .ks-toasts[role="status"] .ks-toast')?.textContent).toContain('Link made for Godmother.');
  });

  it('is out of the page\'s stretch and of the orbs\' cards', async () => {
    const main = document.createElement('main');
    main.id = 'main';
    main.className = 'ks-auth has-orbs';
    main.innerHTML = '<section class="has-orbs"><p>Words</p></section>';
    document.body.append(main);
    act(() => root.render(h(Toasts)));
    act(() => { toast({ text: 'Saved.' }); });
    await frame();
    const region = regions()[0]!;
    expect(region.closest('#main, .has-orbs')).toBeNull();
    // a drag that starts on it stretches nothing (elastic.ts leaves [data-elastic="off"] alone)
    expect(shown()!.closest('[data-elastic="off"]')).toBe(region);
    expect(blocksOf(document.scrollingElement as HTMLElement, 'y')).not.toContain(region);
    expect(blocksOf(document.scrollingElement as HTMLElement, 'y').some((b) => region.contains(b))).toBe(false);
  });

  it('forgets a sheet that unmounts while open', async () => {
    function Gone() { const [on] = useState(true); return on ? h(Sheet, { title: 'x', open: true, onClose: () => undefined }) : null; }
    act(() => root.render(h('div', null, h(Toasts), h(Gone))));
    await act(() => new Promise<void>((r) => setTimeout(r, 30)));
    expect(document.querySelector('dialog .ks-toasts')).not.toBeNull();
    act(() => root.render(h('div', null, h(Toasts))));
    expect(placeOf()).toEqual({ el: null, wait: false });
    act(() => { toast({ text: 'Saved.' }); });
    await frame();
    expect(document.body.querySelector(':scope > .ks-toasts')!.textContent).toContain('Saved.');
  });

  it('keeps layer() idempotent', () => {
    const d = document.createElement('dialog');
    layer(d, 'open');
    layer(d, 'leaving');
    layer(d, 'leaving');
    expect(placeOf()).toEqual({ el: null, wait: true });
    layer(d, 'gone');
    expect(placeOf()).toEqual({ el: null, wait: false });
  });
});

describe('the toast in the stylesheet', () => {
  const on = (sel: string) => all.filter((r) => selectors(r.sel).includes(sel));
  const PREFIX = ':root:not([data-motion="reduce"])';
  const calm = (r: { at: string[] }) => r.at.some((a) => /prefers-reduced-motion:\s*no-preference/.test(a));

  it('is fixed, above everything on the page, out of the pointer\'s way but for itself', () => {
    const r = on('.ks-toasts')[0]!;
    expect(r.at).toEqual([]);
    expect(r.body).toMatch(/position:\s*fixed/);
    expect(r.body).toMatch(/z-index:\s*var\(--z-toast\)/);
    expect(r.body).toMatch(/pointer-events:\s*none/);
  });

  it('sits above the phone\'s tab bar (its 20 px gap and 60 px height) at the px breakpoint, and at the top of a sheet', () => {
    const bar = all.find((r) => r.sel === '.ks-tabbar' && r.at.includes('@media (max-width: 640px)') && /bottom:/.test(r.body))!;
    const gap = Number(/bottom:\s*calc\((\d+)px/.exec(bar.body)![1]), height = Number(/height:\s*(\d+)px/.exec(bar.body)![1]);
    const above = all.find((r) => r.sel === ':root:has(.ks-tabbar) .ks-toasts')!;
    expect(above.at).toEqual(['@media (max-width: 640px)']);
    expect(Number(/inset-block-end:\s*calc\((\d+)px/.exec(above.body)![1])).toBeGreaterThanOrEqual(gap + height + 8);
    const sheet = all.find((r) => r.sel === ':root dialog.ks-dialog > .ks-toasts')!;
    expect(sheet.at).toEqual(['@media (max-width: 640px)']);
    expect(sheet.body).toMatch(/inset-block:\s*calc\(12px[^;]*\)\s+auto/);
  });

  it('in a full sheet on a phone, sits below its head, never over the Back button', () => {
    const head = all.find((r) => r.sel === '.ks-full .sheet-head')!;
    const top = Number(/padding:\s*calc\((\d+)px/.exec(head.body)![1]);
    const back = all.find((r) => r.sel === '.ks-full .sheet-head .icon-btn')!;
    const size = Number(/height:\s*(\d+)px/.exec(back.body)![1]);
    const full = all.find((r) => r.sel === ':root dialog.ks-dialog:has(> .sheet.ks-full) > .ks-toasts')!;
    expect(full.at).toEqual(['@media (max-width: 640px)']);
    expect(Number(/inset-block-start:\s*calc\((\d+)px/.exec(full.body)![1])).toBeGreaterThanOrEqual(top + size + 8);
  });

  it('is laid out with logical properties (slice 0.7: a right-to-left page needs nothing more)', () => {
    const mine = all.filter((r) => selectors(r.sel).some((s) => /\.ks-toast/.test(s)));
    expect(mine.length).toBeGreaterThan(4);
    for (const r of mine) {
      expect(r.body, r.sel).not.toMatch(/(^|[;\s])(left|right|top|bottom|(margin|padding)-(left|right|top|bottom))\s*:/);
      expect(r.body, r.sel).not.toMatch(/translateX/);
      // a shorthand with a different start and end (four values, or three) is a physical one
      expect(r.body, r.sel).not.toMatch(/(^|[;\s])(margin|padding)\s*:\s*[^;\s]+\s+[^;\s]+\s+[^;\s]+/);
    }
  });

  it('moves only under no-preference and without data-motion="reduce", by transform and opacity, and not again when moved', () => {
    const moving = all.filter((r) => selectors(r.sel).some((s) => s.includes('.ks-toast')) && /(^|;)\s*animation(-name)?\s*:/.test(r.body));
    const named = moving.filter((r) => names(r.body).length || /animation-name/.test(r.body));
    expect(named.length).toBeGreaterThanOrEqual(3);
    for (const r of named) {
      expect(calm(r), r.sel).toBe(true);
      for (const s of selectors(r.sel)) expect(s.startsWith(PREFIX), s).toBe(true);
    }
    // outside those rules, the kit's own toast animation is switched off
    expect(on('.toast.ks-toast').some((r) => r.at.length === 0 && /animation:\s*none/.test(r.body))).toBe(true);
    expect(on(`${PREFIX} .toast.ks-toast.is-moved`).some((r) => /animation:\s*none/.test(r.body))).toBe(true);
    for (const k of ['ks-toast-in', 'ks-toast-drop', 'ks-toast-out']) {
      expect(keyframes(k), k).toHaveLength(1);
      for (const p of moves(k)) expect(['transform', 'opacity'], `${k}: ${p}`).toContain(p);
    }
  });
});

describe('what a new wish\'s toast says', () => {
  const people: Record<string, string> = { me: 'Anne', robin: 'Robin', papa: 'Papa', maman: 'Maman', boss: 'Sam' };
  const who = (id: string) => ({ me: id === 'me', name: people[id] ?? 'Someone' });
  const base = { me: { id: 'me', role: 'adult' as const }, people: [{ id: 'me', role: 'adult' as const }, { id: 'boss', role: 'admin' as const }, { id: 'papa', role: 'adult' as const }], who, forName: 'Any time', forId: '' };

  it('says where your wish went, with the way there', () => {
    expect(addedNote({ ...base, personId: 'me', owner: { role: 'adult', managers: [] }, keeps: true, forId: 'c1', forName: 'Robin’s birthday' }))
      .toEqual({ text: 'Added to Robin’s birthday.', to: '/wishes/c1' });
    expect(addedNote({ ...base, personId: 'me', owner: { role: 'adult', managers: [] }, keeps: true }))
      .toEqual({ text: 'Added to your wishes for any time.', to: '/wishes/any' });
    expect(addedNote({ ...base, personId: 'robin', owner: { role: 'kid', managers: ['me'] }, keeps: true }))
      .toEqual({ text: 'Added to Robin’s wishes.', to: '/family/robin' });
  });

  it('says who says yes or no to a suggestion: the person, or a kid\'s parents (or the admins), never the suggester', () => {
    expect(addedNote({ ...base, personId: 'papa', owner: { role: 'adult', managers: [] }, keeps: false })).toEqual({ text: 'Suggested. Papa says yes or no.' });
    // a kid's yes alone does not list it (wishes.ts: it then waits for a parent), so a kid is not named as deciding
    expect(addedNote({ ...base, personId: 'robin', owner: { role: 'kid', managers: ['papa', 'maman'] }, keeps: false })).toEqual({ text: 'Suggested. Papa or Maman says yes or no.' });
    // a kid with no parent: to an admin, the other admins decide; to anyone else nobody is named, as the kid's parents
    // may be in a circle they are not in (slice 4.2)
    const asAdmin = { ...base, me: { id: 'me', role: 'admin' as const }, people: base.people.map((p) => (p.id === 'me' ? { ...p, role: 'admin' as const } : p)) };
    expect(addedNote({ ...asAdmin, personId: 'robin', owner: { role: 'kid', managers: [] }, keeps: false })).toEqual({ text: 'Suggested. Sam says yes or no.' });
    expect(addedNote({ ...base, personId: 'robin', owner: { role: 'kid', managers: [] }, keeps: false })).toEqual({ text: 'Suggested. A grown-up who looks after Robin’s list says yes before it joins it.' });
    expect(addedNote({ ...base, me: { id: 'kim', role: 'kid' }, personId: 'robin', owner: { role: 'kid', managers: ['papa'] }, keeps: false })?.text).toBe('Suggested. Papa says yes or no.');
  });

  it('names no one when nobody can be named for a kid, rather than a gap where the name goes', async () => {
    // a household with no admin, and a kid with no parents chosen
    const noAdmin = { ...base, people: base.people.filter((p) => p.role !== 'admin') };
    const none = addedNote({ ...noAdmin, personId: 'robin', owner: { role: 'kid', managers: [] }, keeps: false });
    expect(none).toEqual({ text: 'Suggested. A grown-up who looks after Robin’s list says yes before it joins it.' });
    // only kids chosen as parents: they manage no one on the server, so nobody is left to name
    const kids = { ...base, people: [...base.people, { id: 'kim', role: 'kid' as const }] };
    expect(addedNote({ ...kids, personId: 'robin', owner: { role: 'kid', managers: ['kim'] }, keeps: false })?.text).toBe(none!.text);
    expect(none!.text).not.toMatch(/\.\s{2}|\.\s+says/);
    await setLocale('fr');
    try {
      expect(addedNote({ ...noAdmin, personId: 'robin', owner: { role: 'kid', managers: [] }, keeps: false })?.text)
        .toBe('Suggestion envoyée. Il faut le oui d’un adulte qui s’occupe de la liste de Robin avant qu’elle la rejoigne.');
    } finally { await setLocale('en'); }
  });

  it('a kid\'s own wish is sent to whoever says yes, named (slice 5.1b), and speaks French in French', async () => {
    const kid = { ...base, me: { id: 'me', role: 'kid' as const }, personId: 'me', keeps: true };
    expect(addedNote({ ...kid, owner: { role: 'kid', managers: ['papa'] } })).toEqual({ text: 'Sent! Papa will have a look.', to: '/' });
    expect(addedNote({ ...kid, people: [...base.people, { id: 'maman', role: 'adult' }], owner: { role: 'kid', managers: ['papa', 'maman'] } })?.text).toBe('Sent! Papa or Maman will have a look.');
    // no parent chosen: the admins decide, whom a kid is not told by name
    expect(addedNote({ ...kid, owner: { role: 'kid', managers: [] } })?.text).toBe('Sent! A grown-up who looks after your list will have a look.');
    await setLocale('fr');
    try {
      expect(addedNote({ ...kid, owner: { role: 'kid', managers: ['papa'] } })?.text).toBe('Envoyé\u00a0! Papa va y jeter un œil.');
      expect(addedNote({ ...base, personId: 'robin', owner: { role: 'kid', managers: ['papa', 'maman'] }, keeps: false })?.text).toBe('Suggestion envoyée. Papa ou Maman dit oui ou non.');
      expect(addedNote({ ...base, personId: 'anne2', owner: { role: 'kid', managers: ['me'] }, keeps: true, who: () => ({ me: false, name: 'Anne' }) })?.text).toBe('Ajouté aux souhaits d’Anne.');
    } finally { await setLocale('en'); }
  });
});

describe('where a save says what it did', () => {
  // Each save point, once its call has answered: the call and its toast on one line, the toast after the call, so a save
  // that fails says nothing and a removed toast is caught here. (A new wish's toast is shown working in
  // add-and-when.test.ts.)
  const src = (f: string) => readFileSync(join(import.meta.dirname, '../src', f), 'utf8');
  const after = (f: string, call: string, key: string) => {
    const line = src(f).split('\n').find((l) => l.includes(call) && l.includes(`t('${key}'`));
    expect(line, `${f}: ${call} then ${key}`).toBeDefined();
    expect(line!.indexOf(`toast({ text: t('${key}'`), `${f}: ${key}`).toBeGreaterThan(line!.indexOf(call));
  };

  it('sizes and likes, a birthday, the household\'s currency', () => {
    after('pages/Person.tsx', '/profile`, { method: \'PUT\'', 'toast.profileSaved');
    after('birthday.tsx', '/birthday`, { method: \'PUT\'', 'toast.birthdaySaved');
    after('pages/HouseholdPage.tsx', 'api(\'/household\', { method: \'PATCH\'', 'toast.currencySaved');
  });

  it('a link made (share and draw), a new address, a link kept longer', () => {
    after('links.tsx', '/links`, { method: \'POST\'', 'toast.linkMade');
    after('links.tsx', 'api<GuestLinkMade>(make.url', 'toast.linkMade');
    after('links.tsx', '/address`, { method: \'POST\'', 'toast.addressMade');
    after('links.tsx', '/keep`, { method: \'POST\'', 'toast.linkKept');
  });
});
