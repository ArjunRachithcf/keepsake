// My wishes (spec §4, home): how long until the next celebration, then a block per list with how many wishes it has;
// opened, the block is the page and the other lists shrink to their names. Gifts received (with their thank-yous) and
// gifts given have a page of their own. What waits for an answer (questions, suggestions, kids' wishes) comes first;
// for a giver then what they are giving and what of others comes up, with how much of it is free (slice 5.2).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdding, usePlus } from '../adding';
import { api, message, type Home, type Wish } from '../api';
import { ageToday, Block, celebratedOn, freeText, isBirthdayToday, Large, listsWords, nameFor, Strip, titled, tones, type Tone } from '../blocks';
import { Countdown, countedIn, Orbs } from '../countdown';
import { day, inDays, listOf, shortMoney } from '../format';
import { useHousehold, useMyDay } from '../household';
import { Icon } from '../icons';
import { glide, still, useRows } from '../motion';
import { TogetherAsks } from '../same-day';
import { Group, Link, Notice, Sheet, Switch, TopLine, usePageTitle, Balls } from '../ui';
import { Loading } from '../logo';
import { knownWishes, WishRow } from '../wish';
import { isOffList } from '../off-list';
import { SaidNoGroup } from '../said-no';
import { WishForm } from '../wish-form';
import { HomeAnswers, HomeQuestions } from '../questions';
import { t } from '../i18n';
import { NoticesGroup, ThankYou } from '../notify';
import { ThanksPicture } from '../picture';
import { inPlaces, moved, useReorder } from '../reorder';
import { isFresh, isWrapped, keepUnwrapped, Unwrap, unwrapped, useFrom } from '../unwrap';

/**
 * Whether a celebration is planned together, for home's "Nothing planned together yet": one that is not a birthday, with
 * others on it, whoever of them is celebrated (slice 6.1: Mother's Day for one, the others joining in, is one).
 */
const together = (c: Pick<Home['celebrations'][number], 'people' | 'birthdays'>) => !c.birthdays.length && c.people.length > 1;

/** "A kite, Wool socks and 2 more", in the page's language */
export function andMore(names: string[], shown = 2): string {
  const rest = names.length - shown;
  return listOf(rest > 0 ? [...names.slice(0, shown), t('wishes.nMore', { n: rest })] : names);
}

interface List { id: string; title: string; add: string; tone: Tone; wishes: Wish[] }
/** Your wishes by list: each celebration you are celebrated on (slice 6.1: one you join in has no list of yours), what
 *  is left of earlier ones, and any time (always last). Given the reader's id, their own birthday's list is "Your
 *  birthday, 4 March", and its add row says "your birthday" too. */
export function listsOf(home: Pick<Home, 'celebrations' | 'wishes'>, meId?: string): List[] {
  const celebrations = meId ? home.celebrations.filter((c) => celebratedOn(c).includes(meId)) : home.celebrations;
  const tone = tones(celebrations);
  const known = new Set(celebrations.map((c) => c.id));
  // a newer server's wish state is in no list (slice 0.8); the order sent back still holds every wish (`put`)
  const wishes = knownWishes(home.wishes);
  const earlier = wishes.filter((w) => w.celebrationId && !known.has(w.celebrationId));
  return [
    ...celebrations.map((c) => ({ id: c.id, title: titled(c, meId), add: meId && nameFor(c, meId) !== c.name ? t('birthday.addWish') : t('plus.wishFor', { name: c.name }), tone: tone.get(c.id)!, wishes: wishes.filter((w) => w.celebrationId === c.id) })),
    ...(earlier.length ? [{ id: 'earlier', title: t('wishes.earlier'), add: '', tone: 'teal' as const, wishes: earlier }] : []),
    { id: 'any', title: t('wishes.anyTime'), add: t('wishes.addAnyTime'), tone: 'soft', wishes: wishes.filter((w) => !w.celebrationId) },
  ];
}

export function MyWishes({ list: open }: { list?: string }) {
  const { household, me, who } = useHousehold();
  const { add, added, celebrate } = useAdding();
  const [home, setHome, setHomeNow] = useRows<Home>();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Wish | null>(null);
  const [reorder, setReorder] = useState(false);
  const [loaded, setLoaded] = useState(0);
  // gifts unwrapped on this device, and the one just opened
  const [opened, setOpened] = useState(unwrapped);
  const [current, setCurrent] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  // read again when the reader's day moves to another zone (useMyDay), so the countdown agrees with its line
  const { zone, newest } = useMyDay();
  const load = useCallback(async () => {
    const last = newest();
    setLoaded((n) => n + 1);
    try { const h = await api<Home>('/home'); if (last()) { setHome(h); setError(null); } } catch (e) { if (last()) setError(message(e)); }
  }, [setHome, newest]);
  useEffect(() => { void load(); }, [load, added, zone]);

  const lists = home ? listsOf(home, me.id) : [];
  const list = lists.find((l) => l.id === open);
  const forList = list ? (list.id === 'any' || list.id === 'earlier' ? null : list.id) : undefined;
  usePlus(list ? t('plus.wish') : null, () => add(forList));
  const ul = useRef<HTMLUListElement>(null);
  // the order is one order over all your wishes: a move within a list changes only the places of that list
  const put = (from: number, to: number) => {
    if (!home || !list) return;
    const part = moved(list.wishes, from, to);
    const ids = inPlaces(home.wishes.map((w) => w.id), part.map((w) => w.id));
    const by = new Map(home.wishes.map((w) => [w.id, w]));
    setHomeNow({ ...home, wishes: ids.map((x) => by.get(x)!) });
    setSaid(t('wishes.movedTo', { wish: list.wishes[from]!.name, n: to + 1 }));
    saving.current = saving.current.then(() => api(`/people/${me.id}/wish-order`, { method: 'PUT', body: { wishIds: ids } })).then(() => undefined, async (e) => { await load(); setError(message(e)); });
  };
  const saving = useRef<Promise<void>>(Promise.resolve());
  const grip = useReorder(ul, put);
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(list ? list.title : open === 'received' ? t('wishes.received') : open === 'given' ? t('wishes.gave') : t('wishes.title'), h1);

  if (!home) return <div className="ks-plain"><h1 className="ks-step-title" ref={h1} tabIndex={-1}>{t('wishes.title')}</h1>{error ? <Notice kind="error" title={t('shell.noAnswer')}>{error}</Notice> : <Loading />}</div>;
  const back = <TopLine back={{ to: '/', label: t('wishes.title') }} />;
  const strips = (except: string) => lists.filter((l) => l.id !== except && (l.wishes.length > 0 || l.id === 'any')).map((l) => <Strip key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} count={l.wishes.length} />);
  const problem = error && <Notice kind="error">{error}</Notice>;
  const edit = (
    <Sheet full title={t('wishes.change')} open={editing !== null} onClose={() => setEditing(null)}>
      {editing && <WishForm personId={editing.personId} wish={editing} celebrations={home.celebrations} onDone={() => { setEditing(null); void load(); }} />}
    </Sheet>
  );

  if (list) {
    const n = list.wishes.length;
    const step = (from: number, to: number) => glide(ul.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? [], () => put(from, to));
    return (
      <>
        {back}
        <section className={`ks-open tone-${list.tone}${list.tone === 'soft' ? '' : ' has-orbs'}`}>
          {list.tone !== 'soft' && <Balls />}
          <div className="ks-inner">
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">{list.title}<span className="sr-only">{t('wishes.count', { n })}</span></h1>
            <div aria-hidden="true"><Large max={92} wide={136}>{n}</Large></div>
            {problem}
            <p className="sr-only" aria-live="polite">{said}</p>
            <ul className="ks-rows" ref={ul}>
              {list.wishes.map((w, i) => (
                <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} showFor={false}
                  move={reorder ? { up: i > 0 ? () => step(i, i - 1) : undefined, down: i < n - 1 ? () => step(i, i + 1) : undefined, grip: grip(i) } : undefined} />
              ))}
              {list.id !== 'earlier' && <li><button type="button" className="ks-row-button" onClick={() => add(forList)}><span>{list.add}</span><Icon name="plus" /></button></li>}
            </ul>
            <p className="ks-foot">{t(list.id === 'any' ? 'wishes.footAnyTime' : 'wishes.foot')}</p>
            {n > 1 && <button type="button" className="ks-text" aria-pressed={reorder} onClick={() => setReorder(!reorder)}>{reorder ? t('wishes.orderDone') : t('wishes.order')}</button>}
          </div>
        </section>
        <nav className="ks-blocks is-strips" aria-label={t('wishes.otherLists')}>{strips(list.id)}</nav>
        {edit}
      </>
    );
  }

  const wrapped = home.thanks.filter((x) => isWrapped(x, opened));
  const received = receivedTitle(home.thanks, me.id, (id) => who(id).name);
  if (open === 'received') {
    const now = home.thanks.find((x) => x.wish.id === current) ?? null;
    const shown = home.thanks.filter((x) => x !== now && !wrapped.includes(x));
    const keep = (ids: string[]) => { keepUnwrapped(ids); setOpened((o) => [...o, ...ids]); };
    return (
      <>
        {back}
        <section className="ks-open tone-teal has-orbs">
          <Balls />
          <div className="ks-inner">
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">{received}<span className="sr-only"> {home.thanks.length}</span></h1>
            <div aria-hidden="true"><Large max={150} wide={180}>{home.thanks.length}</Large></div>
            {(wrapped.length > 0 || now) && <p className="ks-block-title" role="status">{wrapped.length ? t('wishes.wrapped', { n: wrapped.length }) : t('wishes.allUnwrapped')}</p>}
            {(wrapped.length > 0 || now) && <Unwrap gifts={wrapped} current={now} onOpen={(id) => { setCurrent(id); keep([id]); }} onNext={() => setCurrent(null)} onAll={() => { setCurrent(null); keep(wrapped.map((x) => x.wish.id)); }} onChanged={load} />}
            <ul className="ks-rows">
              {shown.map((x) => <ReceivedRow key={x.wish.id} x={x} onChanged={load} />)}
            </ul>
            <p className="ks-foot">{t('wishes.receivedFoot')}</p>
          </div>
        </section>
        <nav className="ks-blocks is-strips" aria-label={t('wishes.lists')}>{strips('')}</nav>
      </>
    );
  }

  if (open === 'given') {
    return (
      <>
        {back}
        <section className="ks-open tone-deep has-orbs">
          <Balls />
          <div className="ks-inner">
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">{t('wishes.gave')}<span className="sr-only">{t('wishes.gaveCount', { n: home.gave.length })}</span></h1>
            <div aria-hidden="true"><Large max={92} wide={136}>{home.gave.length}</Large></div>
            <ul className="ks-rows">{home.gave.map((x) => <GaveRow key={x.wish.id} wishId={x.wish.id} name={x.wish.name} line={[x.celebration?.name, day(x.on)].filter(Boolean).join(' · ')} named={x.named} onChanged={load} />)}</ul>
            <p className="ks-foot">{t('wishes.gaveFoot')}</p>
            {home.thanked.length > 0 && <>
              <h2 className="ks-block-title">{t('wishes.thankedBy')}</h2>
              <ul className="ks-rows">
                {home.thanked.map((x) => (
                  <li key={x.id} className="row"><span className="row-main">
                    <span className="row-title wrap">{t('wishes.thanked', { name: x.from?.name || t('person.someone'), text: x.text })}</span>
                    <span className="row-sub wrap">{[x.wish.name, day(x.on), x.by ? t('wishes.writtenBy', { name: x.by.name }) : null].filter(Boolean).join(' · ')}</span>
                    {/* its photo or drawing, if it came with one (slice 5.7) */}
                    <ThanksPicture wishId={x.wish.id} picture={x.picture} />
                  </span></li>
                ))}
              </ul>
            </>}
          </div>
        </section>
      </>
    );
  }

  const next = home.next;
  const draw = next?.draw?.mine;
  const last = home.thanks.map((x) => x.on.slice(0, 10)).sort().at(-1);
  const fresh = last !== undefined && isFresh(last);
  const isToday = next?.daysUntil === 0;
  // one's own birthday is said to them, and on its own day it is a happy birthday, a shared one too (slice 1.9): the
  // birthday itself, not a day chosen to celebrate it; the next celebration may then be that later day, or another
  const birthday = [next, ...home.celebrations].find((c) => c && isBirthdayToday(c, me.id));
  const age = birthday ? ageToday(birthday, me.id) : null;
  // a birthday of theirs celebrated today, away from its own day: said as that
  const celebrating = !birthday && next && isToday && next.nextDate !== next.ownDate && next.birthdays.some((b) => b.personId === me.id);
  const festive = isToday || Boolean(birthday);
  const houseDayLine = birthday ? countedIn() : null;
  const waiting = home.thanks.filter((x) => !x.sent).length;
  const waitingMine = home.wishes.filter((w) => w.state === 'awaiting_parent' && w.personId === me.id);
  const big = lists.filter((l) => l.id !== 'any' && l.wishes.length > 0).slice(0, 2);
  const any = lists.at(-1)!;
  const rest = lists.filter((l) => l !== any && !big.includes(l));
  const block = (l: List) => (
    <Block key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} large={l.wishes.length} className={l === any ? 'is-last' : ''}
      sub={<span className="ks-narrow">{l.wishes.length ? andMore(l.wishes.map((w) => w.name)) : t('wishes.nothingYet')}</span>}>
      {l.wishes.length > 0 && <span className="ks-block-rows ks-wide">
        {l.wishes.slice(0, 3).map((w) => <Peek key={w.id} wish={w} />)}
        {l.wishes.length > 3 && <span><span>{t('wishes.nMore', { n: l.wishes.length - 3 })}</span></span>}
      </span>}
    </Block>
  );
  return (
    <>
      <header className={`ks-next${festive ? ' tone-deep' : ''}`}>
        {festive && !still() && <Orbs />}
        <h1 className="sr-only" ref={h1} tabIndex={-1}>{t('wishes.title')}</h1>
        <div>
          {birthday ? <>
            <p className="ks-block-title">{age ? t('birthday.todayTurns', { age }) : t('birthday.today')}</p>
            <Large as="p" max={88} wide={180}>{t('birthday.happy', { name: me.name })}</Large>
            {/* on their own day while the household's is another (slice 3.5): "It is still the 24th in Zurich." */}
            {houseDayLine && <p className="ks-reel-zone">{houseDayLine}</p>}
          </> : next ? <>
            <p className="ks-block-title">{celebrating ? t('birthday.celebrating') : t(next.daysUntil > 1 ? 'next.isIn' : 'next.is', { name: nameFor(next, me.id) })}</p>
            <Countdown key={next.id} id={next.id} days={next.daysUntil} />
          </> : <p className="ks-step-title">{t('wishForm.whatYou')}</p>}
        </div>
        {next && <Link to={`/celebrations/${next.id}`} className={`ks-next-link${draw === 'ready' ? ' is-draw' : ''}`}>
          <span>{draw === 'ready' ? t('wishes.drawReady') : draw === 'opened' ? t('wishes.drawOpened') : listsWords(next, me.id, (id) => who(id).name).go}</span><Icon name="chevronRight" />
        </Link>}
      </header>
      <div className="ks-first">
        {me.role !== 'kid' && household.people.length > 1 && !home.celebrations.some(together) && (
          <section className="ks-none-yet">
            <h2>{t('wishes.noneTogether')}</h2>
            <p>{t('wishes.noneTogetherSub')}</p>
            <button type="button" className="ks-days-go" onClick={celebrate}>{t('wishes.plan')}</button>
          </section>
        )}
        {problem}
        <NoticesGroup refresh={loaded} />
        <TogetherAsks asks={home.together} onChanged={load} />
        <HomeQuestions questions={home.questions} meId={me.id} celebrations={home.celebrations} onChanged={load} />
        {/* a kid's own wishes waiting for a grown-up's yes, on their home at body size (slice 5.1b) */}
        {waitingMine.length > 0 && (
          <Group title={t('waiting.title')} footer={t('waiting.foot')}>
            {waitingMine.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
        {knownWishes(home.suggestions).length > 0 && (
          <Group title={t('wishes.suggestedForYou')} footer={t('suggested.foot')}>
            {home.suggestions.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} />)}
          </Group>
        )}
        {knownWishes(home.toApprove).length > 0 && (
          <Group title={t('wishes.toApprove')} footer={t('wishes.toApproveFoot')}>
            {home.toApprove.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
        {knownWishes(home.suggested).length > 0 && (
          <Group title={t('wishes.yourSuggestions')} footer={t('wishes.yourSuggestionsFoot')}>
            {home.suggested.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
        {home.saidNo && home.saidNo.length > 0 && <SaidNoGroup wishes={home.saidNo} onChanged={load} />}
        {/* the answers one gave, to change or delete (slice 5.6); none from a server older than the shell */}
        {home.answers && <HomeAnswers answers={home.answers} meId={me.id} onChanged={load} />}
        {/* none from a server older than the shell the device keeps (sw.js): nothing to show then */}
        <GivingGroup giving={home.giving ?? []} />
        <ComingUpGroup coming={home.comingUp ?? []} meId={me.id} />
      </div>
      <nav className="ks-blocks" aria-label={t('wishes.lists')}>
        {fresh && <Block to="/wishes/received" tone="teal" title={received} large={home.thanks.length} sub={wrapped.length ? t('wishes.wrapped', { n: wrapped.length }) : waiting ? t('wishes.toThank', { n: waiting }) : t('wishes.allThanked')} />}
        {big.map(block)}
        {rest.map((l) => <Strip key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} count={l.wishes.length} />)}
        {home.gave.length > 0 && <Strip to="/wishes/given" tone="deep" title={t('wishes.gave')} count={home.gave.length} />}
        {home.thanks.length > 0 && !fresh && <Strip to="/wishes/received" tone="teal" title={received} count={home.thanks.length} />}
        {block(any)}
      </nav>
      {edit}
    </>
  );
}

/**
 * Whose gifts these are: a parent's include their kids' (slice 1.3), so "You received" only when every one is the
 * reader's, else the kids are named ("You and Ada received", "You, Ada and Tom received", or "Received by Ada" when none is the reader's).
 */
export function receivedTitle(thanks: Pick<Home['thanks'][number], 'wish'>[], meId: string, name: (id: string) => string): string {
  const kids = thanks.map((x) => x.wish.personId).filter((id, i, all) => id !== meId && all.indexOf(id) === i).map(name);
  if (!kids.length) return t('received.title');
  // one list with the reader in it: "You, Ada and Tom received"
  return thanks.some((x) => x.wish.personId === meId) ? t('received.titleBoth', { names: listOf([t('received.you'), ...kids]) }) : t('received.titleKids', { names: listOf(kids) });
}

function Peek({ wish }: { wish: Wish }) {
  const { household } = useHousehold();
  return <span><span>{wish.name}</span>{wish.priceMinor !== null && (wish.priceCurrency ?? household.currency) && <span>{shortMoney(wish.priceMinor, (wish.priceCurrency ?? household.currency)!)}</span>}</span>;
}

/**
 * "You're giving" (slice 5.2): what the reader said they would get and has not given yet (a posted one until it arrives,
 * slice 5.3, with what they are asked after its day); each opens its person's page, where they answer.
 */
function GivingGroup({ giving }: { giving: Home['giving'] }) {
  // an off-list gift one brings is one of them (slice 5.5)
  const shown = giving.filter((g) => knownWishes([g.wish]).length > 0 || isOffList(g.wish));
  if (!shown.length) return null;
  return (
    <Group title={t('giving.title')} footer={t('giving.foot')}>
      {shown.map(({ wish, person }) => {
        const mine = wish.gift?.mine;
        const on = mine?.giveOn ?? mine?.forDate;
        return (
          <li key={wish.id}><Link to={`/family/${person.id}`} className="row row-link">
            <span className="row-main">
              <span className="row-title wrap">{wish.name}</span>
              <span className="row-sub wrap">{[t('giving.for', { name: person.name }), on ? day(on) : null, mine?.state === 'bought' ? t('gift.bought') : null,
                // slice 5.3: a posted one stays here until it arrives
                mine?.state === 'given' && mine.how === 'post' && !mine.ask ? t('giving.onItsWay') : null].filter(Boolean).join(' · ')}</span>
              {/* asked after its day (slice 5.3): the answer is on its person's page */}
              {mine?.ask && <span className="ks-taken">{t('giving.ask', { kind: mine.ask.kind })}</span>}
            </span>
            <Icon name="chevronRight" className="icon row-chev" />
          </Link></li>
        );
      })}
    </Group>
  );
}

/** "Coming up" (slice 5.2): the next three celebrations of others in 60 days, with what is free on their lists. */
function ComingUpGroup({ coming, meId }: { coming: Home['comingUp']; meId: string }) {
  if (!coming.length) return null;
  return (
    <Group title={t('comingUp.title')} footer={t('comingUp.foot')}>
      {coming.map(({ celebration: c, counts }) => (
        <li key={c.id}><Link to={`/celebrations/${c.id}`} className="row row-link">
          <span className="row-main">
            <span className="row-title wrap">{nameFor(c, meId)}</span>
            <span className="row-sub wrap">{[`${day(c.nextDate)}, ${inDays(c.daysUntil)}`, freeText(counts), counts?.mine ? t('family.mine', { n: counts.mine }) : null].filter(Boolean).join(' · ')}</span>
          </span>
          <Icon name="chevronRight" className="icon row-chev" />
        </Link></li>
      ))}
    </Group>
  );
}

function ReceivedRow({ x, onChanged }: { x: Home['thanks'][number]; onChanged: () => void }) {
  const from = useFrom();
  const { me } = useHousehold();
  return (
    <li className="row" data-row={`t-${x.wish.id}`}>
      <span className="row-main">
        {/* a kid reads what they have by its icon too (slice 5.7): the present */}
        <span className="row-title wrap">{me.role === 'kid' && <Icon name="gift" className="icon ks-state-icon" />}{x.wish.name}</span>
        <span className="row-sub wrap">{from(x)}</span>
        <ThankYou thanks={x} onChanged={onChanged} />
      </span>
    </li>
  );
}

function GaveRow({ wishId, name, line, named, onChanged }: { wishId: string; name: string; line: string; named: boolean; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const set = async (v: boolean) => {
    setError(null);
    try { await api(`/wishes/${wishId}/named`, { method: 'PUT', body: { named: v } }); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <li className="row" data-row={`g-${wishId}`}>
      <span className="row-main">
        <span className="row-title wrap">{name}</span>
        <span className="row-sub">{line}</span>
        <span style={{ marginTop: 8 }}><Switch label={t('wishes.named')} hint={t(named ? 'wishes.namedOn' : 'wishes.namedOff')} checked={named} onChange={(v) => void set(v)} /></span>
        {error && <span className="row-error" role="alert">{error}</span>}
      </span>
    </li>
  );
}
