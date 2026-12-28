// What a giver sees and does on someone's wish (spec §4, the person's page on the design canvas): "I'll get it",
// "Mark bought", "Anna is getting this", bought struck through, a group gift with "Chip in". Only a wish that comes
// with `gift` shows any of it, and the server sends `gift` to givers only, never to the wish's person or a kid.
//
// A group gift shows only "Not enough yet" or "Enough" and your own share: never a bar, never a total (ADR 0003: with
// two sharers either would give away the other's amount).
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ApiError, api, message, type Gift, type GuestOccasion, type Wish } from './api';
import { askedOver } from '@keepsake/contracts';
import { fractionDigits, listOf, longDay, namesOther, parseMoney, shortMoney, toMoneyText } from './format';
import { HouseholdContext } from './household';
import { Field, Notice, Sheet, useConfirm, useBusy } from './ui';
import { t } from './i18n';
import { still } from './motion';
import { toast } from './toast';
import { useSwipe } from './swipe';
import { GiveDaySheet, WhenSheet, type Occasion } from './when';

/** Whether the row's title is struck through: someone bought it (or everything wanted is bought). */
export const isBought = (g: Gift | undefined) => Boolean(g && (g.group ? g.group.state !== 'open' : g.claims.length > 0 && g.left === 0 && g.claims.every((c) => c.state !== 'claimed')));

/** Whether a wish offers to share its cost on the list itself: from 100 francs, euros or dollars, or where 100 units
 * buy little (rupees, yen) about as much, a twentieth of what a typed price may reach before it is asked about
 * (`askedOver`: ₹10,000, ¥15,000), until rates arrive (slice 3.1; how 3.3c reads it with rates, ADR 0016). For the rest,
 * and one without a price, the offer is inside "I'll get it". */
export const worthSharing = (priceMinor: number | null, currency: string) => priceMinor !== null && priceMinor >= (askedOver(currency) / 20) * 10 ** fractionDigits(currency);

/** What a group gift says, and all it says: whether it is enough, and your own share (never the total). */
export function groupWords(g: NonNullable<Gift['group']>, fallback: string | null): { state: string; mine: string | null } {
  // the group gift's own currency (slice 3.1): its wish's when it started
  const currency = g.currency ?? fallback;
  return {
    state: t(g.state === 'bought' ? 'gift.groupBought' : g.state === 'given' ? 'gift.groupGiven' : g.enough ? 'gift.groupEnough' : 'gift.groupNotEnough'),
    mine: g.myShareMinor !== null && currency ? t('gift.yourShare', { amount: shortMoney(g.myShareMinor, currency) }) : null,
  };
}

/**
 * `guest`: on the guest page (ADR 0009), where a guest claims through /guest/… and starts no group gift; the currency
 * then comes from `currency` (a guest has no household). A guest's "I'll get it" takes the gift on the tap and then asks
 * the day with `chips` (slice 1.10); a member's opens the calendar at `occasion`.
 */
export function GiftLine({ wish, onChanged, guest, currency, to, occasion, chips = [] }: {
  wish: Wish; onChanged: () => void; guest?: boolean; currency?: string | null;
  /** Whose wish it is, and the day it is most likely given: for "When will you give it?". */
  to: string; occasion: Occasion | null;
  /** A guest's days to choose from, named (when.tsx giveChips). */
  chips?: readonly GuestOccasion[];
}) {
  const g = wish.gift!;
  const open = wish.state === 'listed';
  const ctx = useContext(HouseholdContext);
  const cur = ctx?.household.currency ?? currency ?? null;
  // A share is typed in the group gift's currency, a new group gift in its wish's (slice 3.1, ADR 0016): "The gift
  // costs" starts from the price, in the price's currency.
  const groupIn = wish.gift?.group?.currency ?? wish.priceCurrency ?? cur;
  const ask = useConfirm();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'chip' | 'group' | null>(null);
  const [when, setWhen] = useState(false);
  /** A guest's day as chips: right after taking the gift (`taken`), or to say or change it later. */
  const [days, setDays] = useState<'taken' | 'later' | null>(null);
  /** The calendar opened from those chips, for a gift taken since `wish` was read. */
  const [held, setHeld] = useState(false);
  const act = useRef<HTMLSpanElement>(null);
  // once its day is said, the colour of "yours" fills the row from the button before the list moves it up
  const [filling, setFilling] = useState(false);
  const fill = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => fill.current.forEach(clearTimeout), []);
  const call = async (path: string, method: string, body?: unknown) => {
    if (!guard.start()) return; setError(null);
    try { await api(`${guest ? '/guest' : ''}/wishes/${wish.id}${path}`, { method, body }); onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const mine = g.claims.find((c) => c.mine);
  const others = g.claims.filter((c) => !c.mine);
  // A guest is marked as one, with their link's label (review M2); an imported reservation is nobody's.
  const who = (c: Gift['claims'][number]) => c.giver?.name
    ?? (c.guest ? (c.guest.label !== c.guest.name ? t('gift.guestLabel', { name: c.guest.name, label: c.guest.label }) : t('gift.guest', { name: c.guest.name }))
      : c.imported ? t('gift.imported') : t('person.someone'));
  const admin = ctx?.household.me.role === 'admin';
  const lines: { text: string; mine: boolean }[] = [];
  const giveOn = mine && mine.state !== 'given' ? g.mine?.giveOn ?? null : null;
  if (mine) lines.push({ text: giveOn ? t('gift.mineOn', { state: mine.state, date: longDay(giveOn) }) : t('gift.mine', { state: mine.state }), mine: true });
  const getting = others.filter((c) => c.state === 'claimed').map(who);
  const bought = others.filter((c) => c.state !== 'claimed').map(who);
  if (getting.length) lines.push({ text: t('gift.getting', { names: listOf(getting), n: getting.length }), mine: false });
  if (bought.length) lines.push({ text: t('gift.boughtBy', { names: listOf(bought), n: bought.length }), mine: false });
  if (wish.quantity > 1 && !g.group && g.claimed > 0) lines.push({ text: t('gift.claimedOf', { claimed: g.claimed, quantity: wish.quantity }), mine: false });

  const grp = g.group;
  // a wish priced in euros may share its cost with no household currency yet: the group gift is in the wish's
  const shareable = !guest && !grp && g.claims.length === 0 && Boolean(groupIn);
  const gw = grp ? groupWords(grp, cur) : null;
  const free = open && !grp && !mine && g.left > 0;
  /** "I'll get it": a member chooses the day first; a guest has it at once, then is asked the day (slice 1.10). */
  const take = async () => {
    if (!guest) { setWhen(true); return; }
    if (!guard.start()) return; setError(null);
    try { await api(`/guest/wishes/${wish.id}/claim`, { method: 'PUT', body: { quantity: 1 } }); setDays('taken'); } catch (e) {
      // Someone was faster: the list reloads and the row may become "Already taken" (and this line go), so the reason
      // comes as a toast as well as on the row.
      setError(message(e)); toast({ text: message(e) }); onChanged();
    } finally { guard.end(); }
  };
  const sayDay = () => (guest ? setDays('later') : setWhen(true));
  useSwipe(act, free && !busy, () => void take());
  const said = () => {
    setWhen(false); setDays(null); setHeld(false);
    if (!free || still()) { onChanged(); return; }
    fill.current = [setTimeout(() => setFilling(true), 180), setTimeout(onChanged, 560), setTimeout(() => setFilling(false), 4000)];
  };
  const release = async () => {
    if (await ask({ title: t('gift.releaseTitle'), body: t('gift.releaseBody'), confirm: t('gift.releaseYes'), dismiss: t('gift.releaseNo') })) void call('/imported-claim', 'DELETE');
  };

  return (
    <>
      {grp && gw ? (
        <span className="ks-group-state">
          <span className={`pill ${grp.enough || grp.state !== 'open' ? 'pill-green' : 'pill-orange'}`}>{gw.state}</span>
          {gw.mine && <span className="row-sub">{gw.mine}</span>}
        </span>
      ) : lines.map((l) => <span key={l.text} className={`ks-taken${l.mine ? '' : ' is-other'}`}>{l.text}</span>)}
      {error && <span className="row-error" role="alert">{error}</span>}
      {free && <span className="ks-swipe" aria-hidden="true">{t('gift.get')}</span>}
      {free && filling && <span className="ks-fill" aria-hidden="true" />}
      {open && <span className="ks-wish-do" ref={act}>
        {free && <Act primary disabled={busy} onClick={() => void take()} label={wish.name}>{t('gift.get')}</Act>}
        {!grp && mine && mine.state !== 'given' && <Act primary={!giveOn} disabled={busy} onClick={sayDay} label={wish.name}>{giveOn ? t('gift.changeDay') : t('gift.sayDay')}</Act>}
        {!guest && grp?.state === 'open' && <Act primary={grp.myShareMinor === null} disabled={busy} onClick={() => setSheet('chip')} label={wish.name}>{grp.myShareMinor === null ? t('chip.in') : t('chip.change')}</Act>}
      </span>}
      {open && <span className="ks-wish-actions">
        {!grp && mine && wish.quantity > 1 && mine.state !== 'given' && g.left > 0 && <Act disabled={busy} onClick={() => void call('/claim', 'PUT', { quantity: mine.quantity + 1 })}>{t('gift.oneMore')}</Act>}
        {mine && mine.state !== 'given' && (
          <Act pressed={mine.state === 'bought'} disabled={busy} label={wish.name}
            onClick={() => void call('/claim', 'PATCH', { state: mine.state === 'bought' ? 'claimed' : 'bought' })}>{mine.state === 'bought' ? t('gift.bought') : t('gift.markBought')}</Act>
        )}
        {mine?.state === 'bought' && <Act disabled={busy} onClick={() => void call('/claim', 'PATCH', { state: 'given' })}>{t('gift.given')}</Act>}
        {mine?.state === 'given' && !g.mine?.over && <Act disabled={busy} onClick={() => void call('/claim', 'PATCH', { state: 'bought' })}>{t('gift.notGiven')}</Act>}
        {mine?.state === 'claimed' && <Act plain disabled={busy} onClick={() => void call('/claim', 'DELETE')}>{t('claim.notMe')}</Act>}
        {!guest && admin && g.claims.some((c) => c.imported) && <Act disabled={busy} label={wish.name} onClick={() => void release()}>{t('gift.release')}</Act>}
        {shareable && worthSharing(wish.priceMinor, groupIn!) && <Act disabled={busy} label={wish.name} onClick={() => setSheet('group')}>{t('group.title')}</Act>}
        {grp?.state === 'open' && grp.myShareMinor !== null && <Act plain disabled={busy} onClick={() => void call('/group/share', 'DELETE')}>{t('gift.shareBack')}</Act>}
        {grp?.canManage && grp.state === 'open' && <Act disabled={busy} onClick={() => void call('/group', 'PATCH', { state: 'bought' })}>{t('gift.markBought')}</Act>}
        {grp?.canManage && grp.state === 'bought' && <Act disabled={busy} onClick={() => void call('/group', 'PATCH', { state: 'given' })}>{t('gift.given')}</Act>}
        {grp?.canManage && grp.state !== 'open' && !g.mine?.over && <Act disabled={busy} onClick={() => void call('/group', 'PATCH', { state: 'open' })}>{t('gift.openAgain')}</Act>}
        {grp?.canManage && grp.state === 'open' && grp.givers.every((x) => x.mine) && <Act plain disabled={busy} onClick={() => void call('/group', 'DELETE')}>{t('gift.notGroup')}</Act>}
      </span>}
      <WhenSheet open={when} onClose={() => { setWhen(false); setHeld(false); onChanged(); }} onDone={said} wish={wish} to={to} occasion={guest ? null : occasion} guest={guest} held={held}
        onShare={shareable ? () => { setWhen(false); setSheet('group'); } : undefined} />
      {guest && <GiveDaySheet open={days !== null} taken={days === 'taken'} wish={wish} to={to} chips={chips} onDone={(kept) => { if (kept) said(); else { setDays(null); onChanged(); } }}
        onClose={() => { const was = days; setDays(null); if (was === 'taken') said(); else onChanged(); }}
        onOther={() => { setHeld(days === 'taken'); setDays(null); setWhen(true); }} />}
      <Sheet title={sheet === 'chip' ? t('chip.in') : t('group.title')} sub={wish.name} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'chip' && groupIn && <AmountForm currency={groupIn} wish={wish} onDone={() => { setSheet(null); onChanged(); }} />}
        {sheet === 'group' && groupIn && <GroupForm currency={groupIn} wish={wish} to={to} onDone={() => { setSheet(null); onChanged(); }} />}
      </Sheet>
    </>
  );
}

/** A giver's action on a wish ("I'll get it", "Mark bought", "Chip in"), named for its wish to a screen reader. */
function Act({ children, onClick, disabled, primary, plain, pressed, label }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; primary?: boolean; plain?: boolean; pressed?: boolean; label?: string;
}) {
  return (
    <button type="button" className={`btn btn-sm${primary ? ' btn-primary' : plain ? ' btn-plain' : ''}`} disabled={disabled} onClick={onClick} aria-pressed={pressed}>
      {children}{label && <span className="sr-only">: {label}</span>}
    </button>
  );
}

/** "Chip in" or "Change my share" on an open group gift: your share alone. */
function AmountForm({ currency, wish, onDone }: { currency: string; wish: Wish; onDone: () => void }) {
  const id = useId();
  const [text, setText] = useState(toMoneyText(wish.gift!.group?.myShareMinor ?? null, currency));
  const [error, setError] = useState<string | null>(null);
  const [saving, guard] = useBusy();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const typed = parseMoney(text, currency);
    if (typed && namesOther(typed, currency)) return setError(t('amount.otherCurrency', { currency }));
    const minor = typed ? typed.minor : 0;
    if (!minor) return setError(t('chip.notANumber'));
    if (!guard.start()) return;
    try { await api(`/wishes/${wish.id}/group/share`, { method: 'PUT', body: { amountMinor: minor } }); onDone(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <Notice>{t('chip.about')}</Notice>
      <Field label={t('group.myShare', { currency })} id={`${id}-a`}>
        <input className="input" id={`${id}-a`} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off"
          aria-describedby={error === null ? undefined : `${id}-a-error`} />
      </Field>
      {error && <Notice kind="error" id={`${id}-a-error`}>{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>{t('chip.in')}</button>
    </form>
  );
}

/** What a typed amount is: nothing, not a number, in another currency, or its minor units. */
const readAmount = (text: string, currency: string): number | null | 'nan' | 'other' => {
  const typed = parseMoney(text, currency);
  if (typed === null) return null;
  if (typed === undefined || typed.minor <= 0) return 'nan';
  return namesOther(typed, currency) ? 'other' : typed.minor;
};

/**
 * Which part of the "Share the cost" sheet a server refusal belongs to: a share past the target or past the day's changes
 * (and a 400 on it) to "Your share", a 400 on the target to "The gift costs", anything else (someone started it or claimed
 * the wish meanwhile, no currency yet, a wish not listed) to the sheet as a whole, so no field is marked wrong for it.
 */
const refusedAt = (err: unknown): 'costs' | 'share' | 'form' => {
  if (!(err instanceof ApiError)) return 'form';
  if (err.code === 'over_target' || err.code === 'share_changes_today' || err.params?.field === 'myShareMinor') return 'share';
  if (err.params?.field === 'targetMinor') return 'costs';
  return 'form';
};

/**
 * "Share the cost with others" (slice 1.14): what the gift costs, filled in from the wish's price, and your own share
 * in the same sheet, so whoever starts a group gift chips in with the same tap (`myShareMinor`) or leaves it for later.
 * What it costs below the wish's price is asked first: the group gift would read "Enough" before the price is reached.
 * Both amounts are in the wish's currency (slice 3.1; the household's for a wish without a price), as the group gift
 * will be (ADR 0016); slice 3.3c adds "about" amounts in the reader's own.
 */
export function GroupForm({ currency, wish, to, onDone }: { currency: string; wish: Wish; to: string; onDone: () => void }) {
  const id = useId();
  const ask = useConfirm();
  const [costs, setCosts] = useState(toMoneyText(wish.priceMinor, currency));
  const [share, setShare] = useState('');
  const [error, setError] = useState<{ at: 'costs' | 'share' | 'form'; text: string } | null>(null);
  const [saving, guard] = useBusy();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = readAmount(costs, currency);
    if (target === 'other') return setError({ at: 'costs', text: t('amount.otherCurrency', { currency }) });
    if (target === null || target === 'nan') return setError({ at: 'costs', text: t('group.costsNotANumber') });
    const mine = readAmount(share, currency);
    if (mine === 'other') return setError({ at: 'share', text: t('amount.otherCurrency', { currency }) });
    if (mine === 'nan') return setError({ at: 'share', text: t('group.shareNotANumber') });
    if (mine !== null && mine > target) return setError({ at: 'share', text: t('group.shareOver') });
    setError(null);
    if (wish.priceMinor !== null && target < wish.priceMinor && !(await ask({
      title: t('group.belowTitle', { amount: shortMoney(target, currency) }),
      body: t('group.belowBody', { price: shortMoney(wish.priceMinor, currency), amount: shortMoney(target, currency) }),
      confirm: t('group.belowYes'), dismiss: t('group.belowNo'),
    }))) return;
    if (!guard.start()) return;
    try {
      await api(`/wishes/${wish.id}/group`, { method: 'POST', body: mine === null ? { targetMinor: target } : { targetMinor: target, myShareMinor: mine } });
      onDone();
      toast({ text: mine === null ? t('toast.groupStarted') : t('toast.groupStartedShare', { amount: shortMoney(mine, currency) }) });
    } catch (err) { setError({ at: refusedAt(err), text: message(err) }); } finally { guard.end(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <Notice>{t('group.about', { name: to })}</Notice>
      <Field label={t('group.costs', { currency })} id={`${id}-costs`}>
        <input className="input" id={`${id}-costs`} inputMode="decimal" value={costs} onChange={(e) => setCosts(e.target.value)} autoComplete="off" maxLength={24}
          aria-invalid={error?.at === 'costs' || undefined} aria-describedby={error?.at === 'costs' ? `${id}-costs-error` : undefined} />
      </Field>
      {error?.at === 'costs' && <Notice kind="error" id={`${id}-costs-error`}>{error.text}</Notice>}
      <Field label={t('group.myShare', { currency })} id={`${id}-share`} hint={t('group.myShareFoot')}>
        <input className="input" id={`${id}-share`} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} autoComplete="off" maxLength={24}
          aria-describedby={error?.at === 'share' ? `${id}-share-hint ${id}-share-error` : `${id}-share-hint`} aria-invalid={error?.at === 'share' || undefined} />
      </Field>
      {error?.at === 'share' && <Notice kind="error" id={`${id}-share-error`}>{error.text}</Notice>}
      {error?.at === 'form' && <Notice kind="error">{error.text}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>{t('group.start')}</button>
    </form>
  );
}
