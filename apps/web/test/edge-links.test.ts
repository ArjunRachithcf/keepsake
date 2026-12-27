// @vitest-environment happy-dom
// Under HomersLab the edge signs people in and out and invites them: "Sign out" is a plain link to its sign-out (this
// device's push subscription ends first, and the page leaves even when that fails or hangs), and "Invite someone" a
// plain link to its invitation, in a new tab.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeSignOut, leaveForSignOut } from '../src/account';
import type { Household } from '../src/api';
import { HouseholdContext } from '../src/household';
import { LinksList } from '../src/links';
import { HouseholdPage, InviteRow } from '../src/pages/HouseholdPage';
import { SignIn } from '../src/pages/SignIn';
import { setLocale } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { act(() => root.unmount()); document.body.innerHTML = ''; vi.useRealTimers(); vi.unstubAllGlobals(); await setLocale('en'); });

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

  // slice 2.5 review, finding 1: the invitation is the one Authentik flow page HomersLab links to, so it asks for the
  // admin's language; an address that is not a flow page is left as it is (the test above)
  it('an invitation at an Authentik flow page asks for the page\'s language', async () => {
    const url = 'https://auth.home.example:9443/if/flow/extended-family-invite-create/';
    await setLocale('fr');
    act(() => root.render(h(InviteRow, { url })));
    expect(host.querySelector('a')!.getAttribute('href')).toBe(`${url}?locale=fr`);
    await setLocale('en');
    act(() => root.render(h(InviteRow, { url: `${url}?next=%2F` })));
    expect(host.querySelector('a')!.getAttribute('href')).toBe(`${url}?next=%2F&locale=en`);
  });
});

describe('the name of what signs people in (KEEPSAKE_EDGE_NAME): the household\'s, else Homeward', () => {
  const me = { id: 'p_alex', name: 'Alex', role: 'admin', managers: [], signsIn: true };
  const household = (edgeName: string | null) => ({
    me, people: [me], currency: 'CHF', addFromLink: false, mode: 'homerslab', timeZone: 'UTC', signOutUrl: null, inviteUrl: 'https://home.example/invite', edgeName,
  }) as unknown as Household;
  const page = async (edgeName: string | null) => {
    vi.stubGlobal('fetch', async (url: string) => ({ status: 200, ok: true, type: 'basic', json: async () => (url.endsWith('/links') ? { links: [] } : { upcoming: [] }) }));
    await act(async () => { root.render(h(HouseholdContext.Provider, { value: { household: household(edgeName), reload: async () => undefined } }, h(HouseholdPage))); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    return host.textContent ?? '';
  };

  it('Family settings names it: people, leaving and inviting', async () => {
    const text = await page('Hearth');
    expect(text).toContain('People and roles come from Hearth.');
    expect(text).toContain('Someone leaves the family in Hearth.');
    expect(text).toContain('In Hearth, in a new tab.');
    expect(text).not.toContain('HomersLab');
    expect(text).not.toContain('Homeward');
  });

  it('none given: Homeward', async () => {
    const text = await page(null);
    expect(text).toContain('People and roles come from Homeward.');
    expect(text).toContain('In Homeward, in a new tab.');
    expect(text).not.toContain('HomersLab');
  });

  it('the list of guest links says the household\'s edge lets guests in, and names no product', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 200, ok: true, type: 'basic', json: async () => ({ links: [] }) }));
    const make = { label: 'Who it is for', field: 'label' as const, url: '/people/p_sam/links', button: 'Make a link' };
    await act(async () => { root.render(h(HouseholdContext.Provider, { value: { household: { ...household('Hearth'), guestLinks: false }, reload: async () => undefined } }, h(LinksList, { title: 'Shared by link', make }))); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const text = host.textContent ?? '';
    expect(text).toContain('Hearth lets guests in');
    expect(text).not.toContain('HomersLab');
    expect(text).not.toContain('Homeward');
  });

  it('the card for someone the edge signed in without a role names it too', () => {
    act(() => root.render(h(SignIn, { session: { mode: 'homerslab', signedIn: false, setupNeeded: false, edgeName: 'Hearth' }, onSignedIn: () => undefined })));
    expect(host.textContent).toContain('Open Keepsake from Hearth');
    expect(host.textContent).toContain('Hearth signs you in; Keepsake has no sign-in of its own here.');
    act(() => root.render(h(SignIn, { session: { mode: 'homerslab', signedIn: false, setupNeeded: false }, onSignedIn: () => undefined })));
    expect(host.textContent).toContain('Homeward signs you in');
    expect(host.textContent).not.toContain('HomersLab');
  });
});
