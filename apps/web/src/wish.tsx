// A wish as a row, with a giver's actions when the server sent its gifts (gift.tsx). Adding and changing one:
// wish-form.tsx.
import { useState } from 'react';
import { api, message, type Celebration, type Person, type Wish } from './api';
import { nameFor } from './blocks';
import { host, shortMoney } from './format';
import { GiftLine, isBought } from './gift';
import { decidersOf, useHousehold } from './household';
import { Icon, Star } from './icons';
import { WishPicture } from './picture';
import type { Grip } from './reorder';
import { useBusy, useConfirm } from './ui';
import { t } from './i18n';

const STATE_LABEL: Record<Wish['state'], string | null> = { listed: null, awaiting_parent: 'Waiting for a parent', suggested: 'Suggestion' };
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
  const { household, me, name, person } = useHousehold();
  const [busy, guard] = useBusy();
  const ask = useConfirm();
  const [error, setError] = useState<string | null>(null);
  // the day a gift is most likely given: its own celebration's, or for an any-time wish its person's next one
  const on = celebrations.find((c) => (wish.celebrationId ? c.id === wish.celebrationId : c.people.includes(wish.personId)));
  const occasion = on ? { name: on.name, date: on.nextDate } : null;
  // one's own birthday reads "Your birthday" to its person, as on Wishes and Year; an any-time wish's tag reads as the
  // chip above it does (slice 1.8)
  const forList = wish.celebrationId ? celebrations.find((c) => c.id === wish.celebrationId) : undefined;
  const forName = wish.celebrationId ? (forList ? nameFor(forList, me.id) : t('wish.forUnknown')) : t('person.anyTime');
  const grp = wish.gift?.group;
  const price = wish.priceMinor !== null && household.currency ? shortMoney(wish.priceMinor, household.currency) : null;
  const mine = Boolean(wish.gift?.claims.some((c) => c.mine && c.state !== 'given'));
  const taken = Boolean(wish.gift && !grp && !mine && wish.gift.left === 0);
  const meta = [
    wish.mostWanted && !wish.gift ? 'Most wanted' : null,
    wish.gift ? price : null,
    wish.quantity > 1 ? `${wish.quantity} wanted` : null,
    showFor && !mine ? forName : null,
    grp ? `a group gift${grp.givers.length ? ` · ${grp.givers.length} chipping in` : ''}` : null,
    wish.addedBy && wish.state !== 'suggested' ? `${wish.addedBy.name} added it` : null,
    wish.addedBy && wish.state === 'suggested' ? `${name(wish.addedBy.id)} suggested it for ${name(wish.personId).replace(/^You$/, 'you')}` : null,
  ].filter(Boolean).join(' · ');
  const act = async (what: 'approve' | 'decline') => {
    // a decline deletes the wish at once and tells nobody: asked first (slice 1.4, until 5.1a gives it a word and an Undo)
    if (what === 'decline' && !(await ask({
      title: t('decline.title', { wish: wish.name }),
      body: wish.state === 'awaiting_parent' ? t('decline.kid', { kid: name(wish.personId) })
        : wish.addedBy ? t('decline.suggestion', { name: wish.addedBy.name }) : t('decline.suggestionAnyone'),
      confirm: t('decline.yes'), dismiss: t('decline.no'), destructive: true,
    }))) return;
    if (!guard.start()) return; setError(null);
    try { await api(`/wishes/${wish.id}/${what}`, { method: 'POST' }); onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const state = wish.state === 'awaiting_parent' ? waitingFor(person(wish.personId), household.people) : STATE_LABEL[wish.state];
  const edit = wish.canEdit && onEdit;
  // a wish with nothing for a giver to do on it opens as a whole, and shows that it does
  const opens = Boolean(edit && !wish.gift);
  const own = Boolean(wish.link || wish.canApprove || move);
  return (
    <li className={`row ks-wish${mine ? ' is-mine' : ''}${taken ? ' is-taken' : ''}${opens ? ' is-opening' : ''}`} data-row={wish.id}>
      <WishPicture wish={wish} guest={guest} />
      <span className="row-main">
        <span className={`row-title${isBought(wish.gift) ? ' is-done' : ''}`}>
          {edit ? <button type="button" className="ks-wish-name" onClick={() => onEdit(wish)}>{wish.mostWanted && <Star />}{wish.name}<span className="sr-only">, change it</span></button> : <>{wish.mostWanted && <Star />}{wish.name}</>}
          {state && <span className="badge">{state}</span>}
        </span>
        {meta && <span className="row-sub">{meta}</span>}
        {wish.note && <span className="row-note">{wish.note}</span>}
        {wish.gift && <GiftLine wish={wish} onChanged={onChanged} guest={guest} to={name(wish.personId)} occasion={occasion} />}
        {error && <span className="row-error" role="alert">{error}</span>}
        {own && (
          <span className="ks-wish-actions">
            {wish.link && <a className="btn btn-sm" href={wish.link} target="_blank" rel="noopener noreferrer"><span className="sr-only">Open {wish.name} at </span>{host(wish.link)}</a>}
            {wish.canApprove && <>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act('approve')}>Approve<span className="sr-only"> {wish.name}</span></button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void act('decline')}>Decline<span className="sr-only"> {wish.name}</span></button>
            </>}
            {move && <>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.up} onClick={move.up} aria-label={`Move ${wish.name} up`}>↑</button>
              <button type="button" className="btn btn-sm btn-icon" disabled={!move.down} onClick={move.down} aria-label={`Move ${wish.name} down`}>↓</button>
            </>}
          </span>
        )}
      </span>
      {!wish.gift && (price || opens) && <span className="ks-wish-price">{price}{opens && <Icon name="chevronRight" />}</span>}
      {move && <button type="button" className="ks-grip" {...move.grip} aria-label={`Move ${wish.name}: drag it, or use the arrow keys. A press moves it up`} />}
    </li>
  );
}
