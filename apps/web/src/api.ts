// The API client: same origin, cookies only (the session is HttpOnly), JSON in and out. A refusal carries the server's
// code, which the page decides by (and, from the catalogue, writes in the reader's language: ADR 0015), and its English,
// shown until then. The browser adds the Origin header every change needs.
export type * from '@keepsake/contracts';
import { en } from '@keepsake/i18n';
import { t, type MessageKey } from './i18n';

/** What signs people in under HomersLab when the household names nothing else (KEEPSAKE_EDGE_NAME; Homeward ADR 0022). */
export const DEFAULT_EDGE_NAME = 'Homeward';

/** A refusal's params (a field's problem): a field name, whole numbers, lists of the code's own words. */
export type RefusalParams = Record<string, string | number | string[]>;

export class ApiError extends Error {
  /** The refusal's code (apps/server/src/errors.ts); null when Keepsake did not answer with one (the edge, the network). */
  constructor(readonly status: number, message: string, readonly code: string | null = null, readonly params: RefusalParams | null = null) { super(message); }
}

/** Whether a failure is the server's refusal with this status and code: what a page decides by, never the English. */
export const refused = (e: unknown, status: number, code: string): e is ApiError => e instanceof ApiError && e.status === status && e.code === code;

/** The pages anyone may open under HomersLab (the manifest's guest paths): the edge never asks them for a session. */
const publicPath = (path: string) => path === '/welcome' || path === '/guest' || path.startsWith('/guest/');

/** What a write says when the edge signed the person out under it: the page and their input stay. */
export const SIGNED_OUT = 'You’ve been signed out. Sign in again in a new tab, then try this again.';

/**
 * The edge answered instead of Keepsake (ADR 0014): Keepsake's API never redirects (apps/server/src/seam.ts), so under
 * HomersLab a redirect is the edge sending an expired session to its sign-in, on another origin a fetch cannot follow.
 * It is thrown like any failure, so whatever must go on (ending this device's notifications on the way to the edge's
 * sign-out) goes on. A read that fails this way leaves for the front door (`toFrontDoor`, acted on by `message`): there
 * is nothing on the page to lose. A write never does: the screen keeps what the person typed and says they were signed
 * out (`signedOut`). On a public path neither: it is only a failure, since the front door would take a guest away, or
 * bring the welcome back to itself.
 */
export class EdgeRedirect extends ApiError {
  readonly toFrontDoor: boolean;
  readonly signedOut: boolean;
  constructor(path: string, method = 'GET') {
    const member = !publicPath(path);
    const read = method === 'GET' || method === 'HEAD';
    super(401, member && !read ? SIGNED_OUT : t('error.noAnswer'));
    this.toFrontDoor = member && read;
    this.signedOut = member && !read;
  }
}

/** The guest link this page is for (ADR 0009, review M-a): every guest request names it, since one browser may hold several. */
let guestLink: string | null = null;
export const setGuestLink = (id: string | null) => { guestLink = id; };

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = init.body === undefined ? {} : { 'content-type': 'application/json' };
  if (guestLink && path.startsWith('/guest') && path !== '/guest/session') headers['x-keepsake-link'] = guestLink;
  const method = (init.method ?? 'GET').toUpperCase();
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // A redirect is never followed: it is the edge's (EdgeRedirect).
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect') throw new EdgeRedirect(path, method);
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { error: msg, code, params } = data as { error?: string; code?: string; params?: RefusalParams };
    throw new ApiError(res.status, msg ?? (res.status === 429 ? t('error.tooMany') : t('error.wrong')), typeof code === 'string' ? code : null, params ?? null);
  }
  return data as T;
}

/** A guest's file: fetched, since a guest's request names their link, then handed to the device. */
export async function saveGuestFile(path: string, name: string): Promise<void> {
  const res = await fetch(`/api${path}`, { credentials: 'same-origin', headers: guestLink ? { 'x-keepsake-link': guestLink } : {} });
  if (!res.ok) {
    // a refusal as `api` reads it, so its code gets the page's words (a link that stopped working, slice 2.1)
    const { error: msg, code, params } = await res.json().catch(() => ({})) as { error?: string; code?: string; params?: RefusalParams };
    throw new ApiError(res.status, msg ?? (res.status === 429 ? t('error.tooMany') : t('error.wrong')), typeof code === 'string' ? code : null, params ?? null);
  }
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
  const words = e instanceof ApiError && e.code ? refusalWords(e.code, e.params) : undefined;
  if (words) return words;
  const m = e instanceof Error && e.message ? e.message : t('error.wrong');
  return m.charAt(0).toUpperCase() + m.slice(1);
};

/**
 * A failure in words where the network itself may fail (the error screen, the pages before an account): the browser's
 * own words for it ("Failed to fetch", "Load failed") are English, so a failed fetch is the catalogue's sentence.
 */
export const failureWords = (e: unknown) => (e instanceof TypeError ? t('error.unreachable') : message(e));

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
