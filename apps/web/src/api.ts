// The API client: same origin, cookies only (the session is HttpOnly), JSON in and out. Errors carry the server's
// message, which is written for people to read. The browser adds the Origin header every change needs.
export type * from '@keepsake/contracts';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** The pages anyone may open under HomersLab (the manifest's guest paths): the edge never asks them for a session. */
const publicPath = (path: string) => path === '/welcome' || path === '/guest' || path.startsWith('/guest/');

/**
 * The edge answered instead of Keepsake (ADR 0014): Keepsake's API never redirects (apps/server/src/seam.ts), so under
 * HomersLab a redirect is the edge sending an expired session to its sign-in, on another origin a fetch cannot follow.
 * It is thrown like any failure, so whatever must go on (ending this device's notifications on the way to the edge's
 * sign-out) goes on; the screens that show a failure leave for the front door instead (`message`). On a public path
 * (`toFrontDoor` false) it is only a failure: the front door would take a guest away, or bring the welcome back to itself.
 */
export class EdgeRedirect extends ApiError {
  readonly toFrontDoor: boolean;
  constructor(path: string) {
    super(401, 'keepsake did not answer. Try again in a moment.');
    this.toFrontDoor = !publicPath(path);
  }
}

/** The guest link this page is for (ADR 0009, review M-a): every guest request names it, since one browser may hold several. */
let guestLink: string | null = null;
export const setGuestLink = (id: string | null) => { guestLink = id; };

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = init.body === undefined ? {} : { 'content-type': 'application/json' };
  if (guestLink && path.startsWith('/guest') && path !== '/guest/session') headers['x-keepsake-link'] = guestLink;
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // A redirect is never followed: it is the edge's (EdgeRedirect).
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect') throw new EdgeRedirect(path);
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { error?: string }).error;
    throw new ApiError(res.status, msg ?? (res.status === 429 ? 'Too many tries; wait a minute.' : 'Something went wrong.'));
  }
  return data as T;
}

/** A guest's file: fetched, since a guest's request names their link, then handed to the device. */
export async function saveGuestFile(path: string, name: string): Promise<void> {
  const res = await fetch(`/api${path}`, { credentials: 'same-origin', headers: guestLink ? { 'x-keepsake-link': guestLink } : {} });
  if (!res.ok) throw new ApiError(res.status, 'That did not work. Try again.');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// The server writes its messages in lower case, to fit in a sentence; on their own they start with a capital.
// Every screen that shows a failure gets its words here, so this is where an expired session at the edge leaves for the
// front door, and the edge takes it from there (ADR 0014). Its words are empty: no notice shows while the page leaves.
export const message = (e: unknown) => {
  if (e instanceof EdgeRedirect && e.toFrontDoor) {
    location.assign('/');
    return '';
  }
  const m = e instanceof Error && e.message ? e.message : 'Something went wrong.';
  return m.charAt(0).toUpperCase() + m.slice(1);
};
