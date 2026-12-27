// @vitest-environment happy-dom
// The public welcome (ADR 0014, 0020): its only request is /api/welcome (a guest path; never /auth/session, which the
// edge answers with a redirect; never with the page's own ?s= or ?l=), three doors (sign in, a plain link to the address
// the server was given and the one place the edge is named; new in the family, a plain link to the edge's way to ask to
// join, or a word to ask for an invitation; and a link someone sent), ?s= swapping the doors for where someone stands,
// no address means no button, standalone goes to its own sign-in, and offline (or the edge redirecting it) the page stays. And an API call the edge
// redirects (an expired session) throws an EdgeRedirect: screens that would show it go to the front door instead, while
// signing out at the edge still ends this device's notifications and reaches the edge's sign-out.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveForSignOut } from '../src/account';
import { api, ApiError, EdgeRedirect, message } from '../src/api';
import { setLocale } from '../src/i18n';
import { Welcome, welcomeState } from '../src/pages/SignIn';
import { parse } from '../src/router';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
let fetched: { url: string; init?: RequestInit }[];
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); fetched = []; });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); history.replaceState(null, '', '/'); });

/** The network: `answer` plays Keepsake (or the edge) for each request. */
const network = (answer: (url: string) => Response | Promise<Response>) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { fetched.push({ url, init }); return answer(url); }));
/** The edge's 302 to its sign-in, as a fetch with redirect: 'manual' sees it. */
const redirected = () => Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const signInLink = () => host.querySelector<HTMLAnchorElement>('a.btn-lg');
const joinLink = () => host.querySelector<HTMLAnchorElement>('a.ks-door');
const show = async () => { await act(async () => { root.render(h(Welcome)); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('the welcome', () => {
  it('is its own page: /welcome', () => {
    expect(parse('/welcome')).toEqual({ tab: 'welcome' });
  });

  it('asks only /api/welcome, and "Sign in with your … account" is a plain link to the address it gave', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', joinUrl: null, edgeName: 'Homeward' }));
    await show();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
    const a = signInLink()!;
    expect(a.textContent).toBe('Sign in with your Homeward account');
    expect(a.classList.contains('btn-primary')).toBe(true);
    expect(a.getAttribute('target')).toBeNull();
    expect(host.textContent).toContain('Wishes and celebrations for the family.');
    expect(host.textContent).toContain('Welcome to Keepsake');
  });

  it('names what signs people in only in that button (KEEPSAKE_EDGE_NAME, else Homeward), never HomersLab', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', joinUrl: 'https://auth.example/join', edgeName: 'Hearth' }));
    await show();
    expect(signInLink()!.textContent).toBe('Sign in with your Hearth account');
    expect(host.textContent!.split('Hearth').length - 1).toBe(1);
    expect(host.textContent).not.toMatch(/HomersLab|Homeward|signs you in/);
    act(() => root.unmount()); root = createRoot(host);
    network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: null, edgeName: null }));
    await show();
    expect(signInLink()!.textContent).toBe('Sign in with your Homeward account');
  });

  it('offers three doors: sign in, new in the family (a plain link to the edge\'s way to ask), and a link someone sent', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', joinUrl: 'https://auth.example/source/oauth/login/google/', edgeName: 'Hearth' }));
    await show();
    const doors = host.querySelector('ul.ks-doors')!;
    expect(doors.getAttribute('aria-label')).toBe('Other ways in');
    expect([...doors.querySelectorAll('.row-title')].map((e) => e.textContent)).toEqual(['New in the family?', 'Got a link from someone?']);
    expect(doors.textContent).toContain('Make an account and someone in the family lets you in.');
    expect(doors.textContent).toContain('Open it from the message it came in.');
    const join = joinLink()!;
    expect(join.textContent).toBe('Ask to join');
    expect(join.getAttribute('href')).toBe('https://auth.example/source/oauth/login/google/');
    expect(join.getAttribute('target')).toBeNull();
    // the sign-in comes first, then the newcomer's door, then the link's
    const order = [signInLink()!, join, [...doors.querySelectorAll('.row-title')][1]!];
    expect(order.every((e, i) => i === 0 || (order[i - 1]!.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    // the page asked the server once and fetched neither address
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
  });

  it('the newcomer\'s door promises no email: the edge mails someone let in only from homelab 8.2 on', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: '/join', edgeName: 'Hearth' }));
    await show();
    expect(host.querySelector('ul.ks-doors')!.textContent).not.toMatch(/e-?mail/i);
    act(() => root.unmount()); root = createRoot(host);
    await setLocale('fr');
    try {
      await show();
      expect(host.querySelector('ul.ks-doors')!.textContent).toContain('Créez un compte');
      expect(host.querySelector('ul.ks-doors')!.textContent).not.toMatch(/e-?mail|courriel/i);
    } finally { await setLocale('en'); }
  });

  it('no join address: the newcomer\'s door says to ask for an invitation, with no button', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: null, edgeName: 'Homeward' }));
    await show();
    expect(host.textContent).toContain('New in the family?');
    expect(host.textContent).toContain('Ask someone in the family to invite you.');
    expect(joinLink()).toBeNull();
    expect(host.textContent).not.toContain('Ask to join');
  });

  it('no addresses at all under HomersLab: no button, and it stays', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'homerslab', signInUrl: null, joinUrl: null, edgeName: 'Homeward' }));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(host.textContent).toContain('Got a link from someone?');
    expect(replace).not.toHaveBeenCalled();
  });

  it('standalone signs people in itself: it goes to its sign-in', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'standalone', signInUrl: null, joinUrl: null, edgeName: null }));
    await show();
    expect(replace).toHaveBeenCalledWith('/');
    expect(host.querySelector('a.btn')).toBeNull();
  });

  it('offline or not answering: the page stays, says so, names nobody, offers no button, and still says where a link opens', async () => {
    network(() => Promise.reject(new TypeError('Failed to fetch')));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(host.textContent).toContain('Keepsake can’t be reached right now. Check you’re online, then try again.');
    expect(host.textContent).not.toMatch(/HomersLab|Homeward/);
    expect(host.textContent).not.toContain('New in the family?');
    expect(host.textContent).toContain('Got a link from someone?');
    expect(host.querySelector('.ks-auth-intro')).not.toBeNull();
  });

  it('is in the page\'s language, the edge\'s name still only in the button', async () => {
    await setLocale('fr');
    try {
      network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: '/join', edgeName: 'Hearth' }));
      await show();
      expect(signInLink()!.textContent).toBe('Se connecter avec votre compte Hearth');
      expect(joinLink()!.textContent).toBe('Demander à rejoindre');
      // a no-break space before "?" (docs/i18n.md), so it never sits alone on a line
      expect(host.textContent).toContain('Vous arrivez dans la famille\u00a0?');
      expect(host.textContent).toContain('Vous avez reçu un lien\u00a0?');
      expect(host.textContent).toContain('La surprise reste une surprise.');
      expect(host.textContent).not.toMatch(/Sign in|Welcome|New in the family/);
    } finally { await setLocale('en'); }
  });
});

describe('where someone stands: /welcome?s= (ADR 0020)', () => {
  it('reads waiting, approved and invited, and nothing else', () => {
    expect(welcomeState('?s=waiting')).toBe('waiting');
    expect(welcomeState('?s=approved&l=fr')).toBe('approved');
    expect(welcomeState('?l=de&s=invited')).toBe('invited');
    for (const q of ['', '?s=', '?s=Waiting', '?s=admin', '?s=waiting%20', '?state=waiting', '?s=approved,invited']) expect(welcomeState(q), q).toBeNull();
  });

  const cases = [
    ['waiting', 'Thanks for asking to join', 'Someone in the family has been told and will let you in.', false],
    ['approved', 'You’re in', 'Someone in the family let you in. Sign in to see the family’s wishes.', true],
    ['invited', 'Your account is ready', 'Your account comes from an invitation by someone in the family.', true],
  ] as const;
  it.each(cases)('?s=%s: its own words in place of the doors, and the query never leaves the page', async (s, title, text, primary) => {
    history.replaceState(null, '', `/welcome?s=${s}&l=en`);
    network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: '/join', edgeName: 'Hearth' }));
    await show();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
    expect(host.querySelector('h1.ks-auth-title')!.textContent).toBe(title);
    expect(host.querySelector('h2.title')!.textContent).toBe(title);
    expect(host.textContent).toContain(text);
    expect(host.querySelector('ul.ks-doors')).toBeNull();
    expect(joinLink()).toBeNull();
    // the sign-in stays, for once they are in: waiting, it is not the first thing to do
    expect(signInLink()!.textContent).toBe('Sign in with your Hearth account');
    expect(signInLink()!.classList.contains('btn-primary')).toBe(primary);
    // waiting, an outline (keepsake.css), not a smaller copy of the filled button
    expect(signInLink()!.classList.contains('ks-btn-outline')).toBe(!primary);
  });

  it('any other ?s= shows the plain welcome', async () => {
    history.replaceState(null, '', '/welcome?s=admin');
    network(() => json({ mode: 'homerslab', signInUrl: '/start', joinUrl: '/join', edgeName: 'Hearth' }));
    await show();
    expect(host.querySelector('h1.ks-auth-title')!.textContent).toBe('Wishes and celebrations for the family');
    expect(host.querySelector('ul.ks-doors')).not.toBeNull();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
  });
});

describe('the edge redirects /api/welcome', () => {
  it('is a failure: the notice shows, and the page never goes anywhere (the front door would bring it back here)', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => redirected());
    await show();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
    expect(host.textContent).toContain('Keepsake can’t be reached right now.');
    expect(host.querySelector('a.btn')).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('an API call the edge redirects (an expired session)', () => {
  it('is never followed: it throws an EdgeRedirect, and goes nowhere by itself', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => redirected());
    const e = await api('/household').catch((x: unknown) => x);
    expect(fetched[0]!.init?.redirect).toBe('manual');
    expect(e).toBeInstanceOf(EdgeRedirect);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as EdgeRedirect).status).toBe(401);
    expect(assign).not.toHaveBeenCalled();
  });

  it('a screen that would show it leaves for the front door instead, with nothing to show', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => redirected());
    const e = await api('/household').catch((x: unknown) => x);
    expect(message(e)).toBe('');
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('a write is never taken away: the screen says they were signed out, and keeps the page and what they typed', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => redirected());
    const e = await api('/wishes', { method: 'POST', body: { name: 'A kite' } }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(EdgeRedirect);
    expect((e as EdgeRedirect).toFrontDoor).toBe(false);
    expect(message(e)).toBe('You’ve been signed out. Sign in again in a new tab, then try this again.');
    expect(assign).not.toHaveBeenCalled();
  });

  it('a draw refused this way, after its celebration was made, says why instead of an empty notice (Celebrations)', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => redirected());
    const e = await api('/celebrations/c_1/draw', { method: 'POST', body: {} }).catch((x: unknown) => x);
    expect(message(e)).toBe('You’ve been signed out. Sign in again in a new tab, then try this again.');
    expect(assign).not.toHaveBeenCalled();
  });

  it('on a guest path it is only a failure: a guest is never taken to the household\'s front door', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => redirected());
    const e = await api('/guest').catch((x: unknown) => x);
    expect(message(e)).toBe('Keepsake did not answer. Try again in a moment.');
    expect(assign).not.toHaveBeenCalled();
  });

  it('signing out at the edge goes on: this device\'s notifications end, then the edge\'s sign-out, never the front door', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    const unsubscribe = vi.fn(async () => true);
    vi.stubGlobal('PushManager', class {});
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example/1', unsubscribe }) } }),
    } });
    network(() => redirected());
    const went: string[] = [];
    try { await leaveForSignOut('/outpost.goauthentik.io/sign_out', undefined, (u) => went.push(u)); } finally { delete (navigator as { serviceWorker?: unknown }).serviceWorker; }
    expect(fetched.map((f) => f.url)).toEqual(['/api/push/unsubscribe']);
    expect(unsubscribe).toHaveBeenCalled();
    expect(went).toEqual(['/outpost.goauthentik.io/sign_out']);
    expect(assign).not.toHaveBeenCalled();
  });

  it('every other answer is read as before', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => json({ ok: true }));
    expect(await api('/health')).toEqual({ ok: true });
    expect(assign).not.toHaveBeenCalled();
  });
});
