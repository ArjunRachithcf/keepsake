// My wishes (spec §4, home): how long until the next celebration, then a block per list with how many wishes it has;
// opened, the block is the page and the other lists shrink to their names. Gifts received (with their thank-yous) and
// gifts given have a page of their own. What waits for an answer (questions, suggestions, kids' wishes) comes first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdding, usePlus } from '../adding';
import { api, message, type Home, type Wish } from '../api';
import { ageToday, Block, isBirthdayToday, isOwnDay, Large, listsWords, nameFor, Strip, titled, tones, type Tone } from '../blocks';
import { Countdown, Orbs } from '../countdown';
import { day, listOf, shortMoney } from '../format';
import { useHousehold } from '../household';
import { Icon } from '../icons';
import { glide, still, useRows } from '../motion';
import { TogetherAsks } from '../same-day';
import { Group, Link, Notice, Sheet, Switch, TopLine, usePageTitle, Balls } from '../ui';
import { Loading } from '../logo';
import { knownWishes, WishRow } from '../wish';
import { WishForm } from '../wish-form';
import { HomeQuestions } from '../questions';
import { t } from '../i18n';
import { NoticesGroup, ThankYou } from '../notify';
import { inPlaces, moved, useReorder } from '../reorder';
import { isFresh, isWrapped, keepUnwrapped, Unwrap, unwrapped, useFrom } from '../unwrap';

/** "A kite, Wool socks and 2 more" */
export function andMore(names: string[], shown = 2): string {
  const rest = names.length - shown;
  if (rest > 0) return `${names.slice(0, shown).join(', ')} and ${rest} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}

interface List { id: string; title: string; add: string; tone: Tone; wishes: Wish[] }
/** Your wishes by list: each celebration you are in, what is left of earlier ones, and any time (always last). Given
 *  the reader's id, their own birthday's list is "Your birthday, 4 March", and its add row says "your birthday" too. */
export function listsOf(home: Pick<Home, 'celebrations' | 'wishes'>, meId?: string): List[] {
  const tone = tones(home.celebrations);
  const known = new Set(home.celebrations.map((c) => c.id));
  // a newer server's wish state is in no list (slice 0.8); the order sent back still holds every wish (`put`)
  const wishes = knownWishes(home.wishes);
  const earlier = wishes.filter((w) => w.celebrationId && !known.has(w.celebrationId));
  return [
    ...home.celebrations.map((c) => ({ id: c.id, title: titled(c, meId), add: meId && nameFor(c, meId) !== c.name ? t('birthday.addWish') : t('plus.wishFor', { name: c.name }), tone: tone.get(c.id)!, wishes: wishes.filter((w) => w.celebrationId === c.id) })),
    ...(earlier.length ? [{ id: 'earlier', title: 'From earlier celebrations', add: '', tone: 'teal' as const, wishes: earlier }] : []),
    { id: 'any', title: 'Any time', add: 'Add a wish for any time', tone: 'soft', wishes: wishes.filter((w) => !w.celebrationId) },
  ];
}

export function MyWishes({ list: open }: { list?: string }) {
  const { household, me, name, who } = useHousehold();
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
  const load = useCallback(async () => {
    setLoaded((n) => n + 1);
    try { setHome(await api<Home>('/home')); setError(null); } catch (e) { setError(message(e)); }
  }, [setHome]);
  useEffect(() => { void load(); }, [load, added]);

  const lists = home ? listsOf(home, me.id) : [];
  const list = lists.find((l) => l.id === open);
  const forList = list ? (list.id === 'any' || list.id === 'earlier' ? null : list.id) : undefined;
  usePlus(list ? 'Add a wish' : null, () => add(forList));
  const ul = useRef<HTMLUListElement>(null);
  // the order is one order over all your wishes: a move within a list changes only the places of that list
  const put = (from: number, to: number) => {
    if (!home || !list) return;
    const part = moved(list.wishes, from, to);
    const ids = inPlaces(home.wishes.map((w) => w.id), part.map((w) => w.id));
    const by = new Map(home.wishes.map((w) => [w.id, w]));
    setHomeNow({ ...home, wishes: ids.map((x) => by.get(x)!) });
    setSaid(`${list.wishes[from]!.name} is number ${to + 1}.`);
    saving.current = saving.current.then(() => api(`/people/${me.id}/wish-order`, { method: 'PUT', body: { wishIds: ids } })).then(() => undefined, async (e) => { await load(); setError(message(e)); });
  };
  const saving = useRef<Promise<void>>(Promise.resolve());
  const grip = useReorder(ul, put);
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(list ? list.title : open === 'received' ? 'Received' : open === 'given' ? 'Gifts you gave' : 'My wishes', h1);

  if (!home) return <div className="ks-plain"><h1 className="ks-step-title" ref={h1} tabIndex={-1}>My wishes</h1>{error ? <Notice kind="error" title="Keepsake did not answer.">{error}</Notice> : <Loading />}</div>;
  const back = <TopLine back={{ to: '/', label: 'My wishes' }} />;
  const strips = (except: string) => lists.filter((l) => l.id !== except && (l.wishes.length > 0 || l.id === 'any')).map((l) => <Strip key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} count={l.wishes.length} />);
  const problem = error && <Notice kind="error">{error}</Notice>;
  const edit = (
    <Sheet full title="Change the wish" open={editing !== null} onClose={() => setEditing(null)}>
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
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">{list.title}<span className="sr-only">: {n} {n === 1 ? 'wish' : 'wishes'}</span></h1>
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
            <p className="ks-foot">{list.id === 'any' ? 'These are on every one of your lists.' : 'The family sees this list, and your any-time wishes with it.'} You never see what is taken.</p>
            {n > 1 && <button type="button" className="ks-text" aria-pressed={reorder} onClick={() => setReorder(!reorder)}>{reorder ? 'Done' : 'Change the order'}</button>}
          </div>
        </section>
        <nav className="ks-blocks is-strips" aria-label="Your other lists">{strips(list.id)}</nav>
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
            {(wrapped.length > 0 || now) && <p className="ks-block-title" role="status">{wrapped.length ? `${wrapped.length} still wrapped` : 'All unwrapped'}</p>}
            {(wrapped.length > 0 || now) && <Unwrap gifts={wrapped} current={now} onOpen={(id) => { setCurrent(id); keep([id]); }} onNext={() => setCurrent(null)} onAll={() => { setCurrent(null); keep(wrapped.map((x) => x.wish.id)); }} onChanged={load} />}
            <ul className="ks-rows">
              {shown.map((x) => <ReceivedRow key={x.wish.id} x={x} onChanged={load} />)}
            </ul>
            <p className="ks-foot">Gifts for you, and for your kids. A giver who did not put their name on it stays a surprise.</p>
          </div>
        </section>
        <nav className="ks-blocks is-strips" aria-label="Your lists">{strips('')}</nav>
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
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">Gifts you gave<span className="sr-only">: {home.gave.length}</span></h1>
            <div aria-hidden="true"><Large max={92} wide={136}>{home.gave.length}</Large></div>
            <ul className="ks-rows">{home.gave.map((x) => <GaveRow key={x.wish.id} wishId={x.wish.id} name={x.wish.name} line={[x.celebration?.name, day(x.on)].filter(Boolean).join(' · ')} named={x.named} onChanged={load} />)}</ul>
            <p className="ks-foot">Put your name on a gift and its person sees it was you, to thank you. Off unless you turn it on.</p>
            {home.thanked.length > 0 && <>
              <h2 className="ks-block-title">Thanked by</h2>
              <ul className="ks-rows">
                {home.thanked.map((x) => (
                  <li key={x.id} className="row"><span className="row-main">
                    <span className="row-title wrap">{x.from?.name ?? 'Someone'}: “{x.text}”</span>
                    <span className="row-sub wrap">{[x.wish.name, day(x.on), x.by ? `written by ${x.by.name}` : null].filter(Boolean).join(' · ')}</span>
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
  const waiting = home.thanks.filter((x) => !x.sent).length;
  const big = lists.filter((l) => l.id !== 'any' && l.wishes.length > 0).slice(0, 2);
  const any = lists.at(-1)!;
  const rest = lists.filter((l) => l !== any && !big.includes(l));
  const block = (l: List) => (
    <Block key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} large={l.wishes.length} className={l === any ? 'is-last' : ''}
      sub={<span className="ks-narrow">{l.wishes.length ? andMore(l.wishes.map((w) => w.name)) : 'Nothing here yet'}</span>}>
      {l.wishes.length > 0 && <span className="ks-block-rows ks-wide">
        {l.wishes.slice(0, 3).map((w) => <Peek key={w.id} wish={w} />)}
        {l.wishes.length > 3 && <span><span>{l.wishes.length - 3} more</span></span>}
      </span>}
    </Block>
  );
  return (
    <>
      <header className={`ks-next${festive ? ' tone-deep' : ''}`}>
        {festive && !still() && <Orbs />}
        <h1 className="sr-only" ref={h1} tabIndex={-1}>My wishes</h1>
        <div>
          {birthday ? <>
            <p className="ks-block-title">{age ? t('birthday.todayTurns', { age }) : t('birthday.today')}</p>
            <Large as="p" max={88} wide={180}>{t('birthday.happy', { name: me.name })}</Large>
          </> : next ? <>
            <p className="ks-block-title">{celebrating ? t('birthday.celebrating') : t(next.daysUntil > 1 ? 'next.isIn' : 'next.is', { name: nameFor(next, me.id) })}</p>
            <Countdown key={next.id} id={next.id} days={next.daysUntil} />
          </> : <p className="ks-step-title">What would you like?</p>}
        </div>
        {next && <Link to={`/celebrations/${next.id}`} className={`ks-next-link${draw === 'ready' ? ' is-draw' : ''}`}>
          <span>{draw === 'ready' ? 'The names are drawn. See yours' : draw === 'opened' ? 'See who you give to' : listsWords(next, me.id, name).go}</span><Icon name="chevronRight" />
        </Link>}
      </header>
      <div className="ks-first">
        {me.role !== 'kid' && household.people.length > 1 && !home.celebrations.some((c) => !isOwnDay(c)) && (
          <section className="ks-none-yet">
            <h2>Nothing planned together yet</h2>
            <p>Christmas, a get-together, or drawing names for Secret Santa.</p>
            <button type="button" className="ks-days-go" onClick={celebrate}>Plan a celebration</button>
          </section>
        )}
        {problem}
        <NoticesGroup refresh={loaded} />
        <TogetherAsks asks={home.together} onChanged={load} />
        <HomeQuestions questions={home.questions} meId={me.id} celebrations={home.celebrations} onChanged={load} />
        {knownWishes(home.suggestions).length > 0 && (
          <Group title="Suggested for you" footer={t('suggested.foot')}>
            {home.suggestions.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} />)}
          </Group>
        )}
        {knownWishes(home.toApprove).length > 0 && (
          <Group title="Waiting for your yes" footer="Kids’ wishes and suggestions for them. Nobody else sees them yet.">
            {home.toApprove.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
        {knownWishes(home.suggested).length > 0 && (
          <Group title="Your suggestions" footer="Waiting for a yes. You can change or take back a suggestion until then.">
            {home.suggested.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
      </div>
      <nav className="ks-blocks" aria-label="Your lists">
        {fresh && <Block to="/wishes/received" tone="teal" title={received} large={home.thanks.length} sub={wrapped.length ? `${wrapped.length} still wrapped` : waiting ? `${waiting} to say thank you for` : 'All thanked'} />}
        {big.map(block)}
        {rest.map((l) => <Strip key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} count={l.wishes.length} />)}
        {home.gave.length > 0 && <Strip to="/wishes/given" tone="deep" title="Gifts you gave" count={home.gave.length} />}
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
  return <span><span>{wish.name}</span>{wish.priceMinor !== null && household.currency && <span>{shortMoney(wish.priceMinor, household.currency)}</span>}</span>;
}

function ReceivedRow({ x, onChanged }: { x: Home['thanks'][number]; onChanged: () => void }) {
  const from = useFrom();
  return (
    <li className="row" data-row={`t-${x.wish.id}`}>
      <span className="row-main">
        <span className="row-title wrap">{x.wish.name}</span>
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
        <span style={{ marginTop: 8 }}><Switch label="Put my name on it" hint={named ? 'On: they see it was you.' : 'Off: it stays a surprise who gave it.'} checked={named} onChange={(v) => void set(v)} /></span>
        {error && <span className="row-error" role="alert">{error}</span>}
      </span>
    </li>
  );
}
