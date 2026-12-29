// @vitest-environment happy-dom
// A push's words in its reader's language (ADR 0015, slice 2.7): the push stays {"v":1}, and the page of the person this
// device's pushes are for tells the service worker the two strings it shows, in that person's language, at once and at
// every change of language. Any other page (a guest's, the welcome, someone else signed in on a family computer)
// leaves them as they were.
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocale, setPushReader, setReader } from '../src/i18n';
import { useKeepSubscription } from '../src/notify';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
interface Posted { type: string; path?: string | null; title?: string; body?: string; lang?: string; dir?: string }
let posted: Posted[] = [];
// one worker container for the whole file, as a browser has one navigator.serviceWorker for the page's life
const controller = { postMessage: (m: Posted) => { posted.push(m); } };
const sw: EventTarget & { controller: typeof controller | null } = Object.assign(new EventTarget(), { controller });
Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
beforeEach(() => { posted = []; sw.controller = controller; });
afterEach(async () => {
  setPushReader(false);
  setReader({ kid: false });
  await setLocale('en');
  localStorage.clear();
});
const texts = () => posted.filter((m) => m.type === 'keep-push-text').map(({ title, body }) => ({ title, body }));

describe('the page tells the service worker the push\'s words', () => {
  it('in the page\'s language once it speaks for the push\'s person, and again at every change of language', async () => {
    setPushReader(true);
    expect(texts()).toEqual([{ title: 'Keepsake', body: 'Something new in Keepsake' }]);
    await setLocale('fr');
    expect(texts().at(-1)).toEqual({ title: 'Keepsake', body: 'Du nouveau dans Keepsake' });
    await setLocale('de');
    expect(texts().at(-1)).toEqual({ title: 'Keepsake', body: 'Etwas Neues in Keepsake' });
    // with the language's code and direction, so a screen reader speaks the words in German
    expect(posted.filter((m) => m.type === 'keep-push-text').map(({ lang, dir }) => ({ lang, dir }))).toEqual([
      { lang: 'en', dir: 'ltr' }, { lang: 'fr', dir: 'ltr' }, { lang: 'de', dir: 'ltr' },
    ]);
    await setLocale('hi');
    expect(posted.at(-1)).toEqual({ type: 'keep-push-text', title: 'Keepsake', body: 'Keepsake में कुछ नया', lang: 'hi', dir: 'ltr' });
    await setLocale('ml');
    expect(posted.at(-1)).toEqual({ type: 'keep-push-text', title: 'Keepsake', body: 'Keepsake-ൽ പുതിയത്', lang: 'ml', dir: 'ltr' });
    // the language chunk is told as before, beside the words
    expect(posted.some((m) => m.type === 'keep-language' && typeof m.path === 'string')).toBe(true);
  });

  it('a kid reads the same words: the push names nobody and speaks to nobody', async () => {
    setPushReader(true);
    setReader({ kid: true });
    expect(texts().at(-1)).toEqual({ title: 'Keepsake', body: 'Something new in Keepsake' });
  });

  it('a page that does not speak for the push\'s person tells nothing, whatever language it changes to', async () => {
    await setLocale('fr');
    await setLocale('de');
    expect(texts()).toEqual([]);
    setPushReader(true);
    setPushReader(false);
    posted.length = 0;
    await setLocale('fr');
    expect(texts()).toEqual([]);
  });

  it('a worker that takes over (a first install, or an update) is told again', async () => {
    await setLocale('fr');
    setPushReader(true);
    posted.length = 0;
    sw.dispatchEvent(new Event('controllerchange'));
    expect(texts()).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake' }]);
    expect(posted.map((m) => m.type).sort()).toEqual(['keep-language', 'keep-push-text']);
  });

  it('without a controlling worker nothing is posted and nothing throws', () => {
    sw.controller = null;
    expect(() => setPushReader(true)).not.toThrow();
    expect(texts()).toEqual([]);
  });
});

describe('whose page speaks for the push (useKeepSubscription)', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; });
  const Hook = ({ me }: { me: string | null }) => { useKeepSubscription(me); return null; };
  const as = (me: string | null) => act(() => root.render(h(Hook, { me })));

  it('the person who turned notifications on in this browser: their page tells the words in their language', async () => {
    localStorage.setItem('keepsake.push.person', 'p_robin');
    await setLocale('fr');
    as('p_robin');
    expect(texts()).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake' }]);
  });

  it('someone else signed in on this browser, or nobody (a guest page, the welcome): the words stay as they were', async () => {
    localStorage.setItem('keepsake.push.person', 'p_robin');
    as('p_robin');
    posted.length = 0;
    as('p_sam');
    await setLocale('de');
    as(null);
    await setLocale('fr');
    expect(texts()).toEqual([]);
  });

  it('a browser where nobody turned notifications on tells nothing', async () => {
    as('p_robin');
    await setLocale('fr');
    expect(texts()).toEqual([]);
  });
});
