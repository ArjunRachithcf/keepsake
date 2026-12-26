# ADR 0012: Calendar links

Status: accepted, 2026-12-25

## Context

People keep their days in their own calendar. Calendars follow an address (iCalendar, RFC 5545): they read it again by
themselves, from the device (Apple) or from the maker's servers (Google, Outlook), and send no cookie and no header of ours.

## Decision

- **One link per grown-up**, `/api/calendar/<token>/keepsake.ics`. The token (256 bits) is all it needs, so it has to be
  in the address; it is stored as its SHA-256, shown once, and left out of Keepsake's own log. It opens these dates and
  nothing else. A new link ends the old one, Stop ends it, and it goes with the person. Kids make none.
- **What it shows is decided when it is read, as its maker**: the same rules as the pages (`days.ts asSeenBy`), so a day
  or time kept from whoever's birthday it is leaves their calendar byte for byte as it was.
- **Never**: wishes, prices, claims, draws, ages. "Gift day" is the one hint of giving, off until asked for, and one entry
  per day however many gifts, with nothing that leads back to a wish.
- **Each time a celebration comes is an event of its own** (last year's, this, and two ahead) instead of a rule that
  repeats with exceptions: a moved day is that event's day, under the same id, which every calendar understands.
- **The answers leave the API's seam** as `{ ics }` from the view layer, checked as every answer is, then sent as their
  text: only routes declared `calendar` do so.
- **Under a home server's edge no link is made** (409) and none answers, until whoever runs it says the edge lets
  `/api/calendar/*/keepsake.ics` through (`KEEPSAKE_EDGE_CALENDARS=homerslab-calendars-v1`, `contracts/edge-paths-v1.md`,
  2026-12-25). One celebration as a file works either way.

## Consequences

- Whoever has the address reads the dates, and a proxy in front of Keepsake may log it: the page says to keep it to
  yourself and shows when it was last read.
- Signing out everywhere does not end the link, since calendars do not sign in: Stop does.
- Google and Outlook read it from the internet; on a home-only Keepsake only devices at home follow.
- How soon a moved day shows is the calendar's choice; Google can take a day.

**Amended** (2026-12-25): the feed is written in its maker's language (ADR 0015); its entries carry a celebration's
own place and zone when it has one (ADR 0017); it lists only people its maker sees (`sees`, ADR 0018); and a yearly
celebration whose date moves is written as each year's event, without `RRULE` (ADR 0019).
