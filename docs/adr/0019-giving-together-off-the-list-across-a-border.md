# ADR 0019: Giving together, off the list and across a border

Status: accepted, 2026-12-25 (decided by the user: yes to giving together, no to partners seeing each other's claims
by name in a draw; movable dates from a public calendar with a fallback; a celebration names who is celebrated; the
recommended answers on co-giving in a draw, answers at once, posted gifts and unconfirmed claims). Built in slices
5.1–5.7 and 6.1–6.4. Amends ADR 0007 (movable dates, who is celebrated), ADR 0008 (named questions, answers at once)
and ADR 0013 (a thank-you's picture).

## Context

Real giving does not fit one claimer per wish: couples give together, people bring something not on the list, half
the family posts parcels across borders, festivals move every year, and the person who suggested a wish never learns
whether it was taken. The surprise model of ADR 0003 must hold through all of it.

## Decision: suggestions and questions

- **A declined suggestion keeps its row** (state `declined`, who, when, an optional word; purged after 30 days).
  `POST /wishes/:id/decline { word? }` and `POST /wishes/:id/restore`; Undo for 10 seconds; a "Said no" group with
  "Bring back". The suggester is told (`suggestion_declined`, not while under two minutes old or restored). It is a
  batch kind (`BATCH_KINDS`), like `thanked`: it reaches the suggester with their morning batch and its cover push,
  never at the next tick, whoever declined, since a kid may decline alone (ADR 0018) and must not learn who suggested
  the wish from a phone lighting up just after the tap (ADR 0010). `suggestion_approved` when it becomes listed. A
  kid's own wish: `wish_approved` / `wish_declined` to the kid.
- **"I'll get it myself if it's a yes"** (`hold_for`): claimed in the same transaction as the listing, never shown to
  the list's person.
- **Named questions** (amends ADR 0008, which stays for anonymous ones). `question.kind` is `anonymous` or `named`. A
  named question is delivered at once to whoever answers for the person, one question and one answer; the answerer
  chooses "only {asker}" or "everyone giving".
- **Answers at once** (amends ADR 0008 and 0010). When a question is answered, `answer_posted` goes at the next tick to
  everyone who can see the answer. The set told is the same whoever asked, so the timing points at nobody. The
  answerer and admins can edit or delete an answer (audited); an answer that looks like an address gets a one-time
  hint: "Move this to Where parcels go?" (ADR 0018).

## Decision: giving

- **Giving together** (`claim_with`). The claimer adds up to three grown-ups they see; each gets `giving_with` and can
  step off; any of them marks bought, given, the day and how. Co-givers feed every list of givers (`Over.givers`,
  `thanksFor.from`, `thankRecipients`, `gaveBy`, `gift().claims[].with`), so both are thanked. Removing the claimer
  promotes the first co-giver. Not for guest claims or group gifts.
- **Who may be a co-giver.** A co-giver must see the wish's person (`sees(C, R)`, ADR 0018) and pass `canSee` for that
  wish; is never the wish's person and never a kid. Anyone else is refused with the same answer as an unknown person,
  so the refusal tells nothing. Slice 5.4's leak tests cover both cases: adding the person themselves, and a grown-up
  who shares a circle with the claimer but not with the person.
- **Giving together in a live draw** is allowed: the claimer chooses to show this one claim to the partner, and is told
  once "This tells {partner} you are giving to {name}." Every other claim stays unnamed between the draw's people, so
  partners still do not see each other's claims by name. **No rule may depend on who drew whom**: a refusal that read
  the assignment would reveal it.
- **Bring or post** (`claim.how`: I bring it, I post it, someone brings it), seen by givers only. "Bought ✓ · Undo".
- **After the day**: a bought claim that is brought is marked given the day after, as today. Anything else is asked
  once ("Still giving it?": Yes, given · It's late: move the day · Not me after all) in "You're giving" and by
  `give_check` at the batch. **With no answer it stays "not given yet"**; nothing is marked given by itself.
- **Did it arrive?** A posted claim not marked arrived is left out of the recipient's unwrap and of `say_thanks` until
  someone marks it arrived (the giver, a co-giver, or a parent of a kid recipient). "Not yet" asks again after 7 days,
  three times at most, then rests. The home's parcel note shows in the sheet when "I post it" is chosen.
- **Off-list gifts** ("I'm bringing something else"): a wish in state `offlist`, created with its adder's claim. Before
  the day it is seen by grown-ups giving to that person, never by the person, a kid or a guest; after the day it is
  revealed and thanked like any gift. Only its adder edits it.
- **Home for givers**: "You're giving" (own claims, shares, off-list gifts; sealed people left out) and "Coming up, 2 of
  3 free", counted from what the viewer sees, never for the owner or a kid.
- **Pictures first for small children** (5.7): "Show {kid} their list" (full screen, pictures and names only, built as
  the child would see it, keepers only); a thank-you can carry one photo or drawing (amends ADR 0013: table
  `thank_you_picture`, keyed by the thank-you, drawn anew on the device like a wish's picture; `wish_picture` has no
  id to point at).

## Decision: celebrations

- **Who is celebrated** (amends ADR 0007). `celebration_person.role` is `celebrated` or `joins`. Only a celebrated
  person has a list for it; everyone on it can give and be in its draw. Existing rows: `celebrated` for a birthday's
  own person and for everyone on other celebrations; `joins` for the others a birthday kept because of a draw.
  Switching someone to "joins in" asks first and turns their wishes for it into any-time ones.
- **Movable dates** (amends ADR 0007, "recurring ones come back each year" on the same date). `recurrence = 'movable'`
  with a `festival` key and one date per year (`celebration_date`). One function gives a celebration's date in a year,
  and every caller goes through it (a contract test lists them); feeds write each year's event without `RRULE`.
- **Where a date comes from, in this order**: the host's own entry; the public holiday calendar of each country in
  `holiday_countries` when egress is on; computed rules for the countries Keepsake supports (Easter and the days
  counted from it, each country's Mother's Day rule, Thanksgiving); a shipped table with a source per date (festivals
  that follow a lunar calendar); otherwise the host is asked 60 days ahead (`date_needed`). A fetched date that
  disagrees with a computed one wins until the date is fixed; a date is fixed once within 60 days or once a draw
  exists. Source line: "{date}, from the public calendar for {country}".
- **Public calendars**: Google's public holiday calendar (ICS) per country, fetched about monthly through the egress
  client (a `calendar` kind with its own size limit). `KEEPSAKE_COUNTRY` (from the home server's country) and a
  `KEEPSAKE_HOLIDAYS` switch; admins add countries in Family settings (one country's public calendar rarely holds every
  festival a family keeps, such as one another country keeps). The service learns the home's address, the
  client name and the countries listed.
- **Existing celebrations are never converted silently**: a yearly one whose name and date match the festival table
  gets a notice to its host ("This looks like Easter. Let the date move?").
- **The day after** (`Celebration.last`, 7 days): "{name} was yesterday", with links to what was received and given.
  Presets come from the same festival table, named in the reader's and the family's languages; the name chosen is
  stored.
- **Draw budgets** say who set them (`draw.budget_by`); a budget of 500 household units or more asks once. A person
  page says "Names are hidden until the draw is shown on {date}." when viewer and person are in the same live draw;
  the draw's rules do not change.

## As built in 5.1a

- Migration `suggestions` adds `wish.decided_at`, `wish.decided_by` (a person, `ON DELETE SET NULL`), `wish.decline_word`
  and `wish.declined_from` (`suggested` or `awaiting_parent`). `hold_for` is not in it: it comes with 5.1c, the slice
  that uses it (a column per slice, as the plan's rules say).
- `declineWish` (`wishes/wishes.ts`), for whoever may approve (`canApprove`, unchanged): the wish takes state `declined`
  with when, by whom, the state it was declined from and the optional word (`POST /wishes/{id}/decline { word? }`,
  plain text up to 200 characters; no body is no word, as every client sent before), and an audit row
  (`wish_said_no`, which 4.6b's `kid_did` points at). A kid's own wish a parent says no to keeps its row too, not only a
  suggestion, so the Undo works on both. `approveWish` also records when and by whom.
- **A declined wish is never sent as a wish.** `canSee` keeps returning false for it, for everyone, its suggester
  included, who sees it vanish exactly as before. Whoever could have said yes or no to it in the state it was declined
  from (`seesDeclined`: `canApprove` on that state, and `sees` its person) reads it as a `DeclinedWish` (id, name, whose,
  what it was for, whether it was a suggestion, who said no, the day): on their home (`Home.saidNo`: their own and their
  kids') and on a kid's page (`PersonPage.saidNo`), each present only when there is one. For a suggestion that is a
  kid's parents, and its person only for a no of their own (a kid who said no alone): a kid never reads, nor takes
  back, a parent's no to a suggestion for them, as before 5.1a, when that no was final and named nobody. For a kid's
  own waiting wish, the parents only. It
  never names who suggested it (a kid must not learn it, ADR 0018) nor carries the word. No answer carries the state, so
  this does not wait a release after 0.8, as for `removed`.
- `POST /wishes/{id}/restore` also brings a declined wish back ("Bring back" and the toast's Undo), for those same
  people only (anyone else, the suggester included, gets the 404 of a missing wish): back in the state it was declined
  from, undecided and with no word, at the end of the list, audited (`wish_brought_back`). A kid's waiting wish needs
  room on the list (409 `list_full`); a wish for a celebration its person left comes back as any time. Once its person
  is a grown-up, no one could have said yes or no to a kid's waiting wish any more, so nobody sees it under "Said no"
  or brings it back: it goes with the purge (the grow-up path, `settleKidWishes`, leaves declined rows alone). Bringing
  a suggestion back does not count against its suggester's 30 waiting suggestions: that cap bounds what a suggester
  sends, this is the decider's own act (bounded by the 100 kept), and a 409 about it would tell the decider about the
  suggester. The Undo too puts the wish at the end of the list, as "Put it back" does (ADR 0021).
- Kept 30 days after the no (`purgeDeclined`, with the morning batch), and at most the 100 most recently declined per
  person (the oldest goes with the next no), which is also what "Said no" lists.
- A declined wish that carries a gift (a kid's listed and claimed wish sent back to a parent by a new picture, ADR
  0013, then said no to) reveals nothing new while declined, as a removed one (`computeRevealed`): it is not latched as
  received and nobody is asked to say thank you, until it is brought back. Open, for 4.6 or 5.1b: unlike a removed
  wish (`purgeRemoved` keeps one with a gift), the purge and the cap of 100 delete a declined wish with its bought or
  given claims, its shares and its group gift. That is no worse than before 5.1a, when a no deleted at once, but simply
  keeping such a row would leave it unseen for good, since "Said no" stops at 30 days; the slice that settles it says
  where such a gift goes.
- The web: Decline is sent at once (the confirm of 1.4 is gone) and a toast "Said no to {wish}." with Undo stays 10
  seconds; Decline sits at the far end of the row's actions, away from Approve; a kid reads it as "Not really my thing"
  ("Pas trop mon truc"). The "Said no" group is on the home screen and on a kid's page, each row with "Bring back". The
  word is not asked for on screen yet: nothing reads it before 5.1b's `suggestion_declined`, so a box offering to tell
  the suggester something would promise what nobody delivers; 5.1b adds it with the notice.

## Consequences

- Every new state (`declined`, `removed`, `offlist`) is a tombstone or a hidden row with an explicit branch in
  `canSee`, outside the 300-wish cap and positions (ADR 0021, slice 0.3c); property tests over every owner, kid and
  guest answer guard each.
- A claim nobody confirms stays on its giver's list until they answer: the price of never marking a gift given by
  guessing.
- Two outside services with no promise (rates, ADR 0016; calendars, here) sit behind switches with fallbacks.
