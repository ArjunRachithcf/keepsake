// Guests by link (spec §2, ADR 0009): people outside the household never get an account; their link is who they are.
//
// - A share link shows one person's wishes, with what is taken: so another grown-up of the household makes it (for a
//   kid, a parent), never the person. Its address is shown to its maker once, at creation; nobody else ever receives
//   it, and the person's own pages list no link for them. A household session that may not see those gifts (the
//   person, a kid; for a draw link, anyone in that draw) cannot exchange it either.
// - A personal draw link, made by a celebration's host for one named guest, puts that guest in the celebration's draw
//   (draws/draws.ts addGuest: the draw's rules hold with them in it). It opens their own person and that person's list
//   for the celebration, and ends with the draw's day (household time), computed when read.
// - The token (256 bits) travels in the link's #fragment, so no request line or log has it; the browser POSTs it once
//   for a session (__Host-keepsake_guest, HttpOnly, Secure, SameSite=Strict). Both are kept as SHA-256 only. Every failure
//   gets the one answer, and the exchange is rate limited like a sign-in.
// - A link opens on two devices (review N2; two since 2026-12-24, a phone and a computer): each exchange records its
//   device, the second spends the token (review M-a: the cookie __Host-keepsake_guest is the device, and holds the sessions of every link it opened; a request names its link
//   in the X-Keepsake-Link header). A session lasts as long as the link (up to GUEST_DAYS, a browser's limit) unless
//   unused for GUEST_IDLE_DAYS; those devices may exchange the token again, a third is told it was opened on two
//   already. Its maker sees each opening, the guest's page says since when a second device has it, and both are audited:
//   someone who opens a link not meant for them shows to its guest. A link's managers give it a new address (review M-b): a new token on the same
//   row, so a draw guest keeps their place, pair and claims.
// - A share link ends (2026-12-25): at an instant, or after so many opens, whichever comes first, both its maker's choice.
//   An open is one visit: a new session on a device, by a tap on Open; a visit of a counted link ends after VISIT_HOURS
//   unused. The time ends everything at once; the count only new visits. An ended link is not a revoked one: what its
//   guest said they will get stays taken, its maker may keep it longer (same address), and its guest may ask for that.
// - A guest may set their name, claim (then bought, given, back), open their draw and ask a question: nothing else, and
//   only on the one person or draw their link reaches. Revoking a link ends its sessions at once.
import { and, desc, eq, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { ulid } from 'ulid';
import { LANGUAGES, type Language } from '@keepsake/contracts';
import type { Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { hashToken, looksLikeToken, newToken } from '../auth/tokens';
import { celebrationsOfPerson, getCelebration, type Celebration } from '../celebrations/celebrations';
import { addDays, atHour, nextDay, today as todayIn } from '../celebrations/dates';
import { asSeenBy } from '../celebrations/days';
import { Refused } from '../errors';
import { WORDS } from '../words';
import { asThePerson, getPerson, household, managesKid, mustGetPerson, type Person } from '../household/people';
import { seenBy } from '../household/circles';
import { seesGifts } from '../gifts/gifts';
import { dayOfInstant, drawnBy, guestPlace, hostRoleOf, managesDraw, occasionOf, openOwn, participantsOf, unrevealedDraws } from '../draws/draws';
import type { Keyring } from '../draws/sealed';
import { asBefore, getWish, type Wish } from '../wishes/wishes';

export type GuestLink = typeof t.guestLink.$inferSelect;
/**
 * The device cookie (review M-a). __Host- (review R-2): browsers take it only from this very origin over HTTPS, with
 * Path=/ and no Domain, so a sibling subdomain or a plain-HTTP answer cannot plant one.
 */
export const GUEST_COOKIE = '__Host-keepsake_guest';
/** A guest session's longest life: a link's own end comes first (linkWorks); browsers keep a cookie 400 days at most. */
export const GUEST_DAYS = 400;
/** A guest session unused this long ends (review L-2: a session left in a browser nobody uses). */
export const GUEST_IDLE_DAYS = 30;
/** A visit by a link that counts its opens ends after this long unused; otherwise a tab left open would be one open for a month. */
export const VISIT_HOURS = 12;
/** The request header naming the link a guest route is for (one device holds the sessions of several links). */
export const LINK_HEADER = 'x-keepsake-link';
/**
 * The request header saying which language the guest page is shown in (ADR 0015: the device's choice, then the link's,
 * then the browser's), so the words the server writes on it (a birthday's name, "Someone") are in the same language as
 * the page; without one of the five, the link's language.
 */
export const LANGUAGE_HEADER = 'x-keepsake-language';
/** Open share links one person may have. */
export const MAX_SHARE_LINKS = 20; // the message says it
const DAY = 86_400_000;
const ts = () => new Date().toISOString();

const audit = (db: Db, actorId: string, action: 'link_created' | 'link_revoked' | 'link_opened' | 'link_reissued' | 'link_kept' | 'link_asked', id: string) =>
  db.insert(t.audit).values({ id: ulid(), at: ts(), actorId, action, subjectId: id }).run();

/**
 * A link's address: the token in the #fragment, and after a dot the language its page opens in when it has one
 * (`/guest#<token>.fr`, slice 2.5, ADR 0015), so the page is in it before Open. The language stays in the fragment:
 * never in a request line or a log. An address without it (made before 2.5, or for a link without a language) works.
 */
export const linkUrl = (cfg: Pick<Config, 'origin'>, token: string, language?: string | null) =>
  `${cfg.origin}/guest#${token}${language && (LANGUAGES as readonly string[]).includes(language) ? `.${language}` : ''}`;

/** How a link's page reads (slice 2.5): the language it opens in and the currency its prices are read in; null clears one. */
export interface Reading { language?: Language | null; currency?: string | null }

/**
 * The language a new link opens in (ADR 0015: its maker picks it, by default their own): the one asked for (null: none,
 * the device's), else the maker's saved language, else none. Its currency: the one asked for, else the household's (null).
 */
const readingOf = (me: Person, r: Reading = {}) => ({
  language: r.language !== undefined ? r.language : (LANGUAGES as readonly string[]).includes(me.language ?? '') ? me.language : null,
  currency: r.currency ?? null,
});

/** A new link row (with its token's hash) in `db`; returns the id and the token, which is shown once. */
function insertLink(db: Db, v: Pick<GuestLink, 'kind' | 'personId' | 'celebrationId' | 'label' | 'guestName' | 'createdBy'> & Partial<Pick<GuestLink, 'endsAt' | 'maxOpens' | 'language' | 'currency'>>): { id: string; token: string } {
  const token = newToken();
  const id = ulid();
  db.insert(t.guestLink).values({ id, ...v, approvedAt: ts(), tokenHash: hashToken(token), createdAt: ts() }).run();
  return { id, token };
}

/**
 * Who may make a share link to `owner`'s wishes (the link shows what is taken): another grown-up of the household, for
 * a kid one of the kid's parents; never the person themselves (nor an account still asked whether it is them,
 * `asThePerson`), never a kid.
 */
export const sharesFor = (db: Db, me: Person, owner: Person) =>
  me.role !== 'kid' && !asThePerson(me, owner.id) && (owner.role !== 'kid' || managesKid(db, me, owner));

/** How long a share link works and how often it opens, as its maker chooses; `celebration`: a week past the person's next one. */
export const LASTS = ['24h', '7d', '30d', 'celebration', '1y'] as const;
export const OPENS = [1, 3, 5, 10, 20] as const;
export interface Limits { lasts: (typeof LASTS)[number]; opens: number | null }
/** For choosing a gift over some weeks: what a link gets when nothing is said. */
export const USUAL: Limits = { lasts: 'celebration', opens: 20 };

/**
 * The last day of a link that lasts until a week after its person's next celebration (30 days without one), and that
 * celebration. On the day its person knows: a day kept from them is not given away by a link's end.
 */
export const usualEnd = (db: Db, personId: string, today: string) => endOf(comingFor(db, personId, today), today);
const endOf = (coming: { c: Celebration; on: string }[], today: string): { day: string; celebration: Celebration | null } =>
  coming[0] ? { day: addDays(coming[0].on, 7), celebration: coming[0].c } : { day: addDays(today, 30), celebration: null };
/** A person's celebrations from today on, each on its next day as that person knows it, soonest first. */
function comingFor(db: Db, personId: string, today: string): { c: Celebration; on: string }[] {
  return celebrationsOfPerson(db, personId).map((c) => ({ c, on: nextDay(asSeenBy(db, c, personId), today) }))
    .filter((x) => x.on >= today).sort((a, b) => a.on.localeCompare(b.on) || a.c.id.localeCompare(b.c.id));
}
/** How far ahead the make-link sheet looks for a celebration a link would end before (slice 1.5, until 7.2). */
export const SOON_DAYS = 30;
/**
 * usualEnd, and the person's celebrations in the next SOON_DAYS days, soonest first, from one read of their
 * celebrations: the make-link sheet warns when the end its maker chose falls before one of them ("This ends before
 * Christmas"). The same days usualEnd reads, so nothing new is told.
 */
export function shareEnds(db: Db, personId: string, today: string): { day: string; celebration: Celebration | null; soon: { c: Celebration; on: string }[] } {
  const coming = comingFor(db, personId, today);
  return { ...endOf(coming, today), soon: coming.filter((x) => x.on <= addDays(today, SOON_DAYS)) };
}
/** When a link made (or kept) now ends: 24 hours to the minute, everything else at the end of a day, household time. */
function endsAtFor(db: Db, tz: string, personId: string, lasts: Limits['lasts'], now: Date): string {
  if (lasts === '24h') return new Date(now.getTime() + DAY).toISOString();
  const today = todayIn(tz, now);
  const last = lasts === 'celebration' ? usualEnd(db, personId, today).day : addDays(today, { '7d': 7, '30d': 30, '1y': 365 }[lasts]);
  return atHour(addDays(last, 1), 0, tz).toISOString();
}
/** Why a link opens nothing new, though nobody revoked it: its time is up, or its opens are. */
export const endedBy = (l: GuestLink, now = new Date()): 'time' | 'opens' | null =>
  l.endsAt !== null && l.endsAt <= now.toISOString() ? 'time' : l.maxOpens !== null && l.opensUsed >= l.maxOpens ? 'opens' : null;

/** A share link to a person's wishes, by another grown-up (a kid's: a parent). The token is shown to its maker once. */
export function createShareLink(db: Db, me: Person, personId: string, label: string, tz: string, limits: Limits = USUAL, now = new Date(), reading?: Reading): { id: string; token: string } {
  const owner = mustGetPerson(db, personId);
  if (!sharesFor(db, me, owner)) throw new Refused(403, owner.role === 'kid' ? 'share_kid_parent' : 'share_other_grown_up');
  const open = db.select().from(t.guestLink).where(and(eq(t.guestLink.personId, owner.id), isNull(t.guestLink.revokedAt))).all().filter((l) => endedBy(l, now) !== 'time').length;
  if (open >= MAX_SHARE_LINKS) throw new Refused(409, 'links_full');
  const made = insertLink(db, { kind: 'share', personId: owner.id, celebrationId: null, label: label.trim(), guestName: null, createdBy: me.id, endsAt: endsAtFor(db, tz, owner.id, limits.lasts, now), maxOpens: limits.opens, ...readingOf(me, reading) });
  audit(db, me.id, 'link_created', made.id);
  return made;
}

/**
 * Letters of other scripts that draw like a Latin one, the way UTS #39's skeleton folds them (Gate re-attack, and the
 * second: whole-word Cyrillic such as "Сам", Armenian, Cherokee): Cyrillic, Greek, Armenian and Cherokee look-alikes,
 * a few Latin ones (dotless i, script a and g), and digits that pass for letters. A small table, not all of Unicode. Capitals that
 * lower to a letter that no longer looks Latin (Cyrillic В, Н, М, Т, К; Greek Η, Ν, Β, Μ, Ρ…) fold before lowering.
 */
const LOOKS_UPPER: Record<string, string> = Object.fromEntries([...'АAВBЕEЅSІIЈJКKМMНHОOРPСCТTУYХXҮYԚQԜWΑAΒBΕEΖZΗHΙIΚKΜMΝNΟOΡPΤTΥYΧXՕOՍUԼLᎪAᏴBᏟCᎠDᎬEᏀGᎻHᎫJᏦKᏞLᎷMᏢPᎡRᏚSᎢTᏙVᏔWᏃZ'.matchAll(/(.)(.)/gu)].map((m) => [m[1], m[2]]));
const LOOKS_LOWER: Record<string, string> = Object.fromEntries([...'аaеeоoрpсcуyхxѕsіiјjһhӏlүyԁdԛqԝwмmкkтtвbнhпnгrοoιiαaνvρpυuκkօoսuոnհhցgզqıiɑaɡg0o1l'.matchAll(/(.)(.)/gu)].map((m) => [m[1], m[2]]));
/** The letters a name shows: case, accents, apostrophes, spacing, characters that show nothing (review L-b) and look-alikes aside. */
export function nameSkeleton(s: string): string {
  // Apostrophes fold to one: "Quelqu'un" typed with a straight one reads as the stored "Quelqu’un".
  const bare = s.normalize('NFKD').replace(/[\p{M}\p{Default_Ignorable_Code_Point}]/gu, '').replace(/[‘’ʼʹ′`´]/gu, "'").replace(/\s+/g, ' ').trim();
  // A capital I between a letter and a small one reads as an l ("AIex"); "Ian" and "ROBIN" keep their i.
  const upper = [...bare].map((c, i, all) => (c === 'I' && /\p{L}/u.test(all[i - 1] ?? '') && /\p{Ll}/u.test(all[i + 1] ?? '') ? 'l' : LOOKS_UPPER[c] ?? c)).join('');
  return [...upper.toLocaleLowerCase('en')].map((c) => LOOKS_LOWER[c] ?? c).join('');
}
/** A name as compared with the household's: the same letters as nameSkeleton shows them. */
export const sameName = (a: string, b: string) => nameSkeleton(a) === nameSkeleton(b);
/**
 * Whether a name reads as one of these people's: a person nobody named reads as "Someone" in every language
 * (words.ts), so while one is there each of those words is theirs too. The name someone goes by in Keepsake (slice 4.7)
 * is read by everyone in its place, guests too, so it is theirs as well (review of 4.7, 1).
 */
function likeAPerson(people: readonly { name: string; displayName: string | null }[], name: string): boolean {
  return people.some((p) => (p.name === '' ? LANGUAGES.some((l) => sameName(WORDS[l].someone, name)) : sameName(p.name, name))
    || (!!p.displayName && sameName(p.displayName, name)));
}
/** Everyone's names, as likeAPerson compares them. */
const namesOf = (db: Db) => db.select({ id: t.person.id, name: t.person.name, displayName: t.person.displayName }).from(t.person).all();
/**
 * A guest's name never passes for someone of the household (review M2): their claims would read as that person's.
 * `by`: the host naming a draw guest, against the people they see (ADR 0018, slice 4.1c), so that typing names never
 * tells them who else is in the family; a guest naming themselves, against everyone (a guest sees nobody's list).
 */
function checkGuestName(db: Db, name: string, by?: Pick<Person, 'id' | 'role'>): void {
  const seen = by ? seenBy(db, by) : null;
  if (likeAPerson(namesOf(db).filter((p) => !seen || seen.has(p.id)), name)) {
    throw new Refused(409, 'guest_name_household');
  }
}

/**
 * The other way round (review L-b): a new member, or a new name, like a guest's that the caller already sees (the
 * guests of links they manage, so nobody learns of a link to their own wishes) is refused until confirmed.
 */
export function checkMemberName(db: Db, me: Person, name: string, self?: string): void {
  const like = memberNameLike(db, me, name, self);
  if (like) throw new Refused(409, like);
}

function memberNameLike(db: Db, me: Person, name: string, self?: string): 'member_name_like' | 'member_name_guest_like' | null {
  // A member named like another (case, accents and characters that show nothing aside) reads as them (Gate routes L6):
  // another the caller sees (ADR 0018, slice 4.1c), so the refusal never tells of someone in a circle they are not in.
  const seen = seenBy(db, me);
  if (likeAPerson(namesOf(db).filter((p) => p.id !== self && seen.has(p.id)), name)) return 'member_name_like';
  const guests = db.select().from(t.guestLink).where(isNull(t.guestLink.revokedAt)).all().filter((l) => managesLink(db, me, l));
  if (guests.some((l) => [l.guestName, l.kind === 'draw' ? l.label : null].some((g) => g && sameName(g, name)))) return 'member_name_guest_like';
  return null;
}

/**
 * The name someone goes by in Keepsake (slice 4.7), chosen by them or their keeper (`me`), against the same names a new
 * member's is (review of 4.7, 1): everyone reads it, guests too, so one like another member's or a guest's would pass
 * for them, the way an admin's rename would. No confirming: an admin's confirm is an admin's to give, and a display name
 * is any member's; their own name (or one that tells them apart) is always theirs to go by.
 */
export function checkDisplayName(db: Db, me: Person, personId: string, name: string): void {
  if (memberNameLike(db, me, name, personId)) throw new Refused(409, 'display_name_like');
}

/** A personal draw link's row, written inside draws.addGuest's transaction. */
export function drawLinkWriter(me: Person, celebrationId: string, name: string, out: { id?: string; token?: string; language?: string | null }, reading?: Reading) {
  return (tx: Db) => {
    checkGuestName(tx, name, me);
    const r = readingOf(me, reading);
    const made = insertLink(tx, { kind: 'draw', personId: null, celebrationId, label: name.trim(), guestName: name.trim(), createdBy: me.id, ...r });
    out.language = r.language;
    audit(tx, me.id, 'link_created', made.id);
    Object.assign(out, made);
    return made.id;
  };
}

export const getLink = (db: Db, id: string) => db.select().from(t.guestLink).where(eq(t.guestLink.id, id)).get();

/** The last day a draw link works (its draw's day, household time), or null when it has no draw. */
export function lastDayOf(db: Db, l: GuestLink): string | null {
  if (l.kind !== 'draw') return null;
  const place = guestPlace(db, l.id);
  return place ? occasionOf(place.c, place.d) : null;
}
/** Whether a link opens anything now: not revoked, its time not up, and (a draw link) in a draw whose day has not ended. */
export function linkWorks(db: Db, l: GuestLink, today: string, now = new Date()): boolean {
  if (l.revokedAt || !l.approvedAt || endedBy(l, now) === 'time') return false;
  if (l.kind === 'share') return true;
  const last = lastDayOf(db, l);
  return last !== null && today <= last;
}

/**
 * Who sees a link in their list and may revoke it: a share link, its maker and admins, but never the person it shares
 * (an admin included) nor a kid; a kid's share link, the kid's current parents (review L-c: when the parents change,
 * its links go with the kid) and admins; a draw link, the draw's host and admins. Nobody ever gets its token again.
 */
export function managesLink(db: Db, me: Person, l: GuestLink): boolean {
  if (me.role === 'kid') return false;
  if (l.kind === 'share') {
    if (!l.personId || asThePerson(me, l.personId)) return false;
    if (me.role === 'admin') return true;
    const owner = getPerson(db, l.personId);
    return owner?.role === 'kid' ? managesKid(db, me, owner) : l.createdBy === me.id;
  }
  if (me.role === 'admin') return true;
  const c = l.celebrationId ? getCelebration(db, l.celebrationId) : undefined;
  return Boolean(c && managesDraw(me, c, hostRoleOf(db, c)));
}

/** The links the caller manages, revoked ones too (newest first). */
export function linksFor(db: Db, me: Person): GuestLink[] {
  return db.select().from(t.guestLink).orderBy(desc(t.guestLink.createdAt), desc(t.guestLink.id)).all()
    .filter((l) => managesLink(db, me, l));
}

function managed(db: Db, me: Person, id: string): GuestLink {
  const l = getLink(db, id);
  if (!l || l.revokedAt || !managesLink(db, me, l)) throw new Refused(404, 'no_such_link');
  return l;
}

/** Who stopped a link: the actor of its latest `link_revoked` audit row; null when nobody did (or its draw took it). */
export function revokedBy(db: Db, l: GuestLink): string | null {
  if (!l.revokedAt) return null;
  return db.select({ by: t.audit.actorId }).from(t.audit).where(and(eq(t.audit.subjectId, l.id), eq(t.audit.action, 'link_revoked')))
    .orderBy(desc(t.audit.at), desc(t.audit.id)).get()?.by ?? null;
}

/** Revoked: its sessions end now. A draw guest leaves a draw not drawn yet; once drawn they stay in it (ADR 0009). */
export function revokeLink(db: Db, me: Person, id: string, leave: (linkId: string) => void): void {
  const l = managed(db, me, id);
  db.transaction((tx) => {
    tx.update(t.guestLink).set({ revokedAt: ts() }).where(eq(t.guestLink.id, l.id)).run();
    tx.delete(t.guestSession).where(eq(t.guestSession.linkId, l.id)).run();
    audit(tx as unknown as Db, me.id, 'link_revoked', l.id);
  });
  if (l.kind === 'draw') leave(l.id);
}

/** How many gifts a link's guest said they will get, and has not given yet. */
export const takenBy = (db: Db, id: string): number => db.select().from(t.claim).where(and(eq(t.claim.guestId, id), ne(t.claim.state, 'given'))).all().length;

/** Refuses whoever could not make this link now, with the refusal making it would get. */
function mayMake(db: Db, me: Person, l: GuestLink): void {
  if (l.kind === 'share') {
    const owner = mustGetPerson(db, l.personId!);
    if (!sharesFor(db, me, owner)) throw new Refused(403, owner.role === 'kid' ? 'share_kid_parent' : 'share_other_grown_up');
  } else {
    const c = getCelebration(db, l.celebrationId!);
    if (!c || !managesDraw(me, c, hostRoleOf(db, c))) throw new Refused(403, 'draw_host_only');
  }
}

/** Keeps a share link longer: a new time and all its opens again, on the same address, devices and claims. By whoever may make it now. */
export function keepLink(db: Db, me: Person, id: string, limits: Limits, tz: string, now = new Date()): void {
  const l = managed(db, me, id);
  mayMake(db, me, l);
  if (l.kind !== 'share') throw new Refused(409, 'draw_link_ends');
  db.transaction((tx) => {
    tx.update(t.guestLink).set({ endsAt: endsAtFor(tx as unknown as Db, tz, l.personId!, limits.lasts, now), maxOpens: limits.opens, opensUsed: 0, askedOn: null }).where(eq(t.guestLink.id, l.id)).run();
    audit(tx as unknown as Db, me.id, 'link_kept', l.id);
  });
}

/**
 * The language a link's page opens in and the currency its prices are read in (slice 2.5), changed by whoever manages
 * it (as for stopping it); only the fields given. The address already sent keeps the language it carries until Open;
 * once opened, the page follows the link's.
 */
export function setLinkReading(db: Db, me: Person, id: string, r: Reading): void {
  const l = managed(db, me, id);
  if (r.language === undefined && r.currency === undefined) return;
  db.update(t.guestLink).set({ ...(r.language !== undefined ? { language: r.language } : {}), ...(r.currency !== undefined ? { currency: r.currency } : {}) })
    .where(eq(t.guestLink.id, l.id)).run();
}

/**
 * A new address for a link (review M-b): a new token on the same row, opened by nobody yet, its sessions ended. A draw
 * guest keeps their place in the draw, their pair and their claims; whoever held the old address is out. Audited; the
 * token is shown once, as at creation. Only whoever may make that link now (fourth review, R-1): a share link, the
 * creation rule (another grown-up; a kid's, the kid's parents); a draw link, whoever runs the draw (its host, an admin
 * only when it has no host). Listing and revoking stay with managesLink: an admin in a draw may revoke, never reissue.
 * The refusal is the one making the link would get.
 */
export function reissueLink(db: Db, me: Person, id: string, tz: string, now = new Date()): { id: string; token: string } {
  const l = managed(db, me, id);
  mayMake(db, me, l);
  const token = newToken();
  db.transaction((tx) => {
    // When the address that ends was last used (opened, or a page read with it), for the guest's new page to show.
    const used = [l.openedAt, l.secondAt, ...tx.select({ at: t.guestSession.lastSeenAt }).from(t.guestSession).where(eq(t.guestSession.linkId, l.id)).all().map((x) => x.at)]
      .filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
    tx.update(t.guestLink).set({ tokenHash: hashToken(token), openedAt: null, openedBy: null, secondAt: null, secondBy: null, reissuedAt: ts(), reissueCount: l.reissueCount + 1, earlierLastUsedAt: used,
      // All its opens again, and time as for a new one if its own was up: an address that opens nothing helps nobody.
      opensUsed: 0, askedOn: null, ...(endedBy(l, now) === 'time' ? { endsAt: endsAtFor(tx as unknown as Db, tz, l.personId!, USUAL.lasts, now) } : {}) }).where(eq(t.guestLink.id, l.id)).run();
    tx.delete(t.guestSession).where(eq(t.guestSession.linkId, l.id)).run();
    audit(tx as unknown as Db, me.id, 'link_reissued', l.id);
  });
  return { id: l.id, token };
}

// --- The guest's side -----------------------------------------------------------------------------------------------

const UNKNOWN = () => new Refused(401, 'link_gone');
const GONE = () => new Refused(410, 'link_ended');
const OPENED = () => new Refused(409, 'link_two_devices');

/**
 * Whether a household member may hold a guest session of this link (defence in depth: they never receive the token
 * of a link they may not open): a share link, someone who sees gifts on its person's wishes; a draw link, a grown-up
 * who is not in that draw (its pairs and the gifts between its people stay secret from them).
 */
export function mayOpenAsGuest(db: Db, p: Pick<Person, 'id' | 'role'> & { joinCandidateOf?: string | null }, l: GuestLink): boolean {
  if (p.role === 'kid') return false;
  if (l.kind === 'share') return Boolean(l.personId) && seesGifts(p, { personId: l.personId! });
  const place = guestPlace(db, l.id);
  return !place || !participantsOf(db, [place.d.id]).some((x) => x.personId === p.id);
}

type GuestSession = typeof t.guestSession.$inferSelect;
const deviceOf = (cookie: string | undefined) => (looksLikeToken(cookie) ? hashToken(cookie) : null);

/** The open session of a link on a device (one past its end or idle too long is deleted; use is noted once a minute). */
function sessionFor(db: Db, device: string | null, linkId: unknown, now: Date): GuestSession | null {
  if (!device || typeof linkId !== 'string') return null;
  const s = db.select().from(t.guestSession).where(and(eq(t.guestSession.deviceHash, device), eq(t.guestSession.linkId, linkId))).get();
  if (!s) return null;
  const idle = getLink(db, linkId)?.maxOpens == null ? GUEST_IDLE_DAYS * DAY : VISIT_HOURS * 3_600_000;
  if (s.expiresAt <= now.toISOString() || now.getTime() - new Date(s.lastSeenAt).getTime() > idle) {
    db.delete(t.guestSession).where(eq(t.guestSession.id, s.id)).run();
    return null;
  }
  if (now.getTime() - new Date(s.lastSeenAt).getTime() > 60_000) db.update(t.guestSession).set({ lastSeenAt: now.toISOString() }).where(eq(t.guestSession.id, s.id)).run();
  return s;
}

const newSession = (db: Db, linkId: string, device: string, now: Date) => {
  const expiresAt = new Date(now.getTime() + GUEST_DAYS * DAY);
  db.insert(t.guestSession).values({ id: ulid(), linkId, deviceHash: device, createdAt: now.toISOString(), lastSeenAt: now.toISOString(), expiresAt: expiresAt.toISOString() }).run();
  return expiresAt;
};

/** One of a link's opens, taken in one statement, so two taps at once never both take the last. */
function takeOpen(db: Db, linkId: string): void {
  const r = db.update(t.guestLink).set({ opensUsed: sql`${t.guestLink.opensUsed} + 1` })
    .where(and(eq(t.guestLink.id, linkId), or(isNull(t.guestLink.maxOpens), lt(t.guestLink.opensUsed, t.guestLink.maxOpens)))).run();
  if (r.changes !== 1) throw GONE();
}

/**
 * A link's exchange on a new device (review N2): the first, else the second, each taken in one statement (set only
 * while unset, so a stale read can never open it a third time). Records the device and audits it; the first ends any
 * session the link still had.
 */
export function openLink(db: Db, l: GuestLink, device: string, now: Date, actorId: string, earlier: string | null = null): Date {
  return db.transaction((tx) => {
    const first = tx.update(t.guestLink).set({ openedAt: now.toISOString(), openedBy: device }).where(and(eq(t.guestLink.id, l.id), isNull(t.guestLink.openedAt))).run().changes === 1;
    if (!first && tx.update(t.guestLink).set({ secondAt: now.toISOString(), secondBy: device }).where(and(eq(t.guestLink.id, l.id), isNull(t.guestLink.secondAt))).run().changes !== 1) throw OPENED();
    takeOpen(tx as unknown as Db, l.id);
    // The device gets a fresh value (review R-2): what it held before (`earlier`, maybe planted) moves over with its
    // sessions and the links it opened, and opens nothing any more.
    if (earlier) {
      tx.update(t.guestSession).set({ deviceHash: device }).where(eq(t.guestSession.deviceHash, earlier)).run();
      tx.update(t.guestLink).set({ openedBy: device }).where(eq(t.guestLink.openedBy, earlier)).run();
      tx.update(t.guestLink).set({ secondBy: device }).where(eq(t.guestLink.secondBy, earlier)).run();
    }
    if (first) tx.delete(t.guestSession).where(eq(t.guestSession.linkId, l.id)).run();
    audit(tx as unknown as Db, actorId, 'link_opened', l.id);
    return newSession(tx as unknown as Db, l.id, device, now);
  });
}

/** Whether a device opened the link: one of its two. */
const holds = (l: GuestLink, device: string | null): boolean => device !== null && (l.openedBy === device || l.secondBy === device);
/** A link by its token, or, for a device that holds it, by its id. */
function linkBy(db: Db, key: unknown, device: string | null): GuestLink | undefined {
  if (looksLikeToken(key)) return db.select().from(t.guestLink).where(eq(t.guestLink.tokenHash, hashToken(key))).get();
  const id = key && typeof key === 'object' ? (key as { link?: unknown }).link : null;
  const l = typeof id === 'string' ? getLink(db, id) : undefined;
  return l && holds(l, device) ? l : undefined;
}
/** Whether a link still stands for its guest, ended or not: not revoked, and a draw link up to its draw's day. */
const standsFor = (db: Db, l: GuestLink, today: string): boolean => linkWorks(db, { ...l, endsAt: null }, today);

/**
 * A link's token for a session, on up to two devices (review N2, M-a). One answer for every failure, also to a household
 * member it is not for (`by`, the browser's own household session, if any). After those: a device that opened it
 * (`deviceCookie`, the browser's __Host-keepsake_guest) opens it again; another one is its first or second (openLink),
 * and gets a fresh value; a third is told so. Each visit it starts takes one of the link's opens; one still on is free.
 * After its visit ended, a device that holds the link may name it (`{ link }`) instead of its token, which its page no
 * longer has. A link that ended says so (410), after everything the one answer covers. Returns the device cookie and the link.
 */
export function startGuestSession(db: Db, key: unknown, today: string, now = new Date(), by?: Pick<Person, 'id' | 'role'> | null, deviceCookie?: string): { device: string; expiresAt: Date; link: GuestLink } {
  const held = deviceOf(deviceCookie);
  const l = linkBy(db, key, held);
  if (!l || !standsFor(db, l, today) || (by && !mayOpenAsGuest(db, by, l))) throw UNKNOWN();
  const ended = endedBy(l, now);
  if (ended === 'time') throw GONE();
  if (holds(l, held)) {
    const s = sessionFor(db, held, l.id, now);
    if (s) return { device: deviceCookie!, expiresAt: new Date(s.expiresAt), link: l };
    const expiresAt = db.transaction((tx) => { takeOpen(tx as unknown as Db, l.id); return newSession(tx as unknown as Db, l.id, held!, now); });
    return { device: deviceCookie!, expiresAt, link: getLink(db, l.id)! };
  }
  if (ended) throw GONE();
  // A new device: always a value of the server's own (review R-2: a planted one is never kept).
  const cookie = newToken();
  const device = hashToken(cookie);
  const expiresAt = openLink(db, l, device, now, by?.id ?? l.id, held);
  return { device: cookie, expiresAt, link: getLink(db, l.id)! };
}

/** The guest behind a request: the device's open session of the named link, a link that still works. */
export function liveGuest(db: Db, deviceCookie: string | undefined, linkId: unknown, today: string, now = new Date()): GuestLink | null {
  const s = sessionFor(db, deviceOf(deviceCookie), linkId, now);
  if (!s) return null;
  const l = getLink(db, s.linkId);
  return l && linkWorks(db, l, today, now) ? l : null;
}

/** Whether a device's request names a link it holds that has ended: its page may then say so, and offer to ask. */
export function endedOn(db: Db, deviceCookie: string | undefined, linkId: unknown, today: string, by?: Pick<Person, 'id' | 'role'> | null, now = new Date()): boolean {
  const l = typeof linkId === 'string' ? linkBy(db, { link: linkId }, deviceOf(deviceCookie)) : undefined;
  return Boolean(l && standsFor(db, l, today) && endedBy(l, now) && !(by && !mayOpenAsGuest(db, by, l)));
}

/**
 * A guest asks for a new link: one that ended, or that two other devices opened. Once a day a link; whoever may give
 * them more is told (returned here, for the notice). Nothing says whether it did: the answer is the same for every key.
 */
export function askForLink(db: Db, key: unknown, today: string, by?: Pick<Person, 'id' | 'role'> | null, deviceCookie?: string, now = new Date()): { id: string; people: string[] } | null {
  const held = deviceOf(deviceCookie);
  const l = linkBy(db, key, held);
  if (!l || !standsFor(db, l, today) || (by && !mayOpenAsGuest(db, by, l))) return null;
  if (!endedBy(l, now) && !(l.openedBy && l.secondBy && !holds(l, held))) return null;
  if (db.update(t.guestLink).set({ askedOn: today }).where(and(eq(t.guestLink.id, l.id), or(isNull(t.guestLink.askedOn), ne(t.guestLink.askedOn, today)))).run().changes !== 1) return null;
  audit(db, l.id, 'link_asked', l.id);
  const managers = household(db).filter((p) => managesLink(db, p, l));
  const owner = l.personId ? getPerson(db, l.personId) : undefined;
  const maker = managers.filter((p) => p.id === l.createdBy);
  const parents = owner?.role === 'kid' ? managers.filter((p) => managesKid(db, p, owner)) : [];
  return { id: l.id, people: (maker.length ? maker : parents.length ? parents : managers).map((p) => p.id) };
}

/** The device's session of one link ends (review N1: a household session it is not for came along). */
export function endGuestSession(db: Db, deviceCookie: string | undefined, linkId: string): void {
  const device = deviceOf(deviceCookie);
  if (device) db.delete(t.guestSession).where(and(eq(t.guestSession.deviceHash, device), eq(t.guestSession.linkId, linkId))).run();
}

/** "Forget this link on this device": its session ends and this device holds the link no more (its other one still does). */
export function forgetLink(db: Db, deviceCookie: string | undefined, linkId: string): void {
  const device = deviceOf(deviceCookie);
  if (!device) return;
  db.transaction((tx) => {
    tx.delete(t.guestSession).where(and(eq(t.guestSession.deviceHash, device), eq(t.guestSession.linkId, linkId))).run();
    tx.update(t.guestLink).set({ openedBy: null }).where(and(eq(t.guestLink.id, linkId), eq(t.guestLink.openedBy, device))).run();
    tx.update(t.guestLink).set({ secondBy: null }).where(and(eq(t.guestLink.id, linkId), eq(t.guestLink.secondBy, device))).run();
  });
}

/** A household sign-in in this browser (review L-2): every guest session of its device ends (the cookie is cleared). */
export function endDeviceSessions(db: Db, deviceCookie: string | undefined): void {
  const device = deviceOf(deviceCookie);
  if (device) db.delete(t.guestSession).where(eq(t.guestSession.deviceHash, device)).run();
}

/**
 * The guest's own choice of language and currency (slice 2.5, `PATCH /api/guest`): kept on the link, so the words the
 * server writes for them (a birthday's name, "Someone") follow, on both its devices. Only the fields given.
 */
export function setGuestReading(db: Db, l: GuestLink, r: Reading): void {
  if (r.language === undefined && r.currency === undefined) return;
  db.update(t.guestLink).set({ ...(r.language !== undefined ? { language: r.language } : {}), ...(r.currency !== undefined ? { currency: r.currency } : {}) })
    .where(eq(t.guestLink.id, l.id)).run();
}

export function setGuestName(db: Db, l: GuestLink, name: string): void {
  checkGuestName(db, name);
  db.update(t.guestLink).set({ guestName: name.trim() }).where(eq(t.guestLink.id, l.id)).run();
}

/**
 * Whom a guest reaches: a share link, its person (every listed wish); a draw link, their own person once they opened
 * their draw (that person's list for the celebration). Null: nobody yet (or their person is another guest).
 */
export function reachOf(db: Db, l: GuestLink, ring: Keyring): { personId: string; celebrationId: string | null } | null {
  if (l.kind === 'share') return l.personId ? { personId: l.personId, celebrationId: null } : null;
  const place = guestPlace(db, l.id);
  if (!place || !place.d.drawnAt) return null;
  const own = openOwn(db, ring, place.d, place.me);
  if (!own || own === 'unreadable') return null;
  const receiver = participantsOf(db, [place.d.id]).find((p) => p.id === own);
  return receiver?.kind === 'person' && receiver.personId ? { personId: receiver.personId, celebrationId: place.c.id } : null;
}

/** A wish on what the guest reaches: listed, the person's, and for a draw link for the celebration or any time. */
export const reaches = (reach: { personId: string; celebrationId: string | null } | null, w: Pick<Wish, 'personId' | 'state' | 'celebrationId'>) =>
  Boolean(reach) && w.state === 'listed' && w.personId === reach!.personId && (reach!.celebrationId === null || w.celebrationId === null || w.celebrationId === reach!.celebrationId);

/**
 * A wish as a guest reaches it, or undefined: a listed one on what their link reaches; and one a kid removed from the
 * list on which this guest has a claim, as it read before (slice 1.13, ADR 0018: a promise never vanishes), so they can
 * still give it, release it or say when, and no new claim (gifts.ts `listed`).
 */
export function reachedWish(db: Db, reach: { personId: string; celebrationId: string | null } | null, linkId: string, w: Wish | undefined): Wish | undefined {
  if (!w) return undefined;
  const held = w.state === 'removed' && w.removedFrom !== 'awaiting_parent'
    && Boolean(db.select({ id: t.claim.id }).from(t.claim).where(and(eq(t.claim.wishId, w.id), eq(t.claim.guestId, linkId))).get());
  const v = held ? asBefore(w) : w;
  return reaches(reach, v) ? v : undefined;
}

/** The wish a guest acts on (404 like any wish they cannot see); claims wait for their name. */
export function guestGiving(db: Db, l: GuestLink, ring: Keyring, wishId: string): Wish {
  const w = reachedWish(db, reachOf(db, l, ring), l.id, getWish(db, wishId));
  if (!w) throw new Refused(404, 'no_such_wish');
  if (!l.guestName) throw new Refused(409, 'guest_name_first');
  return w;
}

/**
 * A guest's claims once they can no longer manage them (review M1), as when a giver leaves (ADR 0003): their link
 * revoked (or going: `going`, links about to be deleted with their celebration), a re-draw gave a draw guest someone
 * else, or the wish moved out of what their link reaches (to another celebration than a draw guest's, review L-a). A
 * claim only made goes; a bought or given one stays, with nobody's name. Run by the changing request (never a
 * person's reading one), after the change or, for `going`, before it. A wish waiting for a parent stays within reach:
 * it comes back as it was (Gate surprise M1: a kid's edit never costs a guest their reservation). So does one a kid
 * removed (slice 1.13), while the link still reaches it: a keeper may put it back, with the guest's claim as it was. A
 * revoked link's claim on it settles as on any wish, so one only claimed no longer keeps it from going.
 *
 * A draw guest's claim that a live draw or a veil covers (the guest and the wish's person in it, the claim made up to
 * its day) never goes, whatever happened (Gate surprise M1): it stays, unnamed as every claim between a draw's people
 * is, and still counts, until the veil lifts (Gate re-attack 2, Q1: not at the day, which named the pair); the morning
 * batch after that, or the first change, settles it. A "never" draw's stays until the wish goes or is received
 * (re-attack R4 accepted that). Otherwise the one unnamed claim
 * that went would sit on the wish of the guest's person, and every giver would know whom they drew.
 */
export function settleGuestClaims(db: Db, ring: Keyring, today: string, tz: string, going: ReadonlySet<string> = new Set()): void {
  const claims = db.select().from(t.claim).where(isNotNull(t.claim.guestId)).all();
  if (!claims.length) return;
  type Reach = { personId: string; celebrationId: string | null } | null | 'keep';
  const reachOfLink = new Map<string, Reach>();
  const reached = (linkId: string): Reach => {
    if (reachOfLink.has(linkId)) return reachOfLink.get(linkId)!;
    const l = getLink(db, linkId);
    let v: Reach = null;
    if (l && !l.revokedAt && !going.has(l.id)) {
      if (l.kind === 'share') v = l.personId ? { personId: l.personId, celebrationId: null } : null;
      else {
        const place = guestPlace(db, l.id);
        const own = place?.d.drawnAt ? drawnBy(db, ring, place.d, place.me) : null;
        // A row that does not open with the keys here: nothing is known, so nothing is undone.
        if (own === 'unreadable') v = 'keep';
        else if (own && place) {
          const personId = participantsOf(db, [place.d.id]).find((p) => p.id === own)?.personId;
          v = personId ? { personId, celebrationId: place.c.id } : null;
        }
      }
    }
    reachOfLink.set(linkId, v);
    return v;
  };
  const live = unrevealedDraws(db, today);
  // Covered while the draw or its veil is unrevealed, the day passed or not (Gate re-attack 2, Q1): the one claim that
  // went after the day would sit on the wish of the guest's person. With "never", until the wish goes or is received.
  const covered = (personId: string, guestId: string, at: string) =>
    live.some((d) => d.people.has(`g:${guestId}`) && d.people.has(personId) && dayOfInstant(tz, at) <= d.on);
  for (const c of claims) {
    const r = reached(c.guestId!);
    if (r === 'keep') continue;
    const w = getWish(db, c.wishId);
    if (w && (w.state === 'awaiting_parent' || covered(w.personId, c.guestId!, c.createdAt))) continue;
    if (w && r && w.personId === r.personId && (r.celebrationId === null || w.celebrationId === null || w.celebrationId === r.celebrationId)) continue;
    if (c.state === 'claimed') db.delete(t.claim).where(eq(t.claim.id, c.id)).run();
    else db.update(t.claim).set({ guestId: null, updatedAt: ts() }).where(eq(t.claim.id, c.id)).run();
  }
}

/** The draw links of a celebration (about to go with it). */
export const drawLinksOf = (db: Db, celebrationId: string) =>
  new Set(db.select({ id: t.guestLink.id }).from(t.guestLink).where(and(eq(t.guestLink.celebrationId, celebrationId), eq(t.guestLink.kind, 'draw'))).all().map((l) => l.id));
