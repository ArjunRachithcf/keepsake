// The household everyone signed in shares (people, roles, the currency), loaded once and reloaded after a change.
import { createContext, useCallback, useContext, useRef } from 'react';
import type { Household, Person } from './api';
import { listOf } from './format';
import { t } from './i18n';

export interface HouseholdCtx { household: Household; reload: () => Promise<void> }
export const HouseholdContext = createContext<HouseholdCtx | null>(null);

/** Someone as the reader reads them: whether it is the reader, and their name ("Someone", in the reader's language, for a person nobody named or nobody here knows). */
export interface Who { me: boolean; name: string }

export function useHousehold(): HouseholdCtx & { me: Person; who: (id: string) => Who; person: (id: string) => Person | undefined; called: (r: { id: string; name: string; callName?: string }, o?: { ownName?: boolean }) => string } {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('no household');
  const person = (id: string) => ctx.household.people.find((p) => p.id === id);
  const who = (id: string) => whoIn(ctx.household, id);
  const called = (r: { id: string; name: string; callName?: string }, o?: { ownName?: boolean }) => calledIn(ctx.household, r, o) || t('person.someone');
  // a page names people with `who(id)` and decides by `who(id).me`, never by comparing a word: since the sweep's last
  // part (slice 2.4) no sentence takes an English "You" or "Someone" put in from outside
  return { ...ctx, me: ctx.household.me, person, who, called };
}

/**
 * The reader's own day, for a page that loads what the server counts on it (`daysUntil`, `nextDate`, `upcoming`, slice
 * 3.5): `zone` is the zone it is counted in, so a page that reads its answer again when `zone` changes (the one this
 * device sent after the page was drawn, or one chosen in the account sheet) shows the same days as the page's own
 * helpers (`myToday()`), which follow the household's answer at once. `newest()`, called as a page asks, gives a test
 * of whether that question is still the page's last: only the last one's answer is drawn, so one asked on the old zone
 * and still on its way never lands over the new one (the load still ends, for whatever waits on it).
 */
export function useMyDay(): { zone: string; newest: () => () => boolean } {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('no household');
  const asked = useRef(0);
  const newest = useCallback(() => {
    const mine = ++asked.current;
    return () => mine === asked.current;
  }, []);
  return { zone: ctx.household.me.timeZone ?? ctx.household.timeZone, newest };
}

/**
 * `who(id)` for a household: whether it is the reader, and the word for them in a sentence (`calledIn`, slice 4.7:
 * what the reader calls them, else their first name), "Someone" in the page's language for nobody named or known.
 */
export const whoIn = (h: Pick<Household, 'me' | 'people'>, id: string): Who => {
  const p = h.people.find((x) => x.id === id);
  return { me: id === h.me.id, name: (p && calledIn(h, p)) || t('person.someone') };
};

/** The first word of a name ("Anne" of "Anne Rao"); a name of one word, whole. */
export const firstWord = (name: string): string => name.trim().split(/\s+/u)[0] ?? '';

/**
 * The word for someone in running copy (slice 4.7: "Papa hosts", "Anne says yes or no"): what the reader calls them
 * (`callName`, theirs alone), else their first name; their whole name where someone else in the reader's family has
 * the same first name, so two Annes stay apart. Headers and their own page's title keep the whole name. `r`: a person
 * of an answer (a PersonRef or a Person); one the household does not list (a co-celebrant) is read as it comes.
 */
export function calledIn(h: Pick<Household, 'people'>, r: { id: string; name: string; callName?: string }, o: { ownName?: boolean } = {}): string {
  const p = h.people.find((x) => x.id === r.id);
  // `ownName`: their name, never the reader's word for them (the row that says what the reader calls them)
  const call = o.ownName ? undefined : r.callName ?? p?.callName;
  if (call) return call;
  const name = p?.name || r.name;
  const first = firstWord(name);
  if (!first) return name;
  const same = (x: { id: string; name: string }) => x.id !== r.id && firstWord(x.name).toLocaleLowerCase() === first.toLocaleLowerCase();
  return h.people.some(same) ? name : first;
}

export const roleLabel = (p: Pick<Person, 'role'>) => t(`role.${p.role}`);

/**
 * Who says yes for a kid: how many, and whether they are the kid's parents or, while the kid has none, the admins;
 * `anyone` when nobody can be named (a household with no admin, or only kids chosen as parents).
 */
export type Deciders = { ids: string[]; who: 'parent' | 'parents' | 'keeper' | 'keepers' | 'admin' | 'admins' | 'anyone'; unnamed?: true };
/**
 * Who settles what is for a kid (slice 1.3): a suggestion for them, a question to them and its answer. Their parents,
 * or the admins while they have none, as the server's `managesKid` has it; never the kid alone (a kid's own yes to a
 * suggestion still waits for one of them). `who` is what the messages choose by. A manager who is a kid manages no one
 * on the server, so is left out; `ids` may then be empty (as in a household with no admin), and `who` is then `anyone`:
 * every sentence about a kid names no one in that one place, never "the admins" or "Ada's parents" for nobody. Whether
 * parents are chosen at all is the kid's `managers`, not `who`.
 *
 * `viewer`, when given, is the reader (slice 4.2, ADR 0018 4.1b): a kid's `managers` lists only the parents the reader
 * sees, so once circles are shaped an empty list may hide parents in another circle. To a reader who is no admin it
 * then says nobody: `who` is `anyone` (the sentences that name no one) and `unnamed` is set, so a page still offers
 * what it offers when someone answers (Ask) and says nothing about who keeps the list. Admins see everyone, so to them
 * an empty list is no parent chosen.
 *
 * A kept grown-up (slice 4.5, `kept`) is decided for the same way, by their keepers: `who` is then `keeper` or
 * `keepers` where a kid's would be `parent` or `parents`, so no sentence calls them anyone's parents.
 */
export function decidersOf(kid: Pick<Person, 'managers'> & Partial<Pick<Person, 'role' | 'kept'>>, people: Pick<Person, 'id' | 'role'>[], viewer?: Pick<Person, 'role'>): Deciders {
  const admins = kid.managers.length === 0;
  if (admins && viewer && viewer.role !== 'admin') return { ids: [], who: 'anyone', unnamed: true };
  const roleOf = (id: string) => people.find((p) => p.id === id)?.role;
  const ids = admins ? people.filter((p) => p.role === 'admin').map((p) => p.id)
    : kid.managers.filter((x, i, all) => all.indexOf(x) === i && roleOf(x) !== 'kid');
  if (!ids.length) return { ids, who: 'anyone' };
  // a kept grown-up's (slice 4.5) are their keepers, never their parents
  const keepers = kidIsKeptGrownUp(kid);
  return { ids, who: admins ? (ids.length === 1 ? 'admin' : 'admins') : ids.length === 1 ? (keepers ? 'keeper' : 'parent') : keepers ? 'keepers' : 'parents' };
}

/**
 * Someone others keep (slice 4.5, ADR 0018), as the server's `isKeptOrKid` has it: a kid, or a grown-up without an
 * account. Their keepers (the admins while none is set) decide for them; the person never does.
 */
export const keptOrKid = <P extends Partial<Pick<Person, 'role' | 'kept'>>>(p: P | undefined): p is P => p?.role === 'kid' || p?.kept === true;
/** A kept grown-up: their deciders are keepers, not parents. */
const kidIsKeptGrownUp = (p: Partial<Pick<Person, 'role' | 'kept'>>): boolean => p.kept === true && p.role !== 'kid';

/** "Anne and Robin", "You and Robin": a kid's parents by name, the reader first as "you". */
export function parentNames(ids: string[], meId: string, h: Pick<Household, 'me' | 'people'>, you: string): string {
  const sorted = [...ids].sort((a, b) => Number(b === meId) - Number(a === meId));
  return listOf(sorted.map((x) => (x === meId ? you : whoIn(h, x).name)));
}
