# Keepsake: product spec (v0.2 draft, 2026-11-25)

## 1. Purpose

Keepsake keeps a family's **wishes**, the **celebrations** they are for, and the family's **draws** ("draw names"),
and keeps every surprise **on the server**: the person a gift is for never receives who claimed, bought or chipped in
for it, the ideas others keep for them, who asked them a question, or who drew them. Not just hidden on screen: absent
from every response they can get (ADR 0003).

Security comes first, then polish, then features (ADR 0006, `docs/security.md`). A HomersLab catalog app and a
standalone app (ADR 0001), with an iOS-like interface in HomersLab's design language (§4).

Why our own app: the household tried Wishlist (cmintey/wishlist) on 2026-11-24. Upstream hides claims on screen only
(its list data and live updates carried every claim; reported as cmintey/wishlist#867 with a fix in #868), has no
draw names (#797 open), reads none of its security settings from its environment and makes the first visitor its
admin. Lessons kept in §10.

## 2. People

- **Household**: from HomersLab (or the standalone household). Roles: admin, adult, kid.
- **Adults** keep their own wishes, see everyone else's, claim and chip in, keep ideas for others, ask anonymous
  questions, host celebrations and manage kids' wishes.
- **Kids** sign in and make wishes; a parent approves each before others see it. Kids never see claims on their own
  wishes. Kids don't draw names unless the celebration's host turns it on. A kid's wishes are shared outside the
  household only by a parent's link.
- **Guests** (people outside the household: a godmother, cousins) never get an account. Two kinds of link (ADR 0009):
  - a **share link** to one person's wishes, made by another grown-up of the household (a kid's: a parent), never
    by the person, since it shows what is taken: view and claim with a name;
  - a **personal draw link** to one celebration, made by its host: the guest joins that draw, sees their own person
    and that person's wishes for it; it expires when the celebration is over.

  Both revocable, hashed at rest, the token in the URL fragment. Guests see claims like any giver, never their own.

## 3. Core objects

| Object | Meaning |
|---|---|
| **Wish** | Belongs to the person it is for. Name, optional link, price (household currency, no default), quantity, note, *most wanted*. **For one celebration or for any time** (ADR 0007). Added by the person, a manager, or as a suggestion by anyone |
| **Celebration** | A date gifts are given for: Christmas, a birthday, the cousins' exchange. Name, date, place, poster, people. Owns the draw if it has one. Recurring ones (birthdays, Christmas) come back each year. A person's **birthday** is their yearly celebration: everyone sets their own whole birthdate when they sign up, and nobody else can (a parent does for a kid who has never signed in). Two on the same day are two celebrations, which may be made one and split again (ADR 0007) |
| **A celebration's list** (for a person) | Their wishes for that celebration plus their any-time wishes. A wish given once is gone everywhere |
| **Suggestion** | A wish someone else adds for you: you approve or decline it |
| **Idea** | A gift idea an adult keeps **for** a person, shared with the other givers, never shown to that person |
| **Claim** | "I'll get this": who, how many, then *bought*, then *given*. Seen by everyone except the person it is for |
| **Group gift** | A wish several people chip into: target, each one's share. Like claims, never shown to the person it is for |
| **Profile** | Sizes, likes and a "please no" list, kept by the person, dated ("sizes from October") |
| **Question** | An anonymous question to a person about their wishes: one question, one answer, no chat (ADR 0008) |
| **Draw** | Part of a celebration: budget, participants, exclusions (host only, both ways), optionally "not last year's person", *draw together* time, reveal date or never (ADR 0004) |
| **Assignment** | One giver → one receiver in a draw. Each giver sees only their own receiver until the reveal (ADR 0004) |
| **Thank-you** | After a celebration, the person thanks the givers who chose to put their name on the gift |

## 4. Screens (design canvas, round 3)

Three tabs, floating glass tab bar: **My wishes · Family · Celebrations**.

- **My wishes** (home): the next celebration ("Christmas in 30 days, your draw is ready to open"), celebration chips
  (All · Christmas · My birthday · Any time) filtering the list, questions waiting for an answer, "Add a wish for
  Christmas" rows, suggestions and a kid's wishes waiting for a parent.
- **New wish**: name, link, price, **For** (a celebration or any time), most wanted, note.
- **Family**: grown-ups, kids (with wishes to approve), guests' links. A person's page as a giver sees it: your draw for
  them, their sizes and likes, celebration chips, claim / chip in / mark bought, their answers, ideas for them,
  "Ask" and "Remind me".
- **The year**: every celebration on its month, a year from this one, what everyone shares beside each person's own day
  (dates, "2 waiting for your yes", "Names to draw"), and past ones; a celebration's page: the sealed draw ("Hold to open
  your draw", hide again), everyone's lists, everyone's state ("4 of 6 opened their draw"); new celebration (the host): date,
  place, draw names, budget, draw together, who shouldn't draw whom, reveal date, kids draw too, people, invite a
  cousin by link. A celebration keeps its poster in the API; the screens no longer show one.
- **Guest page** (browser): a share link or a draw link, with the guest's name before any claim.
- **Welcome** (HomersLab, signed out): opening Keepsake before signing in shows Keepsake's own page, the logo and what
  Keepsake is, and a "Sign in" button that goes to the edge's sign-in, named as the edge names itself (`KEEPSAKE_EDGE_NAME`, Homeward by default), and back home. Links deeper in still go straight
  to the sign-in and back to where they pointed. ADR 0014.

Look: iOS 26 on phones: ground `#F2F2F7`, inset grouped lists, large titles 34 px, rows 17 px, secondary 15/13 px,
glass tab bar and buttons, spring animations, reduced motion honoured. The 17/34 phone sizes become HomersLab's
design tokens for all its apps (decision 2026-11-24). Installable (PWA). Logo: the Kept Orb (decision 2026-12-24).

Motion (decision 2026-12-25). Every movement has a plain way beside it (a tap, a button, the arrow keys), none plays
under reduced motion, and none stops the page from scrolling: only the two lines of a row take the finger for themselves.
- The logo: on the pages before an account the K catches its orb and the name rises; the orb slips out and back in while
  something loads; the small mark's orb hops when tapped.
- The draw opens on a hold (the orb grows, the name springs out of it) or a tap; let go early, it stays closed.
- A wish slid to the right is "I'll get it": it asks for the day, as the button does, and claims nothing before.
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

In-app and Web Push (ADR 0010). A push says only "Something new in Keepsake": never a gift, a wish, a giver, a person
or even what kind of thing, so a lock screen and the push service give nothing away; the app shows what is new ("Your
draw is ready", "Leo answered your question") once opened, as the person. Questions, reminders and reveals come in the
08:00 batch (ADR 0008). "Remind me" sends one a set number of days before each of a person's celebrations; a
celebration's own people hear of it a week before.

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
  visible to everyone giving to that person.
- **iOS type sizes** (17 px rows, 34 px titles) on phones for all HomersLab apps.
- Decided by default: the draw is opened in the app; a push never says the name.

2026-11-25: logo A, the Tied K. Replaced 2026-12-24 by the Kept Orb: a K whose arms hold a violet circle, the new
look's own shape; the icons stand on deep teal.

2026-12-24: "Share the cost with others" (a group gift) is on the list only for wishes of 100 or more in the
household's currency; for the others it is inside "I'll get it".

2026-11-25 (M2, decided by default, open to change): kids see no claims or shares of anyone and do not claim; givers
see who chipped in, whether it is enough and their own share, never each other's amounts nor the total (Gate,
2026-11-26: with two sharers the total less your own is the other's; and a refusal for going over the target would let
a giver find it, so only a share alone is kept within the target); a wish
is either claimed or a group gift, not both; the person learns a gift was given on the day after the latest of the
occasion kept when it was marked given, the wish's current occasion and the day it was given, so the reveal only ever
moves later, and once revealed it stays revealed (ADR 0003); a giver who leaves the household takes their claims that
are only claimed and their shares of group gifts not yet given along, and leaves bought and given ones behind, unnamed.

2026-11-25 (M3, decided by default, open to change; ADR 0004): one draw per celebration and year; the host picks who
draws from the celebration's people, at least 4, under rules that let nobody work out another's person; while a draw
is secret, gifts between its people name no giver to anyone but the giver; a drawn draw's day only moves later; the reveal is a day after the celebration or never; re-draw after
someone opened theirs only before the day and not once a gift is bought since the draw; a re-draw is told in the app
(everyone opens theirs again), by push from M5; a celebration without a host has its draw run by an admin.

2026-11-25 (M4, decided by default, open to change; ADR 0005, 0008, 0009): a question reaches its person at 08:00 the day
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
After its second review: a link opens on one device (the first exchange spends it, the session lasts as long as the
link, another device is told it was opened elsewhere, its maker sees "opened"); a guest session left in a browser
never opens with a household session it is not for.
After its third review: one browser keeps every link it opened (a device cookie; each guest request names its link);
a link's managers give it a new address (the same guest, place, pair and claims); the guest page sends nothing until
Open; a guest session ends after 30 days unused and at a household sign-in in that browser.
After its fourth review: only whoever may make a link now gives it a new address (a draw link: whoever runs the draw),
and a new address shows (in the list, and on the guest's page with when the earlier one was last used); the device
cookie is __Host- and gets a fresh value at every first exchange.

2026-11-25 (M5, decided by default, open to change; ADR 0010, 0011): notices are pointers built when read, made only
from what their person may know; every push is one fixed encrypted message, sent after the answer, to known push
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

2026-12-24, the look (approved by the user on mockups, teal with violet): three places named Wishes, Family and Year in
one bar, at the bottom of a phone with a plus, on top of anything wider. Wishes says how long until the next celebration,
then a block of colour per list with its number; each list is a page (`/wishes/<celebration>`, `/wishes/any`), as are
gifts received and given. Family is a block per person, whoever has their own day next first. Violet is someone's own
day, the teals are shared celebrations and any time.

Decided by default (open to change): a giver chooses, per gift, whether the person learns their name after the
celebration (for thank-yous); exclusions are seen by the host only; the reveal date is the host's choice, "never" by
default.

## 9. Not in scope

Buying, payment, shop integrations, price tracking, public registries for strangers, chat.

## 10. Lessons from Wishlist (2026-11-24)

- Hide on the server, not in the interface; test the raw responses (page data and live updates) as the owner.
- Never let the first visitor become admin; never let a security setting live only in an editable database row.
- A sign-in through the identity provider must work on an empty install (Wishlist's first OIDC sign-in looped).

2026-12-25, decided by Arjun: any grown-up adds a child from Family (`POST /children`), under HomersLab too, and is one of
their parents; the form says it is for parents and legal guardians only, and nothing is added until they confirm they are
one. The child has a birthday from the start. A parent, not only an admin, makes and cancels their kid's sign-in link.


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

**Starting a celebration** (approved by the user on mockups, 2026-12-25). It has a place where it will appear: a slot
under "Together" on the Year, beside "Birthdays come by themselves". The plus makes a celebration there; on the front
page and the family's it asks "a wish or a celebration?"; on a list, a person or a celebration it stays the page's own
wish, in one tap. Kids make none, and their plus adds a wish. With nothing planned together the front page offers it to
grown-ups. A new one starts with only whoever makes it; one tap ticks everyone, the adults or the kids. It lands on its
page with what comes next (wishes, the draw); "Not sure of the day?" comes after the lists.
