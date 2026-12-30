// Adding a wish, and changing one (spec §4 "New wish"). A new one takes two steps: a link or a few words, then what it
// is, already filled in. A pasted link is read at once (ADR 0011): its address gives a name on the spot, the shop's page
// a better one and the price a moment later. Nobody waits for it, and nothing typed is ever replaced by it.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { OVER_BUDGET } from '@keepsake/contracts';
import { api, message, type Celebration, type Draw, type LinkPreview, type Person, type Wish, type WishInput, type WishPatch } from './api';
import { currencyName, currencyOf, eitherOf, host, isBigAmount, parseMoney, shortMoney, toMoneyText, withoutMark } from './format';
import { CurrencyList } from './currency-pick';
import { decidersOf, keptOrKid, useHousehold, type Who } from './household';
import { celebratedOn, isOwnDayOf } from './blocks';
import { Icon, PopStar } from './icons';
import { OpeningPicture, ownPicture, PictureField, shopPicture, type Chosen } from './picture';
import { CountUp, Typed } from './typed';
import { linkIn, nameInLink } from './shop-link';
import { Level, Notice, StepRow, Switch, useBusy, useConfirm, useSheetBack } from './ui';
import { useGo } from './router';
import { toast } from './toast';
import { t } from './i18n';

/** How long after the last key a link is read: a paste is read at once, as far as anyone can tell. */
const READ_AFTER_MS = 350;

type Read = { link: string; state: 'reading' | 'done' | 'failed'; page: LinkPreview | null };

/** The shop's page behind `link`, read once the link stops changing; an answer for an earlier link is dropped. */
function useShopPage(link: string | null, on: boolean): Read | null {
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    if (!on || !link || !/^https:/i.test(link)) { setRead(null); return; }
    let live = true;
    setRead({ link, state: 'reading', page: null });
    const t = setTimeout(() => {
      api<LinkPreview>('/link-preview', { method: 'POST', body: { url: link } })
        .then((page) => { if (live) setRead({ link, state: page.name || page.pagePrice ? 'done' : 'failed', page }); }, () => { if (live) setRead({ link, state: 'failed', page: null }); });
    }, READ_AFTER_MS);
    return () => { live = false; clearTimeout(t); };
  }, [link, on]);
  return read;
}

/**
 * What a new wish's toast says, and where its See goes: where it went (your list for that celebration or for any time,
 * a kid's list you keep), or, for a suggestion, who says yes or no: the person, or for a kid their parents (the admins
 * while a kid has none: a kid's own yes still waits for one of them), for a kept grown-up their keepers (slice 4.5),
 * never the one who suggested it. A kid's own wish waits for a grown-up (slice 5.1b): "Sent! Anne or Léo will have a
 * look.", naming whoever says yes (their parents, the admins while they have none), and See leads to their home, where
 * it waits.
 */
export function addedNote({ personId, me, owner, keeps, forId, forName, people, who }: {
  personId: string; me: Pick<Person, 'id' | 'role'>; owner: Pick<Person, 'role' | 'managers'> & Partial<Pick<Person, 'kept'>> | undefined; keeps: boolean;
  forId: string; forName: string; people: Pick<Person, 'id' | 'role'>[]; who: (id: string) => Who;
}): { text: string; to?: string } | null {
  const mine = personId === me.id;
  if (!keeps) {
    // a kid's yes alone does not list it (it then waits for a parent): for a kid, the ones whose yes or no settles it;
    // someone without an account says nothing, their keepers do
    const deciders = owner && keptOrKid(owner) ? decidersOf(owner, people, me).ids : [personId];
    const names = deciders.filter((x) => x !== me.id).map((x) => who(x).name);
    // nobody to name (a household with no admin, or only kids chosen as parents): a sentence that names no one, as the
    // line above the form says it
    if (!names.length) return { text: t('toast.suggestedKidAnyone', { kid: who(personId).name }) };
    return { text: t('toast.suggested', { names: eitherOf(names) }) };
  }
  if (mine && me.role === 'kid') {
    const names = (owner ? decidersOf(owner, people, me).ids : []).filter((x) => x !== me.id).map((x) => who(x).name);
    return { text: names.length ? t('toast.sent', { names: eitherOf(names) }) : t('toast.sentAnyone'), to: '/' };
  }
  if (!mine) return { text: t('toast.addedFor', { name: who(personId).name }), to: `/family/${personId}` };
  return { text: forId ? t('toast.added', { list: forName }) : t('toast.addedAnyTime'), to: `/wishes/${forId || 'any'}` };
}

/**
 * The line above a suggestion: who says yes before it is on the list. A grown-up says yes or no to their own; for a kid
 * it is one of their parents, or of the admins while they have none, named (slice 1.3): the kid's own yes still waits
 * for one of them; for a kept grown-up one of their keepers (slice 4.5). The one suggesting is never among them (they
 * would keep the list, and add instead).
 */
export function suggestionAbout(owner: Pick<Person, 'role' | 'managers'> & Partial<Pick<Person, 'kept'>> | undefined, personId: string, people: Pick<Person, 'id' | 'role'>[], meId: string, who: (id: string) => Who, viewer?: Pick<Person, 'role'>): string {
  const kid = who(personId).name;
  if (!keptOrKid(owner)) return t('suggest.about', { name: kid });
  // `viewer`: a kid with no parent the reader sees names no one to a reader who is no admin (`decidersOf`, slice 4.2)
  const d = decidersOf(owner, people, viewer);
  const names = d.ids.filter((x) => x !== meId).map((x) => who(x).name);
  // nobody to name (no admin in the household, or only kids chosen as parents): a sentence that names no one
  return names.length ? t('suggest.aboutKid', { kid, who: d.who, names: eitherOf(names) }) : t('suggest.aboutKidAnyone', { kid });
}

/** "Is ₹ your currency?" asked once on this device (slice 3.3a): answered, or seen and passed by with Save. */
const OFFERED = 'ks-own-currency-offered';
const offeredHere = () => { try { return localStorage.getItem(OFFERED) === '1'; } catch { return false; } };
const markOffered = () => { try { localStorage.setItem(OFFERED, '1'); } catch { /* private mode: asked again next time */ } };

/**
 * Whether to offer a typist the currency they just typed a price in as their own (slice 3.3a, ADR 0016): to someone
 * who has chosen none (they read the household's, or nothing yet), for a price they typed (not the shop's) in another
 * currency that converts, so the "about" amounts it would give them exist.
 */
export function offersOwn(o: { typed: boolean; currency: string | null; mine: string | null; family: string | null; converts: readonly string[] }): boolean {
  return o.typed && o.currency !== null && o.mine === null && o.currency !== o.family && o.converts.includes(o.currency);
}

/** Add a wish for `personId` (yourself, a kid you manage, or a suggestion), or change `wish`. Goes in a full Sheet. */
export function WishForm({ personId, wish, celebrations, initialFor, onDone, answering, used }: {
  personId: string; wish?: Wish; celebrations: Celebration[]; initialFor?: string | null; onDone: () => void;
  /**
   * The celebrations the person has a wish for, where the page knows them (their own page, slice 1.8): "Which list is it
   * for?" then offers those, the person's own days and the one chosen, with the rest behind "More lists…".
   */
  used?: string[];
  /** "Add a wish instead": the new wish answers this question. */
  answering?: string;
}) {
  const { household, me, person, who, reload } = useHousehold();
  const ask = useConfirm();
  const go = useGo();
  const id = useId();
  const [step, setStep] = useState<1 | 2>(wish ? 2 : 1);
  const [said, setSaid] = useState('');
  // null: not touched here, so what the link says may still fill it
  const [typedName, setName] = useState<string | null>(wish ? wish.name : null);
  const [typedPrice, setPrice] = useState<string | null>(wish ? toMoneyText(wish.priceMinor, wish.priceCurrency ?? household.currency) : null);
  // The currency picked for the price (slice 3.1, ADR 0016): from the chip's list, or the answer to "Which $?"; a
  // wish keeps the one it has. Null: the page's (a price read from it), else the household's, else the typist's own.
  const [picked, setPicked] = useState<string | null>(wish?.priceCurrency ?? null);
  const [picking, setPicking] = useState(false);
  // the price typed, or its currency chosen, in this form: a wish opened to change its note was typed by nobody here,
  // so "Is ₹ your currency?" waits for its price to be changed (3.3a review)
  const [priceTouched, setTouched] = useState(false);
  // the chip takes the focus back when its list closes, the price box once "Which currency is “$”?" is answered: the
  // control the focus was on is gone, and it would fall to the top of the sheet (3.1 review)
  const chip = useRef<HTMLButtonElement>(null);
  const priceBox = useRef<HTMLInputElement>(null);
  const [ownLink, setLink] = useState(wish?.link ?? '');
  const [quantity, setQuantity] = useState(wish?.quantity ?? 1);
  const [forId, setForId] = useState<string>(wish ? wish.celebrationId ?? '' : initialFor ?? '');
  const [mostWanted, setMostWanted] = useState(wish?.mostWanted ?? false);
  // "I'll get it myself if it's a yes" (slice 5.1c): the suggester's own, never shown to the list's person
  const [hold, setHold] = useState(wish?.holdForMe ?? false);
  const [note, setNote] = useState(wish?.note ?? '');
  const [picture, setPicture] = useState<Chosen>(undefined);
  // added already, when only its picture was refused: saving again changes it instead of adding another
  const savedId = useRef<string | null>(wish?.id ?? null);
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const stepped = useRef(false);

  const pasted = wish ? null : linkIn(said);
  const read = useShopPage(pasted, household.addFromLink);
  // The shop's picture, once its page is read: nobody waits for it, and nothing chosen here is replaced by it.
  const ticket = read?.page?.picture ?? null;
  const [looking, setLooking] = useState(false);
  useEffect(() => {
    setPicture((p) => (p?.ticket ? undefined : p));
    if (!ticket) { setLooking(false); return; }
    let live = true;
    setLooking(true);
    shopPicture(ticket).then((x) => { if (live) setPicture((p) => (p === undefined ? x : p)); }, () => undefined).finally(() => { if (live) setLooking(false); });
    return () => { live = false; };
  }, [ticket]);
  const fromAddress = pasted ? nameInLink(pasted) : null;
  const found = read?.page?.name ?? fromAddress;
  // The page's price in its own currency (slice 3.1): "EUR 479" from a shop in euros, never converted.
  const pagePrice = read?.page?.priceMinor ?? null;
  const pageCurrency = pagePrice !== null ? read?.page?.priceCurrency ?? null : null;
  const name = typedName ?? (pasted ? found ?? '' : said.replace(/\s+/g, ' ').trim().slice(0, 120));
  const fromPage = typedPrice === null && pagePrice !== null && pageCurrency !== null;
  const price = typedPrice ?? (fromPage ? toMoneyText(pagePrice, pageCurrency) : '');
  const link = pasted ?? ownLink;
  // The currency the box shows, and the one the typed price is in: a sign or a code typed with it says which ("₹1,299",
  // "45 €"); a sign several share ("$") is the box's, the household's or the typist's own where one of them shares it,
  // and is asked about otherwise.
  const box = picked ?? (fromPage ? pageCurrency : null) ?? household.currency ?? me.currency ?? null;
  const named = price ? parseMoney(price, box ?? 'EUR') : null;
  const resolved = named ? currencyOf(named, box, [household.currency, me.currency]) : box;
  const asking = resolved !== null && typeof resolved === 'object' ? resolved : null;
  const currency = typeof resolved === 'string' ? resolved : box;
  // "Is ₹ your currency?" (slice 3.3a): once, under the price, while it is typed in another currency than the one read
  const [offerDone, setOfferDone] = useState(offeredHere);
  const offer = !offerDone && !asking && offersOwn({ typed: priceTouched && typedPrice !== null && Boolean(named), currency, mine: me.currency ?? null, family: household.currency, converts: household.converts ?? [] });
  const answerOffer = async (yes: boolean) => {
    markOffered(); setOfferDone(true); priceBox.current?.focus();
    if (!yes || !currency) return;
    try {
      await api('/me/settings', { method: 'PATCH', body: { currency } });
      toast({ text: t('toast.pricesInSaved', { currency }) });
      void reload().catch(() => undefined);
    } catch (e) { setError(message(e)); }
  };

  const [allLists, setAllLists] = useState(false);
  // "More lists…" leaves as the rest come in: the focus goes to the first of the lists rather than to the page
  const picks = useRef<HTMLDivElement>(null);
  useEffect(() => { if (allLists) picks.current?.querySelector('button')?.focus(); }, [allLists]);
  // only a celebrated person has a list for it (slice 6.1): one they join in is not offered
  const theirs = celebrations.filter((c) => celebratedOn(c).includes(personId));
  const offered = used && !allLists ? theirs.filter((c) => used.includes(c.id) || isOwnDayOf(c, personId) || c.id === forId) : theirs;
  const forOptions = [...offered.map((c) => ({ id: c.id, label: c.name })), { id: '', label: t('person.anyTime') }];
  const forName = forOptions.find((o) => o.id === forId)?.label ?? t('person.anyTime');
  const owner = person(personId);
  const mine = personId === me.id;
  // a kid's parent, or a kept grown-up's keeper (slice 4.5): the admins while none is set, as the server's `keepsFor`
  const keeps = mine || (keptOrKid(owner) && me.role !== 'kid' && (owner.managers.length ? owner.managers.includes(me.id) : me.role === 'admin'));
  // offered on a suggestion a grown-up makes, or changes while it waits for a yes (kids make no claims)
  const offerHold = me.role !== 'kid' && !mine && (wish ? wish.state === 'suggested' && wish.canEdit : !keeps && !answering);
  const about = !wish && !keeps ? suggestionAbout(owner, personId, household.people, me.id, who, me)
    : !wish && mine && me.role === 'kid' ? t('wishForm.kidFirst') : null;

  // A kid's list (slice 5.7, pre-readers): the picture comes first, a photo taken on step 1, so most of a small child's
  // wishes have one and the letter is the exception; for whoever keeps the list (the kid too, when allowed photos).
  const pictureFirst = !wish && !answering && owner?.role === 'kid' && keeps && me.ownPhotos;
  const camera = useRef<HTMLInputElement>(null);
  const [taking, setTaking] = useState(false);
  const takePhoto = async (f: File) => {
    setTaking(true); setError(null);
    try { setPicture(await ownPicture(f)); } catch (e) { setError(message(e)); } finally { setTaking(false); }
  };

  const move = (to: 1 | 2) => { stepped.current = true; setError(null); setStep(to); };
  useSheetBack(step === 2 && !wish ? () => move(1) : null);
  // a new step starts at its top, and a screen reader hears its heading
  useEffect(() => { if (stepped.current) { head.current?.focus(); head.current?.closest('.sheet-body')?.scrollTo?.({ top: 0 }); } }, [step]);

  const save = async () => {
    const typed = price ? parseMoney(price, currency ?? 'EUR') : null;
    if (!name.trim()) return setError(t('wishForm.nameFirst'));
    if (typed === undefined) return setError(t('price.notANumber'));
    if (typed && asking) return setError(t('price.whichFirst', { sign: asking.sign }));
    if (typed && !currency) return setError(t('price.currencyFirst'));
    if (offer) markOffered();
    const priceMinor = typed ? typed.minor : null;
    const fields = {
      name: name.trim(), link: link.trim() || null, quantity, note: note.trim() || null, mostWanted,
      celebrationId: forId || null, priceMinor, ...(typed ? { priceCurrency: currency } : {}), ...(offerHold ? { holdForMe: hold } : {}),
    } satisfies WishPatch;
    // busy from the first tap: asking about a big price waits on the draw's budget, and a second tap must not save twice
    if (!guard.start()) return; setError(null);
    try {
      // a price is asked about when someone typed it and changed it (its figure or its currency); the shop's own is not
      const changed = typed !== null && (typed.minor !== (wish?.priceMinor ?? null) || currency !== (wish?.priceCurrency ?? null));
      if (typed && currency && typedPrice !== null && changed && !(await bigPriceOk(typed.minor, currency))) return;
      if (savedId.current) await api(`/wishes/${savedId.current}`, { method: 'PATCH', body: fields });
      else if (answering) savedId.current = (await api<Wish>(`/questions/${answering}/wish`, { method: 'POST', body: fields })).id;
      else savedId.current = (await api<Wish>('/wishes', { method: 'POST', body: { ...fields, personId } satisfies WishInput })).id;
      if (picture) await api(`/wishes/${savedId.current}/picture`, { method: 'PUT', body: picture });
      else if (picture === null && wish?.picture) await api(`/wishes/${wish.id}/picture`, { method: 'DELETE' });
      onDone();
      if (!wish) added();
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  /** A price that looks typed in another currency is saved once its typist says it is right (over 2,000 units, or 20
   * times the budget of the draw on the list it is for). */
  const bigPriceOk = async (minor: number, cur: string) => {
    const amount = shortMoney(minor, cur);
    let budget: number | null = null;
    const c = celebrations.find((x) => x.id === forId);
    // a price is held against the draw's budget only in the budget's own currency (ADR 0016), which is not always the
    // household's: a budget left in the currency the family had before still holds a price in that one (slice 3.4)
    if (c?.draw) budget = await api<Draw>(`/celebrations/${c.id}/draw`).then((d) => (d.budgetCurrency === cur ? d.budgetMinor : null), () => null);
    const overBudget = budget !== null && budget > 0 && minor > OVER_BUDGET * budget;
    if (!overBudget && !isBigAmount(minor, cur)) return true;
    return ask({
      title: t('price.bigTitle', { amount }),
      body: overBudget ? t('price.bigBodyDraw', { budget: shortMoney(budget!, cur), currency: cur }) : t('price.bigBody', { currency: cur }),
      confirm: t('price.bigYes'), dismiss: t('price.bigNo'),
    });
  };
  const added = () => {
    const note = addedNote({ personId, me, owner, keeps, forId, forName, people: household.people, who });
    if (note) toast({ text: note.text, action: note.to && location.pathname !== note.to ? { label: t('toast.see'), run: () => go(note.to!) } : undefined });
  };
  const remove = async () => {
    if (!wish) return;
    // A kid's own wish, listed or waiting for a parent, is kept for whoever looks after their list to put back (slice
    // 1.13); anyone else's removal deletes it.
    const kept = me.role === 'kid' && wish.personId === me.id && (wish.state === 'listed' || wish.state === 'awaiting_parent');
    if (!(await ask({ title: t('wish.removeTitle', { wish: wish.name }), body: t(kept ? 'wish.removeKept' : 'wish.removeGone'), confirm: t('wish.remove'), dismiss: t('wish.keep'), destructive: true }))) return;
    if (!guard.start()) return; setError(null);
    try { await api(`/wishes/${wish.id}`, { method: 'DELETE' }); onDone(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  // with a photo taken first, step 2 asks for its name
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (step === 1) { if (said.trim() || (pictureFirst && picture)) move(2); } else void save(); };

  if (step === 1) {
    const reading = read?.state === 'reading';
    return (
      <form onSubmit={submit} noValidate className="ks-steps">
        <div className="ks-step">
          <h3 className="ks-step-title" ref={head} tabIndex={-1}>{mine ? t('wishForm.whatYou') : t('wishForm.whatThey', { name: who(personId).name })}</h3>
          {about && <p className="ks-step-sub">{about}</p>}
          {pictureFirst && !pasted && (
            <div className="ks-photo-first">
              {picture ? <OpeningPicture image={picture.image} onDrop={() => setPicture(null)} dropLabel={t('picture.takeOff')} />
                : <button type="button" className="ks-photo-take" disabled={taking} onClick={() => camera.current?.click()}><Icon name="plus" /><span>{taking ? t('picture.looking') : t('wishForm.takePhoto')}</span></button>}
              <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void takePhoto(f); }} />
              <p className="ks-step-hint">{t('wishForm.photoFirst')}</p>
              {error && <p className="ks-step-hint" role="alert">{error}</p>}
            </div>
          )}
          <label className="ks-step-label" htmlFor={`${id}-said`}>{t(pictureFirst && !pasted ? 'wishForm.saidOr' : 'wishForm.said')}</label>
          <textarea className="ks-box is-link" id={`${id}-said`} rows={3} value={said} maxLength={2000} autoComplete="off" autoCapitalize="sentences"
            onChange={(e) => setSaid(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} />
          <div role="status">
            {pasted && (found || !reading ? (
              <div className="ks-found">
                <p className={`ks-found-mark${found ? '' : ' is-none'}`}><span aria-hidden="true"><Icon name={found ? 'check' : 'link'} /></span>{found ? t('wishForm.found') : t('wishForm.linkKept')}</p>
                {picture ? <OpeningPicture image={picture.image} onDrop={() => setPicture(null)} /> : looking && <p className="ks-pic-big is-waiting">{t('wishForm.lookingPicture')}</p>}
                {found && <p className="ks-found-name"><Typed text={found} /></p>}
                {found && household.addFromLink && (
                  <StepRow label={t('wishForm.price')} sub={reading ? t('wishForm.priceLooking', { host: host(pasted) }) : pagePrice !== null ? t('wishForm.priceFrom', { host: host(pasted) })
                    : t('wishForm.priceNone', { host: host(pasted) })}>
                    <span className={`ks-step-price${pagePrice === null ? ' is-none' : ''}`}>{pagePrice !== null && pageCurrency ? <CountUp to={pagePrice} show={(n) => shortMoney(n, pageCurrency)} />
                      : reading && household.currency ? t('wishForm.priceWaiting', { currency: household.currency }) : ''}</span>
                  </StepRow>
                )}
                <p className="ks-step-hint">{found ? t('wishForm.changeNext') : t('wishForm.nameNext')}</p>
              </div>
            ) : <p className="ks-step-hint ks-found">{t('wishForm.lookingAt', { host: host(pasted) })}</p>)}
          </div>
        </div>
        <Level><button type="submit" className="ks-cta" disabled={!said.trim() && !(pictureFirst && picture)}><span>{t('wishForm.next')}</span><small>{t('wishForm.step', { n: 1, total: 2 })}</small></button></Level>
      </form>
    );
  }

  const doing = wish ? t('wishForm.save') : answering ? t('wishForm.addAnswer') : !keeps ? t('wishForm.suggest') : forId ? t('wishForm.addTo', { list: forName }) : t('wishForm.add');
  return (
    <form onSubmit={submit} noValidate className="ks-steps">
      <div className="ks-step">
        <h3 className="ks-step-lead" ref={head} tabIndex={-1}>{wish ? t('wishForm.leadChange') : pasted ? t('wishForm.leadLink') : t('wishForm.leadNew')}</h3>
        <label className="ks-step-label" htmlFor={`${id}-price`}>{t('price.label')}</label>
        <div className="ks-price" style={{ '--n': Math.max(5, price ? price.length + 3 : (currency ? t('price.placeholder', { currency }) : t('price.placeholderAny')).length - 2) } as React.CSSProperties}>
          <button type="button" className="ks-cur" ref={chip} aria-expanded={picking} aria-controls={`${id}-curs`} onClick={() => setPicking(!picking)}
            aria-label={currency && !asking ? t('price.currencyChange', { code: currency, currency: currencyName(currency) }) : t('price.currencyPick')}>
            {/* while "Which currency is “$”?" is open the chip names none: the box's own would read as the answer */}
            <span aria-hidden="true">{currency && !asking ? currency : t('price.currencyShort')}</span><Icon name="chevronDown" />
          </button>
          <input id={`${id}-price`} ref={priceBox} inputMode="decimal" value={price} placeholder={currency ? t('price.placeholder', { currency }) : t('price.placeholderAny')} autoComplete="off" maxLength={24}
            onChange={(e) => { if (fromPage && !picked) setPicked(pageCurrency); setPrice(e.target.value); setTouched(true); setError(null); }} />
        </div>
        {asking && (
          <div className="ks-which">
            <p className="ks-step-hint" id={`${id}-which`}>{t('price.which', { sign: asking.sign })}</p>
            <div className="ks-pick is-many" role="group" aria-labelledby={`${id}-which`}>
              {/* named by the code it shows (voice control says "click USD"); the currency's name is its description */}
              {asking.ask.map((c) => <button key={c} type="button" title={currencyName(c)} onClick={() => { setPicked(c); setPrice(withoutMark(price)); setTouched(true); setError(null); priceBox.current?.focus(); }}>{c}</button>)}
            </div>
          </div>
        )}
        {offer && currency && (
          <div className="ks-which ks-offer">
            <p className="ks-step-hint" id={`${id}-offer`}>{t('price.offer', { code: currency })}</p>
            <div className="ks-pick" role="group" aria-labelledby={`${id}-offer`}>
              <button type="button" onClick={() => void answerOffer(true)}>{t('price.offerYes', { code: currency })}</button>
              <button type="button" onClick={() => void answerOffer(false)}>{t('price.offerNo')}</button>
            </div>
          </div>
        )}
        {picking && (
          <CurrencyList id={`${id}-curs`} value={currency} first={[currency, household.currency, me.currency, wish?.priceCurrency]} converts={household.converts} onClose={() => { setPicking(false); chip.current?.focus(); }}
            onPick={(c) => { setPicked(c); setPicking(false); if (named?.names) setPrice(withoutMark(price)); setTouched(true); setError(null); chip.current?.focus(); }} />
        )}
        <PictureField wish={wish} chosen={picture} onChoose={setPicture} letter={[...name.trim()][0]?.toUpperCase() ?? ''} canOwn={me.ownPhotos}
          fromShop={household.addFromLink && !pasted && /^https:/i.test(ownLink) ? async () => {
            const pic = (await api<LinkPreview>('/link-preview', { method: 'POST', body: { url: ownLink.trim() } })).picture;
            if (!pic) throw new Error(t('wishForm.noShopPicture', { host: host(ownLink) }));
            return shopPicture(pic);
          } : undefined} />
        <label className="sr-only" htmlFor={`${id}-name`}>{t('wishForm.name')}</label>
        <textarea className="ks-box is-name" id={`${id}-name`} rows={2} value={name} maxLength={120} placeholder={t('wishForm.name')} autoComplete="off"
          onChange={(e) => setName(e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />

        <p className="ks-step-label" id={`${id}-for`}>{t('wishForm.which')}</p>
        <div className={`ks-pick${forOptions.length + Number(offered.length < theirs.length) > 3 ? ' is-many' : ''}`} role="group" aria-labelledby={`${id}-for`} ref={picks}>
          {forOptions.map((o) => <button key={o.id} type="button" aria-pressed={o.id === forId} onClick={() => setForId(o.id)}>{o.label}</button>)}
          {offered.length < theirs.length && <button type="button" className="is-more" onClick={() => setAllLists(true)}>{t('wishForm.otherList')}</button>}
        </div>
        <StepRow label={t('wishForm.howMany')}>
          <span className="ks-count" role="group" aria-label={t('wishForm.howMany')}>
            <button type="button" aria-label={t('wishForm.fewer')} disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}><Icon name="minus" /></button>
            <output aria-live="polite">{quantity}</output>
            <button type="button" aria-label={t('wishForm.more')} disabled={quantity >= 99} onClick={() => setQuantity(quantity + 1)}><Icon name="plus" /></button>
          </span>
        </StepRow>
        <div className="ks-step-row is-switch"><PopStar on={mostWanted} /><Switch label={t('wish.mostWanted')} hint={t('wishForm.starHint')} checked={mostWanted} onChange={setMostWanted} /></div>
        {offerHold && <div className="ks-step-row is-switch"><Switch label={t('wishForm.holdForMe')} hint={t('wishForm.holdForMeHint', { name: who(personId).name })} checked={hold} onChange={setHold} /></div>}
        <More label={t('wishForm.addNote')} set={t('wishForm.note')} sub={t('wishForm.noteSub')} value={note}>
          <textarea className="ks-box" id={`${id}-note`} aria-label={t('wishForm.note')} rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </More>
        {!pasted && (
          <More label={t('wishForm.addLink')} set={t('wishForm.link')} sub={t('wishForm.linkSub')} value={host(ownLink)}>
            <input className="ks-box" id={`${id}-link`} aria-label={t('wishForm.linkLabel')} type="url" inputMode="url" placeholder="https://" value={ownLink} maxLength={2000} autoComplete="off" onChange={(e) => setLink(e.target.value)} />
          </More>
        )}
        {wish && <button type="button" className="ks-step-row ks-remove" disabled={busy} onClick={() => void remove()}>{t('wishForm.remove')}</button>}
      </div>
      <Level error={error ? <Notice kind="error">{error}</Notice> : undefined}>
        <button type="submit" className="ks-cta" disabled={busy || !name.trim()} aria-busy={busy}><span>{doing}</span>{!wish && <small>{t('wishForm.step', { n: 2, total: 2 })}</small>}</button>
      </Level>
    </form>
  );
}

/** Something few wishes need: a row that opens into its field (open from the start when there is something in it). */
function More({ label, set, sub, value, children }: { label: string; set: string; sub: string; value: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) box.current?.querySelector<HTMLElement>('input, textarea')?.focus(); }, [open]);
  if (open) return <div className="ks-step-row is-open" ref={box}><p className="ks-step-label">{set}</p>{children}</div>;
  return (
    <button type="button" className="ks-step-row" onClick={() => setOpen(true)}>
      <span className="ks-step-main"><b>{value ? set : label}</b><span className="wrap">{value || sub}</span></span>
      <Icon name={value ? 'chevronRight' : 'plus'} />
    </button>
  );
}
