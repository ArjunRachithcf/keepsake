// @vitest-environment happy-dom
// The public welcome (ADR 0014): its only request is /api/welcome (a guest path; never /auth/session, which the edge
// answers with a redirect), "Sign in" is a plain link to the address the server was given, no address means no button,
// standalone goes to its own sign-in, and offline (or the edge redirecting it) the page stays. And an API call the edge
// redirects (an expired session) throws an EdgeRedirect: screens that would show it go to the front door instead, while
// signing out at the edge still ends this device's notifications and reaches the edge's sign-out.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveForSignOut } from '../src/account';
import { api, ApiError, EdgeRedirect, message } from '../src/api';
import { Welcome } from '../src/pages/SignIn';
import { parse } from '../src/router';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
let fetched: { url: string; init?: RequestInit }[];
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); fetched = []; });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The network: `answer` plays Keepsake (or the edge) for each request. */
const network = (answer: (url: string) => Response | Promise<Response>) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { fetched.push({ url, init }); return answer(url); }));
/** The edge's 302 to its sign-in, as a fetch with redirect: 'manual' sees it. */
const redirected = () => Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const show = async () => { await act(async () => { root.render(h(Welcome)); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('the welcome', () => {
  it('is its own page: /welcome', () => {
    expect(parse('/welcome')).toEqual({ tab: 'welcome' });
  });

  it('asks only /api/welcome, and "Sign in" is a plain link to the address it gave', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', edgeName: 'Homeward' }));
    await show();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
    const a = host.querySelector('a.btn')!;
    expect(a.textContent).toBe('Sign in');
    expect(a.getAttribute('href')).toBe('/outpost.goauthentik.io/start?rd=/');
    expect(a.getAttribute('target')).toBeNull();
    expect(host.textContent).toContain('Wishes and celebrations for the family.');
  });

  it('names what signs people in as the server was told (KEEPSAKE_EDGE_NAME), else Homeward, never HomersLab', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/', edgeName: 'Rachith' }));
    await show();
    expect(host.textContent).toContain('Rachith signs you in; Keepsake has no sign-in of its own here.');
    expect(host.textContent).not.toMatch(/HomersLab|Homeward/);
    act(() => root.unmount()); root = createRoot(host);
    network(() => json({ mode: 'homerslab', signInUrl: null, edgeName: null }));
    await show();
    expect(host.textContent).toContain('Homeward signs you in; Keepsake has no sign-in of its own here.');
  });

  it('offline it names nobody: no name it was not told', async () => {
    network(() => Promise.reject(new TypeError('Failed to fetch')));
    await show();
    expect(host.textContent).toContain('Your household’s account signs you in');
    expect(host.textContent).not.toMatch(/HomersLab|Homeward/);
  });

  it('no address under HomersLab: no button, and it stays', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'homerslab', signInUrl: null, edgeName: 'Homeward' }));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it('standalone signs people in itself: it goes to its sign-in', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'standalone', signInUrl: null, edgeName: null }));
    await show();
    expect(replace).toHaveBeenCalledWith('/');
    expect(host.querySelector('a.btn')).toBeNull();
  });

  it('offline or not answering: the page stays, says so, and offers no button', async () => {
    network(() => Promise.reject(new TypeError('Failed to fetch')));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(host.textContent).toContain('Keepsake can’t be reached right now. Check you’re online, then try again.');
    expect(host.querySelector('.ks-auth-intro')).not.toBeNull();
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
