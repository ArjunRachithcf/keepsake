// @vitest-environment happy-dom
// The account sheet, regrouped (slice 0.2b): "About you" (the birthday's one home is there, not here), then what is
// yours wherever you sign in (Language, Time zone, Show prices in: /api/me/settings), then this device's Appearance
// (Text size, Transparency, Motion) and Notifications. Choosing a language saves it and the page is in it at once; a
// failed save leaves everything as it was and says why.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AboutYou, AccountSheet, currencyOptions, deviceZone, regionName, STEP_MS, YourSettings, zoneGroups, zoneName } from '../src/account';
import type { Household, Settings } from '../src/api';
import { HouseholdContext } from '../src/household';
import { language, LocaleProvider, setLocale } from '../src/i18n';
import { Nav } from '../src/router';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); localStorage.clear(); await setLocale('en'); });

const me = { id: 'p_robin', name: 'Robin', role: 'adult', managers: [], signsIn: true, birthday: '1990-02-03' };
const household = { me, people: [me], currency: 'NZD', addFromLink: false, mode: 'standalone', timeZone: 'Pacific/Auckland', signOutUrl: null, inviteUrl: null, edgeName: null } as unknown as Household;
const SAVED: Settings = { language: null, timeZone: null, timeZoneAuto: true, currency: null, nightPush: false, kidNotices: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A server holding `settings`: GET answers them, PATCH merges the body (or fails with `fail`), every PATCH body logged. */
function server(settings: Settings = SAVED, fail = false, hold?: Promise<unknown>) {
  const patches: unknown[] = [];
  let now = { ...settings };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url === '/api/me/settings' && init.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Partial<Settings>;
      patches.push(body);
      if (hold) await hold;
      if (fail) return json({ error: 'Keepsake is down for a moment.', code: 'unavailable' }, 503);
      now = { ...now, ...body, ...(body.timeZone !== undefined && body.timeZoneAuto === undefined ? { timeZoneAuto: body.timeZone === null } : {}) };
      return json(now);
    }
    if (url === '/api/me/settings') return json(now);
    if (url === '/api/household') return json(household);
    if (url === '/api/push') return json({ available: false, publicKey: null });
    if (url === '/api/me/passkeys') return json({ passkeys: [] });
    return json({});
  });
  return patches;
}

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const render = async (el: ReturnType<typeof h>, go: (to: string) => void = () => undefined, reload = async () => undefined) => {
  await act(async () => {
    root.render(h(LocaleProvider, null, h(Nav.Provider, { value: go }, h(HouseholdContext.Provider, { value: { household, reload } }, el))));
  });
  await settle();
};
const select = (label: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent === label)!;
  return document.getElementById(l.htmlFor) as HTMLSelectElement;
};
const choose = async (s: HTMLSelectElement, value: string) => {
  await act(async () => { s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await settle();
};
/** An arrow key on a closed box, as Chrome on a computer does it: the value moves one option and `change` fires. */
const step = async (s: HTMLSelectElement, key = 'ArrowDown') => {
  await act(async () => {
    s.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    s.selectedIndex = Math.min(s.selectedIndex + 1, s.options.length - 1);
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const key = async (s: HTMLSelectElement, k: string) => {
  await act(async () => { s.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });
  await settle();
};

describe('the account sheet, regrouped', () => {
  it('reads About you, Language, Time zone, Show prices in, Appearance (Text size, Transparency, Motion), and no birthday', async () => {
    server();
    await render(h(AccountSheet, { open: true, onClose: () => undefined, onSignOut: () => undefined }));
    const heads = [...document.querySelectorAll('dialog .group-head :is(h2, h3), dialog .row-title')].map((e) => `${e.tagName === 'H3' ? '  ' : ''}${e.textContent}`);
    expect(heads.slice(0, 8)).toEqual(['About you', 'Language', 'Time zone', 'Show prices in', 'Appearance', '  Text size', '  Transparency', '  Motion']);
    const text = document.querySelector('dialog')!.textContent!;
    expect(text).not.toMatch(/your birthday/i);
    expect(text).not.toContain('3 February');
    expect(text).not.toContain('Glass level');
  });

  it('opens with the focus on "About you", not on the Language box (one arrow key there would change the language)', async () => {
    const patches = server();
    await render(h(AccountSheet, { open: true, onClose: () => undefined, onSignOut: () => undefined }));
    await settle();
    const at = document.activeElement as HTMLElement;
    expect(at.tagName).toBe('A');
    expect(at.textContent).toContain('About you');
    expect(patches).toEqual([]);
  });

  it('Notifications is in the page\'s language too, its footer included', async () => {
    server();
    await setLocale('fr');
    await render(h(AccountSheet, { open: true, onClose: () => undefined, onSignOut: () => undefined }));
    const text = document.querySelector('dialog')!.textContent!;
    expect(text).toContain('Ce Keepsake n’envoie pas de notifications.');
    expect(text).not.toContain('does not send notifications');
  });

  it('"About you" is named once (by its row), not by its group too', async () => {
    server();
    await render(h(AboutYou, { onClose: () => undefined }));
    expect(host.querySelector('[aria-label]')).toBeNull();
  });

  it('"About you" goes to your own page (sizes, likes and the birthday) and closes the sheet', async () => {
    server();
    const went: string[] = [];
    const onClose = vi.fn();
    await render(h(AboutYou, { onClose }), (to) => went.push(to));
    const a = host.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('/family/p_robin');
    expect(a.textContent).toContain('Sizes, likes and birthday');
    act(() => a.click());
    expect(onClose).toHaveBeenCalled();
    expect(went).toEqual(['/family/p_robin']);
  });
});

describe('language', () => {
  it('lists the five by their own names, those still in beta marked, each in its own language', async () => {
    server();
    await render(h(YourSettings));
    const options = [...select('Language').options];
    // marked beta until the screens are in that language (READY): French too, until the extraction sweep (2.1-2.4)
    expect(options.map((o) => o.textContent)).toEqual(['English', 'Français (beta)', 'Deutsch (beta)', 'हिन्दी (beta)', 'മലയാളം (beta)']);
    expect(options.map((o) => o.lang)).toEqual(['en', 'fr', 'de', 'hi', 'ml']);
    expect(select('Language').value).toBe('en');
  });

  it('saves the choice, and the page changes to it at once, kept for this device\'s next start', async () => {
    const patches = server();
    const reload = vi.fn(async () => undefined);
    await render(h(YourSettings), undefined, reload);
    await choose(select('Language'), 'fr');
    expect(patches).toEqual([{ language: 'fr' }]);
    expect(language()).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');
    // the sheet itself is in French now
    expect(host.querySelector('h2')!.textContent).toBe('Langue');
    expect(select('Langue').value).toBe('fr');
    expect(select('Fuseau horaire')).not.toBeNull();
    expect(localStorage.getItem('keepsake-language-person')).toBe('fr');
    // it is the person's, not this device's: the next person here, and the signed-out pages, do not inherit it
    expect(localStorage.getItem('keepsake-language')).toBeNull();
    // the server's own words follow from its next answer
    expect(reload).toHaveBeenCalled();
  });

  it('a save that fails changes nothing and says why', async () => {
    server(SAVED, true);
    await render(h(YourSettings));
    await choose(select('Language'), 'de');
    expect(language()).toBe('en');
    expect(select('Language').value).toBe('en');
    expect(localStorage.getItem('keepsake-language-person')).toBeNull();
    // right under the box that failed (a notice after all three sat below a phone's screen), and it describes the box
    const why = host.querySelector('.ks-language-pick [role="alert"]')!;
    expect(why.textContent).toContain('Keepsake is down for a moment.');
    expect(why.previousElementSibling).toBe(select('Language'));
    expect(select('Language').getAttribute('aria-describedby')!.split(' ')).toContain(why.id);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('a failed save says why under its own box only, and the next save there clears it', async () => {
    server(SAVED, true);
    await render(h(YourSettings));
    await choose(select('Show prices in'), 'JPY');
    expect(host.querySelector('.ks-prices-pick [role="alert"]')!.textContent).toContain('Keepsake is down for a moment.');
    expect(host.querySelector('.ks-language-pick [role="alert"]')).toBeNull();
    expect(select('Show prices in').value).toBe('');
    server(SAVED);
    await choose(select('Show prices in'), 'JPY');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('no network: the catalogue\'s sentence, not the browser\'s "Failed to fetch"', async () => {
    server();
    await render(h(YourSettings));
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    await choose(select('Language'), 'de');
    const why = host.querySelector('.ks-language-pick [role="alert"]')!;
    expect(why.textContent).toBe('Keepsake did not answer.');
  });

  it('each box is described by its foot line', async () => {
    server();
    await render(h(YourSettings));
    for (const name of ['Language', 'Time zone', 'Show prices in']) {
      const ids = select(name).getAttribute('aria-describedby')!.split(' ');
      expect(ids.map((i) => document.getElementById(i)!.className)).toContain('group-foot');
    }
  });

  it('a choice made signed out, not saved yet, is settled by this one; the device\'s own choice stays', async () => {
    server();
    localStorage.setItem('keepsake-language', 'de');
    localStorage.setItem('keepsake-language-unsaved', '1');
    await render(h(YourSettings));
    await choose(select('Language'), 'fr');
    expect(localStorage.getItem('keepsake-language')).toBe('de');
    expect(localStorage.getItem('keepsake-language-unsaved')).toBeNull();
    expect(localStorage.getItem('keepsake-language-person')).toBe('fr');
  });

  it('shows the saved language', async () => {
    server({ ...SAVED, language: 'de' });
    await render(h(YourSettings));
    expect(select('Language').value).toBe('de');
  });
});

describe('time zone', () => {
  it('Automatic names this device\'s zone; a zone chosen by hand is saved, and Automatic again sends this device\'s', async () => {
    const patches = server();
    // the household is read again after each, as the days it counts are the person's (slice 3.5)
    let reloads = 0;
    await render(h(YourSettings), undefined, async () => { reloads += 1; });
    const s = select('Time zone');
    expect(s.value).toBe('');
    const here = deviceZone();
    expect(s.options[0]!.textContent).toBe(`Automatic (${here ? zoneName(here) : '–'})`);
    await choose(s, 'Asia/Tokyo');
    expect(select('Time zone').value).toBe('Asia/Tokyo');
    await choose(select('Time zone'), '');
    expect(patches).toEqual([{ timeZone: 'Asia/Tokyo' }, { timeZoneAuto: true, timeZone: here ?? null }]);
    expect(select('Time zone').value).toBe('');
    expect(reloads).toBe(2);
  });

  it('a zone saved by hand shows, even one the browser spells otherwise', async () => {
    server({ ...SAVED, timeZone: 'Pacific/Galapagos', timeZoneAuto: false });
    await render(h(YourSettings));
    expect(select('Time zone').value).toBe('Pacific/Galapagos');
    expect(zoneGroups('Pacific/Galapagos', ['Atlantic/Reykjavik']).find((g) => g.region === 'Pacific')!.zones).toEqual(['Pacific/Galapagos']);
  });

  it('lists each zone once under its current name, as the server saves it (Kyiv, never Kiev), and UTC', async () => {
    // Chrome's list still says Kiev, Saigon; and has no UTC
    const browser = ['Asia/Saigon', 'Asia/Tokyo', 'Europe/Kiev', 'Atlantic/Reykjavik', 'America/Argentina/Buenos_Aires'];
    const groups = zoneGroups('Europe/Kyiv', browser);
    expect(groups.map((g) => g.region)).toEqual([null, 'America', 'Asia', 'Atlantic', 'Europe']);
    expect(groups[0]!.zones).toEqual(['UTC']);
    expect(groups.find((g) => g.region === 'Asia')!.zones).toEqual(['Asia/Ho_Chi_Minh', 'Asia/Tokyo']);
    expect(groups.find((g) => g.region === 'Europe')!.zones).toEqual(['Europe/Kyiv']);
    // an old spelling saved before is shown under the current one too
    expect(zoneGroups('Asia/Saigon', browser).find((g) => g.region === 'Asia')!.zones).toEqual(['Asia/Ho_Chi_Minh', 'Asia/Tokyo']);
  });

  it('a device that says Saigon is Automatic (Ho Chi Minh), and that is what is sent', async () => {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) { return { ...real.call(this), timeZone: 'Asia/Saigon' }; });
    try {
      expect(deviceZone()).toBe('Asia/Ho_Chi_Minh');
      const patches = server({ ...SAVED, timeZone: 'Asia/Tokyo', timeZoneAuto: false });
      await render(h(YourSettings));
      expect(select('Time zone').options[0]!.textContent).toBe('Automatic (Ho Chi Minh)');
      await choose(select('Time zone'), '');
      expect(patches).toEqual([{ timeZoneAuto: true, timeZone: 'Asia/Ho_Chi_Minh' }]);
    } finally { vi.restoreAllMocks(); }
  });

  it('names the regions in the page\'s language', async () => {
    server();
    await setLocale('fr');
    await render(h(YourSettings));
    const labels = [...select('Fuseau horaire').querySelectorAll('optgroup')].map((g) => g.label);
    expect(labels).toContain('Europe');
    expect(labels).toContain('Amérique');
    expect(labels).not.toContain('America');
    expect(regionName('Somewhere_Else')).toBe('Somewhere Else');
  });

  it('writes a zone as its city', () => {
    expect(zoneName('Atlantic/Reykjavik')).toBe('Reykjavik');
    expect(zoneName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires, Argentina');
    expect(zoneName('UTC')).toBe('UTC');
  });
});

describe('show prices in', () => {
  it('the family\'s currency first, then every currency by name; a choice is saved, and the family\'s again is null', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Show prices in');
    expect(s.options[0]!.textContent).toBe('The family’s currency (NZD)');
    expect([...s.options].some((o) => o.value === 'EUR' && o.textContent === 'Euro (EUR)')).toBe(true);
    await choose(s, 'JPY');
    expect(select('Show prices in').value).toBe('JPY');
    await choose(select('Show prices in'), '');
    expect(patches).toEqual([{ currency: 'JPY' }, { currency: null }]);
  });

  it('names currencies in the page\'s language', () => {
    expect(currencyOptions(null, 'fr', ['JPY', 'EUR']).map((c) => c.code)).toEqual(['EUR', 'JPY']);
    expect(currencyOptions('XYZ', 'en', ['EUR']).map((c) => c.code)).toContain('XYZ');
  });
});

describe('saving as you choose, by keyboard too', () => {
  it('a box stays usable and keeps the focus while it saves', async () => {
    let release!: () => void;
    const patches = server(SAVED, false, new Promise<void>((r) => { release = r; }));
    await render(h(YourSettings));
    const s = select('Time zone');
    act(() => s.focus());
    await choose(s, 'Asia/Tokyo');
    expect(patches).toEqual([{ timeZone: 'Asia/Tokyo' }]);
    expect(s.disabled).toBe(false);
    expect(s.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(s);
    expect(s.value).toBe('Asia/Tokyo');
    await act(async () => { release(); });
    await settle();
    expect(s.hasAttribute('aria-busy')).toBe(false);
    expect(document.activeElement).toBe(s);
    expect(s.value).toBe('Asia/Tokyo');
  });

  it('arrow keys through a closed box save once, the option they stop on, when Enter is pressed', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Show prices in');
    act(() => s.focus());
    await step(s); await step(s); await step(s);
    expect(patches).toEqual([]);
    const third = s.options[3]!.value;
    expect(s.value).toBe(third);
    await key(s, 'Enter');
    expect(patches).toEqual([{ currency: third }]);
    expect(document.activeElement).toBe(s);
    expect(s.value).toBe(third);
  });

  it('… or once they stop for a moment, or the focus leaves', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Language');
    act(() => s.focus());
    await step(s);
    await step(s);
    expect(patches).toEqual([]);
    expect(language()).toBe('en');
    await act(async () => { await new Promise((r) => setTimeout(r, STEP_MS + 50)); });
    await settle();
    expect(patches).toEqual([{ language: 'de' }]);
    expect(language()).toBe('de');
    expect(document.activeElement).toBe(host.querySelector('.ks-language-pick select'));

    const z = host.querySelector<HTMLSelectElement>('.ks-zone-pick select')!;
    act(() => z.focus());
    await step(z);
    expect(patches).toHaveLength(1);
    act(() => z.blur());
    await settle();
    expect(patches).toEqual([{ language: 'de' }, { timeZone: z.value }]);
  });

  it('Escape drops a step still waiting: nothing is sent, and the box shows what is saved', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Language');
    act(() => s.focus());
    await step(s);
    expect(s.value).toBe('fr');
    await key(s, 'Escape');
    expect(s.value).toBe('en');
    act(() => root.unmount());
    root = createRoot(host);
    await act(async () => { await new Promise((r) => setTimeout(r, STEP_MS + 50)); });
    expect(patches).toEqual([]);
    expect(language()).toBe('en');
  });

  it('a choice made while a save runs is saved after it', async () => {
    let release!: () => void;
    const patches = server(SAVED, false, new Promise<void>((r) => { release = r; }));
    await render(h(YourSettings));
    const s = select('Show prices in');
    await choose(s, 'EUR');
    await choose(s, 'JPY');
    expect(patches).toEqual([{ currency: 'EUR' }]);
    expect(s.value).toBe('JPY');
    await act(async () => { release(); });
    await settle();
    expect(patches).toEqual([{ currency: 'EUR' }, { currency: 'JPY' }]);
    expect(s.value).toBe('JPY');
  });
});
