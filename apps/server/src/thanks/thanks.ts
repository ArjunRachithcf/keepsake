// Thank-yous (spec §3, ADR 0010): after a gift reaches its person, the person (or a kid's parent, who helps) writes
// one thank-you for it, and every giver of it in the household reads it, named or not. Who they are is never sent to
// the writer: the writer's answer is the same whoever gave and however many did (test/thanks.test.ts). Only a gift in
// the writer's `thanks` (gifts/gifts.ts thanksFor: received, the occasion over) can be thanked for, so a thank-you
// can never be written, or refused, in a way that tells whether something was given before its person may know.
// A thank-you may carry one photo or drawing (slice 5.7, ADR 0013 as amended by ADR 0019), drawn anew on the writer's
// device and cleaned here as a wish's picture is, and whoever reads the thank-you sees it. Its writer sends it with the
// words; after them a grown-up who may write it adds, changes or takes it off, never a kid: a kid's thank-you tells their
// parents once, with what it carries (slice 4.6b), so a picture a kid put on later would reach the givers untold (5.7
// review, finding 1). Changing one tells nobody again: the givers were told of the words.
import { eq, inArray } from 'drizzle-orm';
import { ulid } from 'ulid';
import { randomId } from '../auth/tokens';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { revealed, thanksFor } from '../gifts/gifts';
import type { Person } from '../household/people';
import { asAddress, jpegIn, mayAddPhotos } from '../wishes/pictures';

export type ThankYou = typeof t.thankYou.$inferSelect;
export const MAX_TEXT = 500;

/** The household givers of a received gift (never the writer, nor whoever left: their gifts stay unnamed). */
function giversOf(db: Db, wishId: string, today: string, zone: string): string[] {
  const o = revealed(db, today, zone).over.find((x) => x.wishId === wishId);
  return o ? [...new Set(o.givers.map((g) => g.giverId).filter((g): g is string => g !== null))] : [];
}

/**
 * Who a thank-you goes to: the household givers of its gift but its writer. Worked out in the push queue (ADR 0010,
 * PR #12 review L6), never in the writer's request: the request does the same work whoever gave.
 */
export function thankRecipients(db: Db, thankYouId: string, today: string, zone: string): string[] {
  const x = getThankYou(db, thankYouId);
  return x ? giversOf(db, x.wishId, today, zone).filter((g) => g !== x.writtenBy) : [];
}

/**
 * Writes the thank-you for one of the caller's received gifts (a kid's parent: for the kid's), with its photo or drawing
 * if one is sent. Returns its id. A gift that is not in the caller's thank-yous is a 404, as for none, before anything
 * about the picture is said.
 */
export function writeThanks(db: Db, me: Person, wishId: string, text: string, today: string, zone: string, image?: string): string {
  if (!thanksFor(db, me, today, zone).some((x) => x.wishId === wishId)) throw new Refused(404, 'no_such_wish');
  if (db.select().from(t.thankYou).where(eq(t.thankYou.wishId, wishId)).get()) throw new Refused(409, 'thanked_already');
  const jpeg = image === undefined ? null : pictureIn(me, image);
  const id = randomId();
  db.insert(t.thankYou).values({ id, wishId, writtenBy: me.id, text: text.trim(), day: today }).run();
  if (jpeg) db.insert(t.thankYouPicture).values({ thankYouId: id, id: ulid(), jpeg }).run();
  return id;
}

/** A photo or drawing for a thank-you: one's own, so a kid's needs their parents' leave (ADR 0013), and one small JPEG. */
function pictureIn(me: Person, image: string): Buffer {
  if (!mayAddPhotos(me)) throw new Refused(403, 'own_photos_parent');
  const jpeg = jpegIn(image);
  if (!jpeg) throw new Refused(400, 'image_jpeg');
  return jpeg;
}

/**
 * The thank-you written for one of the caller's received gifts, for whoever may write it (`thanksFor`): the 404 of a
 * missing wish for a gift that is not theirs to thank for, or one not thanked for yet.
 */
function ownThanks(db: Db, me: Person, wishId: string, today: string, zone: string): ThankYou {
  const x = thanksFor(db, me, today, zone).some((y) => y.wishId === wishId) ? thankYouFor(db, [wishId]).get(wishId) : undefined;
  if (!x) throw new Refused(404, 'no_such_wish');
  return x;
}

/** After the words, a thank-you's picture is a grown-up's to change (a kid's parent's for the kid's): see the file's head. */
function afterWords(me: Person): void {
  if (me.role === 'kid') throw new Refused(403, 'thanks_picture_parent');
}

/** Adds or changes the photo or drawing of a thank-you already written (slice 5.7), by a grown-up who may write it. */
export function setThanksPicture(db: Db, me: Person, wishId: string, image: string, today: string, zone: string): void {
  const x = ownThanks(db, me, wishId, today, zone);
  afterWords(me);
  const jpeg = pictureIn(me, image);
  db.insert(t.thankYouPicture).values({ thankYouId: x.id, id: ulid(), jpeg }).onConflictDoUpdate({ target: t.thankYouPicture.thankYouId, set: { id: ulid(), jpeg } }).run();
}

/** Takes a thank-you's photo or drawing off, by a grown-up who may write it; nothing happens when it has none. */
export function dropThanksPicture(db: Db, me: Person, wishId: string, today: string, zone: string): void {
  const x = ownThanks(db, me, wishId, today, zone);
  afterWords(me);
  db.delete(t.thankYouPicture).where(eq(t.thankYouPicture.thankYouId, x.id)).run();
}

/** The pictures' ids of these thank-yous, for those that have one (never the pictures themselves: lists stay light). */
export function thanksPictureIds(db: Db, thankYouIds: string[]): Map<string, string> {
  if (!thankYouIds.length) return new Map();
  return new Map(db.select({ thankYouId: t.thankYouPicture.thankYouId, id: t.thankYouPicture.id }).from(t.thankYouPicture)
    .where(inArray(t.thankYouPicture.thankYouId, thankYouIds)).all().map((x) => [x.thankYouId, x.id]));
}

/** A thank-you's picture as a data address; null without one. */
export function thanksPictureOf(db: Db, thankYouId: string): string | null {
  const p = db.select({ jpeg: t.thankYouPicture.jpeg }).from(t.thankYouPicture).where(eq(t.thankYouPicture.thankYouId, thankYouId)).get();
  return p ? asAddress(p.jpeg) : null;
}

export function thankYouFor(db: Db, wishIds: string[]): Map<string, ThankYou> {
  if (!wishIds.length) return new Map();
  return new Map(db.select().from(t.thankYou).where(inArray(t.thankYou.wishId, wishIds)).all().map((x) => [x.wishId, x]));
}

/** The thank-yous for gifts the viewer gave (not ones they wrote themselves), newest first. */
export function thankedBy(db: Db, viewerId: string, today: string, zone: string): (ThankYou & { personId: string })[] {
  const mine = revealed(db, today, zone).over.filter((o) => o.givers.some((g) => g.giverId === viewerId));
  const byWish = thankYouFor(db, mine.map((o) => o.wishId));
  return mine.flatMap((o) => {
    const x = byWish.get(o.wishId);
    return x && x.writtenBy !== viewerId ? [{ ...x, personId: o.personId }] : [];
  }).sort((a, b) => b.day.localeCompare(a.day) || a.id.localeCompare(b.id)).slice(0, 100);
}

export function getThankYou(db: Db, id: string): ThankYou | undefined {
  return db.select().from(t.thankYou).where(eq(t.thankYou.id, id)).get();
}
