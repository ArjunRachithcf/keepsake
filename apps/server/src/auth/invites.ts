// One-time links to enrol a passkey (Philobiblos ADR 0010): the first admin's setup link, an admin's invite, your own
// link for another device, and `keepsake recover`'s. The token travels in the link's #fragment (never in a request
// line or a log) and the database keeps only its hash.
import { closeSync, constants, fchmodSync, fstatSync, mkdirSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { ulid } from 'ulid';
import { LANGUAGES } from '@keepsake/contracts';
import { isInside, type Config } from '../config';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { setupNeeded } from '../household/people';
import { hashToken, looksLikeToken, newToken } from './tokens';

export type Invite = typeof t.invite.$inferSelect;
export type InviteKind = Invite['kind'];
const HOUR = 3_600_000;
export const SETUP_FILE = 'setup-link.txt';
const HOURS: Record<InviteKind, number> = { setup: 24, admin: 7 * 24, self: 24, recovery: 24 };

/**
 * A one-time link. `language` (slice 2.5, ADR 0015): the page it opens is in that language before anyone signs in, as
 * `?l=` on its address (the page keeps the query when it takes the token out); none for a link without one.
 */
export function createInvite(db: Db, cfg: Pick<Config, 'origin'>, o: { kind: InviteKind; personId?: string; createdBy?: string; invitedBy?: string | null; language?: string | null; now?: Date }) {
  const now = o.now ?? new Date();
  const token = newToken();
  const expiresAt = new Date(now.getTime() + HOURS[o.kind] * HOUR);
  db.insert(t.invite).values({
    id: ulid(), kind: o.kind, personId: o.personId ?? null, tokenHash: hashToken(token),
    createdBy: o.createdBy ?? null, invitedBy: o.invitedBy ?? null, createdAt: now.toISOString(), expiresAt: expiresAt.toISOString(),
  }).run();
  const l = o.language && (LANGUAGES as readonly string[]).includes(o.language) ? `?l=${o.language}` : '';
  return { url: `${cfg.origin}/${o.kind === 'setup' ? 'setup' : 'enrol'}${l}#${token}`, token, expiresAt };
}

/** The open link a token belongs to (unused, unexpired), or null. */
export function findInvite(db: Db, token: unknown, now = new Date()): Invite | null {
  if (!looksLikeToken(token)) return null;
  return db.select().from(t.invite)
    .where(and(eq(t.invite.tokenHash, hashToken(token)), isNull(t.invite.usedAt), gt(t.invite.expiresAt, now.toISOString()))).get() ?? null;
}

/** Ends every open link of a person (one enrolment spends them all). */
export function spendInvites(db: Db, personId: string, now = new Date()): void {
  db.update(t.invite).set({ usedAt: now.toISOString() }).where(and(eq(t.invite.personId, personId), isNull(t.invite.usedAt))).run();
}

/** The link an admin made for someone that still works, if any (making one ends the ones before it). */
export function openInvite(db: Db, personId: string, now = new Date()): Invite | null {
  return db.select().from(t.invite).where(and(eq(t.invite.personId, personId), eq(t.invite.kind, 'admin'), isNull(t.invite.usedAt), gt(t.invite.expiresAt, now.toISOString())))
    .orderBy(desc(t.invite.createdAt)).get() ?? null;
}

/** Ends the links admins made for someone, at once; true if one still worked. Their own and a recovery link stay. */
export function cancelInvites(db: Db, personId: string, now = new Date()): boolean {
  const open = openInvite(db, personId, now) !== null;
  db.update(t.invite).set({ usedAt: now.toISOString() }).where(and(eq(t.invite.personId, personId), eq(t.invite.kind, 'admin'), isNull(t.invite.usedAt))).run();
  return open;
}

/** Marks a link used; false if someone else used it first. */
export function useInvite(db: Db, id: string, now = new Date()): boolean {
  return db.update(t.invite).set({ usedAt: now.toISOString() }).where(and(eq(t.invite.id, id), isNull(t.invite.usedAt))).run().changes === 1;
}

export function openRecovery(db: Db, now = new Date()): boolean {
  return Boolean(db.select({ id: t.invite.id }).from(t.invite)
    .where(and(eq(t.invite.kind, 'recovery'), isNull(t.invite.usedAt), gt(t.invite.expiresAt, now.toISOString()))).get());
}

/**
 * Standalone start-up: while no admin can sign in, a setup link is written to KEEPSAKE_KEYS_DIR/setup-link.txt,
 * readable by Keepsake's user only, never into the data folder: a backup of it must not carry a live admin link (Gate
 * routes L2). Never the first visitor: whoever can read the data folder becomes the first admin. The log says where
 * the file is, never the link.
 * A restart keeps the link someone may have been sent, but only while the file is exactly as Keepsake wrote it
 * (`keptSetupLink`: a regular file of Keepsake's user, 0600 or narrower, one link, small, holding the open setup
 * invite's link at this origin). Otherwise (none yet, expired, used, the file gone, changed, widened or linked
 * elsewhere) a fresh link replaces it, 0600 under a new inode, and the old one stops working. To void a link that may
 * have leaked: delete the file; watchSetupLink writes a new one within a minute (no restart needed).
 */
export function ensureSetupLink(db: Db, cfg: Pick<Config, 'mode' | 'origin' | 'dataDir' | 'keysDir'>, now = new Date()): string | null {
  return setupLink(db, cfg, now)?.file ?? null;
}

/** ensureSetupLink, saying whether the link was written now (a new one) or kept. */
function setupLink(db: Db, cfg: Pick<Config, 'mode' | 'origin' | 'dataDir' | 'keysDir'>, now: Date): { file: string; written: boolean } | null {
  if (cfg.mode !== 'standalone' || !setupNeeded(db)) {
    if (!openRecovery(db, now)) removeSetupLink(cfg);
    return null;
  }
  const kept = keptSetupLink(db, cfg, now);
  if (kept) return { file: kept, written: false };
  db.delete(t.invite).where(eq(t.invite.kind, 'setup')).run();
  const { url } = createInvite(db, cfg, { kind: 'setup', now });
  return { file: writeLinkFile(cfg, url), written: true };
}

/**
 * While Keepsake runs (PR #17 review, L2): every `everyMs` the setup link is checked again as at a start, so one that
 * expired is replaced in the file within a minute instead of sending whoever opens it back to the same dead link.
 * `written` is told when a new link was written (main.ts logs where, never the link). Returns the stop.
 */
export function watchSetupLink(db: Db, cfg: Pick<Config, 'mode' | 'origin' | 'dataDir' | 'keysDir'>, o: { written: (file: string) => void; failed: (e: unknown) => void; everyMs?: number; now?: () => Date }): () => void {
  if (cfg.mode !== 'standalone') return () => undefined;
  const timer = setInterval(() => {
    try {
      const r = setupLink(db, cfg, o.now?.() ?? new Date());
      if (r?.written) o.written(r.file);
    } catch (e) { o.failed(e); }
  }, o.everyMs ?? 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

/** A link file holds one link line: `<origin>/setup#<43>\n`, well under this. */
const MAX_LINK_FILE = 1024;

/**
 * The link file, if it is exactly as Keepsake wrote it and holds the link of the open setup invite (PR #17 review,
 * M1). Opened without following a symlink or waiting on a FIFO, then checked on that same descriptor (no lstat-then-
 * read race): a regular file, Keepsake's user's, no group or other bits, one link (a hard link elsewhere may be
 * readable), under 1 KiB; read from that descriptor. Anything else is null, and a fresh link replaces it (never a
 * chmod: a widened file may have been read already).
 */
function keptSetupLink(db: Db, cfg: Pick<Config, 'origin' | 'keysDir'>, now: Date): string | null {
  const file = join(cfg.keysDir, SETUP_FILE);
  let fd: number;
  try { fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return null; }
  try {
    const st = fstatSync(fd);
    const uid = process.getuid?.();
    if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0 || st.nlink !== 1 || st.size > MAX_LINK_FILE) return null;
    const buf = Buffer.alloc(MAX_LINK_FILE + 1);
    const n = readSync(fd, buf, 0, buf.length, 0);
    if (n > MAX_LINK_FILE) return null;
    const m = /^(.+)\/setup#([A-Za-z0-9_-]{43})\n$/.exec(buf.subarray(0, n).toString('utf8'));
    if (!m || m[1] !== cfg.origin) return null;
    return findInvite(db, m[2], now)?.kind === 'setup' ? file : null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

/**
 * `keepsake recover <admin id>`: a one-time link (24 hours) for an admin who lost every passkey, into the same file, in
 * their saved language (`?l=`, slice 2.5).
 */
export function createRecoveryLink(db: Db, cfg: Pick<Config, 'mode' | 'origin' | 'dataDir' | 'keysDir'>, personId: string): string {
  if (cfg.mode !== 'standalone') throw new Error('under homerslab mode the edge signs people in');
  const p = db.select().from(t.person).where(eq(t.person.id, personId)).get();
  if (!p || p.role !== 'admin') throw new Error(`no admin with the id ${personId}`);
  const { url } = createInvite(db, cfg, { kind: 'recovery', personId: p.id, language: p.language });
  return writeLinkFile(cfg, url);
}

/** Never follows a link someone put at the path: the old name is removed, then the file is created anew, 0600. */
function writeLinkFile(cfg: Pick<Config, 'dataDir' | 'keysDir'>, url: string): string {
  if (isInside(cfg.dataDir, cfg.keysDir)) throw new Error('KEEPSAKE_KEYS_DIR must not be in KEEPSAKE_DATA_DIR (a backup of the data would carry the link)');
  mkdirSync(cfg.keysDir, { recursive: true, mode: 0o700 });
  removeSetupLink(cfg);
  const file = join(cfg.keysDir, SETUP_FILE);
  const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    fchmodSync(fd, 0o600);
    writeSync(fd, `${url}\n`);
  } finally {
    closeSync(fd);
  }
  return file;
}

/** Removes the link file, and one an earlier version left in the data folder. */
export function removeSetupLink(cfg: Pick<Config, 'dataDir' | 'keysDir'>): void {
  rmSync(join(cfg.keysDir, SETUP_FILE), { force: true });
  rmSync(join(cfg.dataDir, SETUP_FILE), { force: true });
}
