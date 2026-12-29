# ADR 0010: Notices, Web Push, reminders and thank-yous

Status: **Proposed** · 2026-11-25 (M5, decided by default, open to change)

**Context**: spec §6 asks for in-app notifications and Web Push that never name a gift, a giver or a drawn person;
ADR 0004 promised a push for a re-draw; ADR 0008 put questions in a morning batch; spec §3 has thank-yous. A push is
seen on a lock screen, passes through a push service run by someone else, and its arrival time is a signal of its own.

**Decision**: What is new for a person is a **notice**, a pointer kept in Keepsake; a **push** only says that
something is new.

- **A notice is a pointer**: its kind and what it is about (a celebration, a question, a thank-you) and a day, never
  its content. `GET /api/notices` builds each with `viewFor`, by the rules every other answer follows, when it is read;
  one that points at nothing the person may see any more is left out. Its id is a hash of (person, kind, subject,
  day): the same notice is made once, and no id carries a moment.
- **Only what the person may know makes a notice**: a question that reached them (a kid's: their parents), the answer
  to their own question, names drawn, drawn again or cleared in a draw they are in, a celebration a week away (its
  people), "Remind me", a draw's reveal date (its people and host), gifts that reached them (after the occasion, as
  `thanks` shows them), a thank-you for a gift they gave, a reset of a sign-in (Gate routes M1, re-attack B1: asked
  and done, to its person, the other admins, the people of their open draws and a kid's parents, with who asked, `by`;
  pushed at the next tick, not held for the batch: the person's warning comes before anything is reset, it is about
  them, and the set told is the draw's, which its people know). Gate re-attack 2: someone became an admin (everyone
  else, at the batch: C1), someone else signed you out everywhere (you, at once: C2), the target of a group gift you
  chipped in to went up (its other sharers, at the batch: Q3). Never a claim, a share, an idea, a question on its way or its
  asker, someone else's reminder, or a pair. The twin-household matrices of M2–M4 read `/api/notices` after running
  the batch, and count the pushes each person was sent, so a notice or a push that followed a hidden thing fails them.
- **A push is one fixed message**: `{"v":1}`, encrypted (RFC 8291, aes128gcm, padded) for every device, so the push
  service sees the same few bytes each time; the service worker shows "Something new in Keepsake" and nothing from
  the push; Keepsake opens on My wishes and reads the news through the API, as the person. One topic (`keepsake`), a
  day to live: a push not yet delivered is replaced, not stacked.
- **A queue, on a fixed tick** (PR #12 review, L6): the request that causes a notice only hands the queue who and
  what, as one durable row (`pending_notice`, the same work however many are told; second review, N-M1); the queue
  turns the rows into notices and encrypts and sends the pushes every 30 s (plus up to 30 s of jitter), so
  neither an answer's time nor the moment a push arrives depends on, or points at, the request that caused it. Pushes
  go only through the egress client (ADR 0011) and only to a known push service (Google, Mozilla, Apple, Microsoft): a
  subscription's endpoint is checked when it is made, so a subscription cannot point Keepsake at the household's
  network. A stop (SIGTERM) arms no further tick, waits at most 2 s for pushes being sent, and makes what is pending
  into its notices before it ends. A person's `pending_push` row goes only once each of their devices has been tried
  (issue #13), so whoever a stop or a crash caught before that, the device being sent to included, is pushed again at
  the next start; a device already reached may get a second push, which says nothing new. After a crash, both are
  still there. The pending row is written in the transaction of the change it belongs to. A
  row that fails is logged by its id and kind only, tried again after 1, 2, 4 … minutes (at most an hour) and set
  aside after 8 tries; it never holds up the others (third review, L1–L4). A row set aside is kept 14 days after its
  last try, long enough for whoever reads the log to look at it, then pruned with the people it names (issue #13).
- **What a push service answers** (L4; only its status is read, the body is never parsed): 404 or 410 drops the
  subscription; 429 backs that service off for 1, 2, 4 … minutes (at most an hour; its other pushes wait and are sent
  then; their people stay in `pending_push`, so a crash meanwhile loses nothing, and their devices already reached are
  not pushed again by that process), and after a day of 429s the pushes waiting for it are dropped (PR #14 review); a 5xx, a timeout or our own failure never drops one; another 4xx drops it only after 3 days of
  failing. **What can still be lost** (accepted): a push a service failed with a 5xx or a timeout, or accepted and
  never delivered, is not tried again; its notice is still in the app, read at the next open.
- **Kept in step** (M2, L7, N4): the app sends its subscription again at every start and whenever it is shown again, so
  a session that ended takes the subscription only until the next start. It does so only for the person who turned
  the switch on in that browser (kept in `localStorage`), and marks it `sync`: a sync never moves a device from one
  person to another (second review, N-M2), so on a family computer the next person to open Keepsake does not take
  the notifications; only turning the switch on does. Sent again with the same keys, a subscription keeps when it was
  made and since when it fails; one made for an earlier VAPID key is ended
  and made again; and a subscription its device has not sent again for 30 days goes.
- **The VAPID key** is kept like the sealing key (ADR 0004): `KEEPSAKE_VAPID_KEY` or `_FILE`, under HomersLab a secret;
  standalone makes `keys/vapid.key` once (0600), never in `data/`; base64 or base64url, read as the sealing key is.
  Without it, or with `KEEPSAKE_EGRESS=off`, there is no push; the notices still show in the app.
- **The VAPID subject** (`sub`, sent to the push services with every push) is `KEEPSAKE_VAPID_SUBJECT` (mailto: or
  https:) if the admin sets one, else `mailto:keepsake@example.org`, a reserved domain that names no household (PR #12
  review, L2). The origin is never sent: it would tell Google, Mozilla, Apple and Microsoft whose Keepsake this is. A
  service that wants a real contact gets one only if the admin gives it.
- **A device's subscription is its session's** (standalone): signing out, or a lost device's sessions ended, ends it,
  so a family computer someone signed out of gets nothing more for them. At most 10 devices a person.
- **The morning batch** (ADR 0008's 08:00, household time): questions that reached their person, celebrations a week
  away, "Remind me", reveal dates and gifts received, and the answers to questions and the thank-yous written since
  the last one (`BATCH_KINDS`), for everyone at once. It runs once a day (`job_run`); a server that was off at 08:00
  runs it at its next start that day, catching up a week of questions, reveals and thank-you prompts (and any
  reminder whose celebration has not come yet, below); a batch that fails is tried again 15 minutes later while it is
  still due (L8).
- **Who is pushed says nothing either** (Gate surprise H1, 2026-11-26). The earlier reasoning, "only the person told
  could learn anything from their timing, and they know it already", was wrong: the one who **caused** the notice
  knows the moment they acted. Robin thanks for a gift whose giver stays hidden from her for good, and half a minute
  later exactly that giver's phone says "Something new"; she answers an anonymous question and only the asker's phone
  does, or nobody's when a guest asked. So answers and thank-yous wait for the next batch (their pending row is still
  written in the change's own transaction), and at each day's batch **every subscribed device of the household is
  pushed, news or not** (cover): which phones light up at 08:00 is the same whatever anyone did, so it no longer
  points at who gave, who asked or who keeps a "Remind me" about whom. Only draws are still told at the queue's next
  tick: they go to all of a draw's people but its host, who already knows who is in it. Accepted: an answer or a
  thank-you reaches its reader up to a day later, and every device gets one push a day.
- **"Remind me"** (`PUT /api/people/{id}/reminder`): 1 to 60 days before each of that person's celebrations, at the
  batch; the caller's own, never about themselves; `PersonPage.reminder` shows only the caller's, so nobody learns
  who keeps a reminder about them. A celebration's own people are reminded a week before without asking.
- **Thank-yous** (`PUT /api/wishes/{id}/thanks`): once a gift has reached its person (it is in their `thanks`), the
  person, or a kid's parent with the kid, writes one thank-you for it, once. It goes to every household giver of it,
  named or not; a giver reads it in `GET /api/home` `thanked`. Its writer is never told who received it: the answer
  and every later read are the same whoever gave and however many did (`test/notices.test.ts`). Before the gift
  reaches its person the route is the 404 a wish without a gift gets. Guests who gave get no thank-you (they have no
  inbox; the household can tell them in person).
- **Guests** get no notices and no push (they have no account).

**Consequences**: a few new tables (`notice`, `push_subscription`, `reminder`, `thank_you`, `job_run`); one egress
client in the server (ADR 0011); the service worker (`apps/web/public/sw.js`) also keeps the offline shell, and never
touches `/api`. Accepted: the push service learns when a device gets something (not what); a push can arrive while
the screen is unlocked next to someone else, and says only "Something new". Under HomersLab a subscription has no
Keepsake session to end with: it ends when the person turns notifications off on that device, the browser drops it,
or the app has not been opened on that device for 30 days. HomersLab's edge never tells Keepsake that someone left
(Homeward has no household API or removal call yet, #86), so a request through the edge is the only sign of
membership: each one marks its person seen (`person.last_seen_at`, at most once an hour), and nobody unseen for 30
days is pushed, cover pushes included (Gate surprise L5). **The gap, accepted until Homeward #86**: someone removed
from the household keeps getting "Something new" on their devices for up to 30 days.

**Amended** (2026-12-25): the morning batch and its cover push run at 08:00 in each time zone of the household, all
devices of a zone together; immediate pushes wait from 21:00 to 08:00 unless the person turns night pushes on;
security kinds push at once (ADR 0017). The two strings the service worker shows are in the person's language,
stored by the page; the push stays `{"v":1}` (ADR 0015). Answers are told at once (ADR 0019).

**Amended** (2026-12-27, slice 1.6): a reminder is told at the first batch from its lead time to the day before the
celebration, not only on the exact day, so one set when the day is already nearer, or a batch missed, still comes the
next morning; never on the day itself. It is made once each time a celebration comes: its id holds the celebration's
day, while the notice is kept on the day it is told (it lists with that day's news; `Notice.on` still gives the
celebration's day). Its id names nobody: one notice for each person and time a celebration comes covers their own
week and all their "Remind me"s about its people, told by the longest lead and named after that one; a celebration
moved after it was told lists once, as the newest. The first batch of that release sent once every reminder whose
lead time had already begun. Setting a "Remind me" answers when its next reminder comes (`Reminder.next`: which
celebration, its day, the batch that tells it, the longest of those leads counted). While the owner's draws are
sealed after a sign-in reset, their "Remind me"s about the people of those draws are sealed too (Gate re-attack 2,
Q2): they tell nothing, count for no lead and make no time told, and a notice told about such a person before the
reset is told again, as theirs, by whatever else reminds them of that time; once they confirm, a sealed one still
inside its lead time comes at the next batch (PR #58 review). A notice whose celebration was moved since to a day
before it was told, or further on than the longest lead (60 days), is dropped rather than read as a later time.
A notice is "new" for 7 days at most, and following one marks it read (`POST /api/notices/read` with its `id`); a
`draw` notice carries `opensAt`, when everyone opens theirs, while that is still to come. Every kind leads somewhere
in the app (`notify.tsx`).

**Amended** (2026-12-27, slice 1.12): standalone marks `person.last_seen_at` too, at each request of a person's
session (at most once an hour), for the admins' Family settings; sessions still decide who is pushed there, since one
idle for 7 days ends, and its device's subscription with it, long before the mark is 30 days old. Under HomersLab
nothing changes.

**Amended** (2026-12-29, slice 4.6a, ADR 0018): two more things a person may know make a notice. `kid_did`: a kid of
theirs did something alone (first, removed a wish), to the kid's parents (the admins when none is set) whose
`kid_notices` is on, at the next tick, which tells nothing of a gift since it goes alike whether or not anyone gives the
wish. `claim_lost`: a wish they have a gift on left its kid's list, to its givers, a batch kind (`BATCH_KINDS`), never
at the next tick, so the kid who removed it cannot see whose phone lights up. At most 10 `kid_did` from one kid reach a parent a
day, and `GET /notices` keeps its 100 newest only after dropping those that point at nothing, so notices nobody may see
never push the others out of the list (4.6a review).

**Amended** (2026-12-29, slice 4.6b, ADR 0018): `kid_did` tells more things a kid did alone (`Notice.did`): a listed
wish changed (`was`: its earlier name), a suggestion said no to, the birthday, the profile, the age switch, a
thank-you, signing out (`POST /me/signing-out`, which the page calls before signing a kid out; standalone, the
server also tells from a kid's own sign-out and "Sign out everywhere", once for one sign-out). A change to a wish or
to the profile is told once a day and can be undone from the notice (`POST /notices/{id}/undo`). A kid's thank-you is
told to the same parents at the next tick whoever gave, so it shows nothing of a gift; the givers' `thanked` stays a
batch kind.

**Amended** (2026-12-29, slice 5.1b, ADR 0019): suggestion outcomes make four more notices. `suggestion_declined` and
`suggestion_approved`, to whoever suggested a wish, are batch kinds (`BATCH_KINDS`), never at the next tick, so the
suggester's phone lighting up does not show whoever watches a yes or a no who suggested it; `wish_declined` and
`wish_approved`, to a kid whose wish waited for a parent, go at the next tick. Neither no is made into a notice before
it is two minutes old (a pending row may carry `next_at` from the start; a batch kind not due at a batch waits for the
next one). `claim_lost` now also tells the givers of a listed wish its person or a keeper removed, which is kept for
them while their gift holds it.

**Amended** (2026-12-30, slice 5.6, ADR 0019, the owner's answer to open question 4): an answer to a question is no
longer a batch kind. `answer_posted` goes at the next tick to everyone who reads the answer but those who answer for
its person: for an anonymous question the same people whoever asked, so whose phone lights up after an answer points at
nobody, which is what the batch was for. A named question (delivered at once) makes `question` at the next tick too.
`answered` stays a batch kind for a "rather not", which its asker alone reads.
