// Profiles (spec §3): sizes, likes and "please no", kept by the person (or a kid's manager), each part dated
// ("sizes from October").
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { startsRun, type Before } from '../notices/before';
import { keeps, mustGetPerson, type Person } from './people';

export type ProfileRow = typeof t.profile.$inferSelect;
export interface Size { label: string; value: string }
export interface ProfileInput { sizes?: Size[]; likes?: string[]; pleaseNo?: string[] }

export function getProfile(db: Db, personId: string): ProfileRow {
  return db.select().from(t.profile).where(eq(t.profile.personId, personId)).get()
    ?? { personId, sizesJson: '[]', sizesUpdatedAt: null, likesJson: '[]', likesUpdatedAt: null, pleaseNoJson: '[]', pleaseNoUpdatedAt: null, beforeJson: null };
}

/** The parts of a profile, with their dates: what `before_json` keeps for the parents' Undo (slice 4.6b). */
export type ProfileParts = Omit<ProfileRow, 'personId' | 'beforeJson'>;
const partsOf = (p: ProfileParts): ProfileParts => ({
  sizesJson: p.sizesJson, sizesUpdatedAt: p.sizesUpdatedAt, likesJson: p.likesJson, likesUpdatedAt: p.likesUpdatedAt,
  pleaseNoJson: p.pleaseNoJson, pleaseNoUpdatedAt: p.pleaseNoUpdatedAt,
});

/**
 * Only the parts given change, and only a part that changed gets today's date. Whoever keeps the person may: a kid's
 * parents edit a signed-in kid's profile too (slice 4.6b; `keeps`). A kid's own change keeps what the profile read
 * before, for their parents' Undo (`before_json`): the first change of a household day (`today`) writes it with an
 * audit row (`profile_kid_changed`), handed to `told` inside the change's transaction for the `kid_did` notice, so a
 * parent is told at most once a day per kid; the kid's further changes that day keep it. A keeper's change clears it.
 */
export function setProfile(db: Db, me: Person, personId: string, i: ProfileInput, today = '', told: (auditId: string) => void = () => undefined): ProfileRow {
  const p = mustGetPerson(db, personId);
  if (!keeps(db, me, p)) throw new Refused(403, 'profile_not_yours');
  const cur = getProfile(db, personId);
  const now = new Date().toISOString();
  const part = (v: unknown[] | undefined, json: string, at: string | null): [string, string | null] => {
    if (v === undefined) return [json, at];
    const next = JSON.stringify(v);
    return next === json ? [json, at] : [next, now];
  };
  const [sizesJson, sizesUpdatedAt] = part(i.sizes, cur.sizesJson, cur.sizesUpdatedAt);
  const [likesJson, likesUpdatedAt] = part(i.likes, cur.likesJson, cur.likesUpdatedAt);
  const [pleaseNoJson, pleaseNoUpdatedAt] = part(i.pleaseNo, cur.pleaseNoJson, cur.pleaseNoUpdatedAt);
  const changed = sizesJson !== cur.sizesJson || likesJson !== cur.likesJson || pleaseNoJson !== cur.pleaseNoJson;
  const kidAlone = me.role === 'kid' && me.id === p.id;
  const run = kidAlone && changed && startsRun(cur.beforeJson, today) ? ulid() : null;
  const beforeJson = run ? JSON.stringify({ audit: run, day: today, was: partsOf(cur) } satisfies Before<ProfileParts>)
    : kidAlone || !changed ? cur.beforeJson : null;
  const row = { personId, sizesJson, sizesUpdatedAt, likesJson, likesUpdatedAt, pleaseNoJson, pleaseNoUpdatedAt, beforeJson };
  db.transaction((tx) => {
    tx.insert(t.profile).values(row).onConflictDoUpdate({ target: t.profile.personId, set: row }).run();
    if (run) {
      tx.insert(t.audit).values({ id: run, at: now, actorId: me.id, action: 'profile_kid_changed', subjectId: personId }).run();
      told(run);
    }
  });
  return getProfile(db, personId);
}

/**
 * The parents' Undo of a kid's change to their profile (slice 4.6b): it reads again as before that day's change, with
 * its dates, and `before_json` is cleared. Audited (`profile_change_undone`). Who may, and whether the change still
 * stands, is the caller's (notices/kid-did.ts `undoKidDid`).
 */
export function undoProfileChange(db: Db, me: Person, personId: string, was: ProfileParts): void {
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(t.profile).set({ ...partsOf(was), beforeJson: null }).where(eq(t.profile.personId, personId)).run();
    tx.insert(t.audit).values({ id: ulid(), at: now, actorId: me.id, action: 'profile_change_undone', subjectId: personId }).run();
  });
}
