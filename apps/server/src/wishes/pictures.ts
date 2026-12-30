// A wish's picture (ADR 0013): the shop's, or a photo of one's own.
//
// - Keepsake never decodes a picture. The adder's device draws it anew, small, and sends that; here it is taken apart by
//   its segments only: whatever is not needed to show it (where and when a photo was taken, comments, anything after its
//   end) is dropped, and anything but one small JPEG is refused.
// - A shop's picture comes through the egress, only the one the page just read names: the page's answer carries a
//   ticket, never an address the caller chooses. The ticket is the caller's, for ten minutes, fetched once.
// - Whoever may change the wish changes its picture. A kid's own photo needs their parents' leave (person.own_photos);
//   the shop's picture does not. A kid's new picture on a listed wish goes back to a parent (ADR 0013), though their
//   other changes keep it listed since slice 1.13: its givers do not see it until a parent says yes (ADR 0018).
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { managesKid, mustGetPerson, type Person } from '../household/people';
import { EgressError, type Egress, type Rules } from '../net/egress';
import { canEdit, offListOpen, seeWish } from './wishes';

/** A stored picture: at most this large, and this many pixels a side. */
export const PICTURE_BYTES = 100_000;
const SIDE = 1024;
/** What is kept of a JPEG: its tables, frame and scans, the JFIF header and its colour profile (APP0, APP2). */
const KEPT = new Set([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd, 0xe0, 0xe2]);

/** One small JPEG without anything it does not need, or null when it is none. */
export function cleanJpeg(b: Buffer): Buffer | null {
  if (b.length > PICTURE_BYTES || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const out: Buffer[] = [b.subarray(0, 2)];
  let frame = false, scan = false;
  let i = 2;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const kind = b[i + 1]!;
    if (kind === 0xff) { i++; continue; }
    if (kind === 0xd9) return frame && scan ? Buffer.concat([...out, b.subarray(i, i + 2)]) : null;
    if (i + 4 > b.length) return null;
    const end = i + 2 + b.readUInt16BE(i + 2);
    if (end < i + 4 || end > b.length) return null;
    const known = KEPT.has(kind);
    // Application data and comments go; any other marker does not belong in a picture a browser draws.
    if (!known && !(kind >= 0xe0 && kind <= 0xef) && kind !== 0xfe) return null;
    if (kind === 0xc0 || kind === 0xc1 || kind === 0xc2) {
      if (frame || end < i + 9) return null;
      const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7);
      if (!h || !w || h > SIDE || w > SIDE) return null;
      frame = true;
    }
    let next = end;
    if (kind === 0xda) {
      if (!frame) return null;
      scan = true;
      // The scan's data runs to the next marker (an FF in it is followed by 00, or by a restart's D0 to D7).
      while (next + 1 < b.length && !(b[next] === 0xff && b[next + 1] !== 0 && !(b[next + 1]! >= 0xd0 && b[next + 1]! <= 0xd7))) next++;
    }
    if (known) out.push(b.subarray(i, next));
    i = next;
  }
  return null;
}

const HEAD = 'data:image/jpeg;base64,';
/** A picture sent as a data address, cleaned (`cleanJpeg`); null when it is not one small JPEG. A thank-you's too (slice 5.7). */
export const jpegIn = (image: string): Buffer | null => (image.startsWith(HEAD) && /^[A-Za-z0-9+/]+={0,2}$/.test(image.slice(HEAD.length)) ? cleanJpeg(Buffer.from(image.slice(HEAD.length), 'base64')) : null);

/** A kept JPEG as the data address it is sent as. */
export const asAddress = (jpeg: Buffer): string => HEAD + jpeg.toString('base64');

/** Whether this person may add photos of their own: a grown-up; a kid, when a parent lets them. */
export const mayAddPhotos = (p: Person) => p.role !== 'kid' || p.ownPhotos === 1;
export function letPhotos(db: Db, me: Person, kidId: string, allowed: boolean): void {
  const kid = mustGetPerson(db, kidId);
  if (!managesKid(db, me, kid)) throw new Refused(403, 'kid_photos_parent');
  db.update(t.person).set({ ownPhotos: allowed ? 1 : 0 }).where(eq(t.person.id, kidId)).run();
}

function changeable(db: Db, me: Person, wishId: string) {
  const w = seeWish(db, me, wishId);
  if (!canEdit(db, me, w)) throw new Refused(403, 'wish_change_not_yours');
  // an off-list gift's picture is its adder's to change until its person has it (slice 5.5)
  if (w.state === 'offlist') offListOpen(db, w);
  return w;
}
const changedBy = (me: Person, w: ReturnType<typeof changeable>) => ({ state: w.state === 'listed' && me.role === 'kid' && me.id === w.personId ? 'awaiting_parent' as const : w.state, updatedAt: new Date().toISOString() });

export function setPicture(db: Db, me: Person, wishId: string, image: string, fromShop: boolean): void {
  const w = changeable(db, me, wishId);
  if (!fromShop && !mayAddPhotos(me)) throw new Refused(403, 'own_photos_parent');
  const jpeg = jpegIn(image);
  if (!jpeg) throw new Refused(400, 'image_jpeg');
  db.transaction((tx) => {
    tx.insert(t.wishPicture).values({ wishId, jpeg }).onConflictDoUpdate({ target: t.wishPicture.wishId, set: { jpeg } }).run();
    tx.update(t.wish).set({ pictureId: ulid(), ...changedBy(me, w) }).where(eq(t.wish.id, wishId)).run();
  });
}
export function dropPicture(db: Db, me: Person, wishId: string): void {
  const w = changeable(db, me, wishId);
  if (!w.pictureId) return;
  db.transaction((tx) => {
    tx.delete(t.wishPicture).where(eq(t.wishPicture.wishId, wishId)).run();
    tx.update(t.wish).set({ pictureId: null, ...changedBy(me, w) }).where(eq(t.wish.id, wishId)).run();
  });
}
/** A wish's picture as an address that is the picture itself (the page allows no other kind); null without one. */
export function pictureOf(db: Db, wishId: string): string | null {
  const p = db.select().from(t.wishPicture).where(eq(t.wishPicture.wishId, wishId)).get();
  return p ? asAddress(p.jpeg) : null;
}

// ---- a shop's picture, on its way to the device that draws it

const MINUTES = 10;
interface Ticket { personId: string; url: string; until: number; fetched: boolean }
/** Tickets for the pictures of pages just read: in memory only, at most 500 (the oldest go). */
export function shopPictures() {
  const all = new Map<string, Ticket>();
  const live = (personId: string, ticket: string, now: number) => {
    const x = all.get(ticket);
    return x && x.personId === personId && x.until > now ? x : undefined;
  };
  return {
    issue(personId: string, url: string, now = Date.now()): string {
      for (const [k, v] of all) if (v.until <= now || all.size >= 500) all.delete(k); else break;
      const ticket = randomBytes(16).toString('base64url');
      all.set(ticket, { personId, url, until: now + MINUTES * 60_000, fetched: false });
      return ticket;
    },
    /** The address behind a ticket, once. */
    take(personId: string, ticket: string, now = Date.now()): string | null {
      const x = live(personId, ticket, now);
      if (!x || x.fetched) return null;
      x.fetched = true;
      return x.url;
    },
    /** Whether a picture being saved is one fetched with this ticket. */
    was: (personId: string, ticket: string, now = Date.now()) => live(personId, ticket, now)?.fetched === true,
  };
}

/** What the first bytes say a picture is: the kinds every browser draws, and never one that can carry a script. */
function kindOf(b: Buffer): string | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 4, 12) === 'ftypavif') return 'image/avif';
  return null;
}
export async function fetchPicture(egress: Egress, rules: Rules | null, url: string | null): Promise<string> {
  if (!rules || !url) throw new Refused(409, 'picture_unreadable');
  try {
    const { body } = await egress.request(url, rules, 'image');
    const kind = kindOf(body);
    if (kind) return `data:${kind};base64,${body.toString('base64')}`;
  } catch (e) { if (!(e instanceof EgressError)) throw e; }
  throw new Refused(409, 'picture_unreadable');
}
