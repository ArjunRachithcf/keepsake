# ADR 0008: Anonymous questions

Status: **Proposed** · 2026-11-25

**Decision**: A giver can ask a person one anonymous question about their wishes ("Leather or cotton gloves?"). One
question, one answer, no chat. The asker is never sent to the person.

- **Timing**: questions are delivered to their person in one morning batch (08:00 household time), never right after
  they are asked, so the moment a question arrives can't point at who was online.
- **Who sees the answer**: everyone giving to that person (the household's adults and guests with a link to them);
  the question shows without its asker to everyone, the asker included sees it marked "yours".
- **Storage**: the asker is kept (so the asker can find it and so it can be removed) but only `viewFor` reads it, and
  never for the person asked (ADR 0003's tests cover it).
- **Limits**: a few open questions per asker and person; the person can decline or answer with a wish instead ("Add a
  wish instead"); admins can remove an abusive question without learning more than the person did.
- Kids can be asked; their parent sees the question first, like a kid's wish.

**M4, decided by default (2026-11-25, open to change)**:

- **The batch** is 08:00 household time on the day *after* a question is asked, so the sheet can always say "gets it
  tomorrow at 8:00". Computed when read (`deliver_at`); until then only the asker sees it, and everyone else's
  answers are byte for byte those with no question. Ids are random, not ULIDs, so an id carries no time.
- **Who asks**: grown-ups and guests. Not the person, not a kid's own parent (they keep the list), not kids (they make
  no gifts in M4, as for claims).
- **A kid's questions** go to the kid's parents, who answer, decline or add a wish for the kid. The kid does not see
  questions (passing one on to the kid is left for later).
- **Limits**: 3 open questions per asker and person, 30 delivered open ones per person (only delivered ones count:
  everyone giving sees those, so the refusal says nothing about questions on their way; review of PR #11).
- **Kids** see no question at all, not even one answered for them (a 404 on every route, as for none).
- **Declined** questions are shown to their asker only ("they'd rather not say"); everyone else sees nothing.
- **Taking back**: the asker until the batch; after it only an admin removes one, audited as who removed which.
- **Storage**: only `questions/questions.ts isAsker` reads the asker, comparing it with the caller; nothing returns it.

**Amended** (2026-12-25): a question arrives at 08:00 in the asked person's time zone, not the household's (ADR
0017). Named questions sit beside anonymous ones, and an answer is told at once to everyone who can see it (ADR 0019).
Only anonymous questions count toward the 30 per person: a named one is delivered at once but hidden from the other
givers until answered for everyone giving, so counting it would tell them it exists (5.6 review). Named ones are
still held by the 3 per asker and person. "Nothing returns it" (Storage) holds for anonymous questions: a named one's
asker is read by those who answer for its person (`readsAsker`), and `toldOfAnswer` compares it to tell its asker of
an answer kept for them.

**Amended** (2026-12-27, slice 1.12): admins read when each person last opened Keepsake (`Person.opened`), so that
answer must not move with a visit either. It is judged as of the start of the week (Monday, UTC) on the visits before
it, and turns for everyone at once on a Monday: never at the visit, nor 30 days after it to the hour. The batch hides
the hour a question was asked; this keeps an admin to the week of a first visit or of a return after 4 whole weeks.
Open to change: a month in place of the week, if the owner prefers less for the admins to read.
