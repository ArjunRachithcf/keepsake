# What the edge promises before guests and calendars come in

Under `KEEPSAKE_MODE=homerslab` everyone signs in at the edge (the home server's proxy). People with a guest link (ADR 0009)
and calendars following a link (ADR 0012) cannot. Keepsake therefore keeps both off until whoever runs the edge says,
by setting a value, that it does what follows. Unset or empty: off, and nobody can make or open a link. Any other
value: Keepsake does not start.

| Setting | Value | Turns on |
|---|---|---|
| `KEEPSAKE_EDGE_GUESTS` | `homerslab-guests-v1` | guest links: made, given a new address, opened |
| `KEEPSAKE_EDGE_CALENDARS` | `homerslab-calendars-v1` | calendar links: made, read |

## The promise

1. Exactly the `guest_paths` of `homerslab-app.yaml` pass without a sign-in, compared with the path that is forwarded.
   A query is allowed (`/guest?link=…`). `/*` at the end is everything below; a `*` between two slashes is one segment.
   The list does not change with these settings: the edge lets the same paths through whichever of them is set.
   `/welcome` and `/api/welcome` (ADR 0014) work whatever `KEEPSAKE_EDGE_GUESTS` says, since they hold only operator
   settings. `/api/calendar/*/keepsake.ics` is always listed and answers 404 while `KEEPSAKE_EDGE_CALENDARS` is unset,
   so turning calendars on needs no change at the edge, only the setting. Likewise the guest API refuses to open a
   link (409) while `KEEPSAKE_EDGE_GUESTS` is unset.
2. Every `X-HomersLab-*` header a client sends is deleted on every path, these included.
3. Guests and calendars reach Keepsake at `KEEPSAKE_ORIGIN`, over HTTPS.
4. Requests come from `KEEPSAKE_TRUSTED_PROXY`, and `X-Forwarded-For` ends in the address of the client the edge saw,
   never one the client wrote. Keepsake refuses to open a guest link without it: its limits count by that address.
5. Cookies, `Origin`, `X-Keepsake-Link` and bodies up to 64 KB pass untouched, and so do Keepsake's own security headers.
6. Nothing under `/api/` is cached.
7. Calendars only: no log keeps the path of `/api/calendar/*/keepsake.ics`. The token in it is the whole key.

Not promised, and accepted: who a signed-in family member is, on a guest path. Someone of the household who opens a link to
their own wishes is refused only where the edge says who they are (ADR 0009, "Known and accepted").

The limits are Keepsake's own (docs/security.md, "Rate limits"); the edge may add its own in front.
