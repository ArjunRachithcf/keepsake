# ADR 0009: Guests by link

Status: **Proposed** · 2026-11-25

**Decision**: People outside the household never get an account. They get a link, of two kinds:

- **Share link**: made for someone's wishes by **another grown-up of the household** (for a kid, one of the kid's
  parents), **never by the person**: the page shows what is taken. The guest views and claims with a name they type;
  claims follow ADR 0003 (never shown to the person).
- **Personal draw link**: made by a celebration's host for one named guest (a cousin). The guest joins that
  celebration's draw (ADR 0004), opens their own person, sees that person's list for the celebration, can claim and
  ask. The link expires when the celebration is over (end of its day, household time).

Both: 256-bit random tokens in the URL fragment (never sent in a request line or logged), hashed at rest, revocable,
rate limited, read-only except claims, questions and the guest's own name; no route beyond the one person or draw.

**M4, decided by default (2026-11-25, open to change)**:

- **The link is the guest**: one row per link (`guest_link`), so its maker makes one share link per guest (a label
  says who for, at most 20 open per person), and a draw link is one named cousin.
- **The session**: the page reads the token from the fragment and POSTs it (`/guest/session`, rate limited as a
  sign-in) for `__Host-keepsake_guest`, HttpOnly, Secure, SameSite=Strict, on one device (see the second review below).
- **What a guest sees**: the listed wishes of the one person (share link) or, once they opened their draw, their own
  person's list for the celebration; as a giver, but **with nobody's name on a gift** (counts and their own only): a
  forwarded link should not tell an outsider who in the family gives what. That person's sizes, likes and "please
  no", read-only (a relative buying clothes needs them; a draw guest only their own person's, once opened). No
  ideas, household or other people. Since slice 1.10 (2026-12-27; ADR 0020 groups the page by occasion later): the
  days to give on, named, and only those: the celebrations the listed wishes count for and the person's own birthday,
  named for them alone, never the name of a birthday they share; a draw guest only the draw's own celebration.
  Guests claim (and mark bought, given, back) but do not chip into group gifts, so a group gift offers a guest no
  "I'll get it", named or not. Since slice 2.1 (2026-12-27): on a kid's list, who answers the guest's questions for
  the kid, by kind and number only (the kid's parent or parents, else the admin or admins; anyone while nobody can be
  named: `GuestPage.answeredBy`), never a name, so the page names them and not the kid; with nobody to answer, the
  page offers no Ask. A guest so learns that much of the household's makeup, and no more.
- **What the household sees**: a guest's claim, marked as a guest's, with the name the guest gave and the link's label
  ("Ada (guest: Family friend)"), except while a draw keeps its people's gifts unnamed (guests count as its people).
  Claims wait until the guest has given a name; a guest's name is never a household member's (case and accents aside)
  and carries no control or bidi characters (review M2). Since the second review (L-b): no format character at all
  (Cf: zero-width spaces and joiners, the word joiner, the soft hyphen too) nor a Hangul filler, and names compare
  without the characters that show nothing (Default_Ignorable_Code_Point). The other way round, a new member or a new
  name like a guest's that the admin sees (the guests of links they manage) is refused until they confirm it.
- **Draw links**: inviting a guest after the names are drawn is a re-draw under the re-draw rules; the draw's rules
  count the guests. The link ends with the draw's day (household time). Revoking a guest before the draw takes them
  out; once drawn they stay in it and only the link stops. Removing the draw revokes its links.
- **A guest's claims once they cannot manage them** (review M1): when their link is revoked, a re-draw gives a draw
  guest someone else, the wish moves to another celebration than a draw guest's (second review, L-a), or their
  celebration or draw goes, their claims only made go (the wish is free again) and bought
  or given ones stay with nobody's name, as when a giver leaves (ADR 0003). The changing request does it, never a
  person's reading one. **Except while a draw or its veil covers the claim** (Gate surprise M1, 2026-11-26: the guest
  and the wish's person in it, the claim made up to its day): then nothing goes. The claim stays as it is, unnamed like
  every claim between a draw's people, and still counts, until the veil lifts, the draw's day passed or not (Gate re-attack 2, Q1, 2026-11-26: settling it
  after the day, as R4 had it, made the one claim that went overnight the cousin's, on her person's wish, and named a
  pair that "never" keeps secret for good); the morning batch after the veil lifts, or the first change, settles it as
  above. Accepted (R4): with a draw revealed "never", such a claim, after a re-draw or a revoked link, stays a
  nobody's reservation that still counts until the wish itself is removed or received. Had it gone, the one unnamed claim that went would sit on the wish of the guest's person, and every giver,
  the host who revoked included, would know whom the guest drew. A wish a kid edits (waiting for a parent again)
  keeps its guests' claims too: the reservation is there when the parent says yes. Accepted: once the celebration
  itself is removed, its draw links go and such a claim becomes nobody's for good (it still counts; nothing releases
  it but removing the wish).
- **Under HomersLab** no guest link is made, given a new address or exchanged for a session (409, and the screens say
  so; a link left from a standalone past included, Gate routes L5) until whoever runs the edge says it lets guests
  through to `guest_paths` as `contracts/edge-paths-v1.md` asks (`KEEPSAKE_EDGE_GUESTS=homerslab-guests-v1`, 2026-12-25;
  unset is off, any other value refuses to start). Switched on, an exchange still needs the client's address from the
  edge: without it every guest would share one limit, so it is refused.

**Review of PR #11, decided 2026-11-25 (H1)**: the person, and kids, never hold a working link to their own wishes.

- **Who makes a share link**: another grown-up; for a kid, a parent. Never the person, never a kid. (This replaces "a
  kid's own link waits for a parent's yes": there is no such link.)
- **Who sees its address**: its maker, once, at creation. No route returns a token again; to see one again, make a new
  link (and revoke the old). The screen says not to open it oneself, and never to send it to its person.
- **Who lists it**: its maker and admins (label, who made it and when, opened, and who stopped it and when; never the
  address; who stopped it, `revokedBy`, is the actor of the link's latest `link_revoked` audit row, none when its draw
  ended it: slice 1.5, 2026-12-26), never the person it shares,
  an admin included, and never kids. A kid's share link: the kid's current parents and admins, so its links go with
  the kid when an admin changes the kid's parents (second review, L-c). A draw link: the celebration's host and admins.
- **Defence in depth**: the exchange answers its one failure when the browser carries a household session the link is
  not for: a share link's person or a kid; for a draw link, anyone in that draw (its pairs, and the gifts between its
  people, stay secret from them). Questions' per-person limit counts only delivered questions, which everyone giving
  sees anyway, so its refusal says nothing about questions on their way.
- **Known and accepted**: someone of the household who is sent a link to their own wishes and opens it in a browser
  without their household session (another browser, their phone; under HomersLab, once guests are let in) sees what
  is taken. Keepsake cannot tell them from the guest it was meant for; the rules above make it take someone else's
  deliberate act.

**Second review of PR #11, decided 2026-11-25**:

- **A guest session left in a shared browser** (N1): on every guest route, a household session along with the guest's
  counts only to refuse. When it is one the link is not for (the same rule as the exchange: a share link's person or a
  kid; for a draw link anyone in that draw), the guest session ends and the answer is the one 401 of an unknown
  session; every refusal there clears the guest cookie. So the person who signs in later on the family computer never
  sees the page a guest left open there.
- **A link opens on one device** (N2): the first exchange spends the token (`opened_at`, set in the same statement
  that checks it is unset) and its session lasts as long as the link (a share link until revoked, a draw link until
  its day; at most 400 days, a browser's limit for a cookie). The browser that holds the session may follow the link
  again; any other exchange answers "this link was opened on another device" (409, after every check the one 401
  answers, so the person and kids still get only the 401). Its maker (and whoever lists it) sees "opened" with the
  day; the opening is audited (`link_opened`, its actor the household member whose browser it was, else the link).
  "Forget this link on this device" ends it for good, and the page says so first.
- **Why**: a draw link's address is shown to the host, who is usually in the draw, and whoever opens it sees whom the
  cousin drew and what is taken (for them too, if the cousin drew the host). The address cannot avoid its maker, so
  opening it can no longer go unnoticed: a host who opens it locks the cousin out, and the cousin is told. The same
  holds for anyone a share link reaches by mistake. When a link is made, its maker is told not to open it, not even to
  try it, and for a draw link that someone in the draw would see their own gifts.
- **Known and accepted**: a host in the draw (or anyone sent a link to their own wishes) who opens it before its guest
  does sees what it shows; Keepsake cannot tell them from the guest. The guest then finds the link opened elsewhere and
  asks for a new one, and the maker's list shows when it was opened. A lost device means a new link.

**Third review of PR #11, decided 2026-11-25**:

- **The device, not the cookie, is what opens** (M-a): `__Host-keepsake_guest` is one random device cookie (400 days, SHA-256
  at rest) that holds the sessions of every link the browser opened. The first exchange records it on the link
  (`opened_by`); a session is found by link and device, and each guest request names its link (`X-Keepsake-Link`,
  the link's id, which the guest page keeps in its address after the exchange). So a relative with links to two
  people's wishes goes back and forth in one browser; another device still gets the 409. A first exchange ends any
  session the link had (none should remain), and a household sign-in ends the device's sessions.
- **A new address for the same link** (M-b): whoever may make that link now can give it a new address (fourth review,
  R-1: a share link, the creation rule; a draw link, whoever runs the draw, so its host, an admin only when it has no
  host; revoking stays with whoever lists it, admins included). It is a new
  token on the same row, opened by no device yet, its sessions ended, audited as `link_reissued`, shown once. A draw
  guest keeps their place in the draw, their pair and their claims: no re-draw, no second participant. This is the
  way back from a lockout (a messenger's in-app browser, a private window, cleared cookies, a new phone, a lost
  answer), and the 409's text ("ask whoever sent it for a new address") and the hosts' screens say so. It keeps N2's
  point: a host who reissues to peek ends the guest's session, and the guest finds the link no longer opens.
- **A reissue shows** (fourth review, R-1): the list gives each link's `reissuedAt` and `reissueCount` ("new address
  {day}, 3 so far"), and the guest's page on a new address says "this link got a new address on {day}; it has had 3
  new addresses; the earlier one was last opened on {day}" (the count too, fifth review L-b: a peek on the day of a
  reissue cannot pass for the cousin's own use, since she knows how often she asked) (its last use: opened or read with it; or never opened). The audit records it too, but no
  route reads the audit for a reissue: the list and the page are what people see (the list reads the audit only for
  who stopped a link, under "Who lists it").
- **Known and accepted** (fourth review): whoever runs a draw (its host, usually in it) can reissue the cousin's link
  and open the new address, and so see whom she drew and what is taken. It cannot go unseen: her session ends at once,
  she has to be sent a new address, whose page tells her when the earlier one was last used, and the list shows how
  often the link got a new address. An admin in a draw who is not its host cannot (the 403 inviting gives).
- **The exchange waits for Open** (L-1): the guest page takes the token out of the address and sends nothing until
  the guest taps Open, so a mail scanner that renders the page spends nothing; the page says the link opens on this
  device only.
- **Idle sessions** (L-2): a guest session ends after 30 days without use, on top of the link's own end (and the 400
  days); a household sign-in in the browser clears `__Host-keepsake_guest` and ends its sessions.
- **Forget this link on this device** ends its session and leaves no device holding the link: it opens nowhere until
  whoever may make it gives it a new address.
- **The device cookie cannot be planted** (fourth review, R-2): it is `__Host-keepsake_guest` (browsers take it only
  from this origin over HTTPS, with `Path=/` and no `Domain`, so neither a sibling subdomain nor a plain-HTTP answer can
  set it), and every first exchange gives the device a fresh value made by the server: the device's sessions and the
  links it opened move to it in the same transaction, and the value it held before opens nothing.
- **Known and accepted** (fifth review, L-c): if the answer to a first exchange is lost, or two first exchanges race in
  two tabs, the device's other links have moved to a value the browser never stored. On that device they then answer
  "opened on another device" (409) until each gets a new address. Open coming first makes this rare.

**Two devices** (decided by the user, 2026-12-24; replaces "one device" above): a guest opens a link on a phone and on
a computer. A link now opens on two devices; a third is refused ("this link was opened on two devices").

- Each opening takes the first free place in one conditional statement and is audited. The device that has a place may
  exchange again. Every first exchange still gives the device a fresh value.
- Forgetting a link on a device ends that device's session only; its place stays used. A new address frees both places
  and ends both sessions.
- **What this weakens**: whoever else sees the address before the second place is taken can use it, and nobody is
  refused, which is how the first owner used to notice. So it is shown instead: the guest's page says since when a
  second device has it (`secondDeviceOn`), and the link's maker sees both openings (`secondOpenedAt`).

## Links that end (2026-12-25, decided by the user on mockups)

A share link worked until someone revoked it. Now it ends by itself: **at a time, or after a number of opens**, whichever
comes first. Its maker picks both; when nothing is said it is "Choosing a gift", until a week after the person's next
celebration (30 days without one) and 20 opens. "A quick look" is 24 hours and 5 opens. A year is the longest.

- **An open is a visit**: a tap on Open that starts a session. Looking at the first screen, reloading, a preview of the
  message and a second tap during the visit cost nothing. On a link that counts, a visit ends after 12 hours unused
  (`VISIT_HOURS`); without a count, after 30 days as before. The open is taken in one conditional statement, so two taps
  at once never both take the last one.
- **Time ends everything at once; the count only ends new visits.** Whoever is choosing on the last open is not cut off.
- **After a visit** the page no longer has the token, so a device that holds the link names it by id. That opens nothing
  on any other device.
- **Ended is not revoked**: what the guest said they will get stays taken, so nobody buys it twice; the maker's list says
  how many. Stop (revoke) frees what was only said.
- **Keep longer** gives the same link a new time and all its opens again. **Ask for a new link** tells whoever may do
  that, once a day a link, and says nothing about whether the link exists. A third device may ask as well.
- Two devices at most still holds, and **draw links are unchanged**: they end with the draw's day and count nothing.
- Links made before this got a year from the day of the update, and no count.
- The guest's page says the first name of whoever shared it, after Open and never before.

**Amended** (2026-12-25, ADR 0020): a link reaches 1 to 8 people; its maker shares a circle with each (ADR 0018);
limits are an end, a number of visits or both, a visit being a new device; a peek before Open; "what you gave" and a
thank-you for guests; a guest named by default with a switch; the link carries a language and a currency. Four lines
above are replaced: "A year is the longest" becomes 400 days; the default "Choosing a gift ... and 20 opens" becomes a
time limit only, following the next celebration shared by all listed people; "An open is a visit: a tap on Open that
starts a session" becomes a new device opening the link, a device that holds it never being counted again
(`VISIT_HOURS` stays as how long a session lasts unused; reopening on the holding device spends nothing); and "the
first name of whoever shared it, after Open and never before" becomes "before Open too", through the peek, which
spends no visit. "Another grown-up of the household" as the maker is replaced by the circle rule (strictly a shared
circle with every listed person).
