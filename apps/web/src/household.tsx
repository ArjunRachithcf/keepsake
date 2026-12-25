// The household everyone signed in shares (people, roles, the currency), loaded once and reloaded after a change.
import { createContext, useContext } from 'react';
import type { Household, Person } from './api';
import { t } from './i18n';

export interface HouseholdCtx { household: Household; reload: () => Promise<void> }
export const HouseholdContext = createContext<HouseholdCtx | null>(null);

/** Someone as the reader reads them: whether it is the reader, and their name ("Someone", in the reader's language, for a person nobody named or nobody here knows). */
export interface Who { me: boolean; name: string }

export function useHousehold(): HouseholdCtx & { me: Person; who: (id: string) => Who; name: (id: string) => string; person: (id: string) => Person | undefined } {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('no household');
  const person = (id: string) => ctx.household.people.find((p) => p.id === id);
  const who = (id: string): Who => ({ me: id === ctx.household.me.id, name: person(id)?.name || t('person.someone') });
  // `name` writes the reader as "You" for the English sentences it still goes into: a page decides by `who(id).me`,
  // never by comparing the word. It stays English until the extraction sweep (slices 2.1–2.4) makes each of those
  // sentences a message of its own, so no French "Vous" lands in an English sentence meanwhile.
  return { ...ctx, me: ctx.household.me, person, who, name: (id) => { const w = who(id); return w.me ? 'You' : w.name; } };
}

export const roleLabel = (p: Pick<Person, 'role'>) => t(`role.${p.role}`);
