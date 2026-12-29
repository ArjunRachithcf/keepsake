// A person's own settings (slice 0.2; spec §11–13): the language they read (ADR 0015), their time zone (ADR 0017), the
// currency they read amounts in (ADR 0016), night pushes (ADR 0017), a parent's notices about their kids and whether
// others read their age (ADR 0018, slice 4.3), and the name they go by in Keepsake (slice 4.7).
// Each is kept and read back here and used from the slice that needs it. The person sets their own; whoever keeps them
// sets theirs (`keeps`: a kid's parents, and the admins only for a kid with no parent set, `managesKid`); nobody else
// does, so admins get a 403 for grown-ups and for kids who have a parent.
import { eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import type { Language } from '@keepsake/contracts';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { ianaZone } from '../celebrations/dates';
import { mayLog } from '../notices/kid-did';
import { sameName } from '../guests/guests';
import { keeps, mustGetPerson, type Person } from './people';

export interface Settings {
  language: Language | null;
  timeZone: string | null;
  timeZoneAuto: boolean;
  currency: string | null;
  nightPush: boolean;
  kidNotices: boolean;
  /** Whether others read the year of their birthday, and so the age they turn (slice 4.3): on by default. */
  showAge: boolean;
  /**
   * The name they go by in Keepsake (slice 4.7), in place of the one their account or whoever added them gave; null: that
   * one. Everyone who reads their name reads it, guests too; the edge's sync never changes it (people.ts `syncHomersLabPerson`).
   */
  displayName: string | null;
}
/** A change: only the fields given change. The values are checked already (validate.ts `settingsPatch`). */
export type SettingsPatch = Partial<Settings>;

export function settingsOf(p: Person): Settings {
  return {
    language: p.language as Language | null, timeZone: p.timeZone, timeZoneAuto: p.timeZoneAuto === 1, currency: p.currency,
    nightPush: p.nightPush === 1, kidNotices: p.kidNotices === 1, showAge: p.showAge === 1, displayName: p.displayName,
  };
}

/**
 * The zone a person reads their own day in (ADR 0017, slice 3.5): their own (the device's while automatic, which the
 * web keeps in step, or one chosen by hand, by them or their keeper), else the household's. A kept person who never
 * signs in has only what their keeper chose, else the household's. Display only (`myDay` in view.ts): every rule reads
 * the household's day, until slice 3.6 gives some of them the person's held zone.
 */
export const dayZoneOf = (p: Pick<Person, 'timeZone'>, household: string): string => (p.timeZone ? ianaZone(p.timeZone) : null) ?? household;

/** Changes someone's settings, as `me`: their own, or a person they keep. Returns the person's id. */
export function setSettings(db: Db, me: Pick<Person, 'id' | 'role'>, personId: string, patch: SettingsPatch, told: (auditId: string) => void = () => undefined,
  nameOk: (name: string, personId: string) => void = () => undefined): string {
  const p = mustGetPerson(db, personId);
  if (!keeps(db, me, p)) throw new Refused(403, 'settings_change_not_yours');
  // A kid's name is the whole family's to read, so their parents choose it, as they chose it when adding them: a kid's
  // own change would need the notice that tells their parents (ADR 0018), which slice 4.7 does not add.
  if (patch.displayName !== undefined && me.role === 'kid') throw new Refused(403, 'display_name_kid');
  // A new name to go by is checked against the others (`nameOk`: guests.ts `checkDisplayName`, review of 4.7, 1); their
  // own name, or the one they go by already, is not a new one.
  if (patch.displayName && !sameName(patch.displayName, p.name) && !(p.displayName && sameName(patch.displayName, p.displayName))) nameOk(patch.displayName, p.id);
  const bit = (v: boolean | undefined) => (v === undefined ? undefined : v ? 1 : 0);
  // A zone chosen by hand ends automatic mode (ADR 0017) and clearing it (null) starts it again, unless the same change
  // says otherwise (the device sending its own zone with timeZoneAuto: true), so a device that follows the rule does not
  // overwrite a choice a person or a parent made. The server cannot tell a device sync from a choice: the slice that makes
  // the web send the device zone must re-read settings and send only while timeZoneAuto is still true.
  const auto = patch.timeZoneAuto ?? (patch.timeZone === undefined ? undefined : patch.timeZone === null);
  const set = {
    language: patch.language, timeZone: patch.timeZone, timeZoneAuto: bit(auto), currency: patch.currency,
    nightPush: bit(patch.nightPush), kidNotices: bit(patch.kidNotices), showAge: bit(patch.showAge), displayName: patch.displayName,
  };
  const given = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
  // A kid who changes whether others read their age (ADR 0018: "parents told") leaves an audit row now, so slice 4.6's
  // `kid_did` notice has one to point at for every change made before it (review of 4.3), handed to `told` inside the
  // change's transaction (slice 4.6b). A keeper's change is not one.
  // A kid flipping it in a loop leaves at most a day's worth of rows (`mayLog`, 4.6b review, finding 4).
  const kidAge = me.role === 'kid' && me.id === p.id && set.showAge !== undefined && set.showAge !== p.showAge && mayLog(db, p.id, 'show_age_kid_changed');
  db.transaction((tx) => {
    if (Object.keys(given).length) tx.update(t.person).set(given).where(eq(t.person.id, p.id)).run();
    if (!kidAge) return;
    const auditId = ulid();
    tx.insert(t.audit).values({ id: auditId, at: new Date().toISOString(), actorId: me.id, action: 'show_age_kid_changed', subjectId: p.id }).run();
    told(auditId);
  });
  return p.id;
}
