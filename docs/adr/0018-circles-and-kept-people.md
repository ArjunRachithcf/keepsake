# ADR 0018: Circles, kept people, and kids who act alone

Status: accepted, 2026-12-25 (decided by the user: circles, Model R, with the recommended answers on co-celebrants,
kids, people without an account and who adds a child). Built in slices 1.13, 4.1–4.9. Amends ADR 0006 (who invites)
and the spec's 2026-11-25 M2 line on kids and gifts; with 1.13, ADR 0007 (a parent corrects a kid's birthdate).
Leaves the spec's 2026-12-25 line on adding a child as it is.

## Context

Everyone in the household sees everyone: every list, age and celebration. A family spread over several homes and
countries wants named groups that decide who sees whom, without a matrix of switches that would
multiply every surprise test. Older relatives and small children have birthdays but no account. Kids want to remove,
edit and decline on their own; today a kid's removal deletes a gift someone already bought.

Three models were weighed: relationships (parent, aunt…: many edges, and "Relatives abroad" is no relation), free groups
with switches per group (any adult could widen who sees a third person; four switches multiply every test), and
admin-run named circles with homes (Model R). The user chose **Model R**.

## Decision: circles

- **Data**: `circle` (name, kind `home` or `kin`, `auto_join`; for a home also `place` and `parcel_note`) and
  `circle_member` (with a `steward` tick). Migration `circles` seeds one `kin` circle "Family" holding everyone, with
  `auto_join` on: on the day it ships, nothing changes.
- **One rule.** `sees(viewer, p)` is true when it is the same person, the viewer is an admin, they share a circle, or
  the viewer keeps `p`. Everything that shows a person goes through it (`household/circles.ts`): Family blocks, person
  pages, ages, celebrations on the Year, the calendar feed, who can be added to a celebration or a draw, suggesting,
  claiming, asking and reminders. Who sees that a guest link exists is narrower than `sees`: grown-ups only (the
  maker, admins, each listed kid's parents and grown-ups who share a circle with a listed person), never a listed
  person save a listed kid's listed parent, and never through keeping alone (ADR 0020). Who may make a guest link is
  narrower than `sees` too: the maker must share a circle with every listed person, so being an admin or a keeper is not
  enough (ADR 0020).
- **Two narrower grants beside it, which are not `sees`:**
  - **Co-celebrants.** People of one celebration that is not a birthday who share no circle see only that
    celebration's wishes of each other, on the celebration's page, from 60 days before its day to 7 days after: no
    age, no any-time wishes, no person page, no Family block. Without the window a yearly family-wide Christmas would
    undo circles all year. A host can only add people they already see.
  - **A promise never vanishes.** A viewer with a claim or a share on a wish keeps seeing that one wish.
- **Who edits**: admins; and a circle's stewards for its members ("Relatives abroad" can be one member's to keep). Under
  HomersLab a host (ADR 0020) places a newcomer only in circles that host stewards; any other circle waits for an
  admin. No per-circle fine tuning.
- **Homes.** A person is in at most one home (a membership in a circle of kind `home`, checked in code; no second
  column on `person`). "Lives in" comes from the home's place. The home's `parcel_note` ("where parcels go", free
  text, one per home) is shown to grown-ups who share a circle with a member of that home; never to kids, guests or
  anyone signed out; never seeded, logged, in a notice, a push, a feed or a guest answer. No customs line.
- **A person in no circle** sees themselves and the co-celebrant grant; admins and hosts are told to place them (a
  host only in circles they steward).
- **On screen**: the Family tab shows only people you see, with a chip row ("All · Household · Relatives abroad") when
  you are in two or more circles; Family settings › Circles; "In: Household, Cousins · Change" on a person page for
  admins.
- **Built safely**: 4.1a adds the module with no caller changed and a snapshot proving no answer changes; the leak
  sweep (two disjoint circles, every GET as a member of one finds no id or name of the other, two people sharing only
  a yearly celebration inside and outside its window) runs from then on. An architecture rule: no view entry takes a
  person id without `mustSee`.

## Decision: kept people and joining

- **A kept person** (`person.kept`, explicit) has no account: an older relative, a small child. They have a birthday
  (the year optional, slice 4.3), circles, a place on Family and the Year, and keepers (`manager` generalised to
  `keepsFor`), who manage their list. No notices, no birthday gate. `POST /people/kept` in both modes. A kept adult's
  keepers see who gives them what (decided 2026-12-25).
- **"The same person?"** When a new account's first request carries a name that matches a kept person, their keepers and
  the admins get a `same_person` notice, and the newcomer skips the birthday gate until it is answered. **Yes** joins
  the two rows in one transaction (`joinPeople`; the kept row keeps its birthday, parents, wishes and circles). **No**
  clears the mark. Admins can start a join by hand. A test enumerates every foreign key to `person` and fails if
  `joinPeople` misses one. A guest link's `asPersonId` plays no part (ADR 0020).
- **Adding a child** stays open to every grown-up, under "Manage", with the guardian confirmation (spec, 2026-12-25);
  the child joins the adder's home circle when there is one. Whether to narrow it is decided once circles are in use.
- **Who invites** (amends ADR 0006). Under HomersLab another adult, a member of the edge's hosts group, may invite and
  approve newcomers at the edge (ADR 0020); a host is not a Keepsake admin. Standalone is unchanged: admins invite, and
  a kid's parents make their kid's sign-in link.
- **Birth year optional, age shown by default** (4.3): a birthday is `YYYY-MM-DD` or `MM-DD`; `show_age` is on by
  default; with it off others get `MM-DD` and no "turns"; the person and their keepers always see the whole date. A
  kid may switch their own "show my age" (parents told). Built (slice 4.3): the birth year sits on the birthday
  celebration as before (`birth_year`, nullable since 0007), so no migration; `person.show_age` (0015) is a setting
  (`Settings.showAge`); the admins read the day alone like anyone who does not keep the person; the switch sits beside
  the birthday until "About you" (4.8) takes it. A birthday celebration's own `date` may be the birthdate (one set
  within a year of it) or a year typed by hand, so to anyone who does not read the year it is dated by the last time
  its day came, on or before their day (view.ts `hidesYear`, `firstDate`): that keeps the year out and is still a first
  date, which the web needs to find the birthday itself when it was celebrated earlier. A kid's own change to the
  switch is audited now (`show_age_kid_changed`), and parents are told of it with the other kid notices (4.6,
  `kid_did` pointing at that row).

## Decision: kids act alone, parents are told

Amends the spec's 2026-11-25 M2 line: kids still see no claims or shares and make no claims; what changes is what a
kid may do to their own list, and that a kid can record a gift of their own without claiming.

- **A kid's removal keeps the gift** (1.13, the first M1 slice to ship). It sets the wish's state to `removed`: the wish
  and its claims stay, and the wish is gone for the kid and non-givers at once, the same way whether or not it was
  claimed (a kid's answers are byte for byte the same either way). A removed wish with no claim or share is purged
  after 30 days; one with a claim or share is never purged while it has one, since `claim`, `share` and `thank_you`
  go with their wish (`ON DELETE CASCADE`), so it stays like any given gift. Keepers see
  "Removed by {kid}" with "Put it back"; givers with a claim get `claim_lost` at the morning batch.
- **What a kid may do, parents told** (4.6): remove a wish; edit a listed wish (it stays listed; the earlier text in
  `before_json`, parents can undo); decline a suggestion (state `declined`, parents can bring it back; the suggester's
  `suggestion_declined` goes with their morning batch, never at the next tick, ADR 0019); change the birthdate (a parent
  may correct it); pick their own time zone (display only: it never moves a reveal, ADR 0017); edit sizes, likes and
  "Please no" (a keeper may edit a signed-in kid's profile; at most one notice a day per kid, with Undo); thank; sign
  out (confirmed). One notice kind, `kid_did`, points at the audit row, at the next tick, to the kid's parents (admins
  when none); each parent's `kid_notices` switch is on by default.
- **What a kid sees of a suggestion**: its name and picture; never who suggested it, its price or note.
- **"I'm making or buying something for {name}"**: table `kid_gift`, free text, seen by the kid and the kid's parents
  other than the recipient. Not a claim: it never reaches a claim feed, a count or the recipient.

## As built in 1.13

- Migration `kid_removal` adds `wish.removed_at`, `wish.removed_by` (a person, `ON DELETE SET NULL`) and
  `wish.removed_from` (the state it was removed from: `listed` or `awaiting_parent`).
- `removeWish` (`wishes/wishes.ts`): a kid's removal of their own wish, listed or waiting for a parent, sets state
  `removed`, `removed_at`, `removed_by` and `removed_from`, and writes an audit row (`wish_kid_removed`, which 4.6a's
  `kid_did` points at); claims, group gift, shares and picture stay. A waiting wish is kept too, whether or not a gift is
  on it: a kid's new or dropped picture still sends a listed wish back to a parent (ADR 0013, kept on purpose), so a
  waiting wish may have been listed and claimed, and deleting waiting ones would get round "Put it back". At most the
  100 most recently removed with no gift on them are kept per person (the oldest go at once), so adding and removing in
  a loop leaves no more rows than the person page lists. Anyone else's removal deletes, as before (a parent removing
  the kid's wish included). (From 5.1b a listed wish someone has a gift on is kept for its givers instead, in nobody's
  "Removed by", and they are told by `claim_lost`: ADR 0019, "As built in 5.1b".)
- **A removed wish is never sent with the state `removed`.** Keepers read it in the person page's `removed`
  (`RemovedWish`: id, name, what it was for, who removed it, the day), present only when there is one and the viewer
  keeps the kid (`seesRemoved`: `keeps()`, never the kid). Anyone who sees it as a wish (below) gets it as it read
  before (`asBefore`: its state then), so `shownState` still refuses the tombstone and no shell needs to know a new
  state: this does not wait a release after 0.8.
- **A promise never vanishes: its givers keep seeing it.** (This replaces the interim "givers do not see it either"
  of the first draft: the Decision above holds as written.) Whoever has a gift on a wish removed from the list (their
  claim, their share, or the group gift they started; `giverSees`, and a guest with a claim on it, guests.ts
  `reachedWish`) keeps seeing that one wish wherever they saw it, as it read before, with `canEdit` and `canApprove`
  false. They can mark it bought or given, say when they give it (a chosen day settles as for any wish), change a share
  already in, release their claim or share (then it is gone for them too) and put their name on what its person
  already had; nobody can claim it anew, start a group gift on it or chip in for the first time (409 `listed_only`), and
  nobody changes it. Everyone without a gift on it, the kid included, reads it as no wish at all: every route answers as
  for a missing wish. A sealed viewer (a reset not yet confirmed) does not see it, as their own gifts read as anyone's.
  A wish removed while it waited for a parent stays hidden from its givers, as it was before the removal, until its
  person stops being a kid: their waiting wishes are listed then, so it counts as removed from the list and its givers
  see it again, to give or release it (`settleKidWishes`). A question answered with a removed wish names it only to
  whoever sees it, never to a sealed viewer (`view.ts wishName`). From 4.6a a giver
  is told it was removed, by `claim_lost` at the morning batch (below). A giver who also keeps the kid (a parent may give to their kid)
  sees it on the kid's page once, under "Removed by", not also as a wish on the list: that list and its count read the
  same whether or not they have a gift on it. The celebration's lists still show it to them as it read, to release.
- **Nothing new reaches the kid while it is removed.** For a removed wish `computeRevealed` counts only the gifts
  already latched as received (`revealed_on`) and latches none: a giver's chosen day still turns the claim given, but
  its person has it only once the wish is put back. So the kid's answers are the same, byte for byte, before the
  occasion and after it, whether or not anyone claimed it or gave more of it, a wish partly received before it was
  removed included (`test/kid-removal.test.ts`, over every reading route). What its person already had keeps its
  thank-you: the kid's and the parents' `thanks`, and the givers' `gave` and `thanked`, still list it as it read before,
  and the routes behind those entries answer to the same people (its picture; a giver's name on their gift). Put back,
  the claims settle and reveal as any other.
- **"Put it back"** is `POST /api/wishes/{id}/restore`, for whoever keeps the kid: back in the state it was removed
  from (a waiting wish waits for a parent's yes again, so a kid's new picture is still seen by a parent first), at the
  end of the list (`nextPosition`), with its claims as they were, and an audit row (`wish_put_back`); a wish for a
  celebration the kid has left comes back as any time; a full list is a 409 (`list_full`); anyone else gets the 404 of
  a missing wish.
- The morning batch purges removed wishes 30 days after `removed_at` when no claim and no group gift is on them; one
  with a gift on it stays while the gift does, and goes at the first batch after the last giver releases it (once those
  30 days are over).
- **A kid who becomes a grown-up** keeps their own removed wishes: nobody else keeps them now, so they see them under
  "Removed by you" on their own page ("About you", `/you`, since slice 4.8) and may put one back (listed: a grown-up's wish needs no yes); its givers still see
  it meanwhile. Nothing of a gift shows in a `RemovedWish`, but after 30 days only one with a gift on it is left, so
  they see and put back only those removed in the last 30 days (an older one is a 404, as for a missing wish); one kept
  for its gift stays for its givers. The 100-most-recent cut keeps and lists in one order, but past the 100 only one
  with a gift on it is kept, and putting one back would bring it up: so while they removed more than 100 of their own
  in the last 30 days (counted from the audit's `wish_kid_removed`, the same whatever anyone gave), they see none and
  put none back. One kept past the 100 for its gift has at least 100 removals after it, so while it is within the 30
  days more than 100 are; once they are not, it is past them too (`test/kid-removal.test.ts`, twin households).
- **What stays open of 3.2 C:** a kid's new or dropped picture on a listed wish still sends it back to a parent (ADR
  0013), and while it waits its givers do not see it, though their claim is kept and comes back with the parent's yes.
  Whether a kid's picture should keep a wish listed is a change to ADR 0013, left to its own decision.
- A kid's other edits of a listed wish keep it listed (the earlier text and the parents' notice come with 4.6b), and a
  kid's parents (the admins when none is set) may set the kid's birthdate whether or not the kid signed in
  (`maySetBirthday`). The web: the kid's page shows keepers a "Removed by {kid}" group with "Put it back".
- `RemovedWish.removedOn` is the household's day, as every other day in an answer until 3.5 splits `myDay` from
  `houseDay` (ADR 0017); that slice moves it with the rest.

## As built in 4.1a

- Migration `circles` adds `circle` (`kind` `home` or `kin`, CHECKed; `place` and `parcel_note` only on a home,
  CHECKed as `circle_home_only`; `auto_join`) and `circle_member` (`steward`; both foreign keys `ON DELETE CASCADE`, so
  removing a person or a circle removes the memberships and nothing else). It seeds one `kin` circle, id `family`, with
  `auto_join` on and everyone in it, nobody its steward. Its name is empty: read as "Family" in each reader's language
  (`words.ts`, as an unnamed person reads "Someone"), until an admin names it. It is dated as the household's first
  person, or in a new install the release's day, never the moment of migrating, so two copies of a database stay
  alike.
- `household/circles.ts` holds the rule and nothing calls it for an answer yet. `sees` and `seenBy` (the ids `sees` is
  true for, at once); `coCelebrant`, true for two people of one celebration that is neither a birthday nor merged into
  one, inside its window (`inCoCelebrantWindow`: from 60 days before the day it is celebrated on, moved this once or not,
  to 7 after; the household's day until 3.5); `homeOf`, `livesIn` and `parcelFor` (a grown-up who sees the person asked
  about and shares a circle with someone of their home; being an admin is not enough); and the changes, each audited (`circle_created`,
  `circle_changed`, `circle_removed`, `circle_members_set`): an admin makes, changes and removes circles and sets
  anyone's membership and the stewards; a steward sets the members of their circle among the people they see (anyone
  else is refused as someone not in the household, so nothing says they exist) and cannot change who stewards it.
  Someone not in a circle (and no admin) who tries is refused as for a circle that does not exist; one of its people
  who does not steward it, that only stewards may. Stewards are grown-ups: someone who becomes a kid stops being one. A person stays in one home whichever way they
  would join a second (members, a kin circle made a home, new people joining), and at most one home takes new people.
  The refusals have codes; the routes that send them, their catalogue keys, and the length limits on a circle's name,
  place and parcel note (in the contract, as for every other field) come with 4.1c. Every query goes through drizzle,
  never `db.$client`, so each works inside a transaction (`asDb(tx)`) too, where its callers will ask it.
- **New people join the circles that take them from 4.1a on**, where a person is added: an admin's or a parent's
  addition, the edge's first request (the plan's 4.1c "first sync"), and the setup link's first admin. Otherwise anyone
  added between this release and 4.1b would be in no circle, and 4.1b would hide them from everyone.
- **No answer changes**: `test/circles.contract.test.ts` runs the release before's household through `circles` and
  compares every answer to every seeded viewer with the snapshot, then empties the circles, splits them into two homes
  with a parcel note, and gives everyone a circle of their own: the same bytes each time, and the note in none.
- **The leak sweep** (`test/leak-sweep.ts`) builds two circles that share nobody, with something of each side in every
  place a person shows, and two people who share only a yearly celebration that is not a birthday. Every GET of the
  contract runs as each member of each circle but the admin, and as a guest of each, inside and outside that
  celebration's window: no id or name of the other side may appear, and a URL naming something of the other side must
  answer exactly as one naming nothing. Only the co-celebrants' page of their celebration, inside the window, may show
  each other and each other's wish for it. Counts and sums are caught too: each answer to a member or guest of the
  first circle (the tests' household, which holds most of the data) must be the answer in a twin household where the
  second circle never was (ids made at random aside), and the fixture has a draw and a group gift that people of both
  circles are in. Until 4.1b and 4.1c, what still leaks is listed in
  `test/leak-sweep.test.ts` by operation and by what leaks (a person, a wish, ... named; a path in the answer that
  differs from the twin's); each slice removes what it closes, and the test fails on a new leak, a new kind of leak in
  a listed operation, and a closed one still listed. The parcel note fails wherever it appears, listed or not.
- The tests' households (`test/helpers.ts`) insert people directly, so they are in no circle; 4.1b, the first slice to
  read circles, puts them in (below).
- **Open for later slices.** New people join every circle that takes them, whoever adds them, so two later slices must
  choose instead. 4.4 (a child joins the adder's home) did: a child added through `addPerson` goes in the adder's home
  first and not in another home that takes new people (see "As built in 4.4" below). Still open: 8.3 (a host chooses
  circles for an applicant at the edge) has to replace the joining at the edge's first request. Whether a
  group gift's givers and raised sum count a share by someone the viewer does not see was 4.1b's to settle (below).

## As built in 4.1b

- **The view layer reads circles.** For a viewer, the household is the people they see (`view.ts` `people()`, from
  `seenBy`): `ref()` names nobody else (a claim, an idea, a host, a plan's asker by someone unseen reads as no one), the
  household's list holds only them, and a kid's `managers` only the parents the viewer sees. Every entry that takes a
  person id looks it up with `mustSee` (person, person page, profile, settings, "Remind me", ordering, a passkey reset):
  someone unseen gets the 404 of someone who does not exist; `test/architecture.test.ts` holds every such entry to it.
  A question or an idea about someone unseen is a 404 too, its asker or author included, and its asker is not told it
  was answered. Asking, an idea or "Remind me" about someone unseen is refused before anything is written, with the
  404 of someone who does not exist (`data.ts` `about`).
- **Celebrations follow their people.** A viewer sees a celebration when they are an admin, its host, or see someone of
  its people (themselves included); one with nobody in it, when they see its host (anyone, when it has none). A
  birthday (one person's, or two made one) only when they see whose it is: hosting it is not enough, since its name
  and date say who and how old. Any other
  is a 404 of a missing celebration for its page, its draw and its calendar file, is left out of every list, names
  nothing in a notice, a link or a thank-you, and a list `for` it is refused as for one that does not exist. Inside one
  they see, its people, birthdays, plans (asked, waiting, answers) and draw (`total`, `opened`, its people) count only
  the people they see and the draw's guests; a birthday Keepsake names (two made one before circles parted them) names
  only them, and another birthday on the same day is offered to celebrate together only when they see whose it is.
  The end of a share link (`shareUntil`, on a person page and each link in `/api/links`) names and lists only the
  celebrations the caller sees: a birthday of someone in another circle that has the person among its people (data
  from before circles can hold one) is not among the soon ones, nor named as the celebration the link lasts a week
  after (`celebration` null). **Open for 7.2/7.7** (4.1c left it, below): its `day` is still the link's real end, a week after the person's next
  celebration whoever sees it, so when that is such a birthday the day tells that something of the person's falls a
  week before it; ending a link after the celebrations its maker sees instead would make a link's end depend on who
  made it. The calendar feed was 4.1c's (below).
- **`canSee` asks whose a wish is first**, then its state as before: someone who `sees` its person; whoever has a gift
  on it (a promise never vanishes: their claim, their share or the group gift they started, now for a listed wish of
  someone they do not see too, so a giver whose circles part from the person keeps the wish they promised, its picture
  and their gift on it); and a co-celebrant, given the household's day (`today`): a listed wish for a celebration that
  is not a birthday, which the viewer and its person are both people of, inside its window. Suggesting for someone
  unseen is refused as for someone not in the household (`addWish`); claiming and the rest go through `seeWish`, so
  they refuse an unseen wish as a missing one, but the wish a co-celebrant's page lists opens its picture and takes a
  claim (once claimed, the promise keeps it after the window). Who can be added to a celebration or draw: 4.1c, below.
- **The co-celebrant grant shows on the celebration's page only** (`celebrationPage`): inside the window, its people
  the viewer does not see are on it (`celebration.people`, and a list each), with their listed wishes for that
  celebration and nothing else of theirs (no any-time wish), as a name and whether a kid: `birthday` (no age),
  `signsIn`, `ownPhotos` and `managers` say nothing. Outside the window, or anywhere else (a person page, the Year, the
  Family block), they are not there. A one-off with people of two circles (the sweep's book swap) grants the same as a
  yearly one. They are on the page by the grant, not seen: its draw's `total` and `opened` still count only the people
  the viewer sees and its guests.
- **A draw grants nothing beside `sees`.** A giver who drew someone they do not see reads their receiver as someone
  who left the draw (`receiver` null): the two grants above are the only ones. A third (the giver told whom they drew
  by name) is the owner's to decide, and as first built it led to a person page and a question form that `mustSee`
  and `about` refuse. While everyone is in one circle this never happens. Who may be drawn together, so that no giver
  draws someone they do not see, was 4.1c's (below: people who see each other). After the reveal, `pairs` holds only the pairs
  between people the viewer counts (and one with someone who left, as before), so no pair names or counts anyone that
  `total` leaves out.
- **A celebration the caller does not see takes no write either.** Every change to a celebration, its days (asking,
  picking, dropping, answering, reminding), its draw (making, changing, drawing, opening, removing), a draw link for
  it, and joining two birthdays or splitting them (both of them) is refused before anything is written, with the 404 of
  a celebration that does not exist (`data.ts` `onCelebration`). It asks the same rule as the view layer
  (`celebrations/seen.ts` `seesCelebration`), so what no answer shows nobody can change; `test/architecture.test.ts`
  holds every such write to it.
- **What the view leaves out is never lost.** A celebration's and a draw's forms send their people (and a draw's
  exclusions) back whole, as they were shown: whom the caller does not see stays in them, and so does an exclusion with
  them in it (`circles.ts` `keepUnseen`), but only while everyone in it stays in the draw: taking out someone the caller
  sees takes out an exclusion of theirs the caller could not see too, as leaving the celebration does (`dropLeavers`).
  What is kept was still checked as the rest of the form, so a host could be refused over something the form never
  showed them ("Kids draw too" off with a kid they do not see; an exclusion they do not see counted towards the most a
  draw takes): 4.1c checks only what the form showed (below).
  A kid's parents are set by admins only, who see everyone. A shared birthday's form sends back the name it was shown,
  which names only the people of it the caller sees: that name, in any language, is still the one Keepsake gives it
  (`isGivenName` with the caller's seen set), so saving the form neither stores it as a name of its own nor shows its
  person's name to the other.
- **A kid's `managers` lists only the parents the viewer sees**, so it is empty for a viewer who sees the kid and none
  of their parents. Web `decidersOf` reads an empty list as "no parent set, the admins decide": once circles are shaped
  (4.2) that would tell such a viewer something wrong, so 4.2's wording must not say who decides when `managers` is
  empty and the viewer is no admin. Latent until then: with everyone in one circle a viewer sees every parent.
- **A group gift's givers** (settled here, as 4.1a left it): `givers` lists only the givers the viewer sees (and someone
  who left, a share with no giver, as before); `enough` still counts every share, so nobody gives twice, and says no
  sum. A guest reads the givers the list's person sees (the guest gives to them). A claim by someone unseen stays in
  `claimed` and `left` (nobody buys twice) and in `claims`, naming nobody, as a claim hidden by a live draw does.
- **Kept as before, on purpose:** the notice that someone became an admin names them to everyone, seen or not: an admin
  sees everyone, so everyone may know who does (Gate re-attack 2, C1). The other notices name only the people the
  viewer sees: a passkey reset of someone unseen (a draw mate in another circle) is not told to them.
- **No answer changes while everyone is in one circle**: `test/circles.contract.test.ts` still compares every answer
  after the migration with the release before's, byte for byte; for other shapes (nobody in any circle, two homes, each
  alone) each viewer's household is exactly `seenBy`, everyone else a 404, and the parcel note in no answer. The tests'
  households join the circle holding everyone as their people are inserted (`test/helpers.ts` `joinsCircles`, a
  temporary trigger on the test connection only, as `joinAutoCircles` has new people join).
- **The leak sweep** allows what the rules grant, read from the household: on a celebration's page inside its window,
  its co-celebrants and their wishes for it; and a wish of the other side the viewer has a gift on (Uma's share of Sam's
  pan, its picture). What still leaked was the calendar feed (`readCalendar`), closed by 4.1c.

## As built in 4.1c

- **Who joins a celebration.** A host adds only people they see (`celebrations.ts` `checkPeople`): someone unseen is
  refused as someone not in the household (400 `people_not_in_household`), on making and on changing it; whoever is in
  it already stays, seen or not (`keepUnseen`, 4.1b).
- **Who is drawn together: people who see each other**, both ways. This is not the plan's: the plan recommends only
  that a host adds people they already see (its open question 1). It is the first of the two ways 4.1b left
  open (above: a draw's people all see each other, or a narrow, documented grant), chosen here as the default because
  it grants nothing beside `sees`, and it stands until the owner decides. A giver reads whom they drew, and after the
  reveal both read the pair, so each must see the other; an admin sees everyone, but a giver who shares no circle with
  the admin does not see them. **For the owner, before 4.2 lets circles be split:** with this default a family-wide
  draw across two circles is refused on the form (400 `draw_people_apart`), on making it or adding to it, and a draw
  made while everyone shared a circle is drawn as one draw per circle (each pair kept within a circle, `apart` below),
  or refused (409) when a side is too small to draw on its own (or so small that each would know whom the others
  drew). The alternative the owner may choose instead is the narrow grant: a giver reads the name of whom they drew
  (nothing else of theirs: no person page, no list, no question form), so a draw may hold people of several circles.
  Choosing it changes this ADR, `checked` and `apart`, and the receiver a giver reads (`receiver` null for someone
  unseen, 4.1b above). The draw's form (`draws.ts` `checked`) takes as new people only people the host sees (anyone
  else: `draw_people_in_celebration`, as for someone not in the celebration) and refuses one who does not see, and is
  not seen by, someone else in it the host sees (400 `draw_people_apart`, naming nobody). People the host does not
  see, and people whose circles part them after they joined, are kept apart when the names are drawn (`apart`): each
  such pair is an exclusion the drawing obeys but nothing stores or shows. A draw those pairs make impossible (or
  guessable) while the host's own rules allow it is refused with `draw_people_apart` (409), never with a rule of the
  host's that would not explain it. While everyone is in one circle there are no such pairs. What this still tells a
  host: on the form, that the person they add shares no circle with someone of the draw they see (the 400; adding and
  taking out people one by one, a host can find which two of the people they see share no circle, a fact about people
  they see); when drawing, that some people of the draw do not see each other, never who, nor how many (the 409).
- **The form is checked as it was shown** (4.1b's open point). A kid of the draw the host does not see stays when "Kids
  draw too" goes off, on the form and when drawing (as someone who became a kid after the draw stays), and the most
  exclusions a draw takes (200) counts those the host sees; the ones kept unseen were counted when they were made, and a
  draw's 100 people bound them.
- **The calendar feed** (`calendar.ts` `feedEvents`) shows only celebrations its reader sees (`seesCelebration`):
  no birthday of someone in another circle, even one the reader is among the people of (data from before circles), each
  named as the reader reads it (a birthday Keepsake names, only the people of it they see), in the feed and in one
  celebration's file. The leak sweep's list of what leaks is empty.
- **A birthday's day** (`days.ts` `concerned`): asked of, waited on, told and reminded only to whoever in the household
  sees it, so nobody of another circle is pushed when its day is asked, chosen or reminded (review of 4.1c, 1); an ask
  to celebrate two birthdays together pushes only whoever sees whose each birthday of the asking one is, as only they
  are shown it (view.ts `seenTogether`).
- **Reminders** (`jobs/morning.ts`): a celebration reminds only whoever sees it, and a "Remind me" fires only while its
  owner still sees whom it is about (and the celebration); one whose person their circles parted from them waits, and
  counts for nothing in `nextReminder`, until they meet again.
- **Names.** A new member's or a renamed one's name is compared only with the people the caller sees
  (`checkMemberName`), so the refusal never tells of someone in another circle. A draw guest named by its host is
  compared with the people the host sees, for the same reason; a guest naming themselves is still compared with
  everyone (a guest sees nobody's list). So a draw guest may bear the name of someone the host does not see; they are
  marked a guest wherever they appear.
- **The import** gives a reservation to its "Bought by" buyer only when the buyer sees the wish's person; otherwise
  it is nobody's imported reservation (`buyer_unknown`), so a sheet cannot widen what anyone sees (a promise never
  vanishes). Admins import, and they see everyone, so mapping names is unchanged.
- **Share links and a child's parents.** A share link to someone the maker does not see is refused as someone not in
  the household (404, `data.ts` `links.share`, before 7.7's shared-circle rule); only circles decide it, so a caller
  whose draws are sealed after a reset still makes one for an unrevealed draw-mate, as before (a link is no write on
  the draw; review of 4.1c, 3); the other parents named when adding a child
  must be people the adder sees (400 `manager_not_in_household`).
- **The first sync** (new people joining the circles that take them) was built in 4.1a; the architecture rule that no
  view entry takes a person id without `mustSee`, in 4.1b.
- **The API.** `GET /api/circles` (the circles the caller reads: every one for an admin, else the ones they are in, with
  their people and stewards), `POST /api/circles`, `PATCH` and `DELETE /api/circles/{id}` (admins), `PUT
  /api/circles/{id}/members` (an admin, or a circle's stewards among the people they see; it answers the circles as the
  caller reads them afterwards, the same answer as `GET`, so the screen redraws from it; a steward keeps the stewards as
  they are, themselves included, so only an admin takes a steward out or makes one). Names and places are plain text up to 60
  characters, a parcel note up to 300; the refusals have catalogue keys in English and French. The unnamed circle the
  migration made stays unnamed when its form sends back "Family" in any language. `Household.circles`, and
  `Household.parcels`: each home's note, its place and the people of it the caller sees, for a grown-up who shares a
  circle with someone of it (being an admin is not enough; never a kid), the only answer that carries a note. Its
  `circle` is the home's id, which need not be among `Household.circles`: a grown-up who shares a kin circle with
  someone of the home, and is not in it, reads where its parcels go but not the home, so a screen names a parcel by its
  `place` and `people`, never by looking the id up.
  `Person.circles` (their circles the caller reads) and `Person.livesIn` (their home's place); a co-celebrant on a
  celebration's page has neither. No circle answer carries a parcel note.
- **Answers.** With everyone in the one circle, every answer of the release before is the same but for the fields
  added (`test/answers.ts` `sinceSnapshot`); in the sweep's household the note is in the household's answer to the
  grown-ups of its home and nowhere else (`test/leak-sweep.test.ts`, `test/circles.contract.test.ts`).
- **Still open.** A share link's end day (4.1b, above) is 7.2's and 7.7's, which rework a link's end and who makes it.

## As built in 4.2

- **Family settings › Circles** (`apps/web/src/circles.tsx`): a row per circle (its name over "Home · Reykjavík · 3
  people · New people join · Kept by Mia"), opening a sheet with its name, a home or another circle, a home's place and
  "Where parcels go", "New people join this circle", a tick per person and, for admins, a tick per grown-up who keeps
  it; "Remove this circle" asks first, and for a home says its place and "Where parcels go" go with it. The sheet sends
  only what changed: a circle made kin is changed before its people are set, any other change after, so whoever lives
  in another home can be taken out in the same save. A save is whole or nothing: the sheet first checks that a home
  takes nobody who lives in another (it names them, and sends nothing); a new circle whose people are then refused is
  removed again, so Save once more makes one circle; a circle made a home whose change is refused after its people were
  set gets its people back. A home switched to another kind says, before it is saved, that its place and note go. A
  steward who is no admin cannot untick a steward (themselves included): the server refuses that, so their ticks are
  fixed and the hint says an admin changes who keeps it. Below the rows, the people in no circle ("In no circle: Uma.
  Until you place them, they see only themselves.", "… and the kids they look after" when one of them keeps a kid), and
  on each such person's row too. An admin is never listed: they see everyone.
- **A note the admin may not read.** The circle answer never carries a note and `Household.parcels` holds it only for a
  grown-up who shares a circle with someone of the home (4.1c), so an admin who does not reads none in the sheet. The
  sheet then says so, and sends a note only when one is typed: left empty, the note stays as it is. No answer was
  widened for it.
- **The first-run home**: while there is no home, Circles offers "Make a home for the people who live with you?", which
  opens the sheet filled in: a home, named with the catalogue's word for one, at the household's place name, with the
  admin and the kids they are a parent of. "Not now" puts it off for that admin on that device (`localStorage`, one key
  per person). The home is stored under the word the admin saw ("Home", "Foyer"), as any name they type: only the
  circle the migration made is unnamed and read in each reader's language. Making it changes
  nobody's view while everyone is still in the circle the migration made.
- **Family**: in two or more circles, a chip row "All · Household · Relatives abroad" shows one circle's people at a
  time (each block keeps its colour, the next of those shown is the biggest). Someone in no circle reads "You're in no
  circle yet, so you see only yourself here." (or "… only yourself and the kids you look after here." when they keep
  one, whom they still see) instead of "Nobody else is here yet." A steward who is no admin finds "Who
  is in “Relatives abroad”" under "Manage", opening the same sheet with only the people ticks; admins shape circles in
  Family settings.
- **A person's page**: admins read "In: Household and Relatives abroad" with Change (a tick per circle, each saved at
  once, its stewards kept), or "In no circle yet". A grown-up the server sends the note to reads "Where parcels go" (the
  home's place, the note as typed, Copy) on the page of each person of that home, beside "Remind me" until 4.9 gathers
  "More for givers"; never on their own page and never as a kid (the page also refuses one sent by mistake). The claim
  sheet's "I post it" is 5.3's: it has no `how` yet, so the note is not shown there.
- **Who decides for a kid, unnamed** (4.1b's open point): `decidersOf(kid, people, viewer)` names nobody to a reader who
  is no admin when the kid's `managers` is empty, since the kid's parents may be in a circle the reader is not in (and
  the admins too). The sentences that name no one are used ("a grown-up who looks after Ada's list", "Waiting for a
  grown-up"), the Parents group is not shown, and Ask is still offered, as someone may answer. To an admin an empty list
  still means the admins decide. This also changes a household with no admin, where a reader who is no admin used to
  read that nobody keeps the kid's list and was offered no Ask: they can no longer tell that case from parents in
  another circle.
- **Tests**: `apps/web/test/circles.test.ts` (the screens, the plan's e2e on them: a relative abroad sees four blocks
  and the note, a kid does not) and `apps/server/test/parcel-note.test.ts` (a property test: for circles drawn at
  random, each grown-up's household holds exactly the notes of the homes they share a circle with someone of, and no
  other answer to anyone, kids, a guest and the signed-out included, holds one).

## As built in 4.4

- **A child lives where whoever adds them lives.** `POST /children` places the child in the adder's home when they have
  one (`addPerson(db, input, home)`), before the circles that take new people are joined, so a home that takes new
  people does not take them too (the one-home rule; 4.1a's open point for 4.4). With no home of the adder, the child
  joins what takes new people as anyone new does, a home included. All of it is one transaction with the child, so a
  refused child leaves no membership. Who may add a child is unchanged (every grown-up, with the guardian
  confirmation; open question 9 was answered as recommended).
- **"Add someone"** (`apps/web/src/someone.tsx`): one chooser under "Manage" on Family, under the plus on Family (the
  plus asks a grown-up "a wish, a celebration or someone?" there; a kid's plus stays a wish) and on Family settings,
  where it replaces the inline add form and "Add a child" (the edge's "Invite someone" keeps its row). It offers a
  child (the add-child form as before) and a grown-up who signs in: standalone, for an admin, a name (an admin too if
  ticked) and then the one-time sign-in link, shown in the sheet; under HomersLab, for an admin, the edge's invitation
  in a new tab, in the admin's language. Where the reader cannot add a grown-up the choice is shown without a press
  and says why and whom to ask: standalone "Only admins add grown-ups. Ask Anne.", under HomersLab "Grown-ups join the
  family with Hearth, invited by an admin." (or, to an admin with no invitation address, that they appear once they sign in).
  Someone without an account is not offered yet: it needs kept people (4.5), which adds it to the same chooser.
- **Parents** (Family answer 4): shown to everyone who sees the kid, naming only the parents they see (`managers` stays
  filtered, 4.1b); with none seen the group is hidden to a reader who is not an admin. Changed by admins only, now on the
  kid's page too: an admin's Change or Choose opens a sheet with a tick per grown-up, the same ticks, questions and
  notice as under the kid's row in Family settings (`apps/web/src/parents.tsx`). The row names the kid when none is
  chosen ("No parents chosen for Ada yet"), with the footnote that the admins keep the list until then. No server
  change: `PUT /people/{id}/managers` stays admins only.
- **"What {name} sees"**, on a person's page for an admin, never their own: whom they see (everyone, for an admin;
  otherwise the people they share a circle with and the kids they keep, by name, from the household an admin reads,
  which holds every circle whole), where they live, and the language, time zone and currency they read Keepsake in
  (the family's when unset), as `Person` already sends them to admins. In words, not a live view as them; the footnote
  names the co-celebrant grant, which it does not count. Family settings rows say "lives in {place}" from the home's
  place. No answer was widened.
- **Tests**: `apps/server/test/children.test.ts` (the child's circles: the adder's home, what takes new people but a
  second home, nothing left by a refusal) and `apps/web/test/add-someone.test.ts` (the chooser in both modes and for
  each reader, the plus, the grown-up's form and link, Family settings, "lives in", "What {name} sees"), with the
  parents' sheet in `apps/web/test/person-page.test.ts`.

## As built in 4.5

- **Data** (migration `kept_people`): `person.kept`, and `person.join_candidate_of` (the kept person a new account
  may be; `ON DELETE SET NULL`, so removing the kept person only clears the question). The kids who could not sign in
  (no edge id, no passkey, never seen: the children a parent added) are backfilled as kept, nobody else; a child added
  since is kept from the start. A kept person who enrols with a sign-in link (standalone: an admin, or a kid's parent,
  makes one as for anyone without a passkey) stops being kept, and a grown-up who does keeps no keepers from then on. `manager` is generalised without a rebuild: its rows are a kid's
  parents or a kept person's keepers, the column keeps its name `kid_id`. `keepsFor` (people.ts) is the one rule: the
  keepers as set, or the admins while none is set, never the person, never a kid, and nobody keeps a grown-up who has
  an account. `keeps`, and so `sees`, reads it; so do the places where a kid's parent acts for the kid and a keeper now
  acts for whom they keep: a keeper's wish is listed at once, they set the birthday (and host it), answer questions
  (`keeper_knows` refuses their asking), answer which day suits, read and write the thank-yous (a kept adult's keepers
  see who gives them what), and get `say_thanks`. What stays a kid's parent's alone (`managesKid`): saying yes to a
  kid's waiting wish, a kid's own photos, and a kid's sign-out. Keepers sign in: someone kept keeps nobody (400
  `keeper_kept`) and is never an admin (409 `kept_not_admin`).
- **`POST /people/kept`** `{ name, birthday, keeperIds, circleIds, confirmName }`, any grown-up, in both modes: always
  a grown-up (a kept child is `POST /children`), kept by whoever adds them and the keepers named (people the adder
  sees), with a birthday (the year optional; required, as a child's is, since a kept person is mostly there for it), in
  the circles named (an admin any; anyone else circles they steward, as "Who edits" says: one they are not in reads as
  one that does not exist, 404, and one they are in but do not steward is 403 `circle_admins_stewards`) and the
  circles that take new people, one home at most; audited (`person_created`), the other keepers told (`parent_made`,
  which the news reads as "made you a keeper of" for a kept grown-up). Under HomersLab an admin may rename and remove someone kept there, as a kid
  added there (`keptHere`).
- **No notices**: `tell` drops anyone kept, whatever told them; their keepers get what concerns them where a kid's
  parents would (`say_thanks`, questions, days).
- **"The same person?"** On a new account's first request (under HomersLab when the edge first brings them;
  standalone their session's first request, `last_seen_at` still empty), a name that matches a kept person who was
  here before them (`nameSkeleton` equal, or a kept person known by one word that is the account's first word: "Ada"
  and "Ada Lovelace"; the same name before a first name, then the one kept longest) marks the account and leaves a
  pending `same_person` for the next tick, told to the kept person's keepers and the admins. It is shown while the
  account still waits and the reader still answers it; the account is named as it signed up, even to a keeper who
  shares no circle with it, since they cannot answer otherwise (a narrow grant beside `sees`, like the co-celebrants').
  The account reads only `joining` on its own `Person`, and the birthday gate waits. The kept person's page lists the
  accounts waiting (`PersonPage.samePerson`) for whoever answers.
- **While it waits, the account is the kept person for the surprise** (review of 4.5): an older relative who gets an
  account later is exactly whom the question is for, so until the yes or the no the account reads no gifts on the kept
  person's wishes and no ideas for them (`seesGifts` and `seesIdeas` go through `asThePerson`, people.ts), and is
  refused a claim, a share, a group gift (`own_wish_give`) and an idea (`ideas_for_others`) there as the person would
  be, decided from the wish and the caller alone; it makes no share link to their list, manages none and opens none as
  a guest (`sharesFor`, `managesLink`, `mayOpenAsGuest`). The mark
  only ever names someone still kept: a yes clears every mark naming the kept person (other accounts that matched meet
  the birthday gate next), and so does the kept person enrolling with a sign-in link. That enrolment counts as their
  first visit (`last_seen_at` set), so they are never asked about themselves: they were never a new account.
- **Yes** (`POST /people/{id}/join { accountId }`): an admin, by hand too, with any account; one of the keepers only
  for the account asked about; nobody for their own account (409 `join_yourself`). `joinPeople` (household/kept.ts),
  one transaction: the kept row stays, with its birthday (the account's own goes, its wishes for it moving to the kept
  one's), parents while a kid, wishes (the account's join after them), profile and circles (the account's join them, but
  a second home); it takes the account's name, role, edge id, passkeys and sessions (a standalone newcomer stays signed
  in, as the kept person), and its language, zone, currency and display name where it chose one; the age stays hidden
  when either side hid it (`show_age` the lower of the two, review of 4.5: the kept row's birth year never shows an age
  the account chose to hide); a circle both were in keeps a steward's tick when either had it. The account's notices
  move with fresh ids (`noticeId` of the kept person), so the same news told again later is not listed twice. A rule
  for every column that names a person (`JOIN_RULES`;
  `test/kept.test.ts` reads every foreign key to `person` from the database and fails on one it lacks), the text
  columns that name one by id without a key too (`audit`, `notice` and `pending_notice` subjects), and the JSON lists of
  ids in `JOIN_JSON`: a draw's veil (`draw_veil.people_json`), so the gifts its people made each other stay unnamed
  after the join, and whom a notice still to be made tells (`pending_notice.people`). What the account asked, thought or set a reminder about for the kept person would be
  about themselves: it goes, and a share link of theirs to the kept person's list is stopped; a suggestion of theirs
  for the kept person's list is their own wish now, listed (a kid's waits for a parent). Refused while the
  account has a gift on the kept person's wishes (`join_own_gift`) or both are in one draw (`join_same_draw`): those
  would give to themselves or draw twice for one person, and either is undone by hand first. Audited
  (`people_joined`, subject the kept person). Not in the plan: these two refusals, and the account's name winning
  (under HomersLab the edge's next request would rename them anyway). Yes answers 204 with nothing: a keeper of a
  grown-up keeps them no longer once they have an account, and may not see them any more; the web reloads and goes
  back to Family when the page is no longer theirs to read.
- **No** (`DELETE /people/{id}/join/{accountId}`): an admin or a keeper clears the mark; audited (`not_same_person`).
  The account is asked about once only: it has had its first request.
- **The web**: "Add someone" offers "Someone without an account" (name, birthday, other keepers among the grown-ups
  with an account, and circles that do not take new people that the reader may place them in: an admin's any, anyone
  else's those they steward); a kept grown-up's page
  has "Kept by" (an admin changes the keepers there) and, for their keepers and the admins, "The same person?" with
  Yes (asked once more: it cannot be undone) and No, and for an admin "Join {name} with someone who has an account";
  the news reads "{account} joined with a name like {name}'s: are they the same person?" and leads to that page;
  Family settings rows say "no account · Kept by …". Wherever a kid's parents are named as the ones who decide (the
  line above a suggestion and its toast, the Questions group and the ask sheet, "What {name} sees"), a kept grown-up
  names their keepers (the admins while none is set), never the person.
- **Tests**: `apps/server/test/kept.test.ts` (adding, keepers, no notices, enrolment, the ask in both modes, yes with
  an empty new row, with a wish already made and with two birthdays, one block left, no, who may answer, the two
  refusals, the account as the kept person while it waits, HomersLab's rename and removal, every foreign key), the `kept_people` migration in
  `migrations.contract.test.ts`, and `apps/web/test/kept-people.test.ts`.

## As built in 4.6a

- **`kid_did`** (`notices/kid-did.ts`): one notice kind whose subject is the audit row of what a kid did; `Notice.did`
  says what (`removed` in 4.6a; 4.6b adds the rest by their audit action, `KID_DID`, and a shell shows nothing for a
  `did` it does not know, as for a kind, slice 0.8). A kid's removal hands it to the queue in the removal's own
  transaction; at the next tick it tells the kid's parents (the admins when none is set: `managesKid`), each only while
  their own `kid_notices` is on (on by default; `PATCH /me/settings { kidNotices }`, no switch on screen until "About
  you", 4.8), and only while that removal still stands (one put back before the tick lights no phone). Anyone else's
  removal deletes, as before, and tells nobody.
- **A kid cannot crowd a parent's notices** (review, finding 1): a kid can remove as often as they add, so a parent is
  told at most `KID_DID_PER_DAY` (10) things one kid did on one day; the rest are on the kid's page, under "Removed by".
  `GET /notices` cuts at `MAX_LISTED` (100) only after dropping the notices that point at nothing (a purged removal's,
  among others), so they never push a parent's other news, a new admin or a reset among it, out of the list. The notice names the kid (`person`) and the wish
  (`wish`), and is shown while that removal stands and the reader lists the wish
  under "Removed by" (`removedFor`): put back by another keeper, removed again (the new removal has its own notice) or
  purged, it points at nothing and is dropped. On My wishes, while it is new, it has **Put it back** (the same
  `POST /wishes/{id}/restore` as the kid's page) and **Fine**, which only marks it seen: the wish stays under "Removed
  by" for its 30 days, so a parent can still change their mind. Read, it leads to the kid's page.
- **The tombstone** is 1.13's, unchanged: 30 days for a wish with no gift on it, kept while a gift is.
- **`claim_lost`** is a batch kind (`BATCH_KINDS`): its pending row is written with every kid's removal, the same work
  whether or not anyone gives it, and turned into notices only at the morning batch, never at the next tick: a giver's
  phone lighting up half a minute after the kid's tap would show the kid, who watches, that someone had a gift on it.
  Who it tells is found then (`claimLostTold`): whoever has a gift on the wish at that moment (a claim, a share, or the
  group gift they started; guests have no notices), while the same removal stands, and only for a wish removed from the
  list (one removed while it waited was seen by no giver). So a wish put back before the morning tells no giver at all,
  and a giver who released it meanwhile is not told. A parent whom the same removal's `kid_did` tells is not told again
  by `claim_lost` (they hear of it once, with "Put it back"); one whose `kid_notices` is off is told as a giver. Who
  that was is read from the `kid_did` notices the tick made, not worked out again at the batch (review, finding 2): a
  parent whose switch changed in between, or a giver made a parent in between, still hears exactly once; only while
  that `kid_did` still waits for its tick (a removal just before the batch) is it worked out as the tick will. The
  notice names the kid and the wish and leads to the kid's page, where the giver still sees it as it read before, to
  give it anyway or release it; once they no longer see it as a wish (released, put back, sealed), it is dropped.
  A wish removed while it waited for a parent tells no giver, then or later: when its person stops being a kid and its
  givers see it again (`settleKidWishes`), no `claim_lost` is sent; they had not been told when it went back to wait
  either, and it shows again among their gifts, as removed, to give or release (review, finding 7).
- **On My wishes** "Put it back" waits for its answer before another tap counts, "Fine" marks the notice seen at once
  without asking for the list again (an answer read before the mark would bring the row back as new), and once a row
  is done with the focus goes to it if it is still there (as a link), else to the next row, the one before, or
  "Earlier news" (review, findings 3, 4 and 6).
- **Nothing of a gift reaches the kid or the parents**: the parents' `kid_did`, their pushes, and every answer of the
  kid read the same whether or not anyone had a gift on the wish (`test/kid-did.test.ts`, twin households), on top of
  1.13's byte-identical test.
- **Left for 4.6b**: the other things a kid does alone (an edit with `before_json`, a decline, the birthdate, the
  profile, thanking, signing out, and `show_age_kid_changed`, whose audit row 4.3 already writes) become further `did`
  values of the same kind.

## As built in 4.6b

- **More `did` values of the same `kid_did`**, each by its audit action (`KID_DID`): `edited` (`wish_kid_edited`),
  `declined` (`wish_said_no` by the wish's own person), `birthday` (`birthday_kid_changed`), `profile`
  (`profile_kid_changed`), `show_age` (`show_age_kid_changed`, which 4.3 already wrote), `thanked` (`kid_thanked`,
  subject the thank-you) and `signed_out` (`kid_signed_out`). Each is handed to the queue in the act's own transaction
  and goes at the next tick to the kid's parents (the admins when none is set) whose `kid_notices` is on, within the
  same cap of 10 things one kid did a day per parent. A grown-up's, or a parent's, same act tells nobody.
- **Told and listed only while it stands** (`stands`, at the tick and when read): a change not undone and not
  overtaken; a no not taken back; the latest change of the birthday or of the age switch (an older one is dropped); a
  thank-you still there; a sign-out always. A notice about a wish names it as the reader sees it, and is listed only
  while the reader may still act on it: a no while they list it under "Said no" (`seesDeclined`), anything else while
  they keep the kid (`managesKid`).
- **A change to a listed wish** keeps it listed (1.13) and keeps what it read before (`wish.before_json`, migration
  0026 `kid_acts`: `{ audit, day, was, now }`, never sent; `notices/before.ts`). `was` is what the parents last
  accepted: it goes back to before the kid's first change not yet undone, across days, so a parent who missed Monday's
  rename still gets it back from Tuesday's notice (4.6b review, finding 1). One run a household day: the first change
  of the day starts it, with the audit row the notice points at (an earlier day's notice is overtaken and goes); the
  kid's further changes that day keep it, so a parent is told at most once a day per wish. `now` is what the kid left:
  anything else that writes a wish (an admin relabelling a price, a birthday moving its wishes, a celebration settled)
  leaves `before_json` alone, Undo puts back only the parts (a price with its currency, a celebration with "was for")
  that still read as the kid left them, and a part someone else wrote since counts as accepted at the kid's next change
  (4.6b review, finding 2). A notice stands only while some part of the kid's change is left. A keeper's own edit
  clears it, so an undo never overwrites anyone else's change. A kid's change to a waiting wish tells nobody (a parent
  sees it before anyone else anyway), and neither does one that changes nothing or changes it back to what the parents
  accepted; a run started that day then stays as a marker standing for nothing (`keptAfter`), so a kid changing a wish
  back and forth leaves one audit row a day and never more than one queued notice (bounded, as finding 4 asks); when
  the change stands again after its tick dropped the notice, the run is queued again (`toTell`). A save that changes
  nothing, a keeper's too, leaves `before_json` as it is, and "was for" goes only when the wish is moved. A yes to a
  wish clears it: a kid's change kept while a new picture sent the wish back to waiting was then decided on as it reads,
  so its notice does not come back once the wish is listed again (4.6b final review). The notice gives the earlier name
  (`Notice.was`) when Undo would bring it back.
- **A change to the profile** (sizes, likes, "Please no") works the same way, with `profile.before_json`: at most one
  notice a day per kid, with Undo of every change not yet undone, each part with its date, cleared by a keeper's change.
  A part the kid changes back to what the parents accepted takes that date back too, so a change and its revert tell
  nobody. A kid's parents could already edit a signed-in kid's
  profile (`keeps`); that is unchanged and now said in `setProfile`.
- **Undo** is `POST /notices/{id}/undo`, keyed by the notice (so a page left open never undoes a newer change than the
  one it shows): the caller's own `kid_did` notice only (else 404), while the change stands and the caller still keeps
  the kid (else 409 `undo_gone`). It restores the fields (a celebration the kid has left since comes back as any time)
  or the profile parts with their dates, clears `before_json`, marks the notice seen and is audited
  (`wish_change_undone`, `profile_change_undone`).
- **A no** keeps 5.1a's row; the parents' "Bring back" on the notice is 5.1a's `POST /wishes/{id}/restore`.
- **The birthday**: a kid's change of a birthday that was set tells the parents (who correct it on the kid's page, as
  since 1.13); setting it the first time, or the same day again, tells nobody. Nothing more to undo: the notice leads
  to the page where it is corrected.
- **The age switch** is told as "changed whether others see their age", not as where it stands: a parent's later change
  of it is not audited, so where the kid left it cannot be told afterwards. Only the latest change is listed.
- **A thank-you** by the kid tells the same parents at the next tick whoever gave (`test/kid-did-b.test.ts`, twin
  households); the givers' `thanked` stays a batch kind. A parent's thank-you written for the kid tells nobody.
- **Signing out**: the page asks the kid first (1.12), now says that their parents are told, and on a yes calls
  `POST /me/signing-out` (waiting at most 3 seconds) before the sign-out, standalone or the edge's. The route ends no
  session; for a grown-up it does nothing. Standalone, the server also tells from what it sees: a kid's
  `POST /auth/sign-out` and "Sign out everywhere" (`POST /me/sessions/end`) tell the parents too (4.6b review,
  finding 3), and a sign-out within 10 minutes of the last one is the same one, told once.
- **Bounded rows**: an act a kid can repeat without end (signing out, the birthday, the age switch) leaves at most 10
  audit rows, and so `kid_did` rows, in 24 hours, and a sign-out none within 10 minutes of the last (`mayLog`, 4.6b
  review, finding 4). The act itself is done either way; the parents were told of one like it. The others are bounded
  already: one change run a day per wish or profile, one thank-you a gift, one no a suggestion.
- **Known gap, left for 3.6**: a kid picking their own time zone (`PATCH /me/settings`, `timeZone`, possible since
  0.2) is neither audited nor told yet, though the decision above lists it. Slice 3.6 brings the rule zone a kid cannot
  set themselves; its acceptance checks include a `kid_did` for a kid's own zone change.
- **Web** (My wishes): while new, `edited` and `profile` rows have "Undo" (the plan's "Undo the change", shortened so the
  row's words keep their width on a phone; its label for screen readers names the kid and the wish) and "Fine", `declined` rows "Bring
  back" and "Fine", as 4.6a's "Put it back"; the others are links to the kid's page. EN and FR.
- Choices made here, not in the plan: one run a day for a wish's changes too (the plan said it only for the profile),
  so that a kid fixing a typo three times tells a parent once; a first birthday tells nobody; the age switch is told
  neutrally (above).

## As built in 4.6c

- **"I'm making or buying something for {name}"**: migration 0027 `kid_gift` (`id`, `kid_id`, `for_id`, `text`,
  `created_at`; both people `ON DELETE CASCADE`, CHECKed apart), `kids/kid-gifts.ts`. `POST /people/{id}/kid-gifts
  { text }` (200 characters) for a kid, for someone else they see and are not sealed from (data.ts `about`, as for an
  idea); a grown-up is refused (403 `kid_gifts_kids`: they say "I'll get it"), and so is a note for oneself (403
  `kid_gifts_for_others`); 50 a kid on their own page (409 `kid_gifts_full`), and 200 kept in all, hidden ones too, so
  adding in a loop leaves no more rows. `DELETE
  /kid-gifts/{id}` for the kid who wrote it only; anyone else gets the 404 of a note that does not exist. The id is
  random and only the day is sent, as an idea's.
- **Who reads it** is `PersonPage.making`, present only when there is one, so every other answer reads as before
  (`kidGiftsOn`): a kid, on someone else's page, their own notes for that person; anyone, on their own page, what they
  noted for others (a kid who grew up still reads and removes theirs, and writes no more); on a kid's page, whoever
  keeps the kid (`managesKid`: their parents, the admins when none is set), the kid's notes but those for the reader
  (`asThePerson`, so an account still asked about a kept person counts as them). Each only while it names someone the
  reader sees and is not sealed from, so a note never names a person outside the reader's circles: one for someone the
  kid no longer sees, or is sealed from, is kept but not shown, and counts only toward the 200 (review of 4.6c, 2): they
  could not remove it, so it does not fill the 50 they read. Nobody else reads any.
- **Never the person it is for**: they read only the notes they wrote, so their every answer, and every answer of
  anyone who does not keep the kid (guests too), is byte for byte that of a twin household with no notes, a parent the
  note is for included (`test/kid-gifts.test.ts`). **Not a claim**: no claim, share, count, feed, notice or thank-you
  reads `kid_gift`, so a kid still sees no claims and makes none, and a giver is not told someone else is giving.
- **"The same person?"** moves a note for the account to the kept person and a note by the account to them as its
  kid; one between the two would be for oneself, so it goes (`JOIN_RULES`).
- **Web**: on someone else's page a kid reads "Making or buying for {name}" with their notes and a box, "I'm making or
  buying something for {name}", whose foot says only they and the grown-ups who look after them see it; the line
  above the list for a kid (slice 1.8) now points at it instead of "ask a grown-up first". On one's own page ("About
  you", `/you`, since slice 4.8), "What
  you're making or buying", each with whom it is for, to remove; on a kid's page, to whoever keeps them, "What {kid}
  is making or buying", read-only (`making.tsx`). EN and FR.
- Choices made here, not in the plan: **no notice** to the parents when a kid notes something (the plan's row c names
  none: they read it on the kid's page); and the kid's own page lists their notes too, so a kid has one place to see
  and remove them all. A note written while a draw is secret may say whom the kid drew: that is the kid's own words to
  their parents, which the form tells them; nothing Keepsake adds says it.

## As built in 4.6d

- **What a kid sees of a suggestion** is cut in the view layer, where every wish is built (`view.ts` `wishOf`,
  `kidsSuggestion`): a suggestion someone else made for the kid reading it keeps its id, name, picture, list, how many,
  state, created date and Yes/No, and reads `link`, `priceMinor`, `priceCurrency`, `note` and `addedBy` as null,
  `mostWanted` as false, with no `approx`, and `updatedAt` as `createdAt` (else a change the suggester makes to what the
  kid does not read would still show as a new time). The same keys in the same order, emptied, so the kid's every
  answer (home, Bring back, the picture, every page) is byte for byte the same whoever suggested it and whatever they
  wrote or changed since (`test/kid-suggestion.test.ts`, twin households and a change a day later). The link goes too, because the shop's page shows the price; "most
  wanted" because it was the suggester's word, not the kid's. The picture is the kid's to see.
- Everyone else who sees it reads it whole: the kid's parents (the admins when none is set), who decide after the kid,
  and the suggester. A kid's own suggestion for someone else reads whole to them, as does a grown-up's suggestion for
  a grown-up. No route answers anything new; `Wish` says it in the contract.
- **After the kid's yes** the wish waits for a parent as one of the kid's own (state `awaiting_parent`), which the kid
  may change (`canEdit`) and whose form sends every field, so from the answer to the yes on it reads to them with its
  link, price, note and star, as a wish a parent added does: hiding those there would let the kid's first save blank
  them, or a price the kid typed vanish from their own wish. **Who suggested it stays hidden for good** (`suggestedToMe`):
  the wish keeps where it came from (`wish.was_suggestion`, migration 0028, set by `addWish` for a suggestion and never
  cleared), so it reads `addedBy` null to the kid, waiting, listed, or waiting again after a parent's no is brought
  back, and still does once the suggester keeps the kid: made one of their parents, an admin who keeps them after
  their last parent is taken away, or made an admin while the kid has no parent (`test/kid-suggestion.test.ts`). The
  kid's parents still read who it was. Who keeps the kid today is not what decides it; it only adds to it: a wish
  whose adder does not keep the kid now reads `addedBy` null too, which covers the suggestions said yes to before 0024
  (below). `addedBy` is no form field, so this blanks nothing on a save, and the kid's yes and every answer after it
  are the same whoever suggested it (twin households). A wish a parent added still names the parent while they keep
  the kid. A kid cannot change a suggestion, so nothing of theirs sends the emptied fields back. The kid's no names
  nobody either ("Said no", 5.1a).
- **Migration 0028 fills `was_suggestion`** for the rows that tell: a wish someone else added for its person (not
  empty, not the person) is marked if it is still a suggestion, waits for a parent (a keeper's is listed at once and a
  kid's own names the kid), was declined or decided on (`decided_at` is set only by a yes or a no, from 0024), was
  removed by its kid while waiting, or has a no or a Bring back in the audit trail. A suggestion said yes to before
  0024 and never said no to since leaves no trace that tells it from a wish a keeper added, so it stays 0; for it the
  rule above still hides the suggester from the kid unless the suggester comes to keep the kid.
- **What the suggester wrote can still say who they are.** Keepsake hides who suggested a wish, not what they wrote:
  the name (on the suggestion itself), and after the kid's yes the note too, are free text, and a suggester who writes
  "from Grandpa" or signs the note is named by their own words. The suggestion form does not check for that.
- A follow-up question, not open question 3 (settled: a suggestion shows a kid its name and picture only): whether the
  price, link, note and star should stay hidden after the kid's yes too, when the wish is the kid's own and they may
  change it. Showing them there is the reading built here, so that saving the form cannot blank them; hiding them
  needs the form to leave those fields out for such a wish (and a field saying so).

## As built in 4.7

- **A display name** (`person.display_name`, from 0.2's `people_settings`) is the name someone goes by in Keepsake: one
  of their settings (`PATCH /me/settings`, `/people/{id}/settings { displayName }`), plain text of up to 60
  characters, blank or null for their own name again. Everyone who reads their name reads it (`view.ts` `nameOf`,
  `goesBy`), guests too (whose list it is, the first name of whoever shared it), and a birthday Keepsake names follows
  it in every language while the stored English name keeps their own names, so choosing one renames no row
  (`birthdays.ts` `naming`; a form that sends back the name as shown still leaves it named by Keepsake,
  `isGivenName`). The edge's sync changes `name` only (`syncHomersLabPerson`). The person sets it, and whoever keeps
  them (`keeps`): a kept grown-up's keepers, a kid's parents. **A kid does not set their own** (403
  `display_name_kid`): the name is the whole family's to read, and a kid's own change would need the `kid_did` notice
  that tells their parents, a new `did` this slice does not add (an open follow-up). "The same person?" already
  carries the account's display name where it chose one (4.5). Who joins as a new account is named to the keepers as
  they signed up (`samePerson`, `same_person`), not by a display name. **A new one never passes for someone else**
  (review of 4.7): one like the name or display name of another person the setter sees, or like a guest's on a link
  they manage, is a 409 `display_name_like`, with no confirming (guests.ts `checkDisplayName`; their own name is always
  theirs), and the household's other look-alike checks (`member_name_like`, `guest_name_household`) compare display
  names as well as names.
- **A nickname** (table `nickname(viewer_id, person_id, name)`, migration 0030, the plan's `nickname`): what one
  viewer calls one person, "Papa" or "Granny Ada". `PUT /people/{id}/nickname { name, kidId? }`: the caller's own, for
  anyone they see; with `kidId`, a kid's parents (the admins when none is set, `managesKid`) say the kid's, for someone
  both see (the plan's "a parent sets it for a kept kid": any kid the parent decides for, kept or signing in; a kept
  kid's stay when the kid is joined with an account). A kid says their own, which their parents read as they read what
  they set (`kidsCall`), so nothing needs telling. Nobody names themselves (409 `nickname_self`, and a CHECK); someone
  either does not see, and a `kidId` the caller does not see, is the 404 of no one (never the 403 that would tell the
  kid exists).
- **Who reads it**: the viewer, as `callName` beside `name` on `Person` and `PersonRef` (absent when there is none)
  and in the birthdays Keepsake names in their answers and their own calendar feed ("Papa's birthday"); the kid's
  parents, on the person's page (`PersonPage.kidsCall`, the kids they decide for who see the person, absent when none),
  so they can say it. Nobody else: not the person it names (unless they said it as the kid's parent), another grown-up,
  an admin who does not decide for the kid, a guest or a push (`test/nicknames.test.ts` asks every GET of the
  contract as every seeded person and a guest). It stays while circles part them, unread, and goes with either person;
  "the same person?" keeps the kept row's, carries the account's and drops one between the two (`JOIN_RULES`).
- **Running copy says first names**: the web's `calledIn` (household.tsx) gives a sentence the reader's word for
  someone, else their first name, or their whole name when someone else in the reader's family has the same first
  name; headers and a person's page title keep the whole name. `who(id)` uses it, and so do notices, "{name} hosts",
  the draw's host lines and a person's page. "Family" replaces "household" in what people read outside Family settings
  (the sign-in and setup texts, the kid's parents line, a draw, links, the guest page, the calendar hint, removing
  someone), in every language.

## Consequences

- One visibility rule to explain and test; admins (or stewards) must place people, and nobody fine-tunes a circle.
- Circles, kids' tombstones and kept people all touch the layer that guards the surprise: one gate each (`sees`,
  `canSee`), the leak sweep, property tests over every owner, kid and guest answer, and the state-enumeration test of
  slice 0.3c.
- Rollout: 4.1 ships with the seeded circle and runs a while; then the owner shapes circles (4.2) and turns
  `auto_join` off.
