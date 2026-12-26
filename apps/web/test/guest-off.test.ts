// @vitest-environment happy-dom
// A guest link while guests cannot reach Keepsake (KEEPSAKE_EDGE_GUESTS unset, or the edge forwards no client address):
// the server refuses the exchange with a 409, as it does for a link opened on two devices already. The page tells the
// two apart: "off" is not the link's fault, so it does not say "opened on two devices", and the link stays in the
// address to try again later.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REFUSALS } from '../../server/src/errors';
import { Guest, GUESTS_OFF } from '../src/pages/Guest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const TOKEN = 'a'.repeat(43);
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  history.replaceState(null, '', `/guest#${TOKEN}`);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

/** Opens the link against an exchange refused with this code (and its English, as the server sends it). */
const openWith = async (code: string, type = 'basic') => {
  const error = (REFUSALS as Record<string, string>)[code] ?? '';
  vi.stubGlobal('fetch', async () => ({ status: type === 'opaqueredirect' ? 0 : 409, ok: false, type, json: async () => ({ error, code }) }));
  await act(async () => { root.render(h(Guest)); });
  const open = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
  await act(async () => { open.click(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return host.textContent ?? '';
};

describe('a guest link while guests cannot reach Keepsake', () => {
  it('says guests cannot come in yet, not that it was opened on two devices, and keeps the link', async () => {
    const text = await openWith(GUESTS_OFF);
    expect(text).toContain('Guests can’t come in yet');
    expect(text).not.toContain('two devices already');
    expect(text).not.toContain('HomersLab');
    expect(text).not.toContain('Homeward');
    expect(location.hash).toBe(`#${TOKEN}`);
  });

  it('a link opened on two devices already still says so', async () => {
    const text = await openWith('link_two_devices');
    expect(text).toContain('Opened on two devices already');
    expect(location.hash).toBe('');
  });

  it('the edge redirecting the exchange is the edge failing, not the link: it says so and keeps the link', async () => {
    const text = await openWith('', 'opaqueredirect');
    expect(text).toContain('Keepsake did not answer');
    expect(text).not.toContain('does not open');
    expect(location.hash).toBe(`#${TOKEN}`);
  });

  it('the page knows the code the server refuses with', () => {
    expect(Object.keys(REFUSALS)).toContain(GUESTS_OFF);
  });

  it('decides by the code, not the English: the same words without the code are another 409', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 409, ok: false, type: 'basic', json: async () => ({ error: REFUSALS.guests_off }) }));
    await act(async () => { root.render(h(Guest)); });
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
    await act(async () => { open.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(host.textContent).not.toContain('Guests can’t come in yet');
  });
});
