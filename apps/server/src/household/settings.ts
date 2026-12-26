// A person's own settings (slice 0.2; spec §11–13): the language they read (ADR 0015), their time zone (ADR 0017), the
// currency they read amounts in (ADR 0016), night pushes (ADR 0017) and a parent's notices about their kids (ADR 0018).
// Each is kept and read back here and used from the slice that needs it. The person sets their own; whoever keeps them
// sets theirs (`keeps`: a kid's parents, and the admins only for a kid with no parent set, `managesKid`); nobody else
// does, so admins get a 403 for grown-ups and for kids who have a parent.
import { eq } from 'drizzle-orm';
import type { Language } from '@keepsake/contracts';
import type { Db } from '../db/open';
import * as t from '../db/schema';
import { Refused } from '../errors';
import { keeps, mustGetPerson, type Person } from './people';

export interface Settings {
  language: Language | null;
  timeZone: string | null;
  timeZoneAuto: boolean;
  currency: string | null;
  nightPush: boolean;
  kidNotices: boolean;
}
/** A change: only the fields given change. The values are checked already (validate.ts `settingsPatch`). */
export type SettingsPatch = Partial<Settings>;

export function settingsOf(p: Person): Settings {
  return {
    language: p.language as Language | null, timeZone: p.timeZone, timeZoneAuto: p.timeZoneAuto === 1, currency: p.currency,
    nightPush: p.nightPush === 1, kidNotices: p.kidNotices === 1,
  };
}

/** Changes someone's settings, as `me`: their own, or a person they keep. Returns the person's id. */
export function setSettings(db: Db, me: Pick<Person, 'id' | 'role'>, personId: string, patch: SettingsPatch): string {
  const p = mustGetPerson(db, personId);
  if (!keeps(db, me, p)) throw new Refused(403, 'only the person (or whoever keeps them) changes their settings');
  const bit = (v: boolean | undefined) => (v === undefined ? undefined : v ? 1 : 0);
  // A zone chosen by hand ends automatic mode (ADR 0017) and clearing it (null) starts it again, unless the same change
  // says otherwise (the device sending its own zone with timeZoneAuto: true), so a device that follows the rule does not
  // overwrite a choice a person or a parent made. The server cannot tell a device sync from a choice: the slice that makes
  // the web send the device zone must re-read settings and send only while timeZoneAuto is still true.
  const auto = patch.timeZoneAuto ?? (patch.timeZone === undefined ? undefined : patch.timeZone === null);
  const set = {
    language: patch.language, timeZone: patch.timeZone, timeZoneAuto: bit(auto), currency: patch.currency,
    nightPush: bit(patch.nightPush), kidNotices: bit(patch.kidNotices),
  };
  const given = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
  if (Object.keys(given).length) db.update(t.person).set(given).where(eq(t.person.id, p.id)).run();
  return p.id;
}
