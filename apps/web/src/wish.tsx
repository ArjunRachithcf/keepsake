// A wish as a row, with a giver's actions when the server sent its gifts (gift.tsx). Adding and changing one:
// wish-form.tsx.
import { useState } from 'react';
import { api, message, type Celebration, type Person, type Wish } from './api';
import { nameFor } from './blocks';
import { aboutMoney, host, shortMoney } from './format';
import { GiftLine, isBought } from './gift';
import { decidersOf, useHousehold, type Who } from './household';
import { Icon, Star } from './icons';
import { WishPicture } from './picture';
import type { Grip } from './reorder';
import { useBusy, useConfirm } from './ui';
import { rich, t, type MessageKey } from './i18n';

// a kid's wish waiting for a yes says whom it waits for (`waitingFor`)
const STATE_LABEL: Record<Wish['state'], MessageKey | null> = { listed: null, awaiting_parent: null, suggested: 'wish.suggestion' };
/** A state this release knows. A newer server's state (declined, removed, off the list) renders nothing here rather
 * than as a wish one could claim (slice 0.8); the Record above keeps the known ones exhaustive for the type checker. */
export const knownState = (state: string): state is Wish['state'] => Object.hasOwn(STATE_LABEL, state);
/** Only the wishes of a known state, for whatever counts, names or lists them (a list's blocks, a person's count). */
export const knownWishes = <W extends Pick<Wish, 'state'>>(wishes: W[]): W[] => wishes.filter((w) => knownState(w.state));

/**
 * The tag on a kid's wish waiting for a yes (slice 1.3): whom it waits for, as `decidersOf` has it. One of the kid's
 * parents, an admin while the kid has none, or a grown-up when nobody can be named (a household with no admin). A kid
 * nobody here knows reads as having parents, as the state's name says.
 */
export function waitingFor(kid: Pick<Person, 'managers'> | undefined, people: Pick<Person, 'id' | 'role'>[]): string {
  return t('wish.waiting', { who: kid ? decidersOf(kid, people).who : 'parent' });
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
  move?: { up?: () => void; down?: () => void; grip: Grip };
  /** On the guest page: a guest's claims go to /guest/wishes/…, and there are no group gifts to start. */
  guest?: boolean;
};

export function WishRow(props: RowProps) {
  return knownState(props.wish.state) ? <Row {...props} /> : null;
}

function Row({ wish, celebrations, onEdit, onChanged, showFor = true, move, guest }: RowProps) {
  const { household, me, who, person } = useHousehold();
  const [busy, guard] = useBusy();
  const ask = useConfirm();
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
    wish.addedBy && wish.state !== 'suggested' ? t('wish.addedBy', { name: wish.addedBy.name }) : null,
    wish.addedBy && wish.state === 'suggested' ? suggestedBy(who(wish.addedBy.id), who(wish.personId)) : null,
  ].filter(Boolean).join(' · ');
  const act = async (what: 'approve' | 'decline') => {
    // a decline deletes the wish at once and tells nobody: asked first (slice 1.4, until 5.1a gives it a word and an Undo)
    if (what === 'decline' && !(await ask({
      title: t('decline.title', { wish: wish.name }),
      body: wish.state === 'awaiting_parent' ? t('decline.kid', { kid: who(wish.personId).name })
        : wish.addedBy ? t('decline.suggestion', { name: wish.addedBy.name }) : t('decline.suggestionAnyone'),
      confirm: t('decline.yes'), dismiss: t('decline.no'), destructive: true,
    }))) return;
    if (!guard.start()) return; setError(null);
    try { await api(`/wishes/${wish.id}/${what}`, { method: 'POST' }); onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const label = STATE_LABEL[wish.state];
  const state = wish.state === 'awaiting_parent' ? waitingFor(person(wish.personId), household.people) : label && t(label);
  const edit = wish.canEdit && onEdit;
  // a wish with nothing for a giver to do on it opens as a whole, and shows that it does
  const opens = Boolean(edit && !wish.gift);
  const own = Boolean(wish.link || wish.canApprove || move);
  return (
    <li className={`row ks-wish${mine ? ' is-mine' : ''}${taken ? ' is-taken' : ''}${opens ? ' is-opening' : ''}`} data-row={wish.id}>
      <WishPicture wish={wish} guest={guest} />
      <span className="row-main">
        <span className={`row-title${isBought(wish.gift) ? ' is-done' : ''}`}>
          {edit ? <button type="button" className="ks-wish-name" onClick={() => onEdit(wish)}>{wish.mostWanted && <Star />}{rich('wish.nameChange', { wish: wish.name }, { sr })}</button> : <>{wish.mostWanted && <Star />}{wish.name}</>}
          {state && <span className="badge">{state}</span>}
        </span>
        {meta && <span className="row-sub">{meta}</span>}
        {wish.note && <span className="row-note">{wish.note}</span>}
        {wish.gift && <GiftLine wish={wish} onChanged={onChanged} guest={guest} to={who(wish.personId).name} occasion={occasion} />}
        {error && <span className="row-error" role="alert">{error}</span>}
        {own && (
          <span className="ks-wish-actions">
            {wish.link && <a className="btn btn-sm" href={wish.link} target="_blank" rel="noopener noreferrer">{rich('wish.openAt', { wish: wish.name, host: host(wish.link) }, { sr })}</a>}
            {wish.canApprove && <>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act('approve')}>{rich('wish.approve', { wish: wish.name }, { sr })}</button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void act('decline')}>{rich('wish.decline', { wish: wish.name }, { sr })}</button>
            </>}
            {move && <>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.up} onClick={move.up} aria-label={t('wish.moveUp', { wish: wish.name })}>↑</button>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.down} onClick={move.down} aria-label={t('wish.moveDown', { wish: wish.name })}>↓</button>
            </>}
          </span>
        )}
      </span>
      {!wish.gift && (price || opens) && <span className="ks-wish-price">{price}{opens && <Icon name="chevronRight" />}</span>}
      {move && <button type="button" className="ks-grip" {...move.grip} aria-label={t('wish.grip', { wish: wish.name })} />}
    </li>
  );
}
