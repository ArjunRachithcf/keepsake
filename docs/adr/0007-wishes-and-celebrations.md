# ADR 0007: Wishes first, celebrations as the logic

Status: **Proposed** · 2026-11-25 · revised 2026-11-25 (past one-off celebrations)

**Context**: v0.1 had one list per person with the occasion as a note. The design rounds (2026-11-24) put wishes
first and celebrations behind them: a celebration is not the main screen, but a wish can belong to one.

**Decision**: A wish belongs to its person and is **for one celebration or for any time**. There are no list objects:
a person's list for a celebration is computed: their wishes for it plus their any-time wishes. A wish given once is
gone everywhere (for everyone but its person until the celebration is over, ADR 0003).

- Celebrations are household objects with a date, place, poster and people; birthdays and Christmas recur yearly (a
  wish for "My birthday" follows to next year's if not given).
- Once a **one-off** celebration's day has passed (in the household's time zone), its wishes that were not given are
  for **any time** (decided 2026-11-25, PR #8 review): they stay on the person's list instead of dropping out of every
  chip. A yearly one rolls on to its next date and keeps its wishes.
- **Celebrated on another day** (2026-12-25): a yearly celebration's row says which of its days moved and where
  (`moved_for`, `moved_to`), for that one time; a one-off's own date moves. The question, its days and answers are
  `day_plan`, `day_option`, `day_answer`. Its own day changed, or birthdays merged, clears them. A plan hidden from a
  birthday's own person exists beside one they may make, and every read of theirs goes through `asSeenBy`.
- **Birthdays** (2026-12-25): a person's birthday is a yearly celebration marked as theirs, and stored nowhere else, so
  the two cannot disagree: setting it makes the celebration, and a new day moves it. **Only the person sets
  theirs**, and everyone does: the app asks for the whole date before anything else, right after the passkey at sign-up
  or at the next opening. A parent sets it for a kid who has never signed in. It is not cleared or removed. One made
  by hand before (yearly, called a birthday, named after them alone, or theirs alone on that day) becomes it. It stays
  yearly and theirs: nobody can be added to it, so nobody else's wishes are on it, and it has no draw. Two people born on
  the same day have one each and may **make them one** (`merged_into`), once both agree (2026-12-25): one asks (`birthday_ask`), the
  other says yes; for a kid a parent does, and no admin decides it for them. Then both people and
  their wishes are in it, and it splits again when asked or when one of their days changes. Others still
  suggest a wish for it, which its person approves. The year of birth gives the
  age they turn and is shown to the household only, never to guests.
- Someone taken out of a celebration, or a removed celebration, leaves their wishes for it as any-time wishes.
- Filtering by celebration (the chips) is a view over wishes, computed after the surprise filter.
- Moving a wish to another celebration or to "any time" keeps its claims.
- **Consequences**: no "list" table to keep in sync; share links point at a person (all their wishes) or at a draw
  (that celebration's list of the drawn person).

**Amended** (2026-12-25, ADR 0019): a celebration says who is celebrated (`celebration_person.role`: only they
have a list for it; the others join in), and a yearly celebration may be movable (one date per year, from the host,
a public calendar, computed rules or a shipped table). ADR 0017: "the household's time zone" above is the rules'
clock (`houseDay`); what a reader sees as today is their own (`myDay`).

**Amended** (2026-12-26, ADR 0018, slice 1.13): a kid's parents (the admins when none is set) may set or correct the
kid's birthdate whether or not the kid has signed in; a grown-up's is still theirs alone.
