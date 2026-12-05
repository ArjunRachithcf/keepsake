// @vitest-environment happy-dom
// Under HomersLab the edge signs people in and out and invites them: "Sign out" is a plain link to its sign-out (this
// device's push subscription ends first, and the page leaves even when that fails or hangs), and "Invite someone" a
// plain link to its invitation, in a new tab.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeSignOut, leaveForSignOut } from '../src/account';
import { InviteRow } from '../src/pages/HouseholdPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.useRealTimers(); });

describe('signing out at the edge', () => {
  it('ends this device\'s push subscription, then leaves for the sign-out', async () => {
    const log: string[] = [];
    await leaveForSignOut('/outpost.goauthentik.io/sign_out', async () => { log.push('unsubscribe'); }, (u) => log.push(`go ${u}`));
    expect(log).toEqual(['unsubscribe', 'go /outpost.goauthentik.io/sign_out']);
  });

  it('leaves even when unsubscribing fails, or hangs', async () => {
    const went: string[] = [];
    await leaveForSignOut('/out', () => Promise.reject(new Error('offline')), (u) => went.push(u));
    expect(went).toEqual(['/out']);
    vi.useFakeTimers();
    const left = leaveForSignOut('/out', () => new Promise(() => undefined), (u) => went.push(u));
    await vi.advanceTimersByTimeAsync(3000);
    await left;
    expect(went).toEqual(['/out', '/out']);
  });

  it('is a plain link to the edge\'s address (it works without the app\'s script)', () => {
    act(() => root.render(h(EdgeSignOut, { url: '/outpost.goauthentik.io/sign_out' })));
    const a = host.querySelector('a')!;
    expect(a.textContent).toBe('Sign out');
    expect(a.getAttribute('href')).toBe('/outpost.goauthentik.io/sign_out');
    expect(a.getAttribute('target')).toBeNull();
  });
});

describe('inviting at the edge', () => {
  it('"Invite someone" opens the edge\'s invitation in a new tab, without an opener or a referrer', () => {
    act(() => root.render(h(InviteRow, { url: 'https://home.example/invite' })));
    const a = host.querySelector('a')!;
    expect(a.textContent).toContain('Invite someone');
    expect(a.getAttribute('href')).toBe('https://home.example/invite');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
