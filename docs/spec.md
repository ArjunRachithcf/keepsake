# Keepsake: product spec (v0.2 draft, 2026-11-25; sections 11 to 20 added 2026-12-25)

## 1. Purpose

Keepsake keeps a family's **wishes**, the **celebrations** they are for, and the family's **draws** ("draw names"),
and keeps every surprise **on the server**: the person a gift is for never receives who claimed, bought or chipped in
for it, the ideas others keep for them, who asked them a question (unless the asker signs it: a named question,
amended 2026-12-30, ADR 0019), or who drew them. Not just hidden on screen: absent from every response they can get
(ADR 0003).

Security comes first, then polish, then features (ADR 0006, `docs/security.md`). A HomersLab catalog app and a
standalone app (ADR 0001), with an iOS-like interface in HomersLab's design language (§4).

Why our own app: the household tried Wishlist (cmintey/wishlist) on 2026-11-24. Upstream hides claims on screen only
(its list data and live updates carried every claim; reported as cmintey/wishlist#867 with a fix in #868), has no
draw names (#797 open), reads none of its security settings from its environment and makes the first visitor its
admin. Lessons kept in §10.

## 2. People

- **Household**: from HomersLab (or the standalone household). Roles: admin, adult, kid.
- **Adults** keep their own wishes, see everyone else's (everyone they share a circle with since 2026-12-25, §14), claim
  and chip in, keep ideas for others, ask anonymous questions, host celebrations and manage kids' wishes.
- **Kids** sign in and make wishes; a parent approves each before others see it. Kids never see claims on their own
  wishes. Kids don't draw names unless the celebration's host turns it on. A kid's wishes are shared outside the
  household only by a parent's link (since 2026-12-25 by a grown-up who shares a circle with the kid; the parents are
  told and can stop it, §18).
- **Guests** (people outside the household: a family friend, a relative) never get an account. Two kinds of
  link (ADR 0009; share links revised 2026-12-25, §18):
  - a **share link** to one person's wishes, made by another grown-up of the household (a kid's: a parent), never
    by the person, since it shows what is taken: view and claim with a name;
  - a **personal draw link** to one celebration, made by its host: the guest joins that draw, sees their own person
    and that person's wishes for it; it expires when the celebration is over.

  Both revocable, hashed at rest, the token in the URL fragment. Guests see claims like any giver, never their own.

## 3. Core objects

| Object | Meaning |
|---|---|
| **Wish** | Belongs to the person it is for. Name, optional link, price (household currency, no default; in the currency it was typed in since 2026-12-25, §12), quantity, note, *most wanted*. **For one celebration or for any time** (ADR 0007). Added by the person, a manager, or as a suggestion by anyone |
| **Celebration** | A date gifts are given for: Christmas, a birthday, the cousins' exchange. Name, date, place, poster, people. Owns the draw if it has one. Recurring ones (birthdays, Christmas) come back each year (on a date that may move since 2026-12-25, §17). A person's **birthday** is their yearly celebration: everyone sets their own birthdate when they sign up, the year optional (slice 4.3, §15), and nobody else can (a kid's parent can set or correct a kid's, 2026-12-26, §16). Two on the same day are two celebrations, which may be made one and split again (ADR 0007) |
| **A celebration's list** (for a person) | Their wishes for that celebration plus their any-time wishes. A wish given once is gone everywhere |
| **Suggestion** | A wish someone else adds for you: you approve or decline it (a no is kept 30 days under "Said no", to bring back, since 2026-12-28) |
| **Idea** | A gift idea an adult keeps **for** a person, shared with the other givers, never shown to that person |
| **Claim** | "I'll get this": who, how many, then *bought*, then *given*; how it gets there (I bring it, I post it, someone brings it) and, posted, whether it arrived (since 2026-12-29, ADR 0019); up to three grown-ups its giver gives it with, each thanked (giving together, since 2026-12-29). Seen by everyone except the person it is for |
| **Off-list gift** | "I'm bringing something else": something a grown-up brings that is not on the person's list, with their own claim on it (since 2026-12-29, ADR 0019). Seen before the day by the grown-ups who may give to the person, so nobody brings the same; never by the person, a kid or a guest. After the day the person has it and thanks for it like any gift. Only its giver changes it |
| **Group gift** | A wish several people chip into: target, each one's share. Like claims, never shown to the person it is for |
| **Profile** | Sizes, likes and a "please no" list, kept by the person, dated ("sizes from October") |
| **Question** | A question to a person about their wishes: one question, one answer, no chat (ADR 0008); anonymous, or with the asker's name, delivered at once to whoever answers, who chooses whether the answer is for the asker alone or everyone giving (since 2026-12-30, ADR 0019). An answer is told at once to everyone who reads it, and whoever answers (or an admin) may change or delete it |
| **Draw** | Part of a celebration: budget, participants, exclusions (host only, both ways), optionally "not last year's person", *draw together* time, reveal date or never (ADR 0004) |
| **Assignment** | One giver → one receiver in a draw. Each giver sees only their own receiver until the reveal (ADR 0004) |
| **Thank-you** | After a celebration, the person thanks the givers who chose to put their name on the gift |

## 4. Screens (design canvas, round 3)

Three tabs, floating glass tab bar: **My wishes · Family · Celebrations**.

- **My wishes** (home): the next celebration ("Christmas in 30 days, your draw is ready to open"), celebration chips
  (All · Christmas · My birthday · Any time) filtering the list, questions waiting for an answer, "Add a wish for
  Christmas" rows, suggestions and a kid's wishes waiting for a parent. For a giver (slice 5.2): "You're giving" (their
  claims and shares not given yet) and "Coming up" (the next three celebrations of others within 60 days, "2 of 3
  free").
- **New wish**: name, link, price, **For** (a celebration or any time), most wanted, note.
- **Family**: grown-ups, kids (with wishes to approve), guests' links. Each block says what a giver can do (slice 5.2):
  "2 of 3 free" for the person's next day (the soonest they are in, their own on a tie) and their any-time wishes, how many you are getting, how many wait for your yes; never to a kid, who reads how many wishes
  there are, and never about one's own list. A person's page as a giver sees it (slice 4.9), in order: their name and
  next day (pressing it goes back to Family, and so does the back button, which says "Family" on a phone too); what
  waits for your yes first (Approve, Decline); who sees what is getting given; celebration chips and their list (claim /
  chip in / mark bought); their sizes and likes; "More for givers" (their answers and "Ask", ideas for them, "Remind
  me", links that share the list, where parcels go; shut on a phone until opened, or open already when a notice of an
  answer or of a guest asking for a new link leads there, or a guest asked about one of your links); and, for whoever
  keeps them and the
  admins, "Manage {name}" (parents, birthday, photos, language, sign-in, circles, "What {name} sees", and "Remove from
  the family" last under its own heading). A group that would be empty and offers nothing to do is left out. A kid
  opens a wish to read it (its picture, list, price, note and link) and can start a note "I'm making or buying this".
- **The year**: every celebration on its month, a year from this one, what everyone shares beside each person's own day
  (dates, "2 waiting for your yes", "Names to draw"), and past ones; a celebration's page: the sealed draw ("Tap to see who
  you drew", "Hidden again"), everyone's lists, everyone's state ("4 of 6 opened their draw"); new celebration (the host): date,
  place, draw names, budget, draw together, who shouldn't draw whom, reveal date, kids draw too, people, invite a
  cousin by link. A celebration keeps its poster in the API; the screens no longer show one.
- **Guest page** (browser): a share link or a draw link, with the guest's name before any claim.
- **Welcome** (HomersLab, signed out): opening Keepsake before signing in shows Keepsake's own page, the logo and what
  Keepsake is, and three doors: "Sign in with your {edge} account" (the edge's sign-in, named as the edge names itself,
  `KEEPSAKE_EDGE_NAME`, Homeward by default, and back home; the only place the welcome names the edge), "New in the
  family?" ("Ask to join", the edge's sign-up at `KEEPSAKE_JOIN_URL`; someone in the family lets them in) and "Got a
  link from someone?" (open it from the message it came in). `/welcome?s=waiting`, `?s=approved` and `?s=invited`
  explain where someone stands after asking to join or once an invitation has made their account, reached only from
  the edge's own links. Links
  deeper in still go straight to the sign-in and back to where they pointed. ADR 0014, 0020.

Look: iOS 26 on phones: ground `#F2F2F7`, inset grouped lists, large titles 34 px, rows 17 px, secondary 15/13 px,
glass tab bar and buttons, spring animations, reduced motion honoured. The 17/34 phone sizes become HomersLab's
design tokens for all its apps (decision 2026-11-24). Installable (PWA). Logo: the Kept Orb (decision 2026-12-24).

Motion (decision 2026-12-25). Every movement has a plain way beside it (a tap, a button, the arrow keys), none plays
under reduced motion, and none stops the page from scrolling: only the two lines of a row take the finger for themselves.
- The logo: on the pages before an account the K catches its orb and the name rises; the orb slips out and back in while
  something loads; the small mark's orb hops when tapped.
- The draw opens on a hold (the orb grows, the name springs out of it) or a tap; let go early, it stays closed.
- A wish slid to the right is "I'll get it", as the button is: a member's asks for the day and claims nothing before; a
  guest's takes the gift, then asks the day (§18, slice 1.10).
- A person's block unfolds into their page in its own colour; Back, their name or a tap anywhere on that colour folds it
  back, also halfway.
- What a link says writes itself and counts up; it never replaces what was typed.
- A sideways stroke over the calendar chooses (or clears) every day it crosses, at most 12.
- While answering which days suit, each day shows its answers and the best one climbs, half a second after a press.
- The countdown rolls once a day; on the day itself it is deep teal and orbs go up.
- What you received in the last two weeks comes wrapped until you open it or say thank you. **Which gifts are unwrapped
  is kept on that device only**, never on the server.
- Your own wishes are put in order by their two lines, beside the up and down buttons.
- "Most wanted" pops a star, read news folds away, and a copied link draws its tick.

## 5. Import

Once, from the household's Google Sheet ("Gift List" tab as CSV: Person, Item, Link, Priority, Status, Bought by,
Price, Occasion, Notes): Occasion maps to a celebration or any time; Reserved rows become claims by the person named in
"Bought by" when they match someone in the household. A dry run first; then the sheet is retired; household names stay
out of git (`seed/` is ignored). ADR 0005.

## 6. Notifications

In-app and Web Push (ADR 0010). A push says only "Something new in Keepsake", in its reader's language (ADR 0015): never
a gift, a wish, a giver, a person or even what kind of thing, so a lock screen and the push service give nothing away;
the app shows what is new ("Your draw is ready", "Leo answered your question") once opened, as the person. Questions,
reminders and reveals come in the 08:00 batch (ADR 0008), at 08:00 in each person's time zone since 2026-12-25 (§13).
Since 2026-12-30 (ADR 0019, slice 5.6) a named question, and every answer, come at the next tick instead; anonymous
questions and a "rather not" stay with the batch.
"Remind me" sends one a set number of days before each of a person's celebrations; a celebration's own people hear of it
a week before. A reminder comes at the first batch inside its lead time, once each time a celebration comes, so one set
late still comes the next morning; saving it says when the next one comes, and offers the celebration for one's own
calendar. Every notice leads to a page, is new for a week at most, and is read once followed (ADR 0010, amended
2026-12-27).

## 7. Milestones

| | |
|---|---|
| **M0** | Repo, contracts, health page, image, compose, CI (the Philobiblos skeleton); logo and icons |
| **M1** | Identity and household (HomersLab headers, standalone passkeys); wishes for a celebration or any time; celebrations; profiles; suggestions |
| **M2** | Claims and group gifts, with the surprise invariant in one view layer, tested route by route (ADR 0003) |
| **M3** | Draws: exclusions, draw together, each giver's view, reveal date, re-draw (ADR 0004) |
| **M4** | Anonymous questions (ADR 0008); ideas; kids' wishes with a parent's approval; guest links (ADR 0009); sheet import |
| **M5** | Polish: PWA, Web Push, reminders, thank-yous, add from a shop link through a hardened egress (Philobiblos' pattern, ported: ADR 0011) |
| **Gate** | A red-team review before the first release, as for HomersLab and Philobiblos |

## 8. Decisions

2026-11-24:
- **Kids** sign in and make wishes; a parent approves each. They don't draw unless the host turns it on.
- **Guests**: a share link per person; and a personal link to join one celebration's draw, expiring after it.
- **Ideas**: kept for a person, shared with the other givers, never shown to the person.
- **Add from a link**: later (M5), only through a hardened egress; typed wishes first.
- **Wishes first, celebrations as the logic**: each wish is for one celebration or for any time.
- **Anonymous questions**: one question, one answer, no chat, delivered with the next morning's batch; the answers are
  visible to everyone giving to that person. Amended 2026-12-30 (ADR 0019): a question its asker signs is delivered at
  once, its answerer chooses whether the answer is for the asker alone or everyone giving, and every answer is told at
  the next tick.
- **iOS type sizes** (17 px rows, 34 px titles) on phones for all HomersLab apps.
- Decided by default: the draw is opened in the app; a push never says the name.

2026-11-25: logo A, the Tied K. Replaced 2026-12-24 by the Kept Orb: a K whose arms hold a violet circle, the new
look's own shape; the icons stand on deep teal.

2026-12-24 (each price keeps its own currency since 2026-12-25, §12): "Share the cost with others" (a group gift) is
on the list only for wishes of 100 or more in the household's currency; for the others it is inside "I'll get it".
Since 3.3c the 100 are the reader's: a price in another currency counts as about what it is in the reader's own,
where a rate is kept (ADR 0016).
Since 2026-12-26 (slice 1.14) its sheet has two fields: "The gift costs", filled in from the price, and "Your share",
which may stay empty; whoever starts it chips in with the same tap, a share like any other (at most the target, one of
the day's three changes). What it costs below the wish's price is asked first, since the group gift reads "Enough"
once the shares reach it.

2026-11-25 (M2, decided by default, open to change; what kids may do to their own list amended 2026-12-25, §16): kids
see no claims or shares of anyone and do not claim; givers see who chipped in, whether it is enough and their own share,
never each other's amounts nor the total (Gate, 2026-11-26: with two sharers the total less your own is the other's; and
a refusal for going over the target would let a giver find it, so only a share alone is kept within the target); a wish
is either claimed or a group gift, not both; the person learns a gift was given on the day after the latest of the
occasion kept when it was marked given, the wish's current occasion and the day it was given, so the reveal only ever
moves later (since 2026-12-25 that day is the recipient's, on the zone they have held for 48 hours; a kid's never by
the kid, §13), and once revealed it stays revealed (ADR 0003); a giver who leaves the household takes their claims that
are only claimed and their shares of group gifts not yet given along, and leaves bought and given ones behind, unnamed.

2026-11-25 (M3, decided by default, open to change; ADR 0004): one draw per celebration and year; the host picks who
draws from the celebration's people, at least 4, under rules that let nobody work out another's person; while a draw
is secret, gifts between its people name no giver to anyone but the giver; a drawn draw's day only moves later; the reveal is a day after the celebration or never; re-draw after
someone opened theirs only before the day and not once a gift is bought since the draw; a re-draw is told in the app
(everyone opens theirs again), by push from M5; a celebration without a host has its draw run by an admin.

2026-11-25 (M4, decided by default, open to change; ADR 0005, 0008, 0009; the 08:00 and "one share link per guest"
are amended by §13 and §18): a question reaches its person at 08:00 the day
after it was asked; kids do not ask, and a kid's questions go to the kid's parents, who answer them; 3 open questions per
asker and person; a declined question is shown to its asker only; ideas are for grown-ups other than the person, never
kids; one share link per guest (labelled), a guest session from the link (see below: on up to two devices); guests see gifts without anyone's
name, the household sees a guest's claims with the guest's name (unless a draw keeps them unnamed); a guest invited
after the draw is a re-draw; the import maps unmatched occasions to any time and skips Bought rows.
Decided on PR #11: a kid does not see questions a parent answered for them (answers are for the givers); guests see
their person's sizes, likes and "please no" read-only (a draw guest their own person's only); a parent's "Add a wish
instead" on a kid's question offers the kid's celebrations; import rows are counted by sheet row. After its review:
a share link is made by another grown-up (a kid's: a parent), never by the person, and its address is shown only to
its maker, once; the person's pages list no link for them; a household session a link is not for cannot open it; a
guest's only-made claims go when they can no longer manage them; guests are marked as guests and never carry a
household member's name; a Reserved row with an unknown buyer is an imported reservation an admin can release; ideas
show only their day; under a home server's edge, no guest link until
that edge promises to let guests in (`contracts/edge-paths-v1.md`).
Slice 2.1 (the follow-up of 1.3): a guest holding a link to a kid's list learns who answers their question for the kid,
by kind and number only (the kid's parent or parents, else the admin or admins; `GuestPage.answeredBy`), never by
name, so the page says that they get it, answer it or would rather not say, and not the kid. When nobody answers for
the kid (`anyone`: no admin, or only kids chosen as parents) the guest page offers no Ask, as the person page does.
After its second review: a link opens on one device (the first exchange spends it, the session lasts as long as the
link, another device is told it was opened elsewhere, its maker sees "opened"); a guest session left in a browser
never opens with a household session it is not for.
After its third review: one browser keeps every link it opened (a device cookie; each guest request names its link);
a link's managers give it a new address (the same guest, place, pair and claims); the guest page sends nothing until
Open; a guest session ends after 30 days unused and at a household sign-in in that browser.
After its fourth review: only whoever may make a link now gives it a new address (a draw link: whoever runs the draw),
and a new address shows (in the list, and on the guest's page with when the earlier one was last used); the device
cookie is __Host- and gets a fresh value at every first exchange.

2026-11-25 (M5, decided by default, open to change; ADR 0010, 0011; the batch's 08:00 is amended by §13): notices
are pointers built when read, made only from what their person may know; every push is one fixed encrypted message, sent after the answer, to known push
services only; the VAPID key is kept like the sealing key; a device's subscription ends with its session; the morning
batch at 08:00 also brings reminders (a week before for a celebration's people, "Remind me" for anyone, 1 to 60 days),
reveal dates and "say thank you"; a thank-you is written once per gift by its person (a kid's parent with the kid) and
goes to every household giver, named or not, its writer never told who; guests get no notices; "Add from a link" reads
only the shops listed in `KEEPSAKE_SHOP_HOSTS` (none by default), as text, through one egress client, storing nothing;
the PWA's service worker keeps the offline shell and never touches `/api`.

2026-12-24 (decided by the user; ADR 0003, 0009, 0011): a giver may say the day they give a gift and change it up to
and on that day; from the next day its person has it, for good. "Add from a link" reads any public shop unless
`KEEPSAKE_SHOP_HOSTS` lists some or says `off` (under a home server's edge: the listed ones, or `*` for any). A link opens on two devices; the
guest's page and its maker see the second one. Adding a wish starts with one box for a link or plain words: a pasted
link is read at once, without a press, what someone typed is never replaced, and a shop that does not answer stops
nobody. "I'll get it" asks for the day, with "I don't know the day yet".

2026-12-25 (decided by the user on mockups; ADR 0007, 0009): a share link ends at a time or after a number of opens, both
picked by its maker ("Choosing a gift": a week after the person's next celebration, 20 opens); what its guest took stays
taken when it ends and is freed when it is stopped; its maker may keep it longer and its guest may ask for that; draw
links stay as they were. Two birthdays on one day become one celebration only when both say yes (a kid's: a parent).

2026-12-26 (slice 1.5): a stopped link stays in its list below the ones that stand, reads "Stopped today by Anne: it
opens nothing now." and has no actions; every row says whose wishes (or draw) it shares where the list does not, and who
made it. While the edge lets no guest in, a person's "Shared by link" is shown only while a link there still stands (to
stop it) or to say its list could not be read; stopping the last one there keeps the section, its stopped row holding
the focus, until the page is left. Until the maker picks the celebration (slice 7.2), the make-link sheet
says the day a link of one's own ends (for 24 hours, the hour) and warns when the chosen end comes before one of the
person's celebrations in the next 30 days ("This ends before Christmas on 25 December. Choose a later end?", with "Make
it 30 days"); a quick look is not warned about.

2026-12-24, the look (approved by the user on mockups, teal with violet): three places named Wishes, Family and Year in
one bar, at the bottom of a phone with a plus, on top of anything wider. Wishes says how long until the next celebration,
then a block of colour per list with its number; each list is a page (`/wishes/<celebration>`, `/wishes/any`), as are
gifts received and given. Family is a block per person, whoever has their own day next first. Violet is someone's own
day, the teals are shared celebrations and any time.

2026-12-27 (slice 1.7): Family's line says what it is for ("Pick someone to see what they'd like. Next birthday
first."); with nobody else in the household it says so, and tells an admin people are added in Family settings (under
HomersLab with no invitation address, where grown-ups come from the edge, that grown-ups appear once they sign in with it
and children are added in Family settings). The people's blocks take violet, teal and deep teal in turn; the soft teal is only ever the reader's own. After the people,
under headings of their own, come "You" ("About you" since slice 4.8) and, for grown-ups, "Manage": "Add a child" for every
grown-up (2026-12-25) and, for admins, Family settings (`/household`). Someone who is not an admin and opens
`/household` lands on Family, at `/family`, which says only admins change family settings and names whom to ask.

2026-12-29 (slice 4.8, the Family tab's final structure): header, blocks, "You", "Manage"; kids see all of it but
"Manage". The poster blocks and "next is biggest" stay; two whose own day is the same date (a birthday celebrated
together, two born on one day) are the same size, and those with no own day coming are never the largest while
someone's day is coming; where no one's is (no birthdays entered yet), the first block stays the large one with the
orbs. What waits
for the reader is a pill under a block's line, not running text ("2 waiting for your yes", "Asks to celebrate
together"); a birthday celebrated together stays two blocks, each marked "Together with …". A pending ask to celebrate
together is also first on the asker's page, with its Yes. "You" is one row, "About you: sizes, likes and birthday", with
how much givers know ("Shoes EU 38 · 3 likes", or "Nothing yet, so givers are guessing"), opening a profile page at
`/you`: one's birthday and whether the age shows to the others, sizes and likes, the name one goes by (and what a kid one
decides for calls one), a kid's parents, and a link to one's list, which lives on Wishes only; also what was on the
old own page and is about oneself: a kid's "What you're making or buying", a grown-up's own removed wishes, and an
admin's own circles. These are the only home of one's birthday and age switch: Family settings no longer has a
birthday button on one's own row, which opens `/you`. `/family/<own id>` is `/you`; the account sheet's "About you"
opens it too.

2026-12-27 (slice 1.12): the admin page is called Family settings (the path stays `/household`). Each person's row opens
their page (removing someone is there) and sums them up in one
line: "Kid · no account · Parents: Anne · birthday 12 December 2018" (no account: standalone, no passkey yet; under
HomersLab, a child added in Keepsake). Admins read when each person last opened Keepsake, only as "in the last month",
"not in the month before this week" or never (`Person.opened`), judged as of Monday (UTC) on the visits before it: a
visit shows from the next Monday, for everyone at once, never with its day, which would say who opened it the day before
an anonymous question came; standalone, a session's request now marks it too. Where an action is missing, the row says
why, in words that stay true once kids act alone (§16): a grown-up sets their own birthday; a kid's is changed on the
kid's page, naming no one (the kid may too), and while every parent chosen has since become a kid, no grown-up can
until parents are chosen again (the line then reads "No parents at the moment", as on the kid's page); an admin who
loses every device gets back in on the server. A kid's parents are a "Parents"
group, with what parents do said under it. A kid is asked before signing out: coming back takes their passkey (under
HomersLab, the edge's sign-in), which a parent can help with.

Decided by default (open to change): a giver chooses, per gift, whether the person learns their name after the
celebration (for thank-yous); exclusions are seen by the host only; the reveal date is the host's choice, "never" by
default.

## 9. Not in scope

Buying, payment, shop integrations, price tracking, public registries for strangers, chat.

## 10. Lessons from Wishlist (2026-11-24)

- Hide on the server, not in the interface; test the raw responses (page data and live updates) as the owner.
- Never let the first visitor become admin; never let a security setting live only in an editable database row.
- A sign-in through the identity provider must work on an empty install (Wishlist's first OIDC sign-in looped).

2026-12-25, decided by the user: any grown-up adds a child from Family (`POST /children`), under HomersLab too, and is
one of their parents; the form says it is for parents and legal guardians only, and nothing is added until they confirm
they are one. The child has a birthday from the start. A parent, not only an admin, makes and cancels their kid's
sign-in link.


**The day to celebrate on** (2026-12-25). A celebration may be celebrated on another day than its own, all day or from
when to when, this once: a yearly one is on its own day again next year. On its page a grown-up picks the day, or asks
the family about up to twelve days, each with its time; everyone asked says they can, maybe or can't (parents for their
kids), everyone asked sees the answers, and whoever asked picks. Kids are asked unless switched off. Any grown-up may do
this for a birthday, and may keep it from whoever's birthday it is: they are not asked, not told, and see their birthday
as before. Gifts, reminders and a draw follow the chosen day. A yearly celebration moves at most 60 days.

**In your own calendar** (2026-12-25). A grown-up makes one link their calendar follows: the celebrations they are part of
or host, everyone's birthdays and, off to begin with, the days they give a gift (it says "Gift day", never what or for
whom). It shows each day as that person knows it, so a day kept from whoever's birthday it is stays out of theirs, and a
moved day moves by itself. Never a wish, a claim, a draw or an age. The link works without signing in: it is shown once,
and its maker replaces or stops it. One celebration may also be added once, as a file or in Google Calendar, by guests of
its draw too. ADR 0012.

**Pictures** (2026-12-25). A pasted link brings the shop's picture along with the name and price; anyone may take it off,
or add a photo of their own instead. Lists show it small beside the wish, or the wish's first letter when there is none.
Keepsake keeps its own small copy without a photo's hidden details; whoever sees the wish sees it. A kid adds photos of
their own only when a parent lets them. ADR 0013.

**Pictures first** (slice 5.7, ADR 0019). A grown-up who keeps a small child's list can "Show {name} their list": the
whole screen with each wish as a big picture and its name, built as the child sees their list, so it shows no gift,
price, note or giver; it is left by holding its corner for two seconds. On the child's page their pictures are larger
and open large, the child's wish form asks for a photo first, the unwrap card shows the gift's picture, a thank-you may
carry one photo or drawing, and a kid reads a waiting wish by an hourglass and what they received by a present.

**Starting a celebration** (approved by the user on mockups, 2026-12-25). It has a place where it will appear: a slot
under "Together" on the Year, beside "Birthdays come by themselves". The plus makes a celebration there; on the front
page and the family's it asks "a wish or a celebration?"; on a list, a person or a celebration it stays the page's own
wish, in one tap. Kids make none, and their plus adds a wish. With nothing planned together the front page offers it to
grown-ups. A new one starts with only whoever makes it; one tap ticks everyone, the adults or the kids. It lands on its
page with what comes next (wishes, the draw); "Not sure of the day?" comes after the lists.

## 11. Languages (decided 2026-12-25; ADR 0015)

- Keepsake reads in **English, French, German, Hindi and Malayalam** (`en`, `fr`, `de`, `hi`, `ml`); a language setting
  accepts these five codes and nothing else. The picker marks a language "beta" until it is ready (`READY`: the
  screens are in it), so French is beta too until the extraction sweep (2.1–2.4) puts its screens in French. A ready
  language that no native reader has checked on the screens stays "beta" until one has (German, Hindi and Malayalam).
- A language switch on every interface, remembered: the account sheet, the guest page's footer, and the welcome,
  sign-in, enrol, birthday gate and error screens. Signed in, the saved language wins; a guest, the device's choice,
  then the link's; signed out, the device's choice, `?l=`, the browser's languages, English. A parent sets a kept
  child's language.
- Adults are addressed respectfully and kids familiarly (French vous/tu, German du for all, Hindi आप/तुम, Malayalam
  നിങ്ങൾ/നീ); "Keepsake" stays in Latin letters. Translations follow `docs/i18n.md`.
- Dates, numbers and money come from `Intl`: dates written out day first, weeks from Monday, 24-hour clocks, Latin
  digits, for everyone.
- A guest link carries its language (`/guest#<token>.<lang>`). The server sends refusal codes, birthday names in the
  reader's language, and the calendar feed in its maker's. As built in slice 2.5: a link opens in its maker's own
  language unless they pick another, and its maker (on its row) or its guest (at the page's foot, kept on the link) may
  change it and the currency its prices are read in; a one-time link carries the language of whoever signs in with it
  (`?l=`); an Authentik flow page is asked for it (`?locale=`), which under HomersLab today is only the invitation in
  Family settings: its sign-in and its way to ask to join carry no language yet (ADR 0015).
- Larger text: sizes in `rem`, and "Text size: Default, Large, Larger" on the device (app, guest page, welcome).
- Under HomersLab, the edge's own screens follow the browser and are in English for Hindi and Malayalam readers;
  the waiting, invited and approved explanations are Keepsake's (§19).

## 12. Money (decided 2026-12-25; ADR 0016)

Amends §3's "household currency, no default" for a wish's price.

- A price, a group gift's target and a draw's budget **keep the currency they were typed in**; stored amounts never
  change. New ones start in the household currency; for a wish's price a person may pick another (typing "¥1,299" or
  "45 €" does). A target is in its wish's currency and a budget starts in the household currency (below).
- Each person, and each guest link, has a currency to read in; amounts in another currency show "about EUR 8" from a
  daily rate (all rates against EUR, one request a day), "(rate of 12 Dec)" when older, and the original price alone
  when there is no rate or egress is off. From 3.3a a wish's price does ("₹1,299 · about CHF 12" under its name),
  rounded to whole units below 200 and to three significant figures above; the currency list beside a price marks
  with "≈" the currencies that convert; someone who has chosen no currency of their own and types a price (not a
  shop's) in another that converts is asked once, on that device, whether it is theirs ("Is INR your currency?").
- Draw budgets start in the household currency and keep theirs when it changes (3.4); group gifts in the wish's currency.
  From 3.3b a budget in another currency than its reader's says about what it is in theirs: "About EUR 50 (about
  ¥8,000 for you).", on a member's draw card and a draw guest's page alike.
  From 3.3c one's own share of a group gift in another currency does too ("Your share ₹5,000 · about CHF 47"), and
  "Share the cost with others" is on the list from 100 of the reader's currency, a price in another read with the
  rate; the server decides it for each giver.
- Changing the household currency changes only where new prices and draw budgets start (3.4). The admin is asked
  first: "The 37 prices and budgets already here stay in EUR. New prices and draw budgets start in SEK." (the number
  counts what that admin sees in the old currency; with none it says "Amounts already here keep their currency."). A draw's
  budget is shown in its own currency, and in the draw's form keeps it while its figure stays: "This budget stays in
  EUR; a new figure is in SEK."
- Amounts up to 100,000,000,000 minor units. A price box accepts "50.-", "1'299.50", "39,90", "1,29,900", "€20", "20 kr".
  From 3.1 the currency it names is the price's, shown on a chip before the amount that opens a searchable list of
  currencies; a sign several currencies share ("$", "kr", "¥") is the household's or the typist's own where it is one
  of them, and otherwise the box asks which. A price that looks typed in another currency than its own is confirmed
  first, and round amounts drop ".00" (ADR 0016, "Typing a price").
- Prices saved before 3.1 that look typed in another currency (over the amount a typist is asked about, or over 20
  times a budget of their list's draw in that currency) are listed once for the admins on Family settings, "Prices that
  look like another currency", to relabel by hand with a select and Save; a relabel keeps the figure as written
  ("45,000" in francs becomes ¥45,000) and refuses a currency that cannot write it; a relabelled price stays on the
  list, marked, so a wrong choice can be put right; nothing is relabelled by itself, and "The rest are right" ends the
  list.

## 13. Clocks (decided 2026-12-25; ADR 0017)

Amends §6 and the §8 lines that put the morning batch and a question's delivery at 08:00 (on the household's clock;
`question.deliver_at` in `db/schema.ts` says so): both become 08:00 in each person's own zone.

- Each person has a time zone (automatic from the device by default); "today", countdowns, the news and reminders
  follow it. Rules that must be one instant for everyone (a draw's reveal, a guest link's end) stay on the household's
  clock. Automatic follows the device in use: the app sends its zone only while the settings still say automatic, so
  a zone chosen by hand (by the person, or a parent for a kid) stays until Automatic is chosen again. Someone who never
  signs in reads their keeper's choice, else the household's; a guest reads the household's day. Where the reader's
  day is not the household's, the countdown says so: "It is already the 12th in {place}." (built in slice 3.5).
- Every clock time says whose it is; when zones differ, both: "19:00 for you (21:00 in {place})". A celebration may
  have its own place and zone (3.8): its host picks it in its form (a new one starts at the host's zone where that is
  not the household's, shown before saving); its times are typed and shown on its clock, named by the place typed for
  it or the zone's city ("18:00 in Tokyo (09:00 for you)"), and its calendar entries and Google hand-off use it. A
  time chosen or asked about keeps its hour when the zone changes, and whoever it concerns is told again.
- A gift becomes received on its person's own day, on the zone they have held for 48 hours: a zone set since shows
  at once but moves no reveal until then, and a kid's own change never moves it (only a parent's choice does), so
  nobody learns of a gift early by changing the clock. A grown-up who keeps a far eastern zone learns of their own
  gifts on that zone's day after; that bound is known and accepted (ADR 0017).
- The news reaches each person at 08:00 in their zone, with the daily cover push to every device of that zone; a
  question arrives at the asked person's 08:00, on their rule zone (held for 48 hours), so moving one's zone never
  narrows when a question was asked to less than a day; a kid's question reaches the kid's parents at 08:00 in the
  kid's rule zone.
- Quiet nights: immediate pushes wait from 21:00 to 08:00 unless the person turns night pushes on; security news
  pushes at once.

## 14. Circles (decided 2026-12-25; ADR 0018, Model R)

Amends §2 "Adults ... see everyone else's".

- Admins (and a circle's stewards, for its members) make named circles: homes ("Household", with a place and "Where
  parcels go") and kin ("Cousins", "Relatives abroad"). **You see a person if you share a circle with them**; admins see
  everyone; keepers see whom they keep.
- Circles decide Family blocks, person pages, ages, celebrations on the Year, the calendar feed, who can be added to a
  celebration or a draw, suggesting, claiming, asking, reminders, and who may make and see guest links.
- People of a celebration other than a birthday who share no circle see only that celebration's wishes of each
  other, from 60 days before its day to 7 days after. Whoever claimed or chipped in keeps seeing that wish.
- A person is in at most one home. Its parcel note is for grown-ups who share a circle with someone of that home,
  never kids, guests or anyone signed out; no customs line.
- On the day circles ship, one circle "Family" holds everyone, and new people join it: nothing changes until the
  owner shapes them. Someone in no circle sees themselves; admins and hosts are told to place them (a host only in
  circles they steward).

## 15. Kept people and joining (decided 2026-12-25; ADR 0018)

- People without an account (an older relative, a small child) are kept by family members: a birthday (the year
  optional), circles, a list, a place on Family and the Year; no notices.
- When someone signs up with a kept person's name, their keepers and the admins are asked "the same person?"; yes joins
  the two (the kept one's birthday, parents, wishes and circles stay), no leaves them apart.
- Built (slice 4.5): "Add someone" offers "Someone without an account", a grown-up kept by whoever adds them and the
  keepers they name (a child without an account is added as a child); keepers keep their list, birthday and profile,
  answer questions for them and write their thank-yous; they get no notices. A new account whose name matches a kept
  person's on its first visit is asked about on the kept person's page and in the news; the birthday gate waits.
  Yes makes them one person, signed in as the account was; an admin may join any account with a kept person by hand.
- A birth year is optional for everyone; ages show by default, and anyone may hide theirs (a kid too, parents told).
  Hidden, others (the admins too) read the day and month and no age; the person and whoever keeps them read the whole
  date, and a birthday's first date carries no year to the others (slice 4.3: the switch sits beside the birthday, on
  "About you" at `/you` since 4.8; a kid's own change is kept, and from 4.6b their parents are told).
- "Add a child" stays open to every grown-up under "Manage", with the guardian wording (the 2026-12-25 line after §10); the
  child joins the adder's home circle. Whether to narrow it is decided once circles are in use.
- "Add someone" offers a child, a grown-up who signs in (the invitation), or someone without an account. Built (slice
  4.4): under "Manage" and the plus on Family and on Family settings; a child for every grown-up; a grown-up for an
  admin (standalone with their one-time link, under HomersLab through the edge's invitation), and to anyone else why
  not and whom to ask; someone without an account comes with kept people (4.5).
- A kid's parents are shown to everyone who sees the kid and changed by admins, on the kid's page too (slice 4.4). An
  admin reads "What {name} sees" on someone's page: whom they see, where they live, and their language, time zone and
  currency, in words, not as their screen.

- Built (slice 4.7): names. Someone may choose the name they go by in Keepsake (on "About you"; a kid's parents and
  a kept person's keepers choose theirs); everyone reads it, guests too, and the edge never changes it. Anyone may say
  what they call someone they see ("Papa", "Mamie"), and a parent what their kid calls someone: only whoever it is for
  reads it, beside the name and in the sentences and birthday names Keepsake writes for them, and the kid's parents on
  that person's page. Sentences say the reader's word or a first name (the whole name when two share it); headers the
  whole name. Outside Family settings Keepsake says "family", not "household".

## 16. Kids and parent notices (decided 2026-12-25; ADR 0018)

Amends §8 2026-11-25 (M2): kids still see no claims or shares and do not claim.

- A kid may remove, edit, decline, change their birthday, edit their sizes and likes, thank and sign out on their
  own. Their parents are told (on by default, a switch each) and can put things back: a removed wish is kept 30 days
  (one somebody claimed or chipped in for is kept as long as its gift),
  an edit keeps the earlier text, a declined suggestion can be brought back.
- A kid's removal never destroys a gift someone already claimed or bought: the giver's claim stays, and givers are
  told at the morning batch that it is off the list.
- First built (1.13, 2026-12-26): a kid's removal keeps the wish as removed (one still waiting for a parent too), gone
  at once for the kid and everyone without a gift on it; whoever has a claim or a share on it keeps seeing it as it
  was, to give, release or settle it; the kid's parents see "Removed by {kid}" on the kid's page with "Put it back",
  which brings it back as it was, claims included; what the kid already received keeps its thank-you; a kid's edit
  keeps a wish listed, but a kid's new picture still sends it back to a parent (ADR 0013), so that part stays open; a
  parent may correct a kid's birthdate; a kid who grows up keeps their own removed wishes for 30 days. The notices
  (parents, givers) come with 4.6 (ADR 0018).
- Then (4.6a, 2026-12-29): the kid's parents (the admins when none is set) are told at the next tick, each unless
  they turned their kid notices off, with "Put it back" and "Fine" on the notice; whoever has a gift on it is told at
  the morning batch, unless it was put back by then.
- Then (4.6b, 2026-12-29): the same notice tells the parents when the kid changes a listed wish (it stays listed;
  "Undo" brings back what it read before the kid's changes not yet undone, leaving what anyone else changed since), says no to a suggestion ("Bring back"),
  changes their birthday (a parent corrects it on the kid's page), changes their sizes, likes or "Please no" (at most
  once a day, with "Undo"), changes whether others see their age, writes a thank-you, or signs out, everywhere
  too (the kid is asked first, and told that their parents will know). A kid's parents edit a signed-in kid's sizes and likes too.
- A kid sees a suggestion's name and picture only, never who suggested it, its price or note.
- Then (4.6d, 2026-12-29): a suggestion someone made for a kid shows the kid its name, picture, list and how many,
  never who suggested it, its price, the shop's link or the note, nor "most wanted"; their parents and the suggester
  still see all of it. Once the kid says yes it is a wish of theirs, waiting for a parent, and they see it whole but
  for who suggested it, which Keepsake never shows them, even once the suggester becomes one of their parents (but
  for a suggestion said yes to before Keepsake kept where wishes came from, ADR 0018). What
  the suggester wrote is shown as written, so a name or a note (seen after the yes) that says who wrote it gives them
  away.
- Then (5.1b, 2026-12-29; ADR 0019): a kid's own new wish says "Sent!" and who will look; their waiting wishes are on
  their home under "Waiting for a yes", at body size; they are told when a parent says yes or no to one (with the
  word said with a no). Whoever suggested a wish is told of the no (with its word, never who said it) and of the yes
  that lists it, at the morning batch. A listed wish its person or a parent removes stays for whoever has a gift on
  it, who is told at the morning batch, so no promise vanishes silently.
- Then (5.1c, 2026-12-29; ADR 0019): a grown-up suggesting a wish may tick "I'll get it myself if it's a yes" (and
  change it while it waits). The yes that lists it marks it as theirs to give at that moment ("You're getting this"),
  and their morning notice says so. The tick itself is shown to nobody but its suggester: not the person it is for,
  their parents or a guest. After the yes it is a claim like any other: the person it is for never sees it, while
  other givers and a kid's parents do, as they see every claim. A kid suggesting does not get the tick (kids make no
  claims).
- "I'm making or buying something for {name}": free text, seen by the kid and their parents other than the
  recipient; never a claim.
- Then (4.6c, 2026-12-29): a kid writes it on the person's page ("Making or buying for {name}"), sees all of theirs
  on their own page ("About you" since 4.8) and removes them there; whoever keeps the kid (the admins when no parent is set) reads them on the
  kid's page, but one meant for themselves; nobody is told, and nothing of it reaches a claim, a count or the person
  it is for. The line above a list for a kid now points at it.

## 17. Festivals (decided 2026-12-25; ADR 0019)

Amends §3 Celebration "Recurring ones ... come back each year".

- A celebration says **who is celebrated** and who joins in; only the celebrated have a list for it (6.1). Whoever
  joins in gives, may be in its draw and sees it. Switching someone to "joins in" asks first and turns their wishes for
  it into any-time ones. A birthday's own people are celebrated; anyone else a draw kept on one joins in.
- A yearly celebration may move ("Every year, the date moves"): Easter, Mother's Day, a festival that follows a lunar
  calendar. Its date comes, in order, from the host's own entry, the public holiday calendar of the server's country
  and the countries admins add (when egress is on), computed rules, a shipped table, and otherwise the host is asked
  60 days ahead. A date is fixed within 60 days or once a draw exists. Existing celebrations are never converted
  without the host's yes. As built in 6.2c: the server's country is `KEEPSAKE_COUNTRY` (HomersLab's `HOME_COUNTRY`),
  read first; admins add up to 10 more in Family settings ("Public holidays"); the page says "its date from the public
  holiday calendar (Singapore)" for a date one gave.
- The day after: "{name} was yesterday", with what was received and given, for a week. Presets named in the reader's
  and the family's languages.

## 18. Guest links (revised 2026-12-25; ADR 0020)

Amends §2 Guests, §2 Kids "shared outside the household only by a parent's link" and the 2026-12-25 line on links
that end.

- One link for 1 to 8 people, made by a grown-up who shares a circle with each of them; each listed kid's parents are
  told and can stop it. Its existence is seen by its maker, admins, the kids' parents and grown-ups who share a circle
  with someone on it; never by someone on it (save a listed kid's listed parent, below). Each viewer sees only the
  people on it (and its maker) whom they see anyway, and its label only when they see everyone on it.
- When a listed kid's parent is on the link too, the kid's safeguard comes first: that parent is told only about "a
  link to {kid}'s list" and can stop it, and what they are shown leaves out themselves, everyone else on it but
  their own kids, and its label.
  A kid added later brings the same notice to their parents.
- It ends at a time (by default a week after the next celebration everyone on it shares), after a number of visits,
  or both; its maker changes label, language, currency, people and limits later. A visit is a new device: a device
  that holds the link is never counted again. Two devices at most, as before.
- In the link's language and currency, which the guest can switch. Before "Open" the page says who sent it and whose
  lists it holds, without spending anything. A ready message to send (Share, WhatsApp, Copy).
- After the day the guest sees what they gave and its thank-you; a guest is named to the receiver unless they switch
  it off.
- One tap on "I'll get it" takes the gift (slice 1.10, 2026-12-27; the guest has given their name, else the button
  leads to the name field; a group gift, which guests do not chip into, offers no "I'll get it", named or not). A
  sentence says so ("Noted: you're giving Ada “A kite”."), then the day comes as chips: the celebration the wish is
  for (an any-time wish: the person's next), the person's birthday, "I don't know yet" and "Another day" (the
  calendar); "Not me after all" takes it back there. No button waits disabled. For that the page names, at their next
  day within a year and as the person sees them, only the celebrations a listed wish counts for and the person's own
  birthday, named for them alone (a draw link: its own celebration); never another person, a year of birth or an age.
  A wish someone else gives reads "Already taken", never struck through. A member's "I'll get it" keeps the calendar,
  at the occasion's day, with "I don't know the day yet" as a button as large as "Give it on …".
- Guest paths do not change.

## 19. Joining and who waits (decided 2026-12-25; ADR 0020; HomersLab)

- The welcome has three doors: sign in, new in the family, and "got a link". The waiting, approved and invited pages
  are Keepsake's (`/welcome?s=…`), in every language.
- Another adult of the edge's hosts group invites and approves, as before only from home; a host is not a Keepsake
  admin. The applicant gets a mail when let in; a denied one is not told.
- Keepsake shows admins and hosts who waits (first name and sign-up day only, dropped on decision and after 30 days),
  from a roster the home server pushes over its internal network; a host may place an applicant only in circles that
  host stewards, any other circle waits for an admin.

## 20. What leaves the box (decided 2026-12-25; ADR 0016, 0019, `docs/security.md`)

Everything below goes through the one egress client, behind `KEEPSAKE_EGRESS` and its own switch, with the generic
client name `Keepsake/<version>`. With egress off nothing is sent: original prices only, typed or computed dates.

| Feature | Request | What the other side learns |
|---|---|---|
| Rates (`KEEPSAKE_RATES`, `KEEPSAKE_RATES_HOST`) | one a day, all of the ECB's rates against EUR, one fixed host (`api.frankfurter.dev`; slice 3.2) | the home's address and the client name; not which currencies the family uses |
| Holiday calendars (`KEEPSAKE_HOLIDAYS`, `KEEPSAKE_COUNTRY`; slice 6.2c) | one per listed country, about monthly, to Google's public holiday calendar of that country (ICS) | the home's address, the client name and the countries listed; no names or dates of birth |
| Push | as today | unchanged: the payload stays `{"v":1}` |
| Shop pages | as today (ADR 0011) | unchanged |
