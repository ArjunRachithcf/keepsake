// The new look's blocks: a full-width field of colour with one thing said large (a number, a name). The colour says what
// it is: violet is someone's own day, deep teal and teal are shared celebrations, soft teal is any time.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { play, SPRING } from './motion';
import type { Celebration, GiftCounts } from './api';
import { inDays, listOf, longDay, nextOn, myToday } from './format';
import { t } from './i18n';
import { Link } from './ui';

export type Tone = 'deep' | 'teal' | 'violet' | 'soft';
/** A celebration as far as who is on it goes. */
export type OnIt = Pick<Celebration, 'people'> & Partial<Pick<Celebration, 'celebrated'>>;
/**
 * Who is celebrated on it (slice 6.1): only they have a list for it; the others join in. A server from before says only
 * who is on it, and every one of them was celebrated then.
 */
export const celebratedOn = (c: OnIt): string[] => c.celebrated ?? c.people;
/** Someone's own day: a birthday (a shared one too), or a celebration where one person is celebrated (slice 6.1). */
export const isOwnDay = (c: OnIt & Pick<Celebration, 'birthdays'>) => c.birthdays.length > 0 || celebratedOn(c).length === 1;
/** This person's own day: their birthday (a shared one too), or a celebration where they alone are celebrated; never someone else's. */
export const isOwnDayOf = (c: OnIt & Pick<Celebration, 'birthdays'>, personId: string) =>
  c.birthdays.some((b) => b.personId === personId) || (celebratedOn(c).length === 1 && celebratedOn(c)[0] === personId);
/** The age this person turns on it, if it is their birthday and the year is known. */
export const turning = (c: Pick<Celebration, 'birthdays'>, personId: string) => c.birthdays.find((b) => b.personId === personId)?.turns ?? null;
/** "Turns 42", or "Robin turns 42, Sam 40" on a shared birthday; empty when no year is known. */
export function turnsText(c: Pick<Celebration, 'birthdays'>, who: (id: string) => { me: boolean; name: string }): string {
  const known = c.birthdays.filter((b) => b.turns !== null);
  if (c.birthdays.length < 2) return !known[0] ? '' : t(who(known[0].personId).me ? 'birthday.youTurn' : 'birthday.turns', { age: known[0].turns! });
  return known.map((b, i) => {
    const w = who(b.personId);
    return t(w.me ? (i ? 'birthday.thenYou' : 'birthday.youTurn') : i ? 'birthday.thenName' : 'birthday.nameTurns', { name: w.name, age: b.turns! });
  }).join(', ');
}
/** Whether it is this person's birthday alone (not one shared with others). */
export const isOwnBirthday = (c: Pick<Celebration, 'birthdays'>, personId: string) => c.birthdays.length === 1 && c.birthdays[0]!.personId === personId;
/** Whether today is this person's birthday on it (a shared one too): its own day, not another day chosen to celebrate it.
 *  Celebrated earlier this year, its next own day is already next year's on the birthday itself (the server's
 *  `occurrence`); its date still says it is today. */
export const isBirthdayToday = (c: Pick<Celebration, 'ownDate' | 'date' | 'recurrence' | 'birthdays'>, personId: string, now = myToday()) =>
  c.birthdays.some((b) => b.personId === personId) && (c.ownDate === now || nextOn(c.date, c.recurrence === 'yearly', now) === now);
/** The age this person turns today, on their birthday: the age sent is the one they turn on its next own day, a year
 *  on when it was celebrated earlier this year. */
export function ageToday(c: Pick<Celebration, 'ownDate' | 'birthdays'>, personId: string, now = myToday()): number | null {
  const sent = turning(c, personId);
  if (sent === null) return null;
  const age = sent - (Number(c.ownDate.slice(0, 4)) - Number(now.slice(0, 4)));
  return age > 0 ? age : null;
}
/** On the reader's birthday celebrated earlier this year, the ages turned today, not next year's that are sent: "You
 *  turn 36 today" on their own, "Léo turns 30, you 36" on a shared one. */
export function turnsToday(c: Pick<Celebration, 'ownDate' | 'birthdays'>, meId: string, who: (id: string) => { me: boolean; name: string }, now = myToday()): string {
  const birthdays = c.birthdays.map((b) => ({ ...b, turns: ageToday(c, b.personId, now) }));
  const mine = birthdays.length === 1 && birthdays[0]!.personId === meId ? birthdays[0]!.turns : undefined;
  if (mine !== undefined) return mine === null ? '' : t('birthday.todayTurns', { age: mine });
  return turnsText({ birthdays }, who);
}
/** A celebration's name as its reader reads it: "Your birthday" for their own that Keepsake names, any other as it is. */
export const nameFor = (c: Pick<Celebration, 'name' | 'autoName' | 'birthdays'>, meId: string) => (c.autoName && isOwnBirthday(c, meId) ? t('birthday.yours') : c.name);
/**
 * Whose lists a celebration has, over them and on the way there: "everyone's" only where it is more than one person's
 * own day. Only the celebrated have one (slice 6.1): whoever joins in is not named.
 */
export function listsWords(c: OnIt & Pick<Celebration, 'name' | 'birthdays'> & Partial<Pick<Celebration, 'autoName'>>, meId: string, name: (id: string) => string): { title: string; footer: string; go: string } {
  if (!isOwnDay(c)) return { title: t('lists.everyone'), footer: t('lists.everyoneFoot'), go: t('lists.seeEveryone', { name: c.name }) };
  const mine = celebratedOn(c).includes(meId);
  // the reader first, decided by id (a person named "you" is not the reader)
  const names = listOf(celebratedOn(c).filter((p) => p !== meId).map(name));
  return {
    title: !mine ? t('lists.what', { names }) : celebratedOn(c).length === 1 ? t('lists.whatYou') : t('lists.whatYouAnd', { names }),
    footer: t(mine && celebratedOn(c).length === 1 ? 'lists.footYours' : 'lists.foot'),
    go: mine ? (c.autoName && isOwnBirthday(c, meId) ? t('birthday.see') : t('lists.see', { name: c.name })) : t('lists.seeWhat', { names }),
  };
}
/** "Turns 42 in 9 days"; celebrated on another day, "Celebrating in 13 days": they turn 42 on their own day. */
export function comingLine(c: Celebration, personId: string): string {
  const age = turning(c, personId);
  const what = c.nextDate !== c.ownDate ? 'celebrating' : age ? 'turns' : 'named';
  const params = { what, age: age ?? 0, name: c.name };
  return c.daysUntil <= 31 ? t('coming.in', { ...params, when: inDays(c.daysUntil) }) : t('coming.on', { ...params, date: longDay(c.nextDate) });
}
/**
 * What a giver reads of a list (slice 5.2): "2 of 3 free", "All taken", or "No wishes for it yet" (counted for one day
 * and the any-time wishes: the person may have wishes for another; "No wishes yet" when no day is coming, `day` false,
 * and there is no "it"); null with no counts (a kid).
 */
export function freeText(c: GiftCounts | null, day = true): string | null {
  if (!c) return null;
  return c.total === 0 ? t(day ? 'year.noWishes' : 'person.count', { n: 0 }) : c.free === 0 ? t('family.allTaken') : t('family.free', { free: c.free, total: c.total });
}
/** Colours for celebrations in their order: own days violet, the others deep and teal in turn. */
export function tones(list: (OnIt & Pick<Celebration, 'id' | 'birthdays'>)[]): Map<string, Tone> {
  let n = 0;
  return new Map(list.map((c) => [c.id, isOwnDay(c) ? 'violet' : n++ % 2 ? 'teal' : 'deep']));
}
/** "Christmas, 24 December"; "Your birthday, 4 March" to its person, given their id */
export const titled = (c: Celebration, meId?: string) => t('lists.titled', { name: meId ? nameFor(c, meId) : c.name, date: longDay(c.nextDate) });

/** Words as large as they fit one line of the screen, at most `max` px at the browser's default text size (set in rem,
 *  so the cap follows the reader's text size; the fit to the screen's width does not). `--w` is the longest word: where
 *  the words wrap (a Family tile beside others, slice 0.7c), they fit the tile one word to a line at most. */
export function Large({ children, max, as: As = 'span', wide = max }: { children: string | number; max: number; wide?: number; as?: 'span' | 'p' }) {
  const words = String(children);
  const longest = Math.max(2, ...words.split(/\s+/).map((w) => [...w].length));
  return <As className="ks-large" style={{ '--n': Math.max(2, words.length), '--w': longest, '--max': `${max / 16}rem`, '--wide': `${wide / 16}rem` } as React.CSSProperties}>{typeof children === 'number' ? <Rolling n={children} /> : children}</As>;
}

/** A number that counts: when it changes, the new one rolls in from the side it comes from. */
function Rolling({ n }: { n: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const was = useRef(n);
  useLayoutEffect(() => {
    if (was.current === n) return;
    play(ref.current, [{ transform: `translateY(${n > was.current ? 45 : -45}%) scale(.8)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 560, { easing: SPRING });
    was.current = n;
  }, [n]);
  return <span ref={ref} className="ks-rolling">{n}</span>;
}

/** `pills`: short things said apart from the line, what waits for the reader first (a Family block, slice 4.8); read
 *  out as sentences after it. */
export function Block({ to, tone, title, large, sub, pills = [], children, orbs = true, max = 92, wide = 136, className = '' }: {
  to: string; tone: Tone; title?: ReactNode; large: string | number; sub?: ReactNode; pills?: string[]; children?: ReactNode; orbs?: boolean; max?: number; wide?: number; className?: string;
}) {
  return (
    <Link to={to} className={`ks-block tone-${tone}${orbs && tone !== 'soft' ? ' has-orbs' : ''} ${className}`}>
      {title && <span className="ks-block-title">{title}</span>}
      <Large max={max} wide={wide}>{large}</Large>
      {sub && <span className="ks-block-sub">{sub}</span>}
      {pills.length > 0 && <span className="ks-block-pills">{pills.map((x) => <span key={x} className="ks-block-pill"><span className="sr-only">. </span>{x}</span>)}</span>}
      {children}
    </Link>
  );
}

/** A block shrunk to its name and its number. */
export function Strip({ to, tone, title, count }: { to: string; tone: Tone; title: string; count?: number | string }) {
  return <Link to={to} className={`ks-strip tone-${tone}`}><span>{title}</span>{count !== undefined && <b>{count}</b>}</Link>;
}
