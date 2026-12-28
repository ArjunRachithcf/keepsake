# ADR 0017: Clocks: whose day it is

Status: accepted, 2026-12-25 (decided by the user: "several times where needed, by location; your own birthday on
your own day"; and, asked how: yes, a gift may become received on its person's own day, and yes, pushes may wait
through the night). Built in slices 1.2, 3.5–3.8. Amends ADR 0008 (when a question arrives) and ADR 0010 (the morning
batch per zone, quiet nights).

## Context

Keepsake has one clock, the household's (`KEEPSAKE_TZ`): `view.ts` takes "today" from it for everyone, the morning
batch runs at 08:00 there, a gift becomes received when that day is over there, and the draw-together time is typed
in the browser's zone with no label. Someone several hours behind the household sees "today" flip in their evening,
gets the 08:00 news in the night and reads "19:00" without knowing whose 19:00. "Location" here means a device's time
zone, never geolocation.

## Decision

- **Two days, by name.** `view.ts`'s one `now` splits into `myDay` (the reader's: `daysUntil`, `upcoming`, the days on
  notices, block sub-lines, the greeting) and `houseDay` (the household's: rules). Both are renamed so the compiler
  finds every use; no function takes "today" without saying whose.
- **As built (slice 3.5).** `myDay` gives a celebration's next date, its days until, whether it is still to come and
  its plans as the reader sees them, and the week a notice is "New"; `houseDay` everything else in `view.ts`. A
  celebration's `canPlan` is offered only while the time it comes is the same on both days, as planning writes the
  household's (`days.ts`), so a reader whose day is already past it is never asked about next year's, and not for a
  one-off whose day has gone on the household's day. A notice about a day plan follows the household's time, which it
  is about. `houseDate` beside `nextDate` is the household's next time, which the web's rules start from (the day "I'll
  get it" starts at, whether a draw may still be set up). The web keeps two zones in `format.ts`, `houseToday` and
  `myToday`, renamed from one `today` so every use was looked at: the countdown, "today" on a birthday and a
  reminder's days read `myToday`; a day chosen to give on or ask about, a link's end and a guest's page read
  `houseToday`. "For you" in a clock time stays the device's (1.2). The device's zone is sent after the page is drawn,
  and a zone found chosen by hand is read again once a day. Once a zone is sent (or chosen in the account sheet), the
  household and the page on screen are read again (`useMyDay` in `household.tsx`), and an answer asked on the old zone
  that comes late is dropped, so the server's counts and the web's own never disagree on one page. A keeper can
  already choose a kid's or kept person's zone through `PATCH /people/:id/settings` (slice 0.2), but no screen offers
  it yet: it only moves what they read until 3.6 makes a kid's zone count for rules, and that slice adds the control
  to the child's settings.
- **A time zone per person**: `person.time_zone` and `time_zone_auto` (on by default; slice 0.2). With auto on, the
  web sends the device's zone (with `timeZoneAuto: true` in the same change); a zone sent without `timeZoneAuto` is a
  choice by hand and turns automatic off (clearing the zone turns it back on), so a device that sends its zone only
  while the server still says automatic does not overwrite a zone a person or a parent chose (the server cannot tell a
  device sync from a choice, so the web re-reads the settings before it sends). A zone is stored under one name per zone (as `Intl` resolves it, in its current IANA
  spelling: "europe/oslo" is stored as Europe/Oslo, "Asia/Saigon" as Asia/Ho_Chi_Minh), so one zone is one
  `morning@<zone>` job. The account sheet reads "Time zone: Automatic (Reykjavík)" or a fixed choice. A zone is an IANA
  name, checked by constructing `Intl.DateTimeFormat`. Kept people use their keeper's choice, else the household's.
  Guests stay on the household's day, with clock times labelled for their device.
- **Every clock time names its zone** (1.2, final from the start): times are typed in the device's zone, the field
  says "your time, {zone}", and wherever a time shows and the zones differ, both are written: "19:00 for you (21:00 in
  {place})". `{place}` is a name the admin types (`setting.place_name`); "Time zone: {zone} (set on the server)"
  shows on Family settings. Stored instants do not change. A celebration's slot times are the exception to typing on
  the device's clock: they are stored as wall-clock times of the household's day, so they are typed on the household's
  clock (from 3.8 the celebration's), and the field names it ("Times in {place}."). A guest link's end, at the
  household's midnight, says whose day it is and when it ends here: "26 December in {place} (15:00 for you)".
- **A celebration has its own place** (3.8): `celebration.time_zone`, from its host's zone when that differs from the
  household's, editable. Its slot times and calendar entries use it ("18:00 in Tokyo (09:00 for you)" for a reader in
  Reykjavík); all-day events stay all-day; the Google hand-off gets the celebration's zone.
  As built: the zone is stored only when it is not the household's (null follows `KEEPSAKE_TZ`); the form starts a new
  celebration at its host's zone where that differs and shows it before saving, and the server never fills it in from
  the host's (an older shell that does not send it makes one on the household's clock). The place a time names is the
  celebration's own `place` when the host typed one, else its zone's main city; a celebration on the household's clock
  names the household's place as before. A slot time already chosen keeps its hour when the zone changes ("18:00" is
  18:00 in the new zone), and so do the times of days still asked about; since the moment they name moves, whoever a
  time chosen or asked about concerns is told again (`day_set`, `day_asked`), never whom a plan is hidden from, and the
  change is audited (`celebration_zone_changed`). Whoever's birthday it is may change its zone (they host it) and so
  move a time kept from them without knowing; the others are told. Everyone who sees the celebration reads its zone,
  whoever's birthday it is too (as with its place); the form says so to whoever edits someone else's birthday. Calendar
  entries are written at the instant (UTC), so each calendar shows its reader's hour; a one-off file already imported
  keeps the moment it had. A shell from before this release still reads a time as the household's until it updates;
  this is accepted, since only celebrations given a zone by a newer shell are concerned. A guest's page and file never
  carry it (they stay all-day, on the household's day).
- **A gift becomes received on its person's day** (3.6): `revealed`, `isOver`, `settleDue` and `say_thanks` follow
  the recipient's zone. What stays on the household's clock: a draw's reveal (one instant for all its people), a guest
  link's end, `settlePastCelebrations`. Shipped alone, with the whole surprise suite run with the recipient in three
  zones.
- **The rules read a held zone, not the newest one** (3.6). The recipient controls their own zone (the device's, or one
  they pick), and the reveal is latched by `revealed_on`, so a recipient who set the device to UTC+14 in a UTC+0
  household could otherwise learn of a gift 14 hours early, on the morning of the day itself, with its givers named and
  bought claims settled as given. So `revealed`, `isOver`, `settleDue` and `say_thanks` read the person's **rule
  zone**: the zone they have held for 48 hours. A change of zone, automatic or by hand, shows at once in everything
  that only displays (`myDay`), and reaches the rules 48 hours later (`person.rule_time_zone` and `rule_zone_from`,
  migration `rule_zone` in 3.6; a person's rule zone starts as their zone). A kid's rule zone is the household's or a
  zone a parent chose, never the kid's device or the kid's own pick: a kid's own change is display only, and a
  kid's own pick of a zone is told to the parents through `kid_did` (ADR 0018). Kept people use their keeper's
  choice, as above.
- **Known and accepted**: a grown-up who sets a far eastern zone at least 48 hours ahead and keeps it learns of their
  own gifts when their day after begins there: at most as many hours before the household's day after as UTC+14 is
  ahead of the household's zone at that instant (14 hours for a UTC+0 household, 26 for a UTC-12 one). Only the
  recipient's own surprise is spent; nobody else's reveal moves. On one zone the reveal still only moves later.
- **The news at each person's 08:00** (3.7). Each person's batch is delivered at 08:00 in their own zone (a job per
  zone, `morning@<zone>`; `job_run` is keyed by name and day, so no schema change). A question's `deliver_at` is
  computed for the asked person's zone: "gets it tomorrow at 8:00" is the asked person's 8:00. **Amends ADR 0008**
  ("08:00 household time").
- **A question's delivery reads the rule zone too** (3.7). A question's `deliver_at`, and the zone a person's batch
  is assigned to, read the asked person's **rule zone**, held for 48 hours, never the newest zone. Otherwise an asked
  grown-up who keeps moving their zone so that it is always just before midnight there (by hand, or a script calling
  `PATCH /api/me/settings`) would get every question about 8 hours after it was asked and learn the moment of asking
  to within an hour, which is what ADR 0008's batch hides. A rule zone moves at most once in 48 hours, so a question
  still only says which day it was asked on, in a zone the asked person held for two days before. **A kid's
  question** goes to the kid's parents at 08:00 in the kid's rule zone (the household's, or a zone a parent chose),
  one instant for all of them whatever their own zones; each parent sees it from then, and their push waits for their
  own batch.
- **The cover push per zone** (amends ADR 0010). The daily push to every subscribed device, news or not, goes to every
  device of a zone together at that zone's 08:00. Which phones light up at a given moment depends only on their zone,
  never on who gave, asked or keeps a reminder. A change that concerns people in several zones
  is held in `pending_notice` with `told` per zone (migration `pending_told`), so it survives a restart and each zone
  hears of it at its own batch.
- **Quiet nights.** Pushes of immediate kinds wait from 21:00 to 08:00 in the recipient's zone, unless they turn
  `night_push` on (off by default). Security kinds (a sign-in reset asked or done, signed out everywhere) push at
  once, night or not. The notice itself is in the app at once either way.
- **The copy says when**: "One a day at most, at 08:00 your time." "It is already the 12th in {place}." when the
  reader's day and the household's differ.
- **Summer time** is `Intl`'s: tests cover a change of summer time and a zone without one (Asia/Tokyo), and a
  two-zone household at an instant when their days differ.

## Consequences

- A household spread over zones gets its news at breakfast everywhere and sees its own day; the household's clock
  stays the one source for rules that must be one instant for everyone.
- A person's zone is private: the person, their keepers and admins read it (admins in "What {name} sees"). It is never
  in a guest answer, a notice or a feed. A celebration's zone is the celebration's own, not its host's: it starts as a
  copy of the host's zone when the host creates it, is shown on purpose to everyone on the celebration ("18:00 in
  Tokyo") with a place name the host types, and the host sees it before saving. Changing a person's zone later
  never changes a celebration's.
- The surprise argument of ADR 0010 now holds per zone: two people in one zone who are told at different minutes would
  say something, so the cover and the batch move together per zone, never per person.
- Reveals on the recipient's day change timing guarantees: the day after is the recipient's held zone's, never one
  they set within the last 48 hours, and a kid never moves it at all; the residual bound is stated above as known and
  accepted (`docs/security.md`, "New actors and controls"). That slice ships last and alone.
