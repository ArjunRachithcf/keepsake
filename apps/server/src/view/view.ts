// The one view layer (ADR 0003). Every answer about the household is built here, for one viewer: routes never
// serialize database rows themselves. What the viewer may not see is removed first (`visible`), and only then are
// lists filtered by celebration, sorted or counted, so neither a filter, the order nor a count gives anything away.
//
// Gifts (M2): the first step of every list (`seen`) gives each wish its gifts only for a viewer who `seesGifts` (not
// its person, not a kid); for anyone else no gift is read at all. Every step after it (gone, the `for` filter, the
// order, counts) works on what `seen` made, so for the person a list cannot depend on its gifts. The one exception is
// by design and after the fact: a wish whose gifts were all given and whose celebration is over is gone for its person
// too (`receivedIds`), and the thank-yous name only the givers who chose it.
//
// Circles (ADR 0018, slice 4.1b): the household is only the people the viewer sees (`people()`, circles.ts `seenBy`);
// anyone else is not there for them: `ref()` names nobody else, a person id they do not see answers as one that does not
// exist (`mustSee`, which every entry taking a person id goes through), and a celebration is seen when one of its
// people is (`seesCelebration`). A celebration's page also lets its co-celebrants read each other's wishes for it in
// its window (`coSeen`), and nowhere else.
//
// The viewer is always the request's (data.view(r)); each helper takes ids and builds its own answer, so no route can
// hand in a row, a ready object or somebody else to view as. The seam (src/seam.ts) then checks that the bytes sent are
// exactly an answer built here, and test/architecture.test.ts keeps routes away from the database.
import type * as api from '@keepsake/contracts';
import { LANGUAGES } from '@keepsake/contracts';
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialDescriptorJSON, PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { DEFAULT_EDGE_NAME, type Config } from '../config';
import type { Db } from '../db/open';
import { openInvite } from '../auth/invites';
import { passkeysOf, resetNotBefore } from '../auth/passkeys';
import { canChange, allCelebrations, getCelebration, celebratedByCelebration, peopleByCelebration, type Celebration } from '../celebrations/celebrations';
import { asksFor, birthdays, birthdaysIn, dayOfYear, lastTime, maySetBirthday, maySplit, naming, sameDay, shownAs, shownName, turns, withoutYear, type SameDay } from '../celebrations/birthdays';
import { birthdayName, languageOf, personName } from '../words';
import { addDays, calendarIn, dateNeeded, daysBetween, looksLikeFestival, nextDay, occurrence, sourceIn, today } from '../celebrations/dates';
import { calendarText, feedOf, feedEvents, guestEvent, oneEvent } from '../celebrations/calendar';
import { answersOf, asSeenBy, askedOf as daysAskedOf, managesPlan, mayPlan, optionsOf, plansFor, waitingOn, type DayPlan } from '../celebrations/days';
import { answersSame, askedAbout } from '../household/kept';
import { addedCountries } from '../celebrations/holidays';
import { currency, hasPasskey, household, isKeptOrKid, keepersOf, keeps, keepsFor, keptHere, managersOf, managesKid, getPerson, mustGetPerson, openedOf, placeName, type Person } from '../household/people';
import { allCircles, circleName, circlesSeenBy, coCelebrant, membersOf, parcelsFor, sees as personSees, seenBy, stewards, type Circle } from '../household/circles';
import { seesCelebration as seesCelebrationRule } from '../celebrations/seen';
import { getProfile, type ProfileRow } from '../household/profile';
import { dayZoneOf, settingsOf } from '../household/settings';
import { callNameOf, callNamesOf, goesBy, kidsWhoCall } from '../household/nicknames';
import { GIVE_AHEAD_DAYS, MAX_WITH, NO_GIFTS, askOf, mayGiveWith, hidesClaim, sharedClaim, onClaim, withOf, withShown, awaitsArrival, calendarOf, countsFrom, parcelWaits, fullyGiven, gaveBy, giftsOf, givingWishes, isOver, managesGroup, occasionOf, revealed, seesGifts, thanksFor, type Claim, type Gifts } from '../gifts/gifts';
import { allWaiting, asBefore, canApprove, canEdit, canSee, declinedFor, seesDeclined, getWish, givesOn, removedFor, seeWish, shownState, suggestedBy, wishesAddedBy, wishesOf, type Wish } from '../wishes/wishes';
import { auditRow, changeOf, kidDid, noOf, removalOf, stands } from '../notices/kid-did';
import { noStands } from '../notices/outcomes';
import {
  canRedraw, dayHasCome, dayOfInstant, exclusionsOf, hidesGiver, hostRoleOf, latestDraw, latestDraws, managesDraw, occasionOf as drawDay, openAll, openOwn, opensNow, participantsOf,
  revealedNow, unrevealedDraws, type Participant,
} from '../draws/draws';
import { keyring } from '../draws/sealed';
import { Refused } from '../errors';
import * as t from '../db/schema';
import { answersFor, answerToOf, choosesAnswerTo, getQuestion, givesTo, isAsker, isDelivered, isNamed, mayEditAnswer, questionsFor, readsAsker, seesQuestion, type Question } from '../questions/questions';
import { getIdea, ideasFor, seesIdeas } from '../ideas/ideas';
import { getKidGift, kidGiftsOn } from '../kids/kid-gifts';
import { endedBy, getLink, lastDayOf, linksFor, managesLink, reachOf, reachedWish, revokedBy, shareEnds, sharesFor, takenBy, type GuestLink } from '../guests/guests';
import { guestPlace } from '../draws/draws';
import type { Plan } from '../import/import';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { MAX_LISTED, NEW_DAYS, noticeId, noticesOf, type Notice } from '../notices/notices';
import { MAX_REMIND_DAYS, nextReminder } from '../jobs/morning';
import { usableVapid } from '../push/keys';
import { getThankYou, thankedBy, thankYouFor, thanksPictureIds, thanksPictureOf } from '../thanks/thanks';
import { mayAddPhotos, pictureOf } from '../wishes/pictures';
import type { Preview } from '../wishes/preview';
import { oddCandidates, oddListOpen, oddRelabelled } from '../money/odd-prices';
import { approxOf, worthSharing } from '../money/approx';
import { converts, loadRates } from '../money/rates';

/** Each answer with the request it was built for (the seam lets it out on that request only). */
const VIEWED = new WeakMap<object, object>();
declare const VIEWED_BRAND: unique symbol;
/** An answer the view layer built (the router takes only these; the seam checks the bytes as well). */
export type Viewed<T extends object = object> = T & { readonly [VIEWED_BRAND]: true };
function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) deepFreeze(x);
  }
  return v;
}
/**
 * Marks an answer as built by the view layer for one request (only this module can) and freezes it: nothing can be
 * added after, and no other request can send it (a cached answer built for someone else is refused).
 */
function mark<T extends object>(owner: object, body: T): Viewed<T> {
  VIEWED.set(deepFreeze(body), owner);
  return body as Viewed<T>;
}
const marker = (owner: object) => <T extends object>(body: T): Viewed<T> => mark(owner, body);
/** Whether an answer came from the view layer (the seam asks before serializing it; src/seam.ts). */
export const isViewed = (payload: unknown): boolean => typeof payload === 'object' && payload !== null && VIEWED.has(payload);
/** The request an answer was built for, if the view layer built it. */
export const builtFor = (payload: unknown): object | undefined => (typeof payload === 'object' && payload !== null ? VIEWED.get(payload) : undefined);

/** `for`: a celebration's list (its wishes and the any-time ones), the any-time wishes only, or everything. */
export type ListFor = { celebration: string } | 'any' | null;

const json = <T>(s: string): T => JSON.parse(s) as T;
const profile = (r: ProfileRow): api.Profile => ({
  sizes: json(r.sizesJson), sizesUpdatedAt: r.sizesUpdatedAt,
  likes: json(r.likesJson), likesUpdatedAt: r.likesUpdatedAt,
  pleaseNo: json(r.pleaseNoJson), pleaseNoUpdatedAt: r.pleaseNoUpdatedAt,
});
const str = (v: unknown): string => {
  if (typeof v !== 'string') throw new Error('view: not a string');
  return v;
};
const opt = <T>(v: T | undefined, f: (x: T) => unknown) => (v === undefined ? undefined : f(v));
const strings = (v: readonly unknown[] | undefined) => opt(v, (l) => l.map(str));
const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const descriptor = (d: PublicKeyCredentialDescriptorJSON) => defined({ id: str(d.id), type: str(d.type), transports: strings(d.transports) });

/**
 * WebAuthn's registration options, copied field by field into the shape the browser needs: whatever else the object
 * carried stays behind.
 */
function creationOptions(o: PublicKeyCredentialCreationOptionsJSON): Record<string, unknown> {
  return defined({
    rp: defined({ name: str(o.rp.name), id: opt(o.rp.id, str) }),
    user: { id: str(o.user.id), name: str(o.user.name), displayName: str(o.user.displayName) },
    challenge: str(o.challenge),
    pubKeyCredParams: o.pubKeyCredParams.map((p) => ({ alg: Number(p.alg), type: str(p.type) })),
    timeout: opt(o.timeout, Number),
    excludeCredentials: opt(o.excludeCredentials, (l) => l.map(descriptor)),
    authenticatorSelection: opt(o.authenticatorSelection, (a) => defined({
      authenticatorAttachment: opt(a.authenticatorAttachment, str), residentKey: opt(a.residentKey, str),
      requireResidentKey: opt(a.requireResidentKey, Boolean), userVerification: opt(a.userVerification, str),
    })),
    hints: strings(o.hints),
    attestation: opt(o.attestation, str),
    extensions: opt(o.extensions?.credProps, (c) => ({ credProps: Boolean(c) })),
  });
}
/** The same for a sign-in's options. */
function requestOptions(o: PublicKeyCredentialRequestOptionsJSON): Record<string, unknown> {
  return defined({
    challenge: str(o.challenge),
    timeout: opt(o.timeout, Number),
    rpId: opt(o.rpId, str),
    allowCredentials: opt(o.allowCredentials, (l) => l.map(descriptor)),
    userVerification: opt(o.userVerification, str),
    hints: strings(o.hints),
  });
}

/**
 * Answers that need no viewer: the server's health, the welcome's setting, the sign-in steps, and the person a passkey
 * has just signed in.
 */
export function publicViewFor(db: Db, cfg: Pick<Config, 'mode' | 'timezone' | 'sealingKey' | 'sealingKeyPrevious' | 'signInUrl' | 'joinUrl' | 'edgeName'>, owner: object) {
  const answer = marker(owner);
  return {
    health: (version: string): Viewed<api.Health> => answer({ ok: true, version, mode: cfg.mode }),
    // Operator settings only (ADR 0014): the same bytes for every visitor, so the edge may serve it to anyone.
    // The page's own `?s=` and `?l=` never reach it (ADR 0020): it has no query to read.
    welcome: (): Viewed<api.Welcome> => answer({
      mode: cfg.mode,
      signInUrl: cfg.mode === 'homerslab' ? cfg.signInUrl : null,
      joinUrl: cfg.mode === 'homerslab' ? cfg.joinUrl : null,
      edgeName: cfg.mode === 'homerslab' ? cfg.edgeName : null,
    }),
    signInStart: (challengeId: string, o: PublicKeyCredentialRequestOptionsJSON): Viewed<api.SignInStart> => answer({ challengeId, options: requestOptions(o) }),
    enrolStart: (challengeId: string, o: PublicKeyCredentialCreationOptionsJSON): Viewed<api.EnrolStart> =>
      answer({ challengeId, options: creationOptions(o), person: { name: str(o.user.name) } }),
    // Under HomersLab, signed out here is signed in at the edge without a role: the app says where to get one.
    signedOut: (setupNeeded: boolean): Viewed<api.AuthSession> =>
      answer(cfg.mode === 'homerslab' ? { mode: cfg.mode, signedIn: false, setupNeeded, edgeName: cfg.edgeName } : { mode: cfg.mode, signedIn: false, setupNeeded }),
    signedIn: (personId: string): Viewed<api.AuthSession> => viewFor(db, cfg, mustGetPerson(db, personId), owner).signedIn(),
  };
}

/** The names guests gave (or their link's label), by link id. */
function guestNamesOf(db: Db): Map<string, string> {
  return new Map(guestRefsOf(db).map((g) => [g.id, g.name]));
}
/** A guest as the household sees them on a claim: marked a guest, with their name and their link's label (review M2). */
function guestRefsOf(db: Db): (api.GuestRef & { id: string })[] {
  return db.select({ id: t.guestLink.id, label: t.guestLink.label, name: t.guestLink.guestName }).from(t.guestLink).all()
    .map((g) => ({ id: g.id, name: g.name ?? g.label, label: g.label }));
}
/**
 * A question as a giver sees it (ADR 0008): never who asked but as `from`, a named question's asker, for those who
 * answer for its person only (slice 5.6); `mine` says only whether the viewer did. `mayEdit`: the viewer may change or
 * delete the answer; `choosesTo`: and whom a named one is for (only those who answer for its person, 5.6 review).
 */
function askedOf(q: Question, mine: boolean, now: Date, tz: string, wishName: (id: string) => string | null, o: { from?: api.PersonRef | null; mayEdit?: boolean; choosesTo?: boolean } = {}): api.AskedQuestion {
  const delivered = isDelivered(q, now);
  const name = q.answerWishId ? wishName(q.answerWishId) : null;
  const answered = q.state === 'answered';
  return {
    id: q.id, text: q.text, on: today(tz, new Date(q.deliverAt)),
    state: delivered ? q.state : 'waiting',
    answer: answered ? q.answer : null,
    wish: q.answerWishId && name ? { id: q.answerWishId, name } : null,
    mine, arrivesAt: mine && !delivered ? q.deliverAt : null,
    named: isNamed(q), from: o.from ?? null, to: answered ? answerToOf(q) : null, edited: answered && q.answerEditedAt !== null,
    ...(answered && o.mayEdit ? { mayEdit: true as const } : {}),
    ...(answered && o.mayEdit && o.choosesTo ? { choosesTo: true as const } : {}),
  };
}
/** Newest morning first; within a morning by id (random, so the order says nothing about who asked or when). */
/** A type-level check that every notice kind has its branch; at run time, a kind from a newer server renders nothing. */
function unknownKind(_k: never): [] {
  return [];
}

const byMorning = (a: Question, b: Question) => b.deliverAt.localeCompare(a.deliverAt) || a.id.localeCompare(b.id);

/** A one-time link, from what createInvite returned (data.ts hands it over; routes never get one to pass). */
export const linkAnswer = (owner: object, i: { url: string; expiresAt: Date }): Viewed<api.OneTimeLink> => mark(owner, { url: str(i.url), expiresAt: i.expiresAt.toISOString() });

const pictureAnswer = (db: Db, wishId: string): api.Picture => {
  const image = pictureOf(db, wishId);
  if (!image) throw new Refused(404, 'no_picture');
  return { image };
};

/** How many prices "Prices that look like another currency" lists at once (slice 3.1). */
const MAX_ODD_SHOWN = 100;
/**
 * A giver's own claim as they read it (`MyGift`, slice 5.3): the day they said they give it, how it goes, when it was
 * marked arrived, and what they are asked after its day (`askOf`). All null for a group gift's share.
 */
function myClaimFields(w: Wish, c: Claim | undefined, cal: ReturnType<typeof calendarOf>, today: string, zone: string): Pick<api.MyGift, 'giveOn' | 'how' | 'arrivedAt' | 'ask'> {
  if (!c) return { giveOn: null, how: null, arrivedAt: null, ask: null };
  const a = askOf(w, c, cal, today, zone);
  return { giveOn: c.giveOn, how: c.how, arrivedAt: c.arrivedAt, ask: a ? { kind: a.kind, on: a.on } : null };
}

/** How far ahead home's "Coming up" looks (slice 5.2), in the viewer's days. */
const COMING_DAYS = 60;

export function viewFor(db: Db, cfg: Pick<Config, 'mode' | 'timezone' | 'sealingKey' | 'sealingKeyPrevious'> & Partial<Pick<Config, 'vapidKey' | 'egress' | 'shopHosts' | 'guestLinks' | 'calendarLinks' | 'signOutUrl' | 'inviteUrl' | 'edgeName' | 'origin' | 'rates' | 'holidays' | 'country'>>, viewer: Person, owner: object) {
  const answer = marker(owner);
  const instant = new Date();
  // Two days, by name (ADR 0017, slice 3.5); no helper here takes "today" without saying whose.
  /** The household's day: every rule reads it (what is revealed, over, hidden by a live draw, inside a window, a link's end). */
  const houseDay = today(cfg.timezone, instant);
  /**
   * The viewer's own day, in their zone (`dayZoneOf`): only what they read of it, a celebration's next date, its days
   * until and whether it is still to come, the "New" of a notice; their own birthday comes on their own day. Never a rule.
   */
  const myDay = today(dayZoneOf(viewer, cfg.timezone), instant);
  // Read when the first answer is built, not when the view is made: a route may change things in between
  // (`view(req).wish(editWish(...))` makes the view first).
  const lazy = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };
  /** The ids of everyone the viewer sees (ADR 0018): themselves, whoever shares a circle with them, whom they keep; all, for an admin. */
  const seenIds = lazy(() => seenBy(db, viewer));
  /** The household as the viewer sees it: only the people they see, in the household's order. */
  const people = lazy(() => new Map(household(db).filter((p) => seenIds().has(p.id)).map((p) => [p.id, p])));
  const seesPerson = (id: string | null): id is string => id !== null && seenIds().has(id);
  /**
   * What giving together's `canAdd` asks for every grown-up on every claim the viewer gives (gifts.ts `mayGiveWith`),
   * read once an answer (review of 5.4 g48, 4): whether one person sees another, and someone by id.
   */
  const giveWithReads = lazy(() => {
    const pairs = new Map<string, boolean>();
    const byId = new Map<string, Person | undefined>();
    return {
      sees: (a: Person, b: Person) => { const k = `${a.id} ${b.id}`; let v = pairs.get(k); if (v === undefined) pairs.set(k, v = personSees(db, a, b)); return v; },
      person: (id: string) => { if (!byId.has(id)) byId.set(id, getPerson(db, id)); return byId.get(id); },
    };
  });
  /** A person the viewer sees, or the 404 of someone not in the household: the same answer whether they exist or not. */
  const mustSee = (personId: string): Person => {
    const p = people().get(personId);
    if (!p) throw new Refused(404, 'no_such_person');
    return p;
  };
  /** The viewer's language (ADR 0015): the names Keepsake gives (a birthday's, "Someone") are written in it. */
  const lang = languageOf(viewer.language);
  /** A person's name as everyone reads it: the one they go by in Keepsake, else their own (slice 4.7), or "Someone". */
  const nameOf = (p: Pick<Person, 'name' | 'displayName'>) => personName(lang, goesBy(p));
  /**
   * What the viewer calls the people they named (slice 4.7): theirs alone, beside the name (`callName`) and in the
   * birthdays Keepsake names; never in anyone else's answer.
   */
  const callNames = lazy(() => callNamesOf(db, viewer.id));
  const called = (id: string): { callName?: string } => {
    const n = callNames().get(id);
    return n ? { callName: n } : {};
  };
  /**
   * The exchange rates kept (none with rates off), and what an amount is about in the viewer's currency: a wish's price
   * (slice 3.3a), a draw's budget (slice 3.3b).
   */
  const rates = lazy(() => loadRates(db, { rates: cfg.rates === true }));
  const readsIn = lazy(() => viewer.currency ?? currency(db));
  const about = (minor: number | null, from: string | null) => approxOf(rates(), minor, from, readsIn(), instant);
  const approx = (w: Wish) => about(w.priceMinor, w.priceCurrency);
  const ref = (id: string | null): api.PersonRef | null => {
    const p = id ? people().get(id) : undefined;
    return p ? { id: p.id, name: nameOf(p), ...called(p.id) } : null;
  };

  const birthdaysSet = lazy(() => birthdays(db));
  /**
   * Whether the viewer reads someone's birth year, and so the age they turn (slice 4.3, ADR 0018): the person and whoever
   * keeps them always; anyone else (the admins too) only while the person shows their age. Without it a birthday is
   * MM-DD and no celebration says what age they turn.
   */
  const readsAge = (p: Person) => p.showAge === 1 || keeps(db, viewer, p);
  /** The age someone turns on a day of their birthday `b`, to a viewer who reads their year; null to anyone else. */
  const ageOn = (b: Celebration, on: string) => {
    const p = b.birthdayOf ? people().get(b.birthdayOf) : undefined;
    return p && readsAge(p) ? turns(b, on) : null;
  };
  /**
   * Whether a celebration's own date may carry a birth year the viewer does not read: a birthday's first date is often
   * the birthdate itself (one set within a year of it, a baby's), or a year someone typed by hand before it became theirs
   * (review of 4.3). Two birthdays made one share a date, so each of them counts, and one whose person the viewer does
   * not see hides it too.
   */
  const hidesYear = (c: Celebration) => birthdaysIn(db, c).some((b) => {
    const p = people().get(b.birthdayOf!);
    return !p || !readsAge(p);
  });
  /**
   * The first date such a viewer reads: the last time its day came, on or before their own day (`lastTime`), which says
   * nothing of anyone's year, and keeps a first date's sense, the time it comes from then on: the web's
   * `isBirthdayToday` finds the birthday itself through it when it was celebrated earlier (second review of 4.3).
   */
  const firstDate = (c: Celebration) => (hidesYear(c) ? lastTime(dayOfYear(c), myDay) : c.date);
  const birthdayFor = (p: Person) => {
    const b = birthdaysSet().get(p.id);
    return !b ? null : readsAge(p) ? b : withoutYear(b);
  };
  const handsLinks = (p: Person) => cfg.mode === 'standalone' && (viewer.role === 'admin' || managesKid(db, viewer, p));
  /** The sign-in link waiting for someone, for admins and a kid's parents only: when it was made and until when it works, never the link. */
  const inviteOf = (p: Person): api.Person['invite'] => {
    const i = handsLinks(p) ? openInvite(db, p.id) : null;
    return i ? { createdAt: i.createdAt, expiresAt: i.expiresAt } : null;
  };
  /** The circles the viewer may read (ADR 0018, slice 4.1c): all for an admin, else the ones they are in. */
  const circlesSeen = lazy(() => circlesSeenBy(db, viewer));
  const circleIdsSeen = lazy(() => new Set(circlesSeen().map((c) => c.id)));
  /** Each person's circles, every circle in its order, read once for all the people an answer lists. */
  const circlesByPerson = lazy(() => {
    const all = allCircles(db);
    const m = new Map<string, Circle[]>();
    const of = new Map<string, Set<string>>();
    for (const r of db.select().from(t.circleMember).all()) of.set(r.personId, (of.get(r.personId) ?? new Set()).add(r.circleId));
    for (const [personId, ids] of of) m.set(personId, all.filter((c) => ids.has(c.id)));
    return m;
  });
  /** A circle as the viewer reads it: its people they see (all of it, as they are in it, unless an admin), never its parcel note. */
  const circle = (c: Circle): api.Circle => ({
    id: c.id, name: circleName(c, lang), kind: c.kind, autoJoin: c.autoJoin === 1, place: c.place,
    members: membersOf(db, c.id).filter((m) => seesPerson(m.personId)).map((m) => ({ personId: m.personId, steward: m.steward })),
    canChange: viewer.role === 'admin', canSetMembers: viewer.role === 'admin' || stewards(db, viewer, c.id),
  });
  const person = (p: Person): api.Person => ({
    id: p.id, name: nameOf(p), ...called(p.id), role: p.role,
    // Someone without an account (slice 4.5): their keepers are `managers`.
    kept: p.kept === 1,
    // Their circles the viewer may read, and where they live, from their home's place (slice 4.1c).
    circles: (circlesByPerson().get(p.id) ?? []).filter((c) => circleIdsSeen().has(c.id)).map((c) => c.id),
    livesIn: (circlesByPerson().get(p.id) ?? []).find((c) => c.kind === 'home')?.place ?? null,
    managers: isKeptOrKid(p) ? managersOf(db, p.id).filter(seesPerson) : [],
    signsIn: cfg.mode === 'standalone' ? hasPasskey(db, p.id) : null,
    invite: inviteOf(p),
    birthday: birthdayFor(p),
    setsBirthday: maySetBirthday(db, viewer, p),
    ownPhotos: mayAddPhotos(p),
    letsPhotos: managesKid(db, viewer, p),
    canInvite: handsLinks(p) && !hasPasskey(db, p.id),
    canRemove: viewer.role === 'admin' && viewer.id !== p.id && (cfg.mode === 'standalone' || keptHere(p)),
    // Their language, zone and currency (slice 0.2): to themselves, whoever keeps them and the admins; absent for anyone else.
    // Whether others read their age (slice 4.3) goes with them: whoever may change it (they, their keepers) reads it,
    // and the admins, as they read the rest.
    // So is the name they chose to go by (slice 4.7), null for none: whoever may change it reads whether there is one.
    ...(keeps(db, viewer, p) || viewer.role === 'admin' ? { language: settingsOf(p).language, timeZone: p.timeZone, currency: p.currency, showAge: p.showAge === 1, displayName: p.displayName } : {}),
    // When they last opened Keepsake (slice 1.12), never the day: to the admins only, for Family settings; absent for
    // anyone else.
    ...(viewer.role === 'admin' ? { opened: openedOf(p, instant) } : {}),
    // "The same person?" waits for an answer about them (slice 4.5): to themselves only, and only while it does, so the
    // birthday gate waits; absent otherwise.
    ...(viewer.id === p.id && p.joinCandidateOf && getPerson(db, p.joinCandidateOf)?.kept === 1 ? { joining: true as const } : {}),
  });

  /**
   * A co-celebrant on a celebration's page (ADR 0018): who they are and whether a kid (the page reads to them so), and
   * nothing else of them: no age, no sign-in, no photo setting, no parents (review of 4.1b, 6). Nothing in it is the
   * viewer's to change (`person` gives them none: they neither keep them nor, as no admin, see everyone).
   */
  const coPerson = (p: Person): api.Person => ({ ...person(p), managers: [], signsIn: null, ownPhotos: false, birthday: null, circles: [], livesIn: null });

  /**
   * Review H1: while a draw is drawn and not revealed, a gift by one of its people to another (made up to its day, on
   * any of their wishes) names no giver to anyone but the giver: "Sam claimed Robin's wish" would say "Sam drew Robin".
   * The counts stay, so nobody buys twice. This depends on who is in which draw, never on who drew whom.
   */
  const live = lazy(() => unrevealedDraws(db, houseDay));
  /**
   * Reset and not confirmed yet on the new device (Gate routes M1, re-attack R2): to the viewer, the draw is sealed, and
   * so is what they did for the people of their draws: their own claims, shares, ideas, questions and gifts given to
   * them read as anyone's. Whoever enrolled as them learns no pair from "mine".
   */
  const sealedFor = (personId: string) => viewer.drawsSealedAt !== null && personId !== viewer.id
    && live().some((d) => d.people.has(viewer.id) && d.people.has(personId));
  /** `key`: a person's id, or `g:<link id>` for a guest (gifts/gifts.ts giverKey). The same rule holds for ideas. */
  const unnamed = hidesGiver(db, viewer, houseDay, cfg.timezone, live);
  const giverRef = (w: Wish, giverId: string | null, at: string) => (unnamed(w.personId, giverId, at) ? null : ref(giverId));
  const guestNames = lazy(() => guestNamesOf(db));
  const guestRefs = lazy(() => new Map(guestRefsOf(db).map((g) => [g.id, { name: g.name, label: g.label }])));
  const guestRef = (w: Wish, guestId: string | null, at: string): api.GuestRef | null =>
    (!guestId || unnamed(w.personId, `g:${guestId}`, at) ? null : guestRefs().get(guestId) ?? null);
  /** Whether a claim by `key` on `personId`'s wish reads unnamed to anyone who does not give it (a live draw's rule). */
  const unnamedToOthers = hidesGiver(db, { id: '', drawsSealedAt: null }, houseDay, cfg.timezone, live);
  /**
   * Giving together (slice 5.4, ADR 0019) on the viewer's own claim: whether they give it with its giver (`coGiver`: they
   * may step off), who else gives it with them, whether they may add someone (its giver, on a listed wish, until its
   * person has it, while fewer than three do) and whom (`canAdd`, gifts.ts `mayGiveWith`: nobody the server would
   * refuse, review of 5.4, 6). Its givers read each other by name: they see each other (`mayGiveWith`) and give it
   * together. What adding someone names that nothing else would while a draw keeps it unnamed (review of 5.4, 2), so
   * the giver is told first: the giver to whom they add (`withTells`: "This tells {partner} you are giving to {name}."),
   * the co-givers a draw keeps unnamed to whom they add (`withShows`), and whom they add, a draw's person, to the
   * co-givers already on it (`canAdd[].tells`). Draw membership is anyone's to know (ADR 0004); who drew whom is never read.
   */
  const togetherOf = (w: Wish, c: Claim | undefined, g: Gifts, over: boolean): Pick<api.MyGift, 'coGiver' | 'with' | 'canAddWith' | 'withTells' | 'withShows' | 'canAdd' | 'alsoWith'> => {
    // Someone with a claim of their own who also gives another with its giver may step off that one (review of 5.4, 4).
    // the first other one they were added to, as gifts.ts `removeWith` steps off (review of 5.4 g48, 3)
    const also = sharedClaim(g.claims, g.with.filter((x) => x.claimId !== c?.id), viewer.id);
    const alsoWith = also ? ref(also.giverId) : null;
    if (!c) return { coGiver: false, with: [], canAddWith: false, withTells: false, withShows: [], canAdd: [], alsoWith };
    const ws = withOf(g, c.id);
    const giver = c.giverId === viewer.id;
    const others = [...(giver ? [] : [c.giverId]), ...ws.map((x) => x.personId)].filter((id) => id !== viewer.id);
    const canAddWith = giver && !over && w.state === 'listed' && w.removedAt === null && ws.length < MAX_WITH;
    const now = instant.toISOString();
    return {
      coGiver: !giver,
      with: others.map(ref).filter((r): r is api.PersonRef => r !== null),
      canAddWith,
      withTells: giver && unnamedToOthers(w.personId, viewer.id, c.createdAt),
      withShows: giver ? ws.filter((x) => unnamedToOthers(w.personId, x.personId, x.addedAt)).map((x) => ref(x.personId)).filter((r): r is api.PersonRef => r !== null) : [],
      // ids only (the household's people name them): it is on every gift of theirs, and names nobody new
      canAdd: canAddWith ? [...people().values()].filter((p) => !ws.some((x) => x.personId === p.id) && mayGiveWith(db, viewer, w, p, ws, giveWithReads()))
        .map((p) => ({ id: p.id, tells: ws.length > 0 && unnamedToOthers(w.personId, p.id, now) })) : [],
      alsoWith,
    };
  };
  /** Whether the viewer keeps the wish's person (a kid's parent, a kept person's keeper): they may say a parcel arrived. */
  const keepsWish = (w: Wish) => { const p = people().get(w.personId); return p !== undefined && keepsFor(db, viewer, p); };
  /** What the viewer may see of a wish's gifts: everything for a giver (others' shares as names only), else nothing. */
  const gift = (w: Wish, g: Gifts): api.Gift => {
    const me = sealedFor(w.personId) ? null : viewer.id;
    // A claim whose giver is unnamed to the viewer tells nothing more of them either (review of 5.3): no "how", no
    // arrival, and its parcel is given as a brought gift is, so "Someone posted this" or a wish still listed does not say
    // that the one far away drew its person. Its own givers read it as ever (`mine`, and their own list): from slice 5.4
    // its co-givers too, whom its giver showed it on purpose (gifts.ts `hidesClaim`).
    const hidden = (c: Claim) => hidesClaim(unnamed, w.personId, c, g.with, me);
    const waits = (c: Claim) => awaitsArrival(c) && !hidden(c);
    const byTime = <T extends { createdAt: string; id: string }>(xs: T[]) => [...xs].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const claimed = g.claims.reduce((n, c) => n + c.quantity, 0);
    // One's own claim, else the one given with its giver (slice 5.4), which one acts on as they do.
    // given with more than one giver, the one they were added to first, as gifts.ts `claimOf` acts on (review of 5.4 g48, 3)
    const myClaim = me ? g.claims.find((c) => c.giverId === me) ?? sharedClaim(g.claims, g.with, me) : undefined;
    /**
     * A claim's co-givers the viewer reads by name (slice 5.4): every one to its own givers; to anyone else those they see
     * and no draw keeps unnamed to them.
     */
    const withRefs = (c: Claim) => withShown(unnamed, w.personId, c, g.with, me).filter((x) => onClaim(c, g.with, me) || seesPerson(x.personId))
      .map((x) => ref(x.personId)).filter((r): r is api.PersonRef => r !== null);
    // a co-giver's own name on it is on their row (slice 5.4)
    const myWith = myClaim && me ? g.with.find((x) => x.claimId === myClaim.id && x.personId === me && myClaim.giverId !== me) : undefined;
    const myShare = me ? g.shares.find((x) => x.giverId === me) : undefined;
    const mine = g.group ? (myShare ? { state: g.group.state, named: myShare.named === 1, dated: g.group } : null)
      : myClaim ? { state: myClaim.state, named: (myWith ?? myClaim).named === 1, dated: myClaim } : null;
    return {
      claimed,
      // None left on a wish taken off the list that its giver still sees (`asBefore`): it takes no new claim
      // (gifts.ts `listed`), so no list counts it free (review of 5.2, 2); its givers are told it left (claim_lost).
      left: g.group || w.removedAt !== null ? 0 : Math.max(0, w.quantity - claimed),
      given: fullyGiven(w, g, waits),
      claims: byTime(g.claims).map((c) => ({
        giver: hidden(c) ? null : ref(c.giverId), guest: guestRef(w, c.guestId, c.createdAt), imported: c.imported === 1, quantity: c.quantity, state: c.state, mine: onClaim(c, g.with, me),
        // the one `mine` describes and the routes act on, so the page shows and acts on the same (review of 5.4 g48b, 1)
        acting: !g.group && c === myClaim,
        with: withRefs(c),
        ...(hidden(c) ? { how: null, arrived: false } : { how: c.how, arrived: c.arrivedAt !== null }),
      })),
      group: g.group ? {
        organizer: giverRef(w, g.group.organizerId, g.group.createdAt), targetMinor: g.group.targetMinor, currency: g.group.currency, state: g.group.state,
        // Enough or not, never the total: with two sharers the total less your own is the other's (Gate surprise L3).
        enough: g.shares.reduce((n, x) => n + x.amountMinor, 0) >= g.group.targetMinor,
        // Only the givers the viewer sees (slice 4.1b), and a share of someone who left (no giver) as before: anyone
        // else's share is in `enough`, so nobody gives twice, but neither listed nor counted here.
        givers: byTime(g.shares).filter((x) => x.giverId === null || seesPerson(x.giverId))
          .map((x) => ({ giver: giverRef(w, x.giverId, x.createdAt), mine: me !== null && x.giverId === me })),
        myShareMinor: myShare?.amountMinor ?? null,
        // About what one's own share is in one's own currency (slice 3.3c), as a price's: absent, not null, without it.
        ...shareApprox(myShare ? about(myShare.amountMinor, g.group.currency) : null),
        canManage: me !== null && managesGroup(db, viewer, g.group),
      } : null,
      mine: mine ? (() => {
        // The day as this viewer knows it: a shared birthday's other person may give here, and have it kept from them.
        const occ = occasionOf(w, mine.dated.givenOn ? countsFrom({ ...mine.dated, givenOn: mine.dated.givenOn }) : houseDay, shownCalendar());
        const kept = occ.celebrationId !== null && calendar().byId.get(occ.celebrationId)?.movedTo !== shownCalendar().byId.get(occ.celebrationId)?.movedTo;
        // Given: the reveal never moves earlier than the occasion kept when it was given.
        if (!kept && mine.dated.occasionOn && (!occ.date || mine.dated.occasionOn > occ.date)) occ.date = mine.dated.occasionOn;
        const c = myClaim && !g.group ? myClaim : undefined;
        const over = isOver(w, mine.dated, calendar(), houseDay);
        return {
          state: mine.state, named: mine.named, over, celebrationId: occ.celebrationId, forDate: occ.date,
          ...myClaimFields(w, c, calendar(), houseDay, cfg.timezone),
          ...togetherOf(w, c, g, over),
        };
      })() : null,
      // "Share the cost with others" on the list itself (slice 3.3c, ADR 0016): a wish `startGroup` would take (listed,
      // nobody claimed it, no group gift yet) at a price worth sharing for this viewer, read in their currency where a
      // rate is kept. Built here, for a giver only, from what the answer already shows them.
      shareOffered: w.state === 'listed' && w.removedAt === null && !g.group && g.claims.length === 0
        && worthSharing(rates(), w.priceMinor, w.priceCurrency, readsIn(), instant),
      // "It arrived" for a keeper of its person (a kid's parent, slice 5.3): something posted to them waits to arrive.
      // Not for a parcel whose giver is unnamed to them (`markArrived` leaves it to its giver too).
      canSayArrived: g.claims.some((c) => parcelWaits(c) && !hidden(c)) && keepsWish(w),
    };
  };
  type Seen = { w: Wish; gift?: api.Gift };
  const calendar = lazy(() => calendarOf(db));
  const shownCalendar = lazy(() => calendarOf(db, (c) => asSeenBy(db, c, viewer.id)));
  // What the household has received: the same work whatever is hidden from this viewer (gifts/gifts.ts `revealed`).
  const received = lazy(() => revealed(db, houseDay, cfg.timezone).received);
  /**
   * The first step of every list: only what the viewer may see, as they see it (a removed wish its giver still sees, as
   * it read before: `asBefore`; never to a sealed viewer, whose own gifts read as anyone's), and gifts read only for the
   * wishes of a giver's.
   */
  /**
   * `canSee` for this viewer, today: the co-celebrant grant reaches a wish its celebration's page lists (and so that
   * wish's own answer, its picture and a claim on it), never a list of its person's (`mustSee` keeps their pages shut).
   */
  const mayRead = (w: Wish) => canSee(db, viewer, w, { seen: seenIds(), today: houseDay }) || hadOffList(w);
  /**
   * An off-list gift (slice 5.5) its person has: theirs and their keepers' to read among what they received, as any
   * gift (`thanksFor`). Never before (`canSee`): until the day no answer of the person's or a kid's can hold it, and
   * once received it is gone from their lists as every received wish is (`present`).
   */
  const hadOffList = (w: Wish) => w.state === 'offlist' && received().has(w.id) && (w.personId === viewer.id || keepsWish(w));
  const sees = (w: Wish) => mayRead(w) && !(w.state === 'removed' && sealedFor(w.personId));
  const seen = (rows: Wish[]): Seen[] => {
    const shown = rows.filter((w) => sees(w)).map(asBefore);
    const gifts = giftsOf(db, shown.filter((w) => seesGifts(viewer, w)).map((w) => w.id));
    return shown.map((w) => (seesGifts(viewer, w) ? { w, gift: gift(w, gifts.get(w.id) ?? NO_GIFTS) } : { w }));
  };
  /** "Given once, gone everywhere": for a giver once it is all given; for its person and kids once received. */
  const present = (xs: Seen[]) => xs.filter((x) => (x.gift ? !x.gift.given : !received().has(x.w.id)));
  const byPosition = (a: Seen, b: Seen) => a.w.position - b.w.position || a.w.createdAt.localeCompare(b.w.createdAt);
  const onList = (xs: Seen[], f: ListFor) => xs.filter(({ w }) => w.state !== 'suggested'
    && (f === null || (f === 'any' ? w.celebrationId === null : w.celebrationId === null || w.celebrationId === f.celebration)));

  /**
   * A suggestion someone made for the kid reading it (slice 4.6d, ADR 0018): the kid decides on the thing, not on who
   * suggested it or what it costs, so they read its name and picture (and its list and how many) only. Never who
   * suggested it, its price (nor its link, whose page shows one, nor what it is about in their currency), its note, or
   * "most wanted", the suggester's word; nor when it last changed (`updatedAt` reads as `createdAt`), which would tell
   * them the suggester changed something they do not read. The kid cannot change a suggestion (`canEdit`), so no form
   * of theirs sends the blanks back. Once the kid says yes it waits for a parent as a wish of theirs, which they may
   * change, and reads whole but for who suggested it (`suggestedToMe`).
   */
  const kidsSuggestion = (w: Wish) => viewer.role === 'kid' && w.state === 'suggested' && w.personId === viewer.id && w.addedBy !== viewer.id;
  /**
   * Never who suggested it (slice 4.6d reviews), in any state, for good: a wish for the kid reading it that was added as
   * a suggestion (`wasSuggestion`, stored by `addWish`) does not name its adder to the kid after their yes either,
   * waiting or listed, even once the suggester keeps the kid (made their parent, or an admin who keeps a kid with no
   * parent). Nor does one whose adder does not keep the kid today: a suggestion said yes to before `decided_at` existed
   * reads as a keeper's in the database (migration 0028). A wish a parent added still names them; `addedBy` is no form
   * field, so nothing the kid saves depends on it.
   */
  const myKeepers = lazy(() => new Set(viewer.role === 'kid' ? keepersOf(db, viewer) : []));
  const suggestedToMe = (w: Wish) => viewer.role === 'kid' && w.personId === viewer.id && w.addedBy !== null && w.addedBy !== viewer.id
    && (w.wasSuggestion === 1 || !myKeepers().has(w.addedBy));
  /**
   * An off-list gift (slice 5.5) names its adder to its adder alone, and not to them either while their draws are sealed
   * (their own gifts read as anyone's): its giver is in `gift.claims`, named as a live draw allows, and its person learns
   * who gave it only if they put their name on it (`thanksFor`), as for any gift.
   */
  const ownOffList = (w: Wish) => w.state === 'offlist' && w.addedBy === viewer.id && !sealedFor(w.personId);
  const wishOf = (w: Wish): api.Wish => {
    const whole: api.Wish = {
      id: w.id, personId: w.personId, celebrationId: w.celebrationId, name: w.name, link: w.link, priceMinor: w.priceMinor, priceCurrency: w.priceCurrency,
      quantity: w.quantity, note: w.note, mostWanted: w.mostWanted === 1, picture: w.pictureId, state: shownState(w),
      addedBy: w.state === 'offlist' ? (ownOffList(w) ? ref(w.addedBy) : null)
        : w.addedBy && w.addedBy !== w.personId && !suggestedToMe(w) ? ref(w.addedBy) : null,
      createdAt: w.createdAt, updatedAt: w.updatedAt,
      canEdit: w.state === 'offlist' ? ownOffList(w) && canEdit(db, viewer, w) && !received().has(w.id) : canEdit(db, viewer, w), canApprove: canApprove(db, viewer, w),
      // "I'll get it myself if it's a yes" (slice 5.1c, ADR 0019): its suggester's own, absent for everyone else (the
      // list's person, their keepers, other givers), so their answers are the same whether or not it is held. Only
      // while it still waits for a yes, and never to a kid, who makes no claims: a hold left anywhere else is no promise.
      ...(w.holdFor !== null && w.holdFor === viewer.id && w.personId !== viewer.id && viewer.role !== 'kid'
        && (w.state === 'suggested' || w.state === 'awaiting_parent') ? { holdForMe: true } : {}),
    };
    // The same fields in the same order, emptied: a kid's answer has the shape anyone's has.
    return kidsSuggestion(w) ? { ...whole, link: null, priceMinor: null, priceCurrency: null, note: null, mostWanted: false, addedBy: null, updatedAt: w.createdAt } : whole;
  };
  /** A wish with, after its gifts, about what its price is in the viewer's currency (slice 3.3a); absent, not null, without one. */
  const wish = ({ w, gift: g }: Seen): api.Wish => {
    const a = kidsSuggestion(w) ? null : approx(w);
    return { ...wishOf(w), ...(g ? { gift: g } : {}), ...(a ? { approx: a } : {}) };
  };
  const wishes = (rows: Wish[]) => seen(rows).sort(byPosition).map(wish);
  const listOf = (personId: string, f: ListFor) => onList(present(seen(wishesOf(db, [personId]))), f).sort(byPosition).map(wish);

  const celebrationPeople = lazy(() => peopleByCelebration(db));
  /** Who is celebrated on each celebration (slice 6.1): only they have a list for it. */
  const celebratedPeople = lazy(() => celebratedByCelebration(db));
  /** Whether the viewer sees a celebration (slice 4.1b): the one rule data.ts's writes ask too (celebrations/seen.ts). */
  const seesCelebration = (c: Celebration): boolean => seesCelebrationRule(db, viewer, c, { seen: seenIds(), people: celebrationPeople().get(c.id) ?? [] });
  /** A celebration the viewer sees, or the 404 of a missing one (whether it exists or not). */
  const mustSeeCelebration = (id: string): Celebration => {
    const c = getCelebration(db, id);
    if (!c || !seesCelebration(c)) throw new Refused(404, 'no_such_celebration');
    return c;
  };
  /** `for` a celebration the viewer does not see is refused as one that does not exist (data.ts `listFor`). */
  const checkFor = (f: ListFor) => {
    const c = f && f !== 'any' ? getCelebration(db, f.celebration) : undefined;
    if (f && f !== 'any' && (!c || !seesCelebration(c))) throw new Refused(400, 'for_celebration_or_any');
  };
  /**
   * The co-celebrant grant (ADR 0018): the people of a celebration the viewer does not see but shares it with, inside
   * its window, by id. Only its page lists them, and only its own listed wishes of theirs.
   */
  const coSeen = (c: Celebration): Map<string, Person> => {
    const its = (celebrationPeople().get(c.id) ?? []).filter((id) => !seesPerson(id));
    return new Map(its.flatMap((id) => {
      const p = coCelebrant(db, viewer, id, c, houseDay) ? getPerson(db, id) : undefined;
      return p ? [[id, p] as const] : [];
    }));
  };
  /** A participant of a draw the viewer counts: a guest, or a person they see. */
  const counted = (p: Participant) => p.kind !== 'person' || seesPerson(p.personId);

  // Draws (ADR 0004): what anyone may know of a draw is who is in it, its settings, and how many have opened theirs.
  // Only `draw()` opens a sealed row: the viewer's own, once they opened it; every row only after the reveal.
  const draws = lazy(() => latestDraws(db));
  const drawPeople = lazy(() => {
    const m = new Map<string, Participant[]>();
    for (const p of participantsOf(db, [...draws().values()].map((d) => d.id))) m.set(p.drawId, [...(m.get(p.drawId) ?? []), p]);
    return m;
  });
  const isMine = (p: Participant) => p.kind === 'person' && p.personId === viewer.id;
  const drawSummary = (c: Celebration): api.DrawSummary | null => {
    const d = draws().get(c.id);
    if (!d) return null;
    const ps = (drawPeople().get(d.id) ?? []).filter(counted);
    const mine = ps.find(isMine);
    return {
      year: d.year, on: drawDay(c, d), drawn: d.drawnAt !== null, opened: ps.filter((p) => p.openedAt).length, total: ps.length,
      mine: !mine ? 'out' : mine.openedAt ? 'opened' : opensNow(d, instant) ? 'ready' : 'waiting',
    };
  };
  const byName = (a: api.PersonRef | null, b: api.PersonRef | null) => (a?.name ?? '').localeCompare(b?.name ?? '') || (a?.id ?? '').localeCompare(b?.id ?? '');
  const ring = lazy(() => keyring(cfg));
  const waiting = () => seen(allWaiting(db)).filter(({ w }) => canApprove(db, viewer, w));
  /** A day asked about or chosen, for a viewer it is not kept from (plansFor); the days and answers while it is asked, to whoever is asked or picks. */
  const dayPlan = (c: Celebration, p: DayPlan): api.DayPlan => {
    // Only the people the viewer sees are counted or named (slice 4.1b); the viewer is one of them.
    const asked = daysAskedOf(db, c, p).filter(seesPerson);
    const canManage = managesPlan(viewer, c, p);
    const sees = p.open === 1 && (canManage || asked.includes(viewer.id));
    const of = (answers: ReturnType<typeof answersOf>, a: string) => answers.filter((x) => x.answer === a && asked.includes(x.personId)).map((x) => x.personId);
    return {
      id: p.id, hidden: p.hidden === 1, kids: p.kids === 1, open: p.open === 1, askedBy: ref(p.askedBy), canManage,
      chosen: p.date ? { date: p.date, from: p.fromTime, to: p.toTime } : null,
      options: sees ? optionsOf(db, p.id).map((o) => {
        const xs = answersOf(db, o.id);
        return { id: o.id, date: o.date, from: o.fromTime, to: o.toTime, yes: of(xs, 'yes'), maybe: of(xs, 'maybe'), no: of(xs, 'no') };
      }) : [],
      asked: sees ? asked : [], waiting: sees ? waitingOn(db, c, p).filter(seesPerson) : [], reminded: p.remindedOn === houseDay,
      answersFor: sees ? asked.filter((id) => id === viewer.id || keepsFor(db, viewer, people().get(id)!)) : [],
    };
  };
  /** Another birthday on the same day, as one that could be celebrated together: whose each is, and who asked. */
  const together = (s: SameDay): api.SameDay => ({
    mine: s.mine.id, id: s.other.id, name: celebrationName(s.other), date: occurrence(asSeenBy(db, s.mine, viewer.id), myDay).on, ask: s.ask, both: s.both,
    ours: birthdaysIn(db, s.mine).map((b) => b.birthdayOf!).filter(seesPerson), theirs: birthdaysIn(db, s.other).map((b) => b.birthdayOf!),
  });
  /** Another birthday to celebrate together, only when the viewer sees whose each of it is (slice 4.1b). */
  const seenTogether = (s: SameDay) => birthdaysIn(db, s.other).every((b) => seesPerson(b.birthdayOf));
  /**
   * A celebration's name as the viewer reads it: a birthday Keepsake names (ADR 0015) names only the people the viewer
   * sees (two birthdays made one before circles parted them).
   */
  const celebrationName = (c: Celebration): string => namingOf(c).name;
  const namingOf = (c: Celebration): { name: string; autoName: boolean } => {
    const n = naming(db, c, lang);
    if (!n.autoName) return n;
    const ids = birthdaysIn(db, c).map((b) => b.birthdayOf!);
    const shown = ids.filter(seesPerson);
    // Never a name the viewer does not see: a birthday they see has someone of it they see (`seesCelebration`). Each
    // by what the viewer calls them, when they named them (slice 4.7: "Papa's birthday", to them alone).
    if (shown.length === ids.length && !shown.some((id) => callNames().has(id))) return n;
    return { name: birthdayName(lang, shown.map((id) => callNames().get(id) ?? goesBy(people().get(id)!))), autoName: true };
  };
  /** The festival a yearly celebration's host was asked to let it follow (slice 6.2b), while that still stands. */
  const festivalOffer = (c: Celebration): string | null => (c.festivalOffer === 'asked' ? looksLikeFestival(c, houseDay) : null);
  /**
   * A celebration as the viewer sees it: its people, plans, birthdays and draw counted after leaving out whom they do
   * not see (slice 4.1b). `co`: on its page, its co-celebrants too (`coSeen`), with no age.
   */
  const celebration = (c: Celebration, approvals = waiting(), co: ReadonlyMap<string, Person> = new Map()): api.Celebration => {
    // The next time it comes and how far off, on the viewer's own day (ADR 0017); its plans are that time's.
    const shown = asSeenBy(db, c, viewer.id);
    const { on, day: next } = occurrence(shown, myDay);
    const days = daysBetween(myDay, next);
    const plans = plansFor(db, viewer, c, myDay);
    const chosen = plans.find((p) => p.date === next);
    // Planning writes the household's time it comes (days.ts `plan`): offered only while that is the one shown, so a
    // viewer whose day is already past it, or not yet at it, is never asked about another year's; and a one-off whose
    // day has gone on the household's day is refused there, so it is not offered to a viewer whose own day it still is.
    const house = occurrence(shown, houseDay);
    const plansThisTime = house.on === on && !(c.recurrence !== 'yearly' && house.on < houseDay);
    return {
      ownDate: chosen && c.recurrence === 'none' ? chosen.was : on, time: chosen?.fromTime && chosen.toTime ? { from: chosen.fromTime, to: chosen.toTime } : null,
      canPlan: mayPlan(db, viewer, c) && days >= 0 && plansThisTime, plans: plans.map((p) => dayPlan(c, p)),
      id: c.id, ...namingOf(c), date: firstDate(c), nextDate: next, houseDate: house.day, daysUntil: days, upcoming: days >= 0, place: c.place, timeZone: c.timeZone,
      // on the household's day, as the refusals (`movable_date_needed`) and the morning's ask decide it, so that what the
      // form sends for it agrees with the server; a viewer whose own day is ahead may see it past a day before it is asked for
      poster: c.poster, recurrence: c.recurrence, dateNeeded: dateNeeded(shown, houseDay),
      // its festival, and where its own day the next time comes from (slice 6.2b): none while that is not given
      festival: c.recurrence === 'movable' ? c.festival : null,
      dateSource: dateNeeded(shown, houseDay) ? null : sourceIn(shown, Number(on.slice(0, 4))),
      // whose public calendar gave it (slice 6.2c): "{date}, from the public calendar for {country}"
      dateCountry: dateNeeded(shown, houseDay) ? null : calendarIn(shown, Number(on.slice(0, 4)))?.country ?? null,
      // the offer to let a yearly one's date move, to whoever may answer it, while it stands
      festivalOffer: canChange(viewer, c) ? festivalOffer(c) : null,
      // the age, and a first date that may be the birthdate (`hidesYear`), only to whoever reads that person's year
      // (`readsAge`, slice 4.3)
      birthdays: birthdaysIn(db, c).filter((b) => seesPerson(b.birthdayOf)).map((b) => ({ personId: b.birthdayOf!, turns: ageOn(b, on) })),
      sameDay: sameDay(db, viewer, c).filter(seenTogether).map(together), canSplit: maySplit(db, viewer, c), host: ref(c.hostId),
      people: (celebrationPeople().get(c.id) ?? []).filter((id) => seesPerson(id) || co.has(id)),
      celebrated: (celebratedPeople().get(c.id) ?? []).filter((id) => seesPerson(id) || co.has(id)),
      toApprove: approvals.filter(({ w }) => w.celebrationId === c.id).length,
      canEdit: canChange(viewer, c),
      draw: drawSummary(c),
    };
  };
  const celebrationNames = lazy(() => new Map(allCelebrations(db).filter(seesCelebration).map((c) => [c.id, celebrationName(c)])));
  /**
   * Declined wishes as "Said no" lists them (slice 5.1a), for whoever may bring them back (wishes.ts `declinedFor`):
   * never as a wish, so no answer carries the state 'declined'; never who suggested it (a kid who said no alone must not
   * learn it, ADR 0018), nor the word said with the no, but to whoever said it (slice 5.1b: they may change it).
   */
  const saidNoOf = (rows: Wish[]): api.DeclinedWish[] => rows.map((w) => ({
    id: w.id, name: w.name, person: ref(w.personId)!, celebration: celebrationRef(w.celebrationId),
    suggestion: w.declinedFrom === 'suggested', declinedBy: ref(w.decidedBy), declinedOn: dayOfInstant(cfg.timezone, w.decidedAt ?? w.updatedAt),
    word: w.decidedBy === viewer.id ? w.declineWord : null,
  }));
  const celebrationRef = (id: string | null): api.CelebrationRef | null => {
    const name = id ? celebrationNames().get(id) : undefined;
    return id && name ? { id, name } : null;
  };
  const celebrationsOf = (personId: string | null, approvals = waiting()) => {
    return allCelebrations(db).filter(seesCelebration).map((c) => celebration(c, approvals))
      .filter((c) => personId === null || c.people.includes(personId));
  };
  const upcoming = (cs: api.Celebration[]) => cs.filter((c) => c.upcoming).sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.name.localeCompare(b.name));

  // What a giver reads of a list (slice 5.2, MD7): "2 of 3 free" on a Family block, a celebration's lists and home's
  // "Coming up". Counted from the wishes the answer itself shows (ADR 0003: what the viewer may not see is gone before
  // anything is counted), so a count says nothing a list does not.
  /**
   * A list's counts: its listed wishes, those with some left to give and no group gift, those the viewer gives (their
   * claim or share; none to a sealed viewer, whose own gifts read as anyone's). None for its own person, a kid, or an
   * account still asked whether it is that person (`seesGifts`): their wishes carry no gifts to count.
   */
  const countsOf = (personId: string, ws: () => api.Wish[]): api.GiftCounts | null => {
    if (!seesGifts(viewer, { personId })) return null;
    const listed = ws().filter((w) => w.state === 'listed' && w.gift);
    return { total: listed.length, free: listed.filter((w) => w.gift!.left > 0).length, mine: listed.filter((w) => w.gift!.mine !== null).length };
  };
  /**
   * A person's list as their page shows it with `for` chosen: a wish their keeper reads under "Removed by" (slice 1.13)
   * is there only, so it is on the page once. The Family tab counts this list, so a block and the page it opens agree.
   */
  const pageWishes = (p: Person, f: ListFor, removed: readonly Wish[] = removedFor(db, viewer, p.id)) => {
    const aside = new Set(removed.map((w) => w.id));
    return listOf(p.id, f).filter((w) => !aside.has(w.id));
  };
  /**
   * A celebration's lists as its page shows them: its celebrated people (slice 6.1: whoever joins in has no list for it)
   * the viewer sees and its co-celebrants (`coSeen`), by name.
   */
  const listsOn = (c: Celebration, co: ReadonlyMap<string, Person>): api.PersonList[] => (celebratedPeople().get(c.id) ?? [])
    .flatMap((pid) => { const p = people().get(pid) ?? co.get(pid); return p ? [p] : []; })
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
    .map((p) => {
      const ws = co.has(p.id) ? listOf(p.id, { celebration: c.id }).filter((w) => w.celebrationId === c.id) : listOf(p.id, { celebration: c.id });
      return { person: co.has(p.id) ? coPerson(p) : person(p), wishes: ws, counts: countsOf(p.id, () => ws) };
    });
  /** Counts added up (home's "Coming up"); null when none is there to add (a kid, a list of one's own only). */
  const sum = (cs: (api.GiftCounts | null)[]): api.GiftCounts | null => cs.reduce<api.GiftCounts | null>((a, x) => (!x ? a
    : { total: (a?.total ?? 0) + x.total, free: (a?.free ?? 0) + x.free, mine: (a?.mine ?? 0) + x.mine }), null);
  /**
   * Home's "Coming up" (slice 5.2): the next three celebrations of others within COMING_DAYS of the viewer's day, each
   * with its lists' counts as its page has them (`listsOn`, co-celebrants' too), the viewer's own left out.
   */
  const comingUpOf = (all: api.Celebration[]): api.ComingUp[] => upcoming(all).filter((c) => c.daysUntil <= COMING_DAYS && othersDay(c)).slice(0, 3)
    .map((c) => {
      const row = mustSeeCelebration(c.id);
      return { celebration: c, counts: viewer.role === 'kid' ? null : sum(listsOn(row, coSeen(row)).map((l) => l.counts)) };
    });
  /**
   * Someone's own day on it: their birthday (a shared one too), or a celebration where they alone are celebrated (slice
   * 6.1; the web's `isOwnDayOf`).
   */
  const ownDayOf = (c: api.Celebration, personId: string) => c.birthdays.some((b) => b.personId === personId) || (c.celebrated.length === 1 && c.celebrated[0] === personId);
  /** Whether a celebration is someone else's: one whose only birthday, or only celebrated person, is the viewer's is not. */
  const othersDay = (c: api.Celebration) => (c.birthdays.length ? c.birthdays.some((b) => b.personId !== viewer.id) : c.celebrated.some((id) => id !== viewer.id));

  // Questions (ADR 0008): what the viewer may see, the asker never (only `mine`, about the viewer themselves) but a named
  // question's, to those who answer for its person (ADR 0019).
  // A removed wish names itself to a sealed viewer no more than a list shows it (`seen`, `seeOne`): own gifts read as anyone's.
  const wishName = (id: string) => {
    const w = getWish(db, id);
    return w && mayRead(w) && !(w.state === 'removed' && sealedFor(w.personId)) ? w.name : null;
  };
  // A named question's asker is read by those who answer for its person (slice 5.6), by the name they see them by; the
  // answer is changed by them or an admin, never while a draw seals its person from the viewer.
  const asked = (q: Question) => askedOf(q, !sealedFor(q.personId) && isAsker(q, { personId: viewer.id }), instant, cfg.timezone, wishName, {
    from: readsAsker(db, viewer, q) ? ref(q.askerId) : null,
    mayEdit: !sealedFor(q.personId) && mayEditAnswer(db, viewer, q),
    choosesTo: choosesAnswerTo(db, viewer, q),
  });
  const seesQ = (q: Question) => seesQuestion(db, viewer, q, instant, { asAsker: !sealedFor(q.personId) });
  const questionsOf = (personId: string) => questionsFor(db, [personId]).filter(seesQ).sort(byMorning).map(asked);
  // Ideas: only for a viewer who `seesIdeas`; for anyone else none is read. Named as gifts are (review H1).
  // Only the day, newest first, then by (random) id: no idea tells the moment it was written (review L4).
  const ideasOf = (personId: string): api.Idea[] => ideasFor(db, [personId])
    .map((i) => ({ i, on: dayOfInstant(cfg.timezone, i.createdAt) }))
    .sort((a, b) => b.on.localeCompare(a.on) || a.i.id.localeCompare(b.i.id))
    .map(({ i, on }) => ({ id: i.id, text: i.text, by: unnamed(personId, i.authorId, i.createdAt) ? null : ref(i.authorId), mine: i.authorId === viewer.id && !sealedFor(personId), on }));
  /**
   * A kid's "I'm making or buying something" notes on `p`'s page (slice 4.6c, kids/kid-gifts.ts `kidGiftsOn`): the kid's
   * own, and on the kid's page to their parents; only those naming someone the viewer sees and is not sealed from, so a
   * note never names a person to someone outside their circles. Only the day, newest first, as an idea.
   */
  const kidGiftsOf = (p: Person): api.KidGift[] => kidGiftsOn(db, viewer, p)
    .filter((g) => seesPerson(g.forId) && !sealedFor(g.forId))
    .map((g) => ({ g, on: dayOfInstant(cfg.timezone, g.createdAt) }))
    .sort((a, b) => b.on.localeCompare(a.on) || a.g.id.localeCompare(b.g.id))
    .map(({ g, on }) => ({ id: g.id, text: g.text, for: ref(g.forId)!, on, mine: g.kidId === viewer.id }));
  /**
   * Until when a link made or kept now for choosing a gift works: the caller may share this person's wishes. Only the
   * celebrations the caller sees are named or listed (ADR 0018): one they do not see, such as a birthday of someone in
   * another circle that has this person among its people, is left out. `day` is the link's real end, whichever celebration
   * it is a week after (open for 4.1c, ADR 0018).
   */
  const shareUntil = (personId: string): api.ShareUntil => {
    const { day, celebration: c, soon } = shareEnds(db, personId, houseDay);
    return {
      day, celebration: c && seesCelebration(c) ? celebrationName(c) : null,
      soon: soon.filter((x) => seesCelebration(x.c)).map((x) => ({ name: celebrationName(x.c), day: x.on })),
    };
  };
  const link = (l: GuestLink): api.GuestLink => ({
    id: l.id, kind: l.kind, label: l.label, guestName: l.guestName,
    person: l.personId ? ref(l.personId) : null, celebration: celebrationRef(l.celebrationId),
    lastDay: lastDayOf(db, l), createdAt: l.createdAt, openedAt: l.openedAt, revokedAt: l.revokedAt,
    secondOpenedAt: l.secondAt, reissuedAt: l.reissuedAt, reissueCount: l.reissueCount,
    endsAt: l.endsAt, maxOpens: l.maxOpens, opensUsed: l.opensUsed, ended: endedBy(l, instant), askedOn: l.askedOn,
    // A stopped link is never kept longer, so it is not worked out for one.
    until: l.kind === 'share' && l.personId && !l.revokedAt ? shareUntil(l.personId) : null,
    // Its manager gives to the person, so sees what is taken anyway; how many is this guest's.
    holds: l.personId && sealedFor(l.personId) ? 0 : takenBy(db, l.id),
    // Its maker and who stopped it (slice 1.5): the caller manages the link, so may know who else does.
    madeBy: ref(l.createdBy), revokedBy: ref(revokedBy(db, l)),
    // How its page reads (slice 2.5): the language it opens in and the currency its prices are read in.
    language: linkLanguage(l), currency: l.currency,
  });
  const mustLink = (id: string) => {
    const l = getLink(db, id);
    if (!l || l.revokedAt || !managesLink(db, viewer, l)) throw new Refused(404, 'no_such_link');
    return l;
  };

  // Thank-yous (ADR 0010): the viewer's received gifts (and a kid's, for their parents), with the thank-you written for
  // each, if any; and the thank-yous for gifts the viewer gave. The writer never learns who the givers are.
  // A wish a kid removed (slice 1.13) whose gift its person already had keeps that gift's thank-you, for the kid, their
  // parents and its givers alike: shown as it read before (`asBefore`, never with the state 'removed', never to be
  // changed), so removing the rest of a wish hides nothing already received. Only such a wish is in `over` (gifts.ts
  // computeRevealed), and these lists hold only the viewer's own entries of it.
  const hadIt = asBefore;
  /**
   * One wish, as `seeWish` gives it; and a removed wish whose gift its person already had, to whoever its thank-you
   * shows to (its person, a kid's parents: thanksFor; its givers: gaveBy, thankedBy), so the routes behind those
   * entries (the picture, a giver's name on it) answer as the entries do. A sealed viewer gets the 404 of a missing wish
   * for any removed one, as for a list.
   */
  const seeOne = (id: string): Wish => {
    const row = getWish(db, id);
    if (row?.state === 'removed') {
      if (sealedFor(row.personId)) throw new Refused(404, 'no_such_wish');
      const owner = people().get(row.personId);
      const reader = row.personId === viewer.id || (owner !== undefined && keepsFor(db, viewer, owner)) || givesOn(db, viewer.id, row.id);
      if (reader && revealed(db, houseDay, cfg.timezone).over.some((o) => o.wishId === row.id) && mayRead(asBefore(row))) return asBefore(row);
    }
    // an off-list gift its person has, to them and their keepers (slice 5.5): what their thank-you and unwrap point at
    if (row && hadOffList(row) && !sealedFor(row.personId)) return row;
    return seeWish(db, viewer, id, houseDay);
  };
  // A thank-you's photo or drawing (slice 5.7) is named by its picture's id where there is one, and absent otherwise, so
  // every thank-you without one reads as before; the picture itself comes from GET /wishes/{id}/thanks/picture.
  const thanksPicture = (id: string | undefined, pics: ReadonlyMap<string, string>) => { const p = id === undefined ? undefined : pics.get(id); return p ? { picture: p } : {}; };
  const thanksList = (): api.Thanks[] => {
    const xs = thanksFor(db, viewer, houseDay, cfg.timezone);
    const sent = thankYouFor(db, xs.map((x) => x.wishId));
    const pics = thanksPictureIds(db, [...sent.values()].map((x) => x.id));
    return xs.flatMap((x) => {
      const row = getWish(db, x.wishId);
      const [s] = row ? seen([hadIt(row)]) : [];
      if (!s) return [];
      const ty = sent.get(x.wishId);
      // A kid's parent sees the kid's wish with its gifts; a thank-you carries the wish as its person sees it.
      return [{
        wish: wishOf(s.w), celebration: celebrationRef(x.celebrationId), on: x.on, from: x.from.map(ref).filter((r): r is api.PersonRef => r !== null),
        sent: ty ? { text: ty.text, on: ty.day, by: ref(ty.writtenBy), ...thanksPicture(ty.id, pics) } : null,
      }];
    });
  };
  const thankedList = (): api.ThankedYou[] => {
    if (viewer.role === 'kid') return [];
    const xs = thankedBy(db, viewer.id, houseDay, cfg.timezone);
    const pics = thanksPictureIds(db, xs.map((x) => x.id));
    return xs.flatMap((x) => {
      const row = getWish(db, x.wishId);
      const w = row && hadIt(row);
      if (!w || !mayRead(w) || sealedFor(w.personId)) return [];
      return [{ id: x.id, wish: { id: w.id, name: w.name }, from: ref(x.personId), by: x.writtenBy && x.writtenBy !== x.personId ? ref(x.writtenBy) : null, text: x.text, on: x.day, ...thanksPicture(x.id, pics) }];
    });
  };
  /**
   * A notice as the viewer may see it now (ADR 0010), or nothing: a pointer to a celebration, a question or a
   * thank-you, checked again by the same rules as every other answer (a question they no longer answer, a celebration
   * gone, a thank-you for a gift no longer theirs: dropped).
   */
  // The latest "made you a parent" audit row per kid among the viewer's notices (slice 1.4).
  const latestParentMade = lazy(() => {
    const ids = noticesOf(db, viewer.id).filter((n) => n.kind === 'parent_made').map((n) => n.subjectId);
    const m = new Map<string, string>();
    for (const a of ids.length ? db.select().from(t.audit).where(inArray(t.audit.id, ids)).all() : []) if ((m.get(a.subjectId) ?? '') < a.id) m.set(a.subjectId, a.id);
    return m;
  });
  // New for a week at most (slice 1.6): the day it is told and six more; an older notice nobody marked seen is earlier
  // news, not "New" for weeks. The week is the viewer's own (ADR 0017): what they read, never a rule.
  const oldest = addDays(myDay, -NEW_DAYS);
  // What the viewer lists under "Removed by" on a kid's page, once per kid for all of that kid's `kid_did` notices.
  const removedLists = new Map<string, Set<string>>();
  const removedShown = (kidId: string) => {
    let ids = removedLists.get(kidId);
    if (!ids) removedLists.set(kidId, ids = new Set(removedFor(db, viewer, kidId, instant).map((w) => w.id)));
    return ids;
  };
  const noticeOf = (n: Notice): api.Notice[] => {
    const base = { id: n.id, kind: n.kind, on: n.day, read: n.readAt !== null || n.day <= oldest, celebration: null, person: null, question: null, by: null, guest: null, opensAt: null, wish: null, did: null, was: null, word: null };
    switch (n.kind) {
      case 'question': {
        const q = getQuestion(db, n.subjectId);
        const p = q ? people().get(q.personId) : undefined;
        if (!q || !p || !answersFor(db, viewer, p) || !isDelivered(q, instant)) return [];
        return [{ ...base, person: ref(p.id), question: q.id }];
      }
      // An answer the viewer reads now (slice 5.6): gone once deleted, or when they no longer read it. One told before
      // the answer was last given (deleted, then given again on a later day) told an answer that is gone: only the
      // notice of this answer is listed, not both (5.6 review).
      case 'answer_posted': {
        const q = getQuestion(db, n.subjectId);
        if (!q || q.state !== 'answered' || !seesPerson(q.personId) || !seesQ(q)) return [];
        if (q.answeredAt && n.day < today(cfg.timezone, new Date(q.answeredAt))) return [];
        return [{ ...base, person: ref(q.personId), question: q.id }];
      }
      case 'answered': {
        const q = getQuestion(db, n.subjectId);
        // A question about someone the viewer no longer sees is gone for its asker too (`question`).
        if (!q || !isAsker(q, { personId: viewer.id }) || q.state === 'open' || sealedFor(q.personId) || !seesPerson(q.personId)) return [];
        return [{ ...base, person: ref(q.personId), question: q.id }];
      }
      case 'reveal': {
        const c = celebrationRef(n.subjectId);
        return c ? [{ ...base, celebration: c }] : [];
      }
      // When everyone opens theirs, while that is still to come (slice 1.6): not "open yours" months ahead.
      case 'draw': {
        const c = celebrationRef(n.subjectId);
        const d = c ? draws().get(c.id) : undefined;
        const opensAt = d?.drawnAt && d.drawTogetherAt && !opensNow(d, instant) ? d.drawTogetherAt : null;
        return c ? [{ ...base, celebration: c, opensAt }] : [];
      }
      // `on` is the day the celebration comes, as the viewer knows it (the notice is kept on the day it was told, slice
      // 1.6; one kept before that release holds the celebration's day itself, which this finds again). A celebration
      // moved since to a day before the notice was told, or further on than any lead, is no longer the time it told:
      // dropped, rather than read as a year on (slice 1.6 review); the batch tells its new day in its time.
      case 'remind': {
        const c = getCelebration(db, n.subjectId);
        const cr = celebrationRef(n.subjectId);
        const on = c ? nextDay(asSeenBy(db, c, viewer.id), n.day) : null;
        return c && cr && on && on >= n.day && daysBetween(n.day, on) <= MAX_REMIND_DAYS && !(n.aboutId && sealedFor(n.aboutId))
          ? [{ ...base, celebration: cr, person: n.aboutId ? ref(n.aboutId) : null, on }] : [];
      }
      // A movable celebration's next date (slice 6.2a): while it is still not given, to whoever may give it.
      case 'date_needed': {
        const c = getCelebration(db, n.subjectId);
        return c && seesCelebration(c) && canChange(viewer, c) && dateNeeded(c, houseDay) ? [{ ...base, celebration: { id: c.id, name: celebrationName(c) } }] : [];
      }
      // "This looks like Easter. Let the date move?" (slice 6.2b): to whoever may answer it, while the offer stands.
      case 'festival_offer': {
        const c = getCelebration(db, n.subjectId);
        return c && seesCelebration(c) && canChange(viewer, c) && festivalOffer(c) ? [{ ...base, celebration: { id: c.id, name: celebrationName(c) } }] : [];
      }
      // Which day, or the day chosen: nothing where it is kept from the viewer, or no longer so. The plans are the
      // household's time's, which the notice is about (ADR 0017), whatever the viewer's own day.
      case 'day_asked': case 'day_set': {
        const c = getCelebration(db, n.subjectId);
        const ps = c && seesCelebration(c) ? plansFor(db, viewer, c, houseDay) : [];
        return c && ps.some((p) => (n.kind === 'day_set' ? p.date !== null : p.open === 1)) ? [{ ...base, celebration: { id: c.id, name: celebrationName(c) } }] : [];
      }
      // While the ask waits for the viewer's yes; once they are one celebration with whoever they asked.
      case 'birthday_asked': {
        const s = asksFor(db, viewer).filter(seenTogether).find((x) => x.other.id === n.subjectId);
        return s ? [{ ...base, celebration: { id: s.mine.id, name: celebrationName(s.mine) }, person: ref(s.other.birthdayOf) }] : [];
      }
      case 'birthday_joined': {
        const c = getCelebration(db, n.subjectId);
        return c && seesCelebration(c) && birthdaysIn(db, c).length > 1 ? [{ ...base, celebration: { id: c.id, name: celebrationName(c) } }] : [];
      }
      // Still waiting: a link kept longer, or with a new address, is answered.
      case 'link_asked': {
        const l = getLink(db, n.subjectId);
        return l && !l.revokedAt && l.askedOn && managesLink(db, viewer, l)
          ? [{ ...base, person: l.personId ? ref(l.personId) : null, celebration: celebrationRef(l.celebrationId), guest: l.label }] : [];
      }
      case 'say_thanks': return [{ ...base, celebration: n.subjectId === 'any' ? null : celebrationRef(n.subjectId) }];
      // Whose sign-in, and who asked to reset it (Gate routes M1): to the person, the other admins, the people of their draws.
      case 'reset_asked': case 'signin_reset': {
        const x = db.select().from(t.passkeyReset).where(eq(t.passkeyReset.id, n.subjectId)).get();
        const p = x ? ref(x.personId) : null;
        return x && p ? [{ ...base, person: p, by: x.askedBy ? ref(x.askedBy) : null }] : [];
      }
      // Someone became an admin (Gate re-attack 2, C1): everyone hears of it, so an admin made for the occasion shows.
      case 'new_admin': {
        // Named to everyone, seen or not (slice 4.1b): an admin sees everyone, so everyone may know who does.
        const p = getPerson(db, n.subjectId);
        return p && p.role === 'admin' ? [{ ...base, person: { id: p.id, name: nameOf(p) } }] : [];
      }
      // Someone else signed the viewer (or a kid of theirs) out everywhere (C2): who, and whom.
      case 'sessions_ended': {
        const a = db.select().from(t.audit).where(eq(t.audit.id, n.subjectId)).get();
        return a ? [{ ...base, person: ref(a.subjectId), by: ref(a.actorId) }] : [];
      }
      // An admin (or the grown-up who added the child) made the viewer a kid's parent (slice 1.4): who, and which kid;
      // only while the viewer still is that kid's parent.
      // Once per kid: a tick undone and done again leaves only the latest (audit ids are in time order).
      case 'parent_made': {
        const a = db.select().from(t.audit).where(eq(t.audit.id, n.subjectId)).get();
        const kid = a ? people().get(a.subjectId) : undefined;
        return a && kid && isKeptOrKid(kid) && managersOf(db, kid.id).includes(viewer.id) && latestParentMade().get(kid.id) === a.id
          ? [{ ...base, person: ref(kid.id), by: ref(a.actorId) }] : [];
      }
      // "The same person?" (slice 4.5): while the account still waits for an answer and the viewer answers it (an admin,
      // one of the kept person's keepers). The account is named as they signed up, to answer it, seen or not.
      case 'same_person': {
        const a = getPerson(db, n.subjectId);
        const kept = a?.joinCandidateOf ? people().get(a.joinCandidateOf) : undefined;
        return a && kept && answersSame(db, viewer, kept) && a.id !== viewer.id ? [{ ...base, person: ref(kept.id), by: { id: a.id, name: personName(lang, a.name) } }] : [];
      }
      // A kid did something alone (slices 4.6a and 4.6b, ADR 0018), told to their parents: what, by its audit row, while
      // it still stands (`stands`) and the viewer may still act on it. A wish they removed, while the viewer lists it
      // under "Removed by" (`removedFor`: they keep the kid); a wish they said no to, while the viewer lists it under
      // "Said no" (`seesDeclined`); anything else while the viewer keeps the kid (`managesKid`). Put back, undone,
      // overtaken by a newer change or gone, it points at nothing and is dropped.
      case 'kid_did': {
        const a = auditRow(db, n.subjectId);
        const did = a && kidDid(a);
        const kid = a ? people().get(a.actorId) : undefined;
        if (!a || !did || !kid || kid.role !== 'kid' || !stands(db, a)) return [];
        const about = { ...base, person: ref(kid.id) };
        switch (did) {
          case 'removed': {
            const w = removalOf(db, a)!;
            return removedShown(kid.id).has(w.id) ? [{ ...about, did, wish: { id: w.id, name: w.name } }] : [];
          }
          case 'declined': {
            const w = noOf(db, a)!;
            return seesDeclined(db, viewer, w, instant) ? [{ ...about, did, wish: { id: w.id, name: w.name } }] : [];
          }
          case 'edited': {
            if (!managesKid(db, viewer, kid)) return [];
            const { wish: w, was } = changeOf(db, a)!;
            return [{ ...about, did, wish: { id: w.id, name: w.name }, was: was.name !== w.name ? was.name : null }];
          }
          case 'thanked': {
            const x = getThankYou(db, a.subjectId)!;
            const w = getWish(db, x.wishId);
            return w && managesKid(db, viewer, kid) ? [{ ...about, did, wish: { id: w.id, name: w.name } }] : [];
          }
          case 'birthday': case 'profile': case 'show_age': case 'signed_out': return managesKid(db, viewer, kid) ? [{ ...about, did }] : [];
        }
        return [];
      }
      // A wish the viewer has a gift on left its kid's list (slice 4.6a), told at the morning batch: while that removal
      // holds and they still see it as a wish (`sees`: their gift on it, never sealed), so they can give it or let it go.
      // From slice 5.1b also a listed wish a grown-up removed; `by`: who did, when that was not its person (a parent).
      case 'claim_lost': {
        const a = auditRow(db, n.subjectId);
        const w = a && removalOf(db, a);
        if (!a || !w || !sees(w)) return [];
        return [{ ...base, person: ref(w.personId), wish: { id: w.id, name: w.name }, by: a.actorId !== w.personId ? ref(a.actorId) : null }];
      }
      // "Still giving it?" or "Did it arrive?" (slice 5.3): the viewer's own claim, while that very ask stands (one notice
      // each time it is asked: the one whose day is the ask's), on a wish they see, of someone they see; never sealed.
      case 'give_check': {
        const c = db.select().from(t.claim).where(eq(t.claim.id, n.subjectId)).get();
        const w = c && c.giverId === viewer.id ? getWish(db, c.wishId) : undefined;
        const a = c && w && sees(w) && seesPerson(w.personId) && !sealedFor(w.personId) ? askOf(w, c, calendar(), houseDay, cfg.timezone) : null;
        return a && noticeId(viewer.id, 'give_check', c!.id, a.came) === n.id ? [{ ...base, person: ref(w!.personId), wish: { id: w!.id, name: w!.name }, ask: a.kind }] : [];
      }
      // Giving together (slice 5.4): its giver added the viewer to their claim, while the viewer still gives it with them,
      // on a wish they see, of someone they see; never sealed. Who added them (still them once the claim passed on,
      // review of 5.4, 5), whose wish and which.
      case 'giving_with': {
        const x = db.select().from(t.claimWith).where(eq(t.claimWith.id, n.subjectId)).get();
        const c = x && x.personId === viewer.id ? db.select().from(t.claim).where(eq(t.claim.id, x.claimId)).get() : undefined;
        const w = c && c.giverId !== null ? getWish(db, c.wishId) : undefined;
        return c && w && sees(w) && seesPerson(w.personId) && !sealedFor(w.personId)
          ? [{ ...base, person: ref(w.personId), wish: { id: w.id, name: w.name }, by: ref(x!.addedBy) }] : [];
      }
      // Suggestion outcomes (slice 5.1b, ADR 0019, notices/outcomes.ts). A no, while it stands (not brought back, not
      // said again): to whoever suggested it, with its person and the word; to the kid whose waiting wish it was, with
      // who said no and the word. Never who said no to the suggester: a kid may have said it alone.
      case 'suggestion_declined': case 'wish_declined': {
        const a = auditRow(db, n.subjectId);
        const w = a && noStands(db, a);
        if (!w) return [];
        const mine = n.kind === 'suggestion_declined' ? suggestedBy(w) === viewer.id && w.decidedBy !== viewer.id && seesPerson(w.personId) : w.personId === viewer.id;
        // The word goes to whom it was written for (said-no.tsx labels it so): the suggester, for a no to the suggestion
        // itself; the kid, for a no to a wish that waited for a parent, even one the kid said yes to after a suggestion.
        const word = n.kind === 'wish_declined' || w.declinedFrom === 'suggested' ? w.declineWord : null;
        return mine ? [{ ...base, person: ref(w.personId), wish: { id: w.id, name: w.name }, by: n.kind === 'wish_declined' ? ref(w.decidedBy) : null, word }] : [];
      }
      // A yes that listed it, while it is listed and the reader sees it: to whoever suggested it (to give it, or that they
      // give it already, slice 5.1c), and to the kid whose waiting wish it was.
      case 'suggestion_approved': case 'wish_approved': {
        const w = getWish(db, n.subjectId);
        if (!w || w.state !== 'listed' || !sees(w)) return [];
        const mine = n.kind === 'suggestion_approved' ? suggestedBy(w) === viewer.id && w.decidedBy !== viewer.id : w.personId === viewer.id;
        // whether its suggester gives it now, as the yes made them when they said they would get it (slice 5.1c)
        const getting = n.kind === 'suggestion_approved' && seesGifts(viewer, w) && givesOn(db, viewer.id, w.id);
        return mine ? [{ ...base, person: ref(w.personId), wish: { id: w.id, name: w.name }, ...(getting ? { gettingIt: true as const } : {}) }] : [];
      }
      // The target of a group gift the viewer chipped in to went up (Q3): only while they still give to it.
      case 'target_raised': {
        const w = getWish(db, n.subjectId);
        if (!w || !mayRead(w) || !seesGifts(viewer, w) || sealedFor(w.personId)) return [];
        return [{ ...base, person: ref(w.personId) }];
      }
      case 'thanked': {
        const ty = getThankYou(db, n.subjectId);
        const mine = ty ? thankedList().find((x) => x.id === ty.id) : undefined;
        return mine ? [{ ...base, person: mine.from }] : [];
      }
      // A kind written by a newer server (no CHECK since enum_rebuild, ADR 0021): shown to nobody, counted in no unread.
      default: return unknownKind(n.kind);
    }
  };
  /**
   * For an admin's "Change the currency?" (slices 1.4, 3.4): how many of the amounts they see are in the household's
   * currency (wish prices, group-gift targets, this year's draw budgets), the ones that stay in it after a change; none
   * is relabelled or converted. An amount in another currency (a price typed in rupees, slice 3.1) is not one of them,
   * and none is without a currency. Only what the viewer may see is counted: the wishes first (`sees`), then the group
   * gifts of those whose gifts they see; any member sees a draw's budget, and only the latest draw of each celebration
   * (`draws()`, as GET draw shows it): a past year's budget is shown nowhere.
   */
  const amountsSeen = (): number => {
    const code = currency(db);
    if (!code) return 0;
    const ws = wishesOf(db, [...people().keys()]).filter((w) => sees(w));
    const groups = [...giftsOf(db, ws.filter((w) => seesGifts(viewer, w)).map((w) => w.id)).values()].filter((g) => g.group?.currency === code).length;
    const budgets = [...draws().values()].filter((d) => d.budgetMinor !== null && d.budgetCurrency === code).length;
    return ws.filter((w) => w.priceMinor !== null && w.priceCurrency === code).length + groups + budgets;
  };
  /**
   * "Prices that look like another currency" (slice 3.1), for an admin: the list's prices this admin sees (`sees`
   * first, ADR 0003), the earliest written first; nothing for anyone else.
   */
  const oddSeen = lazy((): Wish[] => (viewer.role === 'admin' ? oddCandidates(db).filter((w) => sees(w))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)) : []));
  // A sealed viewer's own "Remind me" about the people of their draws is sealed too (Gate re-attack 2, Q2).
  const reminderFor = (personId: string): number | null => (personId === viewer.id || sealedFor(personId) ? null
    : db.select({ days: t.reminder.days }).from(t.reminder).where(and(eq(t.reminder.personId, viewer.id), eq(t.reminder.aboutId, personId))).get()?.days ?? null);

  // Every helper builds its own answer from ids, for this viewer: none takes a person, a row or a ready object.
  return {
    /**
     * The ids of a person's wishes the viewer orders: their list as this viewer sees it (Gate surprise L2: a received
     * wish is gone from its person's list, so it is not theirs to order; one a kid removed that its giver still sees as
     * it was is on it, and wishes.ts leaves it out of the order, slice 1.13: a keeper's page shows it under "Removed
     * by" only, so it may come along or not). Never sent: wishes.ts checks an order with it.
     */
    orderable: (personId: string): string[] => present(seen(wishesOf(db, [mustSee(personId).id])))
      .filter(({ w }) => w.state === 'listed' || w.state === 'awaiting_parent').map(({ w }) => w.id),
    /** A passkey reset of this person as an admin sees it (Gate routes M1): asked (waiting for what) or done. */
    passkeyReset: (personId: string): Viewed<api.PasskeyReset> => {
      const x = db.select().from(t.passkeyReset).where(eq(t.passkeyReset.personId, mustSee(personId).id)).orderBy(desc(t.passkeyReset.askedAt)).limit(1).get();
      if (!x) throw new Refused(404, 'no_reset_waiting');
      return answer({
        state: x.doneAt ? 'done' : 'asked', waitsFor: x.doneAt ? null : x.approvedBy ? 'an_hour' : 'a_day',
        notBefore: x.doneAt ? null : resetNotBefore(x), askedBy: x.askedBy ? ref(x.askedBy) : null, approvedBy: x.approvedBy ? ref(x.approvedBy) : null,
      });
    },
    signedIn: (): Viewed<api.AuthSession> => answer({ mode: cfg.mode, signedIn: true, setupNeeded: false, person: person(viewer) }),
    household: (): Viewed<api.Household> => answer({
      mode: cfg.mode, me: person(viewer), people: [...people().values()].map(person), currency: currency(db),
      // For an admin's "Change the currency?" (slices 1.4, 3.4): how many amounts they see stay in the one it was.
      amounts: viewer.role === 'admin' ? amountsSeen() : null,
      // How many prices "Prices that look like another currency" lists for this admin, relabelled ones included (they
      // stay on it until it is done, slice 3.1); null once it is done.
      oddPrices: viewer.role === 'admin' && oddListOpen(db) ? oddSeen().length : null,
      addFromLink: cfg.egress !== false && (cfg.shopHosts?.length ?? 0) > 0, timeZone: cfg.timezone, placeName: placeName(db),
      guestLinks: cfg.guestLinks === true, calendarLinks: cfg.calendarLinks === true,
      // The edge's addresses (homerslab only, config.ts): signing out for everyone, inviting for admins only.
      signOutUrl: cfg.mode === 'homerslab' ? cfg.signOutUrl ?? null : null,
      inviteUrl: cfg.mode === 'homerslab' && viewer.role === 'admin' ? cfg.inviteUrl ?? null : null,
      // The name people read for what signs them in (KEEPSAKE_EDGE_NAME), homerslab only.
      edgeName: cfg.mode === 'homerslab' ? cfg.edgeName ?? DEFAULT_EDGE_NAME : null,
      // Circles (ADR 0018, slice 4.1c): the ones the viewer may read, and where parcels go for the homes they reach
      // (grown-ups only; the only answer that carries a parcel note).
      circles: circlesSeen().map(circle),
      parcels: parcelsFor(db, viewer).map((x) => ({ circle: x.circleId, place: x.place, note: x.note, people: x.people })),
      // The currencies with an exchange rate (slice 3.3a), which the currency list beside a price marks.
      converts: [...new Set(['EUR', ...rates().keys()])].filter((c) => converts(rates(), c)).sort(),
      // The public holiday calendars read (slice 6.2c): whether they are on, the server's country and the admins' (the
      // server's left out, as when they are saved: KEEPSAKE_COUNTRY may since be one the admins had added).
      holidays: { on: cfg.holidays === true, country: cfg.holidays ? cfg.country ?? null : null, countries: cfg.holidays ? addedCountries(db).filter((c) => c !== cfg.country) : [] },
    }),
    /** The circles the viewer may read (slice 4.1c), as the household lists them. */
    circles: (): Viewed<api.Circles> => answer({ circles: circlesSeen().map(circle) }),
    /** One circle the viewer may read; one they may not is the 404 of one that does not exist. */
    circle: (id: string): Viewed<api.Circle> => {
      const c = circlesSeen().find((x) => x.id === id);
      if (!c) throw new Refused(404, 'no_such_circle');
      return answer(circle(c));
    },
    person: (personId: string): Viewed<api.Person> => answer(person(mustSee(personId))),
    /** "Prices that look like another currency" (slice 3.1): admins only; the first 100, as other long lists. */
    oddPrices: (): Viewed<api.OddPrices> => {
      if (viewer.role !== 'admin') throw new Refused(403, 'admins_only');
      const relabelled = oddRelabelled(db);
      return answer({
        open: oddListOpen(db), total: oddSeen().length,
        prices: oddSeen().slice(0, MAX_ODD_SHOWN).flatMap((w) => {
          const p = ref(w.personId);
          return p ? [{ wishId: w.id, name: w.name, person: p, priceMinor: w.priceMinor!, priceCurrency: w.priceCurrency!, relabelled: relabelled.has(w.id) }] : [];
        }),
      });
    },
    /** The ids of the prices on that list as the viewer sees them, for a relabel (data.ts): none for anyone but an admin. */
    oddIds: (): ReadonlySet<string> => new Set(oddSeen().map((w) => w.id)),
    /** A person's settings (slice 0.2): the viewer's own, or those of someone they keep (`keeps`: a kid's parents, admins
     *  only for a kid with no parent set); nobody else's. */
    settings: (personId: string): Viewed<api.Settings> => {
      const p = mustSee(personId);
      if (!keeps(db, viewer, p)) throw new Refused(403, 'settings_read_not_yours');
      return answer(settingsOf(p));
    },
    /**
     * What the viewer calls someone, or (`kidId`) what a kid they decide for calls them, as just set (slice 4.7): to the
     * one who set it only.
     */
    nickname: (personId: string, kidId: string | null): Viewed<api.Nickname> => {
      const p = mustSee(personId);
      return answer({ personId: p.id, kidId, name: callNameOf(db, kidId ?? viewer.id, p.id) });
    },
    profile: (personId: string): Viewed<api.Profile> => answer(profile(getProfile(db, mustSee(personId).id))),
    /** The viewer's own passkeys: nobody lists someone else's. */
    passkeys: (): Viewed<api.Passkeys> => answer({ passkeys: passkeysOf(db, viewer.id).map((k) => ({ ...k })) }),
    /** One wish the viewer may see (404 otherwise, the same answer whether it exists or is hidden). */
    wish: (id: string): Viewed<api.Wish> => answer(wish(seen([seeOne(id)])[0]!)),
    /** The picture of a wish the viewer sees. */
    picture: (id: string): Viewed<api.Picture> => answer(pictureAnswer(db, seeOne(id).id)),
    /** A shop's picture on its way to the viewer's device, which draws it anew. */
    shopPicture: (image: string): Viewed<api.Picture> => answer({ image }),
    home: (f: ListFor): Viewed<api.Home> => {
      checkFor(f);
      const approvals = waiting();
      const all = celebrationsOf(null, approvals);
      const mine = upcoming(all.filter((c) => c.people.includes(viewer.id)));
      // What the viewer said no to, or could have (their own suggestions, their kids' and the kids' own wishes), to bring back
      const saidNo = saidNoOf(declinedFor(db, viewer));
      return answer({
        next: mine[0] ?? null,
        celebrations: mine,
        wishes: listOf(viewer.id, f),
        together: asksFor(db, viewer).filter(seenTogether).map(together),
        suggestions: approvals.filter(({ w }) => w.personId === viewer.id).sort(byPosition).map(wish),
        toApprove: approvals.filter(({ w }) => w.personId !== viewer.id).sort(byPosition).map(wish),
        suggested: wishes(wishesAddedBy(db, viewer.id, 'suggested')).filter((w) => w.personId !== viewer.id && !sealedFor(w.personId)),
        // After the celebration: thank-yous (named givers only) for the viewer's gifts and, for a kid's parent, the
        // kid's; and the gifts the viewer gave, to put their name on.
        thanks: thanksList(),
        thanked: thankedList(),
        gave: viewer.role === 'kid' ? [] : gaveBy(db, viewer.id, houseDay, cfg.timezone).flatMap((x) => {
          const row = getWish(db, x.wishId);
          return (row && !sealedFor(row.personId) ? seen([hadIt(row)]) : []).filter((s) => s.gift)
            .map((s) => ({ wish: wish(s), celebration: celebrationRef(x.celebrationId), on: x.on, named: x.named }));
        }),
        // Delivered and waiting for an answer, for the viewer and the kids they are a parent of; kids answer none.
        questions: viewer.role === 'kid' ? [] : (() => {
          const mine = [...people().values()].filter((p) => answersFor(db, viewer, p));
          const byId = new Map(mine.map((p) => [p.id, p]));
          return questionsFor(db, mine.map((p) => p.id)).filter((q) => q.state === 'open' && isDelivered(q, instant)).sort(byMorning)
            .map((q) => ({ id: q.id, text: q.text, on: today(cfg.timezone, new Date(q.deliverAt)), for: { id: q.personId, name: nameOf(byId.get(q.personId)!) }, named: isNamed(q), from: isNamed(q) ? ref(q.askerId) : null }));
        })(),
        // Answered for the viewer and those whose lists they keep, to change or delete (slice 5.6), newest answer first.
        answers: viewer.role === 'kid' ? [] : (() => {
          const mine = [...people().values()].filter((p) => answersFor(db, viewer, p) && !sealedFor(p.id));
          const byId = new Map(mine.map((p) => [p.id, p]));
          return questionsFor(db, mine.map((p) => p.id)).filter((q) => q.state === 'answered' && q.answeredAt !== null)
            .sort((a, b) => b.answeredAt!.localeCompare(a.answeredAt!) || a.id.localeCompare(b.id))
            .map((q) => {
              const w = q.answerWishId ? wishName(q.answerWishId) : null;
              return {
                id: q.id, text: q.text, on: today(cfg.timezone, new Date(q.answeredAt!)), for: { id: q.personId, name: nameOf(byId.get(q.personId)!) },
                named: isNamed(q), from: isNamed(q) ? ref(q.askerId) : null, answer: q.answer, wish: q.answerWishId && w ? { id: q.answerWishId, name: w } : null,
                to: answerToOf(q), edited: q.answerEditedAt !== null,
              };
            });
        })(),
        ...(saidNo.length ? { saidNo } : {}),
        // "You're giving" (slice 5.2): the viewer's claims and shares not given yet, soonest first (a day they chose,
        // else the occasion's; any time last), for the people they see: a wish that reaches them by a grant beside
        // `sees` (ADR 0018: a co-celebrant's, a promise kept after circles parted them) stays on the page that names
        // it, and home names nobody else. A sealed viewer's own gifts read as anyone's (`gift`), so none of those is
        // here; a kid gives nothing.
        // A posted gift stays here, given, until it is marked arrived (slice 5.3): "Did it arrive?" is asked here.
        giving: viewer.role === 'kid' ? [] : present(seen(givingWishes(db, viewer.id).filter((w) => seesPerson(w.personId))))
          .filter((x) => x.gift?.mine && (x.gift.mine.state !== 'given' || (x.gift.mine.how === 'post' && x.gift.mine.arrivedAt === null && !x.gift.mine.over)))
          .map((x) => ({ x, on: x.gift!.mine!.giveOn ?? x.gift!.mine!.forDate ?? '9999-12-31' }))
          .sort((a, b) => a.on.localeCompare(b.on) || a.x.w.name.localeCompare(b.x.w.name) || a.x.w.id.localeCompare(b.x.w.id))
          .map(({ x }) => ({ wish: wish(x), person: ref(x.w.personId)! })),
        comingUp: comingUpOf(all),
      });
    },
    /**
     * The Family tab's block lines (slice 5.2, Family RC1): for each person the viewer sees but themselves, their next
     * day (the soonest they are in, their own on a tie), what is free on their page with that day chosen (`pageWishes`, answer 8: that day's
     * wishes and the any-time ones), what waits for the viewer's yes, an ask to be one birthday waiting for it, and
     * whom their birthday is one with.
     */
    family: (): Viewed<api.Family> => {
      const approvals = waiting();
      const all = celebrationsOf(null, approvals);
      const coming = upcoming(all);
      const asking = new Set(asksFor(db, viewer).filter(seenTogether).flatMap((s) => birthdaysIn(db, s.other).map((b) => b.birthdayOf!)));
      return answer({
        people: [...people().values()].filter((p) => p.id !== viewer.id).map((p) => {
          const theirs = coming.filter((c) => c.celebrated.includes(p.id));
          // The soonest day they are celebrated on (slice 6.1: one they join in has no list of theirs), their own on a
          // tie: what a giver can do now, so a birthday weeks away never hides the Christmas before it (review of 5.2, 1).
          const next = theirs.find((c) => ownDayOf(c, p.id) && c.nextDate === theirs[0]!.nextDate) ?? theirs[0] ?? null;
          const shown = lazy(() => pageWishes(p, next ? { celebration: next.id } : 'any'));
          const joined = all.find((c) => c.birthdays.length > 1 && c.birthdays.some((b) => b.personId === p.id));
          return {
            personId: p.id, next: next?.id ?? null,
            counts: countsOf(p.id, shown),
            // How many of those are listed, gifts aside: a kid's block says "3 wishes" (review of 5.2, 4); the same with
            // or without gifts, as the page it counts is.
            wishes: shown().filter((w) => w.state === 'listed').length,
            waiting: approvals.filter(({ w }) => w.personId === p.id).length,
            together: asking.has(p.id),
            joinedWith: joined ? joined.birthdays.map((b) => b.personId).filter((id) => id !== p.id) : [],
          };
        }),
      });
    },
    personPage: (personId: string, f: ListFor): Viewed<api.PersonPage> => {
      // `for` first, as data.ts `listFor` refuses one that does not exist before anyone is looked up.
      checkFor(f);
      const p = mustSee(personId);
      // What a kid removed (slice 1.13), for whoever keeps them: never as a wish, so no answer carries 'removed'.
      const removedRows = removedFor(db, viewer, p.id);
      const removed = removedRows.map((w): api.RemovedWish => ({
        id: w.id, name: w.name, celebration: celebrationRef(w.celebrationId), removedBy: ref(w.removedBy),
        removedOn: dayOfInstant(cfg.timezone, w.removedAt ?? w.updatedAt),
      }));
      // A keeper with a gift on one (a parent may give to their kid) sees it under "Removed by" only, not also as a wish
      // on the list: once on the page, and the list and its count read the same whether or not they have a gift on it.
      // What was said no to on a kid's list (slice 5.1a), for whoever could have said yes or no to it; on one's own page,
      // never: home has it.
      const saidNo = p.id === viewer.id ? [] : saidNoOf(declinedFor(db, viewer, [p.id]));
      // "The same person?" (slice 4.5): the accounts asked about for this kept person, to whoever answers it; each named
      // as they signed up, to answer it, though the viewer may share no circle with them (ADR 0018).
      const samePerson = askedAbout(db, viewer, p).map((a): api.PersonRef => ({ id: a.id, name: personName(lang, a.name) }));
      const making = kidGiftsOf(p);
      // What each kid the viewer decides for calls them (slice 4.7), for the viewer to say: the kids who see them.
      const kidsCall = kidsWhoCall(db, viewer, p.id).map((k): api.KidCalls => ({ kidId: k.id, name: callNameOf(db, k.id, p.id) }));
      const approvals = waiting();
      const toApprove = p.id === viewer.id ? [] : approvals.filter(({ w }) => w.personId === p.id).sort(byPosition).map(wish);
      return answer({
        person: person(p),
        profile: profile(getProfile(db, p.id)),
        celebrations: upcoming(celebrationsOf(p.id)),
        wishes: pageWishes(p, f, removedRows),
        keeps: keeps(db, viewer, p),
        shareUntil: cfg.guestLinks && sharesFor(db, viewer, p) ? shareUntil(p.id) : null,
        // The viewer's own "Remind me" about them (never anyone else's; null on one's own page).
        reminder: reminderFor(p.id),
        // Only for someone giving to them: absent (never read) for the person and for kids.
        ...(givesTo(viewer, p.id) ? { questions: questionsOf(p.id) } : {}),
        ...(seesIdeas(viewer, p.id) ? { ideas: ideasOf(p.id) } : {}),
        ...(removed.length ? { removed } : {}),
        ...(samePerson.length ? { samePerson } : {}),
        ...(saidNo.length ? { saidNo } : {}),
        // A kid's "I'm making or buying something" (slice 4.6c): present only when there is one the viewer reads, so
        // every other answer reads as before it existed.
        ...(making.length ? { making } : {}),
        // Present only for a viewer who decides for a kid who sees them, so every other answer reads as before 4.7.
        ...(kidsCall.length ? { kidsCall } : {}),
        // What waits for the viewer's yes (slice 5.2): first on the page, whatever `for` says, so "3 waiting" on the
        // Family block leads to the three; on one's own page never (home has them).
        ...(toApprove.length ? { toApprove } : {}),
      });
    },
    celebrations: (): Viewed<api.Celebrations> => {
      const all = celebrationsOf(null);
      return answer({
        upcoming: upcoming(all),
        past: all.filter((c) => !c.upcoming).sort((a, b) => b.nextDate.localeCompare(a.nextDate)),
      });
    },
    celebration: (id: string): Viewed<api.Celebration> => answer(celebration(mustSeeCelebration(shownAs(db, id)))),
    /**
     * A celebration's draw as the viewer may see it: who is in it, its settings, "4 of 6 opened"; the exclusions for
     * its host only; the viewer's own receiver once they opened theirs; every pair, for the participants and the host,
     * only from the reveal date on. Nothing in it depends on whom anyone else drew before that.
     */
    draw: (celebrationId: string): Viewed<api.Draw> => {
      const c = mustSeeCelebration(celebrationId);
      const d = latestDraw(db, c.id);
      if (!d) throw new Refused(404, 'no_draw');
      const ps = participantsOf(db, [d.id]);
      // Who is in it and how many, as the viewer counts them (slice 4.1b): guests, and the people they see.
      const shown = ps.filter(counted);
      const byId = new Map(ps.map((p) => [p.id, p]));
      // A guest (M4) by their name, with their participant id: they have no page in the household.
      const pref = (pid: string) => {
        const p = byId.get(pid);
        if (p?.kind === 'guest' && p.guestId) { const name = guestNames().get(p.guestId); return name ? { id: p.id, name } : null; }
        return p?.personId ? ref(p.personId) : null;
      };
      // A pair after the reveal only between people the viewer counts (`shown`, `total`); one with someone who left (no
      // participant any more) stays, as before.
      const hidden = (pid: string) => { const p = byId.get(pid); return p !== undefined && !counted(p); };
      const manages = managesDraw(viewer, c, hostRoleOf(db, c));
      const mine = ps.find(isMine);
      const revealed = revealedNow(db, c, d, houseDay);
      // A row that does not open with the keys here (a lost or rotated key) is only its own giver's problem.
      // Reset and not confirmed yet on the new device (Gate routes M1): the draw stays sealed to them, pairs included.
      const sealed = viewer.drawsSealedAt !== null;
      const own = !sealed && mine?.openedAt && d.drawnAt ? openOwn(db, ring(), d, mine) : null;
      const receiver = own === 'unreadable' ? null : own;
      const pairs = !sealed && revealed && d.drawnAt && (mine || manages)
        ? [...openAll(db, ring(), d)].filter(([g, r]) => !hidden(g) && !(r && hidden(r)))
          .map(([g, r]) => ({ giver: pref(g), receiver: r ? pref(r) : null })).sort((a, b) => byName(a.giver, b.giver))
        : null;
      return answer({
        celebrationId: c.id, year: d.year, on: drawDay(c, d),
        budgetMinor: d.budgetMinor, budgetCurrency: d.budgetMinor === null ? null : d.budgetCurrency,
        // about what the budget is in the viewer's currency (slice 3.3b); absent, not null, without one
        ...budgetApprox(about(d.budgetMinor, d.budgetMinor === null ? null : d.budgetCurrency)),
        kidsDraw: d.kidsDraw === 1, notLastYear: d.notLastYear === 1,
        drawTogetherAt: d.drawTogetherAt, revealOn: d.revealOn,
        people: ps.filter((p) => p.kind === 'person').map((p) => ref(p.personId!)).filter((r): r is api.PersonRef => r !== null).sort(byName),
        guests: ps.filter((p) => p.kind === 'guest' && p.guestId).map((p) => guestNames().get(p.guestId!) ?? '').filter(Boolean).sort((a, b) => a.localeCompare(b)),
        exclusions: manages
          ? exclusionsOf(db, d.id).map((e) => [pref(e.a), pref(e.b)].sort(byName)).filter((x): x is [api.PersonRef, api.PersonRef] => x.every(Boolean))
            .sort((x, y) => byName(x[0], y[0]) || byName(x[1], y[1]))
          : null,
        drawn: d.drawnAt !== null, drawnAt: manages ? d.drawnAt : null, redrawnAt: d.redrawnAt,
        opened: shown.filter((p) => p.openedAt).length, total: shown.length,
        over: dayHasCome(c, d, houseDay), revealed,
        canManage: manages,
        canRedraw: manages && canRedraw(db, viewer, c, d, houseDay),
        // The viewer's own receiver, a guest or a person they see: someone they do not see reads as someone who left the
        // draw (`pref`). ADR 0018 grants two narrow things beside `sees`, and a draw is neither; 4.1c's draw membership
        // decides who may be drawn together, so that no giver is left with nobody (review of 4.1b, second round, 3).
        mine: mine ? {
          opened: mine.openedAt !== null, canOpen: !sealed && mine.openedAt === null && opensNow(d, instant), receiver: receiver ? pref(receiver) : null, sealed,
          receiverGuest: receiver ? byId.get(receiver)?.kind === 'guest' : false,
          unreadable: own === 'unreadable',
        } : null,
        pairs,
      });
    },
    /** A question the viewer asked or may see (404 otherwise). */
    question: (id: string): Viewed<api.AskedQuestion> => {
      const q = getQuestion(db, id);
      if (!q || !seesPerson(q.personId) || !seesQ(q)) throw new Refused(404, 'no_such_question');
      return answer(asked(q));
    },
    idea: (id: string): Viewed<api.Idea> => {
      const i = getIdea(db, id);
      if (!i || !seesPerson(i.personId) || !seesIdeas(viewer, i.personId)) throw new Refused(404, 'no_such_idea');
      return answer(ideasOf(i.personId).find((x) => x.id === id)!);
    },
    /** A note the viewer just wrote, as their page lists it; one they do not read is a 404 like none. */
    kidGift: (id: string): Viewed<api.KidGift> => {
      const g = getKidGift(db, id);
      const p = g ? people().get(g.forId) : undefined;
      const shown = g && p ? kidGiftsOf(p).find((x) => x.id === id) : undefined;
      if (!shown) throw new Refused(404, 'no_such_kid_gift');
      return answer(shown);
    },
    links: (): Viewed<api.GuestLinks> => {
      // Never a token, never a link for the viewer themselves; revoked ones stay listed (dated).
      return answer({ links: linksFor(db, viewer).map(link) });
    },
    link: (id: string): Viewed<api.GuestLink> => answer(link(mustLink(id))),
    /** A link just made, with its address: shown this once (data.ts hands the token's url over, never a route). */
    linkMade: (id: string, url: string): Viewed<api.GuestLinkMade> => answer({ link: link(mustLink(id)), url: str(url) }),
    importPlan: (p: Plan): Viewed<api.ImportPlan> => answer({
      rows: p.rows, wishes: p.wishes, claims: p.claims, ready: p.ready,
      people: p.people.map((x) => ({ name: x.name, personId: x.personId, status: x.status, rows: x.rows })),
      occasions: p.occasions.map((x) => ({ name: x.name, celebrationId: x.celebrationId, status: x.status, rows: x.rows })),
      buyers: p.buyers.map((x) => ({ name: x.name, personId: x.personId, rows: x.rows })),
      skipped: p.skipped.map((x) => ({ row: x.row, reason: x.reason })),
      warnings: p.warnings.map((x) => ({ row: x.row, kind: x.kind })),
    }),
    /** The viewer's own "Remind me" about someone, and when it next tells them (slice 1.6); nothing while it is off. */
    reminder: (personId: string): Viewed<api.Reminder> => {
      const days = reminderFor(mustSee(personId).id);
      const n = days === null ? null : nextReminder(db, cfg, instant, viewer.id, personId, days, (id) => !sealedFor(id));
      const c = n ? celebrationRef(n.celebrationId) : null;
      return answer({ days, next: n && c ? { celebration: c, date: n.date, on: n.on, at: n.at.toISOString() } : null });
    },
    /** The viewer's notices (ADR 0010), newest first. */
    notices: (): Viewed<api.Notices> => {
      // A celebration moved after its reminder was told is told again for its new day, and the older notice now reads
      // that day too (slice 1.6 review): listed once, the newest.
      const listed = new Set<string>();
      // Cut at MAX_LISTED once those pointing at nothing are dropped: a kid's purged removals, or anything gone, never
      // push the rest out (4.6a review, finding 1).
      const ns = noticesOf(db, viewer.id, null).flatMap(noticeOf).filter((n) => {
        if (n.kind !== 'remind' || !n.celebration) return true;
        const key = `${n.celebration.id} ${n.on}`;
        return !listed.has(key) && Boolean(listed.add(key));
      }).slice(0, MAX_LISTED);
      return answer({ notices: ns, unread: ns.filter((n) => !n.read).length });
    },
    /** The viewer's own calendar link: what it shows and when it was last read, never its address again. */
    calendar: (): Viewed<api.CalendarLink> => answer({ link: feedOf(db, viewer.id) }),
    /** A calendar link just made, with its address: shown this once. */
    calendarMade: (url: string): Viewed<api.CalendarLinkMade> => answer({ link: feedOf(db, viewer.id)!, url: str(url) }),
    /** What the viewer's calendar reads: the dates they may see (celebrations/calendar.ts), nothing about gifts or draws. */
    // Only the celebrations they see, each named as they read it (ADR 0018, slice 4.1c).
    calendarFile: () => answer({ ics: calendarText(feedEvents(db, viewer, houseDay, cfg.origin ?? '', { sees: seesCelebration, name: celebrationName }), cfg.timezone, instant) }),
    /** One celebration for the viewer's calendar: the next time it comes, or every year on its own day. */
    celebrationFile: (id: string, yearly: boolean) => answer({ ics: calendarText([oneEvent(db, viewer, mustSeeCelebration(shownAs(db, id)), houseDay, cfg.origin ?? '', yearly, { sees: seesCelebration, name: celebrationName })], cfg.timezone, instant) }),
    /** Whether this server sends pushes, and its public key for the browser's subscription. */
    push: (): Viewed<api.PushInfo> => {
      const v = cfg.egress === false ? null : usableVapid({ vapidKey: cfg.vapidKey ?? null });
      return answer({ available: v !== null, publicKey: v ? v.publicKey.toString('base64url') : null });
    },
    /**
     * A thank-you's photo or drawing (slice 5.7), to whoever reads the thank-you: its writer's side (the person, a kid's
     * parents: `thanksList`) and its givers (`thankedList`); the 404 of none to anyone else.
     */
    thanksPicture: (wishId: string): Viewed<api.Picture> => {
      const ty = thankYouFor(db, [wishId]).get(wishId);
      const reads = ty !== undefined && (thanksList().some((x) => x.wish.id === wishId && x.sent) || thankedList().some((x) => x.id === ty.id));
      const image = reads ? thanksPictureOf(db, ty.id) : null;
      if (!image) throw new Refused(404, 'no_picture');
      return answer({ image });
    },
    /**
     * "Show {kid} their list" (slice 5.7): the kid's list built as the kid sees it (a view with the kid as its viewer),
     * then only its pictures and names, for a parent to hand over the phone. Their keepers only (a kid's parents, the
     * admins while none is set); another who sees the kid gets 403, anyone else the 404 of nobody.
     */
    show: (personId: string): Viewed<api.ShowList> => {
      const p = mustSee(personId);
      if (p.role !== 'kid' || !keepsFor(db, viewer, p)) throw new Refused(403, 'show_keepers');
      return viewFor(db, cfg, p, owner).ownShow();
    },
    /**
     * The viewer's own list as "Show {kid} their list" has it: what is on it and what waits for a yes, in their order,
     * each a name, its picture's id, its star and whether it waits. Never a gift, price, note, link or anyone's name:
     * nothing else is copied from the wish.
     */
    ownShow: (): Viewed<api.ShowList> => answer({
      person: { id: viewer.id, name: nameOf(viewer) },
      wishes: listOf(viewer.id, null).filter((w) => w.state === 'listed' || w.state === 'awaiting_parent')
        .map((w) => ({ id: w.id, name: w.name, picture: w.picture, mostWanted: w.mostWanted, waiting: w.state === 'awaiting_parent' })),
    }),
    /** One received gift's thank-you entry (after writing it): the same as in `home`. */
    thanks: (wishId: string): Viewed<api.Thanks> => {
      const x = thanksList().find((y) => y.wish.id === wishId);
      if (!x) throw new Refused(404, 'no_such_wish');
      return answer(x);
    },
    /** A shop page's proposal for a wish (ADR 0011): nothing stored, the person's to change and save. */
    preview: (p: Preview, ticket: string | null): Viewed<api.LinkPreview> => answer({
      picture: ticket,
      link: str(p.link), name: p.name === null ? null : str(p.name), priceMinor: p.priceMinor, priceCurrency: p.priceCurrency === null ? null : str(p.priceCurrency),
      pagePrice: p.pagePrice ? { currency: str(p.pagePrice.currency), amountMinor: p.pagePrice.amountMinor } : null,
    }),
    importDone: (d: { wishes: number; claims: number; skipped: number }): Viewed<api.ImportDone> => answer({ wishes: d.wishes, claims: d.claims, skipped: d.skipped }),
    celebrationPage: (asked: string): Viewed<api.CelebrationPage> => {
      const id = shownAs(db, asked); // an address from before two birthdays became one
      const c = mustSeeCelebration(id);
      // Its co-celebrants (ADR 0018): each other, by name, with no age, and only their wishes for it (`mayRead`).
      const co = coSeen(c);
      const view = celebration(c, waiting(), co);
      // Each list with what is free on it for a giver (slice 5.2).
      return answer({ celebration: view, lists: listsOn(c, co) });
    },
  };
}

export type View = ReturnType<typeof viewFor>;

/**
 * Who answers a guest's question for a kid (slice 2.1, the follow-up of 1.3): the kid's parents (managers who are
 * grown-ups), or while the kid has none the admins, as `managesKid` has it; by kind and number only, never by name, so
 * the guest page names them in place of the kid. `anyone` where nobody can be named; null for a grown-up. The web's
 * `decidersOf` (household.tsx) says the same for the household.
 */
function answeredBy(db: Db, p: Person): api.GuestPage['answeredBy'] {
  if (p.role !== 'kid') return null;
  const set = managersOf(db, p.id);
  const ids = set.length ? [...new Set(set)].filter((id) => getPerson(db, id)?.role !== 'kid') : household(db).filter((x) => x.role === 'admin').map((x) => x.id);
  if (!ids.length) return 'anyone';
  return set.length ? (ids.length === 1 ? 'parent' : 'parents') : ids.length === 1 ? 'admin' : 'admins';
}

/** A group gift's `myShareApprox` (slice 3.3c, ADR 0016) when there is one: absent, not null, without it, as a wish's `approx`. */
const shareApprox = (a: api.Approx | null): { myShareApprox?: api.Approx } => (a ? { myShareApprox: a } : {});
/** A draw's `budgetApprox` (slice 3.3b, ADR 0016) when there is one: absent, not null, without it, as a wish's `approx`. */
const budgetApprox = (a: api.Approx | null): { budgetApprox?: api.Approx } => (a ? { budgetApprox: a } : {});

/** A link's language when it is one of the five (a code from before a language was dropped reads as none). */
const linkLanguage = (l: GuestLink): api.Language | null => (LANGUAGES as readonly string[]).includes(l.language ?? '') ? l.language as api.Language : null;

/**
 * What a guest sees (ADR 0009): only what their link reaches (one person's listed wishes; a draw guest's own person's
 * list for the celebration, once opened), as a giver sees it but with nobody's name on a gift (their own claims marked
 * mine), that person's sizes, likes and "please no" (read-only), questions without askers (theirs marked mine), the
 * days their wishes are for and that person's own birthday (`occasions`, slice 1.10), no ideas, nothing else of the
 * household.
 */
export function guestViewFor(db: Db, cfg: Pick<Config, 'mode' | 'timezone' | 'sealingKey' | 'sealingKeyPrevious'> & Partial<Pick<Config, 'rates'>>, l: GuestLink, owner: object, shown?: unknown) {
  const answer = marker(owner);
  const instant = new Date();
  // A guest reads the household's day (ADR 0017): they have no zone here; their page names their device's clock times.
  const houseDay = today(cfg.timezone, instant);
  const ring = keyring(cfg);
  let cal: ReturnType<typeof calendarOf> | undefined;
  const calendar = () => (cal ??= calendarOf(db));
  const reachNow = () => reachOf(db, l, ring);
  /**
   * Of the posted gifts still on their way, only the guest's own keeps a wish on their page (slice 5.3): anyone else's,
   * given, counts as given, as a brought one does, so the page tells nothing of how anyone else's gift goes.
   */
  const ownParcel = (c: Claim) => c.guestId === l.id && awaitsArrival(c);
  /**
   * The names Keepsake gives, in the language the page is shown in (`shown`, the X-Keepsake-Language header): the
   * device's choice or the browser's can differ from the link's, and one page is in one language (ADR 0015). Without
   * one of the five, the link's language; without that, English.
   */
  const lang = languageOf((LANGUAGES as readonly unknown[]).includes(shown) ? shown as api.Language : l.language);
  let read: { rates: ReturnType<typeof loadRates>; readsIn: string | null } | undefined;
  /**
   * About what an amount is in the currency the guest reads prices in, the link's, else the household's: a wish's price
   * (slice 3.3a), their draw's budget (slice 3.3b), from the exchange rates kept (both read once for the answer; no
   * rates with rates off).
   */
  const about = (minor: number | null, from: string | null) => {
    read ??= { rates: loadRates(db, { rates: cfg.rates === true }), readsIn: l.currency ?? currency(db) };
    return approxOf(read.rates, minor, from, read.readsIn, instant);
  };
  const approx = (w: Wish) => { const a = about(w.priceMinor, w.priceCurrency); return a ? { approx: a } : {}; };

  /** Whom a list's person sees (circles.ts): a group gift's givers on their list are counted among them only (slice 4.1b). */
  const seenOf = new Map<string, ReadonlySet<string>>();
  const seenByPerson = (personId: string): ReadonlySet<string> => {
    let s = seenOf.get(personId);
    if (!s) { const p = getPerson(db, personId); s = p ? seenBy(db, p) : new Set(); seenOf.set(personId, s); }
    return s;
  };
  const gift = (w: Wish, g: Gifts): api.Gift => {
    const byTime = <T extends { createdAt: string; id: string }>(xs: T[]) => [...xs].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const claimed = g.claims.reduce((n, c) => n + c.quantity, 0);
    const mine = g.group ? undefined : g.claims.find((c) => c.guestId === l.id);
    return {
      claimed, left: g.group ? 0 : Math.max(0, w.quantity - claimed), given: fullyGiven(w, g, ownParcel),
      // How the others' gifts go is theirs and the household's (slice 5.3): a guest reads only their own.
      claims: byTime(g.claims).map((c) => {
        const own = c.guestId === l.id;
        // nobody named, so nobody giving a claim with its giver either (slice 5.4)
        return { giver: null, guest: null, imported: c.imported === 1, quantity: c.quantity, state: c.state, mine: own, acting: own, with: [], how: own ? c.how : null, arrived: own && c.arrivedAt !== null };
      }),
      group: g.group ? {
        organizer: null, targetMinor: g.group.targetMinor, currency: g.group.currency, state: g.group.state, enough: g.shares.reduce((n, x) => n + x.amountMinor, 0) >= g.group.targetMinor,
        // As a giver of the household reads it, the givers the list's person sees: a guest gives to them.
        givers: byTime(g.shares).filter((x) => x.giverId === null || seenByPerson(w.personId).has(x.giverId)).map(() => ({ giver: null, mine: false })),
        myShareMinor: null, canManage: false,
      } : null,
      mine: mine ? (() => {
        // The day as the list's person knows it: a day kept from them is not in a link they could open themselves.
        const seen = calendarOf(db, (c) => asSeenBy(db, c, w.personId));
        const occ = occasionOf(w, mine.givenOn ? countsFrom({ ...mine, givenOn: mine.givenOn }) : houseDay, seen);
        const kept = occ.celebrationId !== null && calendar().byId.get(occ.celebrationId)?.movedTo !== seen.byId.get(occ.celebrationId)?.movedTo;
        if (!kept && mine.occasionOn && (!occ.date || mine.occasionOn > occ.date)) occ.date = mine.occasionOn;
        // a guest gives alone (slice 5.4: no co-givers on a guest's claim)
        return { state: mine.state, named: false, over: isOver(w, mine, calendar(), houseDay), celebrationId: occ.celebrationId, forDate: occ.date, ...myClaimFields(w, mine, calendar(), houseDay, cfg.timezone),
          coGiver: false, with: [], canAddWith: false, withTells: false, withShows: [], canAdd: [], alsoWith: null };
      })() : null,
      // A guest starts no group gift (ADR 0009), and keeps nobody.
      shareOffered: false, canSayArrived: false,
    };
  };
  const wishOf = (w: Wish, g: Gifts): api.Wish => ({
    id: w.id, personId: w.personId, celebrationId: w.celebrationId, name: w.name, link: w.link, priceMinor: w.priceMinor, priceCurrency: w.priceCurrency,
    quantity: w.quantity, note: w.note, mostWanted: w.mostWanted === 1, picture: w.pictureId, state: shownState(w), addedBy: null,
    createdAt: w.createdAt, updatedAt: w.updatedAt, canEdit: false, canApprove: false, gift: gift(w, g),
    ...approx(w),
  });
  /** The wishes the page lists: reached, and not given in full. */
  const listed = (reach: ReturnType<typeof reachNow>) => {
    const rows = reach ? wishesOf(db, [reach.personId]).flatMap((w) => reachedWish(db, reach, l.id, w) ?? []) : [];
    const gifts = giftsOf(db, rows.map((w) => w.id));
    return rows.map((w) => ({ w, g: gifts.get(w.id) ?? NO_GIFTS })).filter(({ w, g }) => !fullyGiven(w, g, ownParcel))
      .sort((a, b) => a.w.position - b.w.position || a.w.createdAt.localeCompare(b.w.createdAt));
  };
  const questions = (reach: ReturnType<typeof reachNow>) => {
    if (!reach) return [];
    const wishName = (id: string) => reachedWish(db, reach, l.id, getWish(db, id))?.name ?? null;
    // A named question (slice 5.6, household askers only) only once answered for everyone giving.
    return questionsFor(db, [reach.personId])
      .filter((q) => isAsker(q, { guestId: l.id }) || (isDelivered(q, instant) && (isNamed(q) ? q.state === 'answered' && answerToOf(q) === 'givers' : q.state === 'open' || q.state === 'answered')))
      .sort(byMorning).map((q) => askedOf(q, isAsker(q, { guestId: l.id }), instant, cfg.timezone, wishName));
  };
  const one = (q: Question | undefined, reach: ReturnType<typeof reachNow>) => {
    const found = q && questions(reach).find((x) => x.id === q.id);
    if (!found) throw new Refused(404, 'no_such_question');
    return found;
  };
  /**
   * The days a guest may give on, named (slice 1.10: the chips after "I'll get it"; ADR 0020 groups the page by them
   * later), and only the ones those chips use (ADR 0009: no household or other people). A share guest: of their
   * person's celebrations as that person sees them (a day kept from a birthday's own person stays kept), the ones a
   * listed wish counts for (an any-time wish: the soonest) and the person's own birthday, each at its next day within
   * the year a day may be said for, soonest first. A birthday is named for the person alone ("Robin's birthday", never
   * the name of one shared with someone else); one that is not theirs is never listed. A draw guest: the draw's own
   * celebration, the only one their list is for.
   */
  const occasions = (reach: ReturnType<typeof reachNow>, place: ReturnType<typeof guestPlace> | null, rows: readonly Wish[]): api.GuestOccasion[] => {
    if (!reach) return [];
    if (place) return [{ id: place.c.id, name: shownName(db, place.c, lang), date: drawDay(place.c, place.d), birthday: false }];
    const who = mustGetPerson(db, reach.personId);
    const seen = calendarOf(db, (c) => asSeenBy(db, c, who.id));
    const used = new Set(rows.map((w) => occasionOf(w, houseDay, seen).celebrationId));
    const last = addDays(houseDay, GIVE_AHEAD_DAYS);
    return seen.ofPerson(who.id).flatMap((c) => {
      const birthday = birthdaysIn(db, c).some((b) => b.birthdayOf === who.id);
      if (c.birthdayOf ? !birthday : !used.has(c.id)) return [];
      const date = nextDay(c, houseDay);
      if (date < houseDay || date > last) return [];
      return [{ id: c.id, name: birthday ? birthdayName(lang, [goesBy(who)]) : shownName(db, c, lang), date, birthday }];
    }).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  };

  return {
    page: (): Viewed<api.GuestPage> => {
      const reach = reachNow();
      const place = l.kind === 'draw' ? guestPlace(db, l.id) : null;
      const ps = place ? participantsOf(db, [place.d.id]) : [];
      const own = place?.me.openedAt && place.d.drawnAt ? openOwn(db, ring, place.d, place.me) : null;
      const receiver = own && own !== 'unreadable' ? ps.find((p) => p.id === own) : undefined;
      const person = reach ? mustGetPerson(db, reach.personId) : null;
      const rows = listed(reach);
      return answer({
        link: l.id, kind: l.kind, name: l.guestName, currency: currency(db), timeZone: cfg.timezone, placeName: placeName(db),
        person: person ? { id: person.id, name: personName(lang, goesBy(person)) } : null,
        // A godmother buying clothes needs the sizes: the reached person's only (a draw guest's once opened).
        profile: person ? profile(getProfile(db, person.id)) : null,
        celebration: place ? { id: place.c.id, name: shownName(db, place.c, lang), date: drawDay(place.c, place.d), place: place.c.place, poster: place.c.poster } : null,
        draw: place ? {
          drawn: place.d.drawnAt !== null, opened: place.me.openedAt !== null, canOpen: place.me.openedAt === null && opensNow(place.d, instant),
          total: ps.length, openedCount: ps.filter((p) => p.openedAt).length, budgetMinor: place.d.budgetMinor,
          budgetCurrency: place.d.budgetMinor === null ? null : place.d.budgetCurrency,
          ...budgetApprox(about(place.d.budgetMinor, place.d.budgetMinor === null ? null : place.d.budgetCurrency)),
          drawTogetherAt: place.d.drawTogetherAt,
          receiverGuest: receiver?.kind === 'guest' && receiver.guestId ? guestNamesOf(db).get(receiver.guestId) ?? null : null,
        } : null,
        wishes: rows.map(({ w, g }) => wishOf(w, g)),
        questions: questions(reach),
        lastDay: lastDayOf(db, l),
        endsAt: l.endsAt, opensLeft: l.maxOpens === null ? null : Math.max(0, l.maxOpens - l.opensUsed),
        // Only the name they are called by, of whoever made it: their guest knows them.
        sharedBy: l.kind === 'share' ? (() => { const by = l.createdBy ? getPerson(db, l.createdBy) : undefined; return by ? personName(lang, goesBy(by).split(' ')[0]!) : null; })() : null,
        // Open on a second device: the guest is told since when, so someone else opening it shows (ADR 0009).
        secondDeviceOn: l.secondAt ? dayOfInstant(cfg.timezone, l.secondAt) : null,
        // A link given a new address says so, and when the earlier address was last used (review R-1): a peek by
        // whoever held it in between shows to the guest.
        reissued: l.reissuedAt ? { on: dayOfInstant(cfg.timezone, l.reissuedAt), count: l.reissueCount, earlierLastUsedOn: l.earlierLastUsedAt ? dayOfInstant(cfg.timezone, l.earlierLastUsedAt) : null } : null,
        occasions: occasions(reach, place, rows.map(({ w }) => w)),
        // A kid's list: who answers for the kid, so the page says so and not that the kid does (never their names).
        answeredBy: person ? answeredBy(db, person) : null,
        // How the page reads (slice 2.5): the link's language (the page's when this device chose none) and the
        // currency the guest reads prices in (null: the household's, `currency`).
        language: linkLanguage(l), pricesIn: l.currency,
      });
    },
    /** One wish the guest reaches (404 otherwise). */
    wish: (id: string): Viewed<api.Wish> => {
      const w = reachedWish(db, reachNow(), l.id, getWish(db, id));
      if (!w) throw new Refused(404, 'no_such_wish');
      return answer(wishOf(w, giftsOf(db, [w.id]).get(w.id) ?? NO_GIFTS));
    },
    /** The picture of a wish the guest reaches. */
    picture: (id: string): Viewed<api.Picture> => {
      const w = reachedWish(db, reachNow(), l.id, getWish(db, id));
      if (!w) throw new Refused(404, 'no_such_wish');
      return answer(pictureAnswer(db, w.id));
    },
    question: (id: string): Viewed<api.AskedQuestion> => answer(one(getQuestion(db, id), reachNow())),
    /** A draw link's celebration for the guest's calendar: what their page says of it, on the draw's day. */
    celebrationFile: () => {
      const place = l.kind === 'draw' ? guestPlace(db, l.id) : null;
      if (!place) throw new Refused(404, 'no_such_celebration');
      return answer({ ics: calendarText([guestEvent(place.c, drawDay(place.c, place.d), shownName(db, place.c, lang))], cfg.timezone, instant) });
    },
  };
}
