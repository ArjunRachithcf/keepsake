// The page's language (ADR 0015): `t()` for a message in it, `useLocale()` for a component that must draw again when
// it changes, `setLocale()` to change it. English is in the main bundle (it is every other language's fallback); each
// other language is a chunk of its own, loaded once and kept by the service worker with the shell, so a page in
// French opens offline in French. The language is known before React starts (main.tsx: `startLanguage`), and
// `<html lang dir>` follows it, so nothing is drawn in English first.
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { en, pseudo, READY, resolveLanguage, translator, type BaseKey, type Catalogue, type Key, type Params, type Situation, type TagFn } from '@keepsake/i18n';
import { LANGUAGES, type Language } from '@keepsake/contracts';
import { parse } from '../router';
import { guestFragment } from '../guest-address';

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
const changed = () => { tr = translator(current, en, { kid }); version++; for (const l of listeners) l(); tellPushText(); };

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
/**
 * The language the person signed in on this device last read in (their saved one, resolved): a page that may be theirs
 * starts in it, so Robin, who saved French, never sees the Loading screen or "did not answer" in English, offline
 * included, and the service worker is never told English in between (which would drop the kept French chunk). Forgotten
 * once the page finds nobody signed in (`signedOutLanguage`).
 */
const PERSON = 'keepsake-language-person';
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

/**
 * A language a guest chose on their page (slice 2.5): this device's, as ADR 0015 orders a guest's (the device's choice,
 * then the link's). It is not to be saved to a person: a guest is nobody's account, and someone who signs in on this
 * device later keeps their own saved language. A choice made signed out earlier and not yet saved is replaced by this
 * one, so its mark goes too: the guest's language is never saved to whoever signs in next.
 */
export function chooseGuestLanguage(code: Language): Promise<void> {
  store.set(DEVICE, code);
  store.set(UNSAVED, null);
  return setLocale(code);
}

/**
 * A language chosen signed in (the account sheet): saved to the person first, so a failed save changes nothing; then
 * the page is in it at once (whatever reads `useLocale()` draws again) and the next start of this device begins in it
 * while they are signed in. It is theirs, not this device's (ADR 0015): the device's own choice stays as it was, so the
 * next person here, or the signed-out pages after a sign-out, do not inherit it; a choice made signed out and not yet
 * saved is settled by this one.
 */
export async function choosePersonLanguage(code: Language, save: (l: Language) => Promise<unknown>): Promise<void> {
  await save(code);
  store.set(PERSON, code);
  store.set(UNSAVED, null);
  await setLocale(code);
}

// ---------- which language, and switching ----------
/**
 * The language a page starts in, before anything is drawn (ADR 0015): a guest's page by the guest's order (the device's
 * choice, then the link's language from the address, then the browser's); the welcome
 * as signed out; any other page in the language of the person last signed in here, if any (the page is theirs until
 * /auth/session says otherwise), else as signed out. `signed: false` asks for the signed-out order on any page.
 */
export function startingLanguage(loc: Pick<Location, 'pathname' | 'search'> & { hash?: string }, browser: readonly string[], dev = import.meta.env.DEV, signed = true): Lang {
  const query = new URLSearchParams(loc.search).get('l');
  if (dev && query === 'pseudo') return 'pseudo';
  const tab = parse(loc.pathname).tab;
  const person = store.get(PERSON);
  if (signed && tab !== 'guest' && tab !== 'welcome' && isLanguage(person)) return person;
  // a guest link's language is in its fragment (`/guest#<token>.<lang>`, slice 2.5), after the device's choice
  const situation: Situation = tab === 'guest' ? { as: 'guest', link: guestFragment(loc.hash ?? '').language } : { as: 'signed-out', query };
  return resolveLanguage(situation, { device: deviceLanguage(), browser, ready: READY });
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
  const want = resolveLanguage({ as: 'signed-in', saved }, { device, browser, ready: READY });
  store.set(PERSON, want);
  if (want !== language()) await setLocale(want);
}

/**
 * Nobody is signed in (after a sign-out, or a session that ended): the person's language and the kid register are
 * forgotten, and the page is in the signed-out order again (the device's choice, `?l=`, the browser, English).
 */
export async function signedOutLanguage(loc: Pick<Location, 'pathname' | 'search' | 'hash'> = location, browser: readonly string[] = navigator.languages ?? []): Promise<void> {
  store.set(PERSON, null);
  setReader({ kid: false });
  if (language() === 'pseudo') return;
  const want = startingLanguage(loc, browser, import.meta.env.DEV, false);
  if (want !== language()) await setLocale(want);
}

// ---------- the service worker keeps the loaded chunk, and the push's words ----------
let kept: string | null = null;
let pushReader = false;
let watching = false;
const worker = () => (typeof navigator === 'undefined' ? undefined : navigator.serviceWorker);
/** Tells the service worker which language chunk this page uses (null: English, in the main bundle). */
const tellChunk = () => worker()?.controller?.postMessage({ type: 'keep-language', path: kept });
/**
 * Tells the service worker the push's two strings in the page's language, with its code and direction (so a screen
 * reader speaks them in it), when this page is the one pushes are for.
 */
function tellPushText() {
  if (!pushReader) return;
  worker()?.controller?.postMessage({ type: 'keep-push-text', title: t('push.title'), body: t('push.body'), lang: current.code, dir: current.dir });
}
/** Both again whenever a worker takes over (a first install, or an update whose new SHELL dropped the kept chunk). */
function watchWorker() {
  const sw = worker();
  if (watching || !sw) return;
  watching = true;
  sw.addEventListener('controllerchange', () => { tellChunk(); tellPushText(); });
}
/** The language chunk this page uses, told now and whenever a worker takes over. */
function keepChunk(url: string | null) {
  kept = url ? new URL(url, location.href).pathname : null;
  watchWorker();
  tellChunk();
}

/**
 * Whether this page speaks for the person this device's pushes are for (ADR 0015, slice 2.7): signed in, on their own
 * pages, and the one who turned notifications on in this browser. Only then does the page tell the service worker the
 * push's words, now and at every change of language, so a push reads "Du nouveau dans Keepsake" for Robin, who reads
 * French. A guest page or the welcome in another language, or someone else signed in on a family computer, leaves them
 * as their person's page last told them.
 */
export function setPushReader(on: boolean) {
  if (on === pushReader) return;
  pushReader = on;
  watchWorker();
  tellPushText();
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
