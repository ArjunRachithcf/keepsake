// A person's page as a giver sees it (spec §4): their sizes and likes (dated), celebration chips, their list; the
// keeper (the person, a kid's parent) changes it, anyone else suggests. A giver claims and chips in on each wish
// (gift.tsx); the server sends the gifts to givers only. Givers also see the person's answers (and ask anonymously)
// and the ideas others keep for them; the person's keepers see the links that share the list outside the family. An
// admin removes someone here, on their own page, reads and changes their circles (slice 4.2) and a kid's parents, and
// reads "What {name} sees" (slice 4.4); a grown-up the server sends it to reads where parcels for them go. A kid notes
// what they make or buy for someone, read by their parents and never by that person (slice 4.6c, making.tsx). Names
// (slice 4.7, names.tsx): the name someone goes by, and what the reader (or a kid they decide for) calls them; running
// copy says the reader's word for them or their first name, the header their whole name. On a desktop: the list on the
// left, the rest beside it.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useAdding, usePlus } from '../adding';
import { api, message, type Celebration, type Person as PersonInfo, type PersonPage, type Profile, type RemovedWish, type Size, type Wish } from '../api';
import { BirthdayForm } from '../birthday';
import { KidSignIn } from '../child';
import { comingLine, isOwnBirthday, Large, nameFor, type Tone } from '../blocks';
import { ago, eitherOf, listOf, since } from '../format';
import { decidersOf, keptOrKid, parentNames, useHousehold, useMyDay } from '../household';
import { Icon } from '../icons';
import { useRows } from '../motion';
import { familySeen, nextOf, toneOf } from './Family';
import { rise } from '../fold';
import { useGo } from '../router';
import { AddRow, Chips, Field, Group, Notice, PageHead, Sheet, Switch, TopLine, useBusy, useConfirm, usePageTitle, Balls } from '../ui';
import { Loading } from '../logo';
import { knownWishes, WishRow } from '../wish';
import { SaidNoGroup } from '../said-no';
import { WishForm } from '../wish-form';
import { AskSheet, IdeasGroup, knownQuestions, QuestionsGroup } from '../questions';
import { RemindMe } from '../notify';
import { ShareLinks } from '../links';
import { toast } from '../toast';
import { rich, t } from '../i18n';
import { SavingSelect } from '../account';
import { languageOptions } from '../language-pick';
import { ParcelGroup, PersonCircles, WhatTheySee } from '../circles';
import { ParentsSheet } from '../parents';
import { KeepersGroup, SamePerson } from '../kept';
import { MakingFor, MakingGroup } from '../making';
import { NamesGroup } from '../names';

export function Person({ id }: { id: string }) {
  const { me, reload, household, person, who, called } = useHousehold();
  const ask = useConfirm();
  const go = useGo();
  const [chip, setChip] = useState('all');
  const [page, setPage] = useRows<PersonPage>();
  const [all, setAll] = useState<Celebration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ wish?: Wish; for?: string | null } | 'profile' | 'birthday' | null>(null);
  const [asking, setAsking] = useState(false);
  const { added, add } = useAdding();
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
  usePlus(page && id !== me.id ? t(page.keeps ? 'plus.wishFor' : 'plus.suggestFor', { name: called(page.person) }) : null, plusFor,
    page?.keeps ? t('plus.wish') : t('plus.suggest'));

  const back = { to: '/family', label: t('tab.family') };
  if (error && !page) return <><TopLine back={back} /><div className="ks-plain"><PageHead title={t('tab.family')} /><Notice kind="error">{error}</Notice></div></>;
  // Opened from the family's page, who they are is known already: their header is there while the list still loads.
  const early = familySeen(me.id);
  const known = person(id);
  if (!page && early?.upcoming && known) {
    // their next day only: how many wishes the page lists comes with it (the Family tab counts what is free, slice 5.2)
    const next = nextOf(id, early.upcoming);
    const line = next ? comingLine(next, id, id === me.id) : '';
    return <><TopLine back={back} /><Hero h1={h1} name={known.name} tone={toneOf(id, me.id, household.people, early.upcoming)} line={id === me.id ? t('person.heroSelf', { line }) : line} /><div className="ks-body"><Loading /></div></>;
  }
  if (!page) return <><TopLine back={back} /><div className="ks-plain"><Loading /></div></>;
  const p = page.person;
  const self = p.id === me.id;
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
  // on one's own page, one's own birthday is "Your birthday", as on Wishes and Year
  const yours = self && current !== undefined && current.autoName && isOwnBirthday(current, me.id);
  const chips = [{ id: 'all', label: t('person.chipAll') }, ...lists.map((c) => ({ id: c.id, label: nameFor(c, me.id) })), ...(anyTime ? [{ id: 'any', label: t('person.anyTime') }] : [])];
  const pr = page.profile;
  const hasProfile = pr.sizes.length + pr.likes.length + pr.pleaseNo.length > 0;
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
  const count = yours ? (anyTime ? t('person.countForYoursAnyTime', { n: shown.length - anyTime, any: anyTime }) : t('person.countForYours', { n: shown.length }))
    : current ? (anyTime ? t('person.countForAnyTime', { n: shown.length - anyTime, list: current.name, any: anyTime }) : t('person.countFor', { n: shown.length, list: current.name }))
    : chosen === 'any' ? t('person.countAnyTime', { n: anyTime }) : listed.length ? countText(listed.length) : null;
  const line = [next ? comingLine(next, p.id, self) : null, count].filter(Boolean).join('. ');

  return (
    <>
      <TopLine back={back} />
      <Hero h1={h1} name={p.name} tone={toneOf(p.id, me.id, household.people, all)} line={self ? t('person.heroSelf', { line }) : line} />
      <div className="ks-body" ref={body}>
      {error && <Notice kind="error">{error}</Notice>}
      {/* Asking is in the Questions group and sizes and likes have their own, so the one button left here is the birthday's (slice 1.8). */}
      {p.setsBirthday && (
        <div className="ks-quick">
          <button type="button" className="btn" onClick={() => setSheet('birthday')}>{t(p.birthday ? 'person.changeBirthday' : self ? 'person.addYourBirthday' : 'person.addBirthday', { name })}</button>
        </div>
      )}
      {/* "the same person?" (slice 4.5): for a kept person's keepers and the admins, above everything else on the page */}
      {p.kept && (page.samePerson || me.role === 'admin') && <SamePerson person={p} asked={page.samePerson ?? []} onChanged={load} />}
      {/* their wishes and suggestions waiting for the reader's yes, first and whatever the chip (slice 5.2): "3 waiting"
          on their Family block leads to the three, each with Approve and Decline */}
      {asked.length > 0 && (
        <Group title={t('wishes.toApprove')} footer={t('person.toApproveFoot', { name })}>
          {asked.map((w) => <WishRow key={w.id} wish={w} celebrations={all} onChanged={load} onEdit={(x) => setSheet({ wish: x })} />)}
        </Group>
      )}
      <div className="ks-two">
        <div>
          {/* who sees what is getting given, said before the list (slice 1.8): to givers, to a kid, and on one's own page */}
          <p className="ks-privacy"><Icon name="shield" />{self ? t('person.privacySelf') : t('person.privacy', { name })}</p>
          {chips.length > 2 && <Chips label={self ? t('person.chipsLabelSelf') : t('person.chipsLabel', { name })} value={chosen} options={chips} onChange={setChip} />}
          <Group label={self ? (yours ? t('person.listForYours') : current ? t('person.listForSelf', { list: current.name }) : chosen === 'any' ? t('person.listAnyTimeSelf') : t('person.listSelf'))
            : current ? t('person.listFor', { name, list: current.name }) : chosen === 'any' ? t('person.listAnyTime', { name }) : t('person.list', { name })}>
            {listed.length === 0 && <li className="row"><span className="row-sub">{t('person.noWishes')}</span></li>}
            {wishes.map((w) => <WishRow key={w.id} wish={w} celebrations={all} onChanged={load} onEdit={(x) => setSheet({ wish: x })} showFor={chosen === 'all' || (chosen !== 'any' && w.celebrationId === null)} />)}
            {/* on one's own page the row opens the new wish's form here, on the chosen chip's list, as the giver's row does */}
            {self ? <AddRow label={t('person.addOwn')} onClick={() => add(current?.id ?? null)} /> : <AddRow label={addLabel} onClick={suggest} />}
          </Group>
          {/* a kid's "I'm making or buying something" (slice 4.6c): their own for this person, and the box to write one */}
          {me.role === 'kid' && !self && <MakingFor personId={p.id} name={name} notes={page.making ?? []} onChanged={load} />}
          {page.removed && page.removed.length > 0 && <RemovedGroup kid={name} self={self} removed={page.removed} onChanged={load} />}
          {page.saidNo && page.saidNo.length > 0 && <SaidNoGroup wishes={page.saidNo} onChanged={load} />}
          {/* what one noted for others, on one's own page; a kid's, on the kid's page, for whoever keeps them */}
          {(self || me.role !== 'kid') && page.making && page.making.length > 0 && <MakingGroup kid={name} self={self} notes={page.making} onChanged={load} />}
          {showQuestions && page.questions && <QuestionsGroup name={name} kid={kidAnswers} youAnswer={youAnswer} questions={page.questions} onAsk={canAsk ? () => setAsking(true) : undefined} onChanged={load} />}
        </div>
        <div>
          {p.role === 'kid' && !deciders?.unnamed && <ParentsGroup kid={p} onChanged={load} />}
          {p.role !== 'kid' && p.kept && <KeepersGroup person={p} onChanged={load} />}
          {me.role === 'admin' && household.circles && <PersonCircles person={p} />}
          {me.role === 'admin' && !self && <WhatTheySee person={p} />}
          {hasProfile ? (
            <Group title={t('profile.title')} head={page.keeps ? <button type="button" className="btn btn-plain ks-narrow" onClick={() => setSheet('profile')}>{t('person.profileChange')}</button> : undefined}>
              {pr.sizes.map((s) => <li key={`s-${s.label}`} className="row"><span className="row-main"><span className="row-label">{s.label}</span></span><span className="row-value">{s.value}</span></li>)}
              {pr.likes.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.likes')}</span><span className="row-foot">{since(pr.likesUpdatedAt)}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.likes.join(', ')}</span></li>}
              {pr.pleaseNo.length > 0 && <li className="row"><span className="row-main"><span className="row-label">{t('profile.pleaseNo')}</span><span className="row-foot">{since(pr.pleaseNoUpdatedAt)}</span></span><span className="row-value" style={{ whiteSpace: 'normal' }}>{pr.pleaseNo.join(', ')}</span></li>}
              {pr.sizes.length > 0 && pr.sizesUpdatedAt && <li className="row"><span className="row-foot">{t('person.sizesSince', { since: since(pr.sizesUpdatedAt) })}</span></li>}
            </Group>
          ) : page.keeps && (
            <Group title={t('profile.title')}><AddRow label={t('person.profileAdd')} onClick={() => setSheet('profile')} /></Group>
          )}
          {/* the name they go by, what the reader calls them, and what a kid the reader decides for calls them (slice 4.7) */}
          <NamesGroup page={page} onChanged={load} />
          {page.ideas && <IdeasGroup personId={p.id} name={name} ideas={page.ideas} onChanged={load} />}
          {!self && <RemindMe personId={p.id} name={name} days={page.reminder} celebrations={page.celebrations} onChanged={load} />}
          {!self && <ParcelGroup person={p} />}
          {/* Another grown-up shares someone's wishes (a kid's: a parent, who keeps the kid's list); never the person. */}
          {!self && me.role !== 'kid' && (p.role !== 'kid' || page.keeps) ? <ShareLinks personId={p.id} name={name} usual={page.shareUntil} /> : null}
          {p.letsPhotos && <KidPhotos kid={p} onChanged={load} />}
          {page.keeps && !self && p.role === 'kid' && <KidLanguage kid={p} onChanged={load} />}
          {page.keeps && !self && p.canInvite && <KidSignIn kid={p} onChanged={load} />}
          {((page.keeps && !self && p.role === 'kid' && p.signsIn) || canRemove) && (
            <div className="ks-buttons">
              {page.keeps && !self && p.role === 'kid' && p.signsIn && <button type="button" className="btn btn-block" onClick={() => void signOutKid()}>{t('person.signOut', { name: p.name })}</button>}
              {canRemove && <button type="button" className="btn btn-destructive btn-block" onClick={() => void remove()}>{rich('person.remove', { name: p.name }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button>}
            </div>
          )}
        </div>
      </div>

      </div>
      {canAsk && <AskSheet name={name} kid={kidAnswers} url={`/people/${p.id}/questions`} open={asking} onClose={() => setAsking(false)} onSent={() => void load()} />}
      <Sheet full={typeof sheet === 'object'} title={sheet === 'birthday' ? (self ? t('birthday.yours') : t('person.birthdayOf', { name })) : sheet === 'profile' ? t('profile.title') : sheet && typeof sheet === 'object' && sheet.wish ? t('wishes.change') : page.keeps ? t('person.aWishFor', { name }) : t('plus.suggestFor', { name })} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'profile' && <ProfileForm personId={p.id} profile={pr} onDone={() => { setSheet(null); void load(); }} />}
        {sheet === 'birthday' && <BirthdayForm person={p} onDone={() => { setSheet(null); void load(); }} />}
        {sheet && typeof sheet === 'object' && <WishForm personId={p.id} wish={sheet.wish} celebrations={all} initialFor={sheet.for} used={listed.map((w) => w.celebrationId).filter((x): x is string => x !== null)} onDone={() => { setSheet(null); void load(); }} />}
      </Sheet>
    </>
  );
}

/**
 * What a kid removed from their list, for whoever keeps the kid (slice 1.13): each with "Put it back", which returns it
 * to the list as it was, with anything someone was getting for it. The server sends it to those keepers only, and to
 * the person themselves (`self`) once they are no longer a kid.
 */
function RemovedGroup({ kid, self, removed, onChanged }: { kid: string; self: boolean; removed: RemovedWish[]; onChanged: () => Promise<unknown> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const putBack = async (w: RemovedWish) => {
    if (!guard.start()) return;
    setError(null);
    try {
      const back = await api<Wish>(`/wishes/${w.id}/restore`, { method: 'POST' });
      await onChanged();
      // One removed while it waited comes back waiting for the keeper's yes, not yet on the list its givers see.
      const key = back.state === 'awaiting_parent' ? 'removed.backWaitingToast' : self ? 'removed.backToastSelf' : 'removed.backToast';
      toast({ text: t(key, { wish: w.name, name: kid }) });
    } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  return (
    <Group title={t(self ? 'removed.titleSelf' : 'removed.title', { name: kid })} footer={t(self ? 'removed.footSelf' : 'removed.foot', { name: kid })}>
      {removed.map((w) => (
        <li className="row" key={w.id} data-row={w.id}>
          <span className="row-main">
            <span className="row-title">{w.name}</span>
            <span className="row-sub">{w.celebration ? t('removed.subFor', { list: w.celebration.name, when: ago(w.removedOn) }) : t('removed.subAny', { when: ago(w.removedOn) })}</span>
          </span>
          <span className="row-trail">
            <button type="button" className="btn btn-sm" disabled={busy} aria-label={t(self ? 'removed.putBackLabelSelf' : 'removed.putBackLabel', { wish: w.name, name: kid })} onClick={() => void putBack(w)}>{t('removed.putBack')}</button>
          </span>
        </li>
      ))}
      {error && <li className="row"><span className="row-error" role="alert">{error}</span></li>}
    </Group>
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

/**
 * A kid's parents, for everyone who sees the kid's page (slice 1.8): who keeps the kid's list and says yes to what
 * others suggest, or, with none chosen, that the admins do; said as "you" to the reader who keeps the list, and to the
 * kid on their own page about "your list". Admins choose them right here, in a sheet (slice 4.4, Family answer 4), as
 * under the kid's row in Family settings; to everyone else it is read-only.
 */
function ParentsGroup({ kid, onChanged }: { kid: PersonPage['person']; onChanged: () => Promise<unknown> }) {
  const { me, household, who, reload } = useHousehold();
  const [open, setOpen] = useState(false);
  const d = decidersOf(kid, household.people);
  // parents chosen, whether or not any of them is still a grown-up (`who` is `anyone` when none is)
  const chosen = kid.managers.length > 0;
  const admin = me.role === 'admin';
  const change = admin ? <button type="button" className="btn btn-plain" aria-label={t(chosen ? 'parents.changeLabel' : 'parents.chooseLabel', { kid: kid.name })} onClick={() => setOpen(true)}>{t(chosen ? 'parents.change' : 'parents.choose')}</button> : undefined;
  const names = chosen && d.ids.length ? parentNames(d.ids, me.id, household, t('person.you')) : null;
  // on the kid's own page it is said to the kid, about their list; to a reader who keeps it, it says "you"
  const own = kid.id === me.id;
  const keeper = !own && d.ids.includes(me.id);
  const others = d.ids.filter((x) => x !== me.id).map((x) => who(x).name);
  const keepers = { kid: kid.name, others: others.length ? 'some' : 'none', names: listOf(others) };
  // chosen, but none of them a grown-up any more (a role changed since): nobody keeps the list, admins included
  const left = chosen && !d.ids.length;
  const foot = left ? t('parents.footNoneLeft')
    : names ? (own ? t('parents.footOwn', { who: d.who, names }) : keeper ? t('parents.footKeeper', keepers) : t('parents.foot', { kid: kid.name, who: d.who }))
    : own ? t('parents.footNoneOwn', { who: d.who }) : keeper ? t('parents.footNoneKeeper', keepers) : t('parents.footNone', { kid: kid.name, who: d.who });
  return (
    <>
      <Group title={t('parents.title')} head={change} footer={foot}>
        <li className="row"><span className="row-main"><span className="row-label">{names ?? (left ? t('parents.noneLeft') : own ? t('parents.none') : t('parents.noneFor', { kid: kid.name }))}</span></span></li>
      </Group>
      {admin && <ParentsSheet kid={kid} open={open} onClose={() => setOpen(false)} onChanged={() => Promise.all([reload(), onChanged()])} />}
    </>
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

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function ProfileForm({ personId, profile, onDone }: { personId: string; profile: Profile; onDone: () => void }) {
  const id = useId();
  const [sizes, setSizes] = useState(profile.sizes.map((s) => `${s.label}: ${s.value}`).join('\n'));
  const [likes, setLikes] = useState(profile.likes.join('\n'));
  const [pleaseNo, setPleaseNo] = useState(profile.pleaseNo.join('\n'));
  const [error, setError] = useState<string | null>(null);
  const [saving, guard] = useBusy();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed: Size[] = [];
    for (const l of lines(sizes)) {
      const m = /^([^:]{1,40}):\s*(.{1,40})$/.exec(l);
      if (!m) return setError(t('person.sizesBad', { line: l }));
      parsed.push({ label: m[1]!.trim(), value: m[2]!.trim() });
    }
    if (!guard.start()) return;
    try { await api(`/people/${personId}/profile`, { method: 'PUT', body: { sizes: parsed, likes: lines(likes), pleaseNo: lines(pleaseNo) } }); onDone(); toast({ text: t('toast.profileSaved') }); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <Field label={t('person.sizes')} id={`${id}-s`} hint={t('person.sizesHint')}>
        <textarea className="textarea" id={`${id}-s`} rows={4} value={sizes} onChange={(e) => setSizes(e.target.value)} aria-describedby={`${id}-s-hint`} />
      </Field>
      <Field label={t('profile.likes')} id={`${id}-l`} hint={t('person.likesHint')}>
        <textarea className="textarea" id={`${id}-l`} rows={4} value={likes} onChange={(e) => setLikes(e.target.value)} aria-describedby={`${id}-l-hint`} />
      </Field>
      <Field label={t('profile.pleaseNo')} id={`${id}-n`} hint={t('person.pleaseNoHint')}>
        <textarea className="textarea" id={`${id}-n`} rows={3} value={pleaseNo} onChange={(e) => setPleaseNo(e.target.value)} aria-describedby={`${id}-n-hint`} />
      </Field>
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={saving}>{t('person.profileSave')}</button>
    </form>
  );
}
