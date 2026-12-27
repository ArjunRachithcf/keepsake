# ADR 0020: The edge roster, and guest links v2

Status: accepted, 2026-12-25 (decided by the user: one link for several children, limited by visits, time or both and
modifiable, ending with the chosen celebration, a thank-you for guests, circles deciding who makes and sees links;
another adult invites and approves, approval stays reachable only at home, Keepsake shows who waits; the recommended
answers on visits, the page before Open, naming guests, and the second adult). Built in slices 1.11, 7.1–7.7, 8.0–8.3.
Amends ADR 0009 (guest links) and ADR 0014 (`/welcome` takes `s` and `l`).

## Context

A share link reaches one person, so a relative with three young people to give to gets three links, each ending on its
own and counting opens they cannot see. Nothing on the page before "Open" says who sent it. What they gave disappears
from their page, and they never see a thank-you. On the joining side, only the edge's admins invite and approve, the
waiting page is the edge's (English only), the applicant is never told they are in, and Keepsake does not know who
waits.

## Decision: guest links v2

- **One link for 1 to 8 people** (migration `guest_links_v2`: `guest_link_person`, backfilled, replaces
  `guest_link.person_id`; a table rebuild, safe since ADR 0021). The page groups wishes by person, then occasion ("For
  Christmas", "For her birthday, 12 December", "Any time"), each person's celebrations as that person sees them, so a
  moved day kept from a birthday's own person stays kept. `GuestPage.person` and `GuestLink.person` stay one
  release for cached shells.
- **Who makes a link and who sees it** (replaces ADR 0009's "another grown-up of the household"). The maker is a
  grown-up who signs in and shares a circle with **every** person on the link (ADR 0018), never one of them. This is
  strictly a shared circle, not `sees`: an admin, a keeper or a kid's parent who shares no circle with a listed person
  may not make the link (a parent can still stop one). Each listed kid's parents are told and can stop it. Its
  existence (its end; never the address) is seen by the maker, admins, each listed kid's parents and grown-ups who
  share a circle with a listed person; never by a listed person (save a listed kid's listed parent, below). **Remove
  first**: in every answer and notice about a link, the maker and each listed person go through `ref()` (null when the
  viewer does not see them, ADR 0018), and the free-text label is shown only to the maker, admins and viewers who see
  every listed person. A listed kid's parent who does not see the maker is told about "a link to {kid}'s list" without
  the maker's name, and can still stop it.
- **A listed parent of a listed kid** (the usual multi-person link: a home's kids and their parents, made by someone
  else). The kid's safeguard comes first, and being listed comes before being an admin or sharing a circle: that
  parent is told only about "a link to {kid}'s list" (one line per listed kid of theirs) and can stop it. In every
  answer and notice to them the link omits themselves, every other listed person but their own listed kids, and its
  label; the maker still goes through `ref()`. So each listed kid always has a parent who can stop the link, and a
  listed parent learns only that a link to their kid's list exists, never that they are on it. Parents of a kid added
  later through `PATCH /links/:linkId` are told at that point, the same way.
- **Limits** (amends ADR 0009, "Links that end"). An end (a preset, a date, a celebration: a week after its day, or
  none) and a number of visits (1 to 100, or none); at least one is set; 400 days at most. New links default to a time
  limit only, picked to follow the next celebration shared by all listed people. "Works until a week after Christmas
  (1 January)." `PATCH /links/:linkId` changes label, language, currency, people, limits and celebration, audited.
- **A visit is a new device opening the link.** A device that already holds the link is never counted again (also for
  existing links, from `guest_links_v2`). `VISIT_HOURS` stays: on a link that counts visits, a session still ends
  after 12 hours unused, and the device that holds the link opens it again without spending a visit. The two-device
  cap is unchanged. **Open until the owner decides** (before slices 7.2 and 7.6): while a visit is a new device and the
  cap stays at two devices per address (a place stays used after Forget, ADR 0009), a visit limit above 2 has no
  effect. Either Forget frees a place and the count spans new devices, or the limit shrinks to "one device / two
  devices", or the device cap rises with the limit. The two-device banner shows until the first
  device says "That was me" (`POST /api/guest/second-device/ack`), in plain words.
- **Language and currency** (ADR 0015, 0016): `guest_link.language` and `.currency`, chosen by the maker; the address
  is `/guest#<token>.<lang>`; the guest can switch both in the page's footer (`PATCH /api/guest`).
- **Before Open: a peek that spends nothing.** `POST /api/guest/peek { token }` answers the link's language, the
  sender's first name and the listed first names, only when the link would open on this device. Every failure is the
  same 401; it shares the open route's rate budget and its constant-time lookup; it changes nothing and spends no
  visit. Accepted: a forwarded link shows up to eight first names and the sender's without spending an open. A fragment
  that is not a whole token shows "This link is incomplete. Go back to the message and tap the whole link." without
  asking the server.
- **The ready message**: an editable text in the link's language, made in the browser when the link is made, with
  Share, WhatsApp (`https://wa.me/?text=`) and Copy, and a line saying the address passes through the messenger. The
  `/guest` page's title and description name nobody.
- **What you gave, and a thank-you.** `GuestPage.gave[]` lists this link's given claims, with the thank-you once the
  occasion is over. An ended link that was not stopped still shows it, read-only, on its holding device. The link's
  maker is told when a guest was thanked (`guest_thanked`). It is a batch kind (`BATCH_KINDS`), like `thanked` (ADR
  0010, 0017): it reaches the maker with their morning batch and its cover push, never at the next tick, since the
  thank-you's writer is a listed person who must not learn from a phone lighting up that the link exists or who made
  it.
- **A guest is named to the receiver by default**, with a switch beside the claim (`claim.named`,
  `PATCH /api/guest/wishes/:wishId/named`), so a thank-you by name can happen; names pass the existing checks.
- **`asPersonId` is display only.** A link may say whom it is for in the family's words; the claim stays a guest claim
  (`guest_id`), never a member's. A link token never acts as a member in `sees`, the thank-you feeds or `joinPeople`;
  a kept person cannot open a link to their own list.
- **Guest paths do not change.** Every new signed-out endpoint sits under `/api/guest/*` or `/api/welcome`;
  `contracts/homerslab-app.yaml` `guest_paths` and the edge's guest line stay identical.

## Decision: the welcome and joining (HomersLab)

- **`/welcome` takes `s` and `l`** (amends ADR 0014). `l` picks the language (ADR 0015). `s` is `waiting`, `approved`
  or `invited` and picks the explanation the page shows; any other value shows the plain welcome. Both are read by the
  page only: never sent to the server, and `/api/welcome` stays the same bytes for everyone. The edge's own links
  (waiting page, invitation, approval mail) point at `/welcome?s=…` directly; the edge's signed-out redirect of `/` to
  `/welcome` drops the query, on purpose. `invited` is where the invitation flow lands once it has made the account,
  never the invitation message itself: the edge's invitation token cannot pass through `/welcome`, and the page tells
  someone with `?s=invited` that their account is ready.
- **Three doors**: sign in ("Sign in with your {edgeName} account"), new in the family (`joinUrl`, from
  `KEEPSAKE_JOIN_URL`, an address checked like the edge's others), and "got a link" (what a guest link is).
- **The approval mail**: the edge mails the applicant when let in, in their language ("You're in. Open Keepsake here:
  {url}"). A denied applicant is not told.
- **Another adult invites and approves.** The edge's hosts group (not Keepsake's admins) invites and approves;
  approval stays reachable only from the home network. A host is not a Keepsake admin.
- **The roster: a fourth auth mode, `edge`.** `PUT /api/edge/roster { hosts, waiting: [{ id, name, since }] }`,
  homerslab mode only. The hook reads the route's auth mode first and exempts `edge` routes from the `Origin` check:
  they take no cookie and no identity header. They need a bearer token, compared in constant time, and are refused when
  they come from `KEEPSAKE_TRUSTED_PROXY`, so they are reachable only from inside the home server's network, never
  through the edge. The edge also answers 404 for `/api/edge/*` (defence in depth). The token is made by the home
  server's setup into its keys folder, mounted read-only where it is needed, never in a repository, a blueprint or a
  database.
- **What the roster stores**: the list is replaced whole each time; for each person waiting, the first name and when
  they signed up, dropped on decision and after 30 days; `person.host` from `hosts`, matched on the id the edge sends
  as `X-HomersLab-Person`. Admins and hosts see `waiting[]`, `inviteUrl` and `approveUrl` (`KEEPSAKE_APPROVE_URL`);
  a `waiting` notice reaches them. A host may choose an applicant's circles only among the circles that host stewards
  (ADR 0018), applied at the first request; any other circle waits for an admin. A `joined` notice tells admins and
  hosts when someone landed in no circle.

## Consequences

- The guest surface grows by the peek, several lists per token and "what you gave"; each has its guard (section
  "Guest surface" in `docs/security.md`). Auth is not weakened: edge headers and guest sessions keep their rules, and
  the roster takes nobody's identity.
- The roster token is the one guard on the home server's internal network. Anything there that reads it can replace
  the waiting list (first names and dates) and set `person.host` for anyone, so it can make any member a host: that
  person then sees who waits, the invite and approval addresses and the `waiting` notices, and can place an applicant
  in circles they already steward. It cannot widen anyone's visibility beyond what a steward can, nor make an admin.
- Rollout: Keepsake first, then the home server's pin and settings; `/api/edge/*` answers 404 standalone.
