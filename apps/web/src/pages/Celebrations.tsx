// The year (spec §4): every celebration on its month; a celebration's page with your draw (sealed, then a short reveal),
// the draw's state and the host's part, and everyone's list for it; a new celebration (the host: date, place, for whom,
// and the draw's options). On a desktop the lists are the left column and the draw's state beside them.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, message, type Celebration, type CelebrationPage, type Celebrations as List } from '../api';
import { useAdding, usePlus } from '../adding';
import { rich, t } from '../i18n';
import { Large, celebratedOn, isBirthdayToday, isOwnDay, listsWords, nameFor, tones, turnsText, turnsToday, type Tone } from '../blocks';
import { AddToCalendar, YearInCalendar } from '../calendar';
import { CelebrationForm, festivalInText } from '../celebration-form';
import { DaySection } from '../days';
import { celebrationLine, clockOf, countryName, inDays, longDay, longWeekday, mediumDate, monthName, shortMonth, slotTime, myToday } from '../format';
import { festivalNext } from '@keepsake/contracts';
import { useHousehold, useMyDay } from '../household';
import { Icon } from '../icons';
import { useRows } from '../motion';
import { useGo } from '../router';
import { otherDay, SameDayCards, SplitDay } from '../same-day';
import { AddRow, Group, Link, Notice, Sheet, TopLine, usePageTitle, useConfirm, Balls } from '../ui';
import { Loading } from '../logo';
import { knownWishes } from '../wish';
import { WishForm } from '../wish-form';
import { DrawCard, DrawForm, DrawRest, drawMayStart, useDraw, useManagesDraw } from '../draw';

/** A celebration's draw, in a few words, for its row. */
const drawLine = (c: Celebration) => {
  const d = c.draw;
  if (!d || !c.upcoming) return '';
  if (d.mine === 'ready') return t('year.drawReady');
  if (d.drawn) return t('year.drawOpened', { n: d.opened, total: d.total });
  return t('year.drawToDo');
};

/** The months to show, "2026-12" first: a year from this one, longer when something is planned later. */
export function monthsOf(upcoming: Pick<Celebration, 'nextDate'>[], now = myToday()): string[] {
  const last = upcoming.map((c) => c.nextDate.slice(0, 7)).sort().at(-1) ?? '';
  const out: string[] = [];
  let y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7));
  for (let n = 0; n < 12 || (out.at(-1)! < last && n < 36); n++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** "Same day as Léo’s birthday": the other birthday on its day, never the row's own (Family bug 2), or null. */
export function sameDayLine(c: Celebration, meId: string, nameOf: (id: string) => string | undefined): string | null {
  const o = c.sameDay.map((s) => otherDay(s, c.id, meId, nameOf)).find(Boolean);
  return !o ? null : o.yours ? t('sameDay.rowYours') : t('sameDay.row', { name: o.name });
}

/** A celebration on the year: its colour says whose day it is (violet someone's own, soft yours). */
function OnTheYear({ c, tone, nameOf }: { c: Celebration; tone: Tone; nameOf: (id: string) => string | undefined }) {
  const { me, who } = useHousehold();
  // On another day than their own nobody turns anything: the page's tile says it.
  const turns = c.nextDate === c.ownDate ? turnsText(c, who) : '';
  const more = [c.draw && c.upcoming ? drawLine(c) : '', c.toApprove ? t('family.waiting', { n: c.toApprove }) : '', sameDayLine(c, me.id, nameOf) ?? ''].filter(Boolean);
  return (
    <Link to={`/celebrations/${c.id}`} className={`ks-date tone-${tone}`}>
      <b>{nameFor(c, me.id)}</b><span>{longDay(c.nextDate)}</span>{turns && <span>{turns}</span>}{more.map((x) => <span key={x}>{x}</span>)}
    </Link>
  );
}

/** The family's year: months from this one down, what everyone shares on the left, someone's own days on the right. */
export function Celebrations() {
  const { me } = useHousehold();
  const [list, setList] = useRows<List>();
  const [error, setError] = useState<string | null>(null);
  const { celebrate } = useAdding();
  // read again when the reader's day moves to another zone (useMyDay)
  const { zone, newest } = useMyDay();
  const load = useCallback(() => {
    const last = newest();
    return api<List>('/celebrations').then((l) => { if (last()) setList(l); }, (e) => { if (last()) setError(message(e)); });
  }, [setList, newest]);
  useEffect(() => { void load(); }, [load, zone]);
  const canAdd = me.role !== 'kid';
  usePlus(canAdd ? t('adding.newCelebration') : null, celebrate);
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(t('year.title'), h1);
  const tone = tones(list?.upcoming ?? []);
  const of = (c: Celebration): Tone => (isOwnDay(c) && celebratedOn(c).includes(me.id) ? 'soft' : tone.get(c.id) ?? 'deep');
  const names = new Map((list?.upcoming ?? []).map((c) => [c.id, c.name]));
  const nameOf = (id: string) => names.get(id);
  return (
    <>
      <header className="ks-year-head">
        <h1 className="ks-step-title" ref={h1} tabIndex={-1}>{t('year.title')}</h1>
        <div className="ks-year-acts">
          <YearInCalendar />
        </div>
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {!list && !error && <Loading />}
      {list && <>
        <div className="ks-year">
          <div className="ks-year-cols" aria-hidden="true"><span /><span>{t('year.together')}</span><span>{t('year.own')}</span></div>
          {canAdd && <div className="ks-year-add">
            <button type="button" onClick={celebrate}><Icon name="plus" />{t('year.add')}</button>
            <p>{t('year.addSub')}</p>
          </div>}
          <ol>
            {monthsOf(list.upcoming).map((m, i) => {
              const here = list.upcoming.filter((c) => c.nextDate.startsWith(m));
              const [shared, own] = [here.filter((c) => !isOwnDay(c)), here.filter(isOwnDay)];
              return (
                <li key={m} className={here.length ? '' : 'is-empty'} aria-hidden={here.length ? undefined : true}>
                  <h2 aria-label={monthName(m)} className={i === 0 ? 'is-now' : ''}>{shortMonth(m)}{(i > 0 && m.endsWith('-01')) && <small>{m.slice(0, 4)}</small>}</h2>
                  <div>{shared.map((c) => <OnTheYear key={c.id} c={c} tone={of(c)} nameOf={nameOf} />)}</div>
                  <div>{own.map((c) => <OnTheYear key={c.id} c={c} tone={of(c)} nameOf={nameOf} />)}</div>
                </li>
              );
            })}
          </ol>
        </div>
        {list.upcoming.length === 0 && <p className="ks-step-sub">{t('year.nothing')}</p>}
        {list.past.length > 0 && <Group title={t('year.past')}>{list.past.map((c) => (
          <li key={c.id} data-row={c.id}><Link to={`/celebrations/${c.id}`} className="row row-link">
            <span className="row-main"><span className="row-title">{c.name}</span><span className="row-sub wrap">{celebrationLine(c)}</span></span><Icon name="chevronRight" className="icon row-chev" />
          </Link></li>
        ))}</Group>}
      </>}
    </>
  );
}

type PageSheet = 'wish' | 'edit' | 'draw' | null;

/**
 * The line under a celebration's day: the ages turned, the place, "every year", who hosts, joined by commas. Each part
 * comes from the catalogue as written (the place as typed): a part that can open the line has a {first} form that
 * starts with a capital, and no letter's case is changed here, so a language whose nouns keep a capital keeps it.
 */
export function moreLine(c: Pick<Celebration, 'place' | 'recurrence' | 'host'> & Partial<Pick<Celebration, 'festival' | 'dateSource' | 'dateCountry'>>, turns: string, meId: string, called: (r: NonNullable<Celebration['host']>) => string = (r) => r.name): string {
  const parts: string[] = [];
  const first = () => (parts.length ? 'no' : 'yes');
  if (turns) parts.push(turns);
  if (c.place) parts.push(c.place);
  if (c.recurrence === 'yearly') parts.push(t('year.everyYear', { first: first() }));
  // a movable one: the festival it follows, and where its next date comes from when Keepsake gave it (slices 6.2b, 6.2c)
  const festival = c.recurrence === 'movable' ? festivalInText(c.festival) : null;
  if (c.recurrence === 'movable') parts.push(festival ? t('year.everyYearFestival', { first: first(), festival }) : t('year.everyYearMoves', { first: first() }));
  if (festival && c.dateSource === 'rule') parts.push(t('year.fromRule'));
  if (festival && c.dateSource === 'table') parts.push(t('year.fromTable'));
  // from a public holiday calendar (slice 6.2c): whose country's, named in the reader's language
  if (festival && c.dateSource === 'calendar' && c.dateCountry) parts.push(t('year.fromCalendar', { country: countryName(c.dateCountry) }));
  if (c.host) parts.push(c.host.id === meId ? t('year.youHost', { first: first() }) : t('year.hosts', { name: called(c.host) }));
  return parts.join(', ');
}

/**
 * "This looks like Easter. Let the date move?" (slice 6.2b): to whoever may change a yearly celebration there was
 * before festivals came, whose name and date match one. Letting it move makes it follow that festival (its first date
 * stays its own); keeping it is not asked again. Nothing changes until one is tapped.
 */
function FestivalOffer({ c, festival, onDone, onError }: { c: Celebration; festival: string; onDone: () => Promise<void>; onError: (e: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const name = festivalInText(festival) ?? '';
  const next = festivalNext(festival, myToday());
  const act = async (move: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await (move ? api(`/celebrations/${c.id}`, { method: 'PATCH', body: { recurrence: 'movable', festival } }) : api(`/celebrations/${c.id}/festival-offer`, { method: 'DELETE' }));
      onError(null);
      await onDone();
    } catch (e) { onError(message(e)); } finally { setBusy(false); }
  };
  return (
    <Notice title={t('year.festivalOffer', { festival: name })}>
      <p>{t('year.festivalOfferBody', { name: c.name, festival: name })}{next && <> {t('year.festivalOfferNext', { date: mediumDate(next) })}</>}</p>
      <div className="btn-row">
        <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void act(true)}>{t('year.festivalLetMove')}</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void act(false)}>{t('year.festivalKeep')}</button>
      </div>
    </Notice>
  );
}

export function CelebrationView({ id }: { id: string }) {
  const { me, person } = useHousehold();
  const go = useGo();
  const ask = useConfirm();
  const [page, setPage] = useRows<CelebrationPage>();
  const [all, setAll] = useState<Celebration[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<PageSheet>(null);
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(page ? nameFor(page.celebration, me.id) : t('year.celebration'), h1);
  const { zone, newest } = useMyDay();
  const load = useCallback(async () => {
    const last = newest();
    try {
      const [p, l] = await Promise.all([api<CelebrationPage>(`/celebrations/${id}`), api<List>('/celebrations')]);
      if (!last()) return;
      setAll(l.upcoming);
      setPage(p);
      setError(null);
    } catch (e) { if (last()) setError(message(e)); }
  }, [id, setPage, newest]);
  useEffect(() => { void load(); }, [load, zone]);
  const back = { to: '/celebrations', label: t('year.back') };
  if (error && !page) return <><TopLine back={back} /><div className="ks-plain"><Notice kind="error">{error}</Notice></div></>;
  if (!page) return <><TopLine back={back} /><div className="ks-plain"><Loading /></div></>;
  return <CelebrationBody page={page} all={all} error={error} setError={setError} load={load} sheet={sheet} setSheet={setSheet} h1={h1}
    remove={async () => {
      const c = page.celebration;
      if (!(await ask({ title: t('year.removeTitle', { name: c.name }), body: t('year.removeBody'), confirm: t('year.removeYes', { name: c.name }), dismiss: t('year.removeNo'), destructive: true }))) return;
      try { await api(`/celebrations/${c.id}`, { method: 'DELETE' }); go('/celebrations'); } catch (e) { setError(message(e)); }
    }}
    meId={me.id} known={(pid) => Boolean(person(pid))} />;
}

function CelebrationBody({ page, all, error, setError, load, sheet, setSheet, h1, remove, meId, known }: {
  page: CelebrationPage; all: Celebration[]; error: string | null; setError: (e: string | null) => void; load: () => Promise<void>;
  sheet: PageSheet; setSheet: (s: PageSheet) => void; h1: React.RefObject<HTMLHeadingElement | null>;
  remove: () => Promise<void>; meId: string; known: (id: string) => boolean;
}) {
  const c = page.celebration;
  // "Your birthday" as the page's title on one's own (slice 1.9); inside a sentence it keeps the celebration's name
  const title = nameFor(c, meId);
  const { me, who, called } = useHousehold();
  // one's own birthday on the day itself: said to them, festively
  // (its own day, a shared one too; not another day chosen to celebrate it)
  const happy = isBirthdayToday(c, meId) ? t('birthday.happy', { name: me.name }) : null;
  // where the title says "Your birthday", the sentences about it say "your birthday" too
  const yours = title !== c.name;
  // On another day than their own nobody turns anything: the page's tile says it. On the birthday itself after an
  // earlier celebration the ages sent are next year's: under the happy birthday, this year's, as home says them.
  const turns = happy && c.ownDate !== myToday() ? turnsToday(c, meId, who) : c.nextDate === c.ownDate ? turnsText(c, who) : '';
  const lists = listsWords(c, meId, (id) => who(id).name);
  const draw = useDraw(c);
  // a list of one's own on it: only the celebrated have one (slice 6.1), whoever joins in gives
  const inIt = celebratedOn(c).includes(meId);
  const line = [t('days.weekdayDate', { weekday: longWeekday(c.nextDate), date: longDay(c.nextDate) }), c.time ? slotTime(c.time, c.nextDate, clockOf(c)) : null, c.upcoming ? inDays(c.daysUntil) : null].filter(Boolean).join(', ');
  const more = moreLine(c, turns, meId, called);
  const tone: Tone = isOwnDay(c) ? 'violet' : 'deep';
  usePlus(inIt ? (yours ? t('birthday.addWish') : t('plus.wishFor', { name: c.name })) : null, () => setSheet('wish'), t('plus.wish'));
  const back = { to: '/celebrations', label: t('year.back') };
  const manages = useManagesDraw(c);
  const isNew = useJustMade(c.id);
  // A day someone chose or asks about is news; that one could be asked about is not, but for a birthday away from its day.
  const dayFirst = c.plans.length > 0 || c.birthdays.length > 0;
  // the rail only when there is a draw to show (or to set up, for its host)
  const hasDraw = draw.error !== null || (draw.draw !== null && (draw.draw !== 'none' || (manages && drawMayStart(c) && !c.birthdays.length)));
  return (
    <>
      <TopLine back={back} />
      <header className={`ks-hero tone-${tone} has-orbs`}>
        <Balls />
        <div className="ks-inner">
          <h1 ref={h1} tabIndex={-1}><Large max={72} wide={120}>{title}</Large></h1>
          <p className="ks-block-title">{happy && <><b>{happy}</b><br /></>}{line}{more && <><br /><span className="ks-regular">{more}</span></>}</p>
          {c.upcoming && <AddToCalendar event={{ name: c.name, date: c.nextDate, time: c.time, timeZone: c.timeZone, place: c.place, url: `${location.origin}/celebrations/${c.id}` }} file={`/api/celebrations/${c.id}/event.ics`}
            yearly={c.recurrence === 'yearly' ? { date: c.ownDate, hint: c.birthdays.length === 1 ? (inIt ? t('year.repeatsYours') : t('year.repeatsOf', { name: who(c.birthdays[0]!.personId).name })) : t('year.repeats') } : undefined} />}
          {c.canEdit && <button type="button" className="ks-hero-edit" onClick={() => setSheet('edit')}>{rich(c.birthdays.length ? 'year.change' : 'year.changeOrRemove', { name: c.name }, { sr: (x) => <span key="sr" className="sr-only">{x}</span> })}</button>}
        </div>
      </header>
      {hasDraw && <DrawCard {...draw} celebration={c} onChanged={() => void load()} />}
      <div className="ks-body">
      {error && <Notice kind="error">{error}</Notice>}
      {/* its date moves and the next is not in yet (slice 6.2a): its host adds it in its form */}
      {c.dateNeeded && <Notice title={t('year.dateNeeded', { name: c.name })}>
        <p>{t(c.canEdit ? 'year.dateNeededHost' : 'year.dateNeededOther')}</p>
        {c.canEdit && <p><button type="button" className="btn btn-sm btn-primary" onClick={() => setSheet('edit')}>{t('year.addDate')}</button></p>}
      </Notice>}
      {/* a yearly one that looks like a festival whose date moves (slice 6.2b): its host lets it move, or keeps its date */}
      {c.festivalOffer && festivalInText(c.festivalOffer) && <FestivalOffer c={c} festival={c.festivalOffer} onDone={load} onError={setError} />}
      {isNew && <JustMade c={c} inIt={inIt} canDraw={manages && draw.draw === 'none' && c.people.length > 1} open={setSheet} />}
      {c.sameDay.length > 0 && <SameDayCards c={c} onChanged={load} nameOf={(id) => all.find((x) => x.id === id)?.name} />}
      {dayFirst && <DaySection c={c} onChanged={load} />}
      <div className={hasDraw ? 'ks-two is-wide-rail' : 'ks-stack'}>
        <div>
          <Group title={lists.title} footer={lists.footer}>
            {page.lists.length === 0 && <li className="row"><span className="row-sub">{t('year.noLists')}</span></li>}
            {page.lists.map((l) => {
              const mine = l.person.id === meId;
              const ws = knownWishes(l.wishes);
              const forIt = ws.filter((w) => w.celebrationId === c.id).length;
              const any = ws.length - forIt;
              // and, for a giver, what is free on it (slice 5.2): never on one's own list, never to a kid (null)
              const free = l.counts?.total ? [l.counts.free === 0 ? t('family.allTaken') : t('family.free', { free: l.counts.free, total: l.counts.total }), l.counts.mine ? t('family.mine', { n: l.counts.mine }) : null] : [];
              const counts = ws.length === 0 ? t('year.noWishes') : [forIt ? (yours ? t('birthday.forYours', { n: forIt }) : t('person.countFor', { n: forIt, list: c.name })) : yours ? t('birthday.nothingForYours') : t('year.nothingFor', { name: c.name }), any ? t('person.countAnyTime', { n: any }) : null, ...free].filter(Boolean).join(' · ');
              const body = <>
                <span className="row-main">
                  <span className="row-title">{mine ? t('year.yourList') : l.person.name}</span>
                  <span className="row-sub ks-narrow">{counts}</span>
                  <span className="row-sub ks-wide">{ws.length ? ws.map((w) => w.name).join(', ') : counts}</span>
                </span>
                {ws.length > 0 && <span className="row-value ks-wide">{ws.length}</span>}
              </>;
              const to = mine ? '/' : known(l.person.id) ? `/family/${l.person.id}` : null;
              return (
                <li key={l.person.id} data-row={l.person.id}>
                  {to ? <Link to={to} className="row row-link">{body}<Icon name="chevronRight" className="icon row-chev" /></Link> : <div className="row">{body}</div>}
                </li>
              );
            })}
            {inIt && <AddRow label={yours ? t('birthday.addWish') : t('plus.wishFor', { name: c.name })} onClick={() => setSheet('wish')} />}
          </Group>
        </div>
        {hasDraw && (
          <div>
            <DrawRest {...draw} celebration={c} onChanged={() => void load()} />
          </div>
        )}
      </div>
      {!dayFirst && <DaySection c={c} onChanged={load} />}
      {c.canSplit && <SplitDay c={c} onChanged={load} />}
      </div>
      <Sheet full={sheet === 'wish'} title={sheet === 'edit' ? t('year.changeTitle', { name: c.name }) : sheet === 'draw' ? t('year.drawTitle', { name: c.name }) : yours ? t('birthday.aWish') : t('person.aWishFor', { name: c.name })} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'edit' && <>
          <CelebrationForm celebration={c} onDone={() => { setSheet(null); void load(); }} />
          {!c.birthdays.length && <button type="button" className="btn btn-destructive btn-block" onClick={() => { setSheet(null); void remove(); }}>{t('year.removeYes', { name: c.name })}</button>}
        </>}
        {sheet === 'draw' && <DrawForm celebration={c} onDone={() => { setSheet(null); void draw.load(); void load(); }} />}
        {sheet === 'wish' && <WishForm personId={meId} celebrations={all.some((x) => x.id === c.id) ? all : [...all, c]} initialFor={c.id}
          onDone={() => { setSheet(null); setError(null); void load(); }} />}
      </Sheet>
    </>
  );
}

/** Whether this page is where a new celebration landed: until one leaves it. */
function useJustMade(id: string): boolean {
  const { made, landed } = useAdding();
  const is = made === id;
  const [stay] = useState(is);
  useEffect(() => { if (is) landed(); }, [is, landed]);
  return stay;
}

/** What just happened, and what comes next. */
export function JustMade({ c, inIt, canDraw, open }: { c: Celebration; inIt: boolean; canDraw: boolean; open: (s: PageSheet) => void }) {
  const alone = inIt && c.people.length === 1;
  // whoever joins in has no list for it (slice 6.1)
  const everyone = celebratedOn(c).length === c.people.length;
  return (
    <section className="ks-days-card ks-landed">
      <h2>{t('year.landed')}</h2>
      <p>{t(alone ? 'year.landedAlone' : everyone ? 'year.landedAll' : 'year.landedCelebrated')}</p>
      <div>
        {inIt && <button type="button" className="ks-days-go" onClick={() => open('wish')}>{t('year.addYours')}</button>}
        {alone && <button type="button" className="ks-days-more" onClick={() => open('edit')}>{t('year.addOthers')}</button>}
        {canDraw && <button type="button" className="ks-days-more" onClick={() => open('draw')}>{t('year.drawNames')}</button>}
      </div>
    </section>
  );
}
