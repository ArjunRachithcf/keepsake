// @vitest-environment happy-dom
// The account sheet, regrouped (slice 0.2b): "About you" (the birthday's one home is there, not here), then what is
// yours wherever you sign in (Language, Time zone, Show prices in: /api/me/settings), then this device's Appearance
// (Text size, Transparency, Motion) and Notifications. Choosing a language saves it and the page is in it at once; a
// failed save leaves everything as it was and says why.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AboutYou, AccountSheet, currencyOptions, deviceZone, YourSettings, zoneGroups, zoneName } from '../src/account';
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
const household = { me, people: [me], currency: 'CHF', addFromLink: false, mode: 'standalone', timeZone: 'Europe/Zurich', signOutUrl: null, inviteUrl: null, edgeName: null } as unknown as Household;
const SAVED: Settings = { language: null, timeZone: null, timeZoneAuto: true, currency: null, nightPush: false, kidNotices: true };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A server holding `settings`: GET answers them, PATCH merges the body (or fails with `fail`), every PATCH body logged. */
function server(settings: Settings = SAVED, fail = false) {
  const patches: unknown[] = [];
  let now = { ...settings };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url === '/api/me/settings' && init.method === 'PATCH') {
      const body = JSON.parse(String(init.body)) as Partial<Settings>;
      patches.push(body);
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
    expect(options.map((o) => o.textContent)).toEqual(['English', 'Français', 'Deutsch (beta)', 'हिन्दी (beta)', 'മലയാളം (beta)']);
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
    expect(host.querySelector('.notice')!.textContent).toContain('Keepsake is down for a moment.');
  });

  it('shows the saved language', async () => {
    server({ ...SAVED, language: 'ml' });
    await render(h(YourSettings));
    expect(select('Language').value).toBe('ml');
  });
});

describe('time zone', () => {
  it('Automatic names this device\'s zone; a zone chosen by hand is saved, and Automatic again sends this device\'s', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Time zone');
    expect(s.value).toBe('');
    const here = deviceZone();
    expect(s.options[0]!.textContent).toBe(`Automatic (${here ? zoneName(here) : '–'})`);
    await choose(s, 'Asia/Tokyo');
    expect(select('Time zone').value).toBe('Asia/Tokyo');
    await choose(select('Time zone'), '');
    expect(patches).toEqual([{ timeZone: 'Asia/Tokyo' }, { timeZoneAuto: true, timeZone: here ?? null }]);
    expect(select('Time zone').value).toBe('');
  });

  it('a zone saved by hand shows, even one the browser spells otherwise', async () => {
    server({ ...SAVED, timeZone: 'Asia/Kolkata', timeZoneAuto: false });
    await render(h(YourSettings));
    expect(select('Time zone').value).toBe('Asia/Kolkata');
    const groups = zoneGroups('Asia/Kolkata', ['UTC', 'Asia/Calcutta', 'Europe/Zurich', 'America/Argentina/Buenos_Aires']);
    expect(groups.map((g) => g.region)).toEqual([null, 'America', 'Asia', 'Europe']);
    expect(groups.find((g) => g.region === 'Asia')!.zones).toEqual(['Asia/Calcutta', 'Asia/Kolkata']);
  });

  it('writes a zone as its city', () => {
    expect(zoneName('Europe/Zurich')).toBe('Zurich');
    expect(zoneName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires, Argentina');
    expect(zoneName('UTC')).toBe('UTC');
  });
});

describe('show prices in', () => {
  it('the family\'s currency first, then every currency by name; a choice is saved, and the family\'s again is null', async () => {
    const patches = server();
    await render(h(YourSettings));
    const s = select('Show prices in');
    expect(s.options[0]!.textContent).toBe('The family’s currency (CHF)');
    expect([...s.options].some((o) => o.value === 'EUR' && o.textContent === 'Euro (EUR)')).toBe(true);
    await choose(s, 'INR');
    expect(select('Show prices in').value).toBe('INR');
    await choose(select('Show prices in'), '');
    expect(patches).toEqual([{ currency: 'INR' }, { currency: null }]);
  });

  it('names currencies in the page\'s language', () => {
    expect(currencyOptions(null, 'fr', ['EUR', 'CHF']).map((c) => c.code)).toEqual(['EUR', 'CHF']);
    expect(currencyOptions('XYZ', 'en', ['EUR']).map((c) => c.code)).toContain('XYZ');
  });
});
