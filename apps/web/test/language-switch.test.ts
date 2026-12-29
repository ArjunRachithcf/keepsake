// @vitest-environment happy-dom
// Slice 2.5: a language switch on every interface, and a guest link's language and currency. The welcome, signing in,
// a one-time link, the birthday asked first and the error screen carry it at their foot: a choice signed out is this
// device's and is saved to the person at their next sign-in; on the birthday asked first it is saved to them at once.
// The guest page carries it in every state, with the currency prices are read in once a page is open. A link made in
// French opens in French before "Open" (`/guest#<token>.fr`); an older address without a language still works.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import type { GuestPage, Household, Person } from '../src/api';
import { App } from '../src/App';
import { AskBirthday } from '../src/birthday';
import { guestFragment, languageFragment } from '../src/guest-address';
import { HouseholdContext } from '../src/household';
import { applyPersonLanguage, chooseGuestLanguage, chooseLanguage, deviceLanguage, language, LocaleProvider, setLocale, setReader, startingLanguage } from '../src/i18n';
import { Guest } from '../src/pages/Guest';
import { SignIn, Welcome } from '../src/pages/SignIn';
import { withEdgeLanguage } from '../src/edge-language';
import { ConfirmHost } from '../src/ui';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const TOKEN = 'T'.repeat(43);

let root: Root;
let sent: { method: string; url: string; body: unknown }[];
let answer: (method: string, url: string, body: unknown, headers: Record<string, string>) => { status: number; body?: unknown } | 'offline';
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  sent = [];
  answer = () => ({ status: 200 });
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    sent.push({ method: init.method ?? 'GET', url, body });
    const a = answer(init.method ?? 'GET', url, body, init.headers ?? {});
    if (a === 'offline') throw new TypeError('Failed to fetch');
    return { status: a.status, ok: a.status < 300, type: 'basic', json: async () => a.body ?? {} };
  });
});
afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
  localStorage.clear();
  setReader({ kid: false });
  await setLocale('en');
});

const text = () => document.body.textContent ?? '';
/** The language box at the page's foot. */
const languageBox = () => document.querySelector<HTMLSelectElement>('.ks-language-foot select')!;
const pricesBox = () => document.querySelector<HTMLSelectElement>('.ks-prices-foot select');
const choose = async (s: HTMLSelectElement, value: string) => {
  await act(async () => { s.value = value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(30);
};

describe('a guest link\'s address', () => {
  it('splits the language off after the token; an older address is the token alone', () => {
    expect(guestFragment(`#${TOKEN}.fr`)).toEqual({ token: TOKEN, language: 'fr' });
    expect(guestFragment(`#${TOKEN}`)).toEqual({ token: TOKEN, language: null });
    expect(guestFragment(`${TOKEN}.ML`)).toEqual({ token: TOKEN, language: 'ml' });
    // a language that is not one of the five is none; a token that is not 43 characters is none
    expect(guestFragment(`#${TOKEN}.tlh`)).toEqual({ token: TOKEN, language: null });
    expect(guestFragment(`#${TOKEN.slice(1)}.fr`)).toEqual({ token: null, language: 'fr' });
    // once opened the address keeps the language alone
    expect(guestFragment('#.de')).toEqual({ token: null, language: 'de' });
    expect(languageFragment('hi')).toBe('#.hi');
    expect(languageFragment(null)).toBe('');
  });

  it('a guest\'s page starts in the device\'s choice, then the link\'s language, then the browser\'s', () => {
    expect(startingLanguage({ pathname: '/guest', search: '', hash: `#${TOKEN}.fr` }, ['en'])).toBe('fr');
    expect(startingLanguage({ pathname: '/guest', search: '?link=l1', hash: '#.de' }, ['en'])).toBe('de');
    expect(startingLanguage({ pathname: '/guest', search: '', hash: `#${TOKEN}` }, ['en-GB'])).toBe('en');
    localStorage.setItem('keepsake-language', 'hi');
    expect(startingLanguage({ pathname: '/guest', search: '', hash: `#${TOKEN}.fr` }, ['en'])).toBe('hi');
  });
});

const page = (over: Partial<GuestPage> = {}) => ({
  link: 'l1', kind: 'share', name: 'Bea', currency: 'CHF', person: { id: 'p_ada', name: 'Ada' }, profile: { sizes: [], likes: [], pleaseNo: [], sizesUpdatedAt: null, likesUpdatedAt: null, pleaseNoUpdatedAt: null },
  celebration: null, draw: null, wishes: [], questions: [], lastDay: null, secondDeviceOn: null, reissued: null, timeZone: 'Europe/Zurich', placeName: null,
  endsAt: null, opensLeft: null, sharedBy: 'Robin', occasions: [], answeredBy: null, language: 'fr', pricesIn: null, ...over,
}) as GuestPage;

describe('the guest page (slice 2.5)', () => {
  /** The page as main.tsx starts it: its language from the address first. */
  const start = async () => {
    await setLocale(startingLanguage(location, []));
    await act(async () => { root.render(h(LocaleProvider, null, h(ConfirmHost, null, h(Guest)))); });
    await wait(20);
  };

  it('a link made in French is in French before Open, and keeps French in its address once opened', async () => {
    history.replaceState(null, '', `/guest#${TOKEN}.fr`);
    answer = (method, url) => (method === 'POST' && url.endsWith('/guest/session') ? { status: 200, body: page() } : { status: 200, body: page() });
    await start();
    expect(language()).toBe('fr');
    expect(text()).toContain(fr.messages['guest.openTitle']);
    expect(languageBox().value).toBe('fr');
    // no currency before a page is open: there is nothing to keep it on
    expect(pricesBox()).toBeNull();
    const open = [...document.querySelectorAll('button')].find((b) => b.textContent === fr.messages['guest.open'])!;
    await act(async () => { open.click(); });
    await wait(30);
    // the token went in a POST body, the language never left the page
    const exchange = sent.find((x) => x.url.endsWith('/guest/session'))!;
    expect(exchange.body).toEqual({ token: TOKEN });
    expect(location.search).toBe('?link=l1');
    expect(location.hash).toBe('#.fr');
    expect(pricesBox()).not.toBeNull();
  });

  it('an older address without a language still opens, in the device\'s or browser\'s language', async () => {
    history.replaceState(null, '', `/guest#${TOKEN}`);
    answer = () => ({ status: 200, body: page({ language: null }) });
    await start();
    expect(language()).toBe('en');
    const open = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
    await act(async () => { open.click(); });
    await wait(30);
    expect(sent.find((x) => x.url.endsWith('/guest/session'))!.body).toEqual({ token: TOKEN });
    expect(location.hash).toBe('');
  });

  it('a link opened here before follows the link\'s language when this device chose none', async () => {
    history.replaceState(null, '', '/guest?link=l1');
    answer = () => ({ status: 200, body: page({ language: 'fr' }) });
    await start();
    expect(language()).toBe('fr');
    expect(location.hash).toBe('#.fr');
  });

  it('the guest\'s choice is this device\'s, kept on the link, and not saved to anyone\'s account', async () => {
    history.replaceState(null, '', '/guest?link=l1#.fr');
    answer = (method, _url, body) => ({ status: 200, body: method === 'PATCH' ? page(body as Partial<GuestPage>) : page() });
    await start();
    await choose(languageBox(), 'de');
    // German's chunk is a whole catalogue now (slice 2.6b), and a busy runner can take longer than `choose`'s pause to
    // load it: wait for the last step of the choice, the address keeping the language
    await act(() => vi.waitFor(() => expect(location.hash).toBe('#.de'), { timeout: 5000 }));
    expect(language()).toBe('de');
    expect(deviceLanguage()).toBe('de');
    expect(localStorage.getItem('keepsake-language-unsaved')).toBeNull();
    expect(sent.filter((x) => x.method === 'PATCH')).toEqual([{ method: 'PATCH', url: '/api/guest', body: { language: 'de' } }]);
    expect(location.hash).toBe('#.de');
  });

  // slice 2.5 review, finding 2: a choice made signed out and not yet saved is replaced by the guest's, mark and all
  it('the guest\'s choice is never saved to whoever signs in next, even after a choice made signed out', async () => {
    await chooseLanguage('de', false);
    expect(localStorage.getItem('keepsake-language-unsaved')).toBe('1');
    await chooseGuestLanguage('fr');
    expect(localStorage.getItem('keepsake-language-unsaved')).toBeNull();
    const save = vi.fn(async () => undefined);
    await applyPersonLanguage({ language: 'en', role: 'adult' }, save, []);
    expect(save).not.toHaveBeenCalled();
    expect(language()).toBe('en');
  });

  // slice 2.5 review, finding 4: a failure showing is written when drawn, so the switch rewrites it
  it('a failure showing follows a change of language', async () => {
    history.replaceState(null, '', '/guest?link=l1');
    answer = () => 'offline';
    await start();
    expect(text()).toContain(en.messages['error.unreachable']);
    await choose(languageBox(), 'fr');
    expect(text()).toContain(fr.messages['error.unreachable']);
    expect(text()).not.toContain(en.messages['error.unreachable']);
  });

  // slice 2.5 review, finding 7: the token leaves the address, the language stays
  it('a link refused at Open leaves the address without its token, keeping its language', async () => {
    history.replaceState(null, '', `/guest#${TOKEN}.fr`);
    answer = (method) => (method === 'POST' ? { status: 410, body: { error: 'link ended', code: 'link_ended' } } : { status: 200 });
    await start();
    const open = [...document.querySelectorAll('button')].find((b) => b.textContent === fr.messages['guest.open'])!;
    await act(async () => { open.click(); });
    await wait(30);
    expect(text()).toContain(fr.messages['guest.endedTitle']);
    expect(location.hash).toBe('#.fr');
    expect(location.hash).not.toContain(TOKEN);
    expect(startingLanguage(location, ['en'])).toBe('fr');
  });

  it('the currency prices are read in is kept on the link', async () => {
    history.replaceState(null, '', '/guest?link=l1');
    answer = (method, _url, body) => ({ status: 200, body: method === 'PATCH' ? page({ pricesIn: (body as { currency: string | null }).currency }) : page() });
    await start();
    expect(pricesBox()!.value).toBe('');
    expect(pricesBox()!.options[0]!.textContent).toContain('CHF');
    await choose(pricesBox()!, 'EUR');
    expect(sent.filter((x) => x.method === 'PATCH')).toEqual([{ method: 'PATCH', url: '/api/guest', body: { currency: 'EUR' } }]);
    expect(pricesBox()!.value).toBe('EUR');
    await choose(pricesBox()!, '');
    expect(sent.filter((x) => x.method === 'PATCH').at(-1)!.body).toEqual({ currency: null });
  });

  // slice 2.5 final review: the words the server writes (a birthday's name, "Someone") are in the page's language, not
  // only the link's. A fake server writes them as the real one does: in the language the request says, else the link's.
  describe('the server\'s words are in the language the page is shown in', () => {
    const SOMEONE: Record<string, string> = { en: 'Someone', fr: 'Quelqu’un' };
    /** A link in `link`'s language whose person nobody named: "Someone" in the language the request says, else the link's. */
    const server = (link: 'fr' | null) => {
      const heard: string[] = [];
      answer = (_method, _url, _body, headers) => {
        const said = headers['x-keepsake-language'];
        heard.push(said ?? '');
        const lang = said ?? link ?? 'en';
        return { status: 200, body: page({ language: link, person: { id: 'p_x', name: SOMEONE[lang] ?? lang } }) };
      };
      return heard;
    };
    const openButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent === en.messages['guest.open'] || b.textContent === fr.messages['guest.open'])!;
    const tap = async (b: HTMLButtonElement) => { await act(async () => { b.click(); }); await wait(40); };

    it('a choice made before Open on a link made in French: the page and the server\'s words are in English', async () => {
      history.replaceState(null, '', `/guest#${TOKEN}.fr`);
      const heard = server('fr');
      await start();
      await choose(languageBox(), 'en');
      // nothing is open yet: the choice stays on this device
      expect(sent).toEqual([]);
      await tap(openButton());
      expect(language()).toBe('en');
      expect(heard).toEqual(['en']);
      expect(text()).toContain('Someone');
      expect(text()).not.toContain('Quelqu’un');
      // the link keeps its maker's language: the choice was this device's
      expect(sent.some((x) => x.method === 'PATCH')).toBe(false);
    });

    it('a link left on "the language of their device" on a device that chose French: French words, and the link is left as it was', async () => {
      localStorage.setItem('keepsake-language', 'fr');
      history.replaceState(null, '', '/guest?link=l1');
      const heard = server(null);
      await start();
      expect(language()).toBe('fr');
      expect(heard).toEqual(['fr']);
      expect(text()).toContain('Quelqu’un');
      expect(text()).not.toContain('Someone');
      expect(sent.some((x) => x.method === 'PATCH')).toBe(false);
    });

    it('an older address on a link made in French: the page turns to French and asks for the server\'s words again in it', async () => {
      history.replaceState(null, '', `/guest#${TOKEN}`);
      const heard = server('fr');
      await start();
      expect(language()).toBe('en');
      await tap(openButton());
      expect(language()).toBe('fr');
      expect(heard).toEqual(['en', 'fr']);
      expect(text()).toContain('Quelqu’un');
      expect(text()).not.toContain('Someone');
    });

    it('a choice once open is sent with the change, so its answer is in it', async () => {
      history.replaceState(null, '', '/guest?link=l1#.fr');
      const heard = server('fr');
      await start();
      expect(text()).toContain('Quelqu’un');
      await choose(languageBox(), 'en');
      expect(heard).toEqual(['fr', 'en']);
      expect(text()).toContain('Someone');
      expect(text()).not.toContain('Quelqu’un');
    });
  });

  it('a link that has ended still has the switch, without a currency', async () => {
    history.replaceState(null, '', '/guest?link=l1');
    answer = () => ({ status: 410, body: { error: 'link ended', code: 'link_ended' } });
    await start();
    expect(languageBox()).not.toBeNull();
    expect(pricesBox()).toBeNull();
    await choose(languageBox(), 'fr');
    expect(text()).toContain(fr.messages['guest.endedTitle']);
    // no session: nothing is sent
    expect(sent.some((x) => x.method === 'PATCH')).toBe(false);
  });
});

describe('the pages before an account (slice 2.5)', () => {
  it('the welcome switches to French at once; signing in then saves French to the person', async () => {
    history.replaceState(null, '', '/welcome');
    answer = () => ({ status: 200, body: { mode: 'homerslab', signInUrl: '/start', joinUrl: null, edgeName: 'Hearth' } });
    await act(async () => { root.render(h(LocaleProvider, null, h(Welcome))); });
    await wait(20);
    expect(text()).toContain('Sign in with your Hearth account');
    await choose(languageBox(), 'fr');
    expect(text()).toContain('Se connecter avec votre compte Hearth');
    expect(document.documentElement.lang).toBe('fr');
    expect(deviceLanguage()).toBe('fr');
    // signing in: the household's first answer saves the choice made signed out, then the page stays in it
    const save = vi.fn(async () => undefined);
    await applyPersonLanguage({ language: null, role: 'adult' }, save, ['en']);
    expect(save).toHaveBeenCalledWith('fr');
    expect(language()).toBe('fr');
    expect(localStorage.getItem('keepsake-language-unsaved')).toBeNull();
  });

  it('the whole way: welcome in French, signed in, the app is French and French is saved', async () => {
    history.replaceState(null, '', '/');
    const me = { id: 'p_bea', name: 'Bea', role: 'adult', birthday: '1990-05-01', language: null } as unknown as Person;
    let signedIn = false;
    answer = (method, url) => {
      if (url.endsWith('/auth/session')) return { status: 200, body: { mode: 'standalone', signedIn, setupNeeded: false, edgeName: null } };
      if (url.endsWith('/household')) return { status: 200, body: { mode: 'standalone', me, people: [me], currency: 'CHF', timeZone: 'Europe/Zurich', placeName: null, guestLinks: true, calendarLinks: false, celebrations: [] } };
      if (method === 'PATCH' && url.endsWith('/me/settings')) return { status: 200, body: {} };
      if (url.endsWith('/home')) return { status: 200, body: { next: null, celebrations: [], wishes: [], suggestions: [], toApprove: [], suggested: [], thanks: [], thanked: [], gave: [], questions: [], together: [] } };
      if (url.endsWith('/notices')) return { status: 200, body: { notices: [] } };
      return { status: 200, body: {} };
    };
    await act(async () => { root.render(h(App)); });
    await wait(40);
    await choose(languageBox(), 'fr');
    expect(document.documentElement.lang).toBe('fr');
    // the page signs in (a passkey here): the next answer of /auth/session says so, and the household is read
    signedIn = true;
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => { root.render(h(App)); });
    await wait(60);
    expect(sent).toContainEqual({ method: 'PATCH', url: '/api/me/settings', body: { language: 'fr' } });
    expect(language()).toBe('fr');
    expect(document.querySelector('.ks-tabbar')?.textContent).toContain(fr.messages['tab.wishes']);
  });

  it('signing in standalone carries the switch too', async () => {
    await act(async () => { root.render(h(LocaleProvider, null, h(SignIn, { session: { mode: 'standalone', signedIn: false, setupNeeded: false, edgeName: null } as never, onSignedIn: () => undefined }))); });
    expect(languageBox()).not.toBeNull();
    await choose(languageBox(), 'fr');
    expect(text()).toContain(fr.messages['signIn.title']);
  });

  it('the error screen carries it', async () => {
    history.replaceState(null, '', '/');
    answer = () => 'offline';
    await act(async () => { root.render(h(App)); });
    await wait(30);
    await choose(languageBox(), 'fr');
    expect(text()).toContain(fr.messages['shell.noAnswer']);
  });

  it('the birthday asked first saves a choice to the person at once, and a failed save changes nothing', async () => {
    const me = { id: 'p_bea', name: 'Bea', role: 'adult', birthday: null } as unknown as Person;
    const household = { me, people: [me], mode: 'standalone' } as unknown as Household;
    const reload = vi.fn(async () => undefined);
    const render = () => act(async () => { root.render(h(LocaleProvider, null, h(HouseholdContext.Provider, { value: { household, reload } }, h(AskBirthday, {})))); });
    answer = () => ({ status: 503, body: { error: 'down', code: 'unavailable' } });
    await render();
    await choose(languageBox(), 'fr');
    expect(language()).toBe('en');
    expect(document.querySelector('.ks-foot-error')).not.toBeNull();
    answer = () => ({ status: 200, body: {} });
    await choose(languageBox(), 'fr');
    expect(sent.filter((x) => x.method === 'PATCH').at(-1)).toEqual({ method: 'PATCH', url: '/api/me/settings', body: { language: 'fr' } });
    expect(language()).toBe('fr');
    expect(reload).toHaveBeenCalled();
    // theirs, not this device's: the next person here is not given it
    expect(deviceLanguage()).toBeNull();
  });
});

describe('an edge address carries the language where the edge honours it', () => {
  const origin = 'https://gifts.example';
  it('an Authentik flow page gets ?locale=', () => {
    expect(withEdgeLanguage('/if/flow/gifts-enrollment/', 'fr', origin)).toBe('/if/flow/gifts-enrollment/?locale=fr');
    expect(withEdgeLanguage('https://auth.example/if/flow/join/?next=%2F', 'de', origin)).toBe('https://auth.example/if/flow/join/?next=%2F&locale=de');
  });
  it('any other address is left as it is', () => {
    expect(withEdgeLanguage('/outpost.goauthentik.io/start?rd=/', 'fr', origin)).toBe('/outpost.goauthentik.io/start?rd=/');
    expect(withEdgeLanguage('https://auth.example/join', 'fr', origin)).toBe('https://auth.example/join');
    expect(withEdgeLanguage('/if/flow/x/', 'pseudo', origin)).toBe('/if/flow/x/');
  });
});
