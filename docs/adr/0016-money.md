# ADR 0016: Money: a price keeps its currency

Status: accepted, 2026-12-25 (decided by the user: "pull a current rate; the server's and a person's currency can
differ"; a group gift uses the wish's own currency). Built in slices 0.3b, 1.1, 1.14, 3.1–3.4. Amends ADR 0011 (the
preview keeps the page's currency).

## Context

Every amount is an integer in minor units of one household currency (`setting.currency`), with no currency of its own.
A price typed in one currency in a household that uses another ("¥1,299" typed where the household uses EUR) is
saved as EUR 1,299; changing the household currency relabels every price already there; a reader in another country
reads the household's currency. The cap of 100,000,000 minor units (1,000,000 in a two-decimal currency) is too low
for currencies with small units (¥, ₩). `setCurrency(null)` can leave prices with no currency at all.

## Decision

- **A price keeps the currency it was typed in.** `wish.price_currency`, `group_gift.currency` and
  `draw.budget_currency` (migration `money_columns`, backfilled with the household currency). Stored amounts never
  change afterwards, whoever reads them and whatever the household currency becomes.
- **New amounts are stamped.** From slice 0.3b every write stamps the household currency on a new price, target or
  budget; from 3.1 the person may pick another for a wish's price only (a currency chip beside the amount; "¥1,299" or
  "45 €" typed sets it; "$" asks which dollars unless the typist already uses one). A group gift's target stays in its
  wish's currency and a draw's budget in the household currency (below). A write is refused only when neither a currency
  is given nor a household currency exists. Import stamps the household currency. As built in 0.3b: a wish's price is
  stamped whenever its figure changes, and the same figure sent again (a form sends every field) keeps the currency it
  had; no price, no currency. A group gift takes the wish's currency when it starts (the household's for a wish without
  a price, so a priced wish starts one even without a household currency) and never changes it (`group_gift.currency` is
  NOT NULL; a raised target and every share are in it). A draw's budget is stamped as a wish's price is: the same figure
  again keeps its currency, so an edit that keeps the budget needs no household currency; a changed figure is typed in
  the household currency the form shows and takes it; removing the budget clears it (CHECK `draw_budget_currency`: a
  budget and its currency come together). `wish.price_currency` gets its CHECK (`wish_price_currency`, the same rule)
  when 0.3c rebuilds `wish`. Only a code `isCurrency` accepts is stamped: a household currency stored before 0.3b
  checked codes (any three capitals were taken) counts as none.
- **As built in 3.1.** `Wish.priceCurrency` in every answer; `priceCurrency` in `WishInput`, `WishPatch` and
  `AnswerWishInput` (an ISO 4217 code the server knows, else `field_currency_or_null`). Said with the figure, it is the
  currency of that figure and the minor units are taken as sent (1250 with JPY is ¥1,250, whatever the price was);
  said alone, in a change, it relabels the price there is: the figure as written stays and its minor units follow the
  currency's digits, CHF 12.00 becoming ¥12, and a currency that cannot write it, CHF 12.50 in yen, is refused 409
  `price_not_in_currency`, never rounded (review of 3.1); not said, a new figure takes the household's currency (409
  `no_currency_yet` when there is none) and the same figure keeps its own; with no price there is no currency, whatever
  is sent. `LinkPreview.priceMinor` and `priceCurrency` are the page's price in its own currency,
  or the shop's page for where the household pays when it has a price in the household's currency (that one wins), and
  `pagePrice` stays the page's own words. `GroupGift.currency` says the gift's currency, so a share is typed in it and a
  new group gift's "The gift costs" in its wish's (the "about" amounts stay 3.3c's). The price box has a chip before the
  amount, showing the currency and opening a list of every code the browser knows, searched by name or code, the shown,
  the household's and the typist's own first; "₹1,299", "45 €" or "usd 20" set it; a sign several currencies share is the
  chip's, the household's or the typist's own (`Person.currency`) where one of them shares it, else the box asks which
  ("Which currency is “$”?") and the answer replaces the sign. A price is asked about (1.1) against its own currency's
  limit, and against the draw's budget only when it is in the budget's currency (3.4: the budget's own, not the
  household's). Which currencies convert is marked in
  the list in 3.3a, the first slice that shows a converted amount (3.2 left it there, below). The 2,000-unit limits (`ASKED_OVER`, `askedOver`) moved to `@keepsake/contracts`, read
  by the web's box and the server's list below. The outlier list: migration `prices_own_currency` notes when it ran
  (`setting.prices_own_from`); a price written before it that is over its currency's limit, or over `OVER_BUDGET` (20,
  in `@keepsake/contracts`, also read by the web's box) times the smallest budget its list's draws had in that same
  currency (CHF 1,299 for a 30-franc draw), is listed for the admins (`GET /api/household/odd-prices`, only the wishes
  the admin sees, the first 100; `Household.oddPrices` counts them for admins), to relabel one by one (`PUT …/{wishId}
  { currency }`: the currency, never the figure as written, audited `price_relabelled` each time; the web sends it on
  Save, never on a change of the select alone). A relabel rescales the stored minor units to the new currency's digits
  (`sameFigure`): "45,000" saved as CHF 45,000.00 becomes ¥45,000, not the ¥4,500,000 its unchanged minor units would
  read as (review of 3.1), and 45,000.000 in KWD; a currency that cannot write the figure (a fraction its fewer digits
  drop, or over the largest amount) is refused 409 `price_not_in_currency` rather than rounded, so a wrong choice and
  its correction always come back to the figure typed) or end the list for good (`DELETE`, setting `odd_prices_done`, audit `odd_prices_checked`). A
  relabelled price stays on the list, marked `relabelled`, until it ends, so a wrong currency can be chosen again: no
  one else could put it right (an admin does not edit another adult's wish, and its person is not told). The list keys
  on when a wish was created, not on when its price was last written: `updated_at` moves with any change to the wish,
  a relabel included, and would drop prices still wrong.
  "Share the cost with others" is offered on a list from 100 francs, euros or dollars, or where units buy little from
  a twentieth of `askedOver` (₹10,000, ¥15,000), so a cheap price in rupees is not "over 100" (3.3c reads it with
  rates, and the server decides it: below). "Every price in Keepsake is in it" under the family's currency now reads
  "New prices and draw budgets start in it"; the confirm of changing it is 3.4's.
- **No amount without a currency.** Before migrating, `openDb` stops the start with a message for the operator when
  any wish price, group gift target (and so its shares) or draw budget exists and no household currency is set
  (reachable through `setCurrency(null)` after a group gift or a budget was made), or the stored one is not an
  ISO 4217 code; otherwise `money_columns` would stamp a NULL or made-up currency on them. `main.ts`
  prints only that message (`StartRefused`), not a stack trace. An invented placeholder currency (`XXX`) was rejected: it would
  show on every price.
- **Codes are ISO 4217, checked with `Intl`** (`money/currencies.ts`: `isCurrency`, `minorDigits`), so a currency
  with no minor unit (JPY) or three (KWD) is stored correctly. An unknown code is refused, the household's included
  (`PATCH /api/household`). Minor units are Intl's (CLDR's), the same count the web formats with; for a few
  currencies they differ from ISO 4217's table (IDR: 0 in CLDR, 2 in ISO 4217, so "150000.50" IDR reads as 150,001
  rupiah). A page's price in a three-digit currency reads three digits after its only "." as decimals ("12.345" KWD
  is 12,345 fils); a comma before three digits still groups thousands.
- **Caps** rise to 100,000,000,000 minor units in the three CHECKs (`group_gift_target`, `share_amount`,
  `draw_budget`, three table rebuilds, safe since ADR 0021), in `validate.ts`, wherever a route or the preview writes
  the cap, and in `openapi.yaml`: one constant, `MONEY_MAX` (`money/currencies.ts`). A refusal's numbers may go up to
  it (`errors.ts`).
- **The preview keeps the page's currency** (amends ADR 0011, "the price kept only in the household's currency"). A page
  that gives 479.00 EUR proposes EUR 479.00 in a household that uses another currency. The look-up of the shop's page
  for a country that pays in the household's currency stays and wins when it finds a price (shops set their own prices;
  Keepsake never converts to fill a price in).
- **Each person sees "about" in their own currency.** `person.currency` (slice 0.2; default: the household's) and
  `guest_link.currency` (default: the maker's choice, else the household's). An answer carries the stored amount and
  currency, and, when a rate is known and the reader's currency differs, `approx` built in `view.ts` for that reader:
  whole units below 200, three significant figures above. "¥1,299 · about EUR 8". The figure is a hint, never stored,
  never used in a rule.
- **Rates: one request a day.** `money/rates.ts` asks a public service that publishes the European Central Bank's
  reference rates (Frankfurter; its current host and path are confirmed before the default is written) for **all**
  rates against EUR, once a day, as its own job, so the request does not show which currencies the family uses. Cross
  rates go through EUR. About 30 currencies are covered; for the others only the original price shows. Rows:
  `fx_rate(code, per_eur, as_of, fetched_at)`; a malformed answer keeps the old rows. Through the one egress client
  (ADR 0011), with the generic client name (below). Settings: `KEEPSAKE_RATES` (on by default, off with
  `KEEPSAKE_EGRESS=off`), `KEEPSAKE_RATES_HOST` for a self-hosted copy of the service.
  As built in 3.2: the service's host and path, checked live on 2026-12-28, are `api.frankfurter.dev` and
  `/v2/rates?base=EUR&providers=ECB` (v1's `/v1/latest` still answers but is marked deprecated, and `api.frankfurter.app`
  only redirects there; v2 without `providers` blends other sources, crypto coins among them, so the ECB is named): a
  JSON list of `{ date, base, quote, rate }`, 30 rows with EUR itself at 1. `money/rates.ts` reads it strictly: base
  EUR, a code `isCurrency` accepts (once), a positive finite rate, a real day no later than tomorrow; one bad row
  refuses the whole answer, which, like a refused or failed request, leaves the rows as they were. An answer with a
  rate more than 30 days old, or of an older day than the same currency's kept rate, is refused as `stale` the same
  way (review of 3.2: a cached copy, a service that stopped updating or a broken copy at `KEEPSAKE_RATES_HOST` never
  replaces newer rates). A good answer
  replaces every row in one transaction, so a currency the bank stops publishing stops converting. `convert` crosses
  through EUR into the target's own minor units, rounded to the nearest (CHF 12.50 is ¥2,341), and gives nothing for
  the same currency or a currency without a rate; its result says the older rate's day and whether it is fresh: asked
  for within 36 hours ("a rate fetched today", with room for a late or failed try) and of a day at most 6 days back
  (the ECB's longest pause, Maundy Thursday to Easter Tuesday, plus a refresh before that Tuesday's rates came), else
  dated by that day, so a rate that was already old when it came is dated too. Minor units are multiplied before
  rounding (EUR 10.00 at 1.0695 is USD 10.70, not the 10.69 that dividing into units first gives). The job
  (`jobs/rates.ts`) is its own timer beside the morning batch: from 06:00 household time, at a start with no rate kept
  yet, again three hours after a failure while the day's has not succeeded, and once a good answer has come, not
  again that day (`job_run` row `rates`). `KEEPSAKE_RATES` is `on` or `off` (anything else stops the start), and
  `KEEPSAKE_EGRESS=off` turns it off whatever it says; off, nothing is sent and rows kept from before are not read.
  `KEEPSAKE_RATES_HOST` is one host name like a shop's (no scheme, port, path or IP address) and is held to the egress
  rules like any other: a copy of the service must be on a public address, so one on the home network is refused.
  The HomersLab manifest names it as its own key, `network.rates_egress` (as push has `push_egress`), never in the
  shops' list. Nothing read `convert` in 3.2: the "about" amounts are 3.3's, and so is marking in the currency list which
  currencies convert (slice 3.3a) (3.1 left it to "once rates exist"): marking it before any amount converts on screen would promise
  what nobody sees yet.
- **Old or no rate.** A rate fetched today: "about EUR 8". An older one: "about EUR 8 (rate of 12 Dec)". None, or
  egress off: the original price only.
- **As built in 3.3a.** `Wish.approx` (`Approx { amountMinor, currency, rateOf }`) is built in `view.ts` for each
  reader, in every answer that carries a wish (a guest's page too), by `money/approx.ts`: the reader's currency is
  their own (`person.currency`), else the household's; for a guest, the link's (`guest_link.currency`, which the guest
  may change), else the household's. It is absent, not null, without a price, in the reader's own currency, with no
  reader currency at all, when either currency has no rate, with rates off (rows kept from before are not read), and
  when the figure rounds to nothing (¥40 in francs). `convert` gives the exact figure; `roughly` rounds it to whole
  units below 200 (`WHOLE_BELOW`) and to three significant figures from 200 on (CHF 46.25 is "about CHF 46", ₹4,967.53
  "about ₹4,970"), in integers. `rateOf` is the older rate's bank day when the rate is not fresh (the rule of 3.2),
  else null. The page writes it after the price, "₹1,299 · about CHF 12" or "about CHF 12 (rate of 12 Dec)", on a
  giver's line and under the name where the price sits at the side; never in a sum, a rule, a notice or a push.
  `Household.converts` lists the currencies with a rate (EUR among them, in code order; empty with rates off), and
  the currency list beside a price marks them "≈", with a line saying what the mark means and the same words for
  screen readers in each marked button. Someone who has chosen no currency of their own and types a price (not a
  shop's) in another currency that converts is asked once, under the price: "Is INR your currency? Prices in other
  currencies can show about what they are in INR, just for you." ("Show me INR" saves it as theirs, `PATCH
  /api/me/settings`; "No, thanks" does not). Once means once on that device (`localStorage`), answered or passed by
  with Save: the ledger gives no column for it, and asking again on a new device is harmless. Draw budgets (3.3b)
  and group gifts (3.3c) get their "about" amounts in their own slices.
- **Draw budgets** start in the household currency and keep their own afterwards (`budget_currency`, 3.4); each
  participant sees "About EUR 50 (about ¥8,000 for you)".
- **As built in 3.3b.** A draw's answer (`Draw`, and a draw guest's `GuestPage.draw`) carries `budgetApprox`, an
  `Approx` built by the same `approxOf` from the budget and its frozen `budget_currency`, for the same reader as a
  wish's `approx`: a member's own currency, else the household's (a kid in a kids' draw too, who already reads the
  budget); a draw guest's link's, else the household's. Absent, not null, on the same terms (no budget, the reader's
  own currency, no rate, rates off, a figure that rounds to nothing), so with rates off every answer is as before.
  The page puts it in the budget's sentence: "About EUR 50 (about ¥8,000 for you).", "(about ¥8,000 for you, rate of
  12 Dec)" when the rate is not recent, on one's own draw card and a draw guest's. The budget is still typed, kept
  and held against prices (20 times, slice 1.1) in its own currency only: the "about" figure is never a budget, a
  limit or a sum. Typing the budget in the household currency with `budget_currency` frozen, which the plan also
  listed under 3.3b, came with 3.4.
- **Group gifts** are in the wish's currency; each share is in it too, with `approx` for the reader. "The gift costs"
  is prefilled from the price (1.14). Whether a reader may be offered "share the cost" (`gift.shareOffered`) is decided
  on the server after the visibility filter. How the 100-or-more rule of 2026-12-24 reads a price in another currency
  is left to slice 3.3c, which records it here.
- **As built in 3.3c.** A group gift was already in its wish's currency, the target and every share with it, since 3.1
  (`startGroup` stamps `group_gift.currency` from the price, else the household's). What 3.3c adds is for the reader:
  `GroupGift.myShareApprox`, an `Approx` of one's own share in one's own currency (their own, else the household's),
  built by the same `approxOf` and absent on the same terms as a wish's `approx` (no share, the gift's own currency, no
  rate, rates off, a figure that rounds to nothing). Only one's own: nobody else's amount is sent (ADR 0003), so nobody
  else's has one, and a guest, who has no share, never gets one. No "about" figure for the target: the page does not
  show the target (only "Enough" or "Not enough yet" and one's share), so none is sent. The gift's line reads "Your
  share ₹5,000 · about CHF 47", "(rate of 12 Dec)" when the rate is not recent.
  `Gift.shareOffered` (required, so the page no longer decides it) says whether "Share the cost with others" is on the
  list itself: a listed wish (not removed) nobody claimed, with no group gift yet, whose price is worth sharing for that
  reader (`money/approx.ts` `worthSharing`). The 100-or-more rule reads a price in another currency than the reader's
  as what it is in theirs, by the exact converted figure (not the rounded "about" one) against the reader currency's
  mark (`shareFrom`: 100 units, or a twentieth of `askedOver`: ₹10,000, ¥15,000), an older rate too; without a rate, in
  the reader's own currency, or with no reader currency, the price in its own against its own, as before. So USD 100 is
  offered to a reader of dollars and not to a reader of francs (CHF 86) or rupees (₹9,289), and ₹12,000 is offered to a
  reader of francs (CHF 112) as it was before. It is the one place a rate decides anything, and it decides only where
  the offer sits: "Share the cost with others" stays inside "I'll get it" for every wish a group gift may start on, and
  `startGroup` takes any listed wish nobody claimed whatever its price. It is built in `view.ts` with the gift, so only
  a giver gets it (never the wish's person, a kid or, as `false`, a guest, who starts no group gift), from what that
  giver's answer already shows (the claims, the group gift, the price) and their own currency. The web's
  `worthSharing` and its test moved to the server (`approx.test.ts`). The snapshot of every answer
  (`answers.ts` `sinceSnapshot`) adds the field after `mine`.
- **Changing the household currency** changes only what new prices start in. The confirmation says so: "The 37 prices
  already here stay in EUR. New prices and draw budgets start in SEK."
  As built in 3.4: the sentence says "prices and budgets" ("The 37 prices and budgets already here stay in EUR."), as
  1.4's did, since the count has always taken group-gift targets and draw budgets with the prices; with none it reads
  "Amounts already here keep their currency." (asked all the same, since the count leaves out what the admin may not
  see, and amounts in other currencies keep theirs, not the old household one).
  `Household.amounts` counts only the amounts in the household currency (a price typed in rupees was never going to
  change); 1.4's second sentence for currencies with other cents ("CHF 25.00 becomes JP¥2,500") is gone with the
  relabelling it warned of. `Draw.budgetCurrency` and the guest page's `draw.budgetCurrency` say a budget's currency,
  so a budget from before the change is shown in it ("About €30." in a family now in SEK); the draw's form reads a
  budget left at its figure in its own currency (unless the text names another, "SEK 30") and any other figure in the
  household's, and says so under the box ("This budget stays in EUR; a new figure is in SEK.").
  Review of 3.4: the form sends the currency it labels the figure in (`budgetCurrency` on `DrawInput` and `DrawPatch`),
  and the server takes it when it is the household's or the one the budget has now (else 400
  `draw_budget_currency`). Inferring it from the minor units alone saved "3000" typed under "Budget (JPY)" as
  CHF 30.00, whose minor units are the same. Without the field (a page from before) the same figure keeps its currency
  and a new one takes the household's. With no household currency the form keeps the budget in its own. A currency
  sent without `budgetMinor` (an API client; the form always sends both) relabels the budget as a wish's price is
  relabelled: the figure as written stays and its minor units follow the currency's digits, so CHF 30.00 becomes ¥30,
  never ¥3,000, and a currency that cannot write the figure is refused 409 `budget_not_in_currency` rather than rounded
  (second review of 3.4). With no household currency and no budget yet, a currency sent with a new budget is refused as
  one left out is, 409 `no_currency_yet`, not as the wrong currency.
- **Prices saved in the household currency that were not** (before 3.1): admins get a one-time list of outliers ("Prices
  that look like another currency") to relabel by hand. Nothing is relabelled by itself.
- **Typing a price** (1.1): `parseMoney` accepts "50.-", "1,299", "1'299.50", "39,90", "1 299,50", "1,29,900",
  and an amount with a currency word, symbol or code before or after it ("20 kr", "€20", "EUR 20", "20 CHF"), with the
  same test vectors as the server's `minorUnits` (`contracts/amounts.json`, read by both). A comma (or point) followed
  by one or two digits at the end is a decimal ("39,90", "12,5": one digit never groups thousands, and both readers
  already took it so); otherwise it groups thousands, in threes or as India groups them ("1,29,900"), never after a
  leading zero ("0.500" and "0,299" are refused by both readers, not read as 500 and 299). In a currency with no minor
  units (yen, won) the box refuses a fraction ("1.5") rather than round it; ".00" is taken. A sign or word several
  currencies share ("$", "¥", "kr", "Rs", "₨", "rupees", "fr.", "francs") names the household's own where it is one of
  them ("Rs. 500" in Pakistani rupees, "20 francs" in CFA francs); "₹", "CHF" and other codes name one currency. Until
  3.1 a price that names another currency than the household's is not saved: the box says which currency prices are in and
  suggests writing the price in the note; a share or a target in another currency is refused the same way. A price
  someone typed over 2,000 of the household currency's units, or over 20 times the budget of the draw on the list it is
  for, is saved once its typist confirms it; a draw's budget over 2,000 units likewise. Where 2,000 units buys little
  (yen, won, rupees and a few more), the limit is a rounded amount worth about as much (¥300,000, ₹200,000) until rates
  arrive. A shop's price, already in the household currency, is not asked about. Round amounts are written without
  ".00". The server reads a page's amount with its marks ("Fr. 25.–", "25.– CHF", "Rs. 1,29,900") as the box does, and
  an amount that writes another currency than its page names is no price.
- **The client name.** The egress client's User-Agent becomes the generic `Keepsake/<version>`: today's names the
  repository and its owner (`net/egress.ts`), which every shop, push service, rate and calendar service would read.
  ADR 0011 already promised `Keepsake/<version>`.
  As built in 3.2: `USER_AGENT` is `Keepsake/<version>` for every request the egress client makes.

## Consequences

- Sums across currencies do not exist: Keepsake shows each amount in its own currency and a per-reader hint.
- A rate service with no promise of stability can change or stop; the original price is always there, and an admin can
  point Keepsake at a copy (`KEEPSAKE_RATES_HOST`) or switch it off.
- The rate service learns the home's address and the client name once a day; nothing about the family. Recorded in
  `docs/security.md` ("What leaves the box").
- Three table rebuilds in `money_columns`; the snapshot test proves every answer for every seeded viewer is byte for
  byte the same before and after, and the release is dry-run on a copy of production.
