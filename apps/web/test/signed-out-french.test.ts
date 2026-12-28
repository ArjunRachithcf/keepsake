// @vitest-environment happy-dom
// Slice 2.2 (the extraction sweep, part 2): the pages before an account in French with no English word. The welcome in
// each of its states; signing in standalone (before its first admin too, and every way it can fail: no passkey here,
// none used, a browser without passkeys, offline, a step that took too long) and under HomersLab; the one-time links
// (the setup link and an invite, incomplete, used or replaced); the birthday asked before anything else, with every
// mistake its boxes can hold, for an adult and for a kid; and the error screen when Keepsake cannot be reached. What
// is shown, and what a screen reader hears, is checked word by word against English, as the guest journey's test does
// (guest-french.test.ts); a file name or a command is typed as it is, so it is left out.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '@keepsake/i18n';
import { fr } from '@keepsake/i18n/locales/fr';
import type { Household, Person } from '../src/api';
import { App } from '../src/App';
import { AskBirthday, readBirthday } from '../src/birthday';
import { HouseholdContext } from '../src/household';
import { LocaleProvider, setLocale, setReader } from '../src/i18n';
import { Enrol, passkeyName, SignIn, takeToken, Welcome } from '../src/pages/SignIn';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

/** The words of a text, lower case: letters, with an apostrophe inside a word. */
const words = (s: string) => (s.toLowerCase().match(/\p{L}[\p{L}’']*/gu) ?? []).map((w) => w.replace(/[’']+$/, ''));
/** A catalogue's words, without its placeholders, the names of a select's cases and tags. */
const messagesText = (m: Record<string, string | undefined>) => Object.values(m).join(' ')
  .replace(/\{[a-zA-Z]+, (plural|select|selectordinal),/g, ' ').replace(/\{[a-zA-Z]+(, de)?\}/g, ' ').replace(/[=\w]+ ?\{/g, ' ').replace(/<\/?[a-z]+>/g, ' ');
/** Words only English's catalogue has: one of them on a French page is English left there. */
const ENGLISH = (() => {
  const french = new Set(words(messagesText(fr.messages)));
  return new Set(words(messagesText(en.messages)).filter((w) => w.length > 2 && !french.has(w)));
})();
/** The words of what a page shows and says, without what is typed as it is (<code>). */
function pageWords(): string[] {
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const c of body.querySelectorAll('code')) c.remove();
  const said = [...document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')]
    .flatMap((e) => ['aria-label', 'title', 'placeholder', 'alt'].map((a) => e.getAttribute(a) ?? ''));
  // the setup link's file is named in a refusal's plain sentence too, where it cannot be <code>
  return words([body.textContent ?? '', ...said, document.title].join(' ').replaceAll('keys/setup-link.txt', ''));
}
const english = () => [...new Set(pageWords().filter((w) => ENGLISH.has(w)))];

let root: Root;
let answer: (method: string, url: string) => { status: number; body?: unknown } | 'offline' | 'redirect';
beforeAll(async () => { await setLocale('fr'); });
afterAll(async () => { await setLocale('en'); setReader({ kid: false }); });
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  answer = () => ({ status: 200 });
  vi.stubGlobal('fetch', async (url: string, init: { method?: string } = {}) => {
    const a = answer(init.method ?? 'GET', url);
    if (a === 'offline') throw new TypeError('Failed to fetch');
    // the edge sending an expired session to its sign-in (EdgeRedirect): a redirect the page cannot follow
    if (a === 'redirect') return { status: 0, ok: false, type: 'opaqueredirect', json: async () => ({}) };
    return { status: a.status, ok: a.status < 300, type: 'basic', json: async () => a.body ?? {} };
  });
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); history.replaceState(null, '', '/'); setReader({ kid: false }); });
const again = () => { act(() => root.unmount()); document.body.innerHTML = ''; root = createRoot(document.body.appendChild(document.createElement('div'))); };

const button = (name: RegExp) => [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? '')) as HTMLButtonElement;
const click = async (name: RegExp) => { await act(async () => { button(name).click(); }); await wait(30); };
const text = () => document.body.textContent ?? '';
const standalone = { mode: 'standalone', signedIn: false, setupNeeded: true, edgeName: null } as never;

describe('the pages before an account in French (slice 2.2)', () => {
  it('knows enough English to notice it', () => {
    for (const w of ['passkey', 'sign', 'link', 'born', 'birthday', 'year', 'reached']) expect(ENGLISH.has(w), w).toBe(true);
  });

  it('the welcome, in each state, and offline', async () => {
    for (const search of ['', '?s=waiting', '?s=approved', '?s=invited']) {
      history.replaceState(null, '', `/welcome${search}`);
      answer = () => ({ status: 200, body: { mode: 'homerslab', signInUrl: '/start', joinUrl: 'https://auth.example/join', edgeName: 'Hearth' } });
      await act(async () => { root.render(h(Welcome)); }); await wait(10);
      expect(text()).toContain('Se connecter avec votre compte Hearth');
      expect(english(), search).toEqual([]);
      again();
    }
    answer = () => 'offline';
    await act(async () => { root.render(h(Welcome)); }); await wait(10);
    expect(text()).toContain('injoignable');
    expect(english()).toEqual([]);
  });

  it('signing in standalone, before its first admin', async () => {
    await act(async () => { root.render(h(SignIn, { session: standalone, onSignedIn: () => undefined })); });
    expect(text()).toContain('Se connecter avec une clé d’accès');
    expect(text()).toContain('Keepsake attend son premier admin.');
    expect(document.querySelector('code')?.textContent).toBe('keys/setup-link.txt');
    expect(text()).toContain('Les souhaits et les fêtes de la famille.');
    expect(english()).toEqual([]);
  });

  it('every way signing in can fail says so in French', async () => {
    const cases: [ReturnType<typeof answer>, string][] = [
      [{ status: 401, body: { error: 'that passkey did not sign you in', code: 'passkey_no_match' } }, fr.messages['signIn.noPasskey']],
      [{ status: 429, body: { error: 'too many tries; wait a minute', code: 'too_many_tries' } }, fr.messages['refusal.too_many_tries']],
      [{ status: 401, body: { error: 'this sign-in step expired; start again', code: 'sign_in_step_expired' } }, fr.messages['refusal.sign_in_step_expired']],
      ['offline', fr.messages['error.unreachable']],
      // the options come, and this browser (happy-dom) has no passkeys at all
      [{ status: 200, body: { challengeId: 'c', options: { challenge: 'x' } } }, fr.messages['passkey.unsupported']],
    ];
    for (const [a, said] of cases) {
      answer = () => a;
      await act(async () => { root.render(h(SignIn, { session: { ...(standalone as object), setupNeeded: false } as never, onSignedIn: () => undefined })); });
      await click(/^Se connecter avec une clé d’accès/);
      expect(document.querySelector('.notice-error')?.textContent).toBe(said);
      expect(english(), said).toEqual([]);
      again();
    }
  });

  it('signing in under HomersLab names what signs people in', async () => {
    await act(async () => { root.render(h(SignIn, { session: { mode: 'homerslab', signedIn: false, setupNeeded: false, edgeName: 'Hearth' } as never, onSignedIn: () => undefined })); });
    expect(text()).toContain('Ouvrez Keepsake depuis Hearth');
    expect(text()).toContain('C’est Hearth qui vous connecte');
    expect(english()).toEqual([]);
  });

  it('the setup link: its page, then a link that was replaced', async () => {
    answer = () => ({ status: 400, body: { error: 'name: required', code: 'field_required', params: { field: 'name' } } });
    await act(async () => { root.render(h(Enrol, { kind: 'setup', token: 't'.repeat(43), onSignedIn: () => undefined })); }); await wait(10);
    expect(document.querySelector('h1')?.textContent).toBe('Configurer Keepsake');
    expect(text()).toContain('Lien de configuration à usage unique');
    expect(document.querySelector('.notice-error')).toBeNull();
    expect(english()).toEqual([]);
    again();
    answer = () => ({ status: 401, body: { error: 'this link is unknown, used or expired', code: 'link_gone' } });
    await act(async () => { root.render(h(Enrol, { kind: 'setup', token: 't'.repeat(43), onSignedIn: () => undefined })); }); await wait(10);
    expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['enrol.setupGone'].replace('{file}', 'keys/setup-link.txt'));
    expect(english()).toEqual([]);
  });

  it('a one-time link keeps the page\'s language in the address when its token is taken out', () => {
    history.replaceState(null, '', `/enrol?l=fr#${'t'.repeat(43)}`);
    expect(takeToken()).toBe('t'.repeat(43));
    expect([location.pathname, location.search, location.hash]).toEqual(['/enrol', '?l=fr', '']);
  });

  it('an invite: whom it welcomes, its passkey named in French, and one that is incomplete or used', async () => {
    answer = () => ({ status: 200, body: { challengeId: 'c', options: {}, person: { id: 'p_anne', name: 'Anne' } } });
    await act(async () => { root.render(h(Enrol, { kind: 'enrol', token: 't'.repeat(43), onSignedIn: () => undefined })); }); await wait(10);
    expect(document.querySelector('h1')?.textContent).toBe('Bienvenue, Anne');
    expect(document.title).toBe('Bienvenue, Anne · Keepsake');
    expect(english()).toEqual([]);
    again();
    await act(async () => { root.render(h(Enrol, { kind: 'enrol', token: null, onSignedIn: () => undefined })); });
    expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['enrol.incomplete']);
    expect(english()).toEqual([]);
    again();
    answer = () => ({ status: 401, body: { error: 'this link is unknown, used or expired', code: 'link_gone' } });
    await act(async () => { root.render(h(Enrol, { kind: 'enrol', token: 't'.repeat(43), onSignedIn: () => undefined })); }); await wait(10);
    expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['enrol.inviteGone']);
    expect(english()).toEqual([]);
  });

  it('a new passkey\'s name, in French, with no agreement to get wrong', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
    const tablet = 'Mozilla/5.0 (Linux; Android 15; Tab)';
    expect([passkeyName('Anne', iphone), passkeyName('Léo', tablet), passkeyName('', iphone), passkeyName('', tablet), passkeyName('', 'curl/8')])
      .toEqual(['iPhone d’Anne', 'Tablette Android de Léo', 'Cet iPhone', 'Cette tablette Android', 'Cet appareil']);
  });

  const me = (over: Partial<Person> = {}) => ({ id: 'p_ada', name: 'Ada', role: 'member', birthday: null, managers: [], signsIn: true, ...over }) as unknown as Person;
  const ask = (person: Person) => {
    const household = { me: person, people: [person], mode: 'standalone' } as unknown as Household;
    return h(HouseholdContext.Provider, { value: { household, reload: async () => undefined } }, h(AskBirthday, { onSignOut: () => undefined }));
  };
  const choose = async (day: string, month: string, year: string) => {
    const [d, m] = [...document.querySelectorAll('select')];
    const y = document.querySelector<HTMLInputElement>('.ks-birthday input')!;
    const setValue = (el: HTMLSelectElement | HTMLInputElement, v: string, kind: 'change' | 'input') => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v);
      el.dispatchEvent(new Event(kind, { bubbles: true }));
    };
    await act(async () => { setValue(d!, day, 'change'); setValue(m!, month, 'change'); setValue(y, year, 'input'); });
    await act(async () => { document.querySelector<HTMLFormElement>('.ks-birthday-form')!.requestSubmit(); }); await wait(10);
  };

  it('the birthday asked first, and every mistake its boxes can hold', async () => {
    await act(async () => { root.render(ask(me())); });
    expect(document.querySelector('h1')?.textContent).toBe('Quelle est votre date de naissance, Ada\u00a0?');
    expect(document.title).toBe('Votre anniversaire · Keepsake');
    expect(text()).toContain('Vous n’êtes pas Ada');
    expect(english()).toEqual([]);
    for (const [d, m, y, said] of [['', '', '', 'Choisissez le jour et le mois.'], ['31', '4', '', 'Il n’y a que 30 jours en avril.'], ['9', '5', '85', 'Écrivez l’année en quatre chiffres, par exemple 1985.'],
      ['30', '2', '1985', 'Il n’y a que 28 jours en février 1985.'], ['9', '5', '2099', 'Ce jour n’est pas encore arrivé\u00a0: vérifiez l’année.']]) {
      await choose(d!, m!, y!);
      expect(document.querySelector('.notice-error')?.textContent).toBe(said);
      expect(english(), said).toEqual([]);
    }
  });

  it('a kid reads the birthday asked first as a kid ("tu")', async () => {
    setReader({ kid: true });
    await act(async () => { root.render(ask(me({ role: 'kid' } as Partial<Person>))); });
    expect(document.querySelector('h1')?.textContent).toBe('Quelle est ta date de naissance, Ada\u00a0?');
    expect(text()).toContain('l’âge que tu fêtes');
    expect(text()).toContain('Tu n’es pas Ada');
    // the year is optional (slice 4.3); with one, the switch says who sees it, to a kid as a kid
    await choose('9', '5', '2016');
    expect(text()).toContain('Montrer mon âge');
    await act(async () => { document.querySelector<HTMLInputElement>('[role="switch"]')!.click(); });
    expect(text()).toContain('L’année reste entre toi et les grands qui s’occupent de ta liste.');
    answer = () => ({ status: 400, body: { error: 'birthday: a day, YYYY-MM-DD, or MM-DD without the year', code: 'birthday_date' } });
    await choose('9', '5', '');
    expect(document.querySelector('.notice-error')?.textContent).toBe('Choisis le jour et le mois. L’année est facultative.');
    expect(english()).toEqual([]);
  });

  it('the birthday asked first, sent while offline or refused by the server, still says it in French (review of slice 2.2)', async () => {
    const cases: [ReturnType<typeof answer>, string][] = [
      ['offline', fr.messages['error.unreachable']],
      [{ status: 400, body: { error: 'birthday: a day that has come', code: 'birthday_has_come' } }, fr.messages['refusal.birthday_has_come']],
      [{ status: 400, body: { error: 'birthday: a whole date, YYYY-MM-DD', code: 'birthday_whole_date' } }, fr.messages['refusal.birthday_whole_date']],
      [{ status: 400, body: { error: 'birthday: a day, YYYY-MM-DD, or MM-DD without the year', code: 'birthday_date' } }, fr.messages['refusal.birthday_date']],
      // the session ended meanwhile, standalone (the server's signed_out) and under HomersLab (the edge's redirect), and
      // the person was removed meanwhile (second review of slice 2.2)
      [{ status: 401, body: { error: 'sign in required', code: 'signed_out' } }, fr.messages['refusal.signed_out']],
      ['redirect', fr.messages['refusal.signed_out']],
      [{ status: 404, body: { error: 'no such person', code: 'no_such_person' } }, fr.messages['refusal.no_such_person']],
      // a proxy's page instead of Keepsake's answer: no code, no words of the server's
      [{ status: 502 }, fr.messages['error.wrong']],
    ];
    for (const [a, said] of cases) {
      answer = () => a;
      await act(async () => { root.render(ask(me())); });
      await choose('9', '5', '1985');
      expect(document.querySelector('.notice-error')?.textContent).toBe(said);
      expect(english(), said).toEqual([]);
      again();
    }
  });

  it('a one-time link opened where the edge signs people in says so in French', async () => {
    answer = () => ({ status: 404, body: { error: 'sign-in comes from the household\'s account, not from Keepsake', code: 'sign_in_at_edge' } });
    await act(async () => { root.render(h(Enrol, { kind: 'enrol', token: 't'.repeat(43), onSignedIn: () => undefined })); }); await wait(10);
    expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['refusal.sign_in_at_edge']);
    expect(english()).toEqual([]);
  });

  it('a failure already showing is rewritten when the language changes (review of slice 2.2)', async () => {
    // the app's provider, which draws a page again when the language changes
    const inLocale = (page: ReturnType<typeof h>) => h(LocaleProvider, null, page);
    await setLocale('en');
    try {
      // an invite without its token
      await act(async () => { root.render(inLocale(h(Enrol, { kind: 'enrol', token: null, onSignedIn: () => undefined }))); });
      expect(document.querySelector('.notice-error')?.textContent).toBe(en.messages['enrol.incomplete']);
      await act(async () => { await setLocale('fr'); });
      expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['enrol.incomplete']);
      again();
      // signing in while offline
      await setLocale('en');
      answer = () => 'offline';
      await act(async () => { root.render(inLocale(h(SignIn, { session: { ...(standalone as object), setupNeeded: false } as never, onSignedIn: () => undefined }))); });
      await click(/^Sign in with a passkey/);
      expect(document.querySelector('.notice-error')?.textContent).toBe(en.messages['error.unreachable']);
      await act(async () => { await setLocale('fr'); });
      expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['error.unreachable']);
      again();
      // a mistake in the birthday's boxes
      await setLocale('en');
      await act(async () => { root.render(inLocale(ask(me()))); });
      await choose('30', '2', '1985');
      expect(document.querySelector('.notice-error')?.textContent).toBe('February 1985 has only 28 days.');
      await act(async () => { await setLocale('fr'); });
      expect(document.querySelector('.notice-error')?.textContent).toBe('Il n’y a que 28 jours en février 1985.');
    } finally { await setLocale('fr'); }
  });

  it('a failure with no code of the server\'s is written when it shows too: a proxy\'s page, too many tries, the edge (second review of slice 2.2)', async () => {
    const inLocale = (page: ReturnType<typeof h>) => h(LocaleProvider, null, page);
    const cases: [ReturnType<typeof answer>, 'error.wrong' | 'error.tooMany' | 'error.noAnswer'][] = [
      // what Caddy sends when Keepsake is down: an HTML page, so no JSON, no code and no English of Keepsake's
      [{ status: 502 }, 'error.wrong'],
      [{ status: 429 }, 'error.tooMany'],
    ];
    try {
      for (const [a, key] of cases) {
        await setLocale('en');
        answer = () => a;
        await act(async () => { root.render(inLocale(h(SignIn, { session: { ...(standalone as object), setupNeeded: false } as never, onSignedIn: () => undefined }))); });
        await click(/^Sign in with a passkey/);
        expect(document.querySelector('.notice-error')?.textContent, key).toBe(en.messages[key]);
        await act(async () => { await setLocale('fr'); });
        expect(document.querySelector('.notice-error')?.textContent, key).toBe(fr.messages[key]);
        expect(english(), key).toEqual([]);
        again();
      }
      // the edge answering a public page's request (the welcome) instead of Keepsake, and a write on an expired session
      await setLocale('en');
      const { EdgeRedirect, message } = await import('../src/api');
      const [publicRead, write] = [new EdgeRedirect('/welcome'), new EdgeRedirect('/people/p_ada/birthday', 'PUT')];
      expect([message(publicRead), message(write)]).toEqual([en.messages['error.noAnswer'], en.messages['refusal.signed_out']]);
      await setLocale('fr');
      expect([message(publicRead), message(write)]).toEqual([fr.messages['error.noAnswer'], fr.messages['refusal.signed_out']]);
    } finally { await setLocale('fr'); }
  });

  it('an invite opened signed out after someone else used this device is French, its failure too (review of slice 2.2)', async () => {
    await setLocale('en');
    localStorage.setItem('keepsake-language-person', 'en');
    try {
      history.replaceState(null, '', '/enrol?l=fr');
      answer = (_m, url) => (url.endsWith('/auth/session') ? { status: 200, body: { mode: 'standalone', signedIn: false, setupNeeded: false, edgeName: null } } : { status: 200 });
      await act(async () => { root.render(h(App)); }); await wait(50);
      expect(document.documentElement.lang).toBe('fr');
      expect(document.querySelector('.notice-error')?.textContent).toBe(fr.messages['enrol.incomplete']);
      expect(english()).toEqual([]);
    } finally { localStorage.removeItem('keepsake-language-person'); await setLocale('fr'); }
  });

  it('the year in a mistake is written as typed, never grouped as a number', async () => {
    await setLocale('en');
    try { expect(readBirthday('30', '2', '1985', '2026-12-25')).toEqual({ error: 'February 1985 has only 28 days.' }); }
    finally { await setLocale('fr'); }
  });

  it('the error screen, when Keepsake cannot be reached', async () => {
    answer = () => 'offline';
    await act(async () => { root.render(h(App)); }); await wait(30);
    expect(text()).toContain('Keepsake n’a pas répondu.');
    expect(text()).toContain(fr.messages['error.unreachable']);
    expect(text()).not.toContain('Failed to fetch');
    expect(english()).toEqual([]);
  });
});
