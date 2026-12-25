// The page's language (ADR 0015): `t()` for a message in it, `useLocale()` for a component that must draw again when
// it changes, `setLocale()` to change it. English is in the main bundle (it is every other language's fallback); each
// other language is a chunk of its own, loaded once and kept by the service worker with the shell, so a page in
// French opens offline in French. The language is known before React starts (main.tsx: `startLanguage`), and
// `<html lang dir>` follows it, so nothing is drawn in English first.
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { en, pseudo, resolveLanguage, translator, type BaseKey, type Catalogue, type Key, type Params, type Situation, type TagFn } from '@keepsake/i18n';
import { LANGUAGES, type Language } from '@keepsake/contracts';

/** A language the page can be in: one of the five, or the development pseudo-locale. */
export type Lang = Language | 'pseudo';
export type MessageKey = BaseKey<Key>;

/** The other languages' chunks (English is here already). */
const LOADERS: Record<Exclude<Language, 'en'>, () => Promise<{ catalogue: Catalogue; url: string }>> = {
  fr: () => import('./chunks/fr'),
  de: () => import('./chunks/de'),
  hi: () => import('./chunks/hi'),
  ml: () => import('./chunks/ml'),
};

let current: Catalogue = en;
let kid = false;
let tr = translator(en, en, { kid });
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { tr = translator(current, en, { kid }); version++; for (const l of listeners) l(); };

/** A message in the page's language, for its reader (a kid reads the `@kid` variant where there is one). */
export const t = (key: MessageKey, params?: Params): string => tr.text(key, params);
/** A message whose tags the page makes (`{ b: (c) => <b>{c}</b> }`). */
export const rich = <T,>(key: MessageKey, params: Params, tags: Record<string, TagFn<T>>) => tr.rich(key, params, tags);
/** The `Intl` locale dates, numbers and money are written in (`en-GB` for English; Latin digits in every language). */
export const locale = () => current.locale;
/** The page's language. */
export const language = () => current.code as Lang;

/** Who reads: a kid gets the `@kid` messages. */
export function setReader(r: { kid: boolean }) {
  if (r.kid === kid) return;
  kid = r.kid;
  changed();
}

// ---------- this device's choice ----------
const DEVICE = 'keepsake-language';
/** Set when the choice was made signed out: it is saved to the person at their next sign-in. */
const UNSAVED = 'keepsake-language-unsaved';
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* a browser that keeps nothing */ } },
};
const isLanguage = (v: string | null): v is Language => v !== null && (LANGUAGES as readonly string[]).includes(v);
/** The language chosen on this device, if any. */
export const deviceLanguage = (): Language | null => { const v = store.get(DEVICE); return isLanguage(v) ? v : null; };

/** A language chosen on this device (the pickers, slice 2.5): kept here, and, when chosen signed out, saved to the person at their next sign-in. */
export function chooseLanguage(code: Language, signedIn: boolean): Promise<void> {
  store.set(DEVICE, code);
  store.set(UNSAVED, signedIn ? null : '1');
  return setLocale(code);
}

// ---------- which language, and switching ----------
/** The language a page starts in, before anything is drawn: a guest's page, or anyone else's as if signed out (ADR 0015). */
export function startingLanguage(loc: Pick<Location, 'pathname' | 'search'>, browser: readonly string[], dev = import.meta.env.DEV): Lang {
  const query = new URLSearchParams(loc.search).get('l');
  if (dev && query === 'pseudo') return 'pseudo';
  // a guest link's own language arrives with slice 2.5 (`/guest#<token>.<lang>`); until then a guest's is the device's
  const situation: Situation = loc.pathname === '/guest' ? { as: 'guest', link: null } : { as: 'signed-out', query };
  return resolveLanguage(situation, { device: deviceLanguage(), browser });
}

/** The page's language, its chunk loaded first (English if it cannot be: offline without it kept, say). */
export async function setLocale(code: Lang): Promise<void> {
  let next: Catalogue = en;
  let url: string | null = null;
  if (code === 'pseudo') next = pseudo;
  else if (code !== 'en') {
    try { ({ catalogue: next, url } = await LOADERS[code]()); } catch { next = en; }
  }
  current = next;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next.pseudo ? 'en' : next.code;
    document.documentElement.dir = next.dir;
  }
  keepChunk(url);
  changed();
}

/**
 * Once signed in, the person's language: a choice made on this device while signed out is saved to them first (and
 * used); else their saved language; else what this device and browser say. A development pseudo-locale stays.
 */
export async function applyPersonLanguage(me: { language?: Language | null; role: string }, save: (l: Language) => Promise<unknown>, browser: readonly string[] = navigator.languages ?? []): Promise<void> {
  setReader({ kid: me.role === 'kid' });
  if (language() === 'pseudo') return;
  let saved = me.language ?? null;
  const device = deviceLanguage();
  if (store.get(UNSAVED) && device) {
    // the choice is theirs now, saved or not (a failed save is tried again at the next sign-in)
    saved = device;
    try { await save(device); store.set(UNSAVED, null); } catch { /* kept for the next sign-in */ }
  }
  const want = resolveLanguage({ as: 'signed-in', saved }, { device, browser });
  if (want !== language()) await setLocale(want);
}

// ---------- the service worker keeps the loaded chunk ----------
let kept: string | null = null;
let told = false;
/** Tells the service worker which language chunk this page uses (null: English, in the main bundle), now and whenever it takes over. */
function keepChunk(url: string | null) {
  kept = url ? new URL(url, location.href).pathname : null;
  const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  if (!sw) return;
  const tell = () => sw.controller?.postMessage({ type: 'keep-language', path: kept });
  if (!told) { told = true; sw.addEventListener('controllerchange', tell); }
  tell();
}

// ---------- React ----------
const LocaleContext = createContext(0);
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => version;

/** Around the whole app, its early screens included: whatever reads `useLocale()` draws again when the language changes. */
export function LocaleProvider({ children }: { children: ReactNode }) {
  const v = useSyncExternalStore(subscribe, snapshot, snapshot);
  return <LocaleContext.Provider value={v}>{children}</LocaleContext.Provider>;
}

/** The page's language; a component that calls it draws again (with everything it renders) when it changes. */
export function useLocale() {
  useContext(LocaleContext);
  return { language: language(), dir: current.dir, t, rich, setLocale };
}
