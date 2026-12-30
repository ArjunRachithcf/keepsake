// Types generated from contracts/openapi.yaml (`pnpm gen:api`; CI checks they are in sync).
export type { paths, components, operations } from './openapi.gen';
import type { components } from './openapi.gen';

type S = components['schemas'];
export type Health = S['Health'];
export type Welcome = S['Welcome'];
export type Role = S['Role'];
export type Person = S['Person'];
export type PersonRef = S['PersonRef'];
export type Language = S['Language'];
export type Settings = S['Settings'];
export type SettingsPatch = S['SettingsPatch'];
export type AuthSession = S['AuthSession'];
export type EnrolStart = S['EnrolStart'];
export type SignInStart = S['SignInStart'];
export type OneTimeLink = S['OneTimeLink'];
export type Household = S['Household'];
export type Circle = S['Circle'];
export type CircleKind = S['CircleKind'];
export type Circles = S['Circles'];
export type Parcel = S['Parcel'];
export type OddPrices = S['OddPrices'];
export type OddPriceRelabel = S['OddPriceRelabel'];
export type Passkey = S['Passkey'];
export type Passkeys = S['Passkeys'];
export type PasskeyReset = S['PasskeyReset'];
export type Size = S['Size'];
export type Profile = S['Profile'];
export type ProfileInput = S['ProfileInput'];
export type WishState = S['WishState'];
export type Wish = S['Wish'];
export type Approx = S['Approx'];
export type WishInput = S['WishInput'];
export type WishPatch = S['WishPatch'];
export type Poster = S['Poster'];
export type Recurrence = S['Recurrence'];
export type Celebration = S['Celebration'];
export type DayPlan = S['DayPlan'];
export type DaySlot = S['DaySlot'];
export type CelebrationInput = S['CelebrationInput'];
export type CelebrationPatch = S['CelebrationPatch'];
export type Celebrations = S['Celebrations'];
export type CelebrationPage = S['CelebrationPage'];
export type PersonList = S['PersonList'];
export type PersonPage = S['PersonPage'];
export type RemovedWish = S['RemovedWish'];
export type DeclinedWish = S['DeclinedWish'];
export type Home = S['Home'];
export type GiftCounts = S['GiftCounts'];
export type Family = S['Family'];
export type FamilyPerson = S['FamilyPerson'];
export type Giving = S['Giving'];
export type ComingUp = S['ComingUp'];
export type ClaimState = S['ClaimState'];
export type GroupState = S['GroupState'];
export type Gift = S['Gift'];
export type Claim = S['Claim'];
export type GroupGift = S['GroupGift'];
export type MyGift = S['MyGift'];
export type ClaimHow = S['ClaimHow'];
export type CelebrationRef = S['CelebrationRef'];
export type Thanks = S['Thanks'];
export type Gave = S['Gave'];
export type DrawSummary = S['DrawSummary'];
export type Draw = S['Draw'];
export type DrawInput = S['DrawInput'];
export type DrawPatch = S['DrawPatch'];

export const MODES = ['homerslab', 'standalone'] as const satisfies readonly Health['mode'][];
export const ROLES = ['admin', 'adult', 'kid'] as const satisfies readonly Role[];
/** A circle's kinds (ADR 0018): a home (where its people live, where parcels go) or kin. */
export const CIRCLE_KINDS = ['home', 'kin'] as const satisfies readonly CircleKind[];
/**
 * The languages Keepsake reads in (ADR 0015), in the picker's order: the whole list a language setting accepts. Adding
 * one adds its code here, to `Language` in contracts/openapi.yaml, and a catalogue; the check below keeps the two lists equal.
 */
export const LANGUAGES = ['en', 'fr', 'de', 'hi', 'ml'] as const satisfies readonly Language[];
const everyLanguage: Exclude<Language, (typeof LANGUAGES)[number]> extends never ? true : false = true;
void everyLanguage;
export const CLAIM_STATES = ['claimed', 'bought', 'given'] as const satisfies readonly ClaimState[];
/** How a claim reaches its person (slice 5.3, ADR 0019): I bring it, I post it, someone brings it. */
export const CLAIM_HOWS = ['bring', 'post', 'someone'] as const satisfies readonly ClaimHow[];
export const GROUP_STATES = ['open', 'bought', 'given'] as const satisfies readonly GroupState[];
export const POSTERS = ['pine', 'berry', 'night', 'gold'] as const satisfies readonly Poster[];
export const DAY_ANSWERS = ['yes', 'maybe', 'no'] as const satisfies readonly S['AnswerDaysInput']['answers'][number]['answer'][];
/** At most this many days in one question (AskDaysInput). */
export const MAX_DAYS = 12;
/** The hour of the morning batch on the household's clock (ADR 0008): the server delivers at it, the pages say it. */
export const BATCH_HOUR = 8;

/**
 * Time zones ICU still names the old way, and the current IANA name of each (newer runtimes already write the new one).
 * The server stores the current name (celebrations/dates.ts); the web shows a zone under it too, so Kyiv is listed
 * once and never as Kiev.
 */
export const ZONE_RENAMES: Readonly<Record<string, string>> = {
  'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Europe/Kiev': 'Europe/Kyiv', 'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Godthab': 'America/Nuuk', 'Pacific/Enderbury': 'Pacific/Kanton', 'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei', 'Africa/Asmera': 'Africa/Asmara', 'America/Coral_Harbour': 'America/Atikokan',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Catamarca': 'America/Argentina/Catamarca', 'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza', 'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
};
/**
 * How many of a currency's units a typed price may reach before its typist is asked whether it is right (slice 1.1),
 * and before a price saved before prices kept their own currency is listed for the admins (slice 3.1, ADR 0016): 2,000,
 * or where 2,000 units buy little (¥2,000, ₹2,000) a rounded amount worth about as much, until rates arrive.
 */
export const ASKED_OVER: Readonly<Record<string, number>> = {
  JPY: 300_000, KRW: 3_000_000, INR: 200_000, CNY: 15_000, HKD: 20_000, TWD: 70_000, THB: 80_000, PHP: 130_000,
  IDR: 40_000_000, VND: 60_000_000, SEK: 25_000, NOK: 25_000, DKK: 15_000, ISK: 300_000, PLN: 10_000, CZK: 50_000,
  HUF: 800_000, MXN: 40_000, BRL: 12_000, ZAR: 40_000, CLP: 2_000_000, COP: 9_000_000,
};
/** The units of `currency` (an ISO 4217 code) a price may reach before it is asked about: `ASKED_OVER`, else 2,000. */
export const askedOver = (currency: string): number => ASKED_OVER[currency] ?? 2000;
/**
 * How many times the budget of the draw on its list a typed price may reach before its typist is asked whether it is
 * right (slice 1.1), and before a price saved before prices kept their own currency is listed (slice 3.1): compared in
 * the budget's own currency only.
 */
export const OVER_BUDGET = 20;

/** A zone under its current IANA name ("Europe/Kiev" is "Europe/Kyiv"; a current name stays). */
export const currentZone = (zone: string): string => ZONE_RENAMES[zone] ?? zone;

// M4
export type AskedQuestion = S['AskedQuestion'];
export type QuestionToAnswer = S['QuestionToAnswer'];
export type AnswerGiven = S['AnswerGiven'];
export type AnswerTo = S['AnswerTo'];
export type WishRef = S['WishRef'];
export type Idea = S['Idea'];
export type KidGift = S['KidGift'];
export type Nickname = S['Nickname'];
export type NicknameInput = S['NicknameInput'];
export type KidCalls = S['KidCalls'];
export type GuestRef = S['GuestRef'];
export type GuestLink = S['GuestLink'];
export type GuestLinks = S['GuestLinks'];
export type GuestLinkMade = S['GuestLinkMade'];
export type LinkLimitsInput = S['LinkLimitsInput'];
export type LinkReadingInput = S['LinkReadingInput'];
export type ShareUntil = S['ShareUntil'];
export type SameDay = S['SameDay'];
export type Picture = S['Picture'];
export type PictureInput = S['PictureInput'];
export type ThanksPictureInput = S['ThanksPictureInput'];
export type ShowList = S['ShowList'];
export type CalendarShows = S['CalendarShows'];
export type CalendarLink = S['CalendarLink'];
export type CalendarLinkMade = S['CalendarLinkMade'];
export type GuestPage = S['GuestPage'];
export type GuestOccasion = S['GuestOccasion'];
export type ImportPlan = S['ImportPlan'];
export type ImportDone = S['ImportDone'];
export type AnswerWishInput = S['AnswerWishInput'];
export type ThankedYou = S['ThankedYou'];
export type Notice = S['Notice'];
export type Notices = S['Notices'];
export type Reminder = S['Reminder'];
export type ReminderNext = S['ReminderNext'];
export type PushInfo = S['PushInfo'];
export type LinkPreview = S['LinkPreview'];
export * from './festivals';
export * from './holidays';
