// The API client: same origin, cookies only (the session is HttpOnly), JSON in and out. A refusal carries the server's
// code, which the page decides by (and, from the catalogue, writes in the reader's language: ADR 0015), and its English,
// shown until then. The browser adds the Origin header every change needs.
export type * from '@keepsake/contracts';
import { en } from '@keepsake/i18n';
import { language, t, type MessageKey } from './i18n';

/** What signs people in under HomersLab when the household names nothing else (KEEPSAKE_EDGE_NAME; Homeward ADR 0022). */
export const DEFAULT_EDGE_NAME = 'Homeward';

/** A refusal's params (a field's problem): a field name, whole numbers, lists of the code's own words. */
export type RefusalParams = Record<string, string | number | string[]>;

export class ApiError extends Error {
  /**
   * The refusal's code (apps/server/src/errors.ts); null when Keepsake did not answer with one (the edge, the network).
   * `key` is the catalogue's sentence for a failure that has neither a code nor the server's words (a proxy's page, the
   * edge's redirect): `message` writes it when it is shown, so it follows a change of language; its message is the English.
   */
  constructor(readonly status: number, message: string, readonly code: string | null = null, readonly params: RefusalParams | null = null,
    readonly key: MessageKey | null = null) { super(message); }
}

/** A refusal read from Keepsake's answer: its code and English, or, with neither, the catalogue's sentence for its status. */
function refusal(status: number, data: unknown): ApiError {
  const { error: msg, code, params } = (data ?? {}) as { error?: string; code?: string; params?: RefusalParams };
  const key: MessageKey = status === 429 ? 'error.tooMany' : 'error.wrong';
  return new ApiError(status, msg ?? en.messages[key], typeof code === 'string' ? code : null, params ?? null, msg ? null : key);
}

/**
 * A failure that is a catalogue sentence, written when it is shown (`message`), so it reads in the language of that
 * moment: Keepsake out of reach, the browser's passkey failures (passkeys.ts). Its own message is the English, for logs.
 */
export class Worded extends Error {
  /** `cause` keeps what was replaced (the library's own failure), for whoever runs Keepsake to read. */
  constructor(readonly key: MessageKey, options?: { cause?: unknown }) { super(en.messages[key], options); }
}

/**
 * The network failed before Keepsake answered: offline, or nothing there. Only the request itself is turned into this, so
 * a bug in the code around it (a TypeError of its own) still reads as itself, not as the network.
 */
export class Unreachable extends Worded {
  constructor() { super('error.unreachable'); }
}

/** Whether a failure is the server's refusal with this status and code: what a page decides by, never the English. */
export const refused = (e: unknown, status: number, code: string): e is ApiError => e instanceof ApiError && e.status === status && e.code === code;

/** The pages anyone may open under HomersLab (the manifest's guest paths): the edge never asks them for a session. */
const publicPath = (path: string) => path === '/welcome' || path === '/guest' || path.startsWith('/guest/');

/**
 * The edge answered instead of Keepsake (ADR 0014): Keepsake's API never redirects (apps/server/src/seam.ts), so under
 * HomersLab a redirect is the edge sending an expired session to its sign-in, on another origin a fetch cannot follow.
 * It is thrown like any failure, so whatever must go on (ending this device's notifications on the way to the edge's
 * sign-out) goes on. A read that fails this way leaves for the front door (`toFrontDoor`, acted on by `message`): there
 * is nothing on the page to lose. A write never does: the screen keeps what the person typed and says they were signed
 * out (`signedOut`, the words of the server's own `signed_out`). On a public path neither: it is only a failure, since the front door would take a guest away, or
 * bring the welcome back to itself.
 */
export class EdgeRedirect extends ApiError {
  readonly toFrontDoor: boolean;
  readonly signedOut: boolean;
  constructor(path: string, method = 'GET') {
    const member = !publicPath(path);
    const read = method === 'GET' || method === 'HEAD';
    const key: MessageKey = member && !read ? 'refusal.signed_out' : 'error.noAnswer';
    super(401, en.messages[key], null, null, key);
    this.toFrontDoor = member && read;
    this.signedOut = member && !read;
  }
}

/** The guest link this page is for (ADR 0009, review M-a): every guest request names it, since one browser may hold several. */
let guestLink: string | null = null;
export const setGuestLink = (id: string | null) => { guestLink = id; };

/**
 * What every guest request carries: the link it is for (once known), and the language the page is shown in (ADR 0015),
 * so the words the server writes on it (a birthday's name, "Someone") are in the page's language, not only the link's.
 */
function guestHeaders(path: string): Record<string, string> {
  if (!path.startsWith('/guest')) return {};
  const shown = language();
  // the dev-only pseudo-locale is none of the five: the server writes in the link's language then
  const h: Record<string, string> = shown === 'pseudo' ? {} : { 'x-keepsake-language': shown };
  if (guestLink && path !== '/guest/session') h['x-keepsake-link'] = guestLink;
  return h;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...guestHeaders(path) };
  const method = (init.method ?? 'GET').toUpperCase();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // A redirect is never followed: it is the edge's (EdgeRedirect).
      redirect: 'manual',
    });
  } catch {
    // the browser's own words for it ("Failed to fetch", "Load failed") are English: the catalogue's sentence instead
    throw new Unreachable();
  }
  if (res.type === 'opaqueredirect') throw new EdgeRedirect(path, method);
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw refusal(res.status, data);
  return data as T;
}

/** A guest's file: fetched, since a guest's request names their link, then handed to the device. */
export async function saveGuestFile(path: string, name: string): Promise<void> {
  let res: Response;
  try { res = await fetch(`/api${path}`, { credentials: 'same-origin', headers: guestHeaders(path) }); }
  catch { throw new Unreachable(); }
  // a refusal as `api` reads it, so its code gets the page's words (a link that stopped working, slice 2.1)
  if (!res.ok) throw refusal(res.status, await res.json().catch(() => ({})));
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// The server writes its messages in lower case, to fit in a sentence; on their own they start with a capital.
// Every screen that shows a failure gets its words here, so this is where a read on an expired session at the edge leaves
// for the front door, and the edge takes it from there (ADR 0014). Its words are empty: no notice shows while the page
// leaves. A write on an expired session stays, and says the person was signed out (EdgeRedirect).
export const message = (e: unknown) => {
  if (e instanceof EdgeRedirect && e.toFrontDoor) {
    location.assign('/');
    return '';
  }
  if (e instanceof Worded) return t(e.key);
  const words = e instanceof ApiError && e.code ? refusalWords(e.code, e.params) : undefined;
  if (words) return words;
  if (e instanceof ApiError && e.key) return t(e.key);
  const m = e instanceof Error && e.message ? e.message : t('error.wrong');
  return m.charAt(0).toUpperCase() + m.slice(1);
};

/** A failure kept by a page until it shows it, so its words are written then: a change of language rewrites them. */
export interface Failure { e: unknown }

/**
 * Keeps a failure for `message` to write when it is shown, in the language of that moment (the pages before an account,
 * where the language can change under a failure already showing). A read on an expired session at the edge leaves for
 * the front door at once, as `message` does, and is not kept: nothing would show while the page leaves.
 */
export function keepFailure(e: unknown): Failure | null {
  if (e instanceof EdgeRedirect && e.toFrontDoor) { location.assign('/'); return null; }
  return { e };
}

/**
 * The few refusals whose English names a request field, in words for a person until the catalogue writes every code
 * (slice 0.4): the draw's reveal day read "RevealOn: …" (persona review 3.5 M).
 */
const WORDS: Partial<Record<string, string>> = {
  reveal_on_after: 'Choose a day after the celebration to show who drew whom, or keep it secret for good.',
};

/**
 * A refusal in the reader's language where the catalogue writes its code (`refusal.<code>`, docs/i18n.md), with its
 * scalar params as placeholders; else the few English words above; else nothing, and the server's English shows.
 */
function refusalWords(code: string, params: RefusalParams | null): string | undefined {
  const key = `refusal.${code}`;
  if (Object.hasOwn(en.messages, key)) {
    const scalars = Object.fromEntries(Object.entries(params ?? {}).filter((p): p is [string, string | number] => typeof p[1] !== 'object'));
    return t(key as MessageKey, scalars);
  }
  return Object.hasOwn(WORDS, code) ? WORDS[code] : undefined;
}
