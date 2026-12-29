# ADR 0015: Languages

Status: accepted, 2026-12-25 (decided by the user: "any language, a setting on every interface that persists").
Built in slices 0.4, 0.5, 0.7, 2.1–2.7 and homelab 8.1. Amends ADR 0010 (the push text).

## Context

Keepsake speaks English only: about 280 sentences are written into the components, the server writes English into
refusals, birthday names and the calendar feed, and dates and prices are formatted by hand. The first catalogues are
English, French, German, Hindi and Malayalam, and an older relative opening a guest link should not meet a word they
cannot read. Sign-in, the waiting page and invitations belong to the edge (Authentik under HomersLab), whose own
screens Keepsake does not draw.

## Decision

- **The first languages are English (`en`), French (`fr`), German (`de`), Hindi (`hi`) and Malayalam (`ml`).** These
  five codes are the whole list a language setting accepts (`/api/me/settings`, a kept person's settings, a guest
  link, `PATCH /api/guest`); anything else is refused. Adding a language adds its code to that list (`LANGUAGES` in
  `@keepsake/contracts` and `Language` in `openapi.yaml`, which a type check keeps equal) and one catalogue file. `en` formats as `en-GB` (day first,
  24-hour).
- **Catalogues, not literals.** A workspace package `@keepsake/i18n` holds one catalogue per language
  (`locales/en.ts` is the typed source; the others must have the same keys and placeholders). Messages are whole
  sentences with named placeholders in an ICU subset: placeholders, `plural`, `selectordinal`, `select` and tags for
  emphasis or links. No sentence is put together from pieces. A key may have a `@kid` variant, used when the reader is
  a kid. French has a `{name, de}` filter (de Anne → d'Anne). From slice 0.4 every new string is a key, with EN and FR
  in the same PR; the extraction sweep (2.1–2.4) moves the old ones; `no-literals.test.ts` keeps them out.
- **Address forms.** Adults are addressed respectfully, kids familiarly: French "vous" / "tu"; German "du" for
  everyone (a family app); Hindi "आप" / "तुम"; Malayalam "നിങ്ങൾ" / "നീ". No sentence agrees in gender with a person,
  since Keepsake does not store one: sentences are written around it. "Keepsake" stays in Latin letters in every
  language. `docs/i18n.md` is the translator's guide.
- **Native check.** The picker marks a language "beta", not hidden, until it is ready (`READY` in `@keepsake/i18n`:
  the screens are in it), which includes French until the extraction sweep (2.1–2.4) completes it. A language that no
  native reader has checked on the screens stays beta even once ready: German, Hindi and Malayalam stay beta until
  such a reader has gone through the screens; the Hindi and Malayalam address forms above need the same check.
- **Which language a page uses.** Signed in: the person's saved language. A guest: the language chosen on that device,
  else the link's language. Signed out (welcome, sign-in, enrol, birthday gate, error screen): the device's choice,
  then `?l=` on the address, then `navigator.languages`, then English. A tag from `?l=` or the browser matches on its
  first part, case ignored ("fr-CA" is `fr`, "de-AT" is `de`); a tag whose first part is not one of the five is
  skipped, and English is the last resort. A browser's preference picks only a language that is ready, meaning the
  screens are in it, not only that its catalogue is out of beta (English alone until the extraction sweep completes
  French); any other language is used when chosen on purpose (the device, `?l=`, a saved language, a link), so a page
  is never English text marked as French or Hindi (slice 0.4 reviews). A choice made signed out is saved to the person
  at their next sign-in. A parent sets a kept child's language. The language is known before the page is first drawn
  (`<html lang dir>` set before React starts), so nothing flashes in English.
- **A switch on every interface**: the account sheet; the guest page's footer, in every state; the welcome, sign-in,
  enrol, birthday gate and error screens (`AuthFrame`).
  - **Slice 2.5 as built.** Signed out (the welcome, sign-in, enrol, the error screen) a choice is the device's and is
    saved to the person at their next sign-in; the birthday gate is signed in, so it saves to the person first. A
    guest's choice is the device's (never saved to an account) and, with a page open, kept on the link
    (`PATCH /api/guest { language, currency }`), so both its devices open in it. The words the server writes on the
    guest page (a birthday's name, an unnamed celebration's, "Someone") are in the language the page is shown in: every
    guest request says it (`X-Keepsake-Language`, the device's choice, then the link's, then the browser's), and the
    server writes in it, else in the link's language, else English. So a choice made before "Open", a link left on "the
    language of their device" (none) or a device with an earlier choice never mixes two languages on one page, and the
    link a maker left on none stays on none. Where the page turns to the link's language after an answer (an older
    address without one), it asks for the page again in it. The guest footer's
    "Show prices in" shows once a page is open (an ended link or the page before "Open" has no session to keep it on,
    and no prices); until slice 3.2 it is kept and read back only. A kept kid's language is set on the kid's page.
- **A guest link carries its language.** Its maker picks it (default: the maker's own); the address becomes
  `/guest#<token>.<lang>`. The page splits the fragment on `.` before it checks the 43-character token, so older
  addresses still work, and the language stays in the fragment: never in a request line, a log or the server's
  answer to a peek beyond what the link already holds (ADR 0020).
  - **Slice 2.5 as built.** The page makes a share link and a draw invite in its maker's own language (the page's)
    unless they pick another; made through the API without one, a link takes its maker's saved language (none if they
    saved none). The maker changes it on the link's row (`PATCH /api/links/:id`), and a new address keeps it. Once
    opened, the page keeps the language in its fragment (`/guest?link=<id>#.fr`), also when Open is refused, and follows
    the link's while the device chose none. A one-time link (another device, an invite, a recovery link) carries the
    language of whoever signs in with it as `?l=`. An edge address gets `?locale=` only when it is an Authentik flow
    page (`/if/flow/…`): under HomersLab today that is the invitation an admin opens from Family settings
    (`KEEPSAKE_INVITE_URL`). The sign-in (the outpost's start, `/outpost.goauthentik.io/start`) and the way to ask to
    join (Google's sign-in) are not flow pages, so they carry no language: a limit until `tests/authentik/run.sh` shows
    a locale survives the outpost's start. Whether Authentik 2026.8.3 reads `?locale=` on its flow pages is not verified
    either.
- **The server sends codes, the page writes words.** Refusals carry `code` (and `params`) beside the English text,
  which stays for logs and old shells; the page shows the catalogue's sentence for the code. A birthday's name is made
  when it is read, in the reader's language ("Anne's birthday", "L'anniversaire d'Anne"), never stored; a renamed one
  keeps the name typed. The calendar feed is written in its maker's language. A name nobody gave reads "Someone" in the
  reader's language. Until slice 6.2a's `name_auto`, a birthday's stored name is the English one Keepsake gives, kept
  only as the mark that Keepsake names it (`Celebration.autoName`); a change that sends back the name in any of the
  languages keeps it so. The server writes English for someone who chose no language, and for a guest link without one,
  since it cannot know the device's (slice 0.5).
- **Dates, numbers and money come from `Intl`**, never from the catalogue: long and medium dates, `ListFormat`,
  `hourCycle: 'h23'`, Latin digits, and one money format per language (a currency is written one way in each). Dates are
  day first, weeks start on Monday and clocks are 24-hour for everyone (as today; decided 2026-12-25); where a
  language's own long date is not day first (Malayalam: "2027 ഒക്‌ടോബർ 29") the formatter puts the parts in day, month,
  year order. Every formatter takes an optional time zone (ADR 0017).
- **Right to left by logical properties.** None of the five languages is written right to left, but CSS uses
  `margin-inline`, `inset-inline`, `text-align: start` and the like from slice 0.7 on, and each catalogue says its
  `dir`. A right-to-left language is then a catalogue with `dir: 'rtl'`, not a redesign.
- **Scripts.** Devanagari and Malayalam use the system's fonts (no web font is shipped); `:lang(hi)` and `:lang(ml)`
  get taller line heights. Screenshots in HI and ML on Windows and Linux are part of the checks of every screen slice
  that adds them.
- **Text size** (slice 0.7, same reasoning: reading comes before looks). Font sizes are in `rem`, so the browser's text
  size applies; a "Text size: Default, Large, Larger" setting is kept on the device (app, guest page and welcome),
  since iOS Safari does not scale `rem` with the system size. `text-size-adjust` becomes `auto` only if a real Android
  phone with large system text shows no uneven inflation; otherwise it stays `100%` and this ADR records why.
  Breakpoints stay in px.
  - **Slice 0.7a: `text-size-adjust` stays `100%`.** The kit's `components.css` sets it on `html` and Keepsake does not
    override it. The gate is a real Android phone with large system text, and none was at hand when the slice was built,
    so `auto` is unproven. The risk it gates is Chrome for Android's text inflation ("font boosting"), which picks a
    size per block of text from the block's width, not one factor for the page: a paragraph can grow while the
    button or the price beside it stays, which breaks the layouts the rem sizes are meant to keep whole. `100%` keeps
    every size as the CSS says, and the browser's own text size and page zoom still apply to the rem sizes; slice 0.7b's
    "Text size" setting covers readers whose system text size does not reach the page (iOS Safari, and Android while this
    stays `100%`). To lift it: on an Android phone with the system font size at its largest, open the guest page, the
    calendar and a wish sheet with `auto` (one line in `keepsake.css`); if every block grows by the same factor and
    nothing clips, change it, update `test/rem.test.ts`, and amend this note. Whether a proposed way for a page to follow the
    system text size (a `text-scale` meta tag, not verified here) suits Keepsake better is not checked.
  - **Slice 0.7b: the setting.** Default, Large and Larger set the root size to 100%, 115% and 130% (a percentage, so
    it multiplies the browser's own size; Default sets nothing). It is kept in `localStorage` (`keepsake.text-size`)
    and set on `<html data-text-size>` before the first paint, like the glass level and the motion. It is in the
    account sheet and at the foot of the guest page and of every page before an account (the welcome, sign-in and the
    one-time links). Above Default the small balls of the orbs are hidden, as at 360 px or less, because they sit at
    px places clear of the words; `orbs.ts` measures every card again when the size changes. The small orb (a card's
    `::after`) stays: the words keep clear of it by width (`max-width: calc(100% - 76px)`), which holds at any size. On
    a phone (480 px or less) above Default the four glass levels take two rows, so none is cut.
  - **Slice 0.7c: layout at any size.** Every `@media` breakpoint stays in px. Four container queries are in em
    instead: the wish row (`wish`), the year (`year`), the phone's tab bar (`tabs`) and, from 641 px, the bar (`bar`:
    the plus becomes its round icon where its words do not fit beside the tabs, a threshold of the px around the words
    plus their em), because only the rem text sizes (the setting and the browser's own) make those too narrow for their
    words, and a px query cannot see that; `test/text-size.test.ts` allows em in those four only. Below 900 px a deeper
    page's back button is its round chevron, so the room the bar keeps for it is a fixed px. The calendar's level stops being sticky under a height in
    em (35em, 45em above Default) for the same reason. Words break with `overflow-wrap: break-word` and `hyphens: auto`,
    `anywhere` only in a link or a code to copy; as `break-word` leaves a word's min-content whole, a grid or flex item
    holding such words gets `min-width: 0` (or a `minmax(0, 1fr)` track), or a long name widens its column past the
    screen. Hindi and Malayalam raise every unitless line height under 1.5 (titles to 1.3, the rest to 1.5), including
    those in `font:` shorthands, from two lists `test/lang-lines.test.ts` keeps complete; `:lang()` cannot see a
    script, so Devanagari or Malayalam data on a page in another language keeps the Latin ratios for now. Physical
    properties stay where the place is physical: the orbs and balls (`orbs.ts` reads `right`), the drawn ribbon, the
    draw's orb, the swipe, the safe-area paddings and a date select's arrow; the kit's `.row-value { text-align: right }`
    is vendored and changes only at its source. Still left-to-right only, to change before a right-to-left language
    ships: the fold (`fold.ts` measures from the left, `.ks-hero`'s titles scale from `transform-origin: 0 0`) and the
    kit's own `.switch` outside `.ks-full`. `test/layout.test.ts` catches `left`/`right`, side margins and paddings,
    `text-align` and corner radii, not four-value shorthands, `border-left`/`-right`, transform origins or `translateX`.
- **Push text** (amends ADR 0010). The push stays `{"v":1}`. The page stores the two strings the service worker shows
  (the title "Keepsake" and the body "Something new in Keepsake") in the shell cache, in the person's language, whenever
  the language changes, with the language's code and direction so the notification is read aloud in it; `sw.js` reads
  them and falls back to English. "The person" is the one this browser's pushes are for: only a page signed in as
  whoever turned notifications on here tells them (slice 2.7), so a guest page, the welcome or another person on a
  family computer never changes the words of someone else's pushes. A new `SHELL` copies the kept words from the cache
  it replaces when it installs, since a worker can be updated by a push with no page open to tell them again. The web
  manifest loses its English description.
- **The service worker keeps the language.** The loaded catalogue chunk is kept through `keepShell` like the page's
  other files, and `SHELL` is bumped, so a French guest page opens offline after one visit.

## What the edge's own screens can and cannot do (HomersLab)

- Authentik's built-in screens (passkey prompts, its own errors) follow the browser's language and get no switch of
  ours. Authentik ships French and German; it ships neither Hindi nor Malayalam (to be confirmed against 2026.8.3), so
  Hindi and Malayalam readers see those screens in English. Accepted.
- The explanations that matter (waiting for a yes, an invitation, approved) move into Keepsake's own `/welcome`
  (`?s=waiting|approved|invited`, ADR 0020), so they follow the five catalogues.
- Texts that an expression policy sets can follow the request's locale; homelab reads them from
  `authentik/texts/{en,fr,de,hi,ml}.toml`. Flow titles cannot vary per request, so they read "Keepsake". Whether
  Authentik keeps a locale parameter through its outpost is not verified yet (`tests/authentik/run.sh` first).

## Consequences

- Every slice that shows text touches a catalogue; DE, HI and ML keys can follow later (2.6), EN and FR cannot.
- German runs about 30% longer and Malayalam is long too: the pseudo-locale, length budgets (`BUDGETS` in
  `packages/i18n/src/checks.ts`) and screenshots catch overflow.
- A language with too few native readers stays "beta"; a wrong word in it is a catalogue fix, not a release of code.
- Data stays in English codes (wish states, notice kinds); free text people type is never translated.
