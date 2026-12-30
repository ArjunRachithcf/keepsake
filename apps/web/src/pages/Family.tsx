// Family (spec §4): a block per person, whoever celebrates next first and largest, two on the same day the same size
// (slice 4.8), with what a giver can do (slice 5.2, `GET /family`): how many of their wishes are free for their next day
// and how many you are getting; what waits for you is a pill (how many wait for your yes, an ask to celebrate together),
// and so is a birthday celebrated together, on each of its people's blocks (Family answer 7). Then, each under its
// heading (slice 1.7), "You" ("About you" at /you, with how much givers know: slice 4.8) and, for grown-ups, "Manage":
// adding someone (a child, or a grown-up who signs in: slice 4.4, also under the plus), for a circle's stewards who is
// in it, and for admins Family settings. Kids see all of it but "Manage". Only the people the reader sees are here
// (ADR 0018); in two or more circles, a chip row shows one circle at a time (slice 4.2).
import { useEffect, useRef, useState } from 'react';
import { useAdding, useSomeoneChoice } from '../adding';
import { api, DEFAULT_EDGE_NAME, type Celebration, type Family as Lines, type FamilyPerson, type Person, type PersonPage, type Profile } from '../api';
import { Icon } from '../icons';
import { useGo } from '../router';
import { Block, celebratedOn, comingLine, freeText, isOwnDayOf, type Tone } from '../blocks';
import { eitherOf, listOf } from '../format';
import { decidersOf, parentNames, useHousehold, useMyDay } from '../household';
import { rich, t } from '../i18n';
import { Chips, Group, Link, Notice, usePageTitle } from '../ui';
import { KeptCircles, myCircles } from '../circles';
import { AddSomeone } from '../someone';
import { profileStatus } from '../profile';

/** Everyone else's colours, in turn; never `soft`, which is yours. */
export const TONES: Tone[] = ['violet', 'teal', 'deep'];
const SIZES = [96, 64, 48, 38];

/** Someone's next day: their own (their birthday, or a celebration of them alone) if one is coming, else the next
 *  celebration they are in; the server's `GET /family` picks the same one to count. */
export function nextOf(id: string, upcoming: Celebration[]): Celebration | undefined {
  // the days they are celebrated on (slice 6.1), as the server's `family` reads them
  const theirs = upcoming.filter((c) => celebratedOn(c).includes(id));
  return theirs.find((c) => isOwnDayOf(c, id)) ?? theirs[0];
}

/** What the page last showed, for whoever is signed in: it is there at once on the way back, and a person's page starts with it. */
interface Seen { me: string; upcoming: Celebration[] | null; lines: Record<string, FamilyPerson>; profile: Profile | null }
let seen: Seen | null = null;
export const familySeen = (me: string) => (seen?.me === me ? seen : null);

/** Whoever celebrates next first: own days by how soon, then the rest in the household's order. */
export function inOrder(people: Person[], upcoming: Celebration[]): Person[] {
  const rank = (p: Person) => { const c = nextOf(p.id, upcoming); return c && isOwnDayOf(c, p.id) ? c.daysUntil : 10_000; };
  return [...people].sort((a, b) => rank(a) - rank(b));
}
/**
 * How large each block in `order` is, 0 the largest to 3 (slice 4.8, Family answer 1): whoever's own day comes next is
 * the largest, the next smaller, and so on; ties are compared by date, so two whose own day is the same (a birthday
 * celebrated together, two born on one day) are the same size. Those with no own day coming are all the size after
 * the last day, never the largest while someone's day is coming. Where no one's is (no birthdays entered yet, or still
 * loading), the first block keeps the poster look: the largest, with the orbs, the others one size smaller.
 */
export function sizesOf(order: Person[], upcoming: Celebration[]): number[] {
  const on = order.map((p) => { const c = nextOf(p.id, upcoming); return c && isOwnDayOf(c, p.id) ? c.nextDate : null; });
  const days = [...new Set(on.filter((d): d is string => d !== null))];
  if (!days.length) return on.map((_, i) => (i ? 1 : 0));
  return on.map((d) => Math.min(d === null ? days.length : days.indexOf(d), SIZES.length - 1));
}
/** The colour of someone's block, and so of their page: soft for yourself. */
export function toneOf(id: string, me: string, people: Person[], upcoming: Celebration[]): Tone {
  const i = inOrder(people.filter((p) => p.id !== me), upcoming).findIndex((p) => p.id === id);
  return i < 0 ? 'soft' : TONES[i % TONES.length]!;
}

/** `askAdmin`: they opened Family settings, which are the admins' (App.tsx), so the page says whom to ask. */
export function Family({ askAdmin = false }: { askAdmin?: boolean }) {
  const { household, me, who } = useHousehold();
  const { added } = useAdding();
  const [upcoming, setUpcoming] = useState<Celebration[] | null>(() => familySeen(me.id)?.upcoming ?? null);
  const [lines, setLines] = useState<Record<string, FamilyPerson>>(() => familySeen(me.id)?.lines ?? {});
  // your sizes and likes, for the status on "About you"
  const [profile, setProfile] = useState<Profile | null>(() => familySeen(me.id)?.profile ?? null);
  const [adding, setAdding] = useState(false);
  const [chip, setChip] = useState('all');
  const go = useGo();
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(t('tab.family'), h1);
  // a grown-up's plus asks "a wish, a celebration or someone?" here
  useSomeoneChoice(() => setAdding(true));
  const others = household.people.filter((p) => p.id !== me.id);
  const ids = others.map((p) => p.id).join(' ');
  // read again when the reader's day moves to another zone (useMyDay); an answer from before that never lands
  const { zone } = useMyDay();
  useEffect(() => {
    let live = true;
    api<{ upcoming: Celebration[] }>('/celebrations').then((c) => { if (live) setUpcoming(c.upcoming); }, () => { if (live) setUpcoming([]); });
    // one answer for every block, in place of a page per person (slice 5.2); a server from before it has none, and the
    // blocks then say when their day is and what waits, as before
    api<Lines>('/family').then((f) => { if (live) setLines(Object.fromEntries((f.people ?? []).map((l) => [l.personId, l]))); }, () => undefined);
    // what givers read about you; without it the row says what is there, as before
    api<PersonPage>(`/people/${me.id}`).then((p) => { if (live) setProfile(p.profile); }, () => undefined);
    return () => { live = false; };
  }, [ids, added, zone, me.id]);

  useEffect(() => { seen = { me: me.id, upcoming, lines, profile }; }, [me.id, upcoming, lines, profile]);

  // a kid's parents, read-only, for everyone (slice 1.8); none chosen says nothing here: the kid's page explains it
  const parentsLine = (p: Person) => {
    const d = decidersOf(p, household.people);
    return d.who === 'parent' || d.who === 'parents' ? t('parents.line', { names: parentNames(d.ids, me.id, household, t('parents.you')) }) : null;
  };
  // the day the server counted, when it said one; else the same choice made here
  const at = (p: Person) => (upcoming && (upcoming.find((c) => c.id === lines[p.id]?.next) ?? nextOf(p.id, upcoming))) || undefined;
  // the chip row (slice 4.2): the circles the reader is in, when two or more; a chip whose circle is gone shows All
  const mine = myCircles(household);
  const circle = mine.length > 1 ? mine.find((c) => c.id === chip) : undefined;
  const order = inOrder(circle ? others.filter((p) => p.circles?.includes(circle.id)) : others, upcoming ?? []);
  // in no circle, they see only themselves and the kids they keep (`others`, then): said instead of "Nobody else is here yet."
  const alone = Boolean(household.circles) && me.role !== 'admin' && me.circles?.length === 0;
  const sub = (p: Person) => {
    const c = at(p);
    const l = lines[p.id];
    return [
      c ? comingLine(c, p.id) : null,
      // "2 of 3 free" for that day and the any-time wishes, as the page it opens counts them with that day chosen; a
      // kid reads no counts (slice 5.2), only how many wishes there are
      l ? (l.counts ? freeText(l.counts, Boolean(l.next)) : t(l.wishes === 0 && l.next ? 'year.noWishes' : 'person.count', { n: l.wishes })) : null,
      l?.counts?.mine ? t('family.mine', { n: l.counts.mine }) : null,
      p.role === 'kid' ? parentsLine(p) : null,
    ].filter(Boolean).join('. ');
  };
  // what waits for the reader, as pills under the line (slice 4.8, Family tab row 3), and a birthday celebrated together
  // marked on each of its people's blocks (Family answer 7: two blocks, not one)
  const pills = (p: Person) => {
    const l = lines[p.id];
    if (!l) return [];
    const withYou = l.joinedWith.includes(me.id);
    const others = listOf(l.joinedWith.filter((x) => x !== me.id).map((x) => who(x).name));
    return [
      l.waiting ? t('family.waiting', { n: l.waiting }) : null,
      l.together ? t('family.asksTogether') : null,
      !l.joinedWith.length ? null : withYou ? (others ? t('family.togetherYouAnd', { names: others }) : t('family.togetherYou')) : t('family.together', { names: others }),
    ].filter((x): x is string => x !== null);
  };
  const sizes = sizesOf(order, upcoming ?? []);
  const admin = me.role === 'admin';
  const admins = household.people.filter((p) => p.role === 'admin').map((p) => p.name);
  const chev = <Icon name="chevronRight" className="icon row-chev" />;
  return (
    <>
      <header className="ks-plain-head">
        <h1 className="ks-step-title" ref={h1} tabIndex={-1}>{t('tab.family')}</h1>
        <p className="ks-step-sub">{alone ? t('family.unplaced', { kids: others.length ? 'yes' : 'no' }) : t(others.length ? 'family.sub' : 'family.empty')}</p>
        {!others.length && admin && <p className="ks-step-sub">{rich('family.emptyAdmin', { how: household.mode !== 'standalone' && !household.inviteUrl ? 'edge' : 'other', edge: household.edgeName ?? DEFAULT_EDGE_NAME }, { link: (c) => <Link key="settings" to="/household" className="ks-inline-link">{c}</Link> })}</p>}
        {askAdmin && <Notice>{t('family.onlyAdmins', { who: admins.length ? 'some' : 'none', names: eitherOf(admins) })}</Notice>}
        {mine.length > 1 && others.length > 0 && <Chips label={t('family.chipsLabel')} value={circle?.id ?? 'all'} options={[{ id: 'all', label: t('family.chipAll') }, ...mine.map((c) => ({ id: c.id, label: c.name }))]} onChange={setChip} />}
      </header>
      {upcoming && circle && order.length === 0 && <p className="ks-step-sub">{t('family.circleEmpty', { name: circle.name })}</p>}
      {upcoming && order.length > 0 && <nav className="ks-blocks is-people" aria-label={circle ? t('family.blocksOf', { name: circle.name }) : t('family.blocks')}>
        {/* each keeps its colour (their page's) whichever circle shows; the next of those shown is the biggest */}
        {order.map((p, i) => <Block key={p.id} to={`/family/${p.id}`} tone={circle ? toneOf(p.id, me.id, household.people, upcoming) : TONES[i % TONES.length]!} large={p.name} sub={sub(p) || t(p.role === 'kid' ? 'role.kid' : 'role.adult')} pills={pills(p)} max={SIZES[sizes[i]!]!} wide={sizes[i] ? 72 : 136} orbs={sizes[i] === 0} className={`is-size-${sizes[i]}`} />)}
      </nav>}
      {/* after a gap, under headings of their own, so "You" no longer reads as one more person, and clear of the tab bar */}
      {upcoming && <div className="ks-family-more">
        <Group title={t('family.you')}>
          {/* your profile, not your page as givers see it (Family answer 2), with how much of it givers have */}
          <li><Link to="/you" className="row row-link">
            <span className="row-main"><span className="row-title">{t('account.aboutYou')}</span><span className="row-sub wrap">{t('account.aboutYouSub')}</span>{profile && <span className="row-foot ks-you-status">{profileStatus(profile)}</span>}</span>{chev}
          </Link></li>
        </Group>
        {me.role !== 'kid' && (
          <Group title={t('family.manage')}>
            {/* every grown-up may add a child (spec, 2026-12-25), so "Add someone" stays here for all of them */}
            <li><button type="button" className="row row-link" onClick={() => setAdding(true)}>
              <span className="row-main"><span className="row-title">{t('someone.title')}</span><span className="row-sub wrap">{t('someone.sub')}</span></span>{chev}
            </button></li>
            <KeptCircles />
            {admin && <li><Link to="/household" className="row row-link">
              <span className="row-main"><span className="row-title">{t('family.settings')}</span><span className="row-sub wrap">{t('family.settingsSub')}</span></span>{chev}
            </Link></li>}
          </Group>
        )}
      </div>}
      {me.role !== 'kid' && <AddSomeone open={adding} onClose={() => setAdding(false)} onAdded={(id) => go(`/family/${id}`)} />}
    </>
  );
}
