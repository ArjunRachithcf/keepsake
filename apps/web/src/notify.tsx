// What is new (ADR 0010): the notices on My wishes, push on this device (Family), "Remind me" (a person's page) and
// writing a thank-you. A push itself says only "Something new in Keepsake" (public/sw.js); what it was about is read
// here, through the API, as the person.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api, message, type Celebration, type Notice as NoticeT, type Notices, type PushInfo, type Reminder, type Thanks, type Wish } from './api';
import { batchAt, batchDaily, batchOverdue, dateTime, day, inDays, longDay, myToday } from './format';
import { AddToCalendar } from './calendar';
import { toast } from './toast';
import { useAccount } from './account';
import { b64uToBytes, browserOwner, freshSubscription, syncSubscription, type PushServer } from './push';
import { useHousehold } from './household';
import { Avatar, Group, Link, morePart, Notice, openOnArrival, Switch, useBusy } from './ui';
import { Icon } from './icons';
import { OpeningPicture, ownPicture, ThanksPicture } from './picture';
import { play } from './motion';
import { rich, setPushReader, t, useLocale } from './i18n';

/** A kind this release does not know yet renders nothing (slice 0.8): a newer server may send one to a shell the service
 * worker kept, or to a tab left open across a release. The `never` keeps the switch exhaustive for the type checker. */
const unknownKind = (_kind: never): null => null;
/** The same for what a kid did (`kid_did`, slice 4.6a): later releases name more things a kid does alone. */
const unknownDid = (_did: never): null => null;

/** Where a notice about one's own sign-in leads: the account sheet (passkeys, signing out), not a page. */
export const ACCOUNT = '#account';
const toCelebration = (c: NoticeT['celebration']) => (c ? `/celebrations/${c.id}` : '/celebrations');
const toPerson = (p: NoticeT['person']) => (p ? `/family/${p.id}` : '/family');
const someone = (p: NoticeT['person']) => p?.name ?? t('person.someone');
/** Whole days from the reader's own today to a day (ADR 0017: the day the server counts `daysUntil` from) (negative: past). */
const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(myToday())) / 86_400_000);

/**
 * A notice's sentence and where it leads: every kind leads somewhere (slice 1.6), a page or the account sheet (`ACCOUNT`).
 * `isKid`: whether someone is a kid, whose questions their parents answer (slice 1.3): a question for a kid reaches the
 * parent, not the kid, and an answer to one is the parent's. `isKeptGrownUp`: whether someone is a grown-up without an
 * account (slice 4.5), whom one keeps rather than is a parent of.
 */
export function noticeText(n: NoticeT, isMe: (id: string | undefined) => boolean, isKid: (id: string) => boolean = () => false, isKeptGrownUp: (id: string) => boolean = () => false): { text: string; to: string } | null {
  const c = n.celebration;
  // who did it: an admin, unnamed, when the server names nobody
  const by = { by: n.by?.name ?? '', known: n.by ? 'yes' : 'no' };
  // someone whose questions another answers: a kid (their parents) or a kept grown-up (their keepers)
  const keptBy = (id: string) => isKid(id) || isKeptGrownUp(id);
  switch (n.kind) {
    case 'question': return { text: n.person && !isMe(n.person.id) ? t('notice.questionFor', { name: n.person.name }) : t('notice.question'), to: '/' };
    // a kid's or a kept grown-up's answer is their keeper's: the sentence does not say they answered (5.6 review)
    case 'answered': return { text: n.person && keptBy(n.person.id) ? t('notice.answeredKid', { name: n.person.name }) : t('notice.answered', { name: n.person?.name ?? t('person.someone') }), to: toPerson(n.person) };
    // an answer told at once to everyone who reads it (slice 5.6, ADR 0019): it never says who asked
    case 'answer_posted': return { text: n.person && keptBy(n.person.id) ? t('notice.answerPostedKid', { name: n.person.name }) : t('notice.answerPosted', { name: someone(n.person) }), to: toPerson(n.person) };
    // when everyone opens theirs, while that is still to come: not "open yours" months ahead
    case 'draw': return {
      text: !c ? t('notice.drawnAny') : n.opensAt ? t('notice.drawnOpens', { celebration: c.name, when: dateTime(n.opensAt) }) : t('notice.drawn', { celebration: c.name }),
      to: toCelebration(c),
    };
    // the celebration and how far off it is ("Christmas is in 3 days"); `on` is the day it comes
    case 'remind': {
      const left = daysTo(n.on);
      const when = { past: left < 0 ? 'yes' : 'no', when: inDays(left) };
      return {
        text: !c ? t('notice.remindAny') : n.person ? t('notice.remindFor', { ...when, celebration: c.name, name: n.person.name }) : t('notice.remind', { ...when, celebration: c.name }),
        to: n.person ? toPerson(n.person) : toCelebration(c),
      };
    }
    case 'reveal': return { text: c ? t('notice.reveal', { celebration: c.name }) : t('notice.revealAny'), to: toCelebration(c) };
    // to the person, and to a kid's parents: the gifts may be the kid's
    case 'say_thanks': return { text: c ? t('notice.sayThanks', { celebration: c.name }) : t('notice.sayThanksAny'), to: '/wishes/received' };
    case 'thanked': return { text: t('notice.thanked', { name: n.person?.name ?? t('person.someone') }), to: '/wishes/given' };
    // Gate routes M1: a reset of someone's sign-in, asked or done, and by whom.
    case 'reset_asked': return n.person && isMe(n.person.id)
      ? { text: t('notice.resetAskedMine', by), to: ACCOUNT }
      : { text: t('notice.resetAsked', { ...by, name: someone(n.person) }), to: '/family' };
    case 'signin_reset': return n.person && isMe(n.person.id)
      ? { text: t('notice.signinResetMine', by), to: ACCOUNT }
      : { text: t('notice.signinReset', { ...by, name: someone(n.person) }), to: toPerson(n.person) };
    // Gate re-attack 2: a new admin (C1), being signed out by someone else (C2), a group gift's target raised (Q3).
    case 'new_admin': return { text: t('notice.newAdmin', { name: someone(n.person) }), to: '/family' };
    case 'sessions_ended': return n.person && isMe(n.person.id)
      ? { text: t('notice.sessionsEndedMine', by), to: ACCOUNT }
      : { text: t('notice.sessionsEnded', { ...by, name: someone(n.person) }), to: toPerson(n.person) };
    case 'day_asked': return { text: c ? t('notice.dayAsked', { celebration: c.name }) : t('notice.dayAskedAny'), to: toCelebration(c) };
    case 'day_set': return { text: c ? t('notice.daySet', { celebration: c.name }) : t('notice.daySetAny'), to: toCelebration(c) };
    case 'link_asked': {
      const guest = n.guest ?? t('person.someone');
      return {
        text: n.person ? t('notice.linkAsked', { guest, name: n.person.name }) : c ? t('notice.linkAskedDraw', { guest, celebration: c.name }) : t('notice.linkAskedAny', { guest }),
        to: n.person ? toPerson(n.person) : toCelebration(c),
      };
    }
    // a kid's parent may have asked, and the birthday asked about may be the reader's kid's
    case 'birthday_asked': {
      const name = n.person?.name ?? t('person.someone');
      return { text: c ? t('notice.birthdayAsked', { name, celebration: c.name }) : t('notice.birthdayAskedAny', { name }), to: '/' };
    }
    case 'birthday_joined': return { text: c ? t('notice.birthdayJoined', { celebration: c.name }) : t('notice.birthdayJoinedAny'), to: toCelebration(c) };
    // slice 1.4: an admin ticked the reader as a kid's parent (or added the child with them as one)
    // slice 4.5: or as one of the keepers of a grown-up without an account (who is no kid, and has no parents)
    case 'parent_made': return { text: n.person && isKeptGrownUp(n.person.id) ? t('notice.keeperMade', { by: n.by?.name ?? t('person.someone'), name: n.person.name })
      : t('notice.parentMade', { by: n.by?.name ?? t('person.someone'), kid: n.person?.name ?? t('person.someone') }), to: toPerson(n.person) };
    case 'target_raised': return { text: t('notice.targetRaised', { name: someone(n.person) }), to: toPerson(n.person) };
    // slice 4.5: someone signed up with a kept person's name; the kept person's page asks whether they are the same
    case 'same_person': return { text: t('notice.samePerson', { account: n.by?.name ?? t('person.someone'), name: someone(n.person) }), to: toPerson(n.person) };
    // slices 4.6a and 4.6b: to a kid's parents, what the kid did alone; each leads to the kid's page (where a removed
    // wish is under "Removed by", a declined one under "Said no", and the birthday can be corrected)
    case 'kid_did': {
      const kid = { kid: someone(n.person) };
      const to = toPerson(n.person);
      switch (n.did) {
        case 'removed': return { text: n.wish ? t('notice.kidRemoved', { ...kid, wish: n.wish.name }) : t('notice.kidRemovedAny', kid), to };
        case 'edited': return { text: !n.wish ? t('notice.kidEditedAny', kid) : n.was ? t('notice.kidRenamed', { ...kid, was: n.was, wish: n.wish.name }) : t('notice.kidEdited', { ...kid, wish: n.wish.name }), to };
        case 'declined': return { text: n.wish ? t('notice.kidDeclined', { ...kid, wish: n.wish.name }) : t('notice.kidDeclinedAny', kid), to };
        case 'birthday': return { text: t('notice.kidBirthday', kid), to };
        case 'profile': return { text: t('notice.kidProfile', kid), to };
        case 'show_age': return { text: t('notice.kidShowAge', kid), to };
        case 'thanked': return { text: n.wish ? t('notice.kidThanked', { ...kid, wish: n.wish.name }) : t('notice.kidThankedAny', kid), to };
        case 'signed_out': return { text: t('notice.kidSignedOut', kid), to };
        case null: return null;
        default: return unknownDid(n.did);
      }
    }
    // slice 4.6a: a wish the reader is giving left its kid's list; the kid's page still shows it to them, to give or let go
    // slice 5.1b: or a parent (`by`) took it off their kid's list
    case 'claim_lost': {
      const names = { name: someone(n.person), by: n.by?.name ?? '' };
      return {
        text: n.by ? (n.wish ? t('notice.claimLostBy', { ...names, wish: n.wish.name }) : t('notice.claimLostByAny', names))
          : n.wish ? t('notice.claimLost', { ...names, wish: n.wish.name }) : t('notice.claimLostAny', names),
        to: toPerson(n.person),
      };
    }
    // slice 5.1b: what became of a wish the reader suggested; its person's page, where a listed one has "I'll get it"
    case 'suggestion_declined': {
      const name = someone(n.person);
      return {
        text: !n.wish ? t('notice.suggestionDeclinedAny', { name }) : n.word ? t('notice.suggestionDeclinedWord', { name, wish: n.wish.name, word: n.word }) : t('notice.suggestionDeclined', { name, wish: n.wish.name }),
        to: toPerson(n.person),
      };
    }
    // slice 5.1c: "and you're getting it" once the reader gives it (the yes claimed it for them when they said so)
    case 'suggestion_approved': return {
      text: !n.wish ? t('notice.suggestionApprovedAny', { name: someone(n.person) })
        : t(n.gettingIt ? 'notice.suggestionApprovedYours' : 'notice.suggestionApproved', { name: someone(n.person), wish: n.wish.name }),
      to: toPerson(n.person),
    };
    // slice 5.1b: to a kid, a grown-up's yes or no to a wish of theirs that waited for one; their own lists
    case 'wish_approved': return { text: n.wish ? t('notice.wishApproved', { wish: n.wish.name }) : t('notice.wishApprovedAny'), to: '/' };
    case 'wish_declined': return {
      text: !n.wish ? t('notice.wishDeclinedAny', by) : n.word ? t('notice.wishDeclinedWord', { ...by, wish: n.wish.name, word: n.word }) : t('notice.wishDeclined', { ...by, wish: n.wish.name }),
      to: '/',
    };
    // slice 5.3: the reader's own claim, asked about after its day; its person's page, where the answer is
    case 'give_check': {
      const name = someone(n.person);
      const arrived = n.ask === 'arrived';
      return {
        text: n.wish ? t(arrived ? 'notice.giveCheckArrived' : 'notice.giveCheckStill', { name, wish: n.wish.name }) : t(arrived ? 'notice.giveCheckArrivedAny' : 'notice.giveCheckStillAny', { name }),
        to: toPerson(n.person),
      };
    }
    // slice 5.4: its giver added the reader to give it with them; its person's page, where the gift is
    case 'giving_with': {
      const names = { name: someone(n.person), by: n.by?.name ?? t('person.someone') };
      return { text: n.wish ? t('notice.givingWith', { ...names, wish: n.wish.name }) : t('notice.givingWithAny', names), to: toPerson(n.person) };
    }
    // slice 6.2a: its date moves and the next is not in; its page, where its host adds it
    case 'date_needed': return { text: c ? t('notice.dateNeeded', { celebration: c.name }) : t('notice.dateNeededAny'), to: toCelebration(c) };
    // slice 6.2b: a yearly one looks like a festival whose date moves; its page, where its host lets it move or keeps it
    case 'festival_offer': return { text: c ? t('notice.festivalOffer', { celebration: c.name }) : t('notice.festivalOfferAny'), to: toCelebration(c) };
    default: return unknownKind(n.kind);
  }
}

/**
 * A notice with the people in it named as running copy names them (slice 4.7, `calledIn`: what the reader calls them,
 * else their first name), but the account "the same person?" asks about, named as it signed up.
 */
export const inWords = (n: NoticeT, called: (r: NonNullable<NoticeT['person']>) => string): NoticeT => ({
  ...n,
  ...(n.person ? { person: { ...n.person, name: called(n.person) } } : {}),
  ...(n.by && n.kind !== 'same_person' ? { by: { ...n.by, name: called(n.by) } } : {}),
});

/**
 * What a parent may do from a new `kid_did` notice (slices 4.6a and 4.6b), or null when there is nothing to take back:
 * put a removed wish back, bring a declined suggestion back (both as on the kid's page), or undo the kid's changes of a
 * listed wish or of the profile (`POST /notices/{id}/undo`). `run` does it and gives the toast's words.
 */
function kidAction(n: NoticeT, kid: NonNullable<NoticeT['person']>): { text: string; label: string; fine: string; run: () => Promise<string> } | null {
  const w = n.wish;
  const names = { kid: kid.name, name: kid.name };
  switch (n.did) {
    case 'removed': return !w ? null : {
      text: t('removed.putBack'), label: t('removed.putBackLabel', { wish: w.name, name: kid.name }), fine: t('notice.fineLabel', { wish: w.name, kid: kid.name }),
      run: async () => {
        const back = await api<Wish>(`/wishes/${w.id}/restore`, { method: 'POST' });
        // one removed while it waited comes back waiting for the reader's yes, as on the kid's page
        return t(back.state === 'awaiting_parent' ? 'removed.backWaitingToast' : 'removed.backToast', { wish: w.name, name: kid.name });
      },
    };
    case 'declined': return !w ? null : {
      text: t('saidNo.bringBack'), label: t('saidNo.bringBackLabel', { wish: w.name }), fine: t('notice.fineDeclinedLabel', { wish: w.name, ...names }),
      run: async () => { await api<Wish>(`/wishes/${w.id}/restore`, { method: 'POST' }); return t('saidNo.backToast', { wish: w.name }); },
    };
    case 'edited': return !w ? null : {
      text: t('notice.undoChange'), label: t('notice.undoChangeLabel', { wish: w.name, ...names }), fine: t('notice.fineChangeLabel', { wish: w.name, ...names }),
      run: async () => { await api(`/notices/${n.id}/undo`, { method: 'POST' }); return t('notice.undoneToast', { wish: n.was ?? w.name, ...names }); },
    };
    case 'profile': return {
      text: t('notice.undoChange'), label: t('notice.undoProfileLabel', names), fine: t('notice.fineProfileLabel', names),
      run: async () => { await api(`/notices/${n.id}/undo`, { method: 'POST' }); return t('notice.undoneProfileToast', names); },
    };
    default: return null;
  }
}

/**
 * The notices at the top of My wishes, while any is new; "Mark seen" marks them read, and so does following one (that
 * one). The server counts one older than a week as read already.
 */
export function NoticesGroup({ refresh }: { refresh: number }) {
  useLocale();
  const { who, me, person, called } = useHousehold();
  const openAccount = useAccount();
  const [data, setData] = useState<Notices | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => { try { setData(await api<Notices>('/notices')); } catch { setData(null); } }, []);
  useEffect(() => { void load(); }, [load, refresh]);
  // "Put it back" waits for its answer: a second tap would be told the wish is no longer there (4.6a review, finding 3).
  const [busy, guard] = useBusy();
  // After "Put it back" or "Fine" the row goes, or turns into a link: the focus moves to it if it is still there, else
  // to the next row, the one before, or "Earlier news" once none is new, never back to the page's start (finding 6).
  const focusNext = useRef<string[] | null>(null);
  useEffect(() => {
    const ids = focusNext.current;
    if (!ids) return;
    focusNext.current = null;
    for (const id of ids) {
      const to = document.querySelector(`li[data-row="${id}"]`)?.querySelector<HTMLElement>('a[href], button:not([disabled])');
      if (to) { to.focus(); return; }
    }
    document.querySelector<HTMLElement>('button[data-earlier]')?.focus();
  });
  // only the kinds this release can say; the unread count is theirs too, so an unknown kind never shows as "New · 1"
  const known = (data?.notices ?? []).flatMap((n) => { const said = noticeText(inWords(n, called), (id) => (id ? who(id).me : false), (id) => person(id)?.role === 'kid', (id) => { const p = person(id); return p?.kept === true && p.role !== 'kid'; }); return said ? [{ n, said }] : []; });
  const unread = known.filter(({ n }) => !n.read).length;
  if (!data || (!unread && !all)) return known.length ? <p><button type="button" className="btn btn-plain" data-earlier="" onClick={() => setAll(true)}>{t('notice.earlier')}</button></p> : null;
  const shown = all ? known : known.filter(({ n }) => !n.read);
  /** Where the focus goes once this row has been acted on: itself, if still there, then the rows after it, then before. */
  const around = (id: string) => {
    const ids = shown.map(({ n }) => n.id);
    const i = ids.indexOf(id);
    return [id, ...ids.slice(i + 1), ...ids.slice(0, i).reverse()];
  };
  // read, they fold away one after another
  const seen = async (e: React.MouseEvent<HTMLElement>) => {
    const rows = [...(e.currentTarget.closest('.ks-section')?.querySelectorAll<HTMLElement>('li[data-row]') ?? [])];
    const folding = rows.slice(0, 8).map((r, i) => play(r, [{ height: `${r.offsetHeight}px`, opacity: 1, overflow: 'clip' }, { opacity: 0, offset: 0.5, overflow: 'clip' }, { height: '0px', opacity: 0, overflow: 'clip' }], 320, { delay: i * 80, fill: 'both' }));
    await Promise.all([api('/notices/read', { method: 'POST' }).catch(() => undefined), ...folding.map((a) => a?.finished.catch(() => undefined))]);
    setAll(false);
    await load();
    folding.forEach((a) => a?.cancel());
  };
  return (
    <Group title={all ? t('notice.news') : t('notice.new', { n: unread })} lead="sm"
      head={unread ? <button type="button" className="btn btn-plain" onClick={(e) => void seen(e)}>{t('notice.markSeen')}</button> : undefined}>
      {shown.map(({ n, said }) => {
        // Followed (or acted on): this one is read; the page it leads to comes at once, the mark goes on its own. It is
        // read here at once too: a notice that leads to My wishes keeps this group on screen (PR #58 review).
        const follow = () => {
          if (n.read) return;
          setData((d) => d && { ...d, notices: d.notices.map((x) => (x.id === n.id ? { ...x, read: true } : x)) });
          void api('/notices/read', { method: 'POST', body: { id: n.id } }).catch(() => undefined);
        };
        // Your own sign-in's reset: call it off while it waits, or confirm it on your new device (Gate routes M1).
        const mine = n.person?.id === me.id && (n.kind === 'reset_asked' || n.kind === 'signin_reset');
        // What your kid did alone, while the notice is new (slices 4.6a and 4.6b): take it back (put a removed wish back,
        // undo a change, bring a declined suggestion back), or leave it ("Fine" marks it seen).
        const acted = n.kind === 'kid_did' && n.person && !n.read ? kidAction(n, n.person) : null;
        const lead = <span className="row-lead">{n.celebration ? <Icon name="calendar" className="icon icon-md" />
          : n.person ? <Avatar id={n.person.id} name={n.person.name} /> : <Icon name="bell" className="icon icon-md" />}</span>;
        const text = <span className="row-main"><span className="row-title wrap">{said.text}</span><span className="row-sub">{day(n.on)}</span></span>;
        if (mine) {
          return (
            <li key={n.id} className="row" data-row={n.id}>
              {lead}{text}
              <span className="row-trail">
                <button type="button" className="btn btn-sm" onClick={() => void (follow(), n.kind === 'reset_asked'
                  ? api(`/people/${me.id}/passkeys/reset`, { method: 'DELETE' })
                  : api('/me/reset/confirm', { method: 'POST' })).catch(() => undefined).then(load)}>
                  {t(n.kind === 'reset_asked' ? 'notice.callOff' : 'notice.wasMe')}
                </button>
              </span>
            </li>
          );
        }
        if (acted) {
          // seen once it is done: a refusal (a full list, a change undone already) leaves the notice new, and the kid's
          // page still shows it
          const act = async () => {
            if (!guard.start()) return;
            try {
              toast({ text: await acted.run() });
              follow();
            } catch (e) { toast({ text: message(e) }); }
            await load();
            focusNext.current = around(n.id);
            guard.end();
          };
          return (
            <li key={n.id} className="row" data-row={n.id}>
              {lead}{text}
              <span className="row-trail">
                <button type="button" className="btn btn-sm" aria-label={acted.label} disabled={busy} onClick={() => void act()}>{acted.text}</button>
                {/* Seen, here at once (`follow`): nothing to load again, which could answer before the mark is in and bring
                    the row back as new (4.6a review, finding 4). */}
                <button type="button" className="btn btn-sm btn-plain" aria-label={acted.fine} disabled={busy} onClick={() => { focusNext.current = around(n.id); follow(); }}>{t('notice.fine')}</button>
              </span>
            </li>
          );
        }
        const chev = <Icon name="chevronRight" className="icon row-chev" />;
        // an answer to the reader's question and a guest's ask for a new link are under "More for givers" on the
        // person's page, shut on a phone: it opens for them (4.9 review, finding 2)
        const opens = (n.kind === 'answered' || n.kind === 'answer_posted' || n.kind === 'link_asked') && n.person ? morePart(n.person.id) : null;
        return (
          <li key={n.id} data-row={n.id}>
            {said.to === ACCOUNT ? <button type="button" className="row row-link" onClick={() => { follow(); openAccount(); }}>{lead}{text}{chev}</button>
              : <Link to={said.to} className="row row-link" onFollow={() => { if (opens) openOnArrival(opens); follow(); }}>{lead}{text}{chev}</Link>}
          </li>
        );
      })}
    </Group>
  );
}

const server: PushServer = {
  put: (subscription, sync) => api('/push/subscription', { method: 'PUT', body: sync ? { ...subscription, sync: true } : subscription }),
  drop: (endpoint) => api('/push/unsubscribe', { method: 'POST', body: { endpoint } }),
};

let pushKey: string | null | undefined;
/** Sends this device's subscription again, if it has one: the server keeps it with the session it came in. */
export async function keepSubscription(me: string): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    pushKey ??= (await api<PushInfo>('/push')).publicKey;
    await syncSubscription(reg.pushManager, pushKey, server, me, browserOwner);
  } catch { /* the next start or showing tries again */ }
}

/** Keeps it at the app's start and whenever it is shown (PR #12 review, M2, L7). */
export function useKeepSubscription(me: string | null): void {
  // the push's words follow this person's language when this browser's pushes are theirs (ADR 0015, slice 2.7)
  useEffect(() => { setPushReader(me !== null && browserOwner.get() === me); }, [me]);
  useEffect(() => {
    if (!me) return;
    const shown = () => { if (document.visibilityState === 'visible') void keepSubscription(me); };
    void keepSubscription(me);
    document.addEventListener('visibilitychange', shown);
    return () => document.removeEventListener('visibilitychange', shown);
  }, [me]);
}

/** This device's push subscription, if the browser has one for Keepsake. */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Ends this device's subscription here and at the server (sign-out does this too). */
export async function unsubscribeThisDevice(): Promise<void> {
  setPushReader(false);
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
  browserOwner.set(null);
}

/** "Notifications on this device": a push says only "Something new in Keepsake", never what or who. */
export function PushSwitch() {
  useLocale();
  const { me } = useHousehold();
  const [info, setInfo] = useState<PushInfo | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  useEffect(() => {
    api<PushInfo>('/push').then(setInfo, () => setInfo(null));
    void currentSubscription().then((s) => setOn(Boolean(s) && browserOwner.get() === me.id), () => setOn(false));
  }, [me.id]);
  if (!info) return null;
  const set = async (want: boolean) => {
    setError(null);
    try {
      if (!want) { await unsubscribeThisDevice(); setOn(false); return; }
      if (await Notification.requestPermission() !== 'granted') { setError(t('account.notifyBlocked')); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await freshSubscription(reg.pushManager, b64uToBytes(info.publicKey!), server);
      await server.put(sub.toJSON());
      browserOwner.set(me.id);
      // their pushes now: the service worker learns the words in their language
      setPushReader(true);
      setOn(true);
    } catch (e) { setError(message(e)); }
  };
  const phone = typeof navigator !== 'undefined' && /iPhone|Android.+Mobile/.test(navigator.userAgent);
  return (
    <Group title={t('account.notifications')} footer={info.available
      ? undefined
      : t('account.notifyOff')}>
      {info.available && supported && <Switch row label={t(phone ? 'account.notifyPhone' : 'account.notifyDevice')} checked={on} onChange={(v) => void set(v)}
        hint={t('account.notifyHint', { time: batchDaily() })} />}
      {info.available && !supported && <li className="row"><span className="row-sub wrap">{t('account.notifyUnsupported')}</span></li>}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

const REMIND = [null, 1, 3, 7, 14, 30] as const;
/**
 * "Remind me" before someone's celebrations: only you see it. Saved, a toast says so, and a line says when the next
 * reminder comes and for which celebration (slice 1.6), with that celebration to put in your own calendar, the second
 * reminder. The footer says how it comes: a notification where this Keepsake sends them, and a note on My wishes.
 */
export function RemindMe({ personId, name, days, celebrations, onChanged }: { personId: string; name: string; days: number | null; celebrations: Celebration[]; onChanged: () => void }) {
  useLocale();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Reminder | null>(null);
  const [push, setPush] = useState(false);
  useEffect(() => { api<PushInfo>('/push').then((i) => setPush(i.available)).catch(() => setPush(false)); }, []);
  const set = async (v: string) => {
    setError(null);
    try {
      const r = await api<Reminder>(`/people/${personId}/reminder`, { method: 'PUT', body: { days: v ? Number(v) : null } });
      setSaved(r.days === null ? null : r);
      toast({ text: t(r.days === null ? 'remind.stopped' : 'remind.saved') });
      onChanged();
    } catch (e) { setError(message(e)); }
  };
  const next = saved?.next ?? null;
  // the celebration the next reminder is for, as its page offers it: the next time it comes, the same day in the link to
  // Google and in the calendar file (a year on from its reminder when this year's is already told, review)
  const c = next ? celebrations.find((x) => x.id === next.celebration.id) : undefined;
  return (
    <Group title={t('remind.title')} footer={t(push ? 'remind.footPush' : 'remind.foot', { name, time: batchDaily() })}>
      <li className="row">
        <label className="row-main row-label wrap" htmlFor={id}>{t('remind.label', { name })}</label>
        <select className="select input-short" id={id} value={days ?? ''} onChange={(e) => void set(e.target.value)}>
          {REMIND.map((d) => <option key={String(d)} value={d ?? ''}>{d === null ? t('remind.off') : t('remind.days', { n: d })}</option>)}
        </select>
      </li>
      {saved && (
        <li className="row">
          <span className="row-main">
            <span className="row-sub wrap">{!next ? t('remind.none', { name })
              : batchOverdue(next.on, next.at) ? t('remind.nextSoon', { celebration: next.celebration.name, date: longDay(next.date) })
                : t('remind.next', { when: batchAt(next.on, next.at), celebration: next.celebration.name, date: longDay(next.date) })}</span>
            {c && <span className="row-actions"><AddToCalendar label={t('remind.toCalendar')} className="btn btn-sm" event={{ name: c.name, date: c.nextDate, time: c.time, timeZone: c.timeZone, place: c.place, url: `${location.origin}/celebrations/${c.id}` }} file={`/api/celebrations/${c.id}/event.ics`} /></span>}
          </span>
        </li>
      )}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

/**
 * A received gift's thank-you: written once, it goes to everyone who gave it (named or not); you never learn who. It may
 * carry one photo or drawing (slice 5.7), chosen with the words (a kid only when a parent lets them add photos,
 * `ownPhotos`); after them a grown-up who may write it adds, changes or takes it off, never a kid: their parents were told
 * of the thank-you once, with what it carried (5.7 review).
 */
export function ThankYou({ thanks, onChanged }: { thanks: Thanks; onChanged: () => void }) {
  const { me } = useHousehold();
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const file = useRef<HTMLInputElement>(null);
  const url = `/wishes/${thanks.wish.id}/thanks`;
  const canOwn = me.ownPhotos;
  const canChange = canOwn && me.role !== 'kid';
  /** A photo or drawing from this device, drawn anew small (picture.tsx), then `then` with it. */
  const choose = (f: File, then: (image: string) => Promise<void> | void) => {
    if (!guard.start()) return; setError(null);
    ownPicture(f).then((p) => then(p.image)).catch((e: unknown) => setError(message(e))).finally(() => guard.end());
  };
  const picker = (then: (image: string) => Promise<void> | void) => (
    <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f, then); }} />
  );
  if (thanks.sent) {
    const said = { text: thanks.sent.text, date: day(thanks.sent.on) };
    const picture = thanks.sent.picture;
    const put = async (img: string) => { await api(`${url}/picture`, { method: 'PUT', body: { image: img } }); onChanged(); };
    const drop = async () => { setError(null); try { await api(`${url}/picture`, { method: 'DELETE' }); onChanged(); } catch (e) { setError(message(e)); } };
    return (
      <>
        <p className="row-note">{thanks.sent.by ? t('thanks.saidBy', { ...said, name: thanks.sent.by.name }) : t('thanks.said', said)}</p>
        <ThanksPicture wishId={thanks.wish.id} picture={picture} onDrop={canChange ? () => void drop() : undefined} />
        {canChange && (
          <span className="ks-wish-actions">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => file.current?.click()}>{rich(picture ? 'thanks.pictureAnother' : 'thanks.pictureAdd', { wish: thanks.wish.name }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button>
            {picker(put)}
          </span>
        )}
        {error && <span className="row-error" role="alert">{error}</span>}
      </>
    );
  }
  if (!open) return <span className="ks-wish-actions"><button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>{rich('thanks.say', { wish: thanks.wish.name }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button></span>;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    try { await api(url, { method: 'PUT', body: { text: text.trim(), ...(image ? { image } : {}) } }); onChanged(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form className="ks-stack" onSubmit={send} style={{ marginTop: 10 }}>
      <label className="field-label" htmlFor={id}>{t('thanks.label')}</label>
      <textarea className="textarea" id={id} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-hint`} />
      <p className="hint" id={`${id}-hint`}>{t('thanks.hint')}</p>
      {image && <OpeningPicture image={image} onDrop={() => setImage(null)} dropLabel={t('picture.takeOff')} />}
      {canOwn && <div className="btn-row"><button type="button" className="btn btn-sm" disabled={busy} onClick={() => file.current?.click()}>{t(image ? 'thanks.pictureAnotherPlain' : 'thanks.pictureAddPlain')}</button>{picker(setImage)}</div>}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="btn-row"><button type="submit" className="btn btn-primary" disabled={busy || !text.trim()} aria-busy={busy}>{t('thanks.send')}</button></div>
    </form>
  );
}
