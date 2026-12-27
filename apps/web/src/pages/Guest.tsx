// The guest page (spec §4, ADR 0009): what a share link or a personal draw link reaches, in a browser, without an
// account. The token is in the link's #fragment: nothing is sent until the guest taps Open (review L-1: a mail scanner
// that renders the page spends nothing); then it is taken out of the address bar and sent once in a POST, so no request
// line, log or history entry has it. A link opens on two devices (ADR 0009): the first two exchanges each
// record their browser, which can open its links again; the page's address then names the link (?link=), and every
// guest request carries it. A visit ends when it is not used for a while; Open starts another, one of the link's opens
// (looking at this page or reloading it is none). One that ended says so and offers to ask for a new one. Claims wait for the guest's name; a guest sees nobody's name on a gift, only their own.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, EdgeRedirect, message, refused, setGuestLink, type AskedQuestion, type GuestOccasion, type GuestPage, type Wish } from '../api';
import { Large } from '../blocks';
import { AddToCalendar } from '../calendar';
import { batchAt, batchDaily, dateTime, day, host, longDay, mediumDate, setTimeZone, shortMoney, since, throughDay, until } from '../format';
import { GiftLine } from '../gift';
import { Icon, Star } from '../icons';
import { WishPicture } from '../picture';
import { AskSheet, knownQuestions } from '../questions';
import { giveChips, type Occasion } from '../when';
import { Field, Notice, PageHead, tabTitle, useBusy, useConfirm, usePageTitle, Balls } from '../ui';
import { DrawStage, HoldToOpen } from '../hold';
import { t } from '../i18n';
import { Loading, Mark } from '../logo';
import { knownWishes } from '../wish';
import { TextSizePick } from '../text-size';

/** The link's token, still in the fragment until Open; null without one. */
const tokenInAddress = () => { const t = location.hash.slice(1); return /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null; };
/** The link this address names once opened. */
const linkInAddress = () => new URLSearchParams(location.search).get('link');
/** The one exchange of this page load: a link opens on two devices, so it is never sent twice at once. */
let exchanged: Promise<GuestPage> | undefined;
type Key = { token: string } | { link: string };
/** The server's code while guests cannot reach Keepsake (KEEPSAKE_EDGE_GUESTS unset, or no client address from the
 * edge): not the link's fault, so it is not "opened on two devices", and the link stays in the address for later. The
 * server's catalogue holds the same code (apps/server/src/errors.ts), and test/guest-off.test.ts keeps the two equal. */
export const GUESTS_OFF = 'guests_off';
const guestsOff = (e: unknown) => refused(e, 409, GUESTS_OFF);
const exchange = (key: Key) => (exchanged ??= api<GuestPage>('/guest/session', { method: 'POST', body: key }).finally(() => { exchanged = undefined; }));

/** The guest's frame before there is a list to show, with the text size on this device at its foot (slice 0.7b). */
function Frame({ children }: { children: ReactNode }) {
  return <main className="ks-page is-plain is-guest" id="main" data-arrive="first"><span className="ks-mark"><Mark /></span>{children}<TextSizePick /></main>;
}

export function Guest() {
  const ask = useConfirm();
  const [token] = useState(tokenInAddress);
  const [page, setPage] = useState<GuestPage | null>(null);
  // the household's days and times, before anything on the page writes one
  if (page) setTimeZone(page.timeZone, page.placeName);
  const [ended, setEnded] = useState<'gone' | 'ended' | 'elsewhere' | 'off' | null>(null);
  /** What Open sends: the token, or, on a device whose visit is over, the link it holds. */
  const [key, setKey] = useState<Key | null>(token ? { token } : null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const failed = (e: unknown) => {
    // The edge's redirect on a guest path is a failure of the edge, not of the link (ADR 0014).
    if (e instanceof EdgeRedirect) setError(message(e));
    else if (e instanceof ApiError && e.status === 401) setEnded('gone');
    else if (e instanceof ApiError && e.status === 410) setEnded('ended');
    else if (guestsOff(e)) setEnded('off');
    else if (e instanceof ApiError && e.status === 409) setEnded('elsewhere');
    else setError(message(e));
  };
  const load = useCallback(async () => {
    try { setPage(await api<GuestPage>('/guest')); setError(null); } catch (e) {
      const link = linkInAddress();
      if (link) setKey({ link });
      // The visit is over, or this device never had one: Open says which.
      if (link && e instanceof ApiError && e.status === 401) setPage(null); else failed(e);
    }
  }, []);
  // An address that names its link (opened here before): its page. One with a token waits for Open.
  useEffect(() => {
    const link = linkInAddress();
    if (token) return;
    if (!link) { setEnded('gone'); return; }
    setGuestLink(link);
    void load();
  }, [token, load]);
  useEffect(() => { if (!page) document.title = tabTitle('Keepsake'); }, [page]);
  const open = async () => {
    try {
      const p = await exchange(key!);
      setGuestLink(p.link);
      history.replaceState(null, '', `${location.pathname}?link=${encodeURIComponent(p.link)}`);
      setKey({ link: p.link });
      setPage(p);
    } catch (e) {
      // Only the link's own refusals take it out of the address: the edge's redirect (a 401 too) and guests being off are
      // not the link's fault, and it is tried again later.
      if (e instanceof ApiError && [401, 409, 410].includes(e.status) && !(e instanceof EdgeRedirect) && !guestsOff(e)) history.replaceState(null, '', location.pathname);
      failed(e);
    }
  };

  if (ended === 'ended') {
    return (
      <Frame>
        <PageHead title="This link has ended" />
        <section className="ks-stack ks-guest-first"><p>What you said you’d get is kept.</p><AskForLink link={key} /></section>
      </Frame>
    );
  }
  if (ended === 'off') {
    return (
      <Frame>
        <PageHead title="Guests can’t come in yet" />
        <Notice title="Nothing is wrong with your link">This household hasn’t opened its door to guests yet. Keep the link and try it again later, or tell whoever sent it.</Notice>
      </Frame>
    );
  }
  if (ended) {
    return (
      <Frame>
        <PageHead title={ended === 'elsewhere' ? 'Opened on two devices already' : 'This link does not open'} />
        {ended === 'elsewhere'
          ? <Notice title="A link opens on two devices">It was opened on two others before. If that wasn’t you, tell whoever sent it: they can give the same link a new address, and you keep everything you did with it.</Notice>
          : <Notice title="It opens nothing (any more)">It may have been stopped, given a new address, or its celebration may be over. Ask whoever sent it for a new address.</Notice>}
        {ended === 'elsewhere' && <section className="ks-stack ks-guest-first"><AskForLink link={key} /></section>}
      </Frame>
    );
  }
  if (error) return <Frame><PageHead title="Keepsake" /><Notice kind="error">{error}</Notice></Frame>;
  if (!page && key) {
    return (
      <Frame>
        <PageHead title="A wish list for you" />
        <section className="ks-stack ks-guest-first" aria-label="Open the link">
          <p>Tap Open to see it on this phone or computer.</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void open()}>Open</button>
          <p className="ks-guest-small">Opens on two devices, like your phone and your computer.</p>
        </section>
      </Frame>
    );
  }
  if (!page) return <Frame><Loading /></Frame>;

  const who = page.person?.name;
  const c = page.celebration;
  const forget = async () => {
    if (!(await ask({ title: 'Forget this link on this device?', body: 'This device still counts as one of the two it opens on. If you have used both, it opens nowhere new until whoever sent it gives it a new address.', confirm: 'Forget it', dismiss: 'Keep it', destructive: true }))) return;
    await api('/guest/sign-out', { method: 'POST' }).catch(() => undefined);
    history.replaceState(null, '', location.pathname);
    setEnded('gone');
  };
  const named = Boolean(page.name);
  // a newer server's wish state renders nothing here (slice 0.8)
  const known = knownWishes(page.wishes);
  const taken = known.filter((w) => w.gift?.claims.some((x) => x.mine && x.state !== 'given'));
  const wishes = [...taken, ...known.filter((w) => !taken.includes(w))];
  return (
    <main className="ks-page is-guest" id="main" data-arrive="first">
      <header className="ks-hero tone-violet has-orbs">
        <Balls />
        <div className="ks-inner">
          <p className="ks-block-title">{page.name ? `Hello, ${page.name}` : page.kind === 'share' ? 'A list shared with you' : 'You are in the draw'}</p>
          <GuestTitle title={who ?? c?.name ?? 'Your draw'} />
          {c && <p className="ks-block-title">{who ? `${c.name}, ` : ''}{longDay(c.date)}</p>}
          {c && <AddToCalendar guest event={{ name: c.name, date: c.date, time: null, place: c.place, url: null }} />}
        </div>
      </header>
      {(page.sharedBy || page.endsAt) && <p className="ks-guest-by">{[page.sharedBy ? `Shared by ${page.sharedBy}.` : null, page.endsAt ? `Works until ${until(page.endsAt)}.` : null].filter(Boolean).join(' ')}</p>}
      {page.opensLeft !== null && page.opensLeft <= 2 && (
        <section className="ks-tell tone-soft"><b>{page.opensLeft === 0 ? 'This is the last time this link opens' : `This link opens ${page.opensLeft === 1 ? 'once more' : '2 more times'}`}</b><p>Need longer? Ask {page.sharedBy ?? 'whoever sent it'}.</p></section>
      )}
      {page.secondDeviceOn && (
        <section className="ks-tell tone-deep"><b>This link is open on two devices</b><p>The second one since {longDay(page.secondDeviceOn.slice(0, 10))}. If that wasn’t you, tell whoever sent it: they can give the link a new address, and you keep everything you did with it.</p></section>
      )}
      {page.kind === 'draw' && <GuestDraw page={page} onChanged={setPage} />}
      <div className="ks-body">
        {page.reissued && (
          <Notice title={`This link got a new address on ${day(page.reissued.on)}`}>
            {page.reissued.count > 1 ? `It has had ${page.reissued.count} new addresses. ` : ''}
            {page.reissued.earlierLastUsedOn
              ? `The earlier one was last opened on ${day(page.reissued.earlierLastUsedOn)}. If that wasn’t you, tell whoever sent it.`
              : 'The earlier one was never opened.'}
          </Notice>
        )}
        <div className="ks-two is-guest">
          <div>
            {!named && <NameCard onDone={setPage} />}
            {page.person && (
              <section className="ks-section" aria-label={`${who}’s wishes`}>
                <ul className="group glass">
                  {known.length === 0 && <li className="row"><span className="row-sub">Nothing on the list yet.</span></li>}
                  {wishes.map((w) => <GuestWish key={w.id} wish={w} to={who!} occasion={page.celebration} occasions={page.occasions} currency={page.currency} named={named} onChanged={() => void load()} />)}
                </ul>
                <p className="group-foot">Say you’ll get one and the others giving see it is taken. {who} never sees who is getting what.{page.lastDay ? ` This link works until ${throughDay(page.lastDay, mediumDate)}.` : ''}</p>
              </section>
            )}
          </div>
          <div>
            {page.person && <GuestProfile page={page} name={who!} />}
            {page.person && <GuestQuestions questions={page.questions} name={who!} onAsk={() => setAsking(true)} />}
            <p><button type="button" className="ks-text" onClick={() => void forget()}>Forget this link on this device</button></p>
            <TextSizePick />
          </div>
        </div>
      </div>
      {who && <AskSheet name={who} url="/guest/questions" open={asking} onClose={() => setAsking(false)} onSent={() => void load()} canTakeBack={false} />}
    </main>
  );
}

/** "Ask for a new link": whoever sent it is told; the answer is the same whatever became of it. */
function AskForLink({ link }: { link: Key | null }) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  if (!link) return null;
  if (asked) return <p role="status"><b>Asked. They’ll get back to you.</b></p>;
  const ask = async () => {
    if (!guard.start()) return;
    setError(null);
    try { await api('/guest/ask', { method: 'POST', body: link }); setAsked(true); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <>
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => void ask()}>Ask for a new link</button>
      <p className="ks-guest-small">Whoever sent it gets a note. You can ask once a day.</p>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}

function GuestTitle({ title }: { title: string }) {
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(title, h1);
  return <h1 ref={h1} tabIndex={-1}><Large max={88} wide={136}>{title}</Large></h1>;
}

/** The name field, which "I'll get it" leads to while the guest has given no name. */
const NAME_FIELD = 'guest-name';

function NameCard({ onDone }: { onDone: (p: GuestPage) => void }) {
  const id = useId();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { onDone(await api<GuestPage>('/guest/name', { method: 'PUT', body: { name: name.trim() } })); } catch (err) { setError(message(err)); }
  };
  return (
    <form className="ks-name-first" onSubmit={save} noValidate aria-labelledby={`${id}-h`}>
      <h2 className="headline" id={`${id}-h`}>First, your name</h2>
      <p id="name-first" style={{ color: 'var(--text-2)' }}>The family sees it on what you say you’ll get, never on the person it’s for. Until you give your name, you can look but not claim.</p>
      <Field label="Your name" id={NAME_FIELD}><input className="input" id={NAME_FIELD} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-describedby="name-first" /></Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-block" disabled={!name.trim()}>That’s me</button>
    </form>
  );
}

function GuestDraw({ page, onChanged }: { page: GuestPage; onChanged: (p: GuestPage) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  useEffect(() => { if (!revealing) return; const t = setTimeout(() => setRevealing(false), 900); return () => clearTimeout(t); }, [revealing]);
  const c = page.celebration;
  const d = page.draw;
  if (!c || !d) return null;
  const open = async () => { try { onChanged(await api<GuestPage>('/guest/draw/open', { method: 'POST' })); setRevealing(true); } catch (e) { setError(message(e)); } };
  const budget = d.budgetMinor !== null && page.currency ? `About ${shortMoney(d.budgetMinor, page.currency)}. ` : '';
  const to = page.person?.name ?? d.receiverGuest ?? 'someone';
  return (
    <DrawStage open={d.opened} sealed={!d.opened && d.drawn && d.canOpen} revealing={revealing}>
      <div className="ks-inner">
        {d.opened ? <>
          <p className="ks-draw-lead">For {c.name} you give to</p>
          <div className="ks-draw-name" aria-live="polite"><Large max={150} wide={200}>{to}</Large></div>
          <p className="ks-draw-sub">{budget}Only you can see this name.{d.receiverGuest ? ` ${d.receiverGuest} joined by link too and keeps no list here.` : ''}</p>
        </> : <>
          <p className="ks-block-title">Your draw</p>
          <p className="ks-draw-title">{!d.drawn ? 'Not drawn yet' : d.canOpen ? 'Who will it be?' : 'Opens together'}</p>
          <p className="ks-draw-sub">
            {d.drawn && !d.canOpen && d.drawTogetherAt ? `Everyone opens theirs at once: ${dateTime(d.drawTogetherAt)}. ` : ''}
            {budget}{d.drawn ? `${d.openedCount} of ${d.total} opened theirs.` : `${d.total} drawing names.`}{c.place ? ` At ${c.place}.` : ''}
          </p>
          {d.drawn && d.canOpen && <HoldToOpen onOpen={() => void open()}>{t('draw.tapToSee')}</HoldToOpen>}
        </>}
        {error && <Notice kind="error">{error}</Notice>}
      </div>
    </DrawStage>
  );
}

/**
 * Whether a wish is someone else's to give, on the guest page (slice 1.10): every one wanted is taken, or a group gift
 * is bought, and none of it by this guest. It then reads "Already taken" in words, and its name is not struck through.
 */
export const takenByOthers = (g: Wish['gift']): boolean =>
  Boolean(g && !g.claims.some((c) => c.mine) && (g.group ? g.group.state !== 'open' : g.left === 0));

/**
 * Whether a guest could take this wish once named: listed, not a group gift (guests do not chip in, ADR 0009) and some
 * still left. Only then does an unnamed guest see "I'll get it"; otherwise they see what a named guest sees.
 */
export const claimable = (w: Pick<Wish, 'state' | 'gift'>): boolean => Boolean(w.gift && w.state === 'listed' && !w.gift.group && w.gift.left > 0);

/** "I'll get it" before the guest has a name: to the name field, which says why (never a button that does nothing). */
const toName = () => {
  const field = document.getElementById(NAME_FIELD);
  field?.scrollIntoView({ block: 'center' });
  field?.focus({ preventScroll: true });
};

function GuestWish({ wish, to, occasion, occasions, currency, named, onChanged }: { wish: Wish; to: string; occasion: Occasion | null; occasions: GuestOccasion[]; currency: string | null; named: boolean; onChanged: () => void }) {
  const meta = [wish.priceMinor !== null && currency ? shortMoney(wish.priceMinor, currency) : null, wish.quantity > 1 ? `${wish.quantity} wanted` : null].filter(Boolean).join(' · ');
  const mine = Boolean(wish.gift?.claims.some((x) => x.mine && x.state !== 'given'));
  const taken = takenByOthers(wish.gift);
  return (
    <li className={`row ks-wish${mine ? ' is-mine' : ''}${taken ? ' is-taken' : ''}`} data-row={wish.id}>
      <WishPicture wish={wish} guest />
      <span className="row-main">
        <span className="row-title">{wish.mostWanted && <Star />}{wish.name}</span>
        {meta && <span className="row-sub">{meta}</span>}
        {wish.note && <span className="row-note">{wish.note}</span>}
        {wish.gift && (taken
          ? <span className="ks-taken is-other">{t('guest.taken')}</span>
          : named || !claimable(wish)
            ? <GiftLine wish={wish} onChanged={onChanged} guest currency={currency} to={to} occasion={occasion} chips={giveChips(wish, occasions)} />
            : <span className="ks-wish-do"><button type="button" className="btn btn-sm btn-primary" aria-describedby="name-first" onClick={toName}>I’ll get it<span className="sr-only">: {wish.name}</span></button></span>)}
        {wish.link && <span className="ks-wish-actions"><a className="btn btn-sm btn-plain" href={wish.link} target="_blank" rel="noopener noreferrer nofollow"><span className="sr-only">Open {wish.name} at </span>{host(wish.link)}</a></span>}
      </span>
    </li>
  );
}

export function GuestQuestions({ questions, name, onAsk }: { questions: AskedQuestion[]; name: string; onAsk: () => void }) {
  return (
    <section className="ks-section" aria-labelledby="g-q">
      <h2 className="group-head" id="g-q">Questions and answers</h2>
      <ul className="group glass">
        {/* a newer server's question state renders no row (slice 0.8) */}
        {knownQuestions(questions).map((q) => (
          <li key={q.id} className="row is-top">
            <span className="row-main">
              <span className="row-title wrap">{q.text}{q.mine && <span className="badge">Yours</span>}</span>
              <span className="row-sub wrap">{q.state === 'waiting' ? t('question.reachesName', { name, when: batchAt(q.on, q.arrivesAt) }) : q.state === 'answered' ? (q.wish ? `Answered with a wish: ${q.wish.name}` : `“${q.answer}”`) : q.state === 'declined' ? 'They’d rather not say' : 'No answer yet'}</span>
            </span>
          </li>
        ))}
        <li>
          <button type="button" className="row row-link row-action" onClick={onAsk}>
            <span className="row-lead" style={{ color: 'var(--accent)' }}><Icon name="ask" className="icon icon-md" /></span>
            <span className="row-main"><span className="row-label">Ask {name} something</span></span>
            <Icon name="chevronRight" className="icon row-chev" />
          </button>
        </li>
      </ul>
      <p className="group-foot">{t('question.guestFoot', { name, time: batchDaily() })}</p>
    </section>
  );
}

/** The person's sizes, likes and "please no", read-only: what a giver buying clothes needs. */
function GuestProfile({ page, name }: { page: GuestPage; name: string }) {
  const pr = page.profile;
  if (!pr || pr.sizes.length + pr.likes.length + pr.pleaseNo.length === 0) return null;
  return (
    <section className="ks-section" aria-labelledby="g-s">
      <h2 className="group-head" id="g-s">Sizes and likes</h2>
      <ul className="group glass">
        {pr.sizes.map((s) => <li key={s.label} className="row"><span className="row-main"><span className="row-label">{s.label}</span></span><span className="row-value">{s.value}</span></li>)}
        {pr.likes.length > 0 && <li className="row"><span className="row-main"><span className="row-label">Likes</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.likes.join(', ')}</span></li>}
        {pr.pleaseNo.length > 0 && <li className="row"><span className="row-main"><span className="row-label">Please no</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.pleaseNo.join(', ')}</span></li>}
      </ul>
      <p className="group-foot">Kept by {name}’s family{pr.sizesUpdatedAt ? `; sizes ${since(pr.sizesUpdatedAt)}` : ''}.</p>
    </section>
  );
}
