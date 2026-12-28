// The guest page (spec §4, ADR 0009): what a share link or a personal draw link reaches, in a browser, without an
// account. The token is in the link's #fragment: nothing is sent until the guest taps Open (review L-1: a mail scanner
// that renders the page spends nothing); then it is taken out of the address bar and sent once in a POST, so no request
// line, log or history entry has it. A link opens on two devices (ADR 0009): the first two exchanges each
// record their browser, which can open its links again; the page's address then names the link (?link=), and every
// guest request carries it. A visit ends when it is not used for a while; Open starts another, one of the link's opens
// (looking at this page or reloading it is none). One that ended says so and offers to ask for a new one. Claims wait for the guest's name; a guest sees nobody's name on a gift, only their own.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, EdgeRedirect, keepFailure, message, refused, setGuestLink, type AskedQuestion, type Failure, type GuestOccasion, type GuestPage, type Language, type Wish } from '../api';
import { Large } from '../blocks';
import { AddToCalendar } from '../calendar';
import { aboutMoney, batchAt, batchDaily, budgetAbout, dateTime, day, host, longDay, mediumDate, setTimeZone, shortMoney, since, throughDay, until } from '../format';
import { GiftLine } from '../gift';
import { Icon, Star } from '../icons';
import { WishPicture } from '../picture';
import { AskSheet, knownQuestions, type KidAnswers } from '../questions';
import { giveChips, type Occasion } from '../when';
import { Field, Notice, PageHead, tabTitle, useBusy, useConfirm, usePageTitle, Balls } from '../ui';
import { DrawStage, HoldToOpen } from '../hold';
import { chooseGuestLanguage, deviceLanguage, language, rich, setLocale, t, useLocale } from '../i18n';
import { Loading, Mark } from '../logo';
import { knownWishes } from '../wish';
import { TextSizePick } from '../text-size';
import { LanguagePick, PricesPick } from '../language-pick';
import { guestFragment, languageFragment } from '../guest-address';
import { toast } from '../toast';

/** The link's token, still in the fragment until Open (`#<token>.<lang>`: the language split off first); null without one. */
const tokenInAddress = () => guestFragment(location.hash).token;
/** Once opened, the address keeps the link's language in its fragment (`?link=<id>#.fr`), so a reload starts in it. */
const keepLanguageInAddress = (l: string | null) => {
  if (!tokenInAddress()) history.replaceState(null, '', location.pathname + location.search + languageFragment(l));
};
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

/** The guest's frame before there is a list to show, with the language and the text size on this device at its foot (slices 2.5, 0.7b). */
function Frame({ children }: { children: ReactNode }) {
  return <main className="ks-page is-plain is-guest" id="main" data-arrive="first"><span className="ks-mark"><Mark /></span>{children}<GuestFoot page={null} /></main>;
}

/**
 * The foot of the guest page, in every state (slice 2.5): the language (this device's; with a page open, kept on the
 * link too, so its other device opens in it; the names the server writes follow the page's language, which every guest
 * request says, so one chosen before Open is the one they come in), the currency prices are read in (with a page open),
 * and the text size on this device (0.7b).
 */
function GuestFoot({ page, onPage }: { page: GuestPage | null; onPage?: (p: GuestPage) => void }) {
  const choose = async (code: Language) => {
    await chooseGuestLanguage(code);
    if (!page || !onPage) return;
    const p = await api<GuestPage>('/guest', { method: 'PATCH', body: { language: code } });
    onPage(p);
    keepLanguageInAddress(p.language);
  };
  const prices = async (currency: string | null) => {
    onPage!(await api<GuestPage>('/guest', { method: 'PATCH', body: { currency } }));
    toast({ text: currency ? t('toast.pricesInSaved', { currency }) : t('toast.pricesInFamily') });
  };
  return (
    <div className="ks-page-foot">
      <LanguagePick choose={choose} />
      {page && onPage && <PricesPick value={page.pricesIn ?? null} family={page.currency} choose={prices} />}
      <TextSizePick />
    </div>
  );
}

export function Guest() {
  // drawn again when the language changes, in every state (the switch at its foot, slice 2.5)
  useLocale();
  const ask = useConfirm();
  const [token] = useState(tokenInAddress);
  const [page, setPage] = useState<GuestPage | null>(null);
  // the household's days and times, before anything on the page writes one
  if (page) setTimeZone(page.timeZone, page.placeName);
  const [ended, setEnded] = useState<'gone' | 'ended' | 'elsewhere' | 'off' | null>(null);
  /** What Open sends: the token, or, on a device whose visit is over, the link it holds. */
  const [key, setKey] = useState<Key | null>(token ? { token } : null);
  // the failure, written when shown (keepFailure): the switch at the foot rewrites it in the language chosen
  const [error, setError] = useState<Failure | null>(null);
  const [asking, setAsking] = useState(false);
  const failed = (e: unknown) => {
    // The edge's redirect on a guest path is a failure of the edge, not of the link (ADR 0014).
    if (e instanceof EdgeRedirect) setError(keepFailure(e));
    else if (e instanceof ApiError && e.status === 401) setEnded('gone');
    else if (e instanceof ApiError && e.status === 410) setEnded('ended');
    else if (guestsOff(e)) setEnded('off');
    else if (e instanceof ApiError && e.status === 409) setEnded('elsewhere');
    else setError(keepFailure(e));
  };
  const load = useCallback(async () => {
    try { setPage(await api<GuestPage>('/guest')); setError(null); } catch (e) {
      const link = linkInAddress();
      if (link) setKey({ link });
      // The visit is over, or this device never had one: Open says which.
      if (link && e instanceof ApiError && e.status === 401) setPage(null); else failed(e);
    }
  }, []);
  // The link's language (slice 2.5), where this device chose none: the page is in it, and the address keeps it. Every
  // guest request says the page's language (api.ts), so the server's words came in the one the page was in; when the
  // page turns to the link's (an address without the language, say), they are asked for again in it.
  const linkLanguage = page?.language ?? null;
  useEffect(() => {
    if (!page) return;
    keepLanguageInAddress(linkLanguage);
    if (linkLanguage && !deviceLanguage() && language() !== 'pseudo' && language() !== linkLanguage) void setLocale(linkLanguage).then(load);
  }, [page !== null, linkLanguage]);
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
      history.replaceState(null, '', `${location.pathname}?link=${encodeURIComponent(p.link)}${languageFragment(p.language)}`);
      setKey({ link: p.link });
      setPage(p);
    } catch (e) {
      // Only the link's own refusals take it out of the address: the edge's redirect (a 401 too) and guests being off are
      // not the link's fault, and it is tried again later. The link's language stays, so a reload of what it says next
      // is in it.
      if (e instanceof ApiError && [401, 409, 410].includes(e.status) && !(e instanceof EdgeRedirect) && !guestsOff(e)) {
        history.replaceState(null, '', location.pathname + languageFragment(guestFragment(location.hash).language));
      }
      failed(e);
    }
  };

  if (ended === 'ended') {
    return (
      <Frame>
        <PageHead title={t('guest.endedTitle')} />
        <section className="ks-stack ks-guest-first"><p>{t('guest.endedKept')}</p><AskForLink link={key} /></section>
      </Frame>
    );
  }
  if (ended === 'off') {
    return (
      <Frame>
        <PageHead title={t('guest.offTitle')} />
        <Notice title={t('guest.offNotice')}>{t('guest.offBody')}</Notice>
      </Frame>
    );
  }
  if (ended) {
    return (
      <Frame>
        <PageHead title={ended === 'elsewhere' ? t('guest.elsewhereTitle') : t('guest.goneTitle')} />
        {ended === 'elsewhere'
          ? <Notice title={t('guest.elsewhereNotice')}>{t('guest.elsewhereBody')}</Notice>
          : <Notice title={t('guest.goneNotice')}>{t('guest.goneBody')}</Notice>}
        {ended === 'elsewhere' && <section className="ks-stack ks-guest-first"><AskForLink link={key} /></section>}
      </Frame>
    );
  }
  if (error) return <Frame><PageHead title="Keepsake" /><Notice kind="error">{message(error.e)}</Notice></Frame>;
  if (!page && key) {
    return (
      <Frame>
        <PageHead title={t('guest.openTitle')} />
        <section className="ks-stack ks-guest-first" aria-label={t('guest.openLabel')}>
          <p>{t('guest.openHint', { button: t('guest.open') })}</p>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void open()}>{t('guest.open')}</button>
          <p className="ks-guest-small">{t('guest.openDevices')}</p>
        </section>
      </Frame>
    );
  }
  if (!page) return <Frame><Loading /></Frame>;

  const who = page.person?.name;
  const c = page.celebration;
  const forget = async () => {
    if (!(await ask({ title: t('guest.forgetTitle'), body: t('guest.forgetBody'), confirm: t('guest.forgetYes'), dismiss: t('guest.forgetNo'), destructive: true }))) return;
    await api('/guest/sign-out', { method: 'POST' }).catch(() => undefined);
    history.replaceState(null, '', location.pathname);
    setEnded('gone');
  };
  const named = Boolean(page.name);
  const kid = kidAnswers(page.answeredBy);
  // nobody can answer for a kid nobody looks after (no admin, or only kids chosen as parents): no Ask is offered then, as
  // on the person page (Person.tsx `canAsk`). The server's own word, not `kid`: a newer server's word reads as "anyone"
  // there, and keeps its Ask.
  const canAsk = page.answeredBy !== 'anyone';
  const showQuestions = Boolean(page.person) && (canAsk || knownQuestions(page.questions).length > 0);
  // a newer server's wish state renders nothing here (slice 0.8)
  const known = knownWishes(page.wishes);
  const taken = known.filter((w) => w.gift?.claims.some((x) => x.mine && x.state !== 'given'));
  const wishes = [...taken, ...known.filter((w) => !taken.includes(w))];
  return (
    <main className="ks-page is-guest" id="main" data-arrive="first">
      <header className="ks-hero tone-violet has-orbs">
        <Balls />
        <div className="ks-inner">
          <p className="ks-block-title">{page.name ? t('guest.hello', { name: page.name }) : page.kind === 'share' ? t('guest.shared') : t('guest.inDraw')}</p>
          <GuestTitle title={who ?? c?.name ?? t('guest.yourDraw')} />
          {c && <p className="ks-block-title">{who ? t('guest.celebrationDay', { celebration: c.name, date: longDay(c.date) }) : longDay(c.date)}</p>}
          {c && <AddToCalendar guest event={{ name: c.name, date: c.date, time: null, place: c.place, url: null }} />}
        </div>
      </header>
      {(page.sharedBy || page.endsAt) && <p className="ks-guest-by">{page.sharedBy && page.endsAt ? t('guest.sharedByUntil', { by: page.sharedBy, when: until(page.endsAt) })
        : page.sharedBy ? t('guest.sharedBy', { by: page.sharedBy }) : t('guest.worksUntil', { when: until(page.endsAt!) })}</p>}
      {page.opensLeft !== null && page.opensLeft <= 2 && (
        <section className="ks-tell tone-soft"><b>{t('guest.opensLeft', { n: page.opensLeft })}</b><p>{page.sharedBy ? t('guest.needLonger', { by: page.sharedBy }) : t('guest.needLongerAnyone')}</p></section>
      )}
      {page.secondDeviceOn && (
        <section className="ks-tell tone-deep"><b>{t('guest.secondTitle')}</b><p>{t('guest.secondBody', { date: longDay(page.secondDeviceOn.slice(0, 10)) })}</p></section>
      )}
      {page.kind === 'draw' && <GuestDraw page={page} onChanged={setPage} />}
      <div className="ks-body">
        {page.reissued && (
          <Notice title={t('guest.reissuedTitle', { date: day(page.reissued.on) })}>
            {[page.reissued.count > 1 ? t('guest.reissuedCount', { n: page.reissued.count }) : null,
              page.reissued.earlierLastUsedOn ? t('guest.reissuedLastOpened', { date: day(page.reissued.earlierLastUsedOn) }) : t('guest.reissuedNever')].filter(Boolean).join(' ')}
          </Notice>
        )}
        <div className="ks-two is-guest">
          <div>
            {!named && <NameCard onDone={setPage} />}
            {page.person && (
              <section className="ks-section" aria-label={t('guest.listLabel', { name: who! })}>
                <ul className="group glass">
                  {known.length === 0 && <li className="row"><span className="row-sub">{t('guest.empty')}</span></li>}
                  {wishes.map((w) => <GuestWish key={w.id} wish={w} to={who!} occasion={page.celebration} occasions={page.occasions} currency={page.currency} named={named} onChanged={() => void load()} />)}
                </ul>
                <p className="group-foot">{page.lastDay ? t('guest.footUntil', { name: who!, date: throughDay(page.lastDay, mediumDate) }) : t('guest.foot', { name: who! })}</p>
              </section>
            )}
          </div>
          <div>
            {page.person && <GuestProfile page={page} name={who!} />}
            {showQuestions && <GuestQuestions questions={page.questions} name={who!} kid={kid} onAsk={canAsk ? () => setAsking(true) : undefined} />}
            <p><button type="button" className="ks-text" onClick={() => void forget()}>{t('guest.forget')}</button></p>
            <GuestFoot page={page} onPage={setPage} />
          </div>
        </div>
      </div>
      {who && canAsk && <AskSheet name={who} kid={kid} url="/guest/questions" open={asking} onClose={() => setAsking(false)} onSent={() => void load()} canTakeBack={false} />}
    </main>
  );
}

/** "Ask for a new link": whoever sent it is told; the answer is the same whatever became of it. */
function AskForLink({ link }: { link: Key | null }) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const [busy, guard] = useBusy();
  if (!link) return null;
  if (asked) return <p role="status"><b>{t('guest.asked')}</b></p>;
  const ask = async () => {
    if (!guard.start()) return;
    setError(null);
    try { await api('/guest/ask', { method: 'POST', body: link }); setAsked(true); } catch (e) { setError(keepFailure(e)); } finally { guard.end(); }
  };
  return (
    <>
      <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => void ask()}>{t('guest.askNew')}</button>
      <p className="ks-guest-small">{t('guest.askNewHint')}</p>
      {error && <Notice kind="error">{message(error.e)}</Notice>}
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
  const [error, setError] = useState<Failure | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { onDone(await api<GuestPage>('/guest/name', { method: 'PUT', body: { name: name.trim() } })); } catch (err) { setError(keepFailure(err)); }
  };
  return (
    <form className="ks-name-first" onSubmit={save} noValidate aria-labelledby={`${id}-h`}>
      <h2 className="headline" id={`${id}-h`}>{t('guest.nameTitle')}</h2>
      <p id="name-first" style={{ color: 'var(--text-2)' }}>{t('guest.nameAbout')}</p>
      <Field label={t('guest.nameLabel')} id={NAME_FIELD}><input className="input" id={NAME_FIELD} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-describedby="name-first" /></Field>
      {error && <Notice kind="error">{message(error.e)}</Notice>}
      <button type="submit" className="btn btn-primary btn-block" disabled={!name.trim()}>{t('guest.nameSave')}</button>
    </form>
  );
}

function GuestDraw({ page, onChanged }: { page: GuestPage; onChanged: (p: GuestPage) => void }) {
  const [error, setError] = useState<Failure | null>(null);
  const [revealing, setRevealing] = useState(false);
  useEffect(() => { if (!revealing) return; const t = setTimeout(() => setRevealing(false), 900); return () => clearTimeout(t); }, [revealing]);
  const c = page.celebration;
  const d = page.draw;
  if (!c || !d) return null;
  const open = async () => { try { onChanged(await api<GuestPage>('/guest/draw/open', { method: 'POST' })); setRevealing(true); } catch (e) { setError(keepFailure(e)); } };
  // in the budget's own currency (slice 3.4), which a change of the family's leaves as it was, and about what it is in
  // the one the guest reads prices in (slice 3.3b)
  const budgetIn = d.budgetCurrency ?? page.currency;
  const budget = d.budgetMinor !== null && budgetIn ? budgetAbout(d.budgetMinor, budgetIn, d.budgetApprox, true) : null;
  const to = page.person?.name ?? d.receiverGuest ?? t('person.someone');
  /** The line under the draw: its sentences one after another. */
  const line = (...xs: (string | null | false)[]) => xs.filter(Boolean).join(' ');
  return (
    <DrawStage open={d.opened} sealed={!d.opened && d.drawn && d.canOpen} revealing={revealing}>
      <div className="ks-inner">
        {d.opened ? <>
          <p className="ks-draw-lead">{t('guest.drawLead', { celebration: c.name })}</p>
          <div className="ks-draw-name" aria-live="polite"><Large max={150} wide={200}>{to}</Large></div>
          <p className="ks-draw-sub">{line(budget, t('guest.drawOnlyYou'), d.receiverGuest && t('guest.drawReceiverGuest', { name: d.receiverGuest }))}</p>
        </> : <>
          <p className="ks-block-title">{t('guest.yourDraw')}</p>
          <p className="ks-draw-title">{!d.drawn ? t('guest.drawNotYet') : d.canOpen ? t('guest.drawWho') : t('guest.drawTogether')}</p>
          <p className="ks-draw-sub">
            {line(d.drawn && !d.canOpen && d.drawTogetherAt && t('guest.drawAtOnce', { when: dateTime(d.drawTogetherAt) }), budget,
              d.drawn ? t('guest.drawOpened', { opened: d.openedCount, total: d.total }) : t('guest.drawTotal', { n: d.total }), c.place && t('guest.drawAt', { place: c.place }))}
          </p>
          {d.drawn && d.canOpen && <HoldToOpen onOpen={() => void open()}>{t('draw.tapToSee')}</HoldToOpen>}
        </>}
        {error && <Notice kind="error">{message(error.e)}</Notice>}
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
  // a price in the currency it was typed in (slice 3.1); the household's only for an answer from before it
  const priceIn = wish.priceCurrency ?? currency;
  const price = wish.priceMinor !== null && priceIn ? shortMoney(wish.priceMinor, priceIn) : null;
  // and about what it is in the currency the guest reads prices in (slice 3.3a)
  const meta = [price, price && wish.approx ? aboutMoney(wish.approx) : null, wish.quantity > 1 ? t('guest.wanted', { n: wish.quantity }) : null].filter(Boolean).join(' · ');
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
            : <span className="ks-wish-do"><button type="button" className="btn btn-sm btn-primary" aria-describedby="name-first" onClick={toName}>{t('gift.get')}<span className="sr-only">: {wish.name}</span></button></span>)}
        {wish.link && <span className="ks-wish-actions"><a className="btn btn-sm btn-plain" href={wish.link} target="_blank" rel="noopener noreferrer nofollow">{rich('guest.openAt', { wish: wish.name, host: host(wish.link) }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</a></span>}
      </span>
    </li>
  );
}

/**
 * Who answers for the kid a guest's link reaches (slice 2.1, the follow-up of 1.3): the kid's parents, or the admins
 * while the kid has none; undefined for a grown-up. A newer server's word reads as "a grown-up who looks after the
 * kid's list" (slice 0.8), which is true whoever it is.
 */
export function kidAnswers(by: GuestPage['answeredBy']): KidAnswers | undefined {
  if (by === null || by === undefined) return undefined;
  return (['parent', 'parents', 'admin', 'admins', 'anyone'] as const).find((w) => w === by) ?? 'anyone';
}

/**
 * The questions on the list a guest reaches, the guest's own marked. `kid`: the list is a kid's, so the sentences name
 * whoever answers for the kid, never the kid (slice 2.1, the follow-up of 1.3). Without `onAsk` (nobody answers for the
 * kid) there is no Ask, and no foot about asking.
 */
export function GuestQuestions({ questions, name, onAsk, kid }: { questions: AskedQuestion[]; name: string; onAsk?: () => void; kid?: KidAnswers }) {
  const waiting = (q: AskedQuestion) => (kid ? t('question.reachesKid', { kid: name, who: kid, when: batchAt(q.on, q.arrivesAt) }) : t('question.reachesName', { name, when: batchAt(q.on, q.arrivesAt) }));
  const declined = () => (kid ? t('question.declinedKid', { kid: name, who: kid }) : t('question.declined'));
  return (
    <section className="ks-section" aria-labelledby="g-q">
      <h2 className="group-head" id="g-q">{t('question.title')}</h2>
      <ul className="group glass">
        {/* a newer server's question state renders no row (slice 0.8) */}
        {knownQuestions(questions).map((q) => (
          <li key={q.id} className="row is-top">
            <span className="row-main">
              <span className="row-title wrap">{q.text}{q.mine && <span className="badge">{t('question.yours')}</span>}</span>
              <span className="row-sub wrap">{q.state === 'waiting' ? waiting(q) : q.state === 'answered' ? (q.wish ? t('question.answeredWish', { wish: q.wish.name }) : t('question.quoted', { text: q.answer ?? '' })) : q.state === 'declined' ? declined() : t('question.noAnswer')}</span>
            </span>
          </li>
        ))}
        {onAsk && (
          <li>
            <button type="button" className="row row-link row-action" onClick={onAsk}>
              <span className="row-lead" style={{ color: 'var(--accent)' }}><Icon name="ask" className="icon icon-md" /></span>
              <span className="row-main"><span className="row-label">{t('question.askSomething', { name })}</span></span>
              <Icon name="chevronRight" className="icon row-chev" />
            </button>
          </li>
        )}
      </ul>
      {onAsk && <p className="group-foot">{kid ? t('question.guestFootKid', { kid: name, who: kid, time: batchDaily() }) : t('question.guestFoot', { name, time: batchDaily() })}</p>}
    </section>
  );
}

/** The person's sizes, likes and "please no", read-only: what a giver buying clothes needs. */
function GuestProfile({ page, name }: { page: GuestPage; name: string }) {
  const pr = page.profile;
  if (!pr || pr.sizes.length + pr.likes.length + pr.pleaseNo.length === 0) return null;
  return (
    <section className="ks-section" aria-labelledby="g-s">
      <h2 className="group-head" id="g-s">{t('profile.title')}</h2>
      <ul className="group glass">
        {pr.sizes.map((s) => <li key={s.label} className="row"><span className="row-main"><span className="row-label">{s.label}</span></span><span className="row-value">{s.value}</span></li>)}
        {pr.likes.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.likes')}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.likes.join(', ')}</span></li>}
        {pr.pleaseNo.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.pleaseNo')}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.pleaseNo.join(', ')}</span></li>}
      </ul>
      <p className="group-foot">{pr.sizesUpdatedAt ? t('guest.profileFootSizes', { name, since: since(pr.sizesUpdatedAt) }) : t('guest.profileFoot', { name })}</p>
    </section>
  );
}
