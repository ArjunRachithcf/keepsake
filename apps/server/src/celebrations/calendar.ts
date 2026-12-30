// Keepsake in the person's own calendar (docs/spec.md, 2026-12-25), as iCalendar text (RFC 5545): the family's year at a
// link their calendar keeps reading, or one celebration in a file.
//
// - A link is one person's: of the celebrations they see (circles, ADR 0018), it shows those they are part of or host,
//   the birthdays, and, when they ask for it, the days they give a gift ("Gift day": never what, or for whom). Each is on the day this person knows
//   (days.ts asSeenBy): a day kept from whoever's birthday it is stays out of their calendar.
// - Never: a wish, a price, a claim, a draw, an age.
// - Calendars send no cookie, so the link's token (256 bits, SHA-256 at rest) is in its address, and opens these dates
//   and nothing else. It is the person's alone to make, replace (the old one ends) and end; it goes with them.
// - Each time a celebration comes is an event of its own, not a rule that repeats: a moved day is then just that
//   event's day, which every calendar understands. A rolling window, since calendars read again.
// - Written in the language of the person whose link or file it is (ADR 0015): a birthday Keepsake names, "Gift day".
//   A guest's file is in their link's language.
import { and, eq, gte, inArray, isNotNull, or } from 'drizzle-orm';
import { hashToken, looksLikeToken, newToken } from '../auth/tokens';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { getPerson, type Person } from '../household/people';
import { allCelebrations, peopleByCelebration, type Celebration } from './celebrations';
import { languageOf, WORDS } from '../words';
import { addDays, atHour, dateIn, occurrence } from './dates';
import { asSeenBy, timeOn } from './days';

export interface FeedInput { celebrations: boolean; birthdays: boolean; giftDays: boolean }
/** `timeZone`: whose clock `time` is on, the celebration's own (slice 3.8); null for the household's. */
export interface CalendarEvent { uid: string; name: string; day: string; time: { from: string; to: string } | null; timeZone: string | null; place: string | null; url: string | null; yearly?: boolean }

const row = (db: Db, personId: string) => db.select().from(t.calendarFeed).where(eq(t.calendarFeed.personId, personId)).get();
const flags = (i: FeedInput) => ({ celebrations: i.celebrations ? 1 : 0, birthdays: i.birthdays ? 1 : 0, giftDays: i.giftDays ? 1 : 0 });
function checked(me: Person, i: FeedInput): FeedInput {
  if (me.role === 'kid') throw new Refused(403, 'calendar_grown_up');
  if (!i.celebrations && !i.birthdays && !i.giftDays) throw new Refused(400, 'calendar_choose_one');
  return i;
}

/** A new link for this person; the one before it ends. Its token is returned this once. */
export function makeFeed(db: Db, me: Person, i: FeedInput): string {
  const token = newToken();
  const v = { ...flags(checked(me, i)), tokenHash: hashToken(token), createdAt: new Date().toISOString(), lastReadAt: null };
  db.insert(t.calendarFeed).values({ personId: me.id, ...v }).onConflictDoUpdate({ target: t.calendarFeed.personId, set: v }).run();
  return token;
}
export function setFeed(db: Db, me: Person, i: FeedInput): void {
  if (!db.update(t.calendarFeed).set(flags(checked(me, i))).where(eq(t.calendarFeed.personId, me.id)).run().changes) throw new Refused(404, 'no_calendar_link');
}
export function dropFeed(db: Db, me: Person): void {
  db.delete(t.calendarFeed).where(eq(t.calendarFeed.personId, me.id)).run();
}
/** What a person's link shows, without anything of its address; null when they have none. */
export function feedOf(db: Db, personId: string) {
  const f = row(db, personId);
  return f ? { celebrations: f.celebrations === 1, birthdays: f.birthdays === 1, giftDays: f.giftDays === 1, createdAt: f.createdAt, lastReadAt: f.lastReadAt } : null;
}
/** Whose link this token is (a grown-up of the household still), and that it was read now. */
export function calendarReader(db: Db, token: string): Person | null {
  if (!looksLikeToken(token)) return null;
  const f = db.select().from(t.calendarFeed).where(eq(t.calendarFeed.tokenHash, hashToken(token))).get();
  const p = f ? getPerson(db, f.personId) : undefined;
  if (!p || p.role === 'kid') return null;
  db.update(t.calendarFeed).set({ lastReadAt: new Date().toISOString() }).where(eq(t.calendarFeed.personId, p.id)).run();
  return p;
}

const addressOf = (origin: string, c: Celebration) => `${origin}/celebrations/${c.id}`;
/**
 * What the view layer says of a celebration to the person whose link or file it is (ADR 0018, slice 4.1c): whether they
 * see it (celebrations/seen.ts), and its name as they read it (a birthday Keepsake names, only the people of it they
 * see; view.ts `namingOf`). Always given, never worked out here: the name as stored (`shownName`) of two birthdays made
 * one before circles parted them names people the reader may not see (review of 4.1c).
 */
export interface Shown { sees: (c: Celebration) => boolean; name: (c: Celebration) => string }
/** Each time a celebration comes in the window, as this person knows it: the last year's, the next, and two after. */
function timesOf(db: Db, me: Person, c: Celebration, today: string, origin: string, shown: Shown): CalendarEvent[] {
  const seen = asSeenBy(db, c, me.id);
  const name = shown.name(c);
  const event = (on: string, day: string): CalendarEvent => ({ uid: `${c.id}-${on.slice(0, 4)}`, name, day, time: timeOn(db, me, c, on, day), timeZone: c.timeZone, place: c.place, url: addressOf(origin, c) });
  if (c.recurrence === 'none') return c.date >= addDays(today, -366) ? [{ ...event(c.date, c.date), uid: c.id }] : [];
  const year = Number(today.slice(0, 4));
  // Each year's own event (ADR 0012 as amended by ADR 0019): a movable one has no rule to repeat, only the dates given.
  return [year - 1, year, year + 1, year + 2].map((y) => dateIn(c, y)).filter((on): on is string => on !== null && on >= addDays(today, -366))
    .map((on) => event(on, seen.movedFor === on && seen.movedTo ? seen.movedTo : on));
}

/**
 * What a person's link shows now: of the celebrations they see (circles, ADR 0018), the birthdays and the ones they are
 * part of or host, each named as they read it.
 */
export function feedEvents(db: Db, me: Person, today: string, origin: string, view: Shown): CalendarEvent[] {
  const f = feedOf(db, me.id);
  if (!f) return [];
  const people = peopleByCelebration(db);
  const shown = allCelebrations(db).filter((c) => (c.birthdayOf ? f.birthdays : f.celebrations && (c.hostId === me.id || (people.get(c.id) ?? []).includes(me.id))) && view.sees(c));
  // By their day, never by their gift: two gifts on a day are one entry, and nothing in it leads back to a wish.
  // a claim they give with its giver too (slice 5.4): its day is theirs as much
  const together = db.select({ id: t.claimWith.claimId }).from(t.claimWith).where(eq(t.claimWith.personId, me.id));
  const days = f.giftDays ? db.select({ on: t.claim.giveOn }).from(t.claim).where(and(or(eq(t.claim.giverId, me.id), inArray(t.claim.id, together)), isNotNull(t.claim.giveOn), gte(t.claim.giveOn, today))).all().map((x) => x.on!) : [];
  return [
    ...shown.flatMap((c) => timesOf(db, me, c, today, origin, view)),
    ...[...new Set(days)].map((day) => ({ uid: `gift-${day}`, name: WORDS[languageOf(me.language)].giftDay, day, time: null, timeZone: null, place: null, url: null })),
  ].sort((a, b) => a.day.localeCompare(b.day) || a.uid.localeCompare(b.uid));
}

/**
 * One celebration for a file: the next time it comes, or (one that comes every year on the same day) its own day, every
 * year. A movable one is never written with a rule (ADR 0019): its next time only.
 */
export function oneEvent(db: Db, me: Person, c: Celebration, today: string, origin: string, yearly: boolean, view: Shown): CalendarEvent {
  const { on, day } = occurrence(asSeenBy(db, c, me.id), today);
  const every = yearly && c.recurrence === 'yearly';
  return { uid: `${c.id}-file`, name: view.name(c), day: every ? on : day, time: every ? null : timeOn(db, me, c, on, day), timeZone: c.timeZone, place: c.place, url: addressOf(origin, c), yearly: every };
}

/** A draw's celebration for one of its guests: what their page says of it (`name`, as their page reads it), all day, without the household's address of it. */
export const guestEvent = (c: Celebration, day: string, name: string): CalendarEvent => ({ uid: `${c.id}-file`, name, day, time: null, timeZone: null, place: c.place, url: null });

/** Text as RFC 5545 wants it: its own marks escaped, no line of its own. */
const text = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/[\p{Cc}]+/gu, ' ');
/** A line at most 75 bytes long, the rest on lines that begin with a space; never inside a character. */
function folded(line: string): string {
  const out: string[] = [];
  let now = '';
  let bytes = 0;
  for (const c of line) {
    const n = Buffer.byteLength(c);
    if (bytes + n > 75) { out.push(now); now = ' '; bytes = 1; }
    now += c;
    bytes += n;
  }
  return [...out, now].join('\r\n');
}
const plainDay = (day: string) => day.replaceAll('-', '');
const instantText = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');

/**
 * One entry. A time of day is a wall-clock time on the celebration's own clock, else the household's (`timeZone`), and is
 * written as the instant it is (UTC), so every calendar shows it at its reader's hour; a day stays a whole day wherever
 * it is read (ADR 0017).
 */
function eventLines(e: CalendarEvent, timeZone: string, now: Date): string[] {
  const at = (day: string, hm: string) => atHour(day, Number(hm.slice(0, 2)), e.timeZone ?? timeZone, Number(hm.slice(3)));
  // To a time before the one it starts at: into the night.
  const when = e.time
    ? [`DTSTART:${instantText(at(e.day, e.time.from))}`, `DTEND:${instantText(at(e.time.to > e.time.from ? e.day : addDays(e.day, 1), e.time.to))}`]
    : [`DTSTART;VALUE=DATE:${plainDay(e.day)}`, `DTEND;VALUE=DATE:${plainDay(addDays(e.day, 1))}`, 'TRANSP:TRANSPARENT'];
  // 29 February comes on the 28th in other years, as in Keepsake (dates.ts onYear).
  const rule = !e.yearly ? [] : [e.day.endsWith('-02-29') ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY'];
  return ['BEGIN:VEVENT', `UID:${e.uid}@keepsake`, `DTSTAMP:${instantText(now)}`, ...when, ...rule, `SUMMARY:${text(e.name)}`,
    ...(e.place ? [`LOCATION:${text(e.place)}`] : []), ...(e.url ? [`URL:${e.url}`] : []), 'END:VEVENT'];
}
export function calendarText(events: CalendarEvent[], timeZone: string, now: Date): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Keepsake//Keepsake//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Keepsake',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...events.flatMap((e) => eventLines(e, timeZone, now)), 'END:VCALENDAR',
  ].map(folded).join('\r\n') + '\r\n';
}
