// My wishes (spec §4, home): how long until the next celebration, then a block per list with how many wishes it has;
// opened, the block is the page and the other lists shrink to their names. Gifts received (with their thank-yous) and
// gifts given have a page of their own. What waits for an answer (questions, suggestions, kids' wishes) comes first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdding, usePlus } from '../adding';
import { api, message, type Home, type Wish } from '../api';
import { Block, Large, Strip, titled, tones, type Tone } from '../blocks';
import { day, inDays, shortMoney, today } from '../format';
import { useHousehold } from '../household';
import { Icon } from '../icons';
import { useRows } from '../motion';
import { Group, Link, Loading, Notice, Sheet, Switch, TopLine, usePageTitle } from '../ui';
import { WishRow } from '../wish';
import { WishForm } from '../wish-form';
import { HomeQuestions } from '../questions';
import { NoticesGroup, ThankYou } from '../notify';

/** How long what you received stays the first thing here. */
const RECEIVED_DAYS = 14;
/** "A kite, Wool socks and 2 more" */
export function andMore(names: string[], shown = 2): string {
  const rest = names.length - shown;
  if (rest > 0) return `${names.slice(0, shown).join(', ')} and ${rest} more`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}

interface List { id: string; title: string; short: string; tone: Tone; wishes: Wish[] }
/** Your wishes by list: each celebration you are in, what is left of earlier ones, and any time (always last). */
export function listsOf(home: Pick<Home, 'celebrations' | 'wishes'>): List[] {
  const tone = tones(home.celebrations);
  const known = new Set(home.celebrations.map((c) => c.id));
  const earlier = home.wishes.filter((w) => w.celebrationId && !known.has(w.celebrationId));
  return [
    ...home.celebrations.map((c) => ({ id: c.id, title: titled(c), short: c.name, tone: tone.get(c.id)!, wishes: home.wishes.filter((w) => w.celebrationId === c.id) })),
    ...(earlier.length ? [{ id: 'earlier', title: 'From earlier celebrations', short: 'earlier', tone: 'teal' as const, wishes: earlier }] : []),
    { id: 'any', title: 'Any time', short: 'any time', tone: 'soft', wishes: home.wishes.filter((w) => !w.celebrationId) },
  ];
}

export function MyWishes({ list: open }: { list?: string }) {
  const { me } = useHousehold();
  const { add, added } = useAdding();
  const [home, setHome] = useRows<Home>();
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Wish | null>(null);
  const [reorder, setReorder] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const load = useCallback(async () => {
    setLoaded((n) => n + 1);
    try { setHome(await api<Home>('/home')); setError(null); } catch (e) { setError(message(e)); }
  }, [setHome]);
  useEffect(() => { void load(); }, [load, added]);

  const lists = home ? listsOf(home) : [];
  const list = lists.find((l) => l.id === open);
  const forList = list ? (list.id === 'any' || list.id === 'earlier' ? null : list.id) : undefined;
  usePlus(list ? 'Add a wish' : null, () => add(forList));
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
    // the order is one order over all your wishes: a move within a list swaps the two in it
    const swap = async (i: number, j: number) => {
      const ids = home.wishes.map((w) => w.id);
      const a = ids.indexOf(list.wishes[i]!.id), b = ids.indexOf(list.wishes[j]!.id);
      [ids[a], ids[b]] = [ids[b]!, ids[a]!];
      try { await api(`/people/${me.id}/wish-order`, { method: 'PUT', body: { wishIds: ids } }); await load(); } catch (e) { setError(message(e)); }
    };
    return (
      <>
        {back}
        <section className={`ks-open tone-${list.tone}${list.tone === 'soft' ? '' : ' has-orbs'}`}>
          <div className="ks-inner">
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">{list.title}<span className="sr-only">: {n} {n === 1 ? 'wish' : 'wishes'}</span></h1>
            <div aria-hidden="true"><Large max={92} wide={136}>{n}</Large></div>
            {problem}
            <ul className="ks-rows">
              {list.wishes.map((w, i) => (
                <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} showFor={false}
                  move={reorder ? { up: i > 0 ? () => void swap(i, i - 1) : undefined, down: i < n - 1 ? () => void swap(i, i + 1) : undefined } : undefined} />
              ))}
              {list.id !== 'earlier' && <li><button type="button" className="ks-row-button" onClick={() => add(forList)}><span>{list.id === 'any' ? 'Add a wish for any time' : `Add a wish for ${list.short}`}</span><Icon name="plus" /></button></li>}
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

  if (open === 'received') {
    return (
      <>
        {back}
        <section className="ks-open tone-teal has-orbs">
          <div className="ks-inner">
            <h1 ref={h1} tabIndex={-1} className="ks-block-title">You received<span className="sr-only"> {home.thanks.length}</span></h1>
            <div aria-hidden="true"><Large max={150} wide={180}>{home.thanks.length}</Large></div>
            <ul className="ks-rows">
              {home.thanks.map((x) => <ReceivedRow key={x.wish.id} x={x} onChanged={load} />)}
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
  const fresh = last !== undefined && (Date.parse(today()) - Date.parse(last)) / 86_400_000 <= RECEIVED_DAYS;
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
      <header className="ks-next">
        <h1 className="sr-only" ref={h1} tabIndex={-1}>My wishes</h1>
        <div>
          {next ? <>
            <p className="ks-block-title">{next.name} is{next.daysUntil > 1 ? ' in' : ''}</p>
            <Large as="p" max={88} wide={180}>{next.daysUntil > 1 ? `${next.daysUntil} days` : inDays(next.daysUntil)}</Large>
          </> : <p className="ks-step-title">What would you like?</p>}
        </div>
        {next && <Link to={`/celebrations/${next.id}`} className={`ks-next-link${draw === 'ready' ? ' is-draw' : ''}`}>
          <span>{draw === 'ready' ? 'The names are drawn. See yours' : draw === 'opened' ? 'See who you give to' : `See everyone’s lists for ${next.name}`}</span><Icon name="chevronRight" />
        </Link>}
      </header>
      <div className="ks-first">
        {problem}
        <NoticesGroup refresh={loaded} />
        <HomeQuestions questions={home.questions} meId={me.id} celebrations={home.celebrations} onChanged={load} />
        {home.suggestions.length > 0 && (
          <Group title="Suggested for you" footer="Say yes and it joins your list.">
            {home.suggestions.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} />)}
          </Group>
        )}
        {home.toApprove.length > 0 && (
          <Group title="Waiting for your yes" footer="Kids’ wishes and suggestions for them. Nobody else sees them yet.">
            {home.toApprove.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
        {home.suggested.length > 0 && (
          <Group title="Your suggestions" footer="Waiting for a yes. You can change or take back a suggestion until then.">
            {home.suggested.map((w) => <WishRow key={w.id} wish={w} celebrations={home.celebrations} onChanged={load} onEdit={setEditing} />)}
          </Group>
        )}
      </div>
      <nav className="ks-blocks" aria-label="Your lists">
        {fresh && <Block to="/wishes/received" tone="teal" title="You received" large={home.thanks.length} sub={waiting ? `${waiting} to say thank you for` : 'All thanked'} />}
        {big.map(block)}
        {rest.map((l) => <Strip key={l.id} to={`/wishes/${l.id}`} tone={l.tone} title={l.title} count={l.wishes.length} />)}
        {home.gave.length > 0 && <Strip to="/wishes/given" tone="deep" title="Gifts you gave" count={home.gave.length} />}
        {home.thanks.length > 0 && !fresh && <Strip to="/wishes/received" tone="teal" title="You received" count={home.thanks.length} />}
        {block(any)}
      </nav>
      {edit}
    </>
  );
}

function Peek({ wish }: { wish: Wish }) {
  const { household } = useHousehold();
  return <span><span>{wish.name}</span>{wish.priceMinor !== null && household.currency && <span>{shortMoney(wish.priceMinor, household.currency)}</span>}</span>;
}

function ReceivedRow({ x, onChanged }: { x: Home['thanks'][number]; onChanged: () => void }) {
  const { me, name } = useHousehold();
  return (
    <li className="row" data-row={`t-${x.wish.id}`}>
      <span className="row-main">
        <span className="row-title wrap">{x.wish.name}</span>
        <span className="row-sub wrap">{x.from.length ? `From ${x.from.map((p) => p.name).join(', ')}` : 'The giver stays a surprise'}{x.wish.personId === me.id ? '' : `, for ${name(x.wish.personId)}`}</span>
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
