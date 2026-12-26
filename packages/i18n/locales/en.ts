// English: the source catalogue (ADR 0015, docs/i18n.md). Every other catalogue has these keys, these placeholders
// and the plural categories its own language needs; a key ending in `@kid` is the kid variant of the key before it.
// Whole sentences with named placeholders; dates, numbers and money come in already formatted (format.ts), never
// written here. English is written as British English formats it (`en-GB`: day first, 24-hour), in the words Keepsake
// always used.
import type { BaseKey, Catalogue } from '../src/catalogue';

const messages = {
  // the shell (App.tsx)
  'shell.skip': 'Skip to the page',
  'shell.home': 'Keepsake, my wishes',
  'shell.account': '{name}, your account',
  'shell.noAnswer': 'Keepsake did not answer.',
  'tab.wishes': 'Wishes',
  'tab.family': 'Family',
  'tab.year': 'Year',
  // the plus's words on a screen narrower than about 1000 px; the long label ("Add a wish for Robin’s birthday") stays
  // its accessible name (App.tsx, adding.tsx)
  'plus.wish': 'Add a wish',
  'plus.suggest': 'Suggest a wish',
  // the plus's accessible name and its words from about 1000 px: they hold the short words above, so a voice-control
  // user who says what they see is understood (WCAG 2.5.3); {name} is a person's or a celebration's name
  'plus.wishFor': 'Add a wish for {name}',
  'plus.suggestFor': 'Suggest a wish for {name}',

  // toasts: what just happened, in a sentence (toast.tsx and where it is used)
  'toast.undo': 'Undo',
  'toast.see': 'See',
  'toast.added': 'Added to {list}.',
  'toast.addedAnyTime': 'Added to your wishes for any time.',
  'toast.addedFor': 'Added to {name}’s wishes.',
  'toast.suggested': 'Suggested. {names} says yes or no.',
  'toast.profileSaved': 'Sizes and likes saved.',
  'toast.birthdaySaved': 'Birthday saved.',
  'toast.currencySaved': 'Currency saved.',
  'toast.linkMade': 'Link made for {label}.',
  'toast.addressMade': 'New address made for {label}.',
  'toast.linkKept': 'The link for {label} works longer now.',
  'toast.languageSaved': 'Language saved.',
  'toast.timeZoneSaved': 'Time zone saved.',
  'toast.pricesInSaved': 'Saved: prices in {currency}.',
  'toast.pricesInFamily': 'Saved: prices in the family’s currency.',
  'toast.groupStarted': 'Group gift started.',
  'toast.groupStartedShare': 'Group gift started, with your share of {amount}.',

  // what a kid removed from their list, on the kid's page for whoever keeps the kid (pages/Person.tsx, slice 1.13);
  // {name} is the kid's name, {wish} the wish's, {list} a celebration's name, {when} "today", "yesterday" or "on 26 Nov"
  // (never last in a sentence: a short month may end in a full stop)
  'removed.title': 'Removed by {name}',
  'removed.foot': '{name} took these off their list. Nothing anyone is getting for them is lost: put one back and it is on the list again, as it was.',
  'removed.subFor': 'Removed {when}, for {list}.',
  'removed.subAny': 'Removed {when}, for any time.',
  'removed.putBack': 'Put it back',
  // the button's name starts with the words it shows (WCAG 2.5.3 Label in Name)
  'removed.putBackLabel': 'Put it back: {wish}, on {name}’s list',
  'removed.backToast': '{wish} is back on {name}’s list.',
  // the same on one's own page, once a kid who removed them has become a grown-up (they keep their own then)
  'removed.titleSelf': 'Removed by you',
  'removed.footSelf': 'You took these off your list. Put one back and it is on your list again, as it was.',
  'removed.putBackLabelSelf': 'Put it back: {wish}, on your list',
  'removed.backToastSelf': '{wish} is back on your list.',
  // removing a wish (wish-form.tsx); {wish} is its name. removeKept: a kid removing their own wish (listed or waiting for
  // a parent), which whoever looks after their list can put back (only kids read it); removeGone: anyone else's
  // removal, which deletes it
  'wish.removeTitle': 'Remove “{wish}”?',
  'wish.removeKept': 'It goes from your list. The grown-ups who look after your list can put it back.',
  'wish.removeGone': 'It goes from every list it is on. This cannot be undone.',
  'wish.remove': 'Remove',
  'wish.keep': 'Keep it',

  // a wish's price (wish-form.tsx, slice 1.1); {currency} is the household's currency code ("CHF"), {typed} what was
  // typed ("₹1,299"), {amount} and {budget} amounts already written ("CHF 12,990")
  'price.label': 'Price, if you know it',
  'price.placeholder': 'Price in {currency}',
  'price.notANumber': 'The price is a number, like 24 or 24.50.',
  'price.otherCurrency': 'Prices here are in {currency}. Type the price in {currency}, or leave it empty and write “{typed}” in the note.',
  // a price that looks typed in another currency, asked before it is saved
  'price.bigTitle': 'Save {amount}?',
  'price.bigBody': 'That is more than most presents cost. Is it the price in {currency}?',
  'price.bigBodyDraw': 'That is more than 20 times the draw’s budget of {budget}. Is it the price in {currency}?',
  'price.bigYes': 'Yes, save it',
  'price.bigNo': 'Change it',
  // a draw's budget (draw.tsx), the same way
  'budget.notANumber': 'The budget is a number, like 30 or 30.50.',
  'budget.otherCurrency': 'Budgets here are in {currency}. Type the budget in {currency}.',
  'budget.bigTitle': 'A budget of {amount} for each gift?',
  'budget.bigBody': 'That is more than most presents cost. Is it the budget in {currency}?',
  'budget.bigYes': 'Yes, that is right',
  'amount.otherCurrency': 'Amounts here are in {currency}. Type the amount in {currency}.',
  // sharing the cost (gift.tsx, slice 1.14): one sheet with what the gift costs (filled in from the wish's price) and
  // your own share, which may stay empty; {name} is whose wish it is, {currency} is the household's currency code, {amount} and {price} amounts
  // already written ("CHF 120"). belowTitle/belowBody: asked when what it costs is below the wish's price
  'group.title': 'Share the cost with others',
  'group.about': 'Everyone giving to {name} can chip in. {name} never sees it.',
  'group.costs': 'The gift costs ({currency})',
  'group.myShare': 'Your share ({currency})',
  'group.myShareFoot': 'Leave it empty to chip in later. The others see that you chipped in, never how much.',
  'group.costsNotANumber': 'What the gift costs is a number, like 159 or 159.50.',
  'group.shareNotANumber': 'Your share is a number, like 40 or 40.50, or leave it empty.',
  'group.shareOver': 'Your share is at most what the gift costs.',
  'group.belowTitle': 'Start at {amount}?',
  'group.belowBody': 'The wish says it costs {price}. The group gift is enough once the shares reach {amount}.',
  'group.belowYes': 'Yes, start it',
  'group.belowNo': 'Change it',
  'group.start': 'Start the group gift',

  // the account sheet (account.tsx): what is yours to set, then this device's appearance and notifications
  'account.aboutYou': 'About you',
  'account.aboutYouSub': 'Sizes, likes and birthday',
  'account.language': 'Language',
  // a language not ready yet (not in READY: its screens are not all in it, or no native reader has checked them;
  // French too until the extraction sweep); {name} is the language's own name
  'account.languageBeta': '{name} (beta)',
  'account.languageFoot': 'Keepsake is in this language on every device you sign in on. A language marked beta still shows some words in English.',
  'account.timeZone': 'Time zone',
  // {zone} is this device's time zone, written as its main city
  'account.timeZoneAuto': 'Automatic ({zone})',
  'account.timeZoneFoot': 'Saved with your account. Automatic takes the time zone of the device you choose it on.',
  'account.pricesIn': 'Show prices in',
  'account.pricesInFamily': 'The family’s currency ({currency})',
  'account.pricesInFamilyUnset': 'The family’s currency',
  // a currency in the list: its name in the page's language and its code
  'account.currencyOption': '{name} ({code})',
  'account.pricesInFoot': 'Saved with your account. A price stays in the currency it was written in.',
  'account.appearance': 'Appearance',
  'account.transparency': 'Transparency',
  'account.transparencyFoot': 'How much the bars and sheets let through on this device. Words stay readable at every level; Solid lets nothing through.',
  'glass.clear': 'Clear',
  'glass.balanced': 'Balanced',
  'glass.frosted': 'Frosted',
  'glass.solid': 'Solid',
  'account.motion': 'Motion',
  'account.motionFoot': 'Reduced keeps the orbs still and stops the stretch at a page’s edge on this device. Your device’s own Reduce motion setting always applies.',
  'motion.full': 'Full',
  'motion.reduce': 'Reduced',
  'account.notifications': 'Notifications',
  'account.notifyPhone': 'Notifications on this phone',
  'account.notifyDevice': 'Notifications on this device',
  // {time} is the morning batch's: "08:00", or "14:30 for you (08:00 in Zurich)" where the device's zone differs
  'account.notifyHint': 'One a day at most, at {time}. It says only “Something new in Keepsake”: never a gift or a person.',
  'account.notifyOff': 'This Keepsake does not send notifications. What is new shows on My wishes.',
  'account.notifyUnsupported': 'This browser cannot show notifications from Keepsake (on an iPhone: add Keepsake to the Home Screen first).',
  'account.notifyBlocked': 'Notifications are blocked for Keepsake in this browser’s settings.',
  // the regions the time zones are grouped under (the IANA name's first part)
  'zone.Africa': 'Africa',
  'zone.America': 'America',
  'zone.Antarctica': 'Antarctica',
  'zone.Arctic': 'Arctic',
  'zone.Asia': 'Asia',
  'zone.Atlantic': 'Atlantic',
  'zone.Australia': 'Australia',
  'zone.Europe': 'Europe',
  'zone.Indian': 'Indian Ocean',
  'zone.Pacific': 'Pacific',

  // the text size on this device (text-size.tsx): the account sheet, the guest page and the pages before an account
  'textSize.title': 'Text size',
  'textSize.default': 'Default',
  'textSize.large': 'Large',
  'textSize.larger': 'Larger',
  'textSize.foot': 'How large the words are on this device. Your browser’s own text size applies too.',

  // people as the reader reads them (household.tsx)
  'person.you': 'You',
  'person.someone': 'Someone',
  'role.admin': 'Admin',
  'role.adult': 'Grown-up',
  'role.kid': 'Kid',

  // the words around dates (format.ts; the dates themselves come from Intl)
  'format.on': 'on {date}',
  'format.dateTime': '{date}, {time}',
  'format.slot': '{from} to {to}',
  'format.since': 'from {month}',
  'format.ordinal': '{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',

  // whose clock a time is on (ADR 0017, format.ts): where the device's zone shows another time than the household's.
  // {mine} and {theirs} are times ("19:00", or "Fri, 25 Dec 2026, 19:00"); {place} is the household's place, as an
  // admin named it on Family settings, else its time zone's main city
  'clock.both': '{mine} for you ({theirs} in {place})',
  // the morning batch, said every day with no day in it, where this device's day at that moment is the one before
  // (or after) the household's: "23:00 for you, the day before (08:00 in Zurich)"
  'clock.bothDayBefore': '{mine} for you, the day before ({theirs} in {place})',
  'clock.bothDayAfter': '{mine} for you, the day after ({theirs} in {place})',
  // a day and a time of one delivery of the morning batch: "25 Dec at 08:00"
  'clock.dayAt': '{date} at {time}',
  // the ask sheet's promise: a question comes with tomorrow's batch; {time} may be "14:30 for you (08:00 in Zurich)"
  'clock.batchTomorrow': 'Tomorrow at {time}.',
  // the same where tomorrow there is not tomorrow here; {when} is "24 Dec at 23:00 for you (25 Dec at 08:00 in Zurich)"
  'clock.batchOn': 'On {when}.',
  // the label beside a time typed on this device; {zone} is the device's time zone, written as its main city
  'clock.yourTime': 'Your time, {zone}.',
  // after the draw-together field, where the household's clock reads another time; {when} names both
  'clock.opensAt': 'Opens {when}.',
  // the draw-together field holds a time this page cannot read: in practice a year of five digits, which the field allows
  'clock.notATime': 'The draw-together time needs a year of four digits.',
  // a day here ends at the household's midnight; {time} is that midnight on this device
  'clock.dayEnds': 'Days here end at midnight in {place}: {time} for you.',
  // the same where that midnight falls on the next (or the previous) day on this device
  'clock.dayEndsNext': 'Days here end at midnight in {place}: {time} the next day for you.',
  'clock.dayEndsBefore': 'Days here end at midnight in {place}: {time} the day before for you.',
  // under the countdown, where this device's day is not the household's: {day} is the household's day of the month
  'clock.alreadyThere': 'It is already the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} in {place}.',
  'clock.stillThere': 'It is still the {day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} in {place}.',
  // under the times typed for a celebration, where this device's clock reads another: they are the household's
  'clock.placeTime': 'Times in {place}.',

  // Family settings (HouseholdPage.tsx): the household's clock
  'household.clock': 'Time zone',
  // {time} is the morning batch's hour on the household's clock
  'household.clockSub': 'Every day here is the day in this zone, and the morning news comes at {time} in it.',
  // {zone} is the IANA name, as the server has it ("Europe/Zurich")
  'household.timeZone': 'Time zone: {zone} (set on the server)',
  'household.placeName': 'Place name',
  // {place} is what is shown now: the name typed, else the zone's main city
  'household.placeNameHint': 'Shown beside a time for anyone whose device is in another time zone, guests included: “15:30 in {place}”.',
  'household.save': 'Save',
  'toast.placeNameSaved': 'Place name saved.',
} as const;

/** Every key of the catalogues: English's. */
export type Key = keyof typeof messages;
/** What a catalogue holds: every key, and a kid variant for any key that needs one. */
export type Messages = { [K in Key]: string } & Partial<Record<`${BaseKey<Key>}@kid`, string>>;

export const en: Catalogue<Messages> = { code: 'en', locale: 'en-GB-u-nu-latn', dir: 'ltr', name: 'English', beta: false, messages };
