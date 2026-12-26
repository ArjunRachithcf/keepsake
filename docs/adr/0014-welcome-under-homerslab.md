# ADR 0014: A welcome before signing in, under HomersLab

Status: accepted, 2026-12-25

## Context

Under HomersLab the edge signs people in. Whoever opens Keepsake signed out lands straight on the edge's sign-in page,
on another address, with nothing of Keepsake on it: a family member sent the link does not know what they are about to
sign in to. Keepsake cannot tell who is signed out itself (the edge answers before Keepsake sees the request), and the
edge's sign-in has to start as a whole page: it sets its own cookie and checks where it returns to.

## Decision

- **The edge sends a signed-out page load of `/` to `/welcome`**, a browser redirect, so the page sees its own
  address. Only the front door: a link deeper in (`/wishes/…`) still goes straight to the sign-in and comes back to
  where it pointed. Which visitor is signed out stays the edge's to decide.
- **`/welcome` and `/api/welcome` are guest paths** (`contracts/homerslab-app.yaml`): the page is the same `index.html`,
  and `/api/welcome` answers the mode, `KEEPSAKE_SIGN_IN_URL` and `KEEPSAKE_EDGE_NAME` (the name the page gives what
  signs people in: the household's brand, default "Homeward"), operator settings, the same bytes for everyone,
  nothing of the household.
- **The page is Keepsake's sign-in page without a sign-in**: the same lockup, words and motion, and "Sign in", a plain
  link to `KEEPSAKE_SIGN_IN_URL` (the edge's start of sign-in, e.g. `/outpost.goauthentik.io/start?rd=/`), never a
  fetch. The address is checked at start like the edge's other addresses (a path on this origin or https). Unset: no
  button. It asks nothing else: never `/auth/session`, which the edge would redirect.
- **Standalone has no welcome**: Keepsake signs people in itself, so `/welcome` goes to its sign-in.
- **The card "Open Keepsake from Homeward" (or the household's `KEEPSAKE_EDGE_NAME`) gets no button**: it shows only
  to someone the edge already signed in but gave no role, and a sign-in there would come straight back.
- **An expired session on a read goes to the front door; on a write it stays**: the app fetches its API with
  `redirect: 'manual'`. Keepsake's API never redirects (the seam refuses a 3xx), so a redirect is the edge's, which a
  fetch cannot follow to another origin. It is thrown as an `EdgeRedirect`. On a read (GET or HEAD), a screen that
  would say "Keepsake did not answer" goes to `/` instead: there is nothing on the page to lose. On a write (a save,
  an answer, a gift) the page never leaves, so what the person typed stays: the screen says "You’ve been signed out.
  Sign in again in a new tab, then try this again." Either way what must go on still does (signing out at the edge
  ends this device's notifications and reaches the edge's sign-out). On the public paths (`/welcome`, `/guest…`) it
  is only a failure, never a navigation.

## Consequences

- Roll out Keepsake first: behind the old edge, `/welcome` sits behind the sign-in like any page. The new edge in front
  of an older Keepsake would show the wishes page at `/welcome`, failing its session.
- Offline, the worker serves the kept page and the welcome says it cannot reach Keepsake, without a button.
- A member who opens `/welcome` signed in (a bookmark, Back) sees it too; "Sign in" goes through and home at once.
- Anyone can read the sign-in address; it is the edge's public start of sign-in and leads nowhere they could not go.

**Amended** (2026-12-25, ADR 0020): `/welcome` takes `?s=waiting|approved|invited` and `?l=<language>`, read by the
page only (`/api/welcome` stays the same bytes for everyone), and offers three doors: sign in, new in the family
(`KEEPSAKE_JOIN_URL`) and "got a link".
