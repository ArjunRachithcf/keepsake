// @vitest-environment happy-dom
// Slice 1.10: a guest's "I'll get it" takes the gift on the tap, says so in a sentence and offers the day as chips (the
// day the wish is for, the person's birthday, "I don't know yet", "Another day"); no button waits disabled. A wish
// someone else is giving reads "Already taken" on the guest page, not struck through. A member keeps the calendar at the
// occasion's day, with "I don't know the day yet" as large as "Give it on …".
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuestOccasion, Wish } from '../src/api';
import { addDays, longDay, houseToday } from '../src/format';
import { GiftLine } from '../src/gift';
import { claimable, Guest, takenByOthers } from '../src/pages/Guest';
import { currentToast, dismissToast } from '../src/toast';
import { giveChips, WhenSheet } from '../src/when';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import { all } from './css-rules';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

let root: Root;
let calls: { method: string; url: string; body: unknown }[];
let answer: (method: string, url: string) => { status: number; body?: unknown };
beforeEach(() => {
  const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  calls = [];
  answer = () => ({ status: 200 });
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') calls.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
    const a = answer(method, url);
    return { status: a.status, ok: a.status < 300, json: async () => a.body ?? {} };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); dismissToast(); history.replaceState(null, '', '/'); });

const buttons = () => [...document.querySelectorAll('button')];
const button = (name: RegExp) => buttons().find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement;
const now = houseToday();
const xmas: GuestOccasion = { id: 'c_xmas', name: 'Christmas', date: addDays(now, 28), birthday: false };
const bday: GuestOccasion = { id: 'c_ada', name: 'Ada’s birthday', date: addDays(now, 60), birthday: true };
const easter: GuestOccasion = { id: 'c_easter', name: 'Easter', date: addDays(now, 140), birthday: false };
const gift = (over: object = {}) => ({ claimed: 0, left: 1, given: false, claims: [], group: null, mine: null, ...over });
const wish = (over: Partial<Wish> & { gift?: object } = {}) => ({
  id: 'w_kite', personId: 'p_ada', celebrationId: 'c_xmas', name: 'A kite', link: null, priceMinor: null, quantity: 1, note: null, mostWanted: false,
  picture: null, state: 'listed', addedBy: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', canEdit: false, canApprove: false,
  ...over, gift: gift(over.gift),
}) as unknown as Wish;

describe('the days a guest is offered', () => {
  it('the day the wish is for, then the person\'s birthday', () => {
    expect(giveChips({ celebrationId: 'c_xmas' }, [xmas, bday, easter], now)).toEqual([xmas, bday]);
    expect(giveChips({ celebrationId: 'c_easter' }, [xmas, bday, easter], now)).toEqual([easter, bday]);
  });
  it('for an any-time wish, the soonest celebration, the one its gift counts for; the birthday once', () => {
    expect(giveChips({ celebrationId: null }, [xmas, bday], now)).toEqual([xmas, bday]);
    expect(giveChips({ celebrationId: null }, [bday, easter], now)).toEqual([bday]);
    expect(giveChips({ celebrationId: 'c_ada' }, [xmas, bday], now)).toEqual([bday]);
  });
  it('never a day that can no longer be said, and none without celebrations', () => {
    expect(giveChips({ celebrationId: 'c_xmas' }, [{ ...xmas, date: addDays(now, -1) }, bday], now)).toEqual([bday]);
    expect(giveChips({ celebrationId: 'c_xmas' }, [xmas, { ...bday, date: addDays(now, 367) }], now)).toEqual([xmas]);
    expect(giveChips({ celebrationId: null }, [], now)).toEqual([]);
  });
});

describe('a guest\'s "I\'ll get it"', () => {
  const changed = vi.fn();
  const line = (w: Wish = wish()) => act(() => root.render(h(GiftLine, { wish: w, onChanged: changed, guest: true, currency: 'CHF', to: 'Ada', occasion: null, chips: [xmas, bday] })));
  beforeEach(() => changed.mockReset());

  it('takes the gift on the tap and says so in a sentence, then asks the day with chips, none of them waiting disabled', async () => {
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    expect(calls).toEqual([{ method: 'PUT', url: '/api/guest/wishes/w_kite/claim', body: { quantity: 1 } }]);
    const dialog = document.querySelector('dialog')!;
    // A short title; the sentence, which holds the wish's name, in the body that scrolls (review of 1.10, finding 2).
    expect(dialog.querySelector('.sheet-title')?.textContent).toBe('When will you give it?');
    expect(dialog.querySelector('.sheet-head')?.textContent).not.toContain('A kite');
    const said = dialog.querySelector('.sheet-body .ks-give-ask')!;
    expect(said.textContent).toBe('Noted: you’re giving Ada “A kite”.');
    // Read with the title as the sheet opens: the dialog's description, not a live region inserted already filled in.
    expect(dialog.getAttribute('aria-describedby')).toBe(said.id);
    expect(said.getAttribute('role')).toBeNull();
    const chips = [...dialog.querySelectorAll('.ks-give-days button')].map((b) => b.textContent);
    expect(chips).toEqual([`Christmas${longDay(xmas.date)}`, `Ada’s birthday${longDay(bday.date)}`, 'I don’t know yet', 'Another day']);
    expect([...dialog.querySelectorAll('button')].filter((b) => b.disabled)).toEqual([]);
    expect(dialog.textContent).toContain('Only you see the day. From the day after, Ada sees it as received.');
  });

  it('a chip says the day at once, and a toast says it was saved', async () => {
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    act(() => button(/^Christmas/).click()); await wait(30);
    expect(calls.slice(1)).toEqual([{ method: 'PATCH', url: '/api/guest/wishes/w_kite/claim', body: { giveOn: xmas.date } }]);
    await wait(30);
    expect(currentToast()?.text).toBe(`Saved: you give it on ${longDay(xmas.date)}.`);
  });

  it('"I don\'t know yet" sends nothing more and says the day can come later', async () => {
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    act(() => button(/^I don’t know yet/).click()); await wait(60);
    expect(calls).toHaveLength(1);
    expect(currentToast()?.text).toBe('Fine. Say the day when you know it, here on the list.');
  });

  it('"Another day" opens the calendar, which only says the day: the gift is the guest\'s already', async () => {
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    act(() => button(/^Another day/).click()); await wait(30);
    const day = addDays(now, 3);
    const cell = [...document.querySelectorAll<HTMLButtonElement>('.ks-cal-grid button')].find((b) => b.getAttribute('aria-label')?.includes(longDay(day)));
    if (!cell) act(() => button(/^The next month/).click());
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.ks-cal-grid button')].find((b) => b.getAttribute('aria-label')?.includes(longDay(day)))!.click());
    await wait(10);
    act(() => button(/^Give it on/).click()); await wait(30);
    expect(calls.slice(1)).toEqual([{ method: 'PATCH', url: '/api/guest/wishes/w_kite/claim', body: { giveOn: day } }]);
  });

  it('"Not me after all" takes it back from the same sheet', async () => {
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    act(() => button(/^Not me after all/).click()); await wait(60);
    expect(calls.slice(1)).toEqual([{ method: 'DELETE', url: '/api/guest/wishes/w_kite/claim', body: undefined }]);
    expect(currentToast()?.text).toBe('Done: the others giving may get it now.');
    expect(changed).toHaveBeenCalled();
  });

  it('someone faster: says why on the row and in a toast, reloads the list, and opens no sheet', async () => {
    answer = () => ({ status: 409, body: { error: 'someone is getting it already' } });
    line(); await wait(10);
    act(() => button(/^I’ll get it/).click()); await wait(30);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Someone is getting it already');
    expect(currentToast()?.text).toContain('Someone is getting it already');
    expect(changed).toHaveBeenCalled();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('what went wrong in the chips is gone when they open again (review of 1.10, finding 3)', async () => {
    const theirs = wish({ gift: { claimed: 1, left: 0, claims: [{ giver: null, guest: null, imported: false, quantity: 1, state: 'claimed', mine: true, acting: true }], mine: { state: 'claimed', named: false, over: false, celebrationId: 'c_xmas', forDate: xmas.date, giveOn: null } } });
    line(theirs); await wait(10);
    answer = (method) => (method === 'PATCH' ? { status: 409, body: { error: 'that day is too far away' } } : { status: 200 });
    act(() => button(/^Say when you give it/).click()); await wait(30);
    act(() => button(/^Christmas/).click()); await wait(30);
    expect(document.querySelector('dialog [role="alert"]')?.textContent).toContain('That day is too far away');
    act(() => document.querySelector<HTMLButtonElement>('dialog .sheet-close')!.click()); await wait(30);
    line(theirs); await wait(10);
    act(() => button(/^Say when you give it/).click()); await wait(30);
    expect(document.querySelector('dialog [role="alert"]')).toBeNull();
  });

  it('"Say when you give it" on a gift already theirs: the chips, the day said marked, without taking it again', async () => {
    line(wish({ gift: { claimed: 1, left: 0, claims: [{ giver: null, guest: null, imported: false, quantity: 1, state: 'claimed', mine: true, acting: true }], mine: { state: 'claimed', named: false, over: false, celebrationId: 'c_xmas', forDate: xmas.date, giveOn: bday.date } } }));
    await wait(10);
    act(() => button(/^Change the day/).click()); await wait(30);
    const dialog = document.querySelector('dialog')!;
    expect(dialog.querySelector('.sheet-title')?.textContent).toBe('When will you give it?');
    expect(dialog.querySelector('.sheet-body .ks-give-ask')?.textContent).toBe('A kite');
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe('A kite');
    expect(dialog.textContent).not.toContain('Not me after all');
    expect(button(/^Ada’s birthday/).getAttribute('aria-pressed')).toBe('true');
    // "Another day" opens the calendar: no toggle, so no pressed state.
    expect(button(/^Another day/).hasAttribute('aria-pressed')).toBe(false);
    act(() => button(/^I don’t know yet/).click()); await wait(30);
    expect(calls).toEqual([{ method: 'PATCH', url: '/api/guest/wishes/w_kite/claim', body: { giveOn: null } }]);
  });
});

describe('a member\'s day sheet', () => {
  const open = (occasion: { name: string; date: string } | null) => act(() => root.render(h(WhenSheet, { open: true, onClose: () => undefined, onDone: () => undefined, wish: wish(), to: 'Robin', occasion })));

  it('starts at the occasion\'s day, with "I don\'t know the day yet" as large a button as "Give it on …"', async () => {
    open({ name: 'Christmas', date: xmas.date }); await wait(20);
    const give = button(/^Give it on/), unknown = button(/^I don’t know the day yet/);
    expect(give.textContent).toBe(`Give it on ${longDay(xmas.date)}`);
    expect([give.className, unknown.className]).toEqual(['ks-cta', 'ks-cta is-second']);
    expect([...document.querySelectorAll('.ks-level button')].filter((b) => (b as HTMLButtonElement).disabled)).toEqual([]);
  });
  it('with no day to start at, has no button that waits for one: only "I don\'t know the day yet" until a day is tapped', async () => {
    open(null); await wait(20);
    expect(button(/^Pick a day|^Give it on/)).toBeUndefined();
    expect(button(/^I don’t know the day yet/).disabled).toBe(false);
    act(() => [...document.querySelectorAll<HTMLButtonElement>('.ks-cal-grid button')].find((b) => !b.disabled)!.click());
    await wait(10);
    expect(button(/^Give it on/).disabled).toBe(false);
  });
});

describe('the guest page', () => {
  const page = (wishes: Wish[], name: string | null = 'Sam') => ({ endsAt: null, opensLeft: null, sharedBy: 'Alex', timeZone: 'UTC', placeName: null, link: 'l_1',
    kind: 'share', name, currency: 'CHF', person: { id: 'p_ada', name: 'Ada' }, profile: null, celebration: null, draw: null, wishes, questions: [],
    lastDay: null, secondDeviceOn: null, reissued: null, occasions: [xmas, bday], answeredBy: null });
  const open = async (wishes: Wish[], name: string | null = 'Sam') => {
    history.replaceState(null, '', `/guest#${'a'.repeat(43)}`);
    answer = (method, url) => ({ status: 200, body: url.endsWith('/guest/session') || url.endsWith('/guest') ? page(wishes, name) : {} });
    act(() => root.render(h(Guest)));
    await wait(20);
    await act(async () => { button(/^Open$/).click(); });
    await wait(30);
  };
  const taken = { claimed: 1, left: 0, claims: [{ giver: null, guest: null, imported: false, quantity: 1, state: 'bought', mine: false }] };

  it('a wish someone else is giving reads "Already taken", in words, and is not struck through', async () => {
    await open([wish({ id: 'w_bought', name: 'A bought kite', gift: taken }), wish({ id: 'w_free', name: 'A free kite' })]);
    const row = document.querySelector('[data-row="w_bought"]')!;
    expect(row.textContent).toContain('Already taken');
    expect(row.textContent).not.toContain('Someone');
    expect(row.querySelector('.is-done')).toBeNull();
    expect(row.querySelector('button')).toBeNull();
    expect(document.querySelector('[data-row="w_free"]')!.textContent).not.toContain('Already taken');
  });

  it('someone faster on the page: the row then reads "Already taken" and the reason stays, as a toast (review of 1.10, finding 4)', async () => {
    const free = wish({ id: 'w_free', name: 'A free kite' });
    await open([free]);
    let faster = false;
    answer = (method, url) => {
      if (method === 'PUT') { faster = true; return { status: 409, body: { error: 'someone is getting it already' } }; }
      return { status: 200, body: url.endsWith('/guest') ? page([faster ? wish({ id: 'w_free', name: 'A free kite', gift: taken }) : free]) : {} };
    };
    act(() => button(/^I’ll get it/).click()); await wait(60);
    expect(document.querySelector('[data-row="w_free"]')!.textContent).toContain('Already taken');
    expect(currentToast()?.text).toContain('Someone is getting it already');
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('"Already taken" for a bought group gift and for every one wanted taken; never for the guest\'s own, nor while some are left', () => {
    expect(takenByOthers(gift(taken) as Wish['gift'])).toBe(true);
    expect(takenByOthers(gift({ left: 0, group: { state: 'bought' } }) as Wish['gift'])).toBe(true);
    expect(takenByOthers(gift({ left: 0, group: { state: 'open' } }) as Wish['gift'])).toBe(false);
    expect(takenByOthers(gift({ ...taken, claims: [{ ...taken.claims[0], mine: true, state: 'given' }] }) as Wish['gift'])).toBe(false);
    expect(takenByOthers(gift({ claimed: 1, left: 1 }) as Wish['gift'])).toBe(false);
    expect(takenByOthers(undefined)).toBe(false);
  });

  it('before the guest gives a name, "I\'ll get it" is no disabled button: it leads to the name field, which says why', async () => {
    await open([wish()], null);
    const get = button(/^I’ll get it/);
    expect(get.disabled).toBe(false);
    act(() => get.click());
    const field = document.activeElement as HTMLInputElement;
    expect(field.id).toBe('guest-name');
    expect(document.getElementById(field.getAttribute('aria-describedby')!)?.textContent).toContain('Until you give your name, you can look but not claim.');
    expect(calls.filter((c) => c.url.includes('/claim'))).toEqual([]);
  });

  // Review of 1.10 (second round): the server sends `left: 0` for a group gift, and a guest never chips in (ADR 0009),
  // so "I'll get it" there would lead to the name field and then vanish. Named or not, the row shows the group's state.
  const pooling = { claimed: 0, left: 0, group: { organizer: null, targetMinor: 20000, enough: false, state: 'open', givers: [{ giver: null, mine: false }], myShareMinor: null, canManage: false } };
  for (const name of [null, 'Sam']) {
    it(`an open group gift offers no "I'll get it" ${name ? 'once named' : 'before the guest gives a name'}: only its state`, async () => {
      await open([wish({ id: 'w_group', name: 'A big kite', gift: pooling }), wish({ id: 'w_free', name: 'A free kite' })], name);
      const row = document.querySelector('[data-row="w_group"]')!;
      expect(row.textContent).toContain('Not enough yet');
      expect(row.textContent).not.toContain('Already taken');
      expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual([]);
      expect(document.querySelector('[data-row="w_free"] button')?.textContent).toMatch(/^I’ll get it/);
    });
  }

  it('"I\'ll get it" before a name only for what the guest could take once named', () => {
    expect(claimable(wish())).toBe(true);
    expect(claimable(wish({ gift: { claimed: 1, left: 1 }, quantity: 2 }))).toBe(true);
    expect(claimable(wish({ gift: pooling }))).toBe(false);
    expect(claimable(wish({ gift: { ...pooling, left: 1 } }))).toBe(false);
    expect(claimable(wish({ gift: { claimed: 1, left: 0 } }))).toBe(false);
    expect(claimable(wish({ state: 'suggested' }))).toBe(false);
  });
});

// The plan asks for 360 px at 200%; with no e2e harness yet, the rules that keep a long name and the chips inside the
// sheet are held here (review of 1.10, second round): the chips wrap, and any word breaks rather than overflow.
describe('the chips at 360 px and 200%', () => {
  const body = (sel: string) => all.filter((r) => r.at.length === 0 && r.sel === sel).map((r) => r.body).join(';');
  it('wrap onto more lines, each no wider than the sheet, and a long name or word breaks', () => {
    expect(body('.ks-give-days')).toMatch(/flex-wrap:\s*wrap/);
    expect(body('.ks-give-days button')).toMatch(/max-width:\s*100%/);
    expect(body('.ks-give-days button')).toMatch(/overflow-wrap:\s*break-word/);
    expect(body('.ks-give-ask')).toMatch(/overflow-wrap:\s*break-word/);
    // sizes in rem, so they grow with the text size, never a fixed height that would clip at 200%
    expect(body('.ks-give-days button')).toMatch(/font-size:\s*[\d.]+rem/);
    expect(body('.ks-give-days button')).not.toMatch(/(^|;)\s*height:/);
  });
});

// Review of 1.10, third round: at night --k-deep (the pressed chip) was 1.2:1 against an unpressed chip, the day said
// shown only as a dim hue; and "I don't know the day yet" kept its ring while a save was under way, looking ready.
describe('a pressed chip at night, and the second button while saving', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  const token = (r: { body: string }, name: string) => r.body.match(new RegExp(`${name}:\\s*([^;]+)`))?.[1]?.trim();
  const dark = all.filter((r) => (r.sel === '[data-theme="dark"]') || (r.at.some((a) => a.includes('prefers-color-scheme: dark')) && r.sel.startsWith(':root')));
  const pressed = ['.ks-pick button[aria-pressed="true"]', '.ks-days-pills button[aria-pressed="true"]', '.ks-give-days button[aria-pressed="true"]', '.ks-give-days button.is-said'];

  it('every pressed chip has a ring that is none by day and at least 3:1 at night, against an unpressed chip and the pressed fill', () => {
    const light = all.find((r) => r.at.length === 0 && r.sel === ':root' && token(r, '--k-pressed-ring'));
    expect(token(light!, '--k-pressed-ring')).toBe('transparent');
    const rings = dark.map((r) => token(r, '--k-pressed-ring')).filter(Boolean) as string[];
    expect(rings).toHaveLength(2); // the scheme's own dark, and the theme chosen in settings
    const deep = token(all.find((r) => r.at.length === 0 && r.sel === ':root' && token(r, '--k-deep'))!, '--k-deep')!;
    const unpressed = '#212121'; // --k-key at night, rgba(255,255,255,.13), on the black sheet
    for (const ring of rings) {
      expect(contrast(ring, unpressed)).toBeGreaterThanOrEqual(3);
      expect(contrast(ring, deep)).toBeGreaterThanOrEqual(3);
    }
    for (const sel of pressed) {
      const r = all.find((x) => x.at.length === 0 && x.sel.split(',').map((s) => s.trim()).includes(sel));
      expect(r?.body, sel).toMatch(/box-shadow:\s*inset 0 0 0 2px var\(--k-pressed-ring\)/);
    }
  });

  it('"I don\'t know the day yet" looks unavailable while disabled, its ring no longer winning over [disabled]', () => {
    const r = all.find((x) => x.at.length === 0 && x.sel === '.ks-cta.is-second[disabled]');
    expect(Number(token(r!, 'opacity'))).toBeLessThan(1);
    // and [disabled] still gives it no pointer and no press, as the first button
    expect(all.find((x) => x.at.length === 0 && x.sel === '.ks-cta[disabled]')?.body).toMatch(/cursor:\s*default[\s\S]*transform:\s*none/);
  });
});

describe('in French', () => {
  it('"Déjà pris", and the sentence after the tap names the gift and whose it is', () => {
    expect(fr.messages['guest.taken']).toBe('Déjà pris');
    expect(fr.messages['claim.taken']).toBe('C’est noté\u00a0: vous offrez «\u00a0{wish}\u00a0» à {name}.');
    for (const k of Object.keys(en.messages).filter((x) => x.startsWith('claim.'))) expect(fr.messages, k).toHaveProperty([k]);
  });
});
