// A wish as a row, with a giver's actions when the server sent its gifts (gift.tsx). Adding and changing one:
// wish-form.tsx.
import { useState } from 'react';
import { api, message, type Celebration, type Person, type Wish } from './api';
import { nameFor } from './blocks';
import { aboutMoney, host, shortMoney } from './format';
import { GiftLine, isBought } from './gift';
import { decidersOf, useHousehold, type Who } from './household';
import { Icon, Star } from './icons';
import { WishPicture, WishPictureLarge } from './picture';
import type { Grip } from './reorder';
import { useBusy } from './ui';
import { toast } from './toast';
import { rich, t, type MessageKey } from './i18n';

// a kid's wish waiting for a yes says whom it waits for (`waitingFor`); an off-list gift (slice 5.5) is tagged so
const STATE_LABEL: Record<Wish['state'], MessageKey | null> = { listed: null, awaiting_parent: null, suggested: 'wish.suggestion', offlist: 'wish.offList' };
/**
 * A state of a wish on a list, that this release knows. A newer server's state renders nothing here rather than as a
 * wish one could claim (slice 0.8); the Record above keeps the known ones exhaustive for the type checker. An off-list
 * gift (slice 5.5) is known but on no list: a person's page draws it in its own group (off-list.tsx), and nothing counts
 * it among their wishes.
 */
export const knownState = (state: string): state is Wish['state'] => Object.hasOwn(STATE_LABEL, state) && state !== 'offlist';
/** Only the wishes of a known state, for whatever counts, names or lists them (a list's blocks, a person's count). */
export const knownWishes = <W extends Pick<Wish, 'state'>>(wishes: W[]): W[] => wishes.filter((w) => knownState(w.state));

/**
 * The tag on a kid's wish waiting for a yes (slice 1.3): whom it waits for, as `decidersOf` has it. One of the kid's
 * parents, an admin while the kid has none, or a grown-up when nobody can be named (a household with no admin). A kid
 * nobody here knows reads as having parents, as the state's name says. `viewer`: the reader, to whom a kid with no
 * parent they see waits for a grown-up, unless they are an admin (`decidersOf`, slice 4.2).
 */
export function waitingFor(kid: Pick<Person, 'managers'> | undefined, people: Pick<Person, 'id' | 'role'>[], viewer?: Pick<Person, 'role'>): string {
  return t('wish.waiting', { who: kid ? decidersOf(kid, people, viewer).who : 'parent' });
}

/**
 * The Undo of a no (slice 5.1a): brings the wish back as it was (waiting for a yes again), then the list again. If it
 * cannot come back (a kid's list filled up meanwhile), a toast says why: the row it came from is gone.
 */
export async function undoNo(wish: Pick<Wish, 'id'>, onChanged: () => unknown): Promise<void> {
  try { await api(`/wishes/${wish.id}/restore`, { method: 'POST' }); await onChanged(); } catch (e) { toast({ text: message(e) }); }
}

/** Words only a screen reader hears, inside a message's <sr> tag. */
const sr = (c: React.ReactNode[]) => <span key="sr" className="sr-only">{c}</span>;

/** "Robin suggested it for Ada", with "you" for the reader on either side. */
function suggestedBy(by: Who, to: Who): string {
  if (by.me) return t('wish.youSuggested', { name: to.name });
  return to.me ? t('wish.suggestedForYou', { by: by.name }) : t('wish.suggestedFor', { by: by.name, name: to.name });
}

type RowProps = {
  wish: Wish; celebrations: Celebration[]; onEdit?: (w: Wish) => void; onChanged: () => void; showFor?: boolean;
  /** A wish the reader can neither change nor give (a kid on someone's page, slice 4.9) opens its read-only detail. */
  onOpen?: (w: Wish) => void;
  move?: { up?: () => void; down?: () => void; grip: Grip };
  /** On the guest page: a guest's claims go to /guest/wishes/…, and there are no group gifts to start. */
  guest?: boolean;
  /**
   * A kid's list as their keeper reads it (slice 5.7): the picture as tall as the row, and pressed, open large, so a
   * small child sees what each wish is.
   */
  onPicture?: (w: Wish) => void;
};

export function WishRow(props: RowProps) {
  return knownState(props.wish.state) || props.wish.state === 'offlist' ? <Row {...props} /> : null;
}

function Row({ wish, celebrations, onEdit, onOpen, onChanged, showFor = true, move, guest, onPicture }: RowProps) {
  const { household, me, who, person } = useHousehold();
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  // the day a gift is most likely given: its own celebration's, or for an any-time wish its person's next one; the
  // household's next time (ADR 0017), as the days to give on are, whatever the reader's own day
  const on = celebrations.find((c) => (wish.celebrationId ? c.id === wish.celebrationId : c.people.includes(wish.personId)));
  const occasion = on ? { name: on.name, date: on.houseDate } : null;
  // one's own birthday reads "Your birthday" to its person, as on Wishes and Year; an any-time wish's tag reads as the
  // chip above it does (slice 1.8)
  const forList = wish.celebrationId ? celebrations.find((c) => c.id === wish.celebrationId) : undefined;
  const forName = wish.celebrationId ? (forList ? nameFor(forList, me.id) : t('wish.forUnknown')) : t('person.anyTime');
  const grp = wish.gift?.group;
  // in the currency it was typed in (slice 3.1), whatever the household's is now
  const priceIn = wish.priceCurrency ?? household.currency;
  const price = wish.priceMinor !== null && priceIn ? shortMoney(wish.priceMinor, priceIn) : null;
  const mine = Boolean(wish.gift?.claims.some((c) => c.mine && c.state !== 'given'));
  const taken = Boolean(wish.gift && !grp && !mine && wish.gift.left === 0);
  const meta = [
    wish.mostWanted && !wish.gift ? t('wish.mostWanted') : null,
    wish.gift ? price : null,
    // about what it is in the reader's own currency (slice 3.3a), under the name where the price sits at the side
    price && wish.approx ? aboutMoney(wish.approx) : null,
    wish.quantity > 1 ? t('wish.quantity', { n: wish.quantity }) : null,
    showFor && !mine ? forName : null,
    grp ? (grp.givers.length ? t('wish.groupGivers', { n: grp.givers.length }) : t('wish.group')) : null,
    // an off-list gift names its giver on its gift line, never as who added it (slice 5.5)
    wish.addedBy && wish.state !== 'suggested' && wish.state !== 'offlist' ? t('wish.addedBy', { name: wish.addedBy.name }) : null,
    wish.addedBy && wish.state === 'suggested' ? suggestedBy(who(wish.addedBy.id), who(wish.personId)) : null,
    // the reader's own suggestion they said they would get themselves (slice 5.1c)
    wish.holdForMe ? t('wish.holdForMe') : null,
  ].filter(Boolean).join(' · ');
  const act = async (what: 'approve' | 'decline') => {
    if (!guard.start()) return; setError(null);
    try {
      await api(`/wishes/${wish.id}/${what}`, { method: 'POST' });
      onChanged();
      // A no keeps the wish (slice 5.1a): it is under "Said no" for 30 days, and Undo brings it back at once.
      if (what === 'decline') toast({ text: t('saidNo.toast', { wish: wish.name }), undo: () => void undoNo(wish, onChanged) });
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const label = STATE_LABEL[wish.state];
  const waits = wish.state === 'awaiting_parent' ? waitingFor(person(wish.personId), household.people, household.me) : null;
  // a kid's own wish waiting for a yes says so at body size, as a line under its name, not as a small tag (slice 5.1b)
  const ownWait = waits !== null && wish.personId === me.id;
  const state = ownWait ? null : waits ?? (label && t(label));
  const edit = wish.canEdit && onEdit;
  // one the reader cannot change and has no gift to give opens to be read (slice 4.9), as a whole row like a change
  const read = !edit && !wish.gift && onOpen ? onOpen : undefined;
  const press = edit ? onEdit : read;
  // a wish with nothing for a giver to do on it opens as a whole, and shows that it does
  const opens = Boolean(press && !wish.gift);
  const own = Boolean(wish.link || wish.canApprove || move);
  return (
    <li className={`row ks-wish${mine ? ' is-mine' : ''}${taken ? ' is-taken' : ''}${opens ? ' is-opening' : ''}${onPicture ? ' is-big-pic' : ''}`} data-row={wish.id}>
      <WishPicture wish={wish} guest={guest} onOpen={onPicture ? () => onPicture(wish) : undefined} />
      <span className="row-main">
        <span className={`row-title${isBought(wish.gift) ? ' is-done' : ''}`}>
          {press ? <button type="button" className="ks-wish-name" onClick={() => press(wish)}>{wish.mostWanted && <Star />}{rich(edit ? 'wish.nameChange' : 'wish.nameOpen', { wish: wish.name }, { sr })}</button> : <>{wish.mostWanted && <Star />}{wish.name}</>}
          {state && <span className="badge">{state}</span>}
        </span>
        {/* a kid's own state reads as an icon too (slice 5.7): the hourglass while it waits, the star when most wanted */}
        {ownWait && <span className="row-waits"><Icon name="hourglass" className="icon ks-state-icon" />{waits}</span>}
        {meta && <span className="row-sub">{meta}</span>}
        {wish.note && <span className="row-note">{wish.note}</span>}
        {wish.gift && <GiftLine wish={wish} onChanged={onChanged} guest={guest} to={who(wish.personId).name} occasion={occasion} />}
        {error && <span className="row-error" role="alert">{error}</span>}
        {own && (
          <span className="ks-wish-actions">
            {/* Yes leads, the shop's link after it, and No at the far end (slice 5.1a) */}
            {wish.canApprove && <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act('approve')}>{rich('wish.approve', { wish: wish.name }, { sr })}</button>}
            {wish.link && <a className="btn btn-sm" href={wish.link} target="_blank" rel="noopener noreferrer">{rich('wish.openAt', { wish: wish.name, host: host(wish.link) }, { sr })}</a>}
            {move && <>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.up} onClick={move.up} aria-label={t('wish.moveUp', { wish: wish.name })}>↑</button>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.down} onClick={move.down} aria-label={t('wish.moveDown', { wish: wish.name })}>↓</button>
            </>}
            {/* away from Yes: when the actions wrap on a phone, No ends the second line, under the link, not under Yes */}
            {wish.canApprove && <button type="button" className="btn btn-sm ks-wish-no" disabled={busy} onClick={() => void act('decline')}>{rich('wish.decline', { wish: wish.name }, { sr })}</button>}
          </span>
        )}
      </span>
      {!wish.gift && (price || opens) && <span className="ks-wish-price">{price}{opens && <Icon name="chevronRight" />}</span>}
      {move && <button type="button" className="ks-grip" {...move.grip} aria-label={t('wish.grip', { wish: wish.name })} />}
    </li>
  );
}

/**
 * A wish as a kid reads it on someone's page (slice 4.9, Family review E): its picture large, what it is for, its price
 * and note, the shop's link, and that the grown-ups who look after them hear of what they make or buy. Kids give no
 * gifts here and see none (spec §8), so nothing in it can be pressed but the link and "I'm making or buying this",
 * which starts their note under the list with the wish's name.
 */
export function WishDetail({ wish, celebrations, name, onMaking }: { wish: Wish; celebrations: Celebration[]; name: string; onMaking?: () => void }) {
  const { household, me } = useHousehold();
  const forList = wish.celebrationId ? celebrations.find((c) => c.id === wish.celebrationId) : undefined;
  const forName = wish.celebrationId ? (forList ? nameFor(forList, me.id) : t('wish.forUnknown')) : t('person.anyTime');
  const priceIn = wish.priceCurrency ?? household.currency;
  const price = wish.priceMinor !== null && priceIn ? shortMoney(wish.priceMinor, priceIn) : null;
  const meta = [
    wish.mostWanted ? t('wish.mostWanted') : null,
    forName,
    price,
    price && wish.approx ? aboutMoney(wish.approx) : null,
    wish.quantity > 1 ? t('wish.quantity', { n: wish.quantity }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className="ks-wish-detail">
      <WishPictureLarge wish={wish} />
      <p className="ks-wish-detail-meta">{meta}</p>
      {wish.note && <p className="ks-wish-detail-note">{wish.note}</p>}
      {(wish.link || onMaking) && (
        <div className="ks-buttons">
          {wish.link && <a className="btn btn-block" href={wish.link} target="_blank" rel="noopener noreferrer">{rich('wish.openAt', { wish: wish.name, host: host(wish.link) }, { sr })}</a>}
          {onMaking && <button type="button" className="btn btn-primary btn-block" onClick={onMaking}>{t('wish.making')}</button>}
        </div>
      )}
      <p className="hint">{t('wish.detailKid', { name })}</p>
    </div>
  );
}
