// A person's page as a giver sees it (spec §4): their sizes and likes (dated), celebration chips, their list; the
// keeper (the person, a kid's parent) changes it, anyone else suggests. A giver claims and chips in on each wish
// (gift.tsx); the server sends the gifts to givers only. Givers also see the person's answers (and ask anonymously)
// and the ideas others keep for them; the person's keepers see the links that share the list outside the family. An
// admin removes someone here, on their own page, reads and changes their circles (slice 4.2) and a kid's parents, and
// reads "What {name} sees" (slice 4.4); a grown-up the server sends it to reads where parcels for them go. A kid notes
// what they make or buy for someone, read by their parents and never by that person (slice 4.6c, making.tsx). Names
// (slice 4.7, names.tsx): the name someone goes by, and what the reader (or a kid they decide for) calls them; running
// copy says the reader's word for them or their first name, the header their whole name. Their birthday asking to be one
// with the reader's (or the reader's kid's) is first on the page, with Yes and Not this time (slice 4.8). One's own page
// is "About you" (pages/You.tsx, slice 4.8): sizes, likes, birthday and name, the own list being on Wishes. In order
// (slice 4.9): the list, sizes and likes, "More for givers" (asking, ideas, Remind me, links, parcels; shut on a phone)
// and "Manage {name}" (parents, birthday, photos, sign-in, circles, removing them); a kid opens a wish to read it. On a
// desktop: the list on the left, the rest beside it. The back button says "Family" on a phone too.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useAdding, usePlus } from '../adding';
import { api, message, type Celebration, type Person as PersonInfo, type PersonPage, type Wish } from '../api';
import { BirthdayForm } from '../birthday';
import { KidSignIn } from '../child';
import { comingLine, Large, nameFor, type Tone } from '../blocks';
import { birthdayText, eitherOf } from '../format';
import { decidersOf, keptOrKid, useHousehold, useMyDay } from '../household';
import { Icon } from '../icons';
import { useRows } from '../motion';
import { familySeen, nextOf, toneOf } from './Family';
import { rise } from '../fold';
import { useGo } from '../router';
import { AddRow, Chips, Group, morePart, Notice, PageHead, Part, Sheet, Switch, TopLine, useArrivedOpen, useBusy, useConfirm, usePageTitle, Balls } from '../ui';
import { Loading } from '../logo';
import { knownWishes, WishDetail, WishRow } from '../wish';
import { SaidNoGroup } from '../said-no';
import { WishPictureLarge } from '../picture';
import { WishForm } from '../wish-form';
import { AskSheet, IdeasGroup, knownQuestions, QuestionsGroup } from '../questions';
import { RemindMe } from '../notify';
import { ShareLinks } from '../links';
import { toast } from '../toast';
import { rich, t } from '../i18n';
import { SavingSelect } from '../account';
import { languageOptions } from '../language-pick';
import { ParcelGroup, PersonCircles, WhatTheySee } from '../circles';
import { ParentsGroup } from '../parents';
import { KeepersGroup, SamePerson } from '../kept';
import { MakingFor, MakingGroup } from '../making';
import { isOffList, offersOffList, OffListGroup } from '../off-list';
import { NamesGroup } from '../names';
import { ProfileForm, ProfileGroup } from '../profile';
import { RemovedGroup } from '../removed';
import { otherDay, SameDayCard } from '../same-day';
import { You } from './You';

/** Someone's page; one's own is "About you" (App.tsx moves /family/{own id} to /you, slice 4.8). */
export function Person({ id }: { id: string }) {
  const { me } = useHousehold();
  return id === me.id ? <You /> : <Someone id={id} />;
}

function Someone({ id }: { id: string }) {
  const { me, reload, household, person, who, called } = useHousehold();
  const ask = useConfirm();
  const go = useGo();
  const [chip, setChip] = useState('all');
  const [page, setPage] = useRows<PersonPage>();
  const [all, setAll] = useState<Celebration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ wish?: Wish; for?: string | null } | { detail: Wish } | { picture: Wish } | 'profile' | 'birthday' | null>(null);
  // a kid's note begun from a wish's detail (slice 4.9): its words, and a count that tells each press from the last
  const [making, setMaking] = useState<{ text: string; n: number } | null>(null);
  // "More for givers" opens on a phone when something in it waits for the reader (4.9 review, finding 2): a notice of an
  // answer to their question, or of a guest asking for a new link, led here; or one of their links was asked for again
  const arrived = useArrivedOpen(morePart(id));
  const [linkAsked, setLinkAsked] = useState(false);
  // what runs once the sheet has gone: the note's box takes the focus only then, as the sheet gives it back first
  const afterSheet = useRef<(() => void) | null>(null);
  const [asking, setAsking] = useState(false);
  const { added } = useAdding();
  const h1 = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const loaded = page !== null;
  useLayoutEffect(() => { if (loaded) rise(body.current); }, [loaded]);
  usePageTitle(page?.person.name ?? t('tab.family'), h1);
  const { zone, newest } = useMyDay();
  const load = useCallback(async () => {
    const last = newest();
    try {
      const [p, c] = await Promise.all([
        api<PersonPage>(`/people/${id}`),
        api<{ upcoming: Celebration[]; past: Celebration[] }>('/celebrations'),
      ]);
      if (!last()) return;
      setAll(c.upcoming);
      setPage(p);
      setError(null);
    } catch (e) { if (last()) setError(message(e)); }
  }, [id, setPage, newest]);
  useEffect(() => { void load(); }, [load, added, zone]);
  // a chip whose list has no wish left is no longer offered: the page goes back to All and stays there, and the plus
  // and the add row then agree on the list a new wish goes on
  useEffect(() => { if (page && chosenChip(page, chip) !== chip) setChip('all'); }, [page, chip]);
  const plusFor = () => { const c = page ? chosenChip(page, chip) : 'all'; setSheet({ for: c === 'all' || c === 'any' ? null : c }); };
  usePlus(page ? t(page.keeps ? 'plus.wishFor' : 'plus.suggestFor', { name: called(page.person) }) : null, plusFor,
    page?.keeps ? t('plus.wish') : t('plus.suggest'));

  const back = { to: '/family', label: t('tab.family') };
  if (error && !page) return <><TopLine back={back} labelled /><div className="ks-plain"><PageHead title={t('tab.family')} /><Notice kind="error">{error}</Notice></div></>;
  // Opened from the family's page, who they are is known already: their header is there while the list still loads.
  const early = familySeen(me.id);
  const known = person(id);
  if (!page && early?.upcoming && known) {
    // their next day only: how many wishes the page lists comes with it (the Family tab counts what is free, slice 5.2)
    const next = nextOf(id, early.upcoming);
    const line = next ? comingLine(next, id) : '';
    return <><TopLine back={back} labelled /><Hero h1={h1} name={known.name} tone={toneOf(id, me.id, household.people, early.upcoming)} line={line} /><div className="ks-body"><Loading /></div></>;
  }
  if (!page) return <><TopLine back={back} labelled /><div className="ks-plain"><Loading /></div></>;
  const p = page.person;
  // the word for them in a sentence (slice 4.7): what the reader calls them, else their first name; the header keeps
  // their whole name, and so do Remove and Sign out (review of 4.7, 4): a reader may call two people "Granny", and a
  // nickname may be someone else's first name, so what cannot be undone names them whole
  const name = called(p);
  // The chips filter here, from the whole list (slice 1.8): a celebration's chip only where a wish is for it, "Any time"
  // only where one is for any time, and the row only once it chooses between two or more of them.
  // what waits for the reader's yes is first on the page, on its own (slice 5.2): not also on the list below
  const asked = knownWishes(page.toApprove ?? []);
  const askedIds = new Set(asked.map((w) => w.id));
  const listed = knownWishes(page.wishes).filter((w) => !askedIds.has(w.id));
  const lists = page.celebrations.filter((c) => listed.some((w) => w.celebrationId === c.id));
  const anyTime = listed.filter((w) => w.celebrationId === null).length;
  const chosen = chosenChip(page, chip);
  const current = lists.find((c) => c.id === chosen);
  const chips = [{ id: 'all', label: t('person.chipAll') }, ...lists.map((c) => ({ id: c.id, label: nameFor(c, me.id) })), ...(anyTime ? [{ id: 'any', label: t('person.anyTime') }] : [])];
  const pr = page.profile;
  // a kid's questions reach their parents, who answer them (slice 1.3); a parent reading the page is one of them
  // to a reader who is no admin, a kid with no parent they see names nobody (`unnamed`, slice 4.2): their parents may
  // be in a circle the reader is not in, so the page says nothing of who keeps the list, and Ask is still offered
  // so do a kept grown-up's (slice 4.5): their keepers answer, never the person, who has no account
  const deciders = keptOrKid(p) ? decidersOf(p, household.people, me) : undefined;
  const kidAnswers = deciders?.who;
  // nobody can answer for a kid nobody looks after (no admin, or only kids chosen as parents): no Ask is offered then
  const canAsk = Boolean(page.questions) && !page.keeps && (kidAnswers !== 'anyone' || Boolean(deciders?.unnamed));
  // a keeper cannot ask, so an empty Questions group would offer them nothing (slice 1.8): it shows once there is one
  const showQuestions = page.questions && (canAsk || knownQuestions(page.questions).length > 0);
  const suggest = () => setSheet({ for: current?.id ?? null });
  const addLabel = listed.length === 0 ? t(page.keeps ? 'person.addOne' : 'person.suggestOne', { name }) : t(page.keeps ? 'plus.wishFor' : 'plus.suggestFor', { name });
  const canRemove = p.canRemove;
  const youAnswer = deciders && page.keeps ? deciders.ids.filter((x) => x !== me.id).map((x) => who(x).name) : undefined;

  const signOutKid = async () => {
    if (!(await ask({ title: t('person.signOutTitle', { name: p.name }), body: t('person.signOutBody'), confirm: t('person.signOutYes'), dismiss: t('person.signOutNo') }))) return;
    api(`/people/${p.id}/sessions/end`, { method: 'POST' }).catch((e) => setError(message(e)));
  };
  const remove = async () => {
    if (!(await ask({ title: t('person.removeTitle', { name: p.name }), body: t('person.removeBody', { name: p.name }), confirm: t('person.removeYes', { name: p.name }), dismiss: t('person.removeNo'), destructive: true }))) return;
    try { await api(`/people/${p.id}`, { method: 'DELETE' }); await reload(); go('/family'); } catch (e) { setError(message(e)); }
  };

  // what I am getting comes first, then what nobody has yet
  const mineFirst = (w: Wish) => (w.gift?.claims.some((c) => c.mine && c.state !== 'given') ? 0 : 1);
  const shown = chosen === 'all' ? listed : listed.filter((w) => w.celebrationId === null || (chosen !== 'any' && w.celebrationId === chosen));
  const wishes = [...shown].sort((a, b) => mineFirst(a) - mineFirst(b));
  const next = nextOf(p.id, all);
  // "2 for Christmas · 1 any time": under a chip, the any-time wishes it shows are counted apart. A count of none is left
  // out, as the list right below says "No wishes yet." (slice 1.8: nothing twice)
  const count = current ? (anyTime ? t('person.countForAnyTime', { n: shown.length - anyTime, list: current.name, any: anyTime }) : t('person.countFor', { n: shown.length, list: current.name }))
    : chosen === 'any' ? t('person.countAnyTime', { n: anyTime }) : listed.length ? countText(listed.length) : null;
  const line = [next ? comingLine(next, p.id) : null, count].filter(Boolean).join('. ');
  // their birthday asking to be one with the reader's, or with a kid's the reader answers for (slice 4.8, Family tab
  // "What moves" row 4): the same ask as on Wishes and on the birthday's page, first here as it is a pill on their block.
  // Seen from their birthday, the other is the reader's side (`mine`), and `id` is their birthday itself.
  const own = all.find((c) => c.birthdays.some((b) => b.personId === p.id));
  const asks = own ? own.sameDay.filter((s) => s.id === own.id && s.ask === 'received' && !s.both) : [];

  // The page's order (slice 4.9, Family review "Person page"): the header with their next day; what waits for the
  // reader first; the line on who sees what, their wishes with the chips; sizes and likes and names; "More for givers"
  // (shut on a phone); "Manage {name}" for whoever keeps them and the admins, removing them last under its own heading.
  // On a desktop the list is on the left and the rest beside it. A group that would be empty and offers the reader
  // nothing to do is not drawn, and a part with no group in it is not either.
  const admin = me.role === 'admin';
  const manages = page.keeps || admin;
  // a kid's parents are read by everyone who sees the kid (slice 1.8) and changed by admins (4.4): among what is
  // managed for those who manage the kid, on their own beside sizes and likes for everyone else; a kept grown-up's
  // keepers the same (4.5)
  const parents = p.role === 'kid' && !deciders?.unnamed ? <ParentsGroup key="parents" kid={p} onChanged={load} /> : null;
  const keepers = p.role !== 'kid' && p.kept ? <KeepersGroup key="keepers" person={p} onChanged={load} /> : null;
  const share = me.role !== 'kid' && (p.role !== 'kid' || page.keeps);
  const signsOut = page.keeps && p.role === 'kid' && p.signsIn;
  const manage = [
    manages && parents, manages && keepers,
    p.setsBirthday && (
      <Group key="birthday" title={t('person.birthday')}>
        <li className="row">
          <span className="row-main"><span className="row-label">{p.birthday ? birthdayText(p.birthday) : t('person.noBirthday')}</span></span>
          <span className="row-trail"><button type="button" className="btn btn-sm" onClick={() => setSheet('birthday')}>{t(p.birthday ? 'person.changeBirthday' : 'person.addBirthday', { name })}</button></span>
        </li>
      </Group>
    ),
    p.letsPhotos && <KidPhotos key="photos" kid={p} onChanged={load} />,
    page.keeps && p.role === 'kid' && <KidLanguage key="language" kid={p} onChanged={load} />,
    page.keeps && p.canInvite && <KidSignIn key="signin" kid={p} onChanged={load} />,
    signsOut && <div key="signout" className="ks-buttons"><button type="button" className="btn btn-block" onClick={() => void signOutKid()}>{t('person.signOut', { name: p.name })}</button></div>,
    admin && household.circles && <PersonCircles key="circles" person={p} />,
    admin && <WhatTheySee key="sees" person={p} />,
    canRemove && (
      <Group key="remove" title={t('person.removeHead')} footer={t('person.removeFoot', { name: p.name })}>
        <li className="row ks-remove-row">
          <button type="button" className="btn btn-destructive btn-block" onClick={() => void remove()}>{rich('person.remove', { name: p.name }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button>
        </li>
      </Group>
    ),
  ].filter(Boolean);
  const sheetTitle = sheet === 'birthday' ? t('person.birthdayOf', { name }) : sheet === 'profile' ? t('profile.title')
    : sheet && 'detail' in sheet ? sheet.detail.name : sheet && 'picture' in sheet ? sheet.picture.name
      : sheet?.wish ? t('wishes.change') : page.keeps ? t('person.aWishFor', { name }) : t('plus.suggestFor', { name });
  // a kid's list as whoever keeps them reads it (slice 5.7): pictures as tall as the rows, each opening large, and
  // "Show {name} their list", full screen, to hand the phone to the kid
  const forKid = page.keeps && p.role === 'kid';

  return (
    <>
      <TopLine back={back} labelled />
      <Hero h1={h1} name={p.name} tone={toneOf(p.id, me.id, household.people, all)} line={line} />
      <div className="ks-body" ref={body}>
      {error && <Notice kind="error">{error}</Notice>}
      {asks.map((s) => <SameDayCard key={s.mine} s={s} onChanged={load} go={(to) => go(`/celebrations/${to}`)} other={otherDay(s, own!.id, me.id, (x) => all.find((c) => c.id === x)?.name)} />)}
      {/* "the same person?" (slice 4.5): for a kept person's keepers and the admins, above everything else on the page */}
      {p.kept && (page.samePerson || admin) && <SamePerson person={p} asked={page.samePerson ?? []} onChanged={load} />}
      {/* their wishes and suggestions waiting for the reader's yes, first and whatever the chip (slice 5.2): "3 waiting"
          on their Family block leads to the three, each with Approve and Decline */}
      {asked.length > 0 && (
        <Group title={t('wishes.toApprove')} footer={t('person.toApproveFoot', { name })}>
          {asked.map((w) => <WishRow key={w.id} wish={w} celebrations={all} onChanged={load} onEdit={(x) => setSheet({ wish: x })} />)}
        </Group>
      )}
      <div className="ks-two">
        <div>
          {/* who sees what is getting given, said before the list (slice 1.8): to givers and to a kid */}
          <p className="ks-privacy"><Icon name="shield" />{t('person.privacy', { name })}</p>
          {forKid && listed.length > 0 && <div className="ks-buttons ks-show-open"><button type="button" className="btn btn-block" onClick={() => go(`/show/${p.id}`)}>{t('show.open', { name })}</button></div>}
          {chips.length > 2 && <Chips label={t('person.chipsLabel', { name })} value={chosen} options={chips} onChange={setChip} />}
          <Group label={current ? t('person.listFor', { name, list: current.name }) : chosen === 'any' ? t('person.listAnyTime', { name }) : t('person.list', { name })}>
            {listed.length === 0 && <li className="row"><span className="row-sub">{t('person.noWishes')}</span></li>}
            {/* a kid gives nothing here and sees no gifts (spec §8): each of their rows opens the wish to read (slice 4.9) */}
            {wishes.map((w) => <WishRow key={w.id} wish={w} celebrations={all} onChanged={load} onEdit={(x) => setSheet({ wish: x })} onOpen={me.role === 'kid' ? (x) => setSheet({ detail: x }) : undefined} onPicture={forKid ? (x) => setSheet({ picture: x }) : undefined} showFor={chosen === 'all' || (chosen !== 'any' && w.celebrationId === null)} />)}
            <AddRow label={addLabel} onClick={suggest} />
          </Group>
          {/* "I'm bringing something else" (slice 5.5): what grown-ups bring them off the list, never shown to them or a kid */}
          {offersOffList(me, page) && <OffListGroup personId={p.id} name={name} wishes={page.wishes.filter(isOffList)} celebrations={page.celebrations} all={all} onChanged={load} />}
          {/* a kid's "I'm making or buying something" (slice 4.6c): their own for this person, and the box to write one */}
          {me.role === 'kid' && <MakingFor start={making ?? undefined} personId={p.id} name={name} notes={page.making ?? []} onChanged={load} />}
          {page.removed && page.removed.length > 0 && <RemovedGroup kid={name} self={false} removed={page.removed} onChanged={load} />}
          {page.saidNo && page.saidNo.length > 0 && <SaidNoGroup wishes={page.saidNo} onChanged={load} />}
          {/* a kid's notes for others, on the kid's page, for whoever keeps them (one's own are on "About you") */}
          {me.role !== 'kid' && page.making && page.making.length > 0 && <MakingGroup kid={name} self={false} notes={page.making} onChanged={load} />}
        </div>
        <div>
          <ProfileGroup profile={pr} keeps={page.keeps} onChange={() => setSheet('profile')} />
          {/* the name they go by, what the reader calls them, and what a kid the reader decides for calls them (slice 4.7) */}
          <NamesGroup page={page} onChanged={load} />
          {!manages && parents}
          {!manages && keepers}
          <Part title={t('person.more')} fold opens={arrived || linkAsked} className="ks-more">
            {showQuestions && page.questions && <QuestionsGroup name={name} kid={kidAnswers} youAnswer={youAnswer} questions={page.questions} onAsk={canAsk ? () => setAsking(true) : undefined} onChanged={load} />}
            {page.ideas && <IdeasGroup personId={p.id} name={name} ideas={page.ideas} onChanged={load} />}
            <RemindMe personId={p.id} name={name} days={page.reminder} celebrations={page.celebrations} onChanged={load} />
            {/* another grown-up shares someone's wishes (a kid's: a parent, who keeps the kid's list); never the person */}
            {share && <ShareLinks personId={p.id} name={name} usual={page.shareUntil} onAsked={setLinkAsked} />}
            <ParcelGroup person={p} />
          </Part>
          {manage.length > 0 && <Part title={t('person.manage', { name })} className="ks-manage">{manage}</Part>}
        </div>
      </div>

      </div>
      {canAsk && <AskSheet name={name} kid={kidAnswers} canSign url={`/people/${p.id}/questions`} open={asking} onClose={() => setAsking(false)} onSent={() => void load()} />}
      <Sheet full={typeof sheet === 'object' && sheet !== null && !('detail' in sheet) && !('picture' in sheet)} title={sheetTitle} open={sheet !== null} onClose={() => setSheet(null)} onGone={() => { afterSheet.current?.(); afterSheet.current = null; }}>
        {sheet === 'profile' && <ProfileForm personId={p.id} profile={pr} onDone={() => { setSheet(null); void load(); }} />}
        {sheet === 'birthday' && <BirthdayForm person={p} onDone={() => { setSheet(null); void load(); }} />}
        {sheet && typeof sheet === 'object' && 'detail' in sheet && <WishDetail wish={sheet.detail} celebrations={all} name={name} onMaking={() => { const text = sheet.detail.name; afterSheet.current = () => setMaking((m) => ({ text, n: (m?.n ?? 0) + 1 })); setSheet(null); }} />}
        {sheet && typeof sheet === 'object' && 'picture' in sheet && <WishPictureLarge wish={sheet.picture} className="is-tall" />}
        {sheet && typeof sheet === 'object' && !('detail' in sheet) && !('picture' in sheet) && <WishForm personId={p.id} wish={sheet.wish} celebrations={all} initialFor={sheet.for} used={listed.map((w) => w.celebrationId).filter((x): x is string => x !== null)} onDone={() => { setSheet(null); void load(); }} />}
      </Sheet>
    </>
  );
}

/**
 * A kid's language, set by whoever keeps the kid (slice 2.5, ADR 0015: a parent sets a kept child's language), saved as
 * soon as it is chosen; the kid reads Keepsake in it on every device they sign in on.
 */
function KidLanguage({ kid, onChanged }: { kid: PersonInfo; onChanged: () => void }) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  // never throws: a failed save says why under the box, and the box goes back to what is saved
  const save = async (v: string) => {
    setError(null);
    try {
      await api(`/people/${kid.id}/settings`, { method: 'PATCH', body: { language: v || null } });
      toast({ text: t('toast.kidLanguageSaved', { name: kid.name }) });
      onChanged();
    } catch (e) { setError(message(e)); }
  };
  return (
    <Group title={t('person.kidLanguage')} footer={t('person.kidLanguageFoot', { name: kid.name })}>
      <li className="row ks-kid-language">
        <label className="sr-only" htmlFor={id}>{t('person.kidLanguage')}</label>
        <SavingSelect id={id} value={kid.language ?? ''} describedBy={error ? `${id}-e` : undefined} save={save}>
          <option value="">{t('person.kidLanguageUnset')}</option>
          {languageOptions()}
        </SavingSelect>
      </li>
      {error && <li className="row"><span className="row-error" id={`${id}-e`} role="alert">{error}</span></li>}
    </Group>
  );
}

/**
 * Whether a kid adds photos of their own: their parents decide. The shop's pictures come either way. Only a kid's
 * keepers see it; each wish still waits for one of them, so the line names the others beside "you" (slice 1.3).
 */
function KidPhotos({ kid, onChanged }: { kid: PersonPage['person']; onChanged: () => Promise<unknown> }) {
  const { me, household, who } = useHousehold();
  const others = decidersOf(kid, household.people).ids.filter((x) => x !== me.id).map((x) => who(x).name);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const set = async (allowed: boolean) => {
    if (!guard.start()) return;
    setError(null);
    try { await api(`/people/${kid.id}/own-photos`, { method: 'PUT', body: { allowed } }); await onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Group title={t('photos.title')}>
      <Switch row label={t('photos.kidMay', { kid: kid.name })}
        hint={!kid.ownPhotos ? t('photos.off') : others.length ? t('photos.onOthers', { kid: kid.name, names: eitherOf(others) }) : t('photos.onYou', { kid: kid.name })} checked={kid.ownPhotos} disabled={busy} onChange={(v) => void set(v)} />
      {error && <li className="row"><span className="row-error" role="alert">{error}</span></li>}
    </Group>
  );
}

const countText = (n: number) => t('person.count', { n });

/**
 * The chip the page shows: the one chosen while its list still has a wish in it ("Any time" while an any-time wish is
 * left), otherwise All (slice 1.8). The page, the plus and the add row all read it.
 */
function chosenChip(page: PersonPage, chip: string): string {
  if (chip === 'all') return 'all';
  const asked = new Set((page.toApprove ?? []).map((w) => w.id));
  const listed = knownWishes(page.wishes).filter((w) => !asked.has(w.id));
  if (chip === 'any') return listed.some((w) => w.celebrationId === null) ? 'any' : 'all';
  return page.celebrations.some((c) => c.id === chip) && listed.some((w) => w.celebrationId === chip) ? chip : 'all';
}

/** Their name on their block's colour. The same spot that opened it closes it: the name, or anywhere on the colour. */
function Hero({ h1, name, tone, line }: { h1: React.RefObject<HTMLHeadingElement | null>; name: string; tone: Tone; line: string }) {
  const go = useGo();
  const close = (e: React.MouseEvent) => {
    // choosing its words to copy them is not a press
    if (e.defaultPrevented || String(getSelection() ?? '')) return;
    go('/family');
  };
  return (
    <header className={`ks-hero tone-${tone}${tone === 'soft' ? '' : ' has-orbs'} is-closing`} onClick={close}>
      {tone !== 'soft' && <Balls />}
      <div className="ks-inner">
        <h1 ref={h1} tabIndex={-1}><button type="button" className="ks-hero-name">{rich('person.heroName', { name }, { sr: (c) => <span key="sr" className="sr-only">{c}</span>, big: (c) => <Large key="name" max={88} wide={136}>{c.join('')}</Large> })}</button></h1>
        <p className="ks-block-title">{line}</p>
      </div>
    </header>
  );
}
