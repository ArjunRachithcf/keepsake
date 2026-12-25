// @vitest-environment happy-dom
// A guest link while guests cannot reach Keepsake (KEEPSAKE_EDGE_GUESTS unset, or the edge forwards no client address):
// the server refuses the exchange with a 409, as it does for a link opened on two devices already. The page tells the
// two apart: "off" is not the link's fault, so it does not say "opened on two devices", and the link stays in the
// address to try again later.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MESSAGES } from '../../server/src/errors';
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

const openWith = async (error: string, type = 'basic') => {
  vi.stubGlobal('fetch', async () => ({ status: type === 'opaqueredirect' ? 0 : 409, ok: false, type, json: async () => ({ error }) }));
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
    const text = await openWith('this link was opened on two devices: ask whoever sent it for a new address');
    expect(text).toContain('Opened on two devices already');
    expect(location.hash).toBe('');
  });

  it('the edge redirecting the exchange is the edge failing, not the link: it says so and keeps the link', async () => {
    const text = await openWith('', 'opaqueredirect');
    expect(text).toContain('Keepsake did not answer');
    expect(text).not.toContain('does not open');
    expect(location.hash).toBe(`#${TOKEN}`);
  });

  it('the page knows the words the server refuses with', () => {
    expect(MESSAGES as readonly string[]).toContain(GUESTS_OFF);
  });
});
