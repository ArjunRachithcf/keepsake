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

## The welcome's query (ADR 0014, 0020)

`/welcome` takes `?s=` and `?l=`: `s` is `waiting`, `approved` or `invited` and picks the explanation the page shows;
`l` picks its language (`en`, `fr`, `de`, `hi`, `ml`), matched on its first part ("fr-CA" is `fr`, ADR 0015); a tag
whose first part is none of the five is ignored, and so is any other value of `s`. Both are read by the page
only: no request carries them to Keepsake's API, and `/api/welcome` stays the same bytes for everyone. The promise
above already lets a query through on a guest path, so nothing changes at the edge. The edge's own pages and mails
link to `/welcome?s=…` directly; the edge's redirect of a signed-out `/` to `/welcome` drops the query, on purpose.
`invited` is where the edge's invitation flow lands once the account exists, never the invitation message itself (the
invitation's token cannot pass through `/welcome`).

## The roster, `/api/edge/*` (ADR 0020)

Not a guest path, and never added to `guest_paths`. `PUT /api/edge/roster` is called by the home server from its
internal network, straight to Keepsake's own address, with a bearer token; Keepsake refuses it when it comes from
`KEEPSAKE_TRUSTED_PROXY`, so it can never be reached through the edge. The edge should still answer 404 for
`/api/edge/*` before handing anything to Keepsake: a signed-in member's request there would otherwise be proxied and
refused only by Keepsake. That line is separate from the guest line and does not change `guest_paths`. Standalone,
`/api/edge/*` answers 404.
