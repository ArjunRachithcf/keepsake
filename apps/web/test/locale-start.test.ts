// @vitest-environment happy-dom
// The page's language is there before React draws anything, and every screen follows it, the early ones included
// (slice 0.4, review 0.4 #5): main.tsx renders only once the starting language is loaded, and LocaleProvider sits
// around the whole app, so the error screen of a page that cannot reach Keepsake is drawn again in a new language.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { setLocale } from '../src/i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the language before the first paint', () => {
  it('main.tsx creates the root only once the starting language is set', () => {
    const main = readFileSync(join(import.meta.dirname, '../src/main.tsx'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(main.match(/createRoot\(/g)).toHaveLength(1);
    expect(main).toMatch(/setLocale\(startingLanguage\([^;]*\)\)\.finally\(\(\) => \{\s*createRoot\(/);
  });
});

describe('the early screens follow the language', () => {
  let root: Root | undefined;
  afterEach(async () => { await act(async () => root?.unmount()); root = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ''; await setLocale('en'); });

  it('the error screen of a page that cannot reach Keepsake is drawn again in French', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    history.replaceState(null, '', '/');
    const el = document.body.appendChild(document.createElement('div'));
    await act(async () => { root = createRoot(el); root.render(h(App)); });
    await vi.waitFor(() => expect(el.textContent).toContain('Keepsake did not answer.'));
    await act(async () => { await setLocale('fr'); });
    expect(el.textContent).toContain('Keepsake n’a pas répondu.');
  });
});
