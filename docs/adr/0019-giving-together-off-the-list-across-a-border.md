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
  the suggester something would promise what nobody delivers; 5.1b adds it with the notice (below).

## As built in 5.1b

- **Four more notice kinds** (`notices/outcomes.ts`), each told and listed only while what it says still holds:
  `suggestion_declined` (subject: the no's audit row, `wish_said_no`) to whoever suggested the wish, with its person
  and the word, never who said no; `suggestion_approved` (subject: the wish) to whoever suggested it once a yes lists
  it, leading to its person's page, where "I'll get it" is (a kid who suggested it is not asked to get it: kids make no
  claims); `wish_declined` (the no's audit row) to a kid whose wish waited for a parent and was said no to, with who
  said no and the word; `wish_approved` (the wish) to that kid when a parent's yes lists it. A no stands while the wish
  is still declined by that very no (`decided_at` is the audit row's moment): brought back, or said no to again (the
  new no has its own notice), the old notice points at nothing and is dropped. A yes stands while the wish is listed
  and the reader sees it.
- **When.** Both suggestion kinds are batch kinds (`BATCH_KINDS`): the suggester's phone never lights up just after a
  yes or no, which would show whoever watches the tap who suggested it (a kid may say no alone; the yes that lists a
  kid's suggestion is a parent's, with the kid perhaps beside them). The kid's two kinds go at the next tick: a parent
  acted, and nothing in them depends on a gift. Neither no is told before it is two minutes old (`UNDO_GRACE_MS`; the
  pending row's `next_at`): its Undo may still take it back, and a batch inside those minutes leaves it for the next
  one. Who is told is found when the row is made, never in the request: a suggester who no longer sees the wish's
  person is told nothing, and nobody is told of a yes or a no they said themselves (a suggester who has since become
  one of the kid's parents, deciding on it once it waited for one).
- **Who.** A suggester is whoever added the wish as a suggestion (`was_suggestion`, 0028), not whoever merely added
  it: a parent's own addition to their kid's list is listed at once, and a kid's new picture may send it back to wait
  for a parent, where a yes or a no to it tells its adder nothing (5.1b review). A suggestion said no to tells its
  suggester whoever said no (the kid alone, a parent, the grown-up whose
  list it was). A kid's no alone also tells the parents (`kid_did`, 4.6b); a parent who suggested it hears both, one as
  the kid's parent (with "Bring back") and one as the suggester (with the word). A parent's no to a suggestion the kid
  never said yes to tells the kid nothing, as 5.1a decided. A kid's waiting wish that was a suggestion the kid said yes
  to tells both the kid and the suggester. A kid's own yes to a suggestion lists nothing (it waits for a parent) and
  tells nobody. The suggester hears only of the suggestion's own way onto the list (a wish still suggested, brought
  back after a no, or waiting after its kid's yes to it): a listed suggestion a kid's new picture sends back keeps its
  parent's decision (`decided_at`, `decided_by`), and a parent's yes or no to that picture tells the kid only, not the
  suggester a second time (5.1b final review).
- **The word follows the no.** The no is still sent at once with nothing asked first (5.1a). Whoever said no may add
  the word, or change it, from their row under "Said no" ("Add a word", "Change the word"), as
  `POST /wishes/{id}/decline { word }` on the wish already declined (anyone else, as before, gets the 404 of a missing
  wish); it writes no second audit row and makes no new time. Since a notice is a pointer, it reads the word as it is
  when read. `DeclinedWish.word` carries it to whoever said it, and to nobody else (a kid's other parent, the kid for a
  parent's no). The word goes to whom it was written for, as the form labels it: the suggester, for a no to the
  suggestion itself; the kid, for a no to a wish that waited for a parent. The suggester of a wish the kid had said yes
  to is told of that no without the word, which the parent wrote for their kid (5.1b review).
- **A kid's waiting wish, on screen.** A kid's own new wish says "Sent! {names} will have a look." (their parents, or
  "a grown-up who looks after your list" when none can be named to them). Their waiting wishes are on their home under
  "Waiting for a yes", and each says whom it waits for at body size, under its name, not as a 12 px tag (parents keep
  the tag).
- **`claim_lost` for any listed wish taken off its list.** Until 5.1b a grown-up's removal deleted the wish with its
  claims, shares and group gift, so a giver lost a promise without a word. Now a listed wish its person or a keeper
  removes (a parent removing their kid's wish included) is kept as `removed`, with `removed_from` left null, while a
  claim (a guest's too), a share or a group gift holds it, and goes at once otherwise: the same statements run either
  way (an update, its audit row `wish_removed`, the pending `claim_lost`, and a delete that finds no row only when a
  gift holds it), so the request's work does not depend on a gift. Whoever removes it lets go of their own gift on it
  first, as every such removal did before (their claim, their share, a group gift they started that nobody else chipped
  in to; the same statements whoever gave it): otherwise a parent with a claim on their kid's wish would go on reading
  it as listed, unable to remove it again (5.1b review). A group gift of theirs that others chipped in to stays, with
  those shares, and they keep reading the wish as its organizer, to finish or end it. Whoever has a gift on it keeps
  seeing it as it read,
  to give it anyway or release it (ADR 0018's "a promise never vanishes", `giverSees`); nobody may claim it anew,
  change it or put it back, and it is in nobody's "Removed by" (`seesRemoved` requires `removed_from`). Its givers are
  told at the morning batch, never at the next tick, so the owner cannot learn from a phone lighting up that someone had
  claimed it; never the one who removed it; with who removed it when that was not its person (`Notice.by`). Released by
  its last giver, it goes at the next batch (`purgeRemoved`). Its person and keepers read the same, byte for byte,
  whether or not anyone gave it (`test/outcomes.test.ts`, twin households). A waiting wish or a suggestion is still
  deleted at once: no giver sees one.
- **Still open:** a declined wish that carries a gift (above, 5.1a) still goes with the purge; and a kid's waiting wish
  that carries a gift (sent back by a new picture) is still deleted by a parent's removal. Both are rare and no worse
  than before; the slice that settles where such a gift goes takes both.

## As built in 5.1c

- Migration `hold_for` (0029) adds `wish.hold_for`, a person (`ON DELETE SET NULL`), empty on every row it finds.
- **Who may hold.** Whoever suggests a wish, while it is a suggestion: `POST /wishes { holdForMe: true }` when the
  wish becomes a suggestion, `PATCH /wishes/{id} { holdForMe }` while it still is one and is theirs to change
  (`canEdit`). A kid gets 403 `claims_grown_up` (kids make no claims); a wish that is listed or waits for a parent at
  once (one's own, a keeper's for their kid) gets 400 `hold_for_suggestion`, rather than a tick dropped without a
  word. With other fields in one `PATCH`, all or nothing. After a kid's yes the suggestion waits for a parent and is no
  longer its suggester's to change, so the hold stays as it was.
- **The claim.** The transaction that lists it claims it for the holder (`claimHolds`, gifts.ts) and clears the hold:
  a grown-up's yes, a parent's yes to a kid's waiting wish, a kid growing up with one waiting
  (`settleKidWishes`), and one the kid removed while it waited, put back listed once they have grown up
  (`restoreWish`). One claim of one, as "I'll get it" makes, and only when the holder may claim it then, as
  "I'll get this" checks (sees it as listed, is not its person, is not a kid); otherwise it is listed unclaimed and the
  hold goes. No check on a draw's sealed accounts (`sealedMate`): that guard refuses a sealed account's own writes so
  their answers tell nothing, and this claim is no write of theirs at that moment, nor a refusal anyone reads.
- **Never shown to the list's person.** The hold is in one answer only: `Wish.holdForMe: true`, to its suggester
  (absent, never false, for everyone else), and only while the wish waits for a yes (suggested, or waiting for a
  parent) and the suggester is not a kid now: a hold left anywhere else would claim nothing, so it is not read as a
  promise. Once listed it is a claim like any other: absent from the person's and a
  kid's answers (`seesGifts`), seen by givers and a kid's parents as every claim is. `test/hold-for.test.ts` compares
  every reading answer of everyone but the suggester, guests included, with a twin household whose suggestion is not
  held, while it waits, and the person's after the yes and the batch. The suggester's `suggestion_approved` carries
  `gettingIt: true` while they give the wish (absent otherwise): "{wish} is on {name}'s list now, and you're getting
  it" instead of "will you get it?".
- **A no keeps it.** A declined suggestion keeps its hold, so "Bring back" brings the whole suggestion back; the purge
  takes it with the row. A join (slice 4.5) moves an account's holds to the kept person (`JOIN_RULES`), but not onto
  their own list: the account's holds on the kept person's wishes go.

## As built in 5.3

- Migration `claims_more` (0031) adds to `claim`: `how` (`bring`, `post`, `someone`; null: not said; checked in
  TypeScript, as columns added by ALTER TABLE are), `bought_on` (the household day it was marked bought; backfilled from
  `updated_at` for a claim already bought), `arrived_at`, `asked_on` and `asks`. `claim_with` is not in it: it comes
  with 5.4, the slice that uses it.
- **How it goes** is the giver's: `PATCH /wishes/{id}/claim { how }`, the same under `/guest`, not once its person has
  it. Givers read it (`Claim.how`, `Gift.mine.how`); its person and kids never get a gift at all, as before; a guest reads
  only their own claim's. The claim sheet asks it ("How will it get there?"), and with "I post it" shows the home's
  parcel note with Copy, from `Household.parcels`, which reaches only grown-ups who may read it (4.2).
- **The day a claim is for** (`dueDay`): its celebration's next day on or after the day it was claimed, read in the
  household's zone (KEEPSAKE_TZ; `created_at` is UTC, and its date alone would be a day off in the hours either side of
  midnight) (a one-off: its day); for an any-time wish, the occasion `occasionOf` gives for that day (its person's next celebration, or the
  one-off it was for, a little late). A claim made after its day is late, and is asked about at once.
- **Given by itself**: a claim bought by its day (`bought_on`), brought (`bring`, `someone`) and with no day of its
  giver's is given on that day once it has passed (`settleBrought`, beside `settleDue`, run by the first request of the
  next day through the `REVEALED` cache, or by any change), so its person has it from the day after. One bought after its
  day, not said how, or posted, is never given by itself.
- **"Still giving it?"** (`Gift.mine.ask { kind: still_giving, on }`): after its day, a claim not given, with no day of
  its giver's, that does not give itself. Answers are the existing writes: `state: given`, `giveOn` (from today),
  `DELETE`. Marked given once its day has passed (that yes, or "It arrived" on a parcel not marked given yet), a claim is
  given today for that day (`claimGivenFields`: the occasion kept is its day's, and `countsFrom` reads a gift's occasion
  from it when it came first): it counts for the day it was for, not its person's next celebration (a year off for an
  any-time wish, or for a yearly one more than 30 days late), and its person has it the next day, as any late gift. So a
  giver who means a later celebration answers "It's late: move the day", not "Yes, given". The morning batch tells its giver once (`give_check`, the notice's id holding the day after its day); the
  notice stands while that ask does. An ask that came more than 120 days ago (`KEEP_DAYS`, when its notice is pruned) is
  not told again: it stays on the gift. A guest is asked on the guest page only. A giver who does not see the person
  through circles (a co-celebrant, or one whose circles parted from the person after they claimed: the claim is kept) is
  not told either, as home's "You're giving" names only people its reader sees (5.2): they find the ask on the gift,
  wherever they still read the wish.
- **"Did it arrive?"**: a posted gift reaches its person only once it is marked arrived: `isOver` needs `arrived_at` for
  a posted claim (until it is latched), so it is in no answer of its person's (thanks, unwrap, `say_thanks`) or a kid's,
  and its giver cannot put their name on it yet. It stays on its givers' lists meanwhile (`fullyGiven` counts it as not
  given; `Gift.given` false; home's "You're giving" keeps it), not claimable. A guest's page waits only for the guest's
  own: anyone else's posted gift, given, is gone from it as a brought one is, so a guest learns nothing of how another
  giver's gift goes. Its giver says `arrived: true` (one not
  marked given yet is given today, for its day once that has passed) or `false` ("Not yet": counted only while asked, asked again 7 days later, at most 3
  times, then it rests; an arrival marked by mistake is taken back the same way while its person does not have it). A
  keeper of its person (a kid's parent, a kept person's keeper) says so with `PUT /wishes/{id}/arrived`
  (`Gift.canSayArrived`), for every posted claim on the wish that is bought or given (`parcelWaits`: one only claimed is
  not on its way, and stays as it is); with two such parcels on a wish for two, one "It arrived" marks both, the cost
  of not asking a parent which giver's it was; anyone else gets 403 `arrived_keepers`, after the person's
  and a kid's own refusals. A co-giver (5.4) will say so as its giver does.
- **Between a draw's people** (ADR 0004; "Every other claim stays unnamed between the draw's people"): a claim whose
  giver is unnamed to the viewer (`hidesGiver`, the rule of review H1, for a person or a guest) says nothing of how it
  goes either: `Claim.how` null and `arrived` false, and its posted parcel, given, counts as given in `Gift.given` (the
  `waits` of `fullyGiven` skips it, as a guest's page skips anyone else's), so the wish leaves the others' lists as a
  brought gift would. Otherwise "Someone posted this" or a wish still listed would tell a draw partner that the one far
  away drew its person. Its giver reads their own as ever. A keeper of its person who is unnamed to it is not offered
  "It arrived" for it (`Gift.canSayArrived`) and `PUT /wishes/{id}/arrived` leaves it alone (409 `nothing_posted` when
  it is the only one): its giver says it arrived, when asked.
- **A late arrival is still news**: `Over.arrivedAt` makes the arrival day (when it is after the gift's day) the day of
  its `say_thanks` notice, told by the next morning batch (the day after it arrived, for an arrival after the batch's
  hour), though the gift shows as received on its own day.
- "Bought ✓" with Undo on the web; `give_check` is a new notice kind (the web from 0.8 shows nothing for a kind it does
  not know). Tests: `test/bring-post.test.ts`, and the bring-or-post states of `test/gifts.test.ts`'s matrix, whose
  person's and kids' answers are byte for byte a twin household's without the gifts until the gift reaches them.

## As built in 5.4

- Migration `claim_with` (0032), its own table: `claim_with(id, claim_id, person_id, named, added_at, added_by)`, one
  row per claim and person, gone with its claim or its person; `added_by` is the giver who added them (null once they
  left). Not in `claims_more` (0031), which the plan's ledger shared with
  5.3: that shipped first, and a column comes with the slice that uses it.
- **Adding** (`POST /wishes/{id}/claim/with { personId }`): only the claim's giver (403 `with_giver_adds` to a
  co-giver), up to three (409 `with_three`), on a listed wish, until its person has it. Whoever may not give it with
  them gets the 404 `no_such_person` of someone not in the household, whatever the reason: someone the giver does not
  see, a kid, someone kept (no account to act with or be thanked), the wish's person or an account still asked whether
  it is them, anyone who does not see its person (`sees`, ADR 0018) or may not see the wish (`canSee`), and anyone who
  does not see and is not seen by the giver and by every co-giver already on it (`mayGiveWith`, both ways, since `sees`
  is one way for an admin): the givers of a claim read each other by name, so nobody is shown to someone outside their
  circles who never agreed to it. `Gift.mine.canAdd` lists who may be added, so the sheet offers nobody the server
  would refuse. Adding oneself is 409 `with_yourself`. Someone with a claim of their own on the wish may be added: a refusal would tell the giver
  they have one (in a live draw, that they give to its person). They act on their own claim first, and step off the
  one they give with by `DELETE /wishes/{id}/claim/with/{own id}` (`Gift.mine.alsoWith` names its giver).
- **Acting**: a co-giver's `PATCH …/claim` (bought, given, the day, how, "It arrived") acts on the claim they give with
  its giver (`claimOf`); added to more than one, the one they were added to first (`added_at`), which their page
  reads and `DELETE …/claim/with/{own id}` steps off too. The server marks that claim in `Gift.claims[].acting` (one at
  most; several may be `mine`), and the web shows and acts on that one, whatever the order of `claims`. How many a claim
  is stays its giver's to say: a co-giver is not offered "One more", since `PUT …/claim` makes or changes a claim of the
  caller's own. Their "Not me after all" (`DELETE …/claim`) steps them off, as
  `DELETE /wishes/{id}/claim/with/{own id}` does; the giver takes anyone off the same way. Not once its person has it
  (409 `received_stays`): the thank-you's givers stay as they were. The giver letting go (`DELETE …/claim`, or removing
  the wish, 5.1b's let-go) passes the claim to the first co-giver who has no claim of their own on it (`passOn`), who
  keeps it as it was, with their own name on it as they had it; so does `removePerson` for a giver who leaves, whatever
  the claim's state. With nobody to pass it to, it goes as before. A co-giver who leaves goes from it. The claim keeps
  its date (`created_at`, which its occasion and given day read), so from then on whether a draw keeps its new giver
  unnamed reads that date, as for any giver, not the day they were added: in an unrevealed draw whose occasion day fell
  between the two, a giver named before may read unnamed to the draw's others after. Intended: one claim, one date.
- **Names**: each co-giver puts their own name on it (`PUT …/named` writes their row); any change of state takes every
  name off, the co-givers' too, as it does the giver's.
- **Feeds**: `Over.givers` lists the co-givers after the giver, so `thanksFor.from` (once each), `thankRecipients`,
  `thankedBy` and `gaveBy` follow; `Gift.claims[].with`; home's `giving` (`givingWishes`) and `GiftCounts.mine` (from
  `Gift.mine`); `givesOn`, so a co-giver keeps seeing a wish taken off its list (ADR 0018's "a promise never
  vanishes") and is told `claim_lost`; the calendar link's gift days; the draw's "a gift was bought since the names were
  drawn" (a co-giver among its people counts); a join is refused while the account gives with someone on one of the
  kept person's wishes (`join_own_gift`, `JOIN_RULES` merges the column).
- **`giving_with`**, a new notice kind (subject: the `claim_with` row): to whoever was added, at the next tick, naming
  who added them (`added_by`, still them once the claim passed on), while they still give it with them and see the wish and its person. `give_check` stays its giver's:
  a co-giver finds "Still giving it?" on the gift (`Gift.mine.ask`).
- **Between a draw's people** (checked: the rule the plan cites in view.ts is now `hidesGiver`, draws.ts, read as
  `unnamed` in view.ts; it depends on who is in which draw and when a gift was made, never on who drew whom). A
  claim's givers read each other by name whatever a draw would hide (`hidesClaim`, `withShown`); they see each other
  (above). Adding someone may name a draw's person to someone who would not read them otherwise, so the giver is told
  first, whom to whom: themselves to whom they add (`Gift.mine.withTells`, "This tells {partner} you are giving to
  {name}."), the co-givers a draw keeps unnamed to whom they add (`withShows`), and whom they add, a draw's person, to
  the co-givers already on it (`canAdd[].tells`). Who is in which draw is anyone's to know (ADR 0004), so none of it
  says more to the giver. To anyone else the giver's name, how it goes and whether it arrived follow the rule of 5.3
  unchanged; while the giver is unnamed to them no co-giver is named either ("Someone and Anne" would name Anne's
  partner); else each co-giver's name follows the same rule from when they joined (`added_at`), so a draw partner added
  to a claim is unnamed to the draw's others as their own claim would be. A co-giver someone does not see is left out
  of `with` for them. Nothing in adding, refusing or showing reads an
  assignment: `test/giving-together.test.ts` compares the answers under two different pairs.
- **Never on a guest's claim** (the routes are the household's; a guest's page reads `with: []`) nor on a group gift
  (it has no claim). Its person's, a kid's and the other wishes' persons' answers are byte for byte those of a twin
  household without the co-givers (`test/giving-together.test.ts`).
- The web: "Give together" on one's own claim opens a sheet of those giving it with you (ticked) and whom the server
  offers (`canAdd`; with three on it, only those on it are listed, and they can be taken off); in a live draw a tick
  asks first, saying whom it names to whom. A co-giver reads "Together with {names}" and "Step off"; everyone else
  "Anne and Léo are getting this".
- **Still open**: a co-giver taken off by the giver is not told, nor one a claim passes to; a co-giver is not told `give_check` at the batch; a
  kept grown-up (no account) cannot be added, so a gift given with one is still the giver's alone.

## As built in 5.5

- **No migration.** The state `offlist` has been allowed since `enum_rebuild` (0017, slice 0.3c); an off-list gift is a
  `wish` row in that state (its person, what it is as its name, the celebration it is for or none, `added_by` its
  giver, quantity one, no price) and a `claim` of one by its giver, written in one transaction by
  `POST /people/{id}/offlist { text, celebrationId?, giveOn? }` (`bringOffList`, gifts.ts). It keeps no place on the
  list (a tombstone's rule: outside the cap of 300 and positions) and no count reads it (`GiftCounts`, the Family tab,
  a list's "N of M free" count listed wishes only).
- **Who may add one** is who may say "I'll get this": refused as `giving` refuses, before anything is written. Someone
  the caller does not see, or whose draw is sealed to them (`about`, data.ts), is the 404 of no one; the person and an
  account still asked whether it is them 403 `own_wish_give`; a kid 403 `claims_grown_up`. The celebration must be one
  of the person's (400 `wish_celebration`), the day within a year (409 `give_on_range`). At most 30 not had yet per
  giver and person (409 `offlist_full`), the cap a suggester has. Nobody is told: the person's answers are the same.
- **Who sees it** (`canSee`, wishes.ts `offListSeen`): whoever has a gift on it (its giver), and every grown-up who may
  give to its person (`seesWhose` first, then not its person, not an account asked whether it is them, not a kid; a
  kid's parents are grown-ups who give to the kid and see it, as they see claims). Never a guest: a guest's page
  reaches listed wishes only. "Grown-ups giving to that person", in the plan's words, is read as the grown-ups who may
  give to them, not only those holding a claim already: off-list gifts exist so that nobody brings the same thing,
  which needs them seen before anyone claims anything. Answers carry it with the state `offlist` (`WishState` gains
  it): the tolerant web of slice 0.8 has been live for many releases, and a shell that does not know the state draws
  nothing for it. Its `addedBy` names its giver to its giver alone (and not while their draws are sealed): to anyone
  else its giver is in `gift.claims`, named or unnamed as a live draw's rule says (`hidesGiver`), so a draw partner
  learns nothing from it that a claim would not tell. A person's page lists it among `wishes` for its readers; the web
  draws it in its own group, "Off the list", never among the list's wishes.
- **A claim like any other.** Its giver marks it bought or given, says the day and how, and it reveals, latches, is
  asked about after its day (`give_check`), waits for "It arrived" when posted, and is thanked through the same code as
  every claim (`computeRevealed`, `thanksFor`, `gaveBy`). Nobody else claims it, starts a group gift on it or chips in
  (`listed`: 409 `listed_only`), and nobody gives it with its giver: `addWith` refuses it the same way and
  `Gift.mine.canAddWith` is false. Its giver letting go of the claim ("Not me after all") removes the wish with it
  (`dropBareOffList`), and so does their leaving before they gave it, bought or only claimed (`removePerson` →
  `dropOffListOf`): nobody else may change or remove it and its person never sees it before having it, so kept without
  its adder it would read to the other grown-ups as something someone brings for as long as nobody gives it, and
  nobody could take it away (review of 5.5, 2). One they gave stays without a giver, as any given gift does: its person
  has it, or will on its day, and thanks for it. A join is refused while the account brings the kept person something
  (the claim is a gift on one of their wishes, `join_own_gift`). In a live draw, one bought or given for another
  participant since the names were drawn locks the draw as any bought gift does (`giftBought`, draws.ts: 409
  `draw_gift_bought`, `canRedraw` false); one brought to the caller stays left out (review of 5.5).
- **Only its adder edits it** (`canEdit`): its name, note, link, price, celebration and picture (the web offers its name
  and day), never its quantity (400
  `field_whole_number`) nor "most wanted" (`mostWanted` stays false whatever is sent: it says nothing of a gift not
  on its person's list), and removes it; never its person or their keepers (a kid's parent included), and nobody once
  its person has it (409 `offlist_had`, `offListOpen`: a claim on it is latched; `PATCH` and `DELETE /wishes/{id}`
  and its picture's `PUT` and `DELETE` declare the 409). These writes are refused while the
  adder's draws are sealed and the wish is a draw partner's (`onOffList`, data.ts), as their gifts' writes are; to
  them it then reads as anyone's (no `addedBy`, no `gift.mine`, its giver unnamed), and adding one for a draw
  partner is the 404 of no one. The web offers "I'm bringing something else" to the readers of the person's gift
  ideas (`ideas`, `seesIdeas`: a grown-up who is not the person nor an account asked whether it is them), never on
  the answer of a sealed draw partner's page: a flag there would say on a read whom the account drew, which the
  sealed 404s exist to hide (review of 5.5, 4).
- **After the day.** Once its person has it (`received`), they and their keepers read it as the view layer reads a
  received gift (`mayRead` → `hadOffList`): on their thank-yous, its picture and their unwrap (`seeOne`), never on a
  list (`present` takes received wishes off). It names its givers only as they chose to be named (`Over.givers`); its
  `addedBy` stays null to them. A kid recipient reads it among their thank-yous as for any gift; a kid never reads
  anyone else's.
- **The property test** (`test/offlist.test.ts`): twin households, one with an off-list gift, for a grown-up, a kid
  with a parent and a kid with none, brought by a grown-up who keeps nobody, the kid's parent and an admin: every
  reading answer of its person, of every kid and of every guest is byte for byte the other twin's, the moment it is
  added and on its day; some grown-up other than its person reads it, so the comparison is not empty by accident. The
  leak sweep (`test/leak-sweep.ts`) holds two off-list gifts in the other circle, which nobody of the first reads.
- **Still open**: giving an off-list gift together (5.4's `claim_with`) is refused, so a couple bringing something
  off the list is one giver's claim; a celebration's page lists off-list gifts in its answer but the web shows them on
  the person's page only.

## As built in 5.6

- **Migration `answers` (0033)** adds to `question`: `answer_to` (`asker` or `givers`; null on an anonymous question,
  whose answer is always for everyone giving, and on one not answered; checked in TypeScript, as columns added by ALTER
  TABLE are) and `answer_edited_at`. `question.kind` (`anonymous`, `named`) has been there since `enum_rebuild`; every
  question before this release stays anonymous.
- **Who asks with their name**: a grown-up of the household, by `named: true` on `POST /people/{id}/questions`, under
  the rules an anonymous question has (not the person, not their keeper, at most 3 open per asker and person). A guest
  cannot (the guest route takes `text` only): a guest has no name the answerer could trust and no inbox for the
  answer. The web offers it on a person's page and never in a draw, whose point is that the receiver does not know
  who gives.
- **Delivered at once**: `deliver_at` is `asked_at`, and `question` is told at the next tick to those who answer for
  the person (the morning batch leaves named questions alone). The moment says nothing the name does not; so its
  asker cannot take it back (409 `question_reached`, as for a delivered one).
- **Who reads what.** Those who answer for the person read the asker's name (`AskedQuestion.from`,
  `QuestionToAnswer.from`), by the name they see them by, and nobody else does: the name comes from the viewer's
  people, so one they do not see reads as nobody. Until it is answered for everyone giving, a named question is in no
  other giver's or guest's answer; answered for its asker only, it is in its asker's and its answerers' answers alone.
  The answerer chooses with `to` on the answer (`asker` unless said; `to: asker` on an anonymous one is 400
  `answer_to_named`); a named question answered with a wish is for its asker.
- **Answers at once** (`answer_posted`, at the next tick, not a batch kind): told to everyone in the household who sees
  the person and reads the answer as anyone but its asker reads it (`toldOfAnswer`: `seesQuestion` with `asAsker:
  false`), but those who answer for the person; for a named question answered for its asker alone, its asker. So for an
  anonymous question the set is the same whoever asked, a guest included, and its asker is told only as one of the
  givers (`test/named-questions.test.ts` compares twins; `test/gate-surprise.test.ts` P2 now counts the same phones
  lighting up whoever asked). `answered` stays for a "rather not", read by its asker alone and still a batch kind.
  All of those who answer for the person are left out, not only whoever answered (a kid's other parent, a kept
  person's other keeper; the plan said "everyone who can see the answer"): the queue keeps no actor, since who is told
  is worked out at the tick from the subject alone, and they were told of the question and read its answer at once in
  home's `answers` and on the person's page, where they change or delete it.
- **Changing and deleting an answer** (`PATCH`, `DELETE /questions/{id}/answer`): those who answer for the person, and
  admins who read the answer, for moderation, but never on a question they asked themselves: an answer given to them is
  not theirs to rewrite or delete (they may still remove the whole question, as ADR 0008 lets an admin). Only those who
  answer for the person change a named answer's `to`: whom an answer is for is the answerer's choice alone (403
  `answer_theirs` for an admin too, 5.6 review). Anyone else who reads it 403, anyone who does not 404, as `mayTouch`
  and `editable` decide; the same 404 while a draw seals the person from the caller. The words of a text answer (an
  answer that is a wish is 409 `answer_is_wish`: delete it to answer in words), and a named answer's `to`. Audited `answer_edited` and
  `answer_removed`, subject the question, never what it said or who asked. Only new words mark an answer "Changed"
  (`edited`): those a named answer is opened to never read it before; a patch that changes nothing writes nothing, not
  even an audit row (5.6 review). Opening a named answer to everyone giving tells them as a new answer does, never its
  asker again, who was told when it was given, whatever the day (the notice id carries the day, so the queue is handed
  the set without the asker); an edit otherwise tells nobody. A deleted answer leaves the question open again with
  no trace of its words or of the wish it pointed at (the wish stays on the list), so it is in no answer afterwards and
  its `answer_posted` notices drop. Given again, even the same day, it is told again: unread and pushed anew, not the old
  notice back as it was read; given again on a later day, a notice told before the day it was last given is not listed,
  so the reader sees one notice, not the old beside the new. `AskedQuestion.mayEdit` and home's `answers` (the answers given for the reader and
  those whose lists they keep, newest first) carry it to the screens; `AskedQuestion.choosesTo` says the reader also
  chooses a named answer's `to` (they answer for its person), so the web does not guess it from `from`, which is null
  for them too once its asker left or a circle parts them (5.6 review). Home's `answers` has no limit: it grows with
  every question answered for the reader and those they keep, each at most 500 characters. Accepted for now, since an
  answer past a limit could no longer be changed or deleted from home; a limit (the last N, or the last 90 days) can
  come with another way to reach older ones if a family's list grows long.
- **The address hint** is the web's: after an answer whose words look like an address (`looksLikeAddress`: a number
  and a named street, "rue des Lilas", "Baker Street", "Musterstrasse"; a house number then a postcode and a place
  after a comma or on the next line; a British postcode, a PO box, an Indian PIN; one signal alone, a model number, a year or "via the
  shop", is not enough, 5.6 review), the sheet asks
  once "Move this to “Where parcels go”?" and says who reads that note. Its first offer, to everyone, is "Take it out
  of the answer": the answer opens with its words, to save without the address (a PATCH, words only) or "Delete the
  answer instead" (5.6 review: the answer is read by everyone it is for, guests holding a link among them, so the hint
  must be able to take the address out of it). Then an admin is offered Family settings (only admins set a home's
  note), told the answer shows the address until it is taken out; anyone else is told an admin sets it. "Keep it
  here" closes it. It is one-time in that it follows that answer only; nothing is stored.

## As built in 5.7

- **Migration `thank_you_picture` (0034)**: a new table `thank_you_picture(thank_you_id PK → thank_you ON DELETE CASCADE,
  id, jpeg)`. `id` is new with each picture, so a device asks again for a changed one (the ledger's table had no id;
  `wish.picture_id` plays that part for a wish's picture). Nothing that exists changes.
- **"Show {kid} their list"** is `GET /people/{id}/show`, for the kid's keepers only (their parents; the admins while
  none is set): another who sees the kid gets 403 `show_keepers`, anyone else the 404 of nobody. It is built by
  `viewFor(kid)`, the kid as the viewer, so only what the kid sees of their own list can be in it (listed, and their
  own waiting for a yes; never a suggestion, an off-list gift or a gift), and then only each wish's id, name, picture
  id, star and whether it waits are copied. A kept grown-up is not offered it: the persona it serves is a small child.
  The web route is `/show/{id}`: the whole screen, no tab bar, big pictures (the first letter where there is none),
  names, the star and the hourglass. Back on the phone stays on it (an entry of its own on top, put back each time),
  and the grown-up leaves by holding its corner for two seconds (finger, mouse, or Enter or Space held), back to the
  kid's page the way they came. Opened first or reloaded, leaving goes back over its own entry and puts the kid's page
  in the place of the one under it (`backThen`), so Back from the kid's page never opens it again.
- **A kid's list as their keeper reads it** (the kid's page, for whoever keeps them): pictures 112 px (96 on a phone)
  in place of 68, each a button that opens it large in a sheet. A kid's wish form, for whoever keeps the list (the kid
  too when a parent allows photos of their own), starts with "Take a photo" from the camera on step 1; with a photo
  and no words yet, step 2 asks for its name.
- **The unwrap card** shows the wish's picture once the gift is open.
- **A thank-you's photo or drawing**: sent with the words (`PUT /wishes/{id}/thanks { text, image }`) by whoever
  writes the thank-you, or added, changed or taken off after them (`PUT`/`DELETE /wishes/{id}/thanks/picture`) by a
  grown-up who may write it (its person, a kid's parent); read (`GET /wishes/{id}/thanks/picture`) by whoever reads it:
  its person, a kid's parents and its household givers. The picture is checked only after the 404 of a gift the caller
  may not thank for and the 409 of one thanked for already, so it tells nothing about what was given. A kid's needs a
  parent's leave (`own_photos_parent`), as a wish's own photo does, and goes only with the words: after them a kid is
  refused 403 `thanks_picture_parent`, to change it or take it off. A kid's thank-you tells their parents once
  (`kid_thanked`, slice 4.6b), with what it carries; a picture a kid put on later would reach the givers with nobody
  told (5.7 review). Changing it tells nobody again: the givers were told of the words. `Thanks.sent.picture`
  and `ThankedYou.picture` name it and are absent without one, so every answer without one reads as before.
- **State icons for kids**: the star (most wanted, as before), the hourglass on a kid's own wish waiting for a yes,
  and the present on what they received.

## As built in 6.1

- **Data.** `celebration_person.role` (migration 0035 `celebrated`), `celebrated` or `joins`, checked in TypeScript
  (`CELEBRATION_ROLES`) as columns added by ALTER TABLE are; a new row is `celebrated` unless it says otherwise.
  Backfill as decided: `joins` for anyone on a birthday who is neither its own person nor the person of a birthday
  merged into it (only a draw kept them there, migration 0009), `celebrated` for every other row. The same migration
  makes those joiners' wishes for that birthday any-time wishes (claims kept, ADR 0007), so that a list is never
  holding a wish its person no longer has a list for (an edit would otherwise be refused); a gift for an any-time wish
  still counts for their next day, which is that birthday when it comes first.
- **Contract.** `Celebration.celebrated` (who of `people` is celebrated, the same people the reader sees);
  `CelebrationInput.joins` and `CelebrationPatch.joins` (who of `people` joins in). Left out, everyone already on it
  keeps their role and anyone new is celebrated, so a cached page that sends only `people` changes nobody's role.
  Refusals: `joins_in_people` (someone joining is not among its people), `celebrated_at_least_one` (everyone would
  only join in, also when the only one celebrated is taken out); on a birthday any change to who joins is
  `birthday_stays` (its own people are celebrated, nobody is added to one). Whom the caller does not see keeps the role
  they had: `joins` is taken as the sent ids the caller sees plus whoever joins in now whom they do not see
  (`keepUnseenJoins`, as `keepUnseen` keeps `people`), so an unseen id sent changes nothing and says nothing. And
  `celebrated_at_least_one` is decided over the people the caller is shown (whom they see and the co-celebrants its page
  names, `checkCelebratedShown`), never over hidden rows, so the answer does not tell whether someone hidden is
  celebrated (review of 6.1, 1). The form blocks Save on the same people.
- **Joining a kept person** (`joinPeople`): the person is celebrated wherever the account was, though the kept row only
  joined in, and always on their own birthday, before the generic merge keeps the kept row's role; so nobody's wish is
  left for a celebration they have no list for (review of 6.1, 3).
- **Where "a list for it" is read.** A wish (`checkFor`), an off-list gift and an import row are for a celebration only
  when their person is celebrated on it; Undo, "Bring back" and a restored removed wish come back as any time otherwise.
  `celebrationPage.lists` lists the celebrated only; the Family tab's next day for a person is the soonest they are
  celebrated on; "someone's own day" (`ownDayOf`, home's "Coming up") counts the celebrated. On the web: home's lists,
  "Which list is it for?" (wish form, the plus, a kid's question answered with a wish), the off-list day, the
  celebration page's "add a wish" and its lists' heading follow `celebrated` (`celebratedOn`, which reads `people` from
  a server before 6.1, when everyone was celebrated).
- **Not changed.** Being on a celebration still decides who sees it, its year and calendar entries, reminders, its
  draw, the co-celebrant grant, and the occasion an any-time wish's gift counts for (`occasionOf`, and the web's
  "likely given on" line): a joiner's any-time gift near a celebration they join counts for it, as before. Whether
  that should follow `celebrated` too (a kid joining in on Mother's Day) is left open for the owner.
- **The form** groups "Who is celebrated" (with the Everyone, Adults only, Kids only chips) and "Who joins in"; a person
  is in one at most. Switching someone celebrated before to "joins in" asks first ("{name} joins in?"), also when they
  were unticked under "Who is celebrated" first, and says their wishes for it stay, for any time; "Keep celebrated" keeps
  them ticked there. A birthday's form shows neither, as before. A new celebration's page says "Whoever is celebrated has
  a list for it now" where someone joins in; home's "Nothing planned together yet" counts any celebration that is not a
  birthday and has others on it, whoever of them is celebrated.

## As built in 6.2a

- **Migration `celebration_date` (0036)**: a new table `celebration_date(celebration_id → celebration ON DELETE CASCADE,
  year, date, source, fetched_at)`, one row a year (primary key on the two), the date in its year (CHECK), `source`
  one of `host`, `calendar`, `rule`, `table` (CHECK: the owner's order, all known now, so 6.2b and 6.2c add no
  rebuild; this slice writes `host` only). Nothing that exists changes, and no celebration becomes movable by itself.
  The ledger's `celebration.festival`, `name_auto` and the festival feed cache are not in it: by the rule that a
  column comes with the slice that uses it, the festival key comes with 6.2b (computed rules and the shipped table),
  the cache with 6.2c and `name_auto` with the presets of 6.3.
- **The one function** is `dateIn(c, year)` (`celebrations/dates.ts`): a one-off has its date in its year, a yearly
  one the same day (29 February on 28 February), a movable one the date given for that year and none while nobody has
  given it; never before its first date. `nextDate`, `occurrence`, `nextDay`, `dateNeeded`, `askDateOn`, `likelyDay`
  and `dayInYear` are built on it, and `test/dates-callers.contract.test.ts` lists every module that calls them, finds no `onYear` outside
  `dates.ts` and no whole celebration row read without `withYears`. A celebration as read (`Celebration`) carries a
  movable one's years (`withYears`, the type requires it), so every caller of the plan's list (`draws.ts` `dayOf`,
  `gifts.ts`, `calendar.ts`, `days.ts`, `guests.ts`, the morning batch, `view.ts`) goes through it unchanged.
- **With no date for its next time** a movable celebration reads as past: `nextDate` is the last date it had,
  `upcoming` false, and `Celebration.dateNeeded` true (from the household's today). A draw and a day plan are refused
  409 `movable_date_needed`; reminders and link ends skip it as they skip a one-off that has been. Its wishes stay
  with it, and a gift for it counts for its likely next date (`likelyDay`: the same day as its last date, a year on)
  until the real one is given, so one given meanwhile stays hidden from its person and is never asked "Still giving
  it?" about a day nobody set (`dueDay` has none). That likely date is a guess, never kept with the gift
  (`keptOccasion` stores no `occasion_on` for it): once the real date is given, earlier or later, the gift counts for
  it. Its host (the admins when it has none, or when its host is now a
  kid, as for its draw) gets `date_needed` at the morning batch 60 days before that likely date (a festival moves by
  weeks), once each time; the notice and the page ask only while the date is missing. Celebrated early "this once"
  with no later date given, it has been from the day after its moved day, not its own. A later year's date given
  never skips a year nobody gave: while this year's likely day is still to come and its date is missing, it reads as
  past and its host is asked, as above (a year typed wrong while the date was missing).
- **The host's own entry** is the celebration's `date`: `POST /celebrations` with `recurrence: movable` stores that
  year's date; `PATCH /celebrations/{id}` with a `date` adds or corrects the date of that date's year (the other years
  stay; the first date is the earliest). With `replacesDate`, the date the form showed (its date next time), that
  date's year goes when the new date is in another year, so a year typed wrong is corrected and a first date may move
  later (409 `movable_replaces_gone` when it is not one of its dates any more). A date that has come, on or before the
  household's today, never goes: next year's date given on its own day is added, and that day's date stays with the
  gifts given for it (the form sends `replacesDate` only while the date it shows is to come). Becoming movable keeps
  only the date sent (else the first date); leaving it drops the years. A change of one year's date clears only that
  year's day plan (and the day plan of a year whose date goes), and a drawn draw's year may only move later
  (`drawn_celebration_later_only`); another year's date moves no draw. A draw's year with no date any more (its first
  date moved on, its date replaced, or its years dropped) keeps the day the draw kept (`dayInYear`), and a yearly
  one's day in a year before its first date is its same day, so a past draw stays past. A movable one becomes a
  one-off only on a day still to come (409 `movable_once_past`). A page loaded before 6.2a (left open, or a cached
  shell) reads `movable` as not yearly and sends `none` with its first date whenever it only renames one, which would
  drop its years and, its first date past, free its wishes: the server refuses exactly that (409 `movable_page_old`,
  whose English an older shell shows), and the form of 6.2a leaves the first date out when it makes one a one-off on
  it. Ticking "Every year" on such a page makes it yearly, as that page says. A birthday stays yearly.
- **One date a year**: `celebration_date` holds one date per calendar year, so a festival that falls twice in one year
  (a lunar one such as Eid al-Fitr, in early January and late December 2033) keeps only the date given last for that
  year. A known limit for 6.2b's computed rules and shipped table to meet: its key would become the occurrence, not
  the year.
- **Calendars** write each year's date as its own event; a movable one's file (`event.ics?every=year`) is its next
  time, without `RRULE`.
- **Form**: "Once · Every year on this date · Every year, the date moves" as chips; a date typed in the past says what
  it becomes ("Next on {date}." for a yearly one; for a movable one that Keepsake will ask for the next). Editing a
  movable one shows its date next time (empty while it is missing), and its page asks its host to add it. While a new
  one's choice is untouched, its name chooses: a festival whose date moves (Easter, the form's own chip, Pentecost and
  Carnival, Diwali, Holi, Eid, Hanukkah, Onam, Mother's and Father's Day, Thanksgiving, in the five languages) "the date
  moves", so its host types this year's date and is asked for the next instead of a fixed date repeating silently
  (3.4 H); Christmas, birthdays, anniversaries, name days and Vishu "on this date"; any other name once. 6.2b's festival
  table replaces the guess with the date itself.

## As built in 6.2b

- **The festival table** is `packages/contracts/src/festivals.ts`, shared by the server and the form: one entry per
  festival key, each with where it is written. Computed rules (any year from 1900 to 2200): Easter (the Gregorian
  computus) and the days counted from it (Good Friday, Easter Monday, Ascension, Pentecost, Whit Monday, Mothering
  Sunday, Germany's Vatertag on Ascension), Orthodox Easter (the Julian computus as a Gregorian date), Mother's Day on
  the second Sunday of May (Switzerland, Germany, the United States, India…) and France's (the last Sunday of May, the
  first of June when that is Pentecost: Code de l'action sociale et des familles, art. R215-1), Father's Day (the third
  Sunday of June; Switzerland's first), Thanksgiving (US and Canada). The shipped table, 2021 to 2031, each festival
  with its source and the day it was read (2026-12-30): Diwali, Holi, Raksha Bandhan, Onam (Thiruvonam), Lunar New
  Year (timeanddate.com, which marks some as preliminary; Diwali 2027, 2028, 2029 and 2031 also checked against
  drikpanchang.com, and 2027-10-29 and 2028-10-17 by hand before), Hanukkah 2026 to 2031 (hebcal.com: the evening the
  first candle is lit). Eid al-Fitr and Eid al-Adha are left out: their dates follow the moon as seen, a day apart from
  one country to the next, so a table would be wrong somewhere; the host gives them (or 6.2c's public calendar does).
  Carnival is left out too: Basel, Lucerne, the Rhineland and Mardi Gras keep different days. A year the table does not
  hold gives no date, and the host is asked as in 6.2a.
- **Migration `festival` (0037)**: `celebration.festival` (a key; null: the host gives every date) and
  `celebration.festival_offer` (`due`, `asked`, `kept` or null, checked in TypeScript as ALTER TABLE columns are). The
  festival is stored only for a movable one; a key the release does not know is 400 `festival_unknown` when sent, and
  one read from a later release's database gives no date (its host is asked) and stays as it is on any change that
  does not send another (review of 6.2b): neither refused nor dropped. The form sends the festival only once it is
  picked, so a page that does not know the stored one leaves it alone too.
- **The one function** stays `dateIn`: a movable one's date in a year is the date kept for that year, else its first
  date in its first year, else its festival's (`festivalDate`). `sourceIn` says where it came from, in the owner's order
  (`host`, `calendar` from 6.2c, `rule`, `table`), as `Celebration.dateSource` for its date next time, and the page
  reads "every year on Easter, its date worked out by Keepsake". Past the table's end, `nextDate` falls back to the last
  date the table gave (so the page shows that, and the host is asked 60 days before the same day a year on).
- **Fixing**: the morning batch keeps a festival's computed date as that year's (`celebration_date` with the source it
  had) once it is within 60 days or a draw exists for its year (`fixDates`), so a later release's table, or 6.2c's
  calendar, never moves a day the family is planning for. The host's own entry always wins. A date sent for a year that
  has none of its own, and that its festival gives that year already, is no date given (review of 6.2b): it stays the
  festival's, whichever page sent it (one a release behind sends back the date it shows). Any other date sent is
  `host`. The form also sends no date when it is the one shown, or the one a newly picked festival filled in (also when
  the celebration had no next date).
- **Another festival** (or none, or one) on a movable one: the dates the last one fixed that are still to come go (the
  host's, and those that came, stay). The day plans and the day moved for (`movedFor`) of the years whose date changes
  are cleared, as for any change of its days; a year whose date stays (its host's own, say) keeps them (review of
  6.2b: `changedDays` compares each year's date before and after, from its first year to next year's, plans being only
  ever for the next time). A drawn draw's day only moves later (409 `drawn_celebration_later_only`), through
  `datedAfter` as before.
- **Form**: under "Every year, the date moves", "Which festival" lists every festival in the reader's language and
  "Another: I give each year's date". While untouched, the name chooses it (`festivalFor`: the five languages; a date
  typed chooses between two that share a name, "Fête des mères" on the second Sunday of May being Switzerland's), and a
  festival chosen fills the date with its next one while the date is empty or was filled in. The hint says Keepsake
  works out its date, or knows the table's dates until a year. 6.2a's name guess stays for festivals not in the table
  (Eid, Carnival…), which come back "the date moves" with the host giving each date.
- **Existing celebrations**: the migration marks every yearly celebration there is, but birthdays, `due`; the first
  morning batch checks each once and, where its name says a festival and its date falls on that festival's date in its
  first year (also one still to come: next Easter, added ahead) or in one of the last ten years since, tells its host, the admins when it has none or its host is now a kid
  (`festival_offer`, "{celebration} looks like a festival whose date moves. Let it move?"), and marks it `asked`; the
  rest are never asked. One made from 6.2b on is never asked: its form chose. The celebration's page shows whoever may
  change it "This looks like Easter. Let the date move?" with "Let the date move" (a `PATCH` with recurrence movable
  and the festival: its first date stays its host's, the next ones are the festival's) and "Keep it on this date"
  (`DELETE /celebrations/{id}/festival-offer`, `kept`, not asked again). The offer and its notice stand only while the
  celebration still looks like that festival (renamed, it goes). Nothing is converted silently.
- **Not in 6.2b**: public calendars and their source line by country (6.2c); presets named from the same table (6.3).
  A festival that falls twice in one calendar year still keeps one date that year (6.2a's limit); none in the table
  does.

## As built in 6.2c

- **The calendars** are Google's public holiday calendars, one per country, read in English as ICS
  (`packages/contracts/src/holidays.ts`): `https://calendar.google.com/calendar/ical/en.<id>%23holiday%40group.v.calendar.google.com/public/basic.ics`,
  `<id>` the ISO code in lower case, or for 46 countries the older name Google still uses (`french`, `indian`, `usa`,
  `uk`, Israel's `jewish`…). Which countries have one, and under which name, was checked live on 2026-12-30 (each
  answered 200 with `text/calendar`; `en.<code>` answers 500 for the 46); the list is shipped, so an admin picks from
  countries that answer. Each holds about eleven years (five back, five ahead), 76 to 218 KB.
- **Config**: `KEEPSAKE_COUNTRY` (an ISO code, any case; one Google has no calendar for refuses to start; unset: none)
  and `KEEPSAKE_HOLIDAYS` (on by default, off with it or with `KEEPSAKE_EGRESS=off`). The manifest lists both and its own
  egress key, `calendar_egress: [calendar.google.com]`; HomersLab sets `KEEPSAKE_COUNTRY` from its `HOME_COUNTRY` in a
  homelab PR of its own.
- **Countries**: the server's first, then those the admins add in Family settings, "Public holidays" (setting
  `holiday_countries`, in their order, at most 10 besides the server's; `PATCH /household { holidayCountries }`, 400
  `holiday_countries`, 409 `holidays_off` while calendars are off; `Household.holidays { on, country, countries }`).
- **Migration `holidays` (0038)**: `holiday_feed(country, rank, fetched_at, tried_at)`, kept in step with the
  countries listed at every start and every change (`syncHolidayFeeds`): a country no longer listed, and every one with
  calendars or egress off, goes with its `holiday_date(country, festival, year, date)` rows, so no date is ever read from
  a calendar that is not on. `celebration_date.country`: whose calendar gave a date fixed from one. This is the
  ledger's "festival feed cache" (6.2a left it to this slice).
- **Asking** (`jobs/holidays.ts`): through the one egress client with a `calendar` want (`text/calendar`, its own
  limit of 1 MB, refused whole over it, as a picture is, since half a calendar drops the years after the cut; no
  redirect followed; the address's `%23` and `%40` sent as written). A job of its own, apart from the morning batch,
  looks every hour and asks each country whose last calendar is 30 days old (or never came), one after the other; a
  failed one is asked again 6 hours later. A good answer replaces that country's dates in one transaction; a body that
  is not one whole calendar (`BEGIN:VCALENDAR` to `END:VCALENDAR`), a refused request, or a calendar with no event at
  all for a country whose calendar gave dates before (taken for a passing fault, not for every date gone), leaves them.
- **Reading** (`holidayFestivals`, packages/contracts, beside the rules it compares with): an event about another day
  than a festival's own is none, whatever festival it names: an eve ("Chinese New Year's Eve"), a further day ("Second
  Day of Lunar New Year", "Hanukkah (Day 2)"), a day off or holiday in its stead ("Day off for Diwali/Deepavali",
  "Spring Festival Holiday"), an observed or substitute day, the day after; what a calendar adds that says nothing of
  the day ("(regional holiday)", "(tentative)") is read past. Each other event whose English name says a festival
  (`festivalsNamed`; "Whit Sunday" and "Pfingstsonntag" added for Pentecost) is the one whose own date it is ("Mother's
  Day" on the last Sunday of May is France's, "Easter Sunday" on Orthodox Easter that one; a name that says Orthodox is
  only Orthodox Easter's), else, for a festival of the shipped table, the likeliest whose own date is within 3 days
  (Diwali a day apart from the table's in some calendars; of two as near, the earlier), else, in a year the table does
  not hold, the one festival its name says when the calendar has that one date for it that year (so a calendar carries
  Diwali past 2031; two dates would be a guess, and none is kept). Hanukkah's table is the evening the first candle is
  lit, and Google's calendar for Israel counts "Hanukkah (Day 1)" to "(Day 8)" from the day after: only the first day's
  event counts for it, a day earlier, and a Hanukkah that names no day is none (checked against that calendar's eleven
  years, which all match hebcal's). A festival a rule gives (Easter and the days
  counted from it, the Mother's Days, Thanksgiving) is a calendar's only on the rule's own date: another date of that
  name is another country's observance (Romania's Mother's Day in early May, Greece's Orthodox Good Friday), not a
  disagreement, so for those the calendar confirms the rule and only the table's festivals can be moved by it. Events
  of other names, "Holika Dahana", someone's own day are not kept.
- **The one function**: `dateIn` takes a festival's date from the calendars before its rule or table
  (`Dated.holidays`, read once by `withYears` for every celebration it reads, kept by `datedAfter`); `sourceIn` says
  `calendar` and `calendarIn` whose (`Celebration.dateCountry`, the page reading "its date from the public holiday
  calendar (Singapore)": the country in brackets, as Intl names it in the reader's language, so no language needs an
  article or a case for it). The morning batch fixes a calendar's date as it fixes a computed one, with its country
  and when that calendar came, so a later calendar never moves a day within 60 days, drawn for or planned for, and the
  source line stays after calendars go off. A year is planned for once a day is asked or chosen for it (a day plan for
  that year, or the day it is moved to), however far ahead: day plans have no 60-day limit, and a date that moved under
  one would leave it behind. A year that came within 60 days, got a draw or got a day plan since the last morning batch
  is fixed as it stands before anything moves the calendars' dates (a calendar that comes, a country removed, two
  countries changing places, calendars off at a start: `fixDatesNow`), so nothing the family already plans for moves
  between two batches. Another festival drops a
  calendar date it fixed that is still to come, as a computed one. The host's own entry always wins.
- **Not in 6.2c**: festivals with no rule nor table, whose only source would be a calendar (Eid al-Fitr, Eid al-Adha:
  the calendars have them, a day apart between countries), are still given by their host: adding them is a new
  festival key with its names in five languages, for a later slice. A festival that falls twice in one calendar year
  still keeps one date that year (6.2a's limit). The form fills a festival's date from its rule or table when one is
  picked (the page knows no calendar); a celebration made, or made movable, on that date while it is still to come
  starts on the calendar's date when a calendar has another, and says so (`calendarInstead`); a draw made in the same
  form with its reveal day left at the default takes the day after the date the celebration started on. A date the host
  typed stays theirs. The server's country always comes before the admins' and cannot be moved down: where two
  calendars disagree on a table festival, the server's wins.

## Consequences

- Every new state (`declined`, `removed`, `offlist`) is a tombstone or a hidden row with an explicit branch in
  `canSee`, outside the 300-wish cap and positions (ADR 0021, slice 0.3c); property tests over every owner, kid and
  guest answer guard each.
- A claim nobody confirms stays on its giver's list until they answer: the price of never marking a gift given by
  guessing.
- Two outside services with no promise (rates, ADR 0016; calendars, here) sit behind switches with fallbacks.
