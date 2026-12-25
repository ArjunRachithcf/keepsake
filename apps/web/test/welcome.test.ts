// @vitest-environment happy-dom
// The public welcome (ADR 0014): its only request is /api/welcome (a guest path; never /auth/session, which the edge
// answers with a redirect), "Sign in" is a plain link to the address the server was given, no address means no button,
// standalone goes to its own sign-in, and offline the page stays. And any API call the edge redirects (an expired
// session) sends the page to the front door instead of failing.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api';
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
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
const show = async () => { await act(async () => { root.render(h(Welcome)); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('the welcome', () => {
  it('is its own page: /welcome', () => {
    expect(parse('/welcome')).toEqual({ tab: 'welcome' });
  });

  it('asks only /api/welcome, and "Sign in" is a plain link to the address it gave', async () => {
    network(() => json({ mode: 'homerslab', signInUrl: '/outpost.goauthentik.io/start?rd=/' }));
    await show();
    expect(fetched.map((f) => f.url)).toEqual(['/api/welcome']);
    const a = host.querySelector('a.btn')!;
    expect(a.textContent).toBe('Sign in');
    expect(a.getAttribute('href')).toBe('/outpost.goauthentik.io/start?rd=/');
    expect(a.getAttribute('target')).toBeNull();
    expect(host.textContent).toContain('Wishes and celebrations for the family.');
  });

  it('no address under HomersLab: no button, and it stays', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'homerslab', signInUrl: null }));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it('standalone signs people in itself: it goes to its sign-in', async () => {
    const replace = vi.spyOn(location, 'replace').mockImplementation(() => undefined);
    network(() => json({ mode: 'standalone', signInUrl: null }));
    await show();
    expect(replace).toHaveBeenCalledWith('/');
    expect(host.querySelector('a.btn')).toBeNull();
  });

  it('offline: the page stays, says so, and offers no button', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    network(() => Promise.reject(new TypeError('Failed to fetch')));
    await show();
    expect(host.querySelector('a.btn')).toBeNull();
    expect(host.textContent).toContain('You’re offline.');
    expect(host.querySelector('.ks-auth-intro')).not.toBeNull();
  });
});

describe('an API call the edge redirects (an expired session)', () => {
  it('is never followed: the page goes to the front door, and the call does not settle with an error', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    const redirected = Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' });
    network(() => redirected);
    let settled = false;
    void api('/household').then(() => { settled = true; }, () => { settled = true; });
    await new Promise((r) => setTimeout(r, 0));
    expect(fetched[0]!.init?.redirect).toBe('manual');
    expect(assign).toHaveBeenCalledWith('/');
    expect(settled).toBe(false);
  });

  it('every other answer is read as before', async () => {
    const assign = vi.spyOn(location, 'assign').mockImplementation(() => undefined);
    network(() => json({ ok: true }));
    expect(await api('/health')).toEqual({ ok: true });
    expect(assign).not.toHaveBeenCalled();
  });
});
