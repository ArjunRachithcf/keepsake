// The one door routes have to the household's data (ADR 0003): domain operations with the database bound in, and the
// view layer for every answer. Routes never get a `Db`, so no route can query a table, reach the SQLite client or
// serialize a row; test/architecture.test.ts keeps src/routes to this module, the validators and types.
//
// Whoever acts or views is always the request's person: every operation here takes the router's request (src/router.ts)
// and finds the person on it, never a person a route hands in. Household operations return ids or nothing; the view
// helpers build the answers from those ids, bound to that request. (The sign-in steps' lookups, auth.findInvite,
// invitee, findPasskey and credentialsOf, do hand rows to routes/auth.ts; none of them can leave but through a view
// answer.) Admin-only operations check the role here too, not only in the route (defence in depth).
import type { Config } from './config';
import type { Db } from './db/open';
import { callerOf } from './auth/hook';
import { cancelInvites, createInvite, findInvite } from './auth/invites';
import { cancelReset, confirmReset, credentialsOf, dropKeptSubscriptions, openReset, enrol, findPasskey, invitePersonOf, removePasskey, resetPasskeys, RESET_FRESH_MINUTES, usedPasskey } from './auth/passkeys';
import { createSession, endAllSessions, endSession, isFresh, liveSession, SESSION_COOKIE } from './auth/sessions';
import type { NewCredential } from './auth/webauthn';
import { birthdateOf, birthdayCelebration, birthdaysIn, checkBirthdayKept, checkBirthdayStays, dropBirthdayAsk, isGivenName, splitBirthdays, togetherBirthdays, maySetBirthday, setBirthday } from './celebrations/birthdays';
import { addCelebration, canChange, checkCelebratedShown, checkReplaces, editCelebration, getCelebration, joinersOf, keepDate, keepUnseenJoins, mustGetCelebration, peopleOf, removeCelebration, settlePastCelebrations, type Celebration, type CelebrationInput, type CelebrationPatch } from './celebrations/celebrations';
import { today } from './celebrations/dates';
import { answerDays, askDays, askedOf, concerned, dropDay, pickDay, remindDays, withParents, zoneNews, type DayAnswer, type DayPlan, type Move, type PlanInput, type Slot } from './celebrations/days';
import { calendarReader, dropFeed, makeFeed, setFeed, type FeedInput } from './celebrations/calendar';
import { Refused } from './errors';
import { ulid } from 'ulid';
import {
  addPerson, currency, editPerson, getPerson, hasPasskey, household, managersOf, managesKid, mustGetPerson, removePerson, setCurrency, setManagers, setPlaceName, setupNeeded,
  keptHere, type Person, type PersonInput,
} from './household/people';
import { addCircle, coCelebrant, editCircle, homeOf, keepUnseen, removeCircle, seenBy, sees, setMembers, type CircleInput, type Member } from './household/circles';
import { seesCelebration } from './celebrations/seen';
import { addKept, answersSame, joinPeople, notSamePerson, samePersonAsked, type KeptInput } from './household/kept';
import type { ClaimPatch } from './validate';
import { addWith, bringOffList, chipIn, claimWish, editGroup, givingWithTold, removeWith, endGroup, markArrived, refreshRevealed, releaseImported, setArrived, setClaimState, setGiveOn, setHow, setNamed, startGroup, unclaimWish, withdrawShare, type GroupState, type OffListInput } from './gifts/gifts';
import { setProfile, type ProfileInput } from './household/profile';
import { setSettings, type SettingsPatch } from './household/settings';
import { callNamesOf, setNickname } from './household/nicknames';
import {
  auditMoves, beforePersonRemoved, veilCelebration, checkCelebrationMove, checkCelebrationRemoval, checkPeopleChange, createDraw, dropLeavers, editDraw, openDraw,
  drawsMoved, removeDraw, runDraw, type DrawInput,
} from './draws/draws';
import { keyring, sealingKeys } from './draws/sealed';
import { asDb } from './db/open';
import { clientKey, clientSeen } from './identity';
import { fastifyRequestOf, type Req } from './router';
import { isId } from './validate';
import { guestViewFor, linkAnswer, publicViewFor, viewFor, type ListFor } from './view/view';
import { answerersOf, answerQuestion, answerWithWish, ask, askersOf, declineQuestion, editAnswer, getQuestion, removeAnswer, removeQuestion, toldOfAnswer, type AnswerTo } from './questions/questions';
import { addIdea, getIdea, removeIdea } from './ideas/ideas';
import { addKidGift, getKidGift, removeKidGift } from './kids/kid-gifts';
import {
  askForLink, checkDisplayName, checkMemberName, createShareLink, keepLink, type Limits, drawLinksOf, drawLinkWriter, settleGuestClaims, endDeviceSessions, forgetLink, getLink, GUEST_COOKIE, GUEST_DAYS, reissueLink, guestGiving, linkUrl, reachOf, revokeLink, sameName, setGuestName,
  LANGUAGE_HEADER, setGuestReading, setLinkReading, startGuestSession, type GuestLink, type Reading,
} from './guests/guests';
import { addGuest, guestLeaves, openDrawAsGuest, openDrawPeopleOf, sealedMates, unrevealedDraws } from './draws/draws';
import { claimFor, revealed, setArrivedFor, setClaimStateFor, setGiveOnFor, setHowFor, unclaimFor } from './gifts/gifts';
import { applyImport, dryRun, type ImportInput } from './import/import';
import { checkAddedCountries, setAddedCountries } from './celebrations/holidays';
import { createEgress, type Egress } from './net/egress';
import { drawStamps, drawsChanged, markRead, type NoticeKind } from './notices/notices';
import { claimLostTold, kidActed, kidDidTold, undoKidDid } from './notices/kid-did';
import { suggestionApprovedTold, suggestionDeclinedTold, UNDO_GRACE_MS, wishApprovedTold, wishDeclinedTold } from './notices/outcomes';
import { due, fixDatesNow, morning } from './jobs/morning';
import { Pusher, subscribe, unsubscribe, type SubscriptionInput } from './push/push';
import { usableVapid } from './push/keys';
import { dropThanksPicture, setThanksPicture, thankRecipients, writeThanks } from './thanks/thanks';
import { dropPicture, fetchPicture, letPhotos, setPicture, shopPictures } from './wishes/pictures';
import { previewLink, shopRules } from './wishes/preview';
import * as t from './db/schema';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { oddDone, relabelOdd } from './money/odd-prices';
import { addWish, approveWish, declineWish, editWish, getWish, orderWishes, removeWish, restoreWish, setHold, type WishInput } from './wishes/wishes';

export { isBirthday } from './celebrations/birthdays';
export type { CelebrationInput, CelebrationPatch } from './celebrations/celebrations';
export type { WishInput } from './wishes/wishes';
export type { ClaimState, GroupState, OffListInput } from './gifts/gifts';
export type { DrawInput } from './draws/draws';
export { MAX_EXCLUSIONS } from './draws/draws';
export { MAX_WISHES } from './wishes/wishes';
export type { ImportInput } from './import/import';
export { MAX_CSV } from './import/import';
export { RESET_FRESH_MINUTES } from './auth/passkeys';

/** What the facade sends out (ADR 0010, 0011): the push queue and the one egress client. Tests pass their own. */
export interface Outside { pusher?: Pusher; egress?: Egress }

/** "Add from a link" (ADR 0011): per person, at most this many pages an hour and one at a time; four at once in all. */
export const PREVIEWS_AN_HOUR = 30;
const PREVIEWS_AT_ONCE = 4;

export function dataFor(cfg: Config, db: Db, outside: Outside = {}) {
  const pusher = outside.pusher ?? new Pusher(db, null);
  const egress = outside.egress ?? createEgress({ enabled: cfg.egress });
  /** The person behind a request (the auth hook has refused requests without one, except on public routes). */
  const me = (r: Req): Person => {
    const c = fastifyRequestOf(r).caller;
    if (!c) throw new Refused(401, 'signed_out');
    return c.person;
  };
  const cookie = (r: Req) => fastifyRequestOf(r).cookies?.[SESSION_COOKIE];
  const publicView = (r: Req) => publicViewFor(db, cfg, fastifyRequestOf(r));
  const admin = (r: Req): Person => {
    const p = me(r);
    if (p.role !== 'admin') throw new Refused(403, 'admins_only');
    return p;
  };
  /** Whoever may hand someone their first sign-in link: an admin, or the parent of a kid. */
  const invites = (r: Req, personId: string): Person => {
    const p = me(r);
    if (p.role !== 'admin' && !managesKid(db, p, mustGetPerson(db, personId))) throw new Refused(403, 'kid_parent_or_admin');
    return p;
  };
  const day = () => today(cfg.timezone);
  /**
   * After a change to gifts, wishes, celebrations or people, what the household has received is rebuilt here, in the
   * changing request (gifts/gifts.ts `revealed`): a person's reading requests then do the same work whatever is
   * hidden from them.
   */
  const changed = <T>(v: T): T => { refreshRevealed(db, day(), cfg.timezone); return v; };
  /** After a change to a draw or a link: a guest's claims they can no longer manage go (review M1), then `changed`. */
  const settled = <T>(v: T): T => { settleGuestClaims(db, keyring(cfg), day(), cfg.timezone); return changed(v); };
  const fresh = (r: Req, minutes?: number) => {
    const s = fastifyRequestOf(r).caller?.session;
    if (!s || !isFresh(s, new Date(), minutes)) throw new Refused(403, 'fresh_sign_in');
  };

  /** The guest behind a guest route's request (the auth hook has refused requests without one). */
  const guestOf = (r: Req): GuestLink => {
    const g = fastifyRequestOf(r).guest;
    if (!g) throw new Refused(401, 'link_gone');
    return g;
  };
  /** Under homerslab, guests reach Keepsake only once its edge promises to let them in (KEEPSAKE_EDGE_GUESTS). */
  const guestsOn = () => { if (!cfg.guestLinks) throw new Refused(409, 'guests_off'); };
  /** Whoever holds a link and no session yet, with the browser's own household session, if any: one the link is not for is refused (H1, defence in depth). */
  const stranger = (r: Req) => {
    guestsOn();
    const req = fastifyRequestOf(r);
    // The edge's other promise: whose try it is. Without a client's address every guest would share one limit.
    if (!clientSeen(cfg, req.socket.remoteAddress, req.headers)) throw new Refused(409, 'guests_off');
    const c = callerOf(cfg, db, req);
    return { req, by: c === 'no-role' ? { id: '', role: 'kid' as const } : c?.person ?? null };
  };
  const viewOf = (r: Req) => viewFor(db, cfg, me(r), fastifyRequestOf(r));

  /** Notices (ADR 0010): made in the changing request, pushed from the queue after it. */
  // The request only hands over what to tell; who is told, and the push, are the queue's (PR #12 review, L6).
  // One durable row per change; who is told is found at the tick (PR #12 review, N-M1).
  const tellLater = (kind: NoticeKind, subjectId: string, o?: { again?: boolean; people?: string[]; notBefore?: string }) => pusher.tell({ kind, subjectId, day: day(), people: o?.people, again: o?.again, notBefore: o?.notBefore });
  /** Something a kid did alone (its audit row): their parents are told at the next tick (slices 4.6a and 4.6b, ADR 0018). */
  const kidDidLater = (auditId: string | null) => { if (auditId) tellLater('kid_did', auditId); };
  /** A kid signed out, or is about to (slice 4.6b): their parents are told, once for one sign-out (`mayLog`). */
  const kidSignedOut = (kid: Pick<Person, 'id'>) => kidDidLater(kidActed(db, kid, 'kid_signed_out', kid.id));
  /** Someone became an admin (Gate re-attack 2, C1): everyone else in the household is told, at the morning batch. */
  const tellNewAdmin = (id: string, by: string) =>
    tellLater('new_admin', id, { people: household(db).map((p) => p.id).filter((p) => p !== id && p !== by) });
  /**
   * A kid's parents changed (slice 1.4): one audit row, the notice's subject, so it can say who did it; told are the
   * newly made parents but whoever made them, and not again while an earlier "made you a parent" of the same kid is
   * still unread (a tick undone and done again is no new push).
   */
  const tellParentsMade = (by: string, kidId: string, made: string[]) => {
    const id = ulid();
    db.insert(t.audit).values({ id, at: new Date().toISOString(), actorId: by, action: 'managers_changed', subjectId: kidId }).run();
    const changes = db.select({ id: t.audit.id }).from(t.audit).where(and(eq(t.audit.subjectId, kidId), eq(t.audit.action, 'managers_changed')));
    // still to be made at the next tick (pending_notice), or made and not read yet
    const pending = new Set(db.select({ people: t.pendingNotice.people }).from(t.pendingNotice)
      .where(and(eq(t.pendingNotice.kind, 'parent_made'), inArray(t.pendingNotice.subjectId, changes))).all()
      .flatMap((x) => (x.people ? (JSON.parse(x.people) as string[]) : [])));
    const unread = (m: string) => pending.has(m) || db.select({ id: t.notice.id }).from(t.notice)
      .where(and(eq(t.notice.personId, m), eq(t.notice.kind, 'parent_made'), isNull(t.notice.readAt), inArray(t.notice.subjectId, changes))).get() !== undefined;
    const told = made.filter((m) => m !== by && !unread(m));
    if (told.length) tellLater('parent_made', id, { people: told });
  };
  pusher.resolve('answered', (id) => askersOf(db, id));
  // Slice 5.6 (ADR 0019): an answer is told at the next tick to everyone who reads it, but those who answer for its
  // person; a named question reaches those who answer at the next tick, as it is delivered at once.
  pusher.resolve('answer_posted', (id) => toldOfAnswer(db, id));
  pusher.resolve('question', (id) => { const q = getQuestion(db, id); return q ? answerersOf(db, q.personId) : []; });
  /**
   * Reset and not confirmed yet (Gate re-attack 2, Q2): the writes on what concerns the people of the person's
   * unrevealed draws answer as if nothing were there, the same 404 for each, and change nothing; otherwise 200 on one
   * wish and 404 on the others would say whom they drew.
   */
  const sealedMate = (p: Person, personId: string) => p.drawsSealedAt !== null && personId !== p.id
    && unrevealedDraws(db, day()).some((d) => d.people.has(p.id) && d.people.has(personId));
  const onWish = (r: Req, wishId: string): Person => {
    const p = me(r);
    const w = getWish(db, wishId);
    if (w && sealedMate(p, w.personId)) throw new Refused(404, 'no_such_wish');
    return p;
  };
  /**
   * An off-list gift (slice 5.5) is a gift of its adder's: changing, removing or picturing one on a draw-mate's list is
   * refused while their draws are sealed, as `onWish` refuses their gifts' writes. Any other wish is as it was.
   */
  const onOffList = (r: Req, wishId: string): Person => {
    const w = getWish(db, wishId);
    return w?.state === 'offlist' ? onWish(r, wishId) : me(r);
  };
  /**
   * Asking, an idea, "Remind me" about someone: refused before anything is written (review of 4.1b, 3) when the caller
   * does not see them (ADR 0018), as for someone not in the household, or is sealed from them.
   */
  const about = (r: Req, personId: string): Person => {
    const p = me(r);
    const them = getPerson(db, personId);
    if (!them || !sees(db, p, them) || sealedMate(p, personId)) throw new Refused(404, 'no_such_person');
    return p;
  };
  /**
   * A write to a celebration, its days or its draw: one the caller does not see (ADR 0018, celebrations/seen.ts) is
   * refused before anything is written, with the 404 of one that does not exist, as its page answers (review of 4.1b,
   * second round, 1).
   */
  const onCelebration = (r: Req, id: string): Person => {
    const p = me(r);
    const c = getCelebration(db, id);
    if (!c || !seesCelebration(db, p, c)) throw new Refused(404, 'no_such_celebration');
    return p;
  };
  pusher.resolve('thanked', (id, on) => thankRecipients(db, id, on, cfg.timezone));
  // "The same person?" (slice 4.5): the kept person's keepers and the admins, while the account still waits.
  pusher.resolve('same_person', (id) => samePersonAsked(db, id));
  // A kid acted alone (slice 4.6a, ADR 0018): their parents at the next tick, the wish's givers at the morning batch.
  pusher.resolve('kid_did', (id, d) => kidDidTold(db, id, d));
  pusher.resolve('claim_lost', (id) => claimLostTold(db, id));
  // Giving together (slice 5.4): whoever a claim's giver added, at the next tick, while they still give it with them.
  pusher.resolve('giving_with', (id) => givingWithTold(db, id));
  // Suggestion outcomes (slice 5.1b, ADR 0019): the suggester at the morning batch, a kid at the next tick.
  pusher.resolve('suggestion_declined', (id) => suggestionDeclinedTold(db, id));
  pusher.resolve('suggestion_approved', (id) => suggestionApprovedTold(db, id));
  pusher.resolve('wish_declined', (id) => wishDeclinedTold(db, id));
  pusher.resolve('wish_approved', (id) => wishApprovedTold(db, id));
  /** A change that may draw names, draw them again or clear them: the draw's people (but whoever did it) are told. */
  // The change and its pending row in one transaction: kept or lost together (PR #12 third review, L3).
  const atomically = <T>(f: () => T): T => db.transaction(() => f());
  // A refused draw keeps what it wrote before refusing (its try, its audit row), as it did outside a transaction; any
  // other failure, and one writing the pending rows, undoes everything (issue #13, 2).
  const drawsTold = <T>(r: Req, f: () => T): T => {
    let refused: { e: Refused } | undefined;
    const v = atomically(() => {
      const before = drawStamps(db);
      let out: T;
      try { out = f(); } catch (e) {
        if (!(e instanceof Refused)) throw e;
        refused = { e };
        return undefined as T;
      }
      const by = me(r).id;
      for (const d of drawsChanged(db, before)) tellLater('draw', d.celebrationId, { again: true, people: d.people.filter((p) => p !== by) });
      return out;
    });
    if (refused) throw refused.e;
    return v;
  };
  const planning = (r: Req, id: string, kind: 'day_asked' | 'day_set' | null, f: (check: (c: Celebration, m: Move) => void) => DayPlan | null) => drawsTold(r, () => {
    const by = me(r);
    const moved: string[] = [];
    const p = f((c, m) => { moved.push(...drawsMoved(db, c, m, day())); });
    auditMoves(db, by, moved);
    if (p && kind) {
      const c = mustGetCelebration(db, id);
      const all = new Set(concerned(db, c, p));
      const to = kind === 'day_asked' ? withParents(db, askedOf(db, c, p)) : [...all];
      tellLater(kind, id, { again: true, people: to.filter((x) => x !== by.id && all.has(x)) });
    }
    settled(0);
  });
  const pictures = shopPictures();
  const previews = { inFlight: new Set<string>(), all: 0, pictures: 0, recent: new Map<string, number[]>() };

  return {
    /**
     * Before every request: what the day brings (gifts whose chosen day has passed) is settled by whoever comes first,
     * so nobody's answer, and no change, still finds yesterday. Done once a day, whatever is due.
     */
    newDay: () => { revealed(db, day(), cfg.timezone); },
    /** The view layer for the request's person. One-off celebrations whose day has passed let go of their wishes first (ADR 0007). */
    view: (r: Req) => {
      const viewer = me(r);
      if (settlePastCelebrations(db, day())) changed(0);
      return viewFor(db, cfg, viewer, fastifyRequestOf(r));
    },
    /** Answers that need no viewer, built for this request. */
    publicView,
    /** GET /auth/session: who this browser is, if anyone. */
    session: (r: Req) => {
      const c = callerOf(cfg, db, fastifyRequestOf(r));
      return c && c !== 'no-role' ? publicView(r).signedIn(c.person.id) : publicView(r).signedOut(cfg.mode === 'standalone' && setupNeeded(db));
    },
    /** The request's person's id and role (for the routes' own checks). */
    me: (r: Req): Readonly<Pick<Person, 'id' | 'role'>> => { const p = me(r); return Object.freeze({ id: p.id, role: p.role }); },
    /** Refuses unless this session signed in with a passkey within `minutes` (an old, stolen cookie cannot). */
    fresh,
    /** The challenge store's key for a request (identity.clientKey, the rate limit's too). */
    clientKey: (r: Req) => { const req = fastifyRequestOf(r); return clientKey(cfg, req.socket.remoteAddress, req.headers); },
    /** The `for` query: a celebration's list, `any`, or nothing (every wish). */
    listFor: (q: unknown): ListFor => {
      const v = (q as { for?: unknown } | undefined)?.for;
      if (v === undefined) return null;
      if (v === 'any') return 'any';
      if (!isId(v) || !getCelebration(db, v)) throw new Refused(400, 'for_celebration_or_any');
      return { celebration: v };
    },
    auth: {
      findInvite: (token: unknown) => findInvite(db, token),
      invitee: (token: unknown) => { const i = findInvite(db, token); return i ? invitePersonOf(db, i) ?? null : null; },
      mayInvite: (r: Req, personId: string) => { invites(r, personId); },
      /** A one-time link from the request's person: for another device of their own, or (admins, a kid's parent) for someone's first passkey. */
      invite: (r: Req, kind: 'self' | 'admin', personId: string) => {
        const p = kind === 'admin' ? invites(r, personId) : me(r);
        if (kind === 'self' && personId !== p.id) throw new Refused(403, 'not_allowed');
        fresh(r);
        // Audited (Gate routes M1): whoever holds an invite link can put a passkey on that account.
        return atomically(() => {
          // A link for another device of one's own carries the lineage of the key signed in with (Gate re-attack 2, C1).
          const key = kind === 'self' ? fastifyRequestOf(r).caller?.session?.passkeyId : null;
          const invitedBy = key ? db.select({ by: t.passkey.invitedBy }).from(t.passkey).where(eq(t.passkey.id, key)).get()?.by ?? null : null;
          // A new link for someone ends the one before it: a link sent astray never outlives its replacement.
          if (kind === 'admin') cancelInvites(db, mustGetPerson(db, personId).id);
          // The page it opens reads in the language of whoever signs in with it: theirs when saved, else its maker's (slice 2.5).
          const language = mustGetPerson(db, personId).language ?? p.language;
          const made = createInvite(db, cfg, { kind, personId: mustGetPerson(db, personId).id, createdBy: p.id, invitedBy, language });
          db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: p.id, action: 'invite_created', subjectId: personId }).run();
          return linkAnswer(fastifyRequestOf(r), made);
        });
      },
      /** An admin, or a kid's parent, ends the sign-in link made for someone; nothing happens when none works. */
      cancelInvite: (r: Req, personId: string) => {
        const by = invites(r, personId);
        const p = mustGetPerson(db, personId);
        atomically(() => {
          if (cancelInvites(db, p.id)) db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: by.id, action: 'invite_cancelled', subjectId: p.id }).run();
        });
      },
      credentialsOf: (personId: string) => credentialsOf(db, personId),
      enrol: (o: { inviteId: string; name?: string; newPersonId?: string }, cred: NewCredential, label: string) => enrol(db, cfg, o, cred, label),
      findPasskey: (id: string) => findPasskey(db, id),
      usedPasskey: (id: string, counter: number) => usedPasskey(db, id, counter),
      /** A sign-in: this browser's earlier session ends, a new one starts. Returns the new cookie's token. */
      signIn: (r: Req, personId: string, passkeyId: string) => {
        endSession(db, cookie(r));
        // A household sign-in ends this browser's guest sessions (review L-2); the route clears the cookie.
        endDeviceSessions(db, fastifyRequestOf(r).cookies?.[GUEST_COOKIE]);
        return createSession(db, personId, passkeyId).token;
      },
      // A kid's sign-out tells their parents (slice 4.6b; 4.6b review, finding 3), from the server where it sees it,
      // standalone: a page that did not call `/me/signing-out` first (an older one) still tells, and one that did tells
      // once (`mayLog`).
      endThisSession: (r: Req) => atomically(() => {
        const s = cfg.mode === 'standalone' ? liveSession(db, cookie(r)) : null;
        const kid = s ? getPerson(db, s.personId) : undefined;
        if (kid?.role === 'kid') kidSignedOut(kid);
        endSession(db, cookie(r));
      }),
      // One's own sign-out everywhere, or a passkey removed: the devices' subscriptions go too, those another's
      // sign-out had kept (Gate re-attack 2, C2). A kid's sign-out everywhere tells their parents (4.6b review, finding 3).
      endMySessions: (r: Req) => atomically(() => {
        const by = me(r);
        if (by.role === 'kid') kidSignedOut(by);
        endAllSessions(db, by.id);
        if (cfg.mode === 'standalone') dropKeptSubscriptions(db, by.id);
      }),
      removeMyPasskey: (r: Req, id: string) => atomically(() => { const p = me(r).id; removePasskey(db, p, id); if (cfg.mode === 'standalone') dropKeptSubscriptions(db, p); }),
      /** A kid's parent or an admin ends someone's sessions. */
      endSessionsOf: (r: Req, personId: string) => {
        const p = mustGetPerson(db, personId);
        const by = me(r);
        if (by.role !== 'admin' && !managesKid(db, by, p)) throw new Refused(403, 'kid_parent_or_admin');
        // Gate re-attack 2, C2: ending someone's sessions silenced their phone before a reset. Never while a reset of
        // them waits; their devices' subscriptions stay (only their own sign-out, a removed passkey or a reset carried
        // out ends those); and they are told who signed them out, at once.
        if (openReset(db, p.id)) throw new Refused(409, 'reset_waits');
        atomically(() => {
          db.update(t.pushSubscription).set({ sessionId: null }).where(eq(t.pushSubscription.personId, p.id)).run();
          endAllSessions(db, p.id);
          const id = ulid();
          db.insert(t.audit).values({ id, at: new Date().toISOString(), actorId: by.id, action: 'sessions_ended', subjectId: p.id }).run();
          tellLater('sessions_ended', id, { people: [p.id] });
        });
      },
      /** An admin with a passkey sign-in of the last RESET_FRESH_MINUTES resets someone's passkeys. */
      /** Asks, or (a second admin's yes, or the asker a day later with one admin) carries out a reset (Gate routes M1). */
      resetPasskeys: (r: Req, personId: string) => {
        const by = admin(r);
        fresh(r, RESET_FRESH_MINUTES);
        resetPasskeys(db, by.id, personId, (kind, id, people) => tellLater(kind, id, { people }), (id) => openDrawPeopleOf(db, id, day()));
        return viewOf(r).passkeyReset(personId);
      },
      /** The person themselves (a device they still have) or any admin calls off a reset that waits. */
      cancelReset: (r: Req, personId: string) => {
        const by = me(r);
        if (by.id !== personId && by.role !== 'admin') throw new Refused(403, 'admins_only');
        fresh(r);
        cancelReset(db, by.id, mustGetPerson(db, personId).id);
      },
      /** On their new device, the person confirms the reset: their draws open to them again. */
      confirmReset: (r: Req) => { fresh(r); confirmReset(db, me(r).id); },
    },
    /** A person's own settings (household/settings.ts): their own, or a person they keep. Returns the person's id. */
    settings: {
      // A kid's own change to whether others read their age tells their parents (slice 4.6b).
      // A new name to go by is refused when it reads like another member's or a guest's (review of 4.7, 1).
      set: (r: Req, personId: string, patch: SettingsPatch) => {
        const by = me(r);
        return setSettings(db, by, personId, patch, kidDidLater, (name, id) => checkDisplayName(db, by, id, name));
      },
    },
    people: {
      /** A name like a guest's the admin sees is refused until confirmed (review L-b). */
      add: (r: Req, i: PersonInput, confirmed: boolean) => {
        const by = admin(r);
        if (!confirmed) checkMemberName(db, by, i.name);
        // Audited (Gate re-attack B1): an admin made for the occasion was how a lone admin found a "second admin".
        return atomically(() => {
          const p = addPerson(db, i);
          db.insert(t.audit).values({ id: ulid(), at: p.createdAt, actorId: by.id, action: 'person_created', subjectId: p.id }).run();
          if (p.role === 'admin') tellNewAdmin(p.id, by.id);
          return p.id;
        });
      },
      /**
       * A child, by any grown-up who says they are the parent or legal guardian (the route refuses without it): the
       * child, their parents (whoever adds them always is one) and their birthday, all or nothing. Audited like anyone added.
       * The child lives in the adder's home when they have one (slice 4.4, ADR 0018), and joins the circles that take new
       * people as anyone new does, but another home.
       */
      addChild: (r: Req, i: { name: string; birthday: string; managerIds: string[] }, confirmed: boolean) => {
        const by = me(r);
        if (by.role === 'kid') throw new Refused(403, 'child_by_grown_up');
        // The other parents named with the child are people the adder sees (ADR 0018, slice 4.1c): anyone else is
        // someone not in the household, as setManagers says of an unknown id.
        const seen = seenBy(db, by);
        if (i.managerIds.some((m) => !seen.has(m))) throw new Refused(400, 'manager_not_in_household');
        if (!confirmed) checkMemberName(db, by, i.name);
        return atomically(() => {
          // the child lives where whoever adds them lives (slice 4.4): in their home, when they have one
          // kept (slice 4.5): no account until a sign-in link of theirs is used (standalone), never under HomersLab
          const p = addPerson(db, { name: i.name, role: 'kid', kept: true }, homeOf(db, by.id)?.id);
          setManagers(db, p.id, [by.id, ...i.managerIds]);
          setBirthday(db, by, p.id, i.birthday, day());
          db.insert(t.audit).values({ id: ulid(), at: p.createdAt, actorId: by.id, action: 'person_created', subjectId: p.id }).run();
          // the other parents named with the child learn they are its parents, as when an admin ticks them (slice 1.4)
          const others = managersOf(db, p.id).filter((m) => m !== by.id);
          if (others.length) tellParentsMade(by.id, p.id, others);
          return changed(p.id);
        });
      },
      /**
       * Someone without an account (slice 4.5), by any grown-up, in both modes: kept by them and the keepers named, who
       * are told as a kid's other parents are. Audited like anyone added.
       */
      addKept: (r: Req, i: KeptInput, confirmed: boolean) => {
        const by = me(r);
        if (by.role === 'kid') throw new Refused(403, 'kept_by_grown_up');
        if (!confirmed) checkMemberName(db, by, i.name);
        return atomically(() => {
          const p = addKept(db, by, i, day());
          db.insert(t.audit).values({ id: ulid(), at: p.createdAt, actorId: by.id, action: 'person_created', subjectId: p.id }).run();
          const others = managersOf(db, p.id).filter((m) => m !== by.id);
          if (others.length) tellParentsMade(by.id, p.id, others);
          return changed(p.id);
        });
      },
      /**
       * "The same person?" Yes (slice 4.5): an admin, by hand too, or one of the kept person's keepers when the account
       * was asked about them. Nobody joins their own account. Audited; what the household received is rebuilt after.
       */
      join: (r: Req, keptId: string, accountId: string) => {
        const by = me(r);
        const kept = getPerson(db, keptId);
        const account = getPerson(db, accountId);
        if (!kept || !sees(db, by, kept)) throw new Refused(404, 'no_such_person');
        if (!answersSame(db, by, kept)) throw new Refused(kept.kept === 1 ? 403 : 409, kept.kept === 1 ? 'join_admins_keepers' : 'join_not_kept');
        // a keeper joins only the account asked about; an admin any account (refused as unknown when not seen: never)
        if (!account || (by.role !== 'admin' && account.joinCandidateOf !== kept.id)) throw new Refused(by.role === 'admin' ? 404 : 409, by.role === 'admin' ? 'no_such_person' : 'join_not_asked');
        if (account.id === by.id) throw new Refused(409, 'join_yourself');
        atomically(() => {
          joinPeople(db, kept.id, account.id);
          db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: by.id, action: 'people_joined', subjectId: kept.id }).run();
        });
        settled(0);
      },
      /** "The same person?" No (slice 4.5): the account is someone else; audited. */
      notSame: (r: Req, keptId: string, accountId: string) => {
        const by = me(r);
        const kept = getPerson(db, keptId);
        if (!kept || !sees(db, by, kept)) throw new Refused(404, 'no_such_person');
        atomically(() => {
          notSamePerson(db, by, kept.id, accountId);
          db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: by.id, action: 'not_same_person', subjectId: accountId }).run();
        });
      },
      /** Under HomersLab people come and go there, but for the kids added here and the people kept here (slice 4.5). */
      isKeptHere: (id: string) => cfg.mode === 'standalone' || keptHere(mustGetPerson(db, id)),
      edit: (r: Req, id: string, patch: Partial<PersonInput>, confirmed: boolean) => {
        const by = admin(r);
        if (patch.name !== undefined && !confirmed && !sameName(mustGetPerson(db, id).name, patch.name)) checkMemberName(db, by, patch.name, id);
        // someone without an account signs in nowhere, so is no admin (slice 4.5)
        if (patch.role === 'admin' && mustGetPerson(db, id).kept === 1) throw new Refused(409, 'kept_not_admin');
        atomically(() => {
          const was = mustGetPerson(db, id).role;
          editPerson(db, id, patch);
          // Audited (Gate routes M1): a demotion before a reset was how "never an admin's passkeys" was got round.
          if (patch.role && patch.role !== was) db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: by.id, action: 'role_changed', subjectId: id }).run();
          if (patch.role === 'admin' && was !== 'admin') tellNewAdmin(id, by.id);
        });
      },
      /** Someone in a drawn draw leaves it first, under the re-draw rules (draws/draws.ts), in the same transaction. */
      remove: (r: Req, id: string) => drawsTold(r, () => {
        const by = admin(r);
        db.transaction((tx) => {
          beforePersonRemoved(asDb(tx), by, id, day(), keyring(cfg));
          removePerson(asDb(tx), id, by.id);
        });
        settled(0);
      }),
      /**
       * A kid's parents, as an admin ticks them (slice 1.4): audited, and whoever is newly made a parent is told (but the
       * admin who did it), so nobody is made a kid's parent without knowing.
       */
      setManagers: (r: Req, kidId: string, ids: string[]) => {
        const by = admin(r);
        atomically(() => {
          const before = new Set(managersOf(db, kidId));
          setManagers(db, kidId, ids);
          const now = managersOf(db, kidId);
          if (now.length === before.size && now.every((m) => before.has(m))) return;
          tellParentsMade(by.id, kidId, now.filter((m) => !before.has(m)));
        });
      },
      /** A birthday, and with it its yearly celebration; in one with a drawn draw the day only moves later, as anywhere. */
      setBirthday: (r: Req, personId: string, birthday: string) => {
        const by = me(r);
        const p = mustGetPerson(db, personId);
        if (!maySetBirthday(db, by, p)) throw new Refused(403, 'birthdate_theirs');
        drawsTold(r, () => {
          const on = birthday.slice(-5);
          const c = birthdayCelebration(db, p, on);
          const moved = c && c.date.slice(5) !== on ? drawsMoved(db, c, { date: `2000-${on}` }, day()) : [];
          // A kid who changes their own birthday tells their parents (slice 4.6b), who may correct it; setting it the
          // first time tells nobody.
          const was = by.role === 'kid' && by.id === p.id ? birthdateOf(db, p.id) : null;
          setBirthday(db, by, p.id, birthday, day());
          if (was !== null && was !== birthdateOf(db, p.id)) kidDidLater(kidActed(db, by, 'birthday_kid_changed', p.id));
          auditMoves(db, by, moved);
          settled(0);
        });
      },
      /** What the request's person calls someone, or (`kidId`) what a kid they decide for calls them (slice 4.7); null forgets it. */
      setNickname: (r: Req, personId: string, name: string | null, kidId: string | null) => { setNickname(db, me(r), personId, name, kidId); },
      setCurrency: (r: Req, code: string | null) => { admin(r); setCurrency(db, code); },
      setPlaceName: (r: Req, name: string | null) => { admin(r); setPlaceName(db, name); },
      /** The countries whose public holiday calendar the admins add (slice 6.2c); the server's own is always read first. */
      setHolidayCountries: (r: Req, codes: readonly string[]) => { admin(r); setAddedCountries(db, cfg, codes, () => fixDatesNow(db, cfg)); },
      /** Refuses a list of those countries that would not be kept (400 `holiday_countries`, 409 `holidays_off`), writing nothing. */
      checkHolidayCountries: (codes: readonly unknown[]) => { checkAddedCountries(cfg, codes); },
      hasPasskey: (id: string) => hasPasskey(db, mustGetPerson(db, id).id),
      /** Whether the request's person manages this kid (as a set manager, or as an admin when none is set). */
      managesKid: (r: Req, kidId: string) => managesKid(db, me(r), mustGetPerson(db, kidId)),
      // A kid's own change tells their parents, once a day, with Undo (slice 4.6b).
      setProfile: (r: Req, personId: string, i: ProfileInput) => { setProfile(db, me(r), personId, i, day(), kidDidLater); },
      /**
       * Before a kid signs out (slice 4.6b): their parents are told. Under homerslab the edge ends the session, where
       * Keepsake does not see it, so the page calls this first; for anyone else it does nothing.
       */
      signingOut: (r: Req) => {
        const by = me(r);
        if (by.role === 'kid') atomically(() => kidSignedOut(by));
      },
    },
    wishes: {
      // `holdForMe`: "I'll get it myself if it's a yes", on a suggestion (slice 5.1c).
      add: (r: Req, personId: string, i: WishInput, holdForMe = false) => changed(addWish(db, me(r), personId, i, holdForMe).id),
      // A wish moved out of a draw guest's reach takes their only-made claim along (review L-a).
      // A kid's change to a listed wish of theirs tells their parents, once a day per wish, with Undo (slice 4.6b).
      // Its suggester may say, or take back, that they get it themselves if it's a yes (slice 5.1c): all or nothing.
      edit: (r: Req, id: string, patch: Partial<WishInput>, holdForMe?: boolean) => {
        atomically(() => {
          const by = onOffList(r, id);
          if (holdForMe !== undefined) setHold(db, by, id, holdForMe);
          if (holdForMe === undefined || Object.keys(patch).length) editWish(db, by, id, patch, day(), kidDidLater);
        });
        settled(0);
      },
      // A kid's removal keeps the wish and its gifts (slice 1.13): nothing of a guest's claim is settled away. Its
      // parents are told at the next tick and its givers at the morning batch (slice 4.6a), both rows written with it.
      // A grown-up's removal of a listed wish tells its givers at the morning batch too (slice 5.1b), one row written
      // with every such removal, gift or not.
      remove: (r: Req, id: string) => changed(removeWish(db, onOffList(r, id), id, (a, byKid) => { if (byKid) tellLater('kid_did', a); tellLater('claim_lost', a); })),
      /**
       * "Put it back" (slice 1.13): a keeper lists a wish a kid removed again; and "Bring back" (slice 5.1a): a declined
       * one waits for a yes again. Either may come back as any time (`settled`).
       */
      restore: (r: Req, id: string) => { restoreWish(db, me(r), id); settled(0); },
      // A yes that lists a wish tells its suggester (at the morning batch) and the kid it waited for (slice 5.1b), and
      // claims it for its suggester when they said they would get it themselves (slice 5.1c, in the same transaction).
      approve: (r: Req, id: string) => { approveWish(db, me(r), id, (kind) => tellLater(kind, id)); changed(0); },
      /**
       * No to a suggestion or a kid's waiting wish (slice 5.1a): kept as declined, with an optional word; on a wish the
       * caller already said no to, the word alone changes (slice 5.1b).
       */
      // A kid's own no tells their parents, who may bring it back (slice 4.6b); the suggester and the kid whose waiting
      // wish it was are told once its Undo is long past (slice 5.1b, notices/outcomes.ts).
      decline: (r: Req, id: string, word: string | null) => changed(declineWish(db, me(r), id, word, (a, to) => {
        if (to === 'parents') tellLater('kid_did', a);
        else tellLater(to === 'suggester' ? 'suggestion_declined' : 'wish_declined', a, { notBefore: new Date(Date.now() + UNDO_GRACE_MS).toISOString() });
      })),
      order: (r: Req, personId: string, ids: string[]) => orderWishes(db, me(r), personId, ids, (id) => viewOf(r).orderable(id)),
    },
    /** "Prices that look like another currency" (slice 3.1, money/odd-prices.ts): admins relabel one, or say the rest are right. */
    oddPrices: {
      relabel: (r: Req, wishId: string, code: string) => { relabelOdd(db, admin(r), wishId, code, viewOf(r).oddIds()); },
      done: (r: Req) => { oddDone(db, admin(r)); },
    },
    /** What givers do (gifts/gifts.ts), as the request's person: each returns the wish's id for the view layer. */
    gifts: {
      claim: (r: Req, wishId: string, quantity: number) => changed(claimWish(db, onWish(r, wishId), wishId, quantity, day()).id),
      /** "I'm bringing something else" (slice 5.5): refused as asking or an idea is for someone unseen or sealed (`about`). */
      bringOffList: (r: Req, personId: string, i: OffListInput) => changed(bringOffList(db, about(r, personId), personId, i, day())),
      /** Bought, given or back, when it is given, how it goes and whether it arrived: all or none. */
      editClaim: (r: Req, wishId: string, p: ClaimPatch) => changed(atomically(() => {
        const by = onWish(r, wishId);
        if (p.how !== undefined) setHow(db, by, wishId, p.how, day());
        if (p.giveOn !== undefined) setGiveOn(db, by, wishId, p.giveOn, day());
        if (p.state !== undefined) setClaimState(db, by, wishId, p.state, day(), cfg.timezone);
        if (p.arrived !== undefined) setArrived(db, by, wishId, p.arrived, day(), cfg.timezone);
        return wishId;
      })),
      /** A keeper of the wish's person says what was posted to them arrived (slice 5.3). */
      arrived: (r: Req, wishId: string) => changed(markArrived(db, onWish(r, wishId), wishId, day(), cfg.timezone).id),
      unclaim: (r: Req, wishId: string) => changed(unclaimWish(db, onWish(r, wishId), wishId, day())),
      /** Giving together (slice 5.4): its giver adds a grown-up, who is told (`giving_with`); the row and its notice together. */
      addWith: (r: Req, wishId: string, personId: string) => changed(atomically(() => {
        const id = addWith(db, onWish(r, wishId), wishId, personId, day());
        if (id) tellLater('giving_with', id);
        return wishId;
      })),
      /** Its giver takes a co-giver off, or a co-giver steps off. */
      removeWith: (r: Req, wishId: string, personId: string) => changed(removeWith(db, onWish(r, wishId), wishId, personId, day())),
      releaseImported: (r: Req, wishId: string) => { releaseImported(db, onWish(r, wishId), wishId); changed(0); },
      setNamed: (r: Req, wishId: string, named: boolean) => changed(setNamed(db, onWish(r, wishId), wishId, named, day()).id),
      startGroup: (r: Req, wishId: string, targetMinor: number, myShareMinor?: number) => changed(startGroup(db, onWish(r, wishId), wishId, targetMinor, myShareMinor, day()).id),
      editGroup: (r: Req, wishId: string, patch: { targetMinor?: number; state?: GroupState }) => changed(atomically(() => editGroup(db, onWish(r, wishId), wishId, patch, day(), (people) => tellLater('target_raised', wishId, { people }))).id),
      endGroup: (r: Req, wishId: string) => changed(endGroup(db, onWish(r, wishId), wishId)),
      chipIn: (r: Req, wishId: string, amountMinor: number) => changed(chipIn(db, onWish(r, wishId), wishId, amountMinor, day()).id),
      withdraw: (r: Req, wishId: string) => changed(withdrawShare(db, onWish(r, wishId), wishId, day())),
    },
    /** A celebration's draw (draws/draws.ts), as the request's person: each returns the celebration's id for the view layer. */
    draws: {
      create: (r: Req, celebrationId: string, i: DrawInput) => createDraw(db, onCelebration(r, celebrationId), celebrationId, i, day()),
      edit: (r: Req, celebrationId: string, patch: Partial<DrawInput>) => { const by = onCelebration(r, celebrationId); return drawsTold(r, () => settled(editDraw(db, by, celebrationId, patch, day(), keyring(cfg)))); },
      remove: (r: Req, celebrationId: string) => settled(removeDraw(db, onCelebration(r, celebrationId), celebrationId, day())),
      run: (r: Req, celebrationId: string) => { const by = onCelebration(r, celebrationId); return drawsTold(r, () => settled(runDraw(db, by, celebrationId, day(), keyring(cfg)))); },
      open: (r: Req, celebrationId: string) => openDraw(db, onCelebration(r, celebrationId), celebrationId, new Date(), keyring(cfg)),
    },
    /** Questions (questions/questions.ts): each returns an id for the view layer, never the asker. */
    questions: {
      // A named one (slice 5.6) reaches those who answer for the person at the next tick: it is delivered at once.
      ask: (r: Req, personId: string, text: string, named = false) => atomically(() => {
        const p = about(r, personId);
        const id = ask(db, cfg.timezone, { personId: p.id, role: p.role }, personId, text, new Date(), { named });
        if (named) tellLater('question', id);
        return id;
      }),
      // Everyone who reads the answer is told at the next tick (slice 5.6, ADR 0019); a "rather not" only its asker, at
      // the morning batch. questions.ts hands the id to the notice only. `again`: an answer deleted and given anew the
      // same day is news again (unread, and a push), not the old notice back as it was (5.6 review).
      answer: (r: Req, id: string, text: string, to?: AnswerTo) => atomically(() => { answerQuestion(db, me(r), id, text, new Date(), () => tellLater('answer_posted', id, { again: true }), to); }),
      decline: (r: Req, id: string) => atomically(() => { declineQuestion(db, me(r), id, new Date(), () => tellLater('answered', id)); }),
      withWish: (r: Req, id: string, i: WishInput) => changed(atomically(() => answerWithWish(db, me(r), id, i, new Date(), () => tellLater('answer_posted', id, { again: true })))),
      // One who answers for its person, or an admin, changes or deletes an answer (slice 5.6); opened to everyone giving,
      // a named answer is news for them as a new answer is, never for its asker, who was told when it was given, on
      // whatever day it is opened (5.6 review).
      editAnswer: (r: Req, id: string, patch: { text?: string; to?: AnswerTo }) => atomically(() => {
        const q = getQuestion(db, id);
        if (q && sealedMate(me(r), q.personId)) throw new Refused(404, 'no_such_question');
        if (editAnswer(db, me(r), id, patch).widened) tellLater('answer_posted', id, { people: toldOfAnswer(db, id).filter((p) => p !== q?.askerId) });
      }),
      removeAnswer: (r: Req, id: string) => atomically(() => {
        const q = getQuestion(db, id);
        if (q && sealedMate(me(r), q.personId)) throw new Refused(404, 'no_such_question');
        removeAnswer(db, me(r), id);
      }),
      remove: (r: Req, id: string) => {
        const q = getQuestion(db, id);
        if (q && sealedMate(me(r), q.personId)) throw new Refused(404, 'no_such_question');
        removeQuestion(db, me(r), id);
      },
    },
    ideas: {
      add: (r: Req, personId: string, text: string) => addIdea(db, about(r, personId), personId, text),
      remove: (r: Req, id: string) => {
        const i = getIdea(db, id);
        if (i && sealedMate(me(r), i.personId)) throw new Refused(404, 'no_such_idea');
        removeIdea(db, me(r), id);
      },
    },
    /** "I'm making or buying something for {name}" (slice 4.6c, kids/kid-gifts.ts): a kid's own note, never a claim. */
    kidGifts: {
      add: (r: Req, personId: string, text: string) => {
        const p = about(r, personId);
        // Only the notes on the kid's own page count toward the 50 (kids/kid-gifts.ts), as view.ts `kidGiftsOf` shows them.
        const [seen, sealed] = [seenBy(db, p), sealedMates(db, p, day())];
        return addKidGift(db, p, personId, text, (id) => seen.has(id) && !sealed(id));
      },
      remove: (r: Req, id: string) => {
        const g = getKidGift(db, id);
        if (g && sealedMate(me(r), g.forId)) throw new Refused(404, 'no_such_kid_gift');
        removeKidGift(db, me(r), id);
      },
    },
    /** Guest links (guests/guests.ts): a new link's address is built here and shown once. */
    links: {
      share: (r: Req, personId: string, label: string, limits?: Limits, reading?: Reading) => {
        guestsOn();
        // Someone the caller does not see (ADR 0018, slice 4.1c) is someone not in the household; who else may make a
        // link (a shared circle with each person on it) is slice 7.7's. Only circles: a link is no write on someone's
        // draw, so a caller whose draws are sealed still makes one for a draw-mate, as before (review of 4.1c, 3).
        const by = me(r);
        const them = getPerson(db, personId);
        if (them && !sees(db, by, them)) throw new Refused(404, 'no_such_person');
        const made = createShareLink(db, by, personId, label, cfg.timezone, limits, undefined, reading);
        return viewOf(r).linkMade(made.id, linkUrl(cfg, made.token, getLink(db, made.id)?.language));
      },
      /** A personal draw link: the guest joins the draw in the same transaction (a re-draw once drawn). */
      invite: (r: Req, celebrationId: string, name: string, reading?: Reading) => {
        const out: { id?: string; token?: string; language?: string | null } = {};
        guestsOn();
        const by = onCelebration(r, celebrationId);
        drawsTold(r, () => { addGuest(db, by, celebrationId, drawLinkWriter(by, celebrationId, name, out, reading), day(), keyring(cfg)); settled(0); });
        return viewOf(r).linkMade(out.id!, linkUrl(cfg, out.token!, out.language));
      },
      /** The language its page opens in and the currency its prices are read in (slice 2.5): whoever manages it. */
      setReading: (r: Req, id: string, reading: Reading) => { setLinkReading(db, me(r), id, reading); return viewOf(r).link(id); },
      revoke: (r: Req, id: string) => drawsTold(r, () => { revokeLink(db, me(r), id, (linkId) => guestLeaves(db, linkId)); settled(0); }),
      /** Longer, on the same address. */
      keep: (r: Req, id: string, limits: Limits) => { guestsOn(); keepLink(db, me(r), id, limits, cfg.timezone); return viewOf(r).link(id); },
      /** A new address for a link (review M-b): the same guest, a new token shown once. */
      reissue: (r: Req, id: string) => {
        // A link left from a standalone past waits for the edge too (Gate routes L5).
        guestsOn();
        const made = reissueLink(db, me(r), id, cfg.timezone);
        return viewOf(r).linkMade(made.id, linkUrl(cfg, made.token, getLink(db, made.id)?.language));
      },
    },
    /** A person's own calendar link (celebrations/calendar.ts): made, changed and ended by them alone. */
    calendar: {
      make: (r: Req, i: FeedInput) => {
        if (!cfg.calendarLinks) throw new Refused(409, 'calendar_links_off');
        return viewOf(r).calendarMade(`${cfg.origin}/api/calendar/${makeFeed(db, me(r), i)}/keepsake.ics`);
      },
      change: (r: Req, i: FeedInput) => { setFeed(db, me(r), i); return viewOf(r).calendar(); },
      stop: (r: Req) => dropFeed(db, me(r)),
      /** What a calendar reads: as whoever made the link, and only its dates. One answer for every link that opens nothing. */
      read: (r: Req, token: string) => {
        const p = cfg.calendarLinks ? calendarReader(db, token) : null;
        if (!p) throw new Refused(404, 'not_found');
        return viewFor(db, cfg, p, fastifyRequestOf(r)).calendarFile();
      },
    },
    /**
     * Circles (household/circles.ts, ADR 0018, slice 4.1c): admins make, change and remove them; an admin or a circle's
     * stewards set who is in it. Each returns the circle's id for the view layer (or nothing).
     */
    circles: {
      add: (r: Req, i: CircleInput) => addCircle(db, me(r), i).id,
      edit: (r: Req, id: string, patch: Partial<CircleInput>) => editCircle(db, me(r), id, patch).id,
      remove: (r: Req, id: string) => { removeCircle(db, me(r), id); },
      setMembers: (r: Req, id: string, members: Member[]) => { setMembers(db, me(r), id, members); },
    },
    /** The sheet import (import/import.ts): admins only, checked there too. */
    imports: {
      dryRun: (r: Req, i: ImportInput) => viewOf(r).importPlan(dryRun(db, admin(r), i)),
      apply: (r: Req, i: ImportInput) => viewOf(r).importDone(changed(applyImport(db, admin(r), i, cfg.timezone, sealingKeys(cfg)))),
    },
    /** What a guest does (ADR 0009), as the request's guest: only on what their link reaches. */
    guest: {
      /** Read again: a change in this request (their name) shows in its answer. */
      view: (r: Req) => { const req = fastifyRequestOf(r); return guestViewFor(db, cfg, getLink(db, guestOf(r).id) ?? guestOf(r), req, req.headers[LANGUAGE_HEADER]); },
      /**
       * A link's token for a session, on up to two devices (review N2): the cookie's token, its age, and the page for that
       * guest. The browser's own guest session of that link goes on; another exchange of an opened link is refused.
       */
      start: (r: Req, key: unknown) => {
        const { req, by } = stranger(r);
        const now = new Date();
        const s = startGuestSession(db, key, day(), now, by, req.cookies?.[GUEST_COOKIE]);
        // The device cookie outlives any one session: it is how this browser opens its links again (review M-a).
        return { cookie: s.device, maxAge: GUEST_DAYS * 86_400, page: guestViewFor(db, cfg, s.link, req, req.headers[LANGUAGE_HEADER]).page() };
      },
      /** "Ask for a new link": whoever may give one is told; the guest hears the same whatever became of it. */
      askForLink: (r: Req, key: unknown) => {
        const { req, by } = stranger(r);
        atomically(() => {
          const asked = askForLink(db, key, day(), by, req.cookies?.[GUEST_COOKIE]);
          if (asked) tellLater('link_asked', asked.id, { people: asked.people });
        });
      },
      signOut: (r: Req) => forgetLink(db, fastifyRequestOf(r).cookies?.[GUEST_COOKIE], guestOf(r).id),
      setName: (r: Req, name: string) => { setGuestName(db, guestOf(r), name); },
      /** The guest's language and currency (slice 2.5): kept on the link, so the server's own words follow. */
      setReading: (r: Req, reading: Reading) => { setGuestReading(db, guestOf(r), reading); },
      openDraw: (r: Req) => openDrawAsGuest(db, guestOf(r).id, new Date(), keyring(cfg)),
      claim: (r: Req, wishId: string, quantity: number) => {
        const g = guestOf(r);
        return changed(claimFor(db, guestGiving(db, g, keyring(cfg), wishId), { guestId: g.id }, quantity).id);
      },
      editClaim: (r: Req, wishId: string, p: ClaimPatch) => changed(atomically(() => {
        const g = guestOf(r);
        const w = guestGiving(db, g, keyring(cfg), wishId);
        if (p.how !== undefined) setHowFor(db, w, { guestId: g.id }, p.how, day());
        if (p.giveOn !== undefined) setGiveOnFor(db, w, { guestId: g.id }, p.giveOn, day());
        if (p.state !== undefined) setClaimStateFor(db, w, { guestId: g.id }, p.state, day(), cfg.timezone);
        if (p.arrived !== undefined) setArrivedFor(db, w, { guestId: g.id }, p.arrived, day(), cfg.timezone);
        return w.id;
      })),
      unclaim: (r: Req, wishId: string) => {
        const g = guestOf(r);
        changed(unclaimFor(db, guestGiving(db, g, keyring(cfg), wishId), { guestId: g.id }));
      },
      ask: (r: Req, text: string) => {
        const g = guestOf(r);
        const reach = reachOf(db, g, keyring(cfg));
        if (!reach) throw new Refused(409, 'open_draw_first');
        return ask(db, cfg.timezone, { guestId: g.id }, reach.personId, text);
      },
    },
    /** Thank-yous (thanks/thanks.ts): the givers are told; who they are never comes back. Returns the wish's id. */
    thanks: {
      say: (r: Req, wishId: string, text: string, image?: string) => {
        const by = me(r);
        atomically(() => {
          const id = writeThanks(db, by, wishId, text, day(), cfg.timezone, image);
          tellLater('thanked', id);
          // A kid's own thank-you tells their parents (slice 4.6b), the same whoever gave.
          if (by.role === 'kid') kidDidLater(kidActed(db, by, 'kid_thanked', id));
        });
        return wishId;
      },
      /** Its photo or drawing (slice 5.7), added, changed or taken off after the words by a grown-up; nobody is told again. */
      picture: (r: Req, wishId: string, image: string) => setThanksPicture(db, me(r), wishId, image, day(), cfg.timezone),
      dropPicture: (r: Req, wishId: string) => dropThanksPicture(db, me(r), wishId, day(), cfg.timezone),
    },
    /** Notices and "Remind me" (ADR 0010): the caller's own only. */
    notices: {
      read: (r: Req, id?: string) => markRead(db, me(r).id, new Date(), id),
      /**
       * "Undo" on a `kid_did` notice of the caller's (slice 4.6b): a kid's change to a listed wish or to their
       * profile is taken back, and the notice is seen. Another's notice, or one of another kind, is a 404.
       */
      undo: (r: Req, id: string) => {
        const by = me(r);
        const n = db.select().from(t.notice).where(and(eq(t.notice.id, id), eq(t.notice.personId, by.id))).get();
        if (!n || n.kind !== 'kid_did') throw new Refused(404, 'no_such_notice');
        atomically(() => { undoKidDid(db, by, n.subjectId); markRead(db, by.id, new Date(), n.id); });
        settled(0);
      },
      /** Reminded `days` before each of this person's celebrations, or not (null). Never about oneself. */
      remind: (r: Req, personId: string, days: number | null) => {
        const by = about(r, personId);
        const p = mustGetPerson(db, personId);
        if (p.id === by.id) throw new Refused(403, 'own_celebration_reminder');
        if (days === null) db.delete(t.reminder).where(and(eq(t.reminder.personId, by.id), eq(t.reminder.aboutId, p.id))).run();
        else db.insert(t.reminder).values({ personId: by.id, aboutId: p.id, days }).onConflictDoUpdate({ target: [t.reminder.personId, t.reminder.aboutId], set: { days } }).run();
      },
      /** The morning batch (jobs/morning.ts), from the scheduler: who was told is woken in the push queue. */
      // Once a day: the batch kinds' notices, and a push to every subscribed device whatever it was told (Gate surprise H1).
      // And the rollover of guests' claims: one no draw or veil covers any more is settled (Gate re-attack R4, Q1).
      morning: (now: Date) => {
        const first = due(db, cfg, now);
        if (first) db.transaction(() => settleGuestClaims(db, keyring(cfg), today(cfg.timezone, now), cfg.timezone));
        morning(db, cfg, now);
        if (first) pusher.batch();
      },
    },
    /** This device's Web Push subscription (push/push.ts): the caller's own; a standalone one ends with this session. */
    push: {
      subscribe: (r: Req, i: SubscriptionInput & { sync?: boolean }) => {
        if (!cfg.egress || !usableVapid(cfg)) throw new Refused(409, 'push_off');
        const c = fastifyRequestOf(r).caller;
        subscribe(db, me(r).id, c?.session?.id ?? null, i, new Date(), { sync: i.sync });
      },
      unsubscribe: (r: Req, endpoint: string) => unsubscribe(db, me(r).id, endpoint),
    },
    /**
     * "Add from a link" (wishes/preview.ts, ADR 0011): a shop's page read through the egress client, for this person
     * only, PREVIEWS_AN_HOUR an hour and one at a time (four at once in all). Nothing is stored.
     */
    preview: async (r: Req, link: string) => {
      const p = me(r);
      const now = Date.now();
      const recent = (previews.recent.get(p.id) ?? []).filter((x) => now - x < 3_600_000);
      if (recent.length >= PREVIEWS_AN_HOUR || previews.inFlight.has(p.id) || previews.all >= PREVIEWS_AT_ONCE) throw new Refused(409, 'preview_too_many');
      previews.recent.set(p.id, [...recent, now]);
      previews.inFlight.add(p.id);
      previews.all++;
      try {
        // KEEPSAKE_EGRESS=off turns it off here too, whatever client is in hand.
        const found = await previewLink(egress, shopRules(cfg), link, currency(db));
        return viewOf(r).preview(found, found.picture ? pictures.issue(p.id, found.picture) : null);
      } finally {
        previews.inFlight.delete(p.id);
        previews.all--;
      }
    },
    /** A wish's picture (wishes/pictures.ts, ADR 0013). */
    pictures: {
      /** The shop's picture a page just read names, for this person's device to draw: at most four at once in all. */
      fromShop: async (r: Req, ticket: string) => {
        if (previews.pictures >= PREVIEWS_AT_ONCE) throw new Refused(409, 'preview_too_many');
        previews.pictures++;
        try { return viewOf(r).shopPicture(await fetchPicture(egress, shopRules(cfg), pictures.take(me(r).id, ticket))); } finally { previews.pictures--; }
      },
      set: (r: Req, wishId: string, image: string, ticket: string | null) => {
        setPicture(db, onOffList(r, wishId), wishId, image, ticket !== null && pictures.was(me(r).id, ticket));
        changed(0);
      },
      drop: (r: Req, wishId: string) => { dropPicture(db, onOffList(r, wishId), wishId); changed(0); },
      letKid: (r: Req, personId: string, allowed: boolean) => letPhotos(db, me(r), personId, allowed),
    },
    celebrations: {
      add: (r: Req, i: CelebrationInput) => changed(addCelebration(db, me(r), i, cfg.timezone).id),
      edit: (r: Req, id: string, patch: CelebrationPatch) => {
        // Decided from the caller first (Gate routes, Info): who may not change it learns nothing of its draw.
        const by = onCelebration(r, id);
        const was = mustGetCelebration(db, id);
        if (!canChange(by, was)) throw new Refused(403, 'celebration_change_not_yours');
        // The form sends back the people it was shown: whom the caller does not see stays in it (review of 4.1b, 1).
        if (patch.people) patch = { ...patch, people: keepUnseen(db, by, patch.people, peopleOf(db, id)) };
        // and who joins in among them (slice 6.1): whom the caller does not see keeps the role they had, and someone is
        // celebrated among those they are shown, whatever the hidden ones' roles (review of 6.1, 1)
        const seen = seenBy(db, by);
        if (patch.joins) patch = { ...patch, joins: keepUnseenJoins(patch.joins, joinersOf(db, id), seen) };
        // Someone in a drawn draw stays in the celebration until the draw changes; a draw not drawn yet lets them go.
        if (patch.people) checkPeopleChange(db, id, patch.people, day());
        checkBirthdayStays(db, id, patch);
        if (patch.people || patch.joins) checkCelebratedShown(db, id, patch, (p) => seen.has(p) || coCelebrant(db, by, p, was, day()));
        // A page loaded before 6.2a (left open, or cached) knows no movable one: it sends `none` with the first date it
        // was shown whenever it only renames one, which would drop its years. The form of 6.2a leaves that date out when
        // it makes one a one-off on it, so only such a page sends it (review of 6.2a, 1).
        if (was.recurrence === 'movable' && patch.recurrence === 'none' && patch.date === was.date) throw new Refused(409, 'movable_page_old');
        // One whose date moves (slice 6.2a) is not made a one-off on a day that has passed: its years and wishes would
        // go at once.
        if (was.recurrence === 'movable' && patch.recurrence === 'none' && (patch.date ?? was.date) < day()) throw new Refused(409, 'movable_once_past');
        // The date a movable one's change corrects is one of its own (the one the form showed).
        checkReplaces(was, patch);
        // A date that has come is never dropped (review of 6.2a, second round): on a movable one's own day its form shows
        // that day, and next year's date typed over it adds next year's; this year's stays, and so do the gifts given for it.
        if (patch.replacesDate !== undefined && patch.replacesDate <= day()) patch = { ...patch, replacesDate: undefined };
        // A birthday's form sends back the name it was shown, in the reader's language and of the people of it the caller
        // sees: Keepsake keeps naming it (review of 4.1b, second round, 2).
        if (patch.name !== undefined && isGivenName(db, id, patch.name, seen, callNamesOf(db, by.id))) patch = { ...patch, name: undefined };
        // A drawn draw's day only moves later (review H2); a move is audited.
        const moved = checkCelebrationMove(db, me(r), id, patch, day());
        drawsTold(r, () => {
          const c = editCelebration(db, me(r), id, patch, cfg.timezone);
          auditMoves(db, me(r), moved);
          // Another zone moves the moment a time already chosen or asked about names (its hour stays, slice 3.8 review,
          // 1): whoever it concerns is told, as when it was chosen or asked, never whom it is hidden from; and audited.
          if (c.timeZone !== was.timeZone) {
            const news = zoneNews(db, c, day());
            for (const [kind, people] of [['day_set', news.set], ['day_asked', news.asked]] as const) {
              const to = people.filter((x) => x !== by.id);
              if (to.length) tellLater(kind, id, { again: true, people: to });
            }
            if (news.set.length || news.asked.length) db.insert(t.audit).values({ id: ulid(), at: new Date().toISOString(), actorId: by.id, action: 'celebration_zone_changed', subjectId: id }).run();
          }
          if (patch.people) dropLeavers(db, id, patch.people);
          settled(0);
        });
      },
      /** "Keep it on this date" (slice 6.2b): the offer to let a yearly one's date move is answered, and not made again. */
      keepDate: (r: Req, id: string) => keepDate(db, onCelebration(r, id), id),
      /**
       * The day to celebrate on (celebrations/days.ts): asked, picked, dropped. Its draws only move later, as when its
       * date changes, and a move is audited; whoever it concerns is told, never whom it is hidden from.
       */
      askDays: (r: Req, id: string, i: PlanInput & { kids: boolean; options: Slot[] }) => { const by = onCelebration(r, id); return planning(r, id, 'day_asked', (check) => askDays(db, by, id, i, day(), check)); },
      pickDay: (r: Req, id: string, i: PlanInput & Slot) => { const by = onCelebration(r, id); return planning(r, id, 'day_set', (check) => pickDay(db, by, id, i, day(), check)); },
      dropDay: (r: Req, id: string, planId: string) => { const by = onCelebration(r, id); return planning(r, id, null, (check) => { dropDay(db, by, id, planId, day(), check); return null; }); },
      answerDays: (r: Req, id: string, planId: string, personId: string | null, answers: { option: string; answer: DayAnswer }[]) => {
        const by = onCelebration(r, id);
        return answerDays(db, by, id, planId, personId ?? by.id, answers, day());
      },
      remindDays: (r: Req, id: string, planId: string) => { const by = onCelebration(r, id); return atomically(() => tellLater('day_asked', id, { again: true, people: remindDays(db, by, id, planId, day()) })); },
      /** Two birthdays on the same day as one celebration, and each their own again. */
      /** One celebration for two birthdays: asked for, or the yes to it (birthdays.ts). */
      merge: (r: Req, id: string, withId: string) => atomically(() => {
        const by = onCelebration(r, id);
        onCelebration(r, withId);
        const told = togetherBirthdays(db, by, id, withId, day());
        // An ask is shown only to whoever sees whose each birthday of the asking one is (view.ts `seenTogether`), so
        // nobody else is pushed for it (review of 4.1c, 1).
        const whose = told?.kind === 'birthday_asked' ? birthdaysIn(db, mustGetCelebration(db, told.id)).map((b) => b.birthdayOf!) : [];
        if (told) tellLater(told.kind, told.id, { again: true, people: told.people.filter((p) => p !== by.id && whose.every((w) => sees(db, mustGetPerson(db, p), mustGetPerson(db, w)))) });
        return changed(undefined);
      }),
      dropAsk: (r: Req, id: string, withId: string) => { const by = onCelebration(r, id); onCelebration(r, withId); dropBirthdayAsk(db, by, id, withId); },
      split: (r: Req, id: string) => { splitBirthdays(db, onCelebration(r, id), id); return changed(undefined); },
      /** A drawn draw before its day goes only under the re-draw rules. */
      remove: (r: Req, id: string) => {
        const by = onCelebration(r, id);
        checkCelebrationRemoval(db, by, id, day());
        checkBirthdayKept(db, id);
        // Its draws go, but a veil of each secret one stays, so gifts made under it stay unnamed (ADR 0004).
        db.transaction((tx) => {
          veilCelebration(asDb(tx), id, day());
          // Its draw links go with it: their guests' claims are settled first (only-made ones go, review M1).
          // (A refused removal rolls this back with it.)
          settleGuestClaims(asDb(tx), keyring(cfg), day(), cfg.timezone, drawLinksOf(asDb(tx), id));
          removeCelebration(asDb(tx), me(r), id);
        });
        return changed(undefined);
      },
    },
  };
}

export type Data = ReturnType<typeof dataFor>;
