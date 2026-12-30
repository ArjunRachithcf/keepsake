// What a refusal may say (PR #8 review: nothing from the data leaves through an error), and how (ADR 0015, slice 0.5).
// Every refusal Keepsake sends is `{ error, code }`, or `{ error, code, params }` for a field's problem:
// - `code` is the refusal's stable name, the key the page's catalogue writes it from in the reader's language;
// - `error` is its English, from this file only, kept for logs, tests and older shells (they show it as it is);
// - `params` (field problems and an unknown field only) holds a known field name (or the unknown key the
//   request sent, letters only), whole numbers and lists of the code's own words, never a value a person typed or the
//   data holds.
// A refusal is one of REFUSALS, or a field's problem built from a known field name and a fixed template (FIELD_PROBLEMS,
// Refused.field), or an unknown field named in letters only. The seam (src/seam.ts) checks every /api error body with
// isRefusal: the code is known, the params are of the code's shape, and the English is exactly what they give; anything
// else leaves as "something went wrong". A new refusal adds a code here; a code is never renamed or reused, since a
// cached page may still know it by that name, and a page that does not know a code shows the English.

import { MONEY_MAX } from './money/currencies';

export const REFUSALS = {
  // the API's own
  something_wrong: 'something went wrong',
  too_many_tries: 'too many tries; wait a minute',
  send_json: 'send JSON',
  request_not_valid: 'the request is not valid',
  not_found: 'not found',
  signed_out: 'sign in required',
  not_allowed: 'not allowed',
  other_origin: 'request from another origin refused',
  json_object_needed: 'a JSON object is needed',
  unknown_field: 'unknown field',
  // sign-in
  passkey_no_match: 'that passkey did not sign you in',
  passkey_not_verified: 'the passkey could not be verified',
  link_gone: 'this link is unknown, used or expired',
  sign_in_step_expired: 'this sign-in step expired; start again',
  fresh_sign_in: 'sign in again to do this',
  sign_in_at_edge: 'sign-in comes from the household\'s account, not from Keepsake',
  passkey_enrolled_already: 'this passkey is already enrolled',
  last_passkey_stays: 'your last passkey stays: add another first',
  no_such_passkey: 'no such passkey',
  passkeys_their_own: 'they already sign in; they add passkeys themselves',
  admin_recovers: 'an admin recovers with keepsake recover',
  kid_parent_or_admin: 'a kid\'s parent or an admin only',
  // household
  admins_only: 'admins only',
  no_such_person: 'no such person',
  people_at_edge: 'people are managed where you sign in',
  managers_for_kids: 'only kids have managers',
  child_by_grown_up: 'only a grown-up adds a child',
  child_by_guardian: 'guardian: only a parent or legal guardian adds a child',
  admin_needed: 'the household needs an admin who can sign in',
  not_yourself: 'you cannot remove yourself',
  kid_manages_kid: 'managerIds: a kid cannot manage a kid',
  manager_not_in_household: 'managerIds: someone is not in the household',
  // kept people and "the same person?" (slice 4.5, ADR 0018)
  keeper_kept: 'managerIds: someone without an account keeps nobody',
  kept_by_grown_up: 'only a grown-up adds someone without an account',
  kept_not_admin: 'someone without an account cannot be an admin',
  join_not_kept: 'only someone without an account is joined with an account',
  join_account: 'accountId: someone who has an account, and not the person joined',
  join_admins_keepers: 'an admin, or their keeper once asked, only',
  join_not_asked: 'nobody asked whether they are the same person',
  join_yourself: 'you cannot join your own account with someone',
  join_own_gift: 'the account has a gift on a wish of the person it would be: release it first',
  join_same_draw: 'both are in one draw: take one of them out of it first',
  currency_code: 'currency: three capital letters (ISO 4217), or null',
  sizes_shape: 'sizes: up to 30 { label, value } of 1 to 40 characters',
  profile_not_yours: 'only the person (or a kid\'s manager) keeps their profile',
  settings_change_not_yours: 'only the person (or whoever keeps them) changes their settings',
  settings_read_not_yours: 'only the person (or whoever keeps them) sees their settings',
  // names (slice 4.7)
  display_name_kid: 'a kid\'s parents choose the name the kid goes by',
  display_name_like: 'someone in the family, or a guest by link, has a name like that: add something to tell them apart',
  nickname_self: 'what you call yourself is your own name: change it on your own page',
  nickname_not_yours: 'you say what you call someone, and a kid\'s parent what the kid calls them',
  // circles (ADR 0018, slice 4.1a: the module's; the routes that send them, /api/circles, since 4.1c)
  no_such_circle: 'no such circle',
  circle_admins_stewards: 'an admin or one of the circle\'s stewards only',
  circle_stewards_by_admin: 'only an admin changes who keeps a circle',
  circle_steward_grown_up: 'a circle\'s stewards are grown-ups',
  circle_one_home: 'someone is in another home already: a person lives in one home',
  circle_one_auto_home: 'one home at most takes new people',
  circle_home_only: 'place and parcelNote: for a home only',
  // wishes
  no_such_wish: 'no such wish',
  image_jpeg: 'image: a small JPEG picture',
  no_picture: 'no picture',
  picture_unreadable: 'the picture could not be read',
  own_photos_parent: 'a parent decides whether you add photos of your own',
  kid_photos_parent: 'a kid\'s parent decides about their photos',
  show_keepers: 'only whoever looks after a kid shows them their list',
  thanks_picture_parent: 'a kid sends their thank-you\'s picture with the words; after them a parent changes it',
  wish_change_not_yours: 'this wish is not yours to change',
  wish_remove_not_yours: 'this wish is not yours to remove',
  wish_approve_not_yours: 'this wish is not yours to approve',
  wish_decline_not_yours: 'this wish is not yours to decline',
  wish_celebration: 'celebrationId: a celebration this person is celebrated on, or null for any time',
  no_currency_yet: 'the household has no currency yet: an admin sets it first',
  price_not_in_currency: 'priceCurrency: that currency cannot write this price as it is (a fraction it does not use, or too big)',
  list_full: 'a list holds at most 300 wishes',
  suggestions_full: 'at most 30 suggestions wait for one person',
  hold_for_suggestion: 'holdForMe: only on a suggestion of your own, while it waits for a yes',
  order_not_yours: 'only the person (or a kid\'s manager) orders their wishes',
  wish_ids_each_once: 'wishIds: each of the person\'s wishes once',
  for_celebration_or_any: 'for: a celebration\'s id, or any',
  // celebrations
  no_such_celebration: 'no such celebration',
  hosts_grown_up: 'grown-ups host celebrations',
  celebration_change_not_yours: 'only its host or an admin changes a celebration',
  celebration_remove_not_yours: 'only its host or an admin removes a celebration',
  date_day: 'date: a day, YYYY-MM-DD',
  replaces_date_day: 'replacesDate: a day, YYYY-MM-DD, sent with the date that replaces it',
  people_at_least_one: 'people: at least one person',
  people_not_in_household: 'people: someone is not in the household',
  // who is celebrated (slice 6.1): those who join in are some of its people, and someone is celebrated
  joins_in_people: 'joins: some of its people',
  celebrated_at_least_one: 'someone is celebrated: not everyone joins in',
  birthdate_theirs: 'only they set their own birthdate',
  // no longer sent since the year became optional (slice 4.3): kept, as a code is never reused and a cached page knows it
  birthday_whole_date: 'birthday: a whole date, YYYY-MM-DD',
  birthday_date: 'birthday: a day, YYYY-MM-DD, or MM-DD without the year',
  birthday_has_come: 'birthday: a day that has come',
  birthday_day_theirs: 'its day is their birthdate, which only they change',
  birthday_not_removed: 'a birthday is not removed: it goes when they leave the household',
  birthday_stays: 'it is their birthday: it stays every year, for whoever was born that day',
  birthday_no_draw: 'a birthday has no draw: its gifts are for whoever was born that day',
  merge_same_day: 'only birthdays on the same day become one',
  merge_theirs: 'only whoever was born that day, or a kid\'s parent, asks for one celebration',
  // the day to celebrate on: nothing here may say that one is kept from whoever's birthday it is
  no_such_day: 'no such day to answer',
  pick_day_not_yours: 'only whoever asked, its host or an admin picks the day',
  hidden_birthday_only: 'hidden: only on a birthday, from whoever was born that day',
  hidden_own_birthday: 'hidden: it is your own birthday',
  day_draw_open: 'it has a draw: its people see its day',
  day_has_come: 'its day has come: ask before it',
  date_from_today: 'date: a day from today on',
  date_within_reach: 'date: at most 60 days from its own day, or a year ahead for one that comes once',
  first_day_passed: 'its first day has passed: choose another',
  answer_yourself: 'you answer for yourself, and for a kid of yours',
  not_asked: 'they are not asked',
  day_chosen: 'the day is chosen already',
  days_changed: 'the days have changed: look again',
  reminded_today: 'they were reminded today already',
  from_to_times: 'from, to: two different times, HH:MM, or neither',
  replaces_day_plan: 'replaces: a day plan',
  options_count: 'options: 1 to 12 days',
  options_each_once: 'options: each once',
  answers_each_day: 'answers: one for each day',
  person_in_household: 'personId: someone of the household',
  // gifts (M2): only ever said to a giver, or to the person and kids before any gift is read
  own_wish_give: 'your own wishes are for others to give',
  claims_grown_up: 'grown-ups claim gifts and chip in',
  listed_only: 'only a wish on the list can be given',
  // off-list gifts (slice 5.5)
  offlist_full: 'you are bringing 30 things off this list already',
  offlist_had: 'they have it already: it stays as it is',
  not_group_gift: 'it is not a group gift',
  group_gift_chip_in: 'it is a group gift: chip in instead',
  given_already: 'you have given it already',
  taken: 'someone is getting it already',
  not_that_many_left: 'not that many are left to claim',
  not_claimed: 'you have not claimed it',
  given_and_over: 'it was given, and its celebration is over',
  given_unmark_first: 'it is given: mark it not given first',
  reservation_stays: 'it was given: the reservation stays',
  reset_waits: 'a reset of their sign-in waits: it is carried out or called off first',
  thanks_after: 'only for a gift you gave, once its celebration is over',
  group_gift_already: 'it is a group gift already',
  give_on_range: 'the day you give it is from today to a year ahead',
  received_stays: 'they have it since the day you chose: it stays given',
  state_or_give_on: 'state, giveOn, how or arrived: one of them',
  // bring or post (slice 5.3)
  arrived_posted_only: 'only a gift you post is marked arrived',
  arrived_keepers: 'whoever gives it, or keeps them, says it arrived',
  nothing_posted: 'nothing posted to them waits to arrive',
  // giving together (slice 5.4)
  with_giver_adds: 'whoever claimed it chooses who gives it with them',
  with_yourself: 'you give it already',
  with_three: 'three people give it with you already',
  not_with: 'they do not give it with you',
  group_gift_starter: 'whoever started the group gift changes it',
  bought_target_stays: 'it is bought: the target stays',
  shares_back_first: 'others have chipped in: they take their share back first',
  bought_shares_stay: 'it is bought: shares stay as they are',
  not_chipped_in: 'you have not chipped in',
  target_raise_starter: 'someone has chipped in: only whoever started it raises the target',
  share_changes_today: 'you changed your share 3 times today: again tomorrow',
  target_raised_today: 'the target went up today already: again tomorrow',
  target_or_state: 'targetMinor or state: one of them',
  over_target: 'that would go over the target',
  // draws (M3): a refusal names a rule, never who drew whom (ADR 0004)
  no_draw: 'this celebration has no draw',
  draw_host_only: 'only the celebration\'s host runs its draw',
  draw_people_in_celebration: 'people: someone is not in the celebration',
  draw_people_apart: 'people: everyone in a draw has to see each other, and some of them share no circle',
  draw_kids: 'people: a kid draws only when kids draw too',
  exclusion_pairs: 'exclusions: two different people of the draw each',
  reveal_on_after: 'revealOn: a day after the celebration, or never',
  draw_budget_currency: 'budgetCurrency: the household\'s currency, or the one the budget has now',
  budget_not_in_currency: 'budgetCurrency: that currency cannot write this budget as it is (a fraction it does not use, or too big)',
  draw_day_has_come: 'its day has come: the draw stays as it is',
  movable_date_needed: 'its date for the next time is not set yet: set it first',
  movable_once_past: 'a celebration whose date moves becomes a one-off only on a day still to come',
  movable_page_old: 'this page was loaded before this celebration\'s date could move: reload it to change it',
  movable_replaces_gone: 'the date this corrects is not one of its dates any more: reload the page and try again',
  festival_unknown: 'festival: one Keepsake knows, or null',
  // public holiday calendars (slice 6.2c)
  holidays_off: 'public holiday calendars are off on this server',
  holiday_countries: 'holidayCountries: up to 10 two-letter country codes, each of a country with a public holiday calendar',
  draw_exists: 'this celebration has a draw already',
  draw_gift_bought: 'a gift is bought already: the draw stays as it is',
  draw_too_few: 'a draw needs at least 4 people',
  draw_too_many: 'a draw holds at most 100 people',
  draw_last_year_margin: 'with not last year\'s person on, everyone needs more people they may draw: loosen who shouldn\'t draw whom',
  draw_guessable: 'these rules let someone work out another\'s person: add people or loosen who shouldn\'t draw whom',
  confirm_reset_first: 'confirm the reset of your sign-in first',
  no_reset_waiting: 'no reset is waiting',
  sealed_for_good: 'drawn with never: the pairs stay sealed for good',
  reveal_later_only: 'the names are drawn: the reveal date only moves later',
  revealed_stays: 'it is revealed: it stays revealed',
  drawn_celebration_later_only: 'the names are drawn: its celebration can only move later',
  in_fixed_draw: 'they are in a draw that can no longer change: remove them after its celebration',
  draw_exclusions_leave_nobody: 'who shouldn\'t draw whom leaves someone nobody to draw: loosen it',
  draw_too_tight: 'the rules leave too few ways to draw in time: loosen who shouldn\'t draw whom',
  draw_too_few_last_year: 'with not last year\'s person on, a draw needs at least 5 people',
  drawn_often_today: 'the names were drawn often today: try again tomorrow',
  sealing_key_missing: 'draws need the sealing key on the server (KEEPSAKE_SEALING_KEY)',
  not_in_draw: 'you are not in this draw',
  not_drawn_yet: 'the names are not drawn yet',
  opens_together: 'not yet: everyone opens together at the set time',
  in_draw_take_out: 'they are in the draw: take them out of the draw first',
  // questions (M4, ADR 0008): never anything about who asked, except to the asker about their own
  asks_grown_up: 'grown-ups and guests ask questions',
  own_wish_ask: 'your own wishes are for others to ask about',
  keeper_knows: 'you keep their list: you know it already',
  questions_waiting_yours: 'you have 3 questions waiting for them: wait for an answer',
  questions_waiting_many: 'they have many questions waiting: try again later',
  no_such_question: 'no such question',
  answer_theirs: 'only they answer their questions',
  answered_already: 'it is answered already',
  question_reached: 'it has reached them: it stays',
  questions_admins_remove: 'admins remove questions',
  // named questions and answers (slice 5.6, ADR 0019)
  answer_to_named: 'only a named question\'s answer is for its asker alone',
  no_answer_yet: 'it has no answer to change',
  answer_is_wish: 'it was answered with a wish: delete the answer to answer in words',
  open_draw_first: 'open your draw first: then you can ask your person',
  // ideas (M4): to the person and kids only before any idea is read
  ideas_for_others: 'ideas are kept by others, for you',
  ideas_grown_up: 'grown-ups keep ideas',
  ideas_full: 'at most 50 ideas for one person',
  no_such_idea: 'no such idea',
  idea_remove_not_yours: 'only whoever wrote it removes an idea',
  // "I'm making or buying something" (slice 4.6c): a kid's own note, never a claim
  kid_gifts_kids: 'kids note what they make or buy; grown-ups say "I\'ll get it"',
  kid_gifts_for_others: 'a note is for someone else',
  kid_gifts_full: 'at most 50 notes of what you make or buy',
  no_such_kid_gift: 'no such note',
  // guest links (M4, ADR 0009)
  share_kid_parent: 'a kid\'s parent shares their wishes',
  share_other_grown_up: 'another grown-up shares someone\'s wishes, never they themselves',
  links_full: 'at most 20 links for one person',
  celebrations_full: 'at most 100 celebrations for one host',
  no_such_link: 'no such link',
  draw_guests_full: 'a draw holds at most 50 guests',
  guest_name_first: 'tell us your name first',
  guest_name_household: 'someone in the household has that name: add something to tell them apart',
  guests_off: 'guest links are off until guests can reach Keepsake',
  // the calendar link
  calendar_links_off: 'calendar links are off until calendars can reach Keepsake',
  calendar_grown_up: 'a grown-up makes a calendar link',
  no_calendar_link: 'no calendar link yet',
  calendar_choose_one: 'choose at least one thing to show',
  imported_admins_release: 'admins release an imported reservation',
  no_such_reservation: 'no such reservation',
  link_ended: 'this link has ended',
  token_or_link: 'token or link: one of them',
  draw_link_ends: 'a draw link ends with its draw\'s day',
  link_two_devices: 'this link was opened on two devices: ask whoever sent it for a new address',
  member_name_guest_like: 'a guest by link has that name: add something to tell them apart, or confirm',
  member_name_like: 'someone in the household has a name like that: add something to tell them apart, or confirm',
  // the sheet import (M4, ADR 0005)
  csv_unreadable: 'the file is not a CSV the importer reads',
  csv_too_long: 'the file has more than 2000 rows',
  csv_columns: 'the file needs the columns Person and Item',
  csv_map_names: 'map or skip every name in the file first',
  csv_imported_already: 'already imported',
  csv_names_map: 'people and occasions: names of up to 200 characters, each to an id or null',
  // notices, push, reminders, thank-yous (M5, ADR 0010)
  push_endpoint: 'endpoint: a push service this Keepsake knows',
  push_keys: 'keys: the subscription\'s p256dh and auth',
  push_sync: 'sync: true or false',
  push_off: 'push is off on this server',
  own_celebration_reminder: 'your own celebrations remind you a week before',
  thanked_already: 'it is thanked for already',
  no_such_notice: 'no such notice',
  undo_gone: 'there is nothing to undo any more: it was undone or changed again',
  // add from a link (M5, ADR 0011): never the page's own words
  preview_off: 'adding from a link is off on this server: type the wish instead',
  preview_shop_list: 'Keepsake reads pages only from the shops on its list: type the wish instead',
  preview_public_https: 'Keepsake reads only https pages of public shops: type the wish instead',
  preview_unreadable: 'the page could not be read: type the wish instead',
  preview_too_many: 'too many pages read: wait a few minutes',

} as const;
export type Code = keyof typeof REFUSALS;

/** The request fields a refusal may name. */
export const FIELDS = [
  'name', 'role', 'currency', 'managerIds', 'sizes', 'likes', 'pleaseNo', 'wishIds', 'personId', 'link', 'priceMinor', 'priceCurrency',
  'quantity', 'note', 'image', 'allowed', 'ticket', 'celebrations', 'birthdays', 'giftDays', 'mostWanted', 'holdForMe', 'celebrationId', 'date', 'place', 'poster', 'recurrence', 'people', 'joins', 'with', 'birthday', 'option', 'answer', 'token', 'label', 'lasts', 'opens',
  'targetMinor', 'myShareMinor', 'amountMinor', 'state', 'giveOn', 'named', 'how', 'arrived',
  'exclusions', 'kidsDraw', 'notLastYear', 'budgetMinor', 'budgetCurrency', 'drawTogetherAt', 'revealOn',
  'text', 'csv', 'occasions', 'confirmName',
  'endpoint', 'days', 'url', 'id',
  'language', 'timeZone', 'timeZoneAuto', 'nightPush', 'kidNotices', 'showAge', 'placeName',
  'hidden', 'kids',
  'kind', 'autoJoin', 'parcelNote', 'members',
  'word', 'to',
  'keeperIds', 'circleIds', 'accountId',
  'displayName', 'kidId',
] as const;
export type Field = (typeof FIELDS)[number];

/**
 * A field's problem, by code: its English, where `#` stands for a number and `@` for a list of the code's own words
 * (roles, posters, languages), and the names its params give them, in order. Its refusal's code is `field_<code>`.
 */
export const FIELD_PROBLEMS = {
  required: ['required'],
  required_id: ['required (an id, or null)'],
  chars: ['1 to # characters', 'max'],
  chars_or_null: ['up to # characters, or null', 'max'],
  chars_up_to: ['up to # characters', 'max'],
  whole_number: ['a whole number from # to #', 'min', 'max'],
  boolean: ['true or false'],
  id: ['an id'],
  id_or_null: ['an id, or null'],
  ids: ['# to # ids', 'min', 'max'],
  texts: ['up to # texts of 1 to # characters', 'count', 'max'],
  url_up_to: ['a web address (http or https) of up to # characters', 'max'],
  url: ['a web address (http or https)'],
  url_no_credentials: ['a web address (http or https) without a user name or password'],
  one_of: ['one of @', 'values'],
  plain_chars: ['1 to # characters, without control characters', 'max'],
  plain_chars_or_null: ['up to # characters without control characters, or null', 'max'],
  plain_texts: ['up to # texts of 1 to # characters, without control characters', 'count', 'max'],
  pairs: ['up to # pairs of two ids', 'max'],
  instant_or_null: ['a date and time (ISO 8601 with a time zone), or null'],
  day_or_null: ['a day (YYYY-MM-DD), or null'],
  one_of_or_null: ['one of @, or null', 'values'],
  time_zone_or_null: ['an IANA time zone such as Europe/Zurich, or null'],
  currency_or_null: ['an ISO 4217 code such as CHF, or null'],
  members: ['up to # people, each { personId, steward }', 'max'],
  currency: ['an ISO 4217 code such as CHF'],
} as const satisfies Record<string, readonly [string, ...string[]]>;
export type Problem = keyof typeof FIELD_PROBLEMS;

/** What a refusal's params may hold: a field name, whole numbers, lists of the code's own words. */
export type Params = Record<string, string | number | readonly string[]>;
/** A refusal as the API sends it. */
export interface RefusalBody { error: string; code: string; params?: Params }

const WORD = /^[a-z0-9_]{1,20}$/;
const LETTERS = /^[A-Za-z]{1,30}$/;
const FIELD_SET = new Set<string>(FIELDS);
const has = <T extends object>(o: T, k: PropertyKey): k is keyof T => Object.prototype.hasOwnProperty.call(o, k);

/** A field problem's English with its params filled in; null when the params are not of its shape. */
function problemText(problem: Problem, params: Params): string | null {
  const [template, ...names] = FIELD_PROBLEMS[problem] as readonly [string, ...string[]];
  if (Object.keys(params).length !== names.length + 1 || typeof params.field !== 'string' || !FIELD_SET.has(params.field)) return null;
  let i = 0;
  let ok = true;
  const text = template.replace(/[#@]/g, (c) => {
    const v = params[names[i++]!];
    // A limit, never a value: the largest any field has is the money cap (slice 0.3b).
    if (c === '#' && typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= MONEY_MAX) return String(v);
    if (c === '@' && Array.isArray(v) && v.length >= 1 && v.length <= 10 && v.every((w) => typeof w === 'string' && WORD.test(w))) return v.join(', ');
    ok = false;
    return '';
  });
  return ok ? `${params.field}: ${text}` : null;
}

/** The English a code with these params says; null when there is no such code, or the params do not fit it. */
export function englishOf(code: string, params?: Params): string | null {
  if (code === 'unknown_field' && params) return Object.keys(params).length === 1 && typeof params.name === 'string' && LETTERS.test(params.name) ? `unknown field ${params.name}` : null;
  if (has(REFUSALS, code)) return params === undefined ? REFUSALS[code] : null;
  const problem = code.startsWith('field_') ? code.slice(6) : '';
  return has(FIELD_PROBLEMS, problem) && params && typeof params === 'object' && !Array.isArray(params) ? problemText(problem, params) : null;
}

/** Whether a body is a refusal Keepsake may send: `{ error, code }` or `{ error, code, params }`, the English its code gives. */
export function isRefusal(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const { error, code, params, ...rest } = v as Record<string, unknown>;
  if (Object.keys(rest).length || typeof error !== 'string' || typeof code !== 'string') return false;
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) return false;
  return englishOf(code, params as Params | undefined) === error;
}

/** A refusal's body, for the few places that answer without throwing (the auth hook, the 404, the rate limit). */
export const refusal = (code: Code): RefusalBody => ({ error: REFUSALS[code], code });

type Status = 400 | 401 | 403 | 404 | 409 | 410;
/** Only this file passes params: a refusal with params is built by Refused.field or Refused.unknownField. */
const OWN: unique symbol = Symbol('Refused');

/** A refusal a domain module or route raises; the API sends it as `{ error, code, params? }` with its status. */
export class Refused extends Error {
  readonly status: Status;
  readonly code: Code | `field_${Problem}`;
  readonly params: Params | undefined;
  /** A plain refusal; one with params comes from Refused.field or Refused.unknownField (the seam would refuse others). */
  constructor(status: Status, code: Code);
  constructor(status: Status, code: `field_${Problem}` | 'unknown_field', params: Params, own: typeof OWN);
  constructor(status: Status, code: Code | `field_${Problem}`, params?: Params, own?: typeof OWN) {
    super(has(REFUSALS, code) ? REFUSALS[code] : code);
    this.status = status;
    this.code = code;
    this.params = own === OWN ? params : undefined;
  }

  /** "<field>: <problem>", the problem's # and @ filled in order with `fill` (numbers, then lists of the code's own words). */
  static field(field: Field, problem: Problem, ...fill: (number | readonly string[])[]): Refused {
    const [, ...names] = FIELD_PROBLEMS[problem] as readonly [string, ...string[]];
    const params: Params = { field };
    names.forEach((n, i) => { const v = fill[i]; params[n] = typeof v === 'number' ? Math.trunc(v) : [...(v ?? [])]; });
    const r = new Refused(400, `field_${problem}`, params, OWN);
    r.message = englishOf(r.code, params) ?? REFUSALS.request_not_valid;
    return r;
  }

  static unknownField(name: string): Refused {
    if (!LETTERS.test(name)) return new Refused(400, 'unknown_field');
    const r = new Refused(400, 'unknown_field', { name }, OWN);
    r.message = `unknown field ${name}`;
    return r;
  }

  /** What the API sends for it. */
  body(): RefusalBody {
    return this.params ? { error: this.message, code: this.code, params: this.params } : { error: this.message, code: this.code };
  }
}
