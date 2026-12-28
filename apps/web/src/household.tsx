// The household everyone signed in shares (people, roles, the currency), loaded once and reloaded after a change.
import { createContext, useContext } from 'react';
import type { Household, Person } from './api';
import { listOf } from './format';
import { t } from './i18n';

export interface HouseholdCtx { household: Household; reload: () => Promise<void> }
export const HouseholdContext = createContext<HouseholdCtx | null>(null);

/** Someone as the reader reads them: whether it is the reader, and their name ("Someone", in the reader's language, for a person nobody named or nobody here knows). */
export interface Who { me: boolean; name: string }

export function useHousehold(): HouseholdCtx & { me: Person; who: (id: string) => Who; name: (id: string) => string; person: (id: string) => Person | undefined } {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('no household');
  const person = (id: string) => ctx.household.people.find((p) => p.id === id);
  const who = (id: string) => whoIn(ctx.household, id);
  // `name` writes the reader as "You" for the English sentences it still goes into (since slice 2.3, only days.tsx's;
  // draw.tsx's DrawOptions has a local `name` of its own, "Someone" in English, for 2.4 to replace too): a page decides
  // by `who(id).me`, never by comparing the word. It stays English until the sweep's last part (2.4) makes each of
  // those sentences a message of its own, so no French "Vous" (nor "Quelqu’un") lands in an English sentence meanwhile.
  return { ...ctx, me: ctx.household.me, person, who, name: (id) => nameIn(ctx.household, id) };
}

/** `who(id)` for a household: whether it is the reader, and their name ("Someone" in the page's language). */
export const whoIn = (h: Pick<Household, 'me' | 'people'>, id: string): Who => ({ me: id === h.me.id, name: h.people.find((p) => p.id === id)?.name || t('person.someone') });
/** `name(id)` for a household: the English "You" and "Someone" of the English sentences it still goes into. */
export const nameIn = (h: Pick<Household, 'me' | 'people'>, id: string): string => (id === h.me.id ? 'You' : h.people.find((p) => p.id === id)?.name || 'Someone');

export const roleLabel = (p: Pick<Person, 'role'>) => t(`role.${p.role}`);

/**
 * Who says yes for a kid: how many, and whether they are the kid's parents or, while the kid has none, the admins;
 * `anyone` when nobody can be named (a household with no admin, or only kids chosen as parents).
 */
export type Deciders = { ids: string[]; who: 'parent' | 'parents' | 'admin' | 'admins' | 'anyone' };
/**
 * Who settles what is for a kid (slice 1.3): a suggestion for them, a question to them and its answer. Their parents,
 * or the admins while they have none, as the server's `managesKid` has it; never the kid alone (a kid's own yes to a
 * suggestion still waits for one of them). `who` is what the messages choose by. A manager who is a kid manages no one
 * on the server, so is left out; `ids` may then be empty (as in a household with no admin), and `who` is then `anyone`:
 * every sentence about a kid names no one in that one place, never "the admins" or "Ada's parents" for nobody. Whether
 * parents are chosen at all is the kid's `managers`, not `who`.
 */
export function decidersOf(kid: Pick<Person, 'managers'>, people: Pick<Person, 'id' | 'role'>[]): Deciders {
  const admins = kid.managers.length === 0;
  const roleOf = (id: string) => people.find((p) => p.id === id)?.role;
  const ids = admins ? people.filter((p) => p.role === 'admin').map((p) => p.id)
    : kid.managers.filter((x, i, all) => all.indexOf(x) === i && roleOf(x) !== 'kid');
  if (!ids.length) return { ids, who: 'anyone' };
  return { ids, who: admins ? (ids.length === 1 ? 'admin' : 'admins') : ids.length === 1 ? 'parent' : 'parents' };
}

/** "Anne and Robin", "You and Robin": a kid's parents by name, the reader first as "you". */
export function parentNames(ids: string[], meId: string, h: Pick<Household, 'me' | 'people'>, you: string): string {
  const sorted = [...ids].sort((a, b) => Number(b === meId) - Number(a === meId));
  return listOf(sorted.map((x) => (x === meId ? you : whoIn(h, x).name)));
}
