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
  'shell.loading': 'Loading…',
  // a sheet's buttons (ui.tsx Sheet): back, in a full-screen one, and close
  'sheet.back': 'Back',
  'sheet.close': 'Close',
  // when Keepsake gave no answer of its own (api.ts): the edge answered in its place, too many tries, or anything else
  'error.noAnswer': 'Keepsake did not answer. Try again in a moment.',
  'error.tooMany': 'Too many tries; wait a minute.',
  'error.wrong': 'Something went wrong.',
  // the network failed before Keepsake could answer (offline, say): the error screen and the pages before an account
  'error.unreachable': 'Keepsake can’t be reached right now. Check you’re online, then try again.',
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
  // a suggestion for a kid with nobody to name as saying yes (no admin, or only kids chosen as parents)
  'toast.suggestedKidAnyone': 'Suggested. A grown-up who looks after {kid}’s list says yes before it joins it.',
  // slice 5.1b: a kid's own new wish waits for a yes: who will look ({names}: "Anne or Léo"), or a grown-up when no one
  // can be named
  'toast.sent': 'Sent! {names} will have a look.',
  'toast.sentAnyone': 'Sent! A grown-up who looks after your list will have a look.',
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
  'toast.bought': 'Bought ✓',
  'toast.arrived': 'Noted: it reached {name}.',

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
  // put back to where it was removed from: waiting for a parent's yes, under "Waiting for your yes" on My wishes
  'removed.backWaitingToast': '{wish} is back, waiting for your yes.',
  // the same on one's own page, once a kid who removed them has become a grown-up (they keep their own then)
  'removed.titleSelf': 'Removed by you',
  'removed.footSelf': 'You took these off your list. Put one back and it is on your list again, as it was.',
  'removed.putBackLabelSelf': 'Put it back: {wish}, on your list',
  'removed.backToastSelf': '{wish} is back on your list.',

  // who says yes for a kid (slice 1.3): a suggestion for a kid, a question to a kid and its answer are the kid's
  // parents' to settle (the admins' while the kid has none, as the server's managesKid has it), never the kid's alone,
  // and a parent who reads about them reads the kid's name, not "you". {kid} is the kid's name; {who} says who decides:
  // parent or parents (the kid's), admin or admins (none chosen), so a sentence never says "one of" a single person;
  // {names} is their names ("Anne or Léo"); {when} is the morning batch's day and time ("25 Dec at 08:00")
  'suggest.about': 'A suggestion: {name} says yes or no before it is on their list.',
  'suggest.aboutKid': 'A suggestion: {who, select, parent {{kid}’s parent, {names}, says} admin {the admin, {names}, says} admins {one of the admins ({names}) says} keeper {the one who keeps {kid}’s list, {names}, says} keepers {one of those who keep {kid}’s list ({names}) says} other {one of {kid}’s parents ({names}) says}} yes before it joins {kid}’s list.',
  // nobody to name (a household with no admin, say)
  'suggest.aboutKidAnyone': 'A suggestion: a grown-up who looks after {kid}’s list says yes before it joins it.',
  // on My wishes, above the suggestions for the reader: a kid's yes is not the last one
  'suggested.foot': 'Say yes and it joins your list.',
  'suggested.foot@kid': 'Say yes, and a grown-up who looks after your list says yes too. Then it joins your list.',
  // the Ask sheet (questions.tsx); a kid's question reaches the kid's parents, who answer it, and the kid never sees it
  'ask.sentSub': '{name} gets it {when}, with the morning’s other questions. You’ll see the answer on {name}’s page.',
  'ask.sentSubKid': '{who, select, parent {{kid}’s parent gets it} admin {The admin gets it} admins {The admins get it} anyone {A grown-up who looks after {kid}’s list gets it} keeper {The one who keeps {kid}’s list gets it} keepers {Those who keep {kid}’s list get it} other {{kid}’s parents get it}} {when}, with the morning’s other questions. You’ll see the answer on {kid}’s page.',
  'ask.anonymous': '{name} never learns it was you. Nobody else does either.',
  'ask.anonymousKid': 'Nobody learns it was you, {who, select, parent {{kid}’s parent} admin {the admin} admins {the admins} anyone {a grown-up who looks after {kid}’s list} keeper {the one who keeps {kid}’s list} keepers {those who keep {kid}’s list} other {{kid}’s parents}} included.',
  'ask.oneAnswer': 'No chat: everyone giving to {name} sees it.',
  'ask.oneAnswerKid': 'No chat: {who, select, parent {{kid}’s parent answers} admin {the admin answers} admins {the admins answer} anyone {a grown-up who looks after {kid}’s list answers} keeper {the one who keeps {kid}’s list answers} keepers {those who keep {kid}’s list answer} other {{kid}’s parents answer}} for {kid}, and everyone giving to {kid} sees it.',
  // a question as a giver sees it on a person's page: waiting, or turned down
  'question.reaches': 'Gets it {when}, with the morning’s other questions',
  'question.reachesKid': '{who, select, parent {{kid}’s parent gets it} admin {The admin gets it} admins {The admins get it} anyone {A grown-up who looks after {kid}’s list gets it} keeper {The one who keeps {kid}’s list gets it} keepers {Those who keep {kid}’s list get it} other {{kid}’s parents get it}} {when}, with the morning’s other questions',
  // the asker's own question, waiting for the morning batch; {when} is "25 Dec at 08:00", or both clocks
  'question.arrives': 'Arrives {when}, with the morning’s other questions',
  // a guest's list (Guest.tsx): a question waiting for the morning batch, and the list's foot; {time} is the batch's
  // daily time, "08:00", or both clocks ("23:00 for you, the day before (08:00 in Zurich)")
  'question.reachesName': '{name} gets it {when}',
  'question.guestFoot': 'Anonymous: {name} never learns who asked. Questions arrive with the next morning’s batch at {time}.',
  'question.declined': 'They’d rather not say',
  'question.declinedKid': '{who, select, parent {{kid}’s parent would} admin {The admin would} admins {The admins would} anyone {A grown-up who looks after {kid}’s list would} keeper {The one who keeps {kid}’s list would} keepers {Those who keep {kid}’s list would} other {{kid}’s parents would}} rather not say',
  'question.foot': 'Asked anonymously: nobody learns who asked, {name} included. Everyone giving to {name} sees the answers.',
  'question.footKid': 'Asked anonymously: nobody learns who asked. {who, select, parent {{kid}’s parent answers} admin {The admin answers} admins {The admins answer} anyone {A grown-up who looks after {kid}’s list answers} keeper {The one who keeps {kid}’s list answers} keepers {Those who keep {kid}’s list answer} other {{kid}’s parents answer}} for {kid}, and everyone giving to {kid} sees the answers.',
  // the same, for one who answers for the kid; {names}: the others who do too ("Robin"), when {others} is some
  'question.footKeeper': 'Asked anonymously: nobody learns who asked, you included. {others, select, none {You answer} other {You or {names} answer}} for {kid}, and everyone giving to {kid} sees the answers.',
  'question.takeBackBody': '“{question}” never reaches {name}.',
  'question.takeBackBodyKid': '“{question}” never reaches {who, select, parent {{kid}’s parent} admin {the admin} admins {the admins} anyone {a grown-up who looks after {kid}’s list} keeper {the one who keeps {kid}’s list} keepers {those who keep {kid}’s list} other {{kid}’s parents}}.',
  // the questions waiting on My wishes: one's own, and those for the kids one answers for, perhaps beside another parent
  // ({kids}: "Ada" or "Ada and Tom"; {count}: one or several kids; {all}: the reader with them, "you, Ada and Tom")
  'question.homeFoot': 'Someone giving to you asked. You never learn who, and nobody else does. Everyone giving to you sees your answer.',
  'question.homeFootKids': '{count, select, one {Someone giving to {kids} asked, and you answer for {kids}. You never learn who asked, and nobody else does. Everyone giving to {kids} sees your answer.} other {Questions for {kids}, each from someone giving to the one it is about, and you answer for them. You never learn who asked, and nobody else does. Everyone giving to the one a question is about sees your answer.}}',
  'question.homeFootBoth': 'Questions for {all}, each from someone giving to the one it is about. You never learn who asked, and nobody else does. Everyone giving to the one a question is about sees your answer.',
  // the reader in that list ("you, Ada and Tom")
  'question.you': 'you',
  'question.answerHint': 'One answer: everyone giving to you sees it.',
  'question.answerHintKid': 'One answer, for {kid}: everyone giving to {kid} sees it. {kid} does not.',
  // notices (notify.tsx) about a question: a kid's reaches the parent, and a parent answers it
  'notice.question': 'A question reached you',
  'notice.questionFor': 'A question for {name} reached you',
  'notice.answered': '{name} answered your question',
  'notice.answeredKid': 'Your question for {name} has an answer',
  'notice.answerPosted': '{name} answered a question',
  'notice.answerPostedKid': 'A question about {name}’s wishes has an answer',
  // the gifts that came, after a celebration: the reader's, and for a parent a kid's ({celebration} is its name)
  'notice.sayThanks': 'The gifts for {celebration} are here: say thank you',
  'notice.sayThanksAny': 'Gifts are here: say thank you',
  // two birthdays on one day: whoever asked may be a kid's parent, and the birthday asked about a kid's
  // ({name} is whose birthday asks, {celebration} the reader's side of it: "Ada’s birthday", a name that starts the
  // sentence, as the server's names for a birthday begin with a capital in French)
  'notice.birthdayAsked': '{celebration} and {name}’s birthday fall on the same day: celebrate them together?',
  'notice.birthdayAskedAny': '{name}’s birthday is on the same day as one of yours: celebrate them together?',
  // gifts received (My wishes): a parent's include their kids' ({names}: "Ada and Tom"; in titleBoth "You, Ada and Tom")
  'received.title': 'You received',
  'received.titleKids': 'Received by {names}',
  'received.titleBoth': '{names} received',
  // the reader at the head of that list ("You, Ada and Tom received")
  'received.you': 'You',
  // whether a kid adds photos of their own (pages/Person.tsx), for whoever keeps the kid; {names} the other parents
  // ("Léo"), or the other admins while the kid has none
  'photos.title': 'Photos',
  'photos.kidMay': '{kid} may add their own photos',
  'photos.onYou': 'You still say yes to each of {kid}’s wishes, with its photo.',
  'photos.onOthers': 'You or {names} still say yes to each of {kid}’s wishes, with its photo.',
  'photos.off': 'Pictures from shops come either way.',

  // a person's page (pages/Person.tsx, slice 1.8): {name} is the person's name, {list} a celebration's
  'person.chipAll': 'All',
  'person.anyTime': 'Any time',
  'person.chipsLabel': 'Show {name}’s wishes for',
  'person.list': '{name}’s wishes',
  'person.listFor': '{name}’s list for {list}',
  'person.listAnyTime': '{name}’s wishes for any time',
  // the header's count, and the Family block's; the header leaves out a count of none, which the list right below it says
  'person.count': '{n, plural, =0 {No\u00a0wishes\u00a0yet} one {#\u00a0wish} other {#\u00a0wishes}}',
  // under a celebration's chip: "2 for Christmas", and with any-time wishes shown beside them "2 for Christmas · 1 any time"
  'person.countFor': '{n} for {list}',
  'person.countForAnyTime': '{n} for {list} · {any} any time',
  'person.countAnyTime': '{n} any time',
  'person.noWishes': 'No wishes yet.',
  // the add row under "No wishes yet." on someone else's page: together they read "No wishes yet. Suggest one for Anne."
  'person.suggestOne': 'Suggest one for {name}',
  'person.addOne': 'Add one for {name}',
  'person.changeBirthday': 'Change birthday',
  'person.addYourBirthday': 'Add your birthday',
  'person.addBirthday': 'Add {name}’s birthday',
  // the line above the list: to a giver, to a kid (who claims nothing), and on one's own page
  'person.privacy': 'Only givers see who’s getting what. {name} never does, and a wish given once is gone from every list.',
  'person.privacy@kid': 'This is what {name} would like. Making or buying something? Note it below, so the grown-ups who look after you know. {name} never sees it.',
  // a kid's parents, read-only on the kid's page and block (slice 1.8); {kid} is the kid's name, {names} the parents'
  // ("You and Robin" on the page, "you and Robin" on the block); {who} is parent or parents, or, with none chosen,
  // admin or admins (who then say yes)
  'parents.title': 'Parents',
  'parents.line': 'Parents: {names}',
  'parents.you': 'you',
  'parents.none': 'No parents chosen yet',
  'parents.foot': '{who, select, parent {This parent keeps {kid}’s list and says yes to the wishes others suggest.} other {They keep {kid}’s list and say yes to the wishes others suggest.}} Admins choose parents.',
  'parents.footNone': '{who, select, anyone {No parents are chosen and the family has no admin yet, so nobody keeps {kid}’s list or says yes to the wishes others suggest.} admin {Until parents are chosen, the admin keeps {kid}’s list and says yes to the wishes others suggest.} other {Until parents are chosen, the admins keep {kid}’s list and say yes to the wishes others suggest.}}',
  // the same, said to the kid on their own page; {names} is "Anne and Robin"
  'parents.footOwn': '{who, select, parent {{names} keeps your list and says yes to the wishes others suggest.} other {{names} keep your list and say yes to the wishes others suggest.}}',
  'parents.footNoneOwn': '{who, select, anyone {No parents are chosen and the family has no admin yet, so nobody keeps your list or says yes to the wishes others suggest.} admin {Until parents are chosen, the admin keeps your list and says yes to the wishes others suggest.} other {Until parents are chosen, the admins keep your list and say yes to the wishes others suggest.}}',
  // the same, said to a reader who keeps the list themselves (a parent, or with none chosen an admin); {others} is none
  // or some, {names} the other keepers ("Robin", "Robin and Léo")
  'parents.footKeeper': '{others, select, none {You keep {kid}’s list and say yes to the wishes others suggest.} other {You and {names} keep {kid}’s list and say yes to the wishes others suggest.}} Admins choose parents.',
  'parents.footNoneKeeper': '{others, select, none {Until parents are chosen, you keep {kid}’s list and say yes to the wishes others suggest.} other {Until parents are chosen, you and {names} keep {kid}’s list and say yes to the wishes others suggest.}}',
  // parents were chosen, but none of them is a grown-up any more: nobody keeps the list until an admin chooses again
  'parents.noneLeft': 'No parents at the moment',
  'parents.footNoneLeft': 'Admins choose parents.',
  // a kid with no parents chosen, on the kid's page to anyone but the kid (slice 4.4)
  'parents.noneFor': 'No parents chosen for {kid} yet',
  // an admin's sheet on a kid's page (slice 4.4): the same ticks as under the kid's row in Family settings
  'parents.sheetTitle': '{kid}’s parents',
  // an admin's button beside the title, to Family settings; the label is its whole name for a screen reader
  'parents.change': 'Change',
  'parents.choose': 'Choose',
  'parents.changeLabel': 'Change {kid}’s parents',
  'parents.chooseLabel': 'Choose {kid}’s parents',
  // Family (pages/Family.tsx, slice 1.7): the line under the title, or with nobody else here, the empty state and, for
  // an admin, where people are added (<link> goes to Family settings)
  'family.sub': 'Pick someone to see what they’d like. Next birthday first.',
  'family.empty': 'Nobody else is here yet.',
  // for an admin alone here: {how} is edge (under HomersLab with no invitation address, where grown-ups come from the
  // edge {edge} and Family settings can only add children) or other; <link> goes to Family settings
  'family.emptyAdmin': '{how, select, edge {Grown-ups appear here once they sign in with {edge}. Add children in <link>Family settings</link>.} other {Add people in <link>Family settings</link>.}}',
  // where someone who is not an admin lands after opening Family settings; {who} is some or none (no admin to ask),
  // {names} the admins ("Anne or Robin")
  'family.onlyAdmins': '{who, select, none {Only admins change family settings.} other {Only admins change family settings. Ask {names}.}}',
  // the headings after the people: your own page, then what grown-ups manage
  'family.you': 'You',
  'family.manage': 'Manage',
  // the row that adds a child, open to every grown-up (spec, 2026-12-25); {mode} is standalone (a Keepsake of its own,
  // where a child may get a sign-in) or other
  'family.settings': 'Family settings',
  'family.settingsSub': 'People, circles, parents, guest links and currency',
  // the add-child form's title (child.tsx), on the Family row that opens it too
  'child.title': 'Add a child',
  // Family settings (pages/HouseholdPage.tsx, slice 1.12): under the title, how many people and, once known, how many
  // guest links still stand
  'settings.sub': '{people, plural, one {# person} other {# people}}. Only admins see this page.',
  'settings.subLinks': '{people, plural, one {# person} other {# people}}, {links, plural, one {# guest link} other {# guest links}}. Only admins see this page.',
  // a person's row, which opens their page: their name, then one line "Kid · no account · Parents: Anne · birthday 3 May 2018"
  'settings.you': '{name} (you)',
  'settings.noAccount': 'no account',
  'settings.passkey': 'signs in with a passkey',
  // where they live, from their home's place (slice 4.4)
  'settings.livesIn': 'lives in {place}',
  'settings.birthday': 'birthday {date}',
  // when they last opened Keepsake, as the server says it (never a day): recently is a visit in the 4 whole weeks
  // before this week, judged as of Monday (a visit this week counts from next Monday); never shows nothing
  'settings.opened': '{when, select, recently {Opened Keepsake in the last month} longAgo {Had not opened Keepsake in the month before this week} other {}}',
  // why a row has no birthday button, in words that stay true when kids act alone (4.6): a grown-up's birthday is
  // theirs; a kid's is changed on the kid's page, naming no one who changes it (the kid may, and the parents listed
  // just before it); where every parent chosen has since become a kid, no grown-up may until parents are chosen again
  'settings.birthdayTheirs': '{name} sets their own birthday.',
  'settings.birthdayLater': '{name} adds their birthday when they next open Keepsake.',
  'settings.birthdayFirst': '{name} adds their birthday once they sign in.',
  'settings.birthdayParents': '{kid}’s birthday is changed on {kid}’s page.',
  'settings.birthdayNoParents': 'No grown-up can change {kid}’s birthday until parents are chosen again.',
  // why an admin's row has no "Reset passkeys" (standalone)
  'settings.adminRecovers': 'An admin who loses every device gets back in on the server, with keepsake recover.',
  // under the "Parents" ticks of a kid's row
  'settings.parentsHint': 'They keep {kid}’s list and say yes to the wishes others suggest. With none ticked, the admins do.',
  // under the people: removing someone is on their own page, which their row opens; {edge} is what signs people in
  // under HomersLab
  'settings.foot': 'Open someone to remove them: it is on their own page.',
  'settings.footEdge': 'Someone leaves the family in {edge}. Open a child added here to remove them.',
  // asked before a kid signs out (account.tsx, slice 1.12; the kid register only): standalone they come back with
  // their passkey, under HomersLab with {edge}
  'signOut.kidTitle': 'Sign out of Keepsake?',
  'signOut.kidBody': 'To come back, you need your passkey. A parent can help you sign in again. Your parents are told that you signed out.',
  'signOut.kidBodyEdge': 'To come back, you sign in with {edge} again. A parent can help you. Your parents are told that you signed out.',
  'signOut.kidYes': 'Sign out',
  'signOut.kidNo': 'Stay signed in',
  // "Which list is it for?" on a person's page offers the lists with a wish and their own days; this shows the rest
  'wishForm.otherList': 'More lists…',

  // removing a wish (wish-form.tsx); {wish} is its name. removeKept: a kid removing their own wish (listed or waiting for
  // a parent), which whoever looks after their list can put back (only kids read it); removeGone: anyone else's
  // removal, which deletes it
  'wish.removeTitle': 'Remove “{wish}”?',
  'wish.removeKept': 'It goes from your list. The grown-ups who look after your list can put it back.',
  'wish.removeGone': 'It goes from every list it is on. This cannot be undone.',
  'wish.remove': 'Remove',
  'wish.keep': 'Keep it',

  // a wish's price (wish-form.tsx, slice 1.1); {currency} is the price's currency code ("CHF"), {amount} and {budget}
  // amounts already written ("CHF 12,990")
  'price.label': 'Price, if you know it',
  'price.placeholder': 'Price in {currency}',
  'price.notANumber': 'The price is a number, like 24 or 24.50.',
  // a price that looks typed in another currency, asked before it is saved
  'price.bigTitle': 'Save {amount}?',
  'price.bigBody': 'That is more than most presents cost. Is it the price in {currency}?',
  'price.bigBodyDraw': 'That is more than 20 times the draw’s budget of {budget}. Is it the price in {currency}?',
  'price.bigYes': 'Yes, save it',
  'price.bigNo': 'Change it',
  // the currency a price is typed in (wish-form.tsx, currency-pick.tsx; slice 3.1, ADR 0016): the chip beside the
  // amount, its searchable list, and "Which?" for a sign several currencies share; {currency} a currency's name
  // ("Indian rupee"), {code} its code as the chip shows it ("INR"; first in the chip's name, which voice control
  // matches against what is shown), {sign} as typed ("$", "kr"), {typed} what was searched
  'price.placeholderAny': 'Price',
  'price.currencyShort': 'Currency',
  'price.currencyPick': 'Choose the currency of the price',
  'price.currencyChange': '{code}: price in {currency}. Change the currency',
  'price.currencyList': 'Currencies',
  'price.currencySearch': 'Search currencies',
  'price.currencyNotFound': 'No currency called “{typed}”.',
  'price.which': 'Which currency is “{sign}”?',
  'price.whichFirst': 'Say which currency “{sign}” is first.',
  'price.currencyFirst': 'Choose the currency of the price first.',
  'price.about': 'about {amount}',
  'price.aboutDated': 'about {amount} (rate of {day})',
  'price.convertsLegend': 'Marked ≈: others see about what it is in their own currency.',
  'price.convertsMark': '(others see about what it is in theirs)',
  'price.offer': 'Is {code} your currency? Prices in other currencies can show about what they are in {code}, just for you.',
  'price.offerYes': 'Show me {code}',
  'price.offerNo': 'No, thanks',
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
  // chipping in on a group gift someone started (gift.tsx AmountForm), and "Change my share" in the same sheet
  'chip.in': 'Chip in',
  'chip.change': 'Change my share',
  'chip.about': 'The others giving see that you chipped in, never how much. Nobody sees the total, only whether it is enough.',
  'chip.notANumber': 'An amount, like 30 or 30.50.',
  // the server's refusals (docs/i18n.md: `refusal.<code>`, the codes in apps/server/src/errors.ts), written by `message()`;
  // a code without a key here shows the server's English. These are the ones sharing the cost and chipping in can meet
  'refusal.group_gift_already': 'Someone has made this a group gift already.',
  'refusal.join_own_gift': 'They have a gift on one of the wishes on this list: they release it first.',
  'refusal.join_same_draw': 'Both are in one draw: take one of them out of it first.',
  'refusal.join_not_asked': 'Nobody asked about them any more: read the page again.',
  'refusal.kept_not_admin': 'Someone without an account cannot be an admin.',
  'refusal.kept_by_grown_up': 'Only a grown-up adds someone without an account.',
  'refusal.kid_gifts_kids': 'Grown-ups say “I’ll get it” on a wish instead.',
  'refusal.kid_gifts_for_others': 'A note is for someone else.',
  'refusal.kid_gifts_full': 'You have 50 notes already: remove one first.',
  'refusal.no_such_kid_gift': 'That note is gone. Read the page again.',
  'refusal.keeper_kept': 'Someone without an account cannot keep anyone’s list.',
  'refusal.join_not_kept': 'They have an account already: only someone without one is joined with an account.',
  'refusal.join_account': 'Choose someone who has an account, and not the person themselves.',
  'refusal.join_yourself': 'You cannot join your own account with someone.',
  'refusal.join_admins_keepers': 'Only an admin, or someone who keeps their list, answers this.',
  'refusal.taken': 'Someone is getting it already.',
  'refusal.undo_gone': 'There is nothing to undo any more: it was undone, or changed again since.',
  'refusal.no_such_notice': 'That news is no longer there.',
  'refusal.over_target': 'Your share is at most what the gift costs.',
  'refusal.share_changes_today': 'You changed your share 3 times today. You can change it again tomorrow.',
  'refusal.bought_shares_stay': 'It has been bought, so the shares stay as they are.',
  'refusal.no_currency_yet': 'The family has no currency yet. An admin sets it first.',
  // a draw's budget typed in a currency that is neither the family's nor the one the budget has (review of 3.4)
  'refusal.draw_budget_currency': 'A budget is in the family’s currency, or stays in the one it has.',
  // a draw's budget relabelled to a currency that cannot write its figure (second review of 3.4)
  'refusal.budget_not_in_currency': 'That currency can’t write this budget as it is: it has a fraction that currency doesn’t use, or it is too big.',
  // a price relabelled to a currency that cannot write its figure: CHF 12.50 in yen, which has no cents (review of 3.1)
  'refusal.price_not_in_currency': 'That currency can’t write this price as it is: it has a fraction that currency doesn’t use, or it is too big.',
  'refusal.listed_only': 'Only a wish on the list can be given.',
  'refusal.offlist_full': 'You are bringing 30 things off this list already.',
  'refusal.offlist_had': 'They have it already: it stays as it is.',
  'refusal.answer_to_named': 'Only a question asked with a name can have an answer for its asker alone.',
  'refusal.no_answer_yet': 'This question has no answer to change yet.',
  'refusal.answer_is_wish': 'It was answered with a wish: delete the answer to answer in words.',
  'refusal.joins_in_people': 'Whoever joins in is one of its people.',
  'refusal.celebrated_at_least_one': 'Someone is celebrated on it: not everyone can only join in.',
  // and those a guest can meet (slice 2.1), so a refusal on the guest page is in the page's language; a field's problem
  // keeps the server's English for now (on the guest page only a pasted control character in a name or question meets one)
  'refusal.something_wrong': 'Something went wrong.',
  // a guest's link stopped working while the page was open (stopped, given a new address, or ended)
  'refusal.link_gone': 'This link does not open any more. Ask whoever sent it for a new one.',
  'refusal.too_many_tries': 'Too many tries; wait a minute.',
  'refusal.no_such_wish': 'This wish is not on the list any more.',
  'refusal.no_such_question': 'This question is not here any more.',
  'refusal.guest_name_first': 'Tell us your name first.',
  'refusal.guest_name_household': 'Someone in the family has that name. Add something to tell you apart.',
  'refusal.display_name_like': 'Someone in the family, or a guest with a link, has a name like that. Add something to tell them apart.',
  'refusal.not_that_many_left': 'Not that many are left to get.',
  'refusal.not_claimed': 'You have not said you’ll get it.',
  'refusal.group_gift_chip_in': 'It is a group gift: chip in instead.',
  'refusal.given_already': 'You have given it already.',
  'refusal.given_and_over': 'It was given, and its celebration is over.',
  'refusal.given_unmark_first': 'It is given: mark it not given first.',
  'refusal.give_on_range': 'The day you give it is from today to a year ahead.',
  'refusal.received_stays': 'They have had it since the day you chose: it stays given.',
  'refusal.arrived_posted_only': 'Only a gift you post is marked as arrived.',
  'refusal.arrived_keepers': 'Whoever gives it, or looks after them, says it arrived.',
  'refusal.nothing_posted': 'Nothing posted to them is waiting to arrive.',
  'refusal.with_giver_adds': 'Whoever claimed it chooses who gives it with them.',
  'refusal.with_yourself': 'You give it already.',
  'refusal.with_three': 'Three people give it with you already.',
  'refusal.not_with': 'They don’t give it with you.',
  'refusal.link_ended': 'This link has ended.',
  'refusal.link_two_devices': 'This link was opened on two devices. Ask whoever sent it for a new address.',
  'refusal.guests_off': 'Guest links are off until guests can reach Keepsake.',
  'refusal.questions_waiting_yours': 'You have 3 questions waiting for them. Wait for an answer.',
  'refusal.questions_waiting_many': 'They have many questions waiting. Try again later.',
  'refusal.not_in_draw': 'You are not in this draw.',
  'refusal.not_drawn_yet': 'The names are not drawn yet.',
  'refusal.opens_together': 'Not yet: everyone opens together at the set time.',
  // and those signing in and a one-time link can meet (slice 2.2); a passkey that matched nobody and a link that is gone
  // have their own words there (signIn.noPasskey, enrol.setupGone, enrol.inviteGone)
  'refusal.passkey_not_verified': 'The passkey could not be checked. Try again.',
  'refusal.sign_in_step_expired': 'This sign-in step took too long. Start again.',
  'refusal.passkey_enrolled_already': 'This passkey is set up already. Sign in with it instead.',
  // a one-time link opened where the edge signs people in (HomersLab): it has no use there
  'refusal.sign_in_at_edge': 'Here you sign in with the family’s account, not with a link from Keepsake.',
  // the birthday asked first, as the server checks it again
  'refusal.birthday_whole_date': 'Choose the day and the month, and write the year.',
  'refusal.birthday_date': 'Choose the day and the month. The year is optional.',
  'refusal.birthday_has_come': 'That day has not come yet: check the year.',
  'refusal.movable_date_needed': 'Add its date for next time first.',
  'refusal.movable_once_past': 'To make it a one-off, give it a date still to come.',
  'refusal.movable_page_old': 'This page is out of date for this celebration. Read the page again, then make your change.',
  'refusal.movable_replaces_gone': 'That date has changed since. Read the page again, then make your change.',
  // a session that ended under a page (standalone: the server's signed_out; under HomersLab: the edge's redirect on a
  // write, EdgeRedirect); the page and what was typed stay. And the person removed meanwhile (the birthday asked first)
  'refusal.signed_out': 'You’ve been signed out. Sign in again in a new tab, then try this again.',
  'refusal.no_such_person': 'This person is not here any more.',
  // circles (slice 4.1c), as Family settings › Circles and a draw's form meet them
  'refusal.no_such_circle': 'This circle is not here any more.',
  'refusal.circle_admins_stewards': 'Only an admin or someone who keeps this circle can change who is in it.',
  'refusal.circle_stewards_by_admin': 'Only an admin changes who keeps a circle.',
  'refusal.circle_steward_grown_up': 'Only a grown-up can keep a circle.',
  'refusal.circle_one_home': 'Someone here already lives in another home. A person lives in one home.',
  'refusal.circle_one_auto_home': 'Only one home can take new people.',
  'refusal.circle_home_only': 'Only a home has a place and “Where parcels go”.',
  'refusal.draw_people_apart': 'Everyone in a draw has to see each other, and some of these people share no circle.',

  // the account sheet (account.tsx): what is yours to set, then this device's appearance and notifications
  'account.aboutYou': 'About you',
  'account.aboutYouSub': 'Sizes, likes and birthday',
  // ---- pages/You.tsx: "About you" (/you, slice 4.8), the one home of what is about oneself and not a wish
  'you.sub': 'Your birthday, your sizes and likes, and your names.',
  // its status on the Family tab's "You" row, joined with " · ": one size as written ("Shoes EU 38"), or how many
  'you.oneSize': '{label} {value}',
  'you.sizes': '{n, plural, one {# size} other {# sizes}}',
  'you.likes': '{n, plural, one {# like} other {# likes}}',
  // how many "Please no"s
  'you.pleaseNo': '{n, plural, one {# to avoid} other {# to avoid}}',
  'you.nothingYet': 'Nothing yet, so givers are guessing',
  'you.noBirthday': 'No birthday yet',
  // the group that leads to one's own list, which is on the Wishes tab only
  'you.wishes': 'Your wishes',
  'you.wishesRow': 'Your list is on Wishes',
  'account.language': 'Language',
  // a language not ready yet (not in READY: its screens are not all in it, or no native reader has checked them;
  // French too until the extraction sweep); {name} is the language's own name
  'account.languageBeta': '{name} (beta)',
  'account.languageFoot': 'Keepsake is in this language on every device you sign in on. A language marked beta still shows some words in English.',
  'account.timeZone': 'Time zone',
  // {zone} is this device's time zone, written as its main city
  'account.timeZoneAuto': 'Automatic ({zone})',
  'account.timeZoneFoot': 'Saved with your account. Your days follow it: the countdown, “today” and your own birthday. Automatic follows the device you are using.',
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
  // a push on the lock screen (public/sw.js), stored by the page in the language of the person the device's pushes are
  // for: the same two strings for every push, never what it is about (ADR 0010, ADR 0015)
  'push.title': 'Keepsake',
  'push.body': 'Something new in Keepsake',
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

  // the public welcome (pages/SignIn.tsx, ADR 0014 and 0020, slice 1.11): what Keepsake is, then three doors (sign in,
  // new in the family, got a link). The edge is named only in the sign-in button: {edge} is what signs people in
  // (KEEPSAKE_EDGE_NAME, "Homeward" by default). "Keepsake" stays in Latin letters in every language. <soft> is the
  // lighter end of the headline beside the card on a wide screen; welcome.display is the large title on a phone
  'welcome.introTitle': 'Wishes and celebrations for the family. <soft>The surprise stays a surprise.</soft>',
  'welcome.introText': 'Every wish for a birthday, for Christmas or for any time; names drawn so only you know yours; questions asked anonymously. What others get you, Keepsake never tells you.',
  'welcome.display': 'Wishes and celebrations for the family',
  'welcome.title': 'Welcome to Keepsake',
  'welcome.lede': 'What others get you stays a surprise.',
  'welcome.signIn': 'Sign in with your {edge} account',
  // the doors under the button, named as a group for a screen reader
  'welcome.doors': 'Other ways in',
  'welcome.newTitle': 'New in the family?',
  // no word of an email: the edge mails someone let in only from homelab 8.2 on, which adds that sentence back
  'welcome.newText': 'Make an account and someone in the family lets you in.',
  // the same door when the edge gives no address to ask from
  'welcome.newAsk': 'Ask someone in the family to invite you.',
  'welcome.join': 'Ask to join',
  'welcome.linkTitle': 'Got a link from someone?',
  'welcome.linkText': 'Open it from the message it came in. It shows the wishes it was made for, with no account.',
  // where someone stands, reached only from the edge's own pages and mails (`/welcome?s=waiting|approved|invited`):
  // waiting's link comes with the approval mail (homelab 8.1 and 8.2), so its email sentence is true once anyone sees it;
  // invited is where the invitation flow lands once the account exists, never the invitation message itself
  'welcome.waitingTitle': 'Thanks for asking to join',
  'welcome.waitingText': 'Someone in the family has been told and will let you in. You’ll get an email once you’re in; then sign in here.',
  'welcome.approvedTitle': 'You’re in',
  'welcome.approvedText': 'Someone in the family let you in. Sign in to see the family’s wishes.',
  'welcome.invitedTitle': 'Your account is ready',
  'welcome.invitedText': 'Your account comes from an invitation by someone in the family. Sign in to see the family’s wishes.',
  // offline (the service worker serves the kept page) or Keepsake not answering: no button then
  'welcome.offline': 'Keepsake can’t be reached right now. Check you’re online, then try again.',

  // signing in (pages/SignIn.tsx, slice 2.2): standalone signs in with a passkey; under HomersLab {edge} signs people in
  // (KEEPSAKE_EDGE_NAME, "Homeward" by default). What Keepsake is, beside the card, is the welcome's (welcome.intro*).
  // The page does not know yet whether a kid is reading, so these have no kid variant
  'signIn.fromEdge': 'Open Keepsake from {edge}',
  'signIn.edgeSignsIn': '{edge} signs you in; Keepsake has no sign-in of its own here.',
  'signIn.title': 'Sign in',
  'signIn.sub': 'With the passkey on this computer or your phone.',
  'signIn.lede': 'What others get you stays a surprise. Your passkey signs you in; there is no password.',
  // standalone before its first admin: {file} is the setup link's file, "keys/setup-link.txt", in <code>
  'signIn.setupTitle': 'Keepsake needs its first admin.',
  'signIn.setupBody': 'Open the setup link in the file <code>{file}</code>, beside Keepsake’s data folder. It works once, for 24 hours; a restart keeps it until then, and a new one is written there once it expires.',
  'signIn.button': 'Sign in with a passkey',
  // while the browser asks for the passkey, on "Sign in with a passkey" and "Create a passkey"
  'signIn.waiting': 'Waiting for your passkey…',
  // the two rows under the button, named as a group for a screen reader; {command} is "keepsake recover", in <code>
  'signIn.noPasskeyHere': 'No passkey here?',
  'signIn.newTitle': 'New here?',
  'signIn.newText': 'An admin of the family makes you a sign-in link.',
  'signIn.lostTitle': 'Lost every device?',
  'signIn.lostText': 'An admin can reset your passkeys; you are told first and can call it off. An admin who lost every passkey asks whoever runs Keepsake for a recovery link (<code>{command}</code>).',
  // why signing in did not work: no passkey here matched anyone, or the browser used none (it cannot tell whether there
  // was none for Keepsake on this device or the window was closed)
  'signIn.noPasskey': 'No passkey for Keepsake on this device yet. Ask an admin for a sign-in link.',
  'signIn.noPasskeyRetry': 'No passkey for Keepsake on this device yet. Ask an admin for a sign-in link. If there is one, try again.',

  // a one-time link (pages/SignIn.tsx Enrol): the first admin's setup link, or an invite. {name} is the invited
  // person's name; {title} one of the three titles, said again beside the card; {file} "keys/setup-link.txt"
  'enrol.setupBadge': 'One-time setup link',
  'enrol.inviteBadge': 'One-time sign-in link',
  'enrol.setupTitle': 'Set up Keepsake',
  'enrol.welcome': 'Welcome, {name}',
  'enrol.makeTitle': 'Make your passkey',
  'enrol.display': '{title}. <soft>No password, ever.</soft>',
  'enrol.setupLede': 'You become the family’s admin. A passkey on this device signs you in; there is no password.',
  'enrol.lede': 'A passkey on this device signs you in; there is no password.',
  'enrol.setupFoot': 'The link works once and only on this machine’s address. Nobody becomes admin by arriving first.',
  'enrol.foot': 'The link works once. Whoever made it can make you another.',
  'enrol.name': 'Your name',
  'enrol.nameHint': 'As the family calls you.',
  'enrol.label': 'A name for this passkey',
  'enrol.labelHint': 'So you know it again in your list of passkeys.',
  'enrol.create': 'Create a passkey',
  'enrol.incomplete': 'This link is incomplete. Open the whole link again.',
  'enrol.setupGone': 'This setup link has been replaced, used or has expired. Use the newest one in {file}: one that expires is replaced there within a minute.',
  'enrol.inviteGone': 'This sign-in link was used, cancelled or replaced, or it has expired. Ask whoever made it for a new one.',

  // a new passkey's name, filled in for the person to change (pages/SignIn.tsx passkeyName): the person's and the
  // device's ("Inês’s iPhone"), or the device's alone ("This iPhone"). {device} is iPhone, iPad, mac, androidPhone,
  // androidTablet, chromebook, windows, linux, or anything else for a device it cannot tell; iPhone, iPad, Mac and
  // Chromebook are names, never translated
  'passkey.nameOf': '{name}’s {device, select, iPhone {iPhone} iPad {iPad} mac {Mac} androidPhone {Android phone} androidTablet {Android tablet} chromebook {Chromebook} windows {Windows PC} linux {Linux PC} other {device}}',
  'passkey.nameThis': '{device, select, iPhone {This iPhone} iPad {This iPad} mac {This Mac} androidPhone {This Android phone} androidTablet {This Android tablet} chromebook {This Chromebook} windows {This Windows PC} linux {This Linux PC} other {This device}}',
  // the name a passkey gets when the person empties the box
  'passkey.default': 'Passkey',
  // the browser made or used no passkey (closed, refused), or cannot use one at all (passkeys.ts)
  'passkey.notUsed': 'The passkey was not used. Try again when you are ready.',
  'passkey.unsupported': 'This browser cannot use passkeys. Open Keepsake in an up-to-date browser.',

  // the birthday asked before anything else, once (birthday.tsx AskBirthday): the last step of signing up, and for
  // someone who was here before it was asked; {name} is the reader's own name
  'askBirthday.tab': 'Your birthday',
  'askBirthday.display': 'Nobody’s day is missed.',
  'askBirthday.title': 'When were you born, {name}?',
  'askBirthday.lede': 'Everyone in the family has one here, so nobody’s day is missed. Only you can set or change yours.',
  'askBirthday.continue': 'Continue',
  'askBirthday.notYou': 'Not {name}? Sign out',
  // the three boxes of a birthday and their form (birthday.tsx), wherever a birthday is set; the hint says the year is
  // optional (slice 4.3) and whose age the family sees: the reader's own, or the person's whose birthday it is
  'birthdayForm.day': 'Day',
  'birthdayForm.month': 'Month',
  'birthdayForm.year': 'Year',
  'birthdayForm.save': 'Save',
  'birthdayForm.hintSelf': 'The year is optional. It becomes a celebration every year. The family sees the day, and the age you turn if you show it; guests never do.',
  'birthdayForm.hintOther': 'The year is optional. It becomes a celebration every year. The family sees the day, and the age they turn if it is shown; guests never do.',
  // the switch under a birthday with its year (slice 4.3): whether the family reads the age; on by default. {name} is
  // the person whose birthday it is (a kid, set by their parent)
  'birthdayForm.showAgeSelf': 'Show my age',
  'birthdayForm.showAgeOther': 'Show {name}’s age',
  'birthdayForm.ageShownSelf': 'The family sees the age you turn.',
  'birthdayForm.ageShownOther': 'The family sees the age {name} turns.',
  'birthdayForm.ageHiddenSelf': 'The family sees the day only. Only you see the year.',
  'birthdayForm.ageHiddenSelf@kid': 'The family sees the day only. Only you and the grown-ups who look after your list see the year.',
  'birthdayForm.ageHiddenOther': 'The family sees the day only. Only {name} and the grown-ups who look after {name}’s list see the year.',
  // what is wrong with the boxes: {month} is the month's name ("February"), {year} the year as written ("1985"),
  // {days} how many days that month has (28 to 30; 29 for February without a year)
  'birthdayForm.dayMonth': 'Choose the day and the month.',
  'birthdayForm.fourDigits': 'Write the year with four digits, like 1985.',
  'birthdayForm.shortMonth': '{month} {year} has only {days} days.',
  'birthdayForm.shortMonthAny': '{month} has only {days} days.',
  'birthdayForm.notYet': 'That day has not come yet: check the year.',

  // people as the reader reads them (household.tsx)
  'person.you': 'You',
  'person.someone': 'Someone',
  // a kid's language, set by whoever keeps the kid (slice 2.5) on the kid's page
  'person.kidLanguage': 'Language',
  'person.kidLanguageUnset': 'Not chosen yet (their device’s)',
  'person.kidLanguageFoot': 'Keepsake is in this language on every device {name} signs in on.',
  'toast.kidLanguageSaved': 'Language saved for {name}.',
  'role.admin': 'Admin',
  'role.adult': 'Grown-up',
  'role.kid': 'Kid',

  // the words around dates (format.ts; the dates themselves come from Intl)
  'format.on': 'on {date}',
  'format.dateTime': '{date}, {time}',
  'format.slot': '{from} to {to}',
  'format.since': 'from {month}',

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
  // the last day something works, where it ends at the household's midnight and this device's clock reads another time
  // then: {date} is the household's day ("26 December"), {time} that midnight on this device ("15:00", or "27 Dec, 13:00")
  'clock.untilEnd': '{date} in {place} ({time} for you)',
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

  // the tag on a kid's wish waiting for a yes (wish.tsx, slice 1.3): whom it waits for, one of the kid's parents, an
  // admin while the kid has none, or a grown-up when nobody can be named (a household with no admin)
  'wish.waiting': '{who, select, admin {Waiting for an admin} admins {Waiting for an admin} anyone {Waiting for a grown-up} keeper {Waiting for whoever keeps the list} keepers {Waiting for whoever keeps the list} other {Waiting for a parent}}',
  // slice 5.1b: on a kid's home, their own wishes waiting for a grown-up's yes, each with whom it waits for
  'waiting.title': 'Waiting for a yes',
  'waiting.foot': 'Once someone says yes, it joins your list, and you are told.',
  // the list a wish is for, when it is for a celebration this page was not sent (an any-time wish reads person.anyTime)
  'wish.forUnknown': 'A celebration',

  // "Said no" (said-no.tsx, slice 5.1a): a no keeps the wish 30 days, to bring back; on the home screen and a kid's
  // page. {wish} is the wish's name, {name} a person's, {list} a celebration's name, {when} "today", "yesterday" or
  // "on 26 Nov" (never last in a sentence: a short month may end in a full stop). The toast after a no has an Undo.
  'saidNo.title': 'Said no',
  'saidNo.foot': 'Kept for 30 days. Bring one back and it waits for a yes again.',
  'saidNo.toast': 'Said no to {wish}.',
  'saidNo.byYou': 'You said no {when}, for {list}.',
  'saidNo.byYouAny': 'You said no {when}, for any time.',
  'saidNo.by': '{name} said no {when}, for {list}.',
  'saidNo.byAny': '{name} said no {when}, for any time.',
  // who said no is no longer in the family, or not someone the reader sees
  'saidNo.byNobody': 'Said no {when}, for {list}.',
  'saidNo.byNobodyAny': 'Said no {when}, for any time.',
  // whose it was, where it is not the reader's: someone's idea for a kid, or the kid's own wish a parent said no to
  'saidNo.suggestionFor': 'A suggestion for {name}',
  'saidNo.ownWish': '{name}’s own wish',
  'saidNo.bringBack': 'Bring back',
  'saidNo.bringBackLabel': 'Bring back: {wish}',
  'saidNo.backToast': '{wish} is back, waiting for a yes.',
  // slice 5.1b: the word that may follow a no, from whoever said it: to the one who suggested the wish, or to the kid
  // ({name}) whose own wish it was. They read it with the no
  'saidNo.addWord': 'Add a word',
  'saidNo.changeWord': 'Change the word',
  'saidNo.wordFor': 'A word for whoever suggested it',
  'saidNo.wordForKid': 'A word for {name}',
  'saidNo.wordHint': 'Optional. They read it with the no, the next morning. It does not say who said no.',
  'saidNo.wordHint@kid': 'If you like. Whoever suggested it reads it the next morning.',
  'saidNo.wordHintKid': 'Optional. {name} reads it with the no.',
  'saidNo.saveWord': 'Save',
  'saidNo.cancelWord': 'Cancel',
  'saidNo.yourWord': 'Your word: “{word}”',
  'saidNo.wordSaved': 'Saved. It goes with the no.',

  // asked before the names are drawn (draw.tsx, slice 1.4): {n} is how many draw, guests by link included
  // the hint of the "Draw together" field, after the clock it is typed on ("Your time, Adelaide.")
  'draw.togetherHint': 'Optional: nobody opens theirs before this time, so everyone opens at once.',
  'draw.runTitle': '{n, plural, one {Draw the name for # person?} other {Draw the names for # people?}}',
  'draw.runBody': 'Everyone is told.',
  'draw.runBodyGuests': 'Everyone is told. Guests by link see it when they next open their link.',
  'draw.runYes': 'Draw the names',
  'draw.runNo': 'Not yet',
  // the day to show who drew whom, checked in the form before it is saved; {date} is a day already written ("25 Dec 2026")
  'draw.revealAfter': 'Who drew whom can be shown from {date}, the day after the celebration, or kept secret for good.',
  'draw.revealDay': 'Choose the day to show who drew whom, or keep it secret for good.',
  'draw.revealLater': 'The names are drawn: the day to show who drew whom cannot be before {date}.',
  'draw.revealSecret': 'The names were drawn to stay secret for good: who drew whom cannot be shown now.',

  // a kid's parents on Family settings (HouseholdPage.tsx, slice 1.4), asked before a tick changes them; {name} is the
  // grown-up ticked, {kid} the kid. first/last: added to the body where the admins did it until now, or will do it
  'parents.makeTitle': 'Make {name} a parent of {kid}?',
  'parents.makeTitleYou': 'Make yourself a parent of {kid}?',
  'parents.makeBody': '{name} says yes before a wish joins {kid}’s list, answers questions for {kid} and can change {kid}’s list. {name} is told.',
  'parents.makeBodyYou': 'You say yes before a wish joins {kid}’s list, answer questions for {kid} and can change {kid}’s list.',
  'parents.first': 'Until now the admins did this.',
  'parents.makeYes': 'Make {name} a parent',
  'parents.makeYesYou': 'Make me a parent',
  'parents.dropTitle': 'Take {name} off {kid}’s parents?',
  'parents.dropTitleYou': 'Take yourself off {kid}’s parents?',
  'parents.dropBody': '{name} no longer says yes to {kid}’s wishes or answers questions for {kid}.',
  'parents.dropBodyYou': 'You no longer say yes to {kid}’s wishes or answer questions for {kid}.',
  'parents.last': 'With no parent ticked, the admins do it.',
  'parents.dropYes': 'Take off',
  'parents.no': 'Not now',
  'notice.parentMade': '{by} made you a parent of {kid}: you say yes before a wish joins {kid}’s list',
  'notice.keeperMade': '{by} made you a keeper of {name}’s list: you add their wishes and birthday, and answer questions for them',
  'toast.saved': 'Saved.',

  // the household's currency (HouseholdPage.tsx, slice 1.4): a list of the currencies the browser knows. Changing it
  // relabels nothing (slice 3.4): every price, group-gift target and draw budget keeps the currency it was typed in, and
  // only amounts typed from then on start in the new one. {code}, {before} and {after} are currency codes ("EUR"):
  // {before} the family's currency until now, {after} the one chosen. {n} is how many prices and budgets in {before} the
  // admin sees; with none it still asks, saying that amounts keep their currency, since there may be amounts they cannot
  // see (a group gift for their own wish) or amounts in other currencies
  'currency.title': 'Currency',
  'currency.label': 'The family’s currency',
  'currency.sub': 'New prices and draw budgets start in it.',
  'currency.unset': 'Choose a currency',
  'currency.changeTitle': 'Change the currency to {code}?',
  'currency.changeBody': '{n, plural, =0 {Amounts already here keep their currency.} one {The one price or budget already here stays in {before}.} other {The # prices and budgets already here stay in {before}.}} New prices and draw budgets start in {after}.',
  'currency.changeYes': 'Change to {code}',
  'currency.changeNo': 'Keep {code}',

  // "Prices that look like another currency" on Family settings (odd-prices.tsx, slice 3.1): admins only, once; {name}
  // whose wish it is, {wish} its name, {amount} a price already written ("CHF 129,900")
  'odd.title': 'Prices that look like another currency',
  'odd.sub': 'Before prices kept their own currency, a price typed as “₹1,299” was saved in the family’s currency. These look like that. Choose the currency each was really in: one you change stays here until the list is closed.',
  'odd.row': '{name} · {amount}',
  'odd.currencyOf': 'Currency of {wish}',
  'odd.more': '{n, plural, one {# more after these.} other {# more after these.}}',
  'odd.done': 'The rest are right',
  'odd.doneTitle': 'Keep the rest as they are?',
  'odd.doneBody': 'Their prices stay in the currency shown. This list does not come back.',
  'odd.doneYes': 'Keep them',
  'odd.doneNo': 'Go back',
  'odd.rowRelabelled': '{name} · {amount} · currency changed',
  'odd.save': 'Save',
  'odd.saveOf': 'Save the currency of {wish}',
  'odd.finish': 'Close this list',
  'odd.finishTitle': 'Close this list?',
  'odd.finishYes': 'Close it',
  'toast.oddRelabelled': 'Now {amount}.',
  'toast.oddDone': 'Done. Every price keeps its currency.',

  // one's own birthday, said to its person (blocks.tsx, MyWishes.tsx, Celebrations.tsx, slice 1.9): only for a birthday
  // of the reader alone that Keepsake names; {age} is the age they turn, {name} the reader's name
  'birthday.yours': 'Your birthday',
  'birthday.youTurn': 'You turn {age}',
  // someone else's age on their birthday page; on a shared one each, in order, the first said whole and the rest after
  // it, as in "Léo turns 30, you 27" (blocks.tsx turnsText); {name} is a person's name, {age} the age they turn
  'birthday.turns': 'Turns {age}',
  'birthday.nameTurns': '{name} turns {age}',
  'birthday.thenYou': 'you {age}',
  'birthday.thenName': '{name} {age}',
  'birthday.happy': 'Happy birthday, {name}!',
  'birthday.today': 'It is your birthday',
  'birthday.todayTurns': 'You turn {age} today',
  // its own day is today and the family celebrates it on another, or it is celebrated today away from its own day
  'birthday.celebrating': 'Celebrating your birthday',
  // the home page's link to one's own birthday
  'birthday.see': 'See your birthday',
  // inside sentences on one's own birthday page, where its title says "Your birthday"; {n} wishes for it
  'birthday.addWish': 'Add a wish for your birthday',
  'birthday.aWish': 'A wish for your birthday',
  'birthday.forYours': '{n} for your birthday',
  'birthday.nothingForYours': 'Nothing for your birthday yet',
  // My wishes' lists: the any-time list and its add row, and the list of wishes left from celebrations that are over
  'wishes.anyTime': 'Any time',
  'wishes.addAnyTime': 'Add a wish for any time',
  'wishes.earlier': 'From earlier celebrations',
  // the home header over the countdown ("Christmas is in" / "9 days"; "Your birthday is" / "tomorrow"); {name} is the
  // next celebration's name, "Your birthday" for one's own
  'next.isIn': '{name} is in',
  'next.is': '{name} is',
  // the countdown's number of days, more than one
  'countdown.days': '{n, plural, one {# day} other {# days}}',
  // another birthday on the same day, on the year's row (Celebrations.tsx) and the card on a birthday's page
  // (same-day.tsx); {name} is the other birthday's name ("Léo’s birthday"), never the one the row or page is about
  'sameDay.row': 'Same day as {name}',
  'sameDay.rowYours': 'Same day as your birthday',
  'sameDay.heading': '{name} is the same day',
  'sameDay.headingYours': 'Your birthday is the same day',
  'sameDay.headingOther': 'Another birthday is the same day',
  // one's own draw before and after it is seen (draw.tsx, Guest.tsx): the button opens it on a tap
  'draw.tapToSee': 'Tap to see who you drew',
  'draw.hiddenTitle': 'Hidden again',
  'draw.hiddenSub': 'Only you know.',
  // the draw's area, named for a screen reader (hold.tsx DrawStage), on one's own page and a guest's
  'draw.yours': 'Your draw',

  // ---- slice 2.4: hosting and admin (draw.tsx, days.tsx, links.tsx, celebration-form.tsx, child.tsx, import.tsx,
  // pages/HouseholdPage.tsx) ----
  // a celebration's draw (draw.tsx): the line under "Kids draw too", as it is now; {names} is a list of kids' names
  'draw.kidsOff': 'Off: only grown-ups draw names.',
  'draw.kidsOnAll': 'On: kids in it draw a name as well.',
  'draw.kidsOn': '{n, plural, one {On: {names} draws a name as well.} other {On: {names} draw a name as well.}}',
  // one's own card (DrawCard): {name} the host, {when} an instant, {amount} the budget, {celebration} its name
  'draw.redrawn': '<b>The names were drawn again.</b> Your person may have changed.',
  'draw.notYet': 'Not drawn yet',
  'draw.hostDraws': '{name} draws the names.',
  'draw.drawnSoon': 'The names are drawn soon.',
  'draw.together': 'Opens together',
  'draw.togetherAt': 'Everyone opens theirs at once: {when}.',
  'draw.sealed': 'It opens once you confirm your new sign-in.',
  'draw.soon': 'Soon.',
  'draw.whoTitle': 'Who will it be?',
  'draw.about': 'About {amount}.',
  // the budget in another currency than the reader's (slice 3.3b): {amount} the budget in its own currency, {mine}
  // about what it is in the reader's, already rounded, {day} the day of an exchange rate that is not recent ("12 Dec")
  'draw.aboutFor': 'About {amount} (about {mine} for you).',
  'draw.aboutForDated': 'About {amount} (about {mine} for you, rate of {day}).',
  'draw.onlyYouKnow': 'Only you will know.',
  'draw.lead': 'For {celebration} you give to',
  'draw.onlyYouSee': 'Only you can see this name.',
  'draw.guestNoList': '{name} joined by link and keeps no list here.',
  'draw.seeWishes': 'See {name}’s wishes',
  'draw.ask': 'Ask {name} something',
  'draw.hide': 'Hide the name',
  'draw.unreadable': 'It does not open',
  'draw.unreadableSub': 'Its key is not on the server any more. {name} can draw the names again.',
  'draw.unreadableSubNoHost': 'Its key is not on the server any more. The host can draw the names again.',
  'draw.left': 'They have left',
  'draw.leftSub': 'The person you drew is no longer in the family.',
  // everyone's state and the host's part (DrawRest); {celebration} its name, {day} the day it was drawn ("26 Nov"; French
  // writes it "28 déc.", so a sentence after it starts with a colon there, never a second full stop)
  'draw.title': 'The draw',
  'draw.foot': 'Each person draws someone to give to; only they learn who.',
  'draw.youDraw': 'You draw the names',
  'draw.youDrew': 'You drew the names',
  'draw.setUpSub': 'Set up who draws, then draw them here.',
  'draw.setUp': 'Set up the draw',
  'draw.sheetNew': 'Draw names for {celebration}',
  'draw.againTitle': 'Draw the names again?',
  'draw.againBodyOpened': 'Everyone’s person changes, and everyone opens theirs again.',
  'draw.againBody': 'Everyone’s person may change.',
  'draw.againYes': 'Draw again',
  'draw.notNow': 'Not now',
  'draw.removeTitle': 'Remove the draw?',
  'draw.removeBody': 'Whoever drew someone loses their person. The celebration and its wishes stay.',
  'draw.removeYes': 'Remove the draw',
  'draw.keep': 'Keep it',
  'draw.kidsTitleOn': 'Kids draw too?',
  'draw.kidsTitleOff': 'Only grown-ups draw?',
  'draw.saveRedrawBody': 'Saving this draws the names again: everyone’s person may change.',
  'draw.saveRedrawYes': 'Save and draw again',
  'draw.byLink': '{name} by link',
  'draw.revealed': 'Everyone in the draw can see who drew whom.',
  'draw.revealOn': 'Who drew whom is shown on {date}.',
  'draw.secret': 'Who drew whom stays secret for good.',
  'draw.opened': '{opened} of {total} opened their draw',
  'draw.drawing': '{total} drawing names',
  'draw.openedLabel': 'Opened their draw',
  'draw.kidsToo': 'Kids draw too',
  'draw.drawnAgain': '{day}. Drawing again changes everyone’s person.',
  'draw.drawnKept': '{day}. Who drew whom stays as it is now.',
  'draw.again': 'Drawing again changes everyone’s person.',
  'draw.kept': 'Who drew whom stays as it is now.',
  'draw.whenIn': 'When everyone who draws is in, draw them here.',
  'draw.run': 'Draw the names',
  'draw.options': 'Options',
  'draw.hostDrew': '{name} drew the names',
  'draw.hostDrawsRow': '{name} draws the names',
  'draw.theHostDrew': 'The host drew the names',
  'draw.theHostDraws': 'The host draws the names',
  // who shouldn't draw whom: a pair, pairs one after another ({pairs}), and the line that holds them
  'draw.exclusions': 'Who shouldn’t draw whom',
  'draw.pair': '{a} and {b}',
  'draw.pairsSep': '; ',
  'draw.pairsOnlyYou': '{pairs} · only you see this',
  'draw.pairsTitle': 'Who drew whom',
  'draw.pairRow': '{giver} → {receiver}',
  'draw.giverLeft': 'Someone who left',
  'draw.receiverLeft': 'someone who left',
  'draw.revealSheet': 'When to show who drew whom',
  'draw.optionsTitle': 'Draw options',
  // the draw's options (DrawFields, DrawForm); {currency} a currency code. draw.budgetKept follows draw.budgetHint when a
  // budget from before the family's currency changed is still in the old one (slice 3.4): {kept} is the budget's own
  // currency code ("CHF"), {now} the family's ("EUR"), which a new figure is typed in
  'draw.locked': 'Its day has come: only when to show who drew whom can change.',
  'draw.whoDraws': 'Who draws',
  'draw.atLeast': 'At least four (five with “Not last year’s person”). Nobody draws themselves, and the rules must leave nobody able to work out someone else’s person.',
  'draw.budget': 'Budget ({currency})',
  'draw.budgetHint': 'Optional: what each gift should cost about.',
  'draw.budgetKept': 'This budget stays in {kept}; a new figure is in {now}.',
  'draw.togetherLabel': 'Draw together',
  'draw.exclusionsHint': 'Couples, or whoever lives together: they never draw each other, either way. Only you see this.',
  'draw.removePair': 'Remove<sr> {a} and {b}</sr>',
  'draw.onePerson': 'One person',
  'draw.someone': 'Someone',
  'draw.pairAnd': 'and',
  'draw.theOther': 'The other',
  'draw.someoneElse': 'someone else',
  'draw.add': 'Add',
  'draw.notLastYear': 'Not last year’s person',
  'draw.notLastYearOn': 'On: nobody draws the person they drew last year.',
  'draw.notLastYearOff': 'Off: anyone may draw last year’s person again.',
  'draw.reveal': 'Show who drew whom',
  'draw.revealOnHint': 'On: everyone in the draw sees every pair from this day (after the celebration).',
  'draw.revealOffHint': 'Off: it stays secret for good.',
  'draw.from': 'From',
  'draw.saveAgainTitle': 'Save and draw again?',
  'draw.saveAgainBody': 'Saving these draws the names again: everyone’s person may change.',
  'draw.save': 'Save',
  'draw.whenSaid': 'The names are drawn when you say so, on the celebration’s page.',

  // the day to celebrate on (days.tsx). {day} is a day of the month with its article where the language needs one
  // ("the 16th", "le 16", from `days.the`, or "le 16 janvier" from `days.theDate`); {date} a day written large
  // ("16 January") without one; {weekday} its weekday ("Saturday"); {names} a list of names; {n} how many names it holds
  'days.the': 'the {n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}',
  'days.theDate': '{date}',
  'days.weekdayDate': '{weekday} {date}',
  'days.morning': 'Morning',
  'days.lunch': 'Lunch',
  'days.afternoon': 'Afternoon',
  'days.evening': 'Evening',
  'days.allDay': 'All day',
  'days.ownTime': 'Own time',
  'days.partTime': '{part}, {time}',
  // a day's answers counted, put one after another with a comma
  'days.can': '{n} can',
  'days.maybe': '{n} maybe',
  'days.cant': '{n} can’t',
  'days.noAnswers': 'No answers yet',
  // on a celebration's page
  'days.anotherDay': 'Celebrating on another day?',
  'days.notSure': 'Not sure of the day?',
  'days.stays': 'The birthday stays on {day}. Choose the day and time you get together, or ask the family.',
  'days.askOrSet': 'Ask the family which day suits, or set another day and time.',
  'days.choose': 'Choose the day and time',
  'days.whichCome': 'Which days can you come?',
  'days.answers': 'The answers',
  'days.when': 'When do you celebrate?',
  // asked: {who} is me (the reader asked) or other ({name} asked, "Someone" when nobody is known)
  'days.asking': 'Asking the family for a day',
  'days.askedDays': '{who, select, me {You asked} other {{name} asked}} about {days, plural, one {1 day} other {# days}}. {answered} of {asked} answered.',
  'days.askedGrownUps': '{who, select, me {You asked} other {{name} asked}} the grown-ups which day suits.',
  'days.hiddenFrom': 'Hidden from {names}.',
  'days.sayWhen': 'Say when you can come',
  'days.seeAnswers': 'See the answers',
  'days.changeMine': 'Change my answers',
  // chosen
  'days.notKnow': '{n, plural, one {{names} does not know about the other day.} other {{names} do not know about the other day.}}',
  'days.hiddenTell': 'Hidden from {names}: you tell them when you like.',
  'days.follow': 'Gifts and reminders follow {day}.',
  'days.youSee': 'You see what you got from {day}.',
  'days.theySee': '{n, plural, one {{names} sees what they got from {day}.} other {{names} see what they got from {day}.}}',
  'days.nextYear': 'Next year is on {day} again.',
  'days.setLabel': 'The day you celebrate',
  'days.bornOn': 'Born on',
  'days.ownDay': 'Its own day',
  'days.turns': '{weekday}, turns {age}',
  'days.celebrating': 'Celebrating',
  'days.chose': '{n, plural, one {{names} chose} other {{names} chose}}',
  'days.weekdayTime': '{weekday}, {time}',
  'days.weekdayAllDay': '{weekday}, all day',
  'days.change': 'Change the day or time',
  // asking or picking (PlanForm)
  'days.atMost': 'At most {n} days.',
  'days.bothTimes': 'Set both times, or choose All day.',
  'days.bothTimesFor': 'Set both times for {date}, or choose All day.',
  'days.endsStarts': 'It ends when it starts. Change one of the times.',
  'days.stopTitle': 'Stop asking?',
  'days.stopBody': 'The days and their answers go.',
  'days.stopYes': 'Stop asking',
  'days.backTitle': 'Back to {date}?',
  'days.backBody': 'The day and time you chose go.',
  'days.backYes': 'Go back',
  'days.backTo': 'Back to {date}',
  'days.keep': 'Keep it',
  'days.fromWhen': 'From when to when?',
  'days.sameTime': 'Same time every day',
  'days.daysList': '{days}.',
  'days.tapDay': 'Tap a day to set its time.',
  'days.askAbout': 'Ask about {n, plural, one {1 day} other {# days}}',
  'days.celebrateOnDate': 'Celebrate on {date}',
  'days.celebrateOn': 'Celebrate on {day}',
  'days.changeDays': 'Change the days',
  'days.changeDay': 'Change the day',
  'days.askOrPick': 'Ask or pick',
  'days.askFamily': 'Ask the family',
  'days.pickIt': 'I’ll pick it',
  'days.tapDays': 'Tap the days that could work, or draw across them.',
  'days.tapTheDay': 'Tap the day.',
  'days.yourRinged': 'Your day is ringed.',
  'days.theirRinged': '{name}’s day is ringed.',
  'days.ownRinged': 'Its own day is ringed.',
  'days.canSeePoll': '{n, plural, one {{names} can see the poll} other {{names} can see the poll}}',
  'days.canSeeDay': '{n, plural, one {{names} can see the day} other {{names} can see the day}}',
  'days.askedTooSees': '{n, plural, one {{names} is asked too, and sees the answers.} other {{names} are asked too, and see the answers.}}',
  'days.knows': '{n, plural, one {{names} knows when you celebrate.} other {{names} know when you celebrate.}}',
  'days.hiddenYouTell': 'Hidden from {names}. You tell them when you like.',
  'days.kidsToo': 'Kids answer too',
  'days.kidsAsked': '{n, plural, one {{names} is asked too.} other {{names} are asked too.}}',
  'days.grownUpsOnly': 'Only grown-ups are asked.',
  'days.nextTime': 'Next: the time',
  'days.tapAbove': 'Tap the days above',
  'days.tapOneAbove': 'Tap a day above',
  // the calendar and the time
  'days.monthBefore': 'The month before',
  'days.monthNext': 'The next month',
  'days.dayOwn': '{day}, its own day',
  'days.partOfDay': 'Part of the day',
  'days.from': 'From',
  'days.to': 'To',
  // answering (AnswerForm): {who} is me (the reader picks), named ({name} picks) or other (nobody named)
  'days.whichCanCome': 'Which days can {name} come?',
  'days.picker': '{celebration}. {who, select, me {You pick} named {{name} picks} other {The day is picked}} from the answers.',
  'days.answerFor': 'Who you answer for',
  'days.bestSoFarLive': 'Best so far: {day}',
  'days.bestSoFar': 'Best so far',
  'days.dayTime': '{day}, {time}',
  'days.timeCounts': '{time}. {counts}',
  'days.iCan': 'I can',
  'days.canOther': 'Can',
  'days.maybeAnswer': 'Maybe',
  'days.iCant': 'I can’t',
  'days.cantOther': 'Can’t',
  'days.othersSee': '{own, select, yes {The others see your answers.} other {The others see these answers.}} {who, select, me {You can change them until you pick.} named {You can change them until {name} picks.} other {You can change them until the day is picked.}}',
  'days.left': '{n, plural, one {One more day to answer} other {# days to answer}}',
  'days.sendAll': 'Send the answers',
  'days.sendMine': 'Send my answers',
  // the answers (Results), lower case where they are put one after another: {form} is me (the reader alone), withMe
  // ({names} lists the others and then days.you, so the verb agrees with the reader), one or other (as many names as
  // {names} holds); {how} all, most or other
  'days.you': 'you',
  'days.saysCan': '{form, select, me {you can} withMe {{names} can} one {{names} can} other {{names} can}}',
  'days.saysCant': '{form, select, me {you can’t} withMe {{names} can’t} one {{names} can’t} other {{names} can’t}}',
  'days.saysMaybe': '{form, select, me {you maybe} withMe {{names} maybe} one {{names} maybe} other {{names} maybe}}',
  'days.suits': '{day} suits {how, select, all {everyone} most {most of you} other {best so far}}',
  'days.answered': '{answered} of {asked} answered.',
  'days.notAnswered': '{form, select, me {You have not yet.} withMe {{names} have not yet.} one {{names} has not yet.} other {{names} have not yet.}}',
  'days.pick': 'Pick<sr> {day}</sr>',
  'days.reminded': 'Reminded today',
  'days.remindMany': 'Remind the {n} who have not answered',
  'days.remind': 'Remind {names}',
  'days.changeAsk': 'Change what you ask',

  // guest links on the household's side (links.tsx): {label} is who a link is for, as its maker typed it (free text);
  // {until} and {day} when it ends, written by format.ts; {when} how long ago ("today", "on 26 Nov")
  'links.worksUntilOpens': 'Works until {until}, or {opens, plural, one {# open} other {# opens}}.',
  'links.worksUntilOnly': 'Works until {until}.',
  'links.worksOpens': 'Works {opens, plural, one {# open} other {# opens}}.',
  'links.madeTitle': 'The link for {label}',
  'links.sendYourself': 'Send it yourself: it is shown only now, and it opens on two devices.',
  'links.dontOpenPerson': 'Don’t open it yourself, and never send it to {name}: it shows what is taken.',
  'links.dontOpenDraw': 'Don’t open it yourself, and never send it to anyone in the draw: it shows whom {label} drew and what is taken.',
  'links.24h': '24 hours',
  'links.7d': '7 days',
  'links.30d': '30 days',
  'links.1y': 'A year',
  'links.anyNumber': 'Any number',
  'links.once': 'Once',
  'links.times': '{n} times',
  'links.howLong': 'How long it works',
  'links.gift': 'Choosing a gift',
  'links.giftSub': 'Until {day}, a week after {celebration}. Opens 20 times.',
  'links.giftSubNoCelebration': 'Until {day}. Opens 20 times.',
  'links.quick': 'A quick look',
  'links.quickSub': '24 hours. Opens 5 times.',
  'links.quickNote': 'After that they can’t come back to change what they said they’d get.',
  'links.own': 'Your own',
  'links.ownSub': 'Pick the time and the number.',
  'links.worksFor': 'It works for',
  'links.opensLabel': 'It opens',
  'links.howOften': 'How often it opens',
  'links.keepTitle': 'Keep {label}’s link longer',
  'links.newTitle': 'A link to {name}’s list',
  'links.keepSub': 'The same link works again, and they keep everything they did with it.',
  'links.whoFor': 'Who it is for',
  'links.whoForPlaceholder': 'Godmother, the neighbours',
  'links.keepLonger': 'Keep it longer',
  'links.make': 'Make the link',
  // where a link stands, in a line
  'links.asked': 'Asked for a new link {when}',
  'links.endedAgo': 'Ended {when}',
  'links.opensUsed': '{n, plural, one {Its one open is used} other {All # opens are used}}',
  'links.untilDay': 'Until {day}',
  'links.noEnd': 'No end',
  'links.opensLeft': '{left} of {max} opens left',
  'links.none': 'No links yet.',
  // a link's story, lower case, put one after another with " · "; {name} the name its guest gave
  'links.opened': 'opened {when}',
  'links.openedAs': 'opened {when} as {name}',
  'links.notOpened': 'not opened yet',
  'links.secondDevice': 'on a second device {when}',
  'links.newAddress': 'new address {when}',
  'links.newAddressCount': 'new address {when} ({n} so far)',
  'links.made': 'made {day}',
  'links.addressTitle': 'A new address for {label}?',
  'links.addressBody': 'The old one stops working at once, on every device. {label} keeps everything done with it.',
  'links.addressYes': 'Make a new address',
  'links.notNow': 'Not now',
  'links.stopTitle': 'Stop the link for {label}?',
  'links.stopBody': 'It stops working at once, on every device, for good.',
  'links.stopFrees': 'What they only said they’d get is free for others again.',
  'links.stopYes': 'Stop it',
  'links.keepIt': 'Keep it',
  'links.keepLongerFor': 'Keep longer<sr> for {label}</sr>',
  'links.newAddressFor': 'New address<sr> for {label}</sr>',
  'links.stopFor': 'Stop<sr> the link for {label}</sr>',
  'links.off': 'Links for guests work once {edge} lets guests in. Until then nobody outside the family can open one.',
  'links.makeRow': 'Make a link',
  'links.shared': 'Shared by link',
  'links.sharedFoot': 'People outside the family see {name}’s wishes by your link and can say they’ll get one, so nobody buys a thing twice. {name} never sees the link or who.',
  'links.cousins': 'Cousins by link',
  'links.cousinsFoot': 'Each guest draws with everyone, sees their own person’s list and can ask them a question. The link ends with the celebration’s day. Inviting after the draw draws the names again.',
  'links.guestName': 'The guest’s name',
  'links.invite': 'Invite',

  // a celebration's form (celebration-form.tsx); {name} is the celebration's name. The common names are the names a
  // celebration starts with, in the reader's language
  'celebrationForm.everyone': 'Everyone',
  'celebrationForm.adults': 'Adults only',
  'celebrationForm.kids': 'Kids only',
  'celebrationForm.christmas': 'Christmas',
  'celebrationForm.easter': 'Easter',
  'celebrationForm.secretSanta': 'Secret Santa',
  'celebrationForm.addedNoDraw': '{name} is added, without its draw',
  'celebrationForm.setUpLater': 'Set up the draw on the celebration’s page with other options.',
  'celebrationForm.open': 'Open {name}',
  'celebrationForm.name': 'Name',
  'celebrationForm.common': 'Common names',
  'celebrationForm.date': 'Date',
  'celebrationForm.place': 'Place',
  'celebrationForm.optional': 'Optional.',
  // its own time zone (slice 3.8); {place} is the family's place, or the one typed for it, or its zone's main city
  'celebrationForm.timeZone': 'Time zone',
  'celebrationForm.timeZoneFamily': 'The family’s ({place})',
  'celebrationForm.timeZoneSame': 'Its times are the family’s.',
  'celebrationForm.timeZoneOwn': 'Its times read “18:00 in {place}”, with each person’s own time beside them.',
  'celebrationForm.timeZoneKeeps': 'The time already chosen stays at {time}, in this time zone, and whoever it concerns is told.',
  'celebrationForm.timeZoneSeen': 'Whoever’s birthday it is sees the time zone too.',
  'celebrationForm.yearly': 'Every year on this date',
  'celebrationForm.yearlyOn': 'It comes back on this date each year, and its wishes follow.',
  'celebrationForm.yearlyOff': 'Once, on this day.',
  'celebrationForm.repeats': 'How often',
  'celebrationForm.once': 'Once',
  'celebrationForm.moves': 'Every year, the date moves',
  'celebrationForm.movesHint': 'Like Easter or Diwali: you give each year’s date, and Keepsake asks you for the next one about two months before.',
  'celebrationForm.nextOn': 'Next on {date}.',
  'celebrationForm.movesPast': 'This date has passed: Keepsake will ask you for the next one in time.',
  'celebrationForm.birthdayHint': 'Only for whoever was born that day: nobody else’s wishes are on it. Its date follows their birthdate.',
  'celebrationForm.birthdaysCome': 'Birthdays come by themselves.',
  'celebrationForm.birthdaysComeBody': 'Everyone in the family sets their own birthdate, and it becomes a celebration here. For any other day, give it another name.',
  'celebrationForm.forWhom': 'Who is celebrated',
  'celebrationForm.forWhomHint': 'They have a list for it: each can put their own wishes on it.',
  'celebrationForm.tickGroup': 'Tick a group',
  'celebrationForm.onlyYou': 'Only you for now: nobody else can put wishes on it.',
  'celebrationForm.someoneCelebrated': 'Tick at least one person who is celebrated.',
  'celebrationForm.joinsIn': 'Who joins in',
  'celebrationForm.joinsInHint': 'They give, and can be in its draw, with no list of their own for it.',
  'celebrationForm.joinsAskTitle': '{name} joins in?',
  'celebrationForm.joinsAskBody': '{name} will have no list for it: their wishes for it stay, for any time.',
  'celebrationForm.joinsAskYes': 'Yes, joins in',
  'celebrationForm.joinsAskNo': 'Keep celebrated',
  'celebrationForm.draw': 'Draw names',
  'celebrationForm.drawOn': 'On: each person draws someone to give to; only they learn who.',
  'celebrationForm.drawOff': 'Off: no draw (you can set one up later).',
  'celebrationForm.save': 'Save',
  'celebrationForm.add': 'Add the celebration',

  // adding a child, and a kid's own sign-in (child.tsx); {name} is the child's name, {date} a day ("Fri, 25 Dec 2026")
  // adding someone whose name reads like another's, and a one-time sign-in link: for a child and a grown-up alike
  'newPerson.anywayTitle': 'Add {name} anyway?',
  'newPerson.anywayYes': 'Add {name}',
  'newPerson.changeName': 'Change the name',
  'signInLink.title': 'A one-time link for {name}',
  'signInLink.newTitle': 'A new link for {name}?',
  'signInLink.newBody': 'The one made before stops working at once.',
  'signInLink.newYes': 'Make a new link',
  'signInLink.notNow': 'Not now',
  'signInLink.cancelTitle': 'Cancel {name}’s link?',
  'signInLink.cancelYes': 'Cancel the link',
  'signInLink.keepIt': 'Keep it',
  'child.signsIn': '{name} signs in',
  'child.signsInNone': 'The child signs in',
  'child.anywayBody': 'Someone here has a name like {name} already, so the two would read alike.',
  'child.writeName': 'Write their name.',
  'child.onlyGuardian': 'Only {name}’s parent or legal guardian can add them. Tick the box if that is you.',
  'child.inFamily': '{name} is in the family',
  'child.openOn': 'Open this link on {name}’s own phone or tablet.',
  'child.done': 'Done',
  'child.onlyParents': 'Only for their parents and legal guardians.',
  'child.name': 'Name',
  'child.born': 'When they were born',
  'child.bornHint': 'The year is optional. It becomes a celebration every year.',
  'child.signsInOn': 'You get a link to open on their own phone or tablet.',
  'child.signsInOff': 'No: you keep their list. You can change this later.',
  'child.iAm': 'I am {name}’s parent or legal guardian',
  'child.iAmTheir': 'I am their parent or legal guardian',
  'child.everyoneSees': 'Nobody else should add a child. The whole family sees {name}, their birthday and their wishes.',
  'child.everyoneSeesThem': 'Nobody else should add a child. The whole family sees them, their birthday and their wishes.',
  'child.add': 'Add',
  'child.linkBody': 'It works once, until {date}. Whoever has it can sign in as {name}.',
  'child.cancelBody': 'It stops working at once, whoever has it. You can make a new one any time.',
  'child.signIn': '{name}’s sign-in',
  'child.waits': 'A link waits for {name}, until {date}.',
  'child.noSignIn': '{name} does not sign in: you keep their list.',
  'child.let': 'Let {name} sign in',

  // the sheet's one-time import (import.tsx). The sheet's tab ({tab}: "Gift List"), its columns ({columns}, {column}) and
  // its statuses ({reserved}, {bought}) keep the names they have in the file, so they are placeholders, never translated. {n}, {rows}, {wishes}, {claims} and {left} are counts; why rows were left out, and what changed, each
  // counted ("2 with no person"), put one after another
  'import.noPerson': '{n} with no person',
  'import.noItem': '{n} with no item',
  'import.bought': '{n} already bought',
  'import.personSkipped': '{n} whose person is skipped',
  'import.personUnmapped': '{n} whose name is not matched yet',
  'import.itemTooLong': '{n} with an item over 120 characters',
  'import.listFull': '{n} with a list already full (300)',
  'import.linkDropped': '{n} with a link that is not a web address (left out)',
  'import.priceDropped': '{n} with a price that is not a number, or no currency yet (left out)',
  'import.buyerUnknown': '{n} whose “{column}” is nobody who could claim it (no claim made)',
  'import.notInCelebration': '{n} with a celebration the person is not part of (any time instead)',
  'import.noteCut': '{n} with a note cut to 500 characters',
  'import.rows': '{n, plural, one {# row} other {# rows}}',
  'import.wishes': '{n, plural, one {# wish} other {# wishes}}',
  'import.claims': '{n, plural, one {# claim} other {# claims}}',
  'import.rowsLeftOut': '{n, plural, one {# row left out} other {# rows left out}}',
  'import.what': '{claims, plural, =0 {Import {wishes, plural, one {# wish} other {# wishes}}} other {Import {wishes, plural, one {# wish} other {# wishes}} and {claims, plural, one {# claim} other {# claims}}}}',
  'import.button': '{what}…',
  'import.ask': '{what}?',
  'import.tooBig': 'The file is over 512 KB: save only the “{tab}” tab as CSV.',
  'import.tab': 'The “{tab}” tab, as CSV',
  'import.summary': '{rows, plural, one {# row} other {# rows}}: {wishes, plural, one {# wish} other {# wishes}}, {claims, plural, one {# claim} other {# claims}}, {left, plural, one {# row left out} other {# rows left out}}',
  'import.columns': '{columns}',
  'import.chooseAnother': 'Choose another',
  'import.choose': 'Choose the CSV file',
  'import.nameRows': '{name} · {rows, plural, one {# row} other {# rows}}',
  'import.who': 'Who {name} is',
  'import.choosePerson': 'Choose…',
  'import.skip': 'Skip their rows',
  'import.whatFor': 'What {name} is for',
  'import.anyTime': 'Any time',
  'import.buyersNone': '“{column}” names that match nobody make no claim: {names}.',
  'import.leftOut': 'Left out: {reasons} ({count, plural, one {row} other {rows}} {list}).',
  'import.changed': 'Imported with a change: {warnings}.',
  'import.notReady': 'Choose who each name is, or skip their rows, to import.',
  'import.once': 'Do it once: there is no undo. Keepsake keeps nothing of the file but the wishes and claims it makes.',
  'import.notYet': 'Not yet',
  'import.import': 'Import',
  'import.for': 'For {names}',
  'import.claimsSub': 'From the {reserved} and {bought} rows; only the people giving see them',
  'import.skippedOf': '{name}’s rows, as you chose',
  'import.done': 'Imported',
  'import.doneBody': '{wishes, plural, one {# wish} other {# wishes}} and {claims, plural, one {# claim} other {# claims}}; {left, plural, one {# row left out} other {# rows left out}}. The sheet can be retired now.',
  'import.currencyFirst': 'Set the currency first, or prices are left out.',

  // Family settings (pages/HouseholdPage.tsx), with what the slices before already put in the catalogue (settings.*,
  // currency.*, household.*); {name} is someone's name, {edge} the edge's name, {date} a day ("Fri, 25 Dec 2026")
  'household.people': 'People',
  'household.peopleSub': 'Add someone: a child, or a grown-up with the one-time sign-in link you send them. A new link for someone appears right under them.',
  'household.peopleSubEdge': 'People and roles come from {edge}. Children can be added here, and kids’ parents are set here.',
  'household.anywayBody': 'A guest by link is called {name} too, so their claims would read alike.',
  'household.cancelBody': 'It stops working at once, whoever has it. {name} and their wishes stay; you can make a new link any time.',
  'household.signOutTitle': 'Sign {name} out on every device?',
  'household.signOutBody': 'Their passkeys stay: they sign in again with one.',
  'household.signOutYes': 'Sign out',
  'household.resetTitle': 'Reset {name}’s passkeys?',
  'household.resetBody': 'For when they lost every device. {name} is told at once and can call it off. Their passkeys go and they are signed out everywhere an hour after another admin says yes too (or a day from now); then you send them a new sign-in link.',
  'household.resetYes': 'Reset passkeys',
  'household.notNow': 'Not now',
  // a reset waiting: {when} is tomorrow (no time known) or other ({from}, an instant); {admin} who said yes
  'household.resetApproved': '{admin} said yes: press Reset passkeys again from {when, select, tomorrow {tomorrow} other {{from}}} to reset them. {name} is told, and can call it off until then.',
  'household.resetAsked': 'Asked: press Reset passkeys again from {when, select, tomorrow {tomorrow} other {{from}}} to reset them, or sooner, an hour after another admin presses it too. {name}, the other admins and the people of their draws are told; {name} can call it off.',
  'household.anotherAdmin': 'Another admin',
  'household.linkMade': 'Link made {made}, works until {until}',
  'household.newLink': 'Make a new link<sr> for {name}</sr>',
  'household.makeLink': 'Make a sign-in link<sr> for {name}</sr>',
  'household.cancelLink': 'Cancel link<sr> ({name})</sr>',
  'household.signOutDevices': 'Sign out their devices<sr> ({name})</sr>',
  'household.resetButton': 'Reset passkeys<sr> ({name})</sr>',
  'household.linkSend': 'Send it to {name} yourself. It works once, until {date}.',
  'household.links': 'Guest links',
  'household.linksSub': 'Every share link and personal draw link but those to your own wishes. No address is shown again; Stop ends one at once.',
  'household.import': 'Import the sheet, once',
  'household.importSub': 'The “{tab}” tab saved as CSV. First a dry run: nothing is written until you import.',
  'household.birthdayOf': '{name}’s birthday',
  'household.invite': 'Invite someone',
  'household.inviteSub': 'In {edge}, in a new tab. They appear here once they open Keepsake.',
  // a guest's "I'll get it" (when.tsx GiveDaySheet, slice 1.10): taken on the tap, said in a sentence, then the day as
  // chips (the celebration's own name and day, then these two). {name} is whose wish it is, {wish} its name, {day} a
  // day written large ("24 December"). Only the guest sees the day; the day after it, the person sees the gift received
  'claim.taken': 'Noted: you’re giving {name} “{wish}”.',
  'claim.when': 'When will you give it?',
  'claim.unknown': 'I don’t know yet',
  'claim.other': 'Another day',
  'claim.foot': 'Only you see the day. From the day after, {name} sees it as received.',
  'claim.notMe': 'Not me after all',
  'claim.dayToast': 'Saved: you give it on {day}.',
  'claim.laterToast': 'Fine. Say the day when you know it, here on the list.',
  'claim.letGoToast': 'Done: the others giving may get it now.',
  // a wish someone else is giving, on the guest page: in words, never struck through
  'guest.taken': 'Already taken',
  // the guest page (pages/Guest.tsx, ADR 0009, slice 2.1): before Open, a link that does not open, the hero, what the
  // page says about the link, the list and its foot. {name} is whose list it is, {by} the first name of whoever made the
  // link, {date} a day ("24 December", or with both clocks "26 Dec 2026 in Zurich (15:00 for you)"), {when} the same
  // with a time where it has one; {button} is 'guest.open', the button's own word. "Two devices" (guest.openDevices,
  // guest.elsewhere*, guest.secondTitle, guest.forgetBody, refusal.link_two_devices) is today's fixed cap: once it
  // follows the link's visit limit (decided 2026-12-26; ADR 0020 records it with the guest-link slices), slice 7.6
  // rewrites these with the number, as it rewrites the banner
  'guest.openTitle': 'A wish list for you',
  'guest.openLabel': 'Open the link',
  'guest.openHint': 'Tap {button} to see it on this phone or computer.',
  'guest.open': 'Open',
  'guest.openDevices': 'Opens on two devices, like your phone and your computer.',
  'guest.endedTitle': 'This link has ended',
  'guest.endedKept': 'What you said you’d get is kept.',
  'guest.offTitle': 'Guests can’t come in yet',
  'guest.offNotice': 'Nothing is wrong with your link',
  'guest.offBody': 'This family hasn’t opened its door to guests yet. Keep the link and try it again later, or tell whoever sent it.',
  'guest.elsewhereTitle': 'Opened on two devices already',
  'guest.elsewhereNotice': 'A link opens on two devices',
  'guest.elsewhereBody': 'It was opened on two others before. If that wasn’t you, tell whoever sent it: they can give the same link a new address, and you keep everything you did with it.',
  'guest.goneTitle': 'This link does not open',
  'guest.goneNotice': 'It opens nothing (any more)',
  'guest.goneBody': 'It may have been stopped, given a new address, or its celebration may be over. Ask whoever sent it for a new address.',
  'guest.askNew': 'Ask for a new link',
  'guest.askNewHint': 'Whoever sent it gets a note. You can ask once a day.',
  'guest.asked': 'Asked. They’ll get back to you.',
  // the hero: its first line, its title where there is no person yet, and a draw link's celebration and day
  'guest.hello': 'Hello, {name}',
  'guest.shared': 'A list shared with you',
  'guest.inDraw': 'You are in the draw',
  'guest.yourDraw': 'Your draw',
  'guest.celebrationDay': '{celebration}, {date}',
  // under the hero: who made the link and when it ends; how many more visits it opens ({n}: none, one, more)
  'guest.sharedBy': 'Shared by {by}.',
  'guest.worksUntil': 'Works until {when}.',
  'guest.sharedByUntil': 'Shared by {by}. Works until {when}.',
  'guest.opensLeft': '{n, plural, =0 {This is the last time this link opens} one {This link opens once more} other {This link opens # more times}}',
  'guest.needLonger': 'Need longer? Ask {by}.',
  'guest.needLongerAnyone': 'Need longer? Ask whoever sent it.',
  'guest.secondTitle': 'This link is open on two devices',
  'guest.secondBody': 'The second one since {date}. If that wasn’t you, tell whoever sent it: they can give the link a new address, and you keep everything you did with it.',
  // a link given a new address: when; how many it has had ({n}, more than one); when the earlier one was last opened
  'guest.reissuedTitle': 'This link got a new address on {date}',
  'guest.reissuedCount': 'It has had {n} new addresses.',
  'guest.reissuedLastOpened': 'The earlier one was last opened on {date}. If that wasn’t you, tell whoever sent it.',
  'guest.reissuedNever': 'The earlier one was never opened.',
  // the list: its name for a screen reader, empty, its foot (a draw link's ends on {date}), how many are wanted, and a
  // wish's shop link, which shows only the shop's address ({host}) and says the rest to a screen reader (<sr>)
  'guest.listLabel': '{name}’s wishes',
  'guest.empty': 'Nothing on the list yet.',
  'guest.foot': 'Say you’ll get one and the others giving see it is taken. {name} never sees who is getting what.',
  'guest.footUntil': 'Say you’ll get one and the others giving see it is taken. {name} never sees who is getting what. This link works until {date}.',
  'guest.wanted': '{n} wanted',
  'guest.openAt': '<sr>Open {wish} at </sr>{host}',
  'guest.forget': 'Forget this link on this device',
  'guest.forgetTitle': 'Forget this link on this device?',
  'guest.forgetBody': 'This device still counts as one of the two it opens on. If you have used both, it opens nowhere new until whoever sent it gives it a new address.',
  'guest.forgetYes': 'Forget it',
  'guest.forgetNo': 'Keep it',
  // the currency the guest reads prices in, at the page's foot (slice 2.5): kept on their link; until slice 3.2 a price
  // shows only in the currency it was written in
  'guest.pricesInFoot': 'Kept for this link. A price stays in the currency it was written in.',
  // the name a guest gives before claiming
  'guest.nameTitle': 'First, your name',
  'guest.nameAbout': 'The family sees it on what you say you’ll get, never on the person it’s for. Until you give your name, you can look but not claim.',
  'guest.nameLabel': 'Your name',
  'guest.nameSave': 'That’s me',
  // a draw guest's draw: opened ({celebration} its name, then the name drawn, large), or not yet; the line under it is
  // these sentences one after another. {amount} the budget, {when} the time everyone opens at, {place} where it is
  'guest.drawLead': 'For {celebration} you give to',
  'guest.drawOnlyYou': 'Only you can see this name.',
  'guest.drawReceiverGuest': '{name} joined by link too and keeps no list here.',
  'guest.drawNotYet': 'Not drawn yet',
  'guest.drawWho': 'Who will it be?',
  'guest.drawTogether': 'Opens together',
  'guest.drawAtOnce': 'Everyone opens theirs at once: {when}.',
  'guest.drawBudget': 'About {amount}.',
  // the budget in another currency than the one the guest reads prices in, as 'draw.aboutFor' and 'draw.aboutForDated'
  'guest.drawBudgetFor': 'About {amount} (about {mine} for you).',
  'guest.drawBudgetForDated': 'About {amount} (about {mine} for you, rate of {day}).',
  'guest.drawOpened': '{opened} of {total} opened theirs.',
  'guest.drawTotal': '{n} drawing names.',
  'guest.drawAt': 'At {place}.',
  // a person's sizes, likes and "please no" (Guest.tsx; the person's page joins in the sweep's third part); the guest's
  // foot: {name} is the person, {since} "from October 2026" (format.ts)
  'profile.title': 'Sizes and likes',
  'profile.likes': 'Likes',
  'profile.pleaseNo': 'Please no',
  'guest.profileFoot': 'Kept by {name}’s family.',
  'guest.profileFootSizes': 'Kept by {name}’s family; sizes {since}.',
  // the star beside a wish its person wants most (icons.tsx Star), for a screen reader
  'wish.mostWanted': 'Most wanted',
  // a guest's question on a kid's list (slice 2.1, the follow-up of 1.3): the kid's parents answer, or the admins while
  // the kid has none ({who} as in the keys about a kid above); {time} as in 'question.guestFoot'
  'question.guestFootKid': 'Anonymous: nobody learns who asked. {who, select, parent {{kid}’s parent answers} admin {The admin answers} admins {The admins answer} anyone {A grown-up who looks after {kid}’s list answers} other {{kid}’s parents answer}} for {kid}. Questions arrive with the next morning’s batch at {time}.',

  // a member's "When will you give it?" (when.tsx WhenSheet): the calendar at the occasion's day. {name} is whose wish
  // it is, {wish} its name, {date} a day written large ("24 December"), {weekday} its weekday ("Thursday"), {occasion}
  // the celebration on that day; the foot's first sentence is bold (<b>)
  'when.lead': 'When will you give {name} “{wish}”?',
  'when.pick': 'Pick a day',
  'when.later': 'Or say it later.',
  'when.weekdayFor': '{weekday}, {occasion}',
  'when.prevMonth': 'The month before',
  'when.nextMonth': 'The next month',
  'when.dayLabel': '{weekday} {date}',
  'when.dayLabelToday': '{weekday} {date}, today',
  'when.keyGive': 'You give it',
  'when.keyHas': '{name} has it',
  'when.footDay': '<b>From {weekday} {date} {name} sees it as received.</b> Until the end of {day} you can change the day or let the wish go.',
  'when.footNone': 'The day after you give it, {name} sees it as received. Only you see the day you choose.',
  'when.giveOn': 'Give it on {date}',
  'when.unknown': 'I don’t know the day yet',

  // what a giver sees and does on a wish (gift.tsx), a guest included: their own line ({state} claimed, bought or given;
  // {date} the day they give it), the others' ({names} "Anne and Robin", {n} how many), the actions
  'gift.get': 'I’ll get it',
  'gift.mine': '{state, select, claimed {You’re getting this} bought {You bought this} other {You gave this}}',
  'gift.mineOn': '{state, select, bought {You bought this, and giving it on {date}} other {You’re getting this, and giving it on {date}}}',
  'gift.getting': '{n, plural, one {{names} is getting this} other {{names} are getting this}}',
  'gift.boughtBy': '{n, plural, one {{names} bought this} other {{names} bought this}}',
  'gift.claimedOf': '{claimed} of {quantity} claimed',
  // a guest who took a gift, as the household sees them: their name, and their link's label where it is another
  'gift.guest': '{name} (guest)',
  'gift.guestLabel': '{name} (guest: {label})',
  'gift.imported': 'An imported reservation',
  // a group gift says only whether it is enough, and the reader's own share ({amount})
  'gift.groupBought': 'Bought',
  'gift.groupGiven': 'Given',
  'gift.groupEnough': 'Enough',
  'gift.groupNotEnough': 'Not enough yet',
  'gift.yourShare': 'Your share {amount}',
  'gift.sayDay': 'Say when you give it',
  'gift.changeDay': 'Change the day',
  'gift.oneMore': 'One more',
  'gift.markBought': 'Mark bought',
  'gift.bought': 'Bought',
  'gift.given': 'Given',
  'gift.notGiven': 'Not given yet',
  'gift.release': 'Release the imported reservation',
  'gift.releaseTitle': 'Release the imported reservation?',
  'gift.releaseBody': 'It came with the sheet and is nobody’s here. Once released, anyone giving may get it.',
  'gift.releaseYes': 'Release it',
  'gift.releaseNo': 'Keep it',
  'gift.shareBack': 'Take my share back',
  'gift.openAgain': 'Open again',
  'gift.notGroup': 'Not a group gift',
  'gift.how': '{how, select, bring {You’ll bring it} post {You’ll post it} other {Someone will bring it}}',
  'gift.onItsWay': 'Posted: on its way to {name}',
  'gift.postedBy': '{n, plural, one {{names} posted this: on its way} other {{names} posted this: on its way}}',
  'how.title': 'How will it get there?',
  'how.bring': 'I bring it',
  'how.post': 'I post it',
  'how.someone': 'Someone brings it',
  'how.parcels': 'Where parcels for {name} go',
  'how.postFoot': 'Once it has arrived, say so here: only then does {name} see it as received.',
  'how.bringToast': 'Saved: you bring it.',
  'how.postToast': 'Saved: you post it.',
  'how.someoneToast': 'Saved: someone brings it.',
  'how.unsaidToast': 'Saved: how it gets there is not said.',
  'check.still': 'It was for {date}. Still giving it?',
  'check.yesGiven': 'Yes, given',
  'check.late': 'It’s late: move the day',
  'check.arrived': 'You posted it for {date}. Did it reach {name}?',
  'check.arrivedYes': 'It arrived',
  'check.notYet': 'Not yet',
  'check.notYetToast': 'Fine. Say “It arrived” here once it has.',
  'together.add': 'Give together',
  'together.title': 'Give it together',
  'together.about': 'Up to three grown-ups can give it with you. Any of you can mark it bought or given, and {name} thanks you all.',
  'together.none': 'Nobody else here can give it with you.',
  'together.line': 'Together with {names}',
  'together.stepOff': 'Step off',
  'together.steppedOff': 'You stepped off. {name} still gives it.',
  'together.added': '{partner} gives it with you now.',
  'together.removed': '{partner} no longer gives it with you.',
  'together.tellsTitle': 'Show {partner} this gift?',
  'together.tells': 'This tells {partner} you are giving to {name}.',
  'together.tellsYes': 'Add {partner}',
  'together.tellsNo': 'Not now',
  'together.tellsWith': '{n, plural, one {This tells {partner} that {names} gives to {name} with you.} other {This tells {partner} that {names} give to {name} with you.}}',
  'together.tellsThem': '{n, plural, one {This tells {names} that {partner} gives to {name}.} other {This tells {names} that {partner} gives to {name}.}}',
  'together.also': 'You also give one with {name}',

  // the Ask sheet (questions.tsx AskSheet), a guest's too: its title and promises, the questions to start from (copy,
  // not data: each a whole question the asker may send as it is), and once sent
  'ask.title': 'Ask {name}',
  'ask.sub': 'Anonymously: nobody learns it was you.',
  'ask.anonymousTitle': 'Anonymous.',
  'ask.morning': 'Questions arrive together each morning, so the time gives nobody away.',
  'ask.oneAnswerTitle': 'One answer.',
  'ask.startFrom': 'Start from',
  'ask.starterSize': 'Which size?',
  'ask.starterColour': 'Which colour?',
  'ask.starterHave': 'Do you have one already?',
  'ask.starterBig': 'Big or small?',
  'ask.starterDoKeep': 'Something to do, or something to keep?',
  'ask.label': 'Your question for {name}',
  'ask.hint': 'Up to 200 characters, about their wishes.',
  'ask.send': 'Send it anonymously',
  'ask.sent': 'Sent, anonymously',
  'ask.yourQuestion': 'Your question',
  'ask.done': 'Done',
  // a person's questions as a giver (or a guest) sees them, and the questions for the reader on My wishes; {wish} a
  // wish's name, {text} the answer as typed, {date} "26 Nov"
  'question.title': 'Questions and answers',
  'question.yours': 'Yours',
  'question.noAnswer': 'No answer yet',
  'question.answeredWish': 'Answered with a wish: {wish}',
  'question.quoted': '“{text}”',
  'question.none': 'No questions yet.',
  'question.askSomething': 'Ask {name} something',
  'question.takeBack': 'Take it back',
  'question.takeBackTitle': 'Take this question back?',
  'question.leaveIt': 'Leave it',
  'question.forYou': 'Questions for you',
  'question.arrived': 'Arrived {date}',
  'question.arrivedFor': 'For {name} · arrived {date}',
  'question.answer': 'Answer',
  'question.wishInstead': 'Add a wish instead',
  'question.ratherNot': 'Rather not say',
  'question.yourAnswer': 'Your answer',
  'question.sendAnswer': 'Send the answer',
  // slice 5.6 (ADR 0019): a question asked with one's name, delivered at once; who reads its answer, chosen by whoever
  // answers; changing and deleting an answer (questions.tsx); the one-time hint after an answer that looks like an address
  'ask.kindLabel': 'How to ask',
  'ask.kindAnonymous': 'Anonymously',
  'ask.kindNamed': 'With my name',
  'ask.hintAnonymous': 'Don’t sign it: it stays anonymous.',
  'ask.appears': 'The answer appears on {name}’s page as soon as it is given.',
  'ask.subNamed': 'With your name: whoever answers sees it is from you.',
  'ask.namedTitle': 'With your name.',
  'ask.named': '{name} sees it is from you. Nobody else does.',
  'ask.namedKid': 'Whoever answers for {kid} sees it is from you. Nobody else does.',
  'ask.nowTitle': 'Arrives now.',
  'ask.now': '{name} gets it straight away.',
  'ask.nowKid': 'Whoever answers for {kid} gets it straight away.',
  'ask.namedAnswer': '{name} chooses who reads the answer: only you, or everyone giving to {name}.',
  'ask.namedAnswerKid': 'Whoever answers for {kid} chooses who reads it: only you, or everyone giving to {kid}.',
  'ask.sendNamed': 'Send it with my name',
  'ask.sentNamed': 'Sent with your name',
  'ask.sentNamedSub': '{name} has it now. The answer appears on {name}’s page as soon as it is given.',
  'ask.sentNamedSubKid': 'Whoever answers for {kid} has it now. The answer appears on {kid}’s page as soon as it is given.',
  'question.signed': 'With your name',
  'question.from': 'From {name}',
  'question.toYou': 'For you only',
  'question.toAsker': 'For {name} only',
  'question.toAskerAny': 'For whoever asked only',
  'question.edited': 'Changed',
  'question.change': 'Change',
  'question.removeAnswer': 'Delete the answer',
  'question.removeAnswerTitle': 'Delete this answer?',
  'question.removeAnswerBody': '“{answer}” goes from every page. The question waits for an answer again.',
  'question.removeAnswerBodyWish': 'The wish stays on the list. The question waits for an answer again.',
  'question.keepAnswer': 'Keep it',
  'question.changeAnswer': 'Change the answer',
  'question.saveAnswer': 'Save the answer',
  'question.to': 'Who reads the answer',
  'question.toAskerChoice': 'Only {name}',
  'question.toAskerChoiceAny': 'Only whoever asked',
  'question.toGiversChoice': 'Everyone giving to you',
  'question.toGiversChoiceKid': 'Everyone giving to {kid}',
  'question.answerHintAsker': 'One answer: only {name} reads it.',
  'question.answerHintAskerAny': 'One answer: only whoever asked reads it.',
  'question.fromArrived': 'From {asker} · arrived {date}',
  'question.fromArrivedFor': 'From {asker}, for {name} · arrived {date}',
  'question.addressTitle': 'Move this to “Where parcels go”?',
  'question.addressBody': 'It looks like an address. “Where parcels go” keeps one for posted gifts, read only by grown-ups who share a circle with you, never kids or guests. An answer is read by everyone it is for.',
  'question.addressBodyFor': 'It looks like an address. “Where parcels go” keeps one for posted gifts, read only by grown-ups who share a circle with {name}, never kids or guests. An answer is read by everyone it is for.',
  'question.addressAsk': 'An admin sets it in Family settings.',
  'question.addressAdmin': 'Open Family settings',
  'question.addressKeep': 'Keep it here',
  'question.addressAdminNote': 'The answer shows the address until you take it out.',
  'question.addressTakeOut': 'Take it out of the answer',
  'question.takeOutHint': 'Take the address out, then save. The answer changes for everyone who reads it.',
  'question.removeInstead': 'Delete the answer instead',
  'answers.title': 'Your answers',
  'answers.foot': 'Change or delete an answer at any time. Deleted, its question waits for an answer again.',
  'answers.for': 'For {name}',
  'question.homeFootNamed': 'Asked with a name: only whoever answers learns who asked. You choose who reads each answer: its asker alone, or everyone giving.',
  'question.homeFootMixed': 'An anonymous question never says who asked, to you or anyone. One asked with a name says it only to whoever answers it, and you choose who reads its answer.',
  'question.footNamed': 'A question asked with a name says whose it is to whoever answers it, and to nobody else.',
  // ideas kept for someone (questions.tsx IdeasGroup); "Remove" says the idea ({idea}) to a screen reader only (<sr>)
  'idea.title': 'Ideas',
  'idea.foot': 'For the grown-ups giving to {name}. {name} never sees them, and neither do the kids.',
  'idea.yours': 'Yours',
  'idea.from': 'From {name}',
  'idea.fromSomeone': 'From someone giving',
  'idea.remove': 'Remove<sr> {idea}</sr>',
  'idea.label': 'An idea for {name}',
  'idea.keep': 'Keep it',
  // a kid's "I'm making or buying something" (making.tsx, slice 4.6c): the kid's own notes, read by the kid and the
  // grown-ups who look after them, never by the person a note is for; "Remove" says the note ({text}) to a screen reader only
  'making.titleFor': 'Making or buying for {name}',
  'making.footFor': 'Only you and the grown-ups who look after you see this. {name} never does.',
  'making.label': 'I’m making or buying something for {name}',
  // the box's hint: short, so a phone shows it whole (its label, for a screen reader, is the whole sentence above)
  'making.placeholder': 'What is it?',
  'making.keep': 'Note it',
  'making.noted': 'Noted. {name} won’t see it.',
  // slice 5.5: "I’m bringing something else", on someone's page, for the grown-ups who give to them ({name})
  'offList.title': 'Off the list',
  'offList.foot': 'What the grown-ups are bringing that isn’t on the list. They all see it, so nobody brings the same; {name} only sees it after the day.',
  'offList.add': 'I’m bringing something else',
  'offList.label': 'What are you bringing for {name}?',
  'offList.placeholder': 'Flowers, a book, a day out…',
  'offList.for': 'Which day it is for',
  'offList.save': 'Add',
  'offList.added': 'Added. {name} won’t see it before the day.',
  'offList.change': 'Change what you bring',
  'offList.saveChange': 'Save',
  'making.on': 'Noted {when}',
  'making.remove': 'Remove<sr> {text}</sr>',
  'making.titleSelf': 'What you’re making or buying',
  'making.footSelf': 'What you noted as a kid. Nobody else sees these now, and the person each one is for never did.',
  'making.footSelf@kid': 'Only you and the grown-ups who look after you see these, never the person each one is for.',
  'making.subFor': 'For {name}, noted {when}',
  'making.titleKid': 'What {name} is making or buying',
  'making.footKid': '{name}’s own notes of gifts for others. Only {name} and the grown-ups who look after {name} see them, never the person each one is for. Nobody else giving sees them, so someone may be getting the same.',

  // a wish's picture (picture.tsx), in its row and in its form; the three sentences are why a picture was not taken
  'picture.label': 'Picture',
  'picture.none': 'No picture',
  'picture.takeOff': 'Take it off',
  'picture.looking': 'Looking…',
  'picture.get': 'Get the picture',
  'picture.another': 'Another photo',
  'picture.addOwn': 'Add your own photo',
  'picture.unusable': 'This picture cannot be used. Try another.',
  'picture.unopened': 'This photo could not be opened.',
  'picture.photoUnusable': 'This photo cannot be used. Try another, or a screenshot of it.',
  // guest links on the household's side (links.tsx, slice 1.5): who a link's row is about and who made it, a link
  // someone stopped (no actions any more), and the end a new link gets on the make-link sheet. {name} is a person's or
  // a celebration's name, {when} "today", "yesterday" or "on 26 Nov" (never last in a sentence: a short month may end
  // in a full stop), {day} a day written large ("24 December")
  'links.wishesOf': '{name}’s wishes',
  'links.drawOf': 'The draw for {name}',
  // a draw link whose celebration is gone
  'links.aDraw': 'A celebration’s draw',
  'links.by': 'by {name}',
  'links.byYou': 'by you',
  'links.stopped': 'Stopped {when}: it opens nothing now.',
  'links.stoppedBy': 'Stopped {when} by {name}: it opens nothing now.',
  'links.stoppedByYou': 'Stopped {when} by you: it opens nothing now.',
  // after a stopped link's line: {n} gifts its guest still holds, not given yet
  'links.stillTaken': '{n, plural, one {# gift still taken} other {# gifts still taken}}',
  // {day}: the day a link of one's own ends, or for 24 hours the hour ("25 December, 02:00 for you (11:00 in Zurich)")
  'links.worksUntil': 'It works until {day}.',
  // {name} is one of the person's celebrations in the next 30 days that the chosen end comes before, on {day}
  'links.endsBefore': 'This ends before {name} on {day}. Choose a later end?',
  'links.laterEnd': 'Make it 30 days',
  // the language a link's page opens in and the currency its prices are read in (slice 2.5), on making it and on its
  // row: {label} is who it is for, as its maker wrote it
  'links.language': 'Its page opens in',
  'links.languageNone': 'The language of their device',
  'links.languageHint': 'They can change it on the page.',
  'links.readingSaved': 'Saved for the link for {label}.',

  // notices that lead somewhere and say when (notify.tsx, slice 1.6). {celebration} is a celebration's name, {name} a
  // person's; {when} is how far off it is, "in 3 days", "tomorrow", "today", "yesterday" or "3 days ago", and {past} says
  // whether that is behind (yes) or not (no)
  'notice.remind': '{celebration} {past, select, yes {was} other {is}} {when}',
  'notice.remindFor': '{celebration} {past, select, yes {was} other {is}} {when}: {name}’s wishes',
  'notice.remindAny': 'A celebration is coming',
  // names drawn: open yours now, or, while everyone opens theirs at a time still to come, that time ({when}: "Thu, 24 Dec 2026, 18:00")
  'notice.drawn': 'Names are drawn for {celebration}: open yours',
  'notice.drawnAny': 'Names are drawn: open yours',
  'notice.drawnOpens': 'Names are drawn for {celebration}. Everyone opens theirs at once: {when}.',
  'notice.thanked': '{name} thanked you',
  // a draw's reveal date has come: everyone's pairs show
  'notice.reveal': '{celebration}: everyone’s draw is shown now',
  'notice.revealAny': 'A draw is shown now',
  // a reset of a sign-in (passkeys), asked or done. {by} is the admin who did it, {known} whether the server names one
  // (yes) or not (no, "an admin"); {name} whose sign-in. "Mine": the reader's own, who can call it off or confirm it
  'notice.resetAskedMine': '{known, select, yes {{by}} other {An admin}} asked to reset your sign-in: if you did not lose your devices, call it off',
  'notice.resetAsked': '{known, select, yes {{by}} other {An admin}} asked to reset {name}’s sign-in',
  'notice.signinResetMine': 'Your sign-in was reset by {known, select, yes {{by}} other {an admin}}: confirm it was you to open your draws',
  'notice.signinReset': '{name}’s sign-in was reset by {known, select, yes {{by}} other {an admin}}',
  // the buttons on the reader's own reset notice: stop the reset while it waits, or confirm it on the new device
  'notice.callOff': 'Call it off',
  'notice.wasMe': 'That was me',
  'notice.newAdmin': '{name} is an admin now',
  // signed out on every device by someone else ({by}, {known} as above)
  'notice.sessionsEndedMine': '{known, select, yes {{by}} other {An admin}} signed you out everywhere',
  'notice.sessionsEnded': '{known, select, yes {{by}} other {Someone}} signed {name} out everywhere',
  // a celebration's day is asked, or chosen
  'notice.dayAsked': 'Which day suits you for {celebration}?',
  'notice.dayAskedAny': 'Which day suits you?',
  'notice.daySet': 'The day for {celebration} is chosen',
  'notice.daySetAny': 'A day is chosen',
  'notice.dateNeeded': 'When is {celebration} next? Add its date.',
  'notice.dateNeededAny': 'A celebration needs its next date',
  // {guest} is a guest's name (or "Someone") asking for a new link: to a person's list, a celebration's draw, or a list
  'notice.linkAsked': '{guest} asked for a new link to {name}’s wishes',
  'notice.linkAskedDraw': '{guest} asked for a new link to {celebration}’s draw',
  'notice.linkAskedAny': '{guest} asked for a new link to a list',
  // two birthdays asked to be one celebration, and it is a yes
  'notice.birthdayJoined': 'It’s a yes: {celebration} is one celebration',
  'notice.birthdayJoinedAny': 'It’s a yes: one celebration for both birthdays',
  'notice.targetRaised': 'The target of a group gift for {name} went up',
  'notice.samePerson': '{account} joined with a name like {name}’s: are they the same person?',
  // slice 4.6a: to a kid's parents, the kid ({kid}) removed a wish ({wish}) from their list; "Any" when the wish is not
  // named. Its two buttons: put it back on the list, or leave it off ("Fine", which only marks the notice seen)
  'notice.kidRemoved': '{kid} removed {wish} from their list',
  'notice.kidRemovedAny': '{kid} removed a wish from their list',
  'notice.fine': 'Fine',
  'notice.fineLabel': 'Fine: {wish} stays off {kid}’s list',
  // slice 4.6a: to someone giving a wish ({wish}) to a kid ({name}), at the morning batch: the kid took it off their list.
  // The gift is not lost: they still see the wish, to give it anyway or let it go
  'notice.claimLost': '{name} took {wish} off their list: give it anyway, or let it go',
  'notice.claimLostAny': '{name} took a wish you are giving off their list',
  // slice 5.1b: someone other than its person ({name}), a parent ({by}), took the wish off the list
  'notice.claimLostBy': '{by} took {wish} off {name}’s list: give it anyway, or let it go',
  'notice.claimLostByAny': '{by} took a wish you are giving off {name}’s list',
  // slice 5.1b: what became of a wish ({wish}) the reader suggested for {name}, told at the morning batch; {word}: what
  // was said with the no. Never who said no (it may have been {name}, or a parent). "Any" when the wish is not named
  'notice.suggestionDeclined': '{wish} won’t go on {name}’s list',
  'notice.suggestionDeclinedWord': '{wish} won’t go on {name}’s list: “{word}”',
  'notice.suggestionDeclinedAny': 'A wish you suggested won’t go on {name}’s list',
  'notice.suggestionApproved': '{wish} is on {name}’s list now: will you get it?',
  'notice.suggestionApproved@kid': '{wish} is on {name}’s list now',
  'notice.suggestionApprovedAny': 'A wish you suggested is on {name}’s list now',
  // slice 5.1c: the reader gives it already (they said they would get it themselves if it was a yes, and the yes claimed it)
  'notice.suggestionApprovedYours': '{wish} is on {name}’s list now, and you’re getting it',
  // slice 5.1b: to a kid, a grown-up ({by}, unnamed when the server names nobody) said yes or no to a wish ({wish}) of
  // theirs that waited for one; {word}: what was said with the no
  'notice.wishApproved': '{wish} is on your list now',
  'notice.wishApprovedAny': 'One of your wishes is on your list now',
  'notice.wishDeclined': '{known, select, yes {{by}} other {A grown-up}} said no to {wish}',
  'notice.wishDeclinedWord': '{known, select, yes {{by}} other {A grown-up}} said no to {wish}: “{word}”',
  'notice.wishDeclinedAny': '{known, select, yes {{by}} other {A grown-up}} said no to one of your wishes',
  'notice.giveCheckStill': 'Still giving {name} “{wish}”? Its day has passed',
  'notice.giveCheckStillAny': 'Still giving {name} what you said you’d get? Its day has passed',
  'notice.giveCheckArrived': 'Did “{wish}” reach {name}?',
  'notice.giveCheckArrivedAny': 'Did what you posted reach {name}?',
  'notice.givingWith': '{by} added you to “{wish}” for {name}: you’re giving it together',
  'notice.givingWithAny': '{by} added you to a gift for {name}: you’re giving it together',
  // slice 4.6b: to a kid's parents, more things the kid ({kid}) did alone. {wish}: a wish's name; {was}: its name before
  // the kid renamed it. "Any" when the wish is not named
  'notice.kidEdited': '{kid} changed {wish} on their list',
  'notice.kidRenamed': '{kid} changed {was} to {wish} on their list',
  'notice.kidEditedAny': '{kid} changed a wish on their list',
  'notice.kidDeclined': '{kid} said no to {wish}, a suggestion for them',
  'notice.kidDeclinedAny': '{kid} said no to a suggestion for them',
  'notice.kidBirthday': '{kid} changed their birthday',
  'notice.kidProfile': '{kid} changed their sizes, likes or “Please no”',
  'notice.kidShowAge': '{kid} changed whether others see their age',
  'notice.kidThanked': '{kid} wrote a thank-you for {wish}',
  'notice.kidThankedAny': '{kid} wrote a thank-you',
  'notice.kidSignedOut': '{kid} signed out of Keepsake on a device',
  // slice 4.6b: the buttons of a change the parent may take back ({kid}, {name}: the kid; {wish}: the wish), and their
  // toasts. The button's own word is short: it sits beside the notice's words on a phone
  'notice.undoChange': 'Undo',
  'notice.undoChangeLabel': 'Undo {kid}’s change to {wish}',
  'notice.undoProfileLabel': 'Undo {kid}’s change to their sizes, likes and “Please no”',
  'notice.fineChangeLabel': 'Fine: {kid}’s change to {wish} stays',
  'notice.fineProfileLabel': 'Fine: {kid}’s change to their profile stays',
  'notice.fineDeclinedLabel': 'Fine: {wish} stays said no to',
  'notice.undoneToast': '{wish} reads as before on {kid}’s list.',
  'notice.undoneProfileToast': '{kid}’s sizes, likes and “Please no” read as before.',
  // the notices' group on My wishes: {n} how many are new; its button; the earlier ones, read or older than a week
  'notice.new': 'New · {n}',
  'notice.markSeen': 'Mark seen',
  'notice.earlier': 'Earlier news',
  'notice.news': 'News',
  // "Remind me" on someone's page (notify.tsx RemindMe): {name} is whose celebrations, {time} the morning batch's time
  // ("08:00", or "14:30 for you (08:00 in Reykjavík)"); with notifications sent by this Keepsake, or without
  'remind.title': 'Remind me',
  'remind.label': 'Before {name}’s celebrations',
  'remind.off': 'Off',
  'remind.days': '{n, plural, one {A day before} other {# days before}}',
  'remind.footPush': 'At {time}, a notification on your devices that have them turned on, and a note on My wishes, before each of {name}’s celebrations. Nobody else sees it.',
  'remind.foot': 'At {time}, a note on My wishes before each of {name}’s celebrations. Nobody else sees it. This Keepsake does not send notifications.',
  'remind.saved': 'Reminder saved.',
  'remind.stopped': 'Reminder off.',
  // after saving: {when} is the batch that brings it ("28 Dec at 08:00"), {celebration} which one, {date} its day ("4 January")
  'remind.next': 'The next reminder comes on {when}, for {celebration} on {date}.',
  // today's batch is due and has not run yet (it is tried again within minutes)
  'remind.nextSoon': 'The next reminder comes shortly, for {celebration} on {date}.',
  'remind.none': '{name} has no celebration coming, so no reminder is due yet.',
  'remind.toCalendar': 'To my calendar',
  // the wrapped gift on Received (unwrap.tsx): its caption is part of the button; the button's name for a screen reader
  // or voice control begins with that caption ({tap}, word for word) and says how many are still wrapped ({n}, this one
  // included); the area's name; after one, the next; all at once
  'unwrap.tap': 'Tap to unwrap',
  'unwrap.label': '{n, plural, one {{tap}} other {{tap}, # still wrapped}}',
  'unwrap.region': 'Gifts to unwrap',
  'unwrap.next': 'Next gift',
  'unwrap.all': 'Unwrap them all',
  // one celebration added to the reader's calendar once (calendar.tsx AddToCalendar): the button, the sheet's title
  // ({name} the celebration), its choices; added once it does not move, unlike the year the reader's calendar follows
  // ({tab} is the Year tab's name, {button} that page's button, 'calendar.toYours')
  'calendar.add': 'Add to calendar',
  'calendar.addTitle': 'Add {name}',
  'calendar.everyYear': 'Every year',
  'calendar.file': 'Calendar file',
  'calendar.fileSub': 'iPhone, Mac, Outlook, Android',
  'calendar.google': 'Google Calendar',
  'calendar.googleSub': 'Opens filled in, you save it there',
  'calendar.once': 'Added once, it stays as it is now, even if the day moves.',
  'calendar.followYear': 'To have it move by itself, follow the year instead ({tab}, {button}).',
  // the Year page's button: the family's year in the reader's calendar, followed or not yet
  'calendar.toYours': 'To your calendar',
  'calendar.inYours': 'In your calendar',
  // the year in the reader's calendar (calendar.tsx YearInCalendar): what it shows, the link once made (shown once),
  // then the one it follows; {when} a day and time. "Gift day" is the feed's own word (apps/server/src/words.ts), in
  // the reader's language; the copy button says "the link" to a screen reader only (<sr>)
  'calendar.title': 'Your calendar',
  'calendar.showCelebrations': 'Celebrations',
  'calendar.showCelebrationsHint': 'Any you’re part of or host',
  'calendar.showBirthdays': 'Birthdays',
  'calendar.showBirthdaysHint': 'Everyone in the family',
  'calendar.showGiftDays': 'Days you give a gift',
  'calendar.showGiftDaysHint': 'The day only, never what or for whom',
  'calendar.giftDaysWarn': 'It says “Gift day”. If someone you give to can see your calendar, they may still guess.',
  'calendar.ready': 'Your link is ready',
  'calendar.where': 'Where do you keep your calendar?',
  'calendar.apple': 'iPhone, iPad or Mac',
  'calendar.appleSub': 'Opens Calendar, then tap Subscribe',
  'calendar.googleFollowSub': 'Opens Google, then tap Add',
  'calendar.copy': 'Copy<sr> the link</sr>',
  'calendar.copied': 'Copied<sr> the link</sr>',
  'calendar.secret': 'For Outlook and others. It is shown only now. Whoever has this link can see these dates, so keep it to yourself.',
  'calendar.moves': 'When a day moves here, it moves in your calendar too. How soon is up to your calendar: Google can take a day.',
  'calendar.done': 'Done',
  'calendar.lastRead': 'Your calendar last read it {when}.',
  'calendar.neverRead': 'No calendar has read it yet.',
  'calendar.newLink': 'New link',
  'calendar.newTitle': 'Make a new link?',
  'calendar.newBody': 'The one your calendar follows now ends, so you add the new one there.',
  'calendar.newYes': 'New link',
  'calendar.newNo': 'Keep this one',
  'calendar.stop': 'Stop',
  'calendar.stopTitle': 'Stop following?',
  'calendar.stopBody': 'The link ends and your calendar gets nothing more from Keepsake.',
  'calendar.stopYes': 'Stop',
  'calendar.stopNo': 'Keep it',
  'calendar.what': 'What goes in your calendar?',
  'calendar.stopped': 'Stopped. The old link opens nothing now.',
  'calendar.follows': 'Your calendar follows the year: when a day moves here, it moves there.',
  'calendar.make': 'Make my calendar link',

  // the extraction sweep, part 3 (slice 2.3): daily use
  // ---- ui.tsx
  // the browser tab's title on a page with a name of its own (ui.tsx tabTitle); "Keepsake" alone on Keepsake's own pages
  'shell.tabTitle': '{page} · Keepsake',
  // a link made here (ui.tsx MadeLink): copy its address, and share it where the device can
  'made.copy': 'Copy<sr> the address</sr>',
  'made.copied': 'Copied<sr> the address</sr>',
  'made.share': 'Share',
  // ---- adding.tsx
  // the plus on the front pages (adding.tsx): a wish or a celebration
  'adding.plus': 'Add',
  'adding.title': 'Add',
  'adding.wish': 'A wish',
  'adding.wishSub': 'Something you would like',
  'adding.celebration': 'A celebration',
  'adding.celebrationSub': 'A day for the family, with or without drawing names',
  'adding.newCelebration': 'New celebration',
  'adding.newWish': 'New wish',
  // on Family, a grown-up's plus offers someone too (slice 4.4)
  'adding.someone': 'Someone',
  'adding.someoneSub': 'A child, or a grown-up who signs in',
  // "Add someone" (slice 4.4, someone.tsx): under "Manage" on Family, under the plus there, and on Family settings
  'someone.title': 'Add someone',
  'someone.sub': 'A child, a grown-up who signs in, or someone without an account',
  'someone.child': 'A child',
  'someone.childSub': '{mode, select, standalone {Only their parent or legal guardian adds them. Signing in can wait.} other {Only their parent or legal guardian adds them.}}',
  'someone.grownUp': 'A grown-up who signs in',
  'someone.grownUpLink': 'You get a one-time link to send them, to set up their passkey.',
  'someone.grownUpAsk': '{who, select, none {Only admins add grown-ups.} other {Only admins add grown-ups. Ask {names}.}}',
  'someone.grownUpEdgeNone': 'Grown-ups appear here once they sign in with {edge}.',
  'someone.grownUpEdgeAsk': '{who, select, none {Grown-ups join the family with {edge}, invited by an admin.} other {Grown-ups join the family with {edge}, invited by an admin. Ask {names}.}}',
  'someone.admin': 'An admin too',
  'someone.adminHint': 'Admins change family settings and see everyone.',
  'someone.linkLater': '{name} has no sign-in link yet. Make one in Family settings.',
  'someone.kept': 'Someone without an account',
  'someone.keptSub': 'An older relative, say. You keep their list and birthday for them.',
  'kept.title': 'Someone without an account',
  'kept.sub': 'They have a list and a birthday, kept by you and whoever you choose. If they join Keepsake one day with this name, you are asked whether it is them.',
  'kept.keepers': 'Who keeps their list',
  'kept.circles': 'Also in',
  'kept.add': 'Add them',
  'kept.keepersTitle': 'Kept by',
  'kept.foot': '{name} has no account: whoever keeps their list adds their wishes, birthday, sizes and likes.',
  'kept.changeLabel': 'Change who keeps {name}’s list',
  'kept.admins': 'The admins',
  'kept.sheetTitle': 'Who keeps {name}’s list',
  'kept.sheetHint': 'They add {name}’s wishes, birthday, sizes and likes, and answer questions for {name}.',
  'kept.line': 'Kept by {names}',
  'kept.lineAdmins': 'Kept by the admins',
  'same.title': 'The same person?',
  'same.ask': '{account} joined with this name. Are they {name}?',
  'same.yes': 'Yes, the same',
  'same.no': 'No, someone else',
  'same.foot': 'Yes makes them one: {name}’s birthday, wishes and circles stay, and they reach them with their own account from then on.',
  'same.byHand': 'Join {name} with someone who has an account',
  'same.joinTitle': 'Make {account} and {name} one?',
  'same.joinBody': '{name}’s birthday, wishes and circles stay; {account}’s wishes join the list, and {account} reaches it with their account from now on, under the name {account}. This cannot be undone.',
  'same.joinYes': 'Make them one',
  'same.notNow': 'Not now',
  'same.joined': '{account} and {name} are one now.',
  'same.apart': '{account} and {name} stay apart.',
  'same.pickTitle': 'Who is {name}?',
  'same.pickHint': 'Choose the account that is {name}. Its wishes join {name}’s list.',
  // ---- wish.tsx
  // a wish as a row (wish.tsx): its tag, then the line under its name, parts joined by " · "
  'wish.suggestion': 'Suggestion',
  // slice 5.5: an off-list gift's tag on its row
  'wish.offList': 'Not on the list',
  'wish.quantity': '{n} wanted',
  'wish.group': 'a group gift',
  'wish.groupGivers': 'a group gift · {n} chipping in',
  'wish.addedBy': '{name} added it',
  // a suggestion's line: who suggested it for whom, the reader as "you" on either side
  'wish.suggestedFor': '{by} suggested it for {name}',
  'wish.suggestedForYou': '{by} suggested it for you',
  'wish.youSuggested': 'You suggested it for {name}',
  // slice 5.1c: under the reader's own suggestion, when they said they would get it themselves
  'wish.holdForMe': 'You’ll get it if it’s a yes',
  // the wish's name opens it to change it; a screen reader hears what the button does
  'wish.nameChange': '{wish}<sr>, change it</sr>',
  'wish.nameOpen': '{wish}<sr>, open it</sr>',
  'wish.making': 'I’m making or buying this',
  'wish.detailKid': 'Grown-ups mark what they’re getting. Making or buying this? Note it under {name}’s list, so the grown-ups who look after you know. {name} never sees it.',
  'wish.openAt': '<sr>Open {wish} at </sr>{host}',
  'wish.approve': 'Approve<sr> {wish}</sr>',
  'wish.decline': 'Decline<sr> {wish}</sr>',
  // a kid says no in their own words (docs/i18n.md)
  'wish.decline@kid': 'Not really my thing<sr>: {wish}</sr>',
  // changing the order of one's list: the arrows, and the grip (a press moves it up; drag it, or the arrow keys)
  'wish.moveUp': 'Move {wish} up',
  'wish.moveDown': 'Move {wish} down',
  'wish.grip': 'Move {wish}: drag it, or use the arrow keys. A press moves it up',
  // ---- wish-form.tsx
  // adding a wish or changing one (wish-form.tsx). The line above a kid's own new wish (only a kid reads it)
  'wishForm.kidFirst': 'A grown-up looks at it first, then everyone can see it.',
  'wishForm.nameFirst': 'Say what it is first.',
  // step 1: a link or a few words; {host} is a shop's address ("galaxus.ch")
  'wishForm.whatYou': 'What would you like?',
  'wishForm.whatThey': 'What would {name} like?',
  'wishForm.said': 'Paste a link, or say it in your own words',
  'wishForm.found': 'Found it',
  'wishForm.linkKept': 'The link is kept',
  'wishForm.lookingPicture': 'Looking for its picture…',
  'wishForm.price': 'Price',
  'wishForm.priceLooking': 'Still looking at {host}',
  'wishForm.priceFrom': 'From {host}',
  'wishForm.priceNone': '{host} did not say',
  // the price's place while the shop's page is read; {currency} is a code ("CHF")
  'wishForm.priceWaiting': '{currency} …',
  'wishForm.changeNext': 'You can change all of it on the next page.',
  'wishForm.nameNext': 'Its page did not say what it is: you do that on the next page.',
  'wishForm.lookingAt': 'Looking at {host}…',
  'wishForm.next': 'Next',
  'wishForm.step': '{n} of {total}',
  // step 2: what it is, already filled in; the button says what saving does
  'wishForm.save': 'Save',
  'wishForm.addAnswer': 'Add it and answer',
  'wishForm.suggest': 'Suggest it',
  'wishForm.addTo': 'Add to {list}',
  'wishForm.add': 'Add the wish',
  'wishForm.leadChange': 'Tap anything to change it.',
  'wishForm.leadLink': 'From the link. Tap to change.',
  'wishForm.leadNew': 'Add what you know.',
  'wishForm.noShopPicture': '{host} gives no picture.',
  'wishForm.name': 'What it is',
  'wishForm.which': 'Which list is it for?',
  'wishForm.howMany': 'How many',
  'wishForm.fewer': 'Fewer',
  'wishForm.more': 'More',
  'wishForm.starHint': 'Shown with a star',
  // slice 5.1c: on a suggestion, "I'll get it myself if it's a yes": the yes that lists it claims it for the suggester;
  // {name}, whose list it is, never learns of it
  'wishForm.holdForMe': 'I’ll get it myself if it’s a yes',
  'wishForm.holdForMeHint': '{name} never sees this. Once it joins their list, it’s yours to give.',
  'wishForm.addNote': 'Add a note',
  'wishForm.note': 'Note',
  'wishForm.noteSub': 'Size, colour, anything that helps',
  'wishForm.addLink': 'Add a link',
  'wishForm.link': 'Link',
  'wishForm.linkSub': 'Where to find it',
  'wishForm.linkLabel': 'Link to the shop',
  'wishForm.remove': 'Remove the wish',
  // ---- pages/MyWishes.tsx
  // My wishes (pages/MyWishes.tsx): the page, its lists and their blocks; {n} more is the last of a list of names ("A kite, Wool socks and 2 more")
  'wishes.title': 'My wishes',
  'wishes.nMore': '{n} more',
  'wishes.movedTo': '{wish} is number {n}.',
  'wishes.received': 'Received',
  'wishes.gave': 'Gifts you gave',
  'wishes.change': 'Change the wish',
  // after a list's title, for a screen reader only
  'wishes.count': ': {n, plural, one {# wish} other {# wishes}}',
  'wishes.gaveCount': ': {n}',
  'wishes.footAnyTime': 'These are on every one of your lists. You never see what is taken.',
  'wishes.foot': 'The family sees this list, and your any-time wishes with it. You never see what is taken.',
  'wishes.order': 'Change the order',
  'wishes.orderDone': 'Done',
  'wishes.otherLists': 'Your other lists',
  'wishes.lists': 'Your lists',
  'wishes.wrapped': '{n} still wrapped',
  'wishes.allUnwrapped': 'All unwrapped',
  'wishes.receivedFoot': 'Gifts for you, and for your kids. A giver who did not put their name on it stays a surprise.',
  'wishes.receivedFoot@kid': 'Gifts for you. A giver who did not put their name on it stays a surprise.',
  'wishes.gaveFoot': 'Put your name on a gift and its person sees it was you, to thank you. Off unless you turn it on.',
  'wishes.thankedBy': 'Thanked by',
  // a thank-you received for a gift one gave: who wrote it, and what they said
  'wishes.thanked': '{name}: “{text}”',
  'wishes.writtenBy': 'written by {name}',
  'wishes.nothingYet': 'Nothing here yet',
  'wishes.drawReady': 'The names are drawn. See yours',
  'wishes.drawOpened': 'See who you give to',
  // for a grown-up whose family has planned nothing together yet
  'wishes.noneTogether': 'Nothing planned together yet',
  'wishes.noneTogetherSub': 'Christmas, a get-together, or drawing names for Secret Santa.',
  'wishes.plan': 'Plan a celebration',
  'wishes.suggestedForYou': 'Suggested for you',
  'wishes.toApprove': 'Waiting for your yes',
  'wishes.toApproveFoot': 'Kids’ wishes and suggestions for them. Nobody else sees them yet.',
  // home, for a giver (slice 5.2): what they said they would get and have not given yet, and for whom
  'giving.title': 'You’re giving',
  'giving.foot': 'What you said you’d get, until it’s given.',
  'giving.for': 'For {name}',
  'giving.ask': '{kind, select, arrived {Did it arrive?} other {Still giving it?}}',
  'giving.onItsWay': 'On its way',
  // home: the next three celebrations of others in the next 60 days, each with what is free on its lists
  'comingUp.title': 'Coming up',
  'comingUp.foot': 'Other people’s celebrations in the next 60 days.',
  // at the top of someone's page: their wishes and suggestions waiting for the reader's yes (slice 5.2)
  'person.toApproveFoot': 'Wishes and suggestions for {name}. Nobody else sees them yet.',
  'wishes.yourSuggestions': 'Your suggestions',
  'wishes.yourSuggestionsFoot': 'Waiting for a yes. You can change or take back a suggestion until then.',
  'wishes.toThank': '{n} to say thank you for',
  'wishes.allThanked': 'All thanked',
  // a gift one gave: whether its person sees who gave it
  'wishes.named': 'Put my name on it',
  'wishes.namedOn': 'On: they see it was you.',
  'wishes.namedOff': 'Off: it stays a surprise who gave it.',
  // ---- notify.tsx
  // a received gift's thank-you (notify.tsx ThankYou): sent once, to everyone who gave it; {date} is written out ("today", "3 May")
  'thanks.said': 'You said: “{text}” ({date})',
  'thanks.saidBy': 'You said: “{text}” ({date}, written by {name})',
  'thanks.say': 'Say thank you<sr> for {wish}</sr>',
  'thanks.label': 'Your thank-you',
  'thanks.hint': 'It goes to everyone who gave it, also those who kept it a surprise. You will not learn who they are. Once sent, it stays.',
  'thanks.hint@kid': 'It goes to everyone who gave it, even the ones who kept it a surprise. You won’t find out who they are. Once it’s sent, it stays.',
  'thanks.send': 'Send',
  // slice 5.7 (pictures first): a thank-you's photo or drawing (notify.tsx ThankYou, picture.tsx ThanksPicture)
  'thanks.pictureAdd': 'Add a photo or drawing<sr> to your thank-you for {wish}</sr>',
  'thanks.pictureAnother': 'Another photo or drawing<sr> for your thank-you for {wish}</sr>',
  'thanks.pictureAddPlain': 'Add a photo or drawing',
  'thanks.pictureAnotherPlain': 'Another photo or drawing',
  'thanks.pictureAlt': 'The photo or drawing sent with the thank-you',
  // "Show {kid} their list" (pages/Show.tsx), and the pictures on a kid's list that open large (picture.tsx)
  'show.open': 'Show {name} their list',
  'show.title': '{name}’s wishes',
  'show.none': 'No wishes yet.',
  'show.waiting': 'Waiting for a yes',
  'show.leave': 'Hold for two seconds to go back',
  'picture.open': 'Open the picture of {wish}',
  // a kid's wish form asks for a photo first (wish-form.tsx)
  'wishForm.takePhoto': 'Take a photo',
  'wishForm.photoFirst': 'A picture says what it is, even to someone who can’t read yet.',
  'wishForm.saidOr': 'Or paste a link, or say it in your own words',
  // ---- blocks.tsx
  // whose lists a celebration has (blocks.tsx listsWords): over them, and on the way there; {names} is "Robin and Sam"
  'lists.everyone': 'Everyone’s lists',
  'lists.everyoneFoot': 'Each list has their wishes for it and their any-time ones.',
  'lists.seeEveryone': 'See everyone’s lists for {name}',
  'lists.what': 'What {names} would like',
  'lists.whatYou': 'What you would like',
  'lists.whatYouAnd': 'What you and {names} would like',
  'lists.footYours': 'Your wishes for the day and your any-time ones.',
  'lists.foot': 'Wishes for the day and any-time ones.',
  'lists.see': 'See {name}',
  'lists.seeWhat': 'See what {names} would like',
  // a list's title on My wishes: the celebration's name and its next day ("Christmas, 24 December")
  'lists.titled': '{name}, {date}',
  // what comes next for someone, on their Family block and their page: {when} is "in 9 days", "tomorrow"; {date} a day written out. what: celebrating (on another day than their birthday), turning (the reader's own), turns, or named (a celebration by its name)
  'coming.in': '{what, select, celebrating {Celebrating {when}} turns {Turns {age} {when}} other {{name} {when}}}',
  'coming.on': '{what, select, celebrating {Celebrating on {date}} turns {Turns {age} on {date}} other {{name} on {date}}}',
  // ---- pages/Family.tsx
  // on a person's Family block: their kid's wishes and suggestions waiting for the reader's yes
  'family.waiting': '{n} waiting for your yes',
  // what a giver reads of someone's list on their Family block, on a celebration's lists and on home's "Coming up"
  // (slice 5.2): counted for their next day and their any-time wishes; {free} of {total} have nobody getting them yet
  'family.free': '{free} of {total} free',
  // every listed wish has someone getting it
  'family.allTaken': 'All taken',
  // how many of those the reader is getting themselves
  'family.mine': 'You’re getting {n}',
  // their birthday asks to be celebrated together with the reader's (or the reader's kid's), waiting for a yes: a pill
  // on their block (slice 4.8), as "{n} waiting for your yes" is
  'family.asksTogether': 'Asks to celebrate together',
  'family.blocks': 'The family',
  // a birthday celebrated together, marked on each of its people's blocks (slice 4.8, Family answer 7): {names} the
  // others whose birthday it is, as the reader calls them; "you" when it is the reader's too
  'family.together': 'Together with {names}',
  'family.togetherYou': 'Together with you',
  'family.togetherYouAnd': 'Together with you and {names}',
  // ---- pages/Person.tsx
  // a person's page (pages/Person.tsx): their name, which closes it
  'person.heroName': '<big>{name}</big><sr>, back to the family</sr>',
  // a kid signed out by whoever keeps them, and someone removed by an admin
  'person.signOut': 'Sign {name} out on every device',
  'person.signOutTitle': 'Sign {name} out on every device?',
  'person.signOutBody': 'Their passkeys stay: they sign in again with one.',
  'person.signOutYes': 'Sign out',
  'person.signOutNo': 'Not now',
  'person.remove': 'Remove {name}<sr> from the family</sr>',
  'person.removeTitle': 'Remove {name}?',
  'person.removeBody': '{name} and all their wishes leave the family, and their devices are signed out. This cannot be undone.',
  'person.removeYes': 'Remove {name}',
  'person.removeNo': 'Keep them',
  'person.more': 'More for givers',
  'person.manage': 'Manage {name}',
  'person.birthday': 'Birthday',
  'person.noBirthday': 'No birthday yet',
  'person.removeHead': 'Remove from the family',
  'person.removeFoot': '{name} and all their wishes leave the family for good. You’re asked once more first.',
  // sizes and likes, and the sheets the page opens
  'person.profileChange': 'Change',
  'person.profileAdd': 'Add sizes and likes',
  'person.sizesSince': 'Sizes {since}',
  'person.birthdayOf': '{name}’s birthday',
  'person.aWishFor': 'A wish for {name}',
  'person.sizes': 'Sizes',
  'person.sizesHint': 'One per line, like “Shoes: EU 38”. Each part shows the month it changed.',
  'person.sizesBad': 'Sizes: one per line, like “Shoes: EU 38” (not “{line}”).',
  'person.likesHint': 'One per line.',
  'person.pleaseNoHint': 'One per line: what not to give.',
  'person.profileSave': 'Save',
  // ---- pages/Celebrations.tsx
  // the year (pages/Celebrations.tsx): a celebration's draw in a few words, on its row
  'year.drawReady': 'Your draw is ready to open',
  'year.drawOpened': '{n} of {total} opened their draw',
  'year.drawToDo': 'Names to draw',
  'year.title': 'The family’s year',
  // the two columns: what everyone shares, and someone's own days
  'year.together': 'Together',
  'year.own': 'Own days',
  'year.add': 'Add a celebration',
  'year.addSub': 'Birthdays come by themselves.',
  'year.nothing': 'Nothing planned yet.',
  'year.past': 'Past',
  'year.celebration': 'Celebration',
  'year.back': 'The year',
  'year.removeTitle': 'Remove {name}?',
  'year.removeBody': 'Its wishes stay, for any time. Its draw goes with it.',
  'year.removeYes': 'Remove {name}',
  'year.removeNo': 'Keep it',
  // a celebration's page: the line under its day, its parts joined by commas; {first} is yes for the line's first
  // part, which starts with a capital (the page changes no letter's case: a language's nouns keep theirs)
  'year.everyYear': '{first, select, yes {Every year} other {every year}}',
  'year.everyYearMoves': '{first, select, yes {Every year, on a date that moves} other {every year, on a date that moves}}',
  'year.dateNeeded': 'When is {name} next?',
  'year.dateNeededHost': 'Its date moves each year. Add the next one, and everyone can plan for it.',
  'year.dateNeededOther': 'Its date moves each year, and the next one is not in yet.',
  'year.addDate': 'Add the date',
  'year.youHost': '{first, select, yes {You host} other {you host}}',
  'year.hosts': '{name} hosts',
  // "Add to calendar" for a yearly celebration: the whole day, every year
  'year.repeatsYours': 'Repeats on your own day, all day',
  'year.repeatsOf': 'Repeats on {name}’s own day, all day',
  'year.repeats': 'Repeats on its own day, all day',
  'year.change': 'Change<sr> {name}</sr>',
  'year.changeOrRemove': 'Change<sr> or remove {name}</sr>',
  'year.noLists': 'Nobody’s list yet.',
  'year.noWishes': 'No wishes for it yet',
  'year.nothingFor': 'Nothing for {name} yet',
  'year.yourList': 'Your list',
  'year.changeTitle': 'Change {name}',
  'year.drawTitle': 'Draw names for {name}',
  // where a new celebration lands: what just happened, and what comes next
  'year.landed': 'It is on the year',
  'year.landedAlone': 'Only you are in it. Add the others, and they can put their wishes on it too.',
  'year.landedAll': 'Everyone in it has a list for it now, on their Wishes page.',
  'year.landedCelebrated': 'Whoever is celebrated has a list for it now, on their Wishes page.',
  'year.addYours': 'Add your wishes',
  'year.addOthers': 'Add the others',
  'year.drawNames': 'Draw names',
  // ---- same-day.tsx
  // two birthdays on one day (same-day.tsx): {names} (or {name}) are the other birthday's people ("Robin and Sam"), {n} how many of them; {others} whom the reader answers for (a kid of theirs)
  'sameDay.asks': '{n, plural, one {{names} would like to celebrate together} other {{names} would like to celebrate together}}',
  'sameDay.asksWith': '{n, plural, one {{names} would like to celebrate together with {others}} other {{names} would like to celebrate together with {others}}}',
  'sameDay.oneOnYours': 'One celebration on {date}, with both your lists. You can split it again any time.',
  'sameDay.oneOn': 'One celebration on {date}, with both lists. You can split it again any time.',
  'sameDay.yesTogether': 'Yes, together',
  'sameDay.notNow': 'Not this time',
  'sameDay.youAsked': '{n, plural, one {You asked {names} to celebrate together} other {You asked {names} to celebrate together}}',
  'sameDay.wasAsked': '{n, plural, one {{names} was asked to celebrate together with {others}} other {{names} were asked to celebrate together with {others}}}',
  'sameDay.untilKids': 'Nothing changes until a parent of {name} says yes.',
  'sameDay.until': '{n, plural, one {Nothing changes until {names} says yes.} other {Nothing changes until {names} say yes.}}',
  'sameDay.takeBack': 'Take it back',
  // who must say yes, said after "One celebration for both?"
  'sameDay.yesKids': 'A parent of {name} has to say yes.',
  'sameDay.yes': '{n, plural, one {{names} has to say yes.} other {{names} have to say yes.}}',
  'sameDay.both': 'One celebration for both? {yes}',
  'sameDay.bothAgain': 'One celebration for both? You can split it again any time.',
  'sameDay.together': 'Celebrate together',
  'sameDay.askParents': 'Ask {name}’s parents',
  'sameDay.ask': 'Ask {name}',
  // a shared birthday, split again
  'sameDay.splitTitle': 'Split into separate birthdays?',
  'sameDay.splitBody': 'Each person gets their own again, with their wishes.',
  'sameDay.splitYes': 'Split it',
  'sameDay.splitNo': 'Keep it together',
  'sameDay.splitLabel': 'Split the birthday',
  'sameDay.split': 'Split into separate birthdays',
  // ---- unwrap.tsx
  // whom a gift received is from, as far as they said ({names}: "Anne and Robin"), and for whom when it is not the reader's (a kid's)
  'unwrap.from': 'From {names}',
  'unwrap.fromFor': 'From {names}, for {name}',
  'unwrap.surprise': 'The giver stays a surprise',
  'unwrap.surpriseFor': 'The giver stays a surprise, for {name}',
  // ---- account.tsx
  // the account sheet (account.tsx): signing out; under HomersLab, a link to the edge's sign-out
  'account.signingOut': 'Signing out',
  'account.leaving': 'Signing out…',
  'account.signOut': 'Sign out',
  // standalone: one's passkeys, another device, and signing out everywhere
  'account.passkeys': 'Your passkeys',
  'account.passkeysFoot': 'Removing one signs out the devices it signed in. Your last one stays.',
  'account.passkeyUsed': 'Used {date}',
  'account.passkeyUnused': 'Not used yet',
  'account.passkeyInvite': 'from {name}’s invite',
  'account.passkeyRemove': 'Remove<sr> {label}</sr>',
  'account.passkeyRemoveTitle': 'Remove the passkey “{label}”?',
  'account.passkeyRemoveBody': 'The devices it signed in are signed out. You keep your other passkeys.',
  'account.passkeyRemoveYes': 'Remove',
  'account.passkeyRemoveNo': 'Keep it',
  'account.devices': 'Your devices',
  'account.another': 'Sign in on another device',
  'account.anotherTitle': 'A one-time link for your other device',
  'account.anotherUntil': 'Open it there, until {date}. It works once.',
  'account.everywhere': 'Sign out everywhere',
  'account.everywhereTitle': 'Sign out everywhere?',
  'account.everywhereBody': 'Every device you are signed in on, this one too. Your passkeys stay: sign in again with one.',
  'account.everywhereBody@kid': 'Every device you are signed in on, this one too. Your passkeys stay: sign in again with one. Your parents are told that you signed out.',
  'account.everywhereNo': 'Stay signed in',
  // circles on screen (slice 4.2, ADR 0018): Family settings › Circles, a circle's sheet, the first-run home, the chip
  // row on Family, a person's circles for admins, and where parcels go. A home is "Home" (FR "foyer"); a circle's
  // stewards "keep" it, as the refusals say
  'circles.title': 'Circles',
  'circles.sub': 'You see someone when you share a circle with them. A home also says where its people live and where parcels for them go.',
  'circles.kindHome': 'Home',
  'circles.kindKin': 'Circle',
  'circles.kindHomeSub': 'People who live together. Someone lives in one home.',
  'circles.kindKinSub': 'Relatives abroad, godparents, grandparents: anyone who should see each other.',
  'circles.people': '{n, plural, =0 {Nobody yet} one {# person} other {# people}}',
  'circles.joins': 'New people join',
  'circles.keptBy': 'Kept by {names}',
  'circles.new': 'New circle',
  'circles.unplaced': '{kids, select, kept {In no circle: {names}. Until you place them, they see only themselves and the people whose lists they keep.} yes {In no circle: {names}. Until you place them, they see only themselves and the kids they look after.} other {{n, plural, one {In no circle: {names}. Until you place them, they see only themselves.} other {In no circle: {names}. Until you place them, they see only themselves.}}}}',
  'circles.offerTitle': 'Make a home for the people who live with you?',
  'circles.offerBody': 'A home says where its people live and where parcels for them go. Nobody sees more or less while everyone still shares a circle.',
  'circles.offerYes': 'Make a home',
  'circles.offerNo': 'Not now',
  'circles.homeName': 'Home',
  'circles.newTitle': 'A new circle',
  'circles.editTitle': '{name}',
  'circles.name': 'Name',
  'circles.nameHint': 'Such as “Home” or “Relatives abroad”.',
  'circles.kind': 'What it is',
  'circles.place': 'Where they live',
  'circles.placeHint': 'A town or a country. Shown as where they live.',
  'circles.parcels': 'Where parcels go',
  'circles.parcelsHint': 'An address for posted gifts. Only grown-ups who share a circle with someone of this home read it, never kids or guests.',
  'circles.parcelsHidden': 'You share no circle with anyone of this home, so you don’t read its note: what you type replaces it, and left empty it stays as it is.',
  'circles.autoJoin': 'New people join this circle',
  'circles.autoJoinHint': 'Whoever is added to Keepsake from now on starts in it.',
  'circles.who': 'Who is in it',
  'circles.whoHint': 'Everyone in it sees everyone else in it.',
  'circles.stewardsStay': 'Those who keep it stay in it: an admin changes who keeps it.',
  'circles.inAnotherHome': '{n, plural, one {{names} already lives in another home.} other {{names} already live in another home.}} A person lives in one home: take them out of it first.',
  'circles.kinDrops': 'A circle that is not a home keeps no place and no “Where parcels go”: saving removes them.',
  'circles.stewards': 'Who keeps it',
  'circles.stewardsHint': 'Besides the admins, they can change who is in it. Grown-ups only.',
  'circles.save': 'Save',
  'circles.add': 'Make the circle',
  'circles.remove': 'Remove this circle',
  'circles.removeTitle': 'Remove “{name}”?',
  'circles.removeBody': '{home, select, yes {Its people stay in Keepsake and in their other circles. Anyone left in no circle sees only themselves. Its place and where parcels go are removed with it.} other {Its people stay in Keepsake and in their other circles. Anyone left in no circle sees only themselves.}}',
  'circles.removeYes': 'Remove',
  'circles.removeNo': 'Keep it',
  'toast.circleRemoved': '“{name}” removed.',
  'settings.noCircle': '{kids, select, kept {In no circle, so {name} sees only themselves and the people whose lists they keep} yes {In no circle, so {name} sees only themselves and the kids they look after} other {In no circle, so {name} sees only themselves}}',
  'family.chipsLabel': 'Show one circle',
  'family.chipAll': 'All',
  'family.blocksOf': 'The family: {name}',
  'family.circleEmpty': 'Nobody else is in “{name}”.',
  'family.unplaced': '{kids, select, yes {You’re in no circle yet, so you see only yourself and the kids you look after here.} other {You’re in no circle yet, so you see only yourself here.}} An admin places people in circles.',
  'family.keepCircle': 'Who is in “{name}”',
  'family.keepCircleSub': 'You keep this circle. {n, plural, one {# person} other {# people}} in it.',
  'person.circles': 'Circles',
  'person.inCircles': 'In: {names}',
  'person.inNoCircle': 'In no circle yet',
  'person.circleHome': '{name} (home)',
  'person.noCircles': 'There are no circles yet: make one in Family settings.',
  'person.circlesChange': 'Change',
  'person.circlesChangeLabel': 'Change {name}’s circles',
  'person.circlesTitle': '{name}’s circles',
  'person.circlesFoot': 'You see someone when you share a circle with them. Admins shape circles in Family settings.',
  // "What {name} sees" on a person's page, for admins (slice 4.4): in words, not a view as them
  'sees.title': 'What {name} sees',
  'sees.who': 'Sees',
  'sees.everyone': 'Everyone: admins see the whole family.',
  'sees.people': '{n, plural, =0 {Nobody else yet} one {# person: {names}} other {# people: {names}}}',
  'sees.livesIn': 'Lives in',
  'sees.language': 'Language',
  'sees.languageUnset': 'Not chosen yet',
  'sees.zone': 'Time zone',
  'sees.currency': 'Prices in',
  'sees.family': 'The family’s: {what}',
  'sees.currencyUnset': 'Not set yet',
  'sees.foot': 'A summary in words, not {name}’s screen. Around a celebration they share with people outside their circles, they also read those people’s wishes for it.',
  'parcels.title': 'Where parcels go',
  'parcels.foot': 'For posting a gift to {name}. Only grown-ups who share a circle with someone of {name}’s home read this, never kids or guests.',
  // names on a person's page (names.tsx, slice 4.7): the name someone goes by in Keepsake, what the reader calls them
  // ("Papa"), and what a kid the reader decides for calls them; {name} is the word for the page's person in a sentence
  // (what the reader calls them, or their first name), {kid} a kid's, {what} a row's label
  'names.title': 'Names',
  'names.goesBy': 'Name in Keepsake',
  'names.goesBySelf': 'Your name in Keepsake',
  'names.youCall': 'What you call {name}',
  'names.kidCalls': 'What {kid} calls {name}',
  'names.kidCallsYou': 'What {kid} calls you',
  'names.notSet': 'Not set',
  'names.addFor': 'Add<sr>: {what}</sr>',
  'names.changeFor': 'Change<sr>: {what}</sr>',
  'names.foot': 'What you call {name} is yours alone: {name} never sees it, nor does anyone else.',
  'names.footKids': 'What you call {name} is yours alone, and what a kid calls {name} is the kid’s and their parents’: {name} never sees it, nor does anyone else.',
  'names.goesByTitleSelf': 'The name you go by',
  'names.goesByTitle': 'The name {name} goes by',
  'names.goesByField': 'Name',
  'names.goesByHintSelf': 'Everyone in the family reads it in place of the name from your account, and so do guests with a link. Leave it empty to go back to that one.',
  'names.goesByHint': 'Everyone in the family reads it in place of {name}’s own name, and so do guests with a link. Leave it empty to go back to that one.',
  'names.callField': 'Name',
  'names.callHint': 'Papa, Mamie, Granny Ada…: you read it in place of {name}’s name, and nobody else does.',
  'names.callHintKid': 'Papa, Mamie, Granny Ada…: {kid} reads it in place of {name}’s name, and so do you, here.',
  'names.callHintKidYou': 'Papa, Maman, Dad…: {kid} reads it in place of your name, and so do you, here.',
  'names.save': 'Save',
  'names.useOwnSelf': 'Use the name from your account',
  'names.useOwn': 'Use {name}’s own name',
  'names.forget': 'Remove it',
  'toast.nameSaved': 'Name saved.',
  'toast.callSaved': 'Saved. Only whoever it is for reads it.',
} as const;

/** Every key of the catalogues: English's. */
export type Key = keyof typeof messages;
/** What a catalogue holds: every key, and a kid variant for any key that needs one. */
export type Messages = { [K in Key]: string } & Partial<Record<`${BaseKey<Key>}@kid`, string>>;

export const en: Catalogue<Messages> = { code: 'en', locale: 'en-GB-u-nu-latn', dir: 'ltr', name: 'English', beta: false, messages };
