// A celebration's draw (spec §4, ADR 0004): the sealed card ("Open your draw", a short spring reveal, hide again),
// their wishes and "Ask", everyone's state ("4 of 6 opened their draw"), every pair after the reveal; and for the
// host, "You draw the names" / "You drew the names · 26 Nov", kids drawing too, and the draw's options (who draws,
// budget, draw together, who shouldn't draw whom, not last year's person, the reveal date or never), drawing again.
//
// The server sends a giver's person only to that giver, once they opened theirs. Hiding it again is this page's: the
// name is then not in the page at all, and after a reload the card starts hidden.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, message, ApiError, type Celebration, type Draw, type DrawInput } from './api';
import { Large } from './blocks';
import { budgetAbout, dateTime, day, deviceZone, fromZoned, houseToday, isBigAmount, listOf, mediumDate, namesOther, parseMoney, shortMoney, toMoneyText, toZoned, zoneName, yourClock } from './format';
import { Icon } from './icons';
import { decidersOf, useHousehold } from './household';
import { Check, Field, Group, Link, Notice, SR, Sheet, Switch, useConfirm, useBusy } from './ui';
import { AskSheet } from './questions';
import { DrawGuests } from './links';
import { DrawStage, HoldToOpen } from './hold';
import { rich, t } from './i18n';

/** An instant as the datetime-local field shows it: typed in the device's zone, which the field names (ADR 0017). */
const toLocalInput = (iso: string | null) => (iso ? toZoned(iso) : '');
/** The instant of what the field holds; undefined where it is not a time (a year of five digits, which the field takes). */
const fromLocalInput = (v: string): string | null | undefined => {
  if (!v) return null;
  try { return fromZoned(v); } catch { return undefined; }
};
const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** How long the reveal plays (the orb that fills the card, and the name that springs out of it). */
const REVEAL_MS = 900;

/** "On: Mia draws a name as well." / "Off: only grown-ups draw names.": the line under "Kids draw too", as it is now. */
export function kidsDrawWords(on: boolean, kids: string[]): string {
  if (!on) return t('draw.kidsOff');
  if (!kids.length) return t('draw.kidsOnAll');
  return t('draw.kidsOn', { n: kids.length, names: listOf(kids) });
}

/**
 * A draw may still be set up: its day has not come on the household's day (draws.ts `createDraw`, ADR 0017), whatever
 * the reader's own day; so a reader whose day is behind is not offered one that would be refused.
 */
export const drawMayStart = (c: Pick<Celebration, 'houseDate'>, now = houseToday()): boolean => c.houseDate > now;

/** Whether the viewer runs this celebration's draw (its host; an admin when it has none or its host is now a kid; never a kid). */
export function useManagesDraw(c: Celebration): boolean {
  const { me, person } = useHousehold();
  const host = c.host ? person(c.host.id) : undefined;
  return me.role !== 'kid' && (host && host.role !== 'kid' ? host.id === me.id : me.role === 'admin');
}

/**
 * The draw of a celebration, loaded once for the card and the rest. A celebration whose summary has no draw is not
 * asked (no 404 for every celebration without one, slice 1.9); `load` still asks, for a draw just made.
 */
export function useDraw(celebration: Celebration) {
  const [draw, setDraw] = useState<Draw | 'none' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const url = `/celebrations/${celebration.id}/draw`;
  const load = useCallback(async () => {
    try { setDraw(await api<Draw>(url)); setError(null); } catch (e) {
      if (e instanceof ApiError && e.status === 404) setDraw('none'); else setError(message(e));
    }
  }, [url]);
  useEffect(() => { if (celebration.draw === null) { setDraw('none'); setError(null); } else void load(); }, [load, celebration]);
  return { draw, setDraw, error, setError, load, url };
}
type DrawState = ReturnType<typeof useDraw>;

/** The person's own card: sealed, ready ("Open your draw"), or their person, with a short reveal. */
export function DrawCard({ draw: d, setDraw, setError, celebration, onChanged, url }: DrawState & { celebration: Celebration; onChanged: () => void }) {
  const { household, called } = useHousehold();
  const [shown, setShown] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [ask, setAsk] = useState(false);
  const [busy, guard] = useBusy();
  const shownAt = useRef(0);
  const show = () => { shownAt.current = performance.now(); setShown(true); setRevealing(true); };
  useEffect(() => { if (!revealing) return; const t = setTimeout(() => setRevealing(false), REVEAL_MS); return () => clearTimeout(t); }, [revealing]);
  if (!d || d === 'none' || !d.mine) return null;
  const mine = d.mine;
  const receiver = mine.receiver;
  // drawing a kid: a question to them reaches their parents (slice 1.3); with nobody to answer for them, no Ask (but a
  // kid with no parent the reader sees still has one, unnamed: `decidersOf`, slice 4.2)
  const drawn = receiver ? household.people.find((p) => p.id === receiver.id) : undefined;
  const deciders = drawn?.role === 'kid' ? decidersOf(drawn, household.people, household.me) : undefined;
  const kidAnswers = deciders?.who;
  // the budget, a sentence before the one it goes with, in its own currency, which a change of the family's leaves as
  // it was (slice 3.4), and about what it is in the reader's (slice 3.3b)
  const budgetIn = d.budgetCurrency ?? household.currency;
  const about = (sentence: string) => (d.budgetMinor !== null && budgetIn ? `${budgetAbout(d.budgetMinor, budgetIn, d.budgetApprox)} ${sentence}` : sentence);
  const open = async () => {
    if (!guard.start()) return; setError(null);
    try { setDraw(await api<Draw>(`${url}/open`, { method: 'POST' })); show(); onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const isOpen = shown && Boolean(receiver);
  const say = (title: string, sub: string, action?: ReactNode) => <><p className="ks-block-title">{t('draw.yours')}</p><p className="ks-draw-title">{title}</p><p className="ks-draw-sub">{sub}</p>{action}</>;
  return (
    <DrawStage open={isOpen} sealed={!isOpen && d.drawn && (mine.opened ? Boolean(receiver) : mine.canOpen)} revealing={revealing}>
      <div className="ks-inner">
        {d.redrawnAt && !mine.opened && <p className="ks-draw-sub">{rich('draw.redrawn', {}, { b: (c) => <b key="b">{c}</b> })}</p>}
        {!d.drawn && say(t('draw.notYet'), celebration.host ? t('draw.hostDraws', { name: called(celebration.host) }) : t('draw.drawnSoon'))}
        {d.drawn && !mine.opened && !mine.canOpen && say(t('draw.together'), d.drawTogetherAt ? t('draw.togetherAt', { when: dateTime(d.drawTogetherAt) }) : mine.sealed ? t('draw.sealed') : t('draw.soon'))}
        {d.drawn && !mine.opened && mine.canOpen && say(t('draw.whoTitle'), about(t('draw.onlyYouKnow')), <HoldToOpen disabled={busy} onOpen={() => void open()}>{t('draw.tapToSee')}</HoldToOpen>)}
        {mine.opened && receiver && !shown && say(t('draw.hiddenTitle'), t('draw.hiddenSub'), <HoldToOpen onOpen={show}>{t('draw.tapToSee')}</HoldToOpen>)}
        {isOpen && receiver && <>
          <p className="ks-draw-lead">{t('draw.lead', { celebration: celebration.name })}</p>
          <div className="ks-draw-name" aria-live="polite"><Large max={150} wide={200}>{receiver.name}</Large></div>
          <p className="ks-draw-sub">{about(t('draw.onlyYouSee'))}{mine.receiverGuest ? ` ${t('draw.guestNoList', { name: receiver.name })}` : ''}</p>
          <div className="ks-draw-do">
            {!mine.receiverGuest && <Link to={`/family/${receiver.id}`} className="ks-cta"><span>{t('draw.seeWishes', { name: receiver.name })}</span><Icon name="chevronRight" /></Link>}
            <div>
              {!mine.receiverGuest && (kidAnswers !== 'anyone' || deciders?.unnamed) && <button type="button" onClick={() => setAsk(true)}>{t('draw.ask', { name: receiver.name })}</button>}
              <button type="button" onClick={() => { if (performance.now() - shownAt.current > 500) setShown(false); }}>{t('draw.hide')}</button>
            </div>
          </div>
        </>}
        {mine.opened && !receiver && mine.unreadable && say(t('draw.unreadable'), celebration.host ? t('draw.unreadableSub', { name: called(celebration.host) }) : t('draw.unreadableSubNoHost'))}
        {mine.opened && !receiver && !mine.unreadable && say(t('draw.left'), t('draw.leftSub'))}
      </div>
      {receiver && !mine.receiverGuest && <AskSheet name={receiver.name} kid={kidAnswers} url={`/people/${receiver.id}/questions`} open={ask} onClose={() => setAsk(false)} onSent={() => undefined} />}
    </DrawStage>
  );
}

/** Everyone's state, the host's part ("You draw the names"), who drew whom after the reveal, and the guests. */
export function DrawRest({ draw: d, setDraw, error, setError, load, url, celebration, onChanged }: DrawState & { celebration: Celebration; onChanged: () => void }) {
  const { household, called } = useHousehold();
  const manages = useManagesDraw(celebration);
  const ask = useConfirm();
  const [sheet, setSheet] = useState(false);
  const [busy, guard] = useBusy();
  const act = async (f: () => Promise<Draw | undefined>) => {
    if (!guard.start()) return; setError(null);
    try { const next = await f(); if (next) setDraw(next); else await load(); onChanged(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const kidsOf = (ids: string[]) => household.people.filter((p) => p.role === 'kid' && ids.includes(p.id));

  if (d === null && !error) return null;
  if (d === 'none' || d === null) {
    if (!manages || !drawMayStart(celebration)) return error ? <Notice kind="error">{error}</Notice> : null;
    return (
      <Group title={t('draw.title')} footer={t('draw.foot')}>
        {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
        <li className="row">
          <span className="row-main"><span className="row-title">{t('draw.youDraw')}</span><span className="row-sub wrap">{t('draw.setUpSub')}</span></span>
          <span className="row-trail"><button type="button" className="btn btn-primary btn-sm" onClick={() => setSheet(true)}>{t('draw.setUp')}</button></span>
        </li>
        <Sheet title={t('draw.sheetNew', { celebration: celebration.name })} open={sheet} onClose={() => setSheet(false)}>
          <DrawForm celebration={celebration} onDone={() => { setSheet(false); void load(); onChanged(); }} />
        </Sheet>
      </Group>
    );
  }

  const run = async (again: boolean) => {
    if (again && !(await ask({ title: t('draw.againTitle'), body: t(d.opened > 0 ? 'draw.againBodyOpened' : 'draw.againBody'), confirm: t('draw.againYes'), dismiss: t('draw.notNow') }))) return;
    // the first draw is asked about too: one click told everyone (slice 1.4)
    if (!again && !(await ask({
      title: t('draw.runTitle', { n: d.total }), body: t(d.guests.length ? 'draw.runBodyGuests' : 'draw.runBody'),
      confirm: t('draw.runYes'), dismiss: t('draw.runNo'),
    }))) return;
    setSheet(false);
    void act(() => api<Draw>(`${url}/run`, { method: 'POST' }));
  };
  const remove = async () => {
    if (!(await ask({ title: t('draw.removeTitle'), body: t('draw.removeBody'), confirm: t('draw.removeYes'), dismiss: t('draw.keep'), destructive: true }))) return;
    setSheet(false);
    void act(async () => { await api(url, { method: 'DELETE' }); setDraw('none'); return undefined; });
  };
  const kidsInIt = kidsOf(celebration.people);
  const kidsDrawing = kidsOf(d.people.map((p) => p.id)).map((p) => p.name);
  const setKids = async (v: boolean) => {
    if (d.drawn && !(await ask({ title: t(v ? 'draw.kidsTitleOn' : 'draw.kidsTitleOff'), body: t('draw.saveRedrawBody'), confirm: t('draw.saveRedrawYes'), dismiss: t('draw.notNow') }))) return;
    const kids = new Set(kidsInIt.map((p) => p.id));
    const people = v ? [...new Set([...d.people.map((p) => p.id), ...kids])] : d.people.map((p) => p.id).filter((p) => !kids.has(p));
    const exclusions = (d.exclusions ?? []).map((x) => [x[0]!.id, x[1]!.id] as [string, string]).filter(([a, b]) => v || (!kids.has(a) && !kids.has(b)));
    void act(() => api<Draw>(url, { method: 'PATCH', body: { kidsDraw: v, people, exclusions } }));
  };
  const host = celebration.host;
  const drawers = [...d.people.map((p) => p.name), ...d.guests.map((g) => t('draw.byLink', { name: g }))];
  return (
    <>
      <Group title={t('draw.title')} footer={d.revealed ? t('draw.revealed') : d.revealOn ? t('draw.revealOn', { date: mediumDate(d.revealOn) }) : t('draw.secret')}>
        <li className="row" style={{ display: 'grid', gap: 6 }}>
          <span className="row-title">{d.drawn ? t('draw.opened', { opened: d.opened, total: d.total }) : t('draw.drawing', { total: d.total })}</span>
          {d.drawn && <span className="draw-progress" role="progressbar" aria-label={t('draw.openedLabel')} aria-valuemin={0} aria-valuemax={d.total} aria-valuenow={d.opened}>
            <span style={{ '--value': `${d.total ? Math.round((d.opened / d.total) * 100) : 0}%` } as React.CSSProperties} /></span>}
          <span className="row-sub wrap">{listOf(drawers)}</span>
        </li>
        {kidsInIt.length > 0 && (manages && !d.over
          ? <Switch row label={t('draw.kidsToo')} checked={d.kidsDraw} disabled={busy || (d.drawn && !d.canRedraw)} onChange={(v) => void setKids(v)} hint={kidsDrawWords(d.kidsDraw, kidsDrawing)} />
          : <li className="row"><span className="row-main"><span className="row-title">{t('draw.kidsToo')}</span><span className="row-sub wrap">{kidsDrawWords(d.kidsDraw, kidsDrawing)}</span></span></li>)}
        {manages ? (
          <li className="row">
            <span className="row-main">
              <span className="row-title">{t(d.drawn ? 'draw.youDrew' : 'draw.youDraw')}</span>
              <span className="row-sub wrap">{!d.drawn ? t('draw.whenIn')
                : d.drawnAt ? t(d.canRedraw ? 'draw.drawnAgain' : 'draw.drawnKept', { day: day(d.drawnAt) })
                : t(d.canRedraw ? 'draw.again' : 'draw.kept')}</span>
            </span>
            <span className="row-trail">
              {!d.drawn && !d.over && <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void run(false)}>{t('draw.run')}</button>}
              <button type="button" className="btn btn-sm" onClick={() => setSheet(true)}>{t('draw.options')}</button>
            </span>
          </li>
        ) : (
          <li className="row"><span className="row-main"><span className="row-title">{host ? t(d.drawn ? 'draw.hostDrew' : 'draw.hostDrawsRow', { name: called(host) }) : t(d.drawn ? 'draw.theHostDrew' : 'draw.theHostDraws')}</span></span></li>
        )}
        {manages && d.exclusions && d.exclusions.length > 0 && (
          <li className="row"><span className="row-main"><span className="row-title">{t('draw.exclusions')}</span>
            <span className="row-sub wrap">{t('draw.pairsOnlyYou', { pairs: d.exclusions.map((x) => t('draw.pair', { a: x[0]?.name ?? '', b: x[1]?.name ?? '' })).join(t('draw.pairsSep')) })}</span></span></li>
        )}
        {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
      </Group>
      {d.pairs && (
        <Group title={t('draw.pairsTitle')}>
          {d.pairs.map((p, i) => <li key={i} className="row"><span className="row-title">{t('draw.pairRow', { giver: p.giver?.name ?? t('draw.giverLeft'), receiver: p.receiver?.name ?? t('draw.receiverLeft') })}</span></li>)}
        </Group>
      )}
      {manages && !d.over && <DrawGuests celebrationId={celebration.id} />}
      <Sheet title={t(d.over ? 'draw.revealSheet' : 'draw.optionsTitle')} open={sheet} onClose={() => setSheet(false)}>
        <DrawForm celebration={celebration} draw={d} onDone={(next) => { setSheet(false); if (next) setDraw(next); onChanged(); }} />
        {!d.over && d.canRedraw && (
          <div className="btn-row">
            {d.drawn && <button type="button" className="btn" disabled={busy} onClick={() => void run(true)}>{t('draw.againYes')}</button>}
            <button type="button" className="btn btn-destructive" disabled={busy} onClick={() => void remove()}>{t('draw.removeYes')}</button>
          </div>
        )}
      </Sheet>
    </>
  );
}

/** The draw's options as the form holds them. */
export interface DrawOptions {
  people: string[]; kidsDraw: boolean; notLastYear: boolean; budget: string; together: string;
  reveal: boolean; revealOn: string; exclusions: [string, string][];
}
export const defaultDrawOptions = (people: string[], kids: Set<string>, date: string): DrawOptions => ({
  people: people.filter((p) => !kids.has(p)), kidsDraw: false, notLastYear: false, budget: '', together: '', reveal: false,
  revealOn: date ? dayAfter(date) : '', exclusions: [],
});
const optionsOf = (d: Draw): DrawOptions => ({
  people: d.people.map((p) => p.id), kidsDraw: d.kidsDraw, notLastYear: d.notLastYear,
  budget: '', together: toLocalInput(d.drawTogetherAt), reveal: d.revealOn !== null, revealOn: d.revealOn ?? dayAfter(d.on),
  exclusions: (d.exclusions ?? []).map((x) => [x[0]!.id, x[1]!.id] as [string, string]),
});

/**
 * What the day to show who drew whom is checked against before it is sent (slice 1.4), as the server checks it: the
 * draw's day (`on`: shown from the day after), and for a draw already drawn its reveal day then (it only moves later,
 * and one drawn to stay secret stays so).
 */
export interface RevealCheck { on: string; drawn?: boolean; revealOn?: string | null }

/** Why the reveal day cannot be saved, or null. */
export function revealProblem(o: Pick<DrawOptions, 'reveal' | 'revealOn'>, check?: RevealCheck): string | null {
  if (!o.reveal) return null;
  if (!o.revealOn) return t('draw.revealDay');
  if (!check) return null;
  if (check.drawn && check.revealOn === null) return t('draw.revealSecret');
  if (o.revealOn <= check.on) return t('draw.revealAfter', { date: mediumDate(dayAfter(check.on)) });
  if (check.drawn && check.revealOn && o.revealOn < check.revealOn) return t('draw.revealLater', { date: mediumDate(check.revealOn) });
  return null;
}

/** A draw's budget as it is stored: its figure and the currency it keeps (slice 3.4). */
export interface KeptBudget { minor: number; currency: string }
export const keptBudget = (d: Pick<Draw, 'budgetMinor' | 'budgetCurrency'> | null | undefined): KeptBudget | null =>
  (d && d.budgetMinor !== null && d.budgetCurrency ? { minor: d.budgetMinor, currency: d.budgetCurrency } : null);

/**
 * The currency the budget box reads `text` in (slice 3.4, ADR 0016), and the one the form sends with the figure (review
 * of 3.4), so the server saves what the label says: a budget left at its figure keeps its own currency (CHF 30 from
 * before the family's became EUR), unless the text names another ("€30" is a new figure in euros); any other figure is
 * typed in the household's. The figure is compared as read in the kept currency, never as minor units alone: under
 * "Budget (JPY)", "3000" is ¥3,000, not the CHF 30.00 whose minor units it shares. Without a household currency the
 * budget stays in its own, whatever its figure.
 */
export function budgetCurrencyOf(text: string, kept: KeptBudget | null | undefined, household: string | null): string | null {
  if (!kept || kept.currency === household) return household;
  if (!household) return kept.currency;
  const typed = parseMoney(text, kept.currency);
  return typed && typed.minor === kept.minor && !namesOther(typed, kept.currency) ? kept.currency : household;
}

/** The input the API takes, or a message for the person. */
export function drawInput(o: DrawOptions, currency: string | null, check?: RevealCheck): DrawInput | string {
  const typed = currency ? parseMoney(o.budget, currency) : null;
  if (typed === undefined) return t('budget.notANumber');
  if (typed && namesOther(typed, currency!)) return t('budget.otherCurrency', { currency: currency! });
  const budgetMinor = typed ? typed.minor : null;
  const drawTogetherAt = fromLocalInput(o.together);
  if (drawTogetherAt === undefined) return t('clock.notATime');
  const reveal = revealProblem(o, check);
  if (reveal) return reveal;
  return {
    people: o.people, kidsDraw: o.kidsDraw, notLastYear: o.notLastYear, budgetMinor: budgetMinor || null,
    // the currency the box labels the figure in: the server saves that one, never one inferred from the figure
    budgetCurrency: budgetMinor ? currency : null,
    drawTogetherAt, revealOn: o.reveal ? o.revealOn || null : null, exclusions: o.exclusions,
  };
}

/**
 * Whether to save a budget that looks typed in another currency (over 2,000 units) once its typist is asked; a budget
 * that has not changed (`before`: the same figure in the same currency) is not asked about again.
 */
export function bigBudgetOk(ask: ReturnType<typeof useConfirm>, input: DrawInput, before: KeptBudget | null, currency: string | null): Promise<boolean> {
  const b = input.budgetMinor ?? null;
  if (b === null || !currency || (before && b === before.minor && currency === before.currency) || !isBigAmount(b, currency)) return Promise.resolve(true);
  return ask({ title: t('budget.bigTitle', { amount: shortMoney(b, currency) }), body: t('budget.bigBody', { currency }), confirm: t('budget.bigYes'), dismiss: t('price.bigNo') });
}

/** The draw's options, for a new celebration's form and for the draw's own sheet. */
export function DrawFields({ value, onChange, people, yearly, locked, on, kept }: {
  value: DrawOptions; onChange: (v: DrawOptions) => void; people: string[]; yearly: boolean; locked?: boolean;
  /** The draw's day, when known: the reveal day's field starts the day after. */
  on?: string;
  /** The draw's budget as stored, which keeps its currency while its figure stays (slice 3.4). */
  kept?: KeptBudget | null;
}) {
  const { household, me } = useHousehold();
  const id = useId();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const set = (patch: Partial<DrawOptions>) => onChange({ ...value, ...patch });
  const inCelebration = household.people.filter((p) => people.includes(p.id));
  const shownPeople = inCelebration.filter((p) => p.role !== 'kid' || value.kidsDraw);
  const name = (pid: string) => household.people.find((p) => p.id === pid)?.name ?? t('person.someone');
  const cur = budgetCurrencyOf(value.budget, kept, household.currency);
  // a budget from before the family's currency changed stays in its own until its figure does
  const keptOther = kept && household.currency && kept.currency !== household.currency ? kept.currency : null;
  const inDraw = shownPeople.filter((p) => value.people.includes(p.id));
  // the draw-together time is typed on this device's clock; where the household's reads another, both are said
  const here = deviceZone();
  const together = fromLocalInput(value.together) ?? null;
  const kids = inCelebration.filter((p) => p.role === 'kid');
  return (
    <>
      {locked && <Notice>{t('draw.locked')}</Notice>}
      {!locked && (
        <fieldset className="ks-checks">
          <legend className="field-label">{t('draw.whoDraws')}</legend>
          {kids.length > 0 && (
            <Switch label={t('draw.kidsToo')} hint={kidsDrawWords(value.kidsDraw, kids.map((k) => k.name))} checked={value.kidsDraw} onChange={(v) => {
              const ks = new Set(kids.map((p) => p.id));
              set({ kidsDraw: v, people: v ? [...new Set([...value.people, ...ks])] : value.people.filter((p) => !ks.has(p)),
                exclusions: v ? value.exclusions : value.exclusions.filter(([x, y]) => !ks.has(x) && !ks.has(y)) });
            }} />
          )}
          <span className="ks-checks-row">
            {shownPeople.map((p) => (
              <Check key={p.id} label={p.id === me.id ? t('settings.you', { name: p.name }) : p.name} checked={value.people.includes(p.id)} onChange={(on) => set({
                people: on ? [...value.people, p.id] : value.people.filter((x) => x !== p.id),
                exclusions: on ? value.exclusions : value.exclusions.filter(([x, y]) => x !== p.id && y !== p.id),
              })} />
            ))}
          </span>
          <p className="hint">{t('draw.atLeast')}</p>
        </fieldset>
      )}
      {!locked && cur && (
        <Field label={t('draw.budget', { currency: cur })} id={`${id}-b`}
          hint={keptOther ? `${t('draw.budgetHint')} ${t('draw.budgetKept', { kept: keptOther, now: household.currency! })}` : t('draw.budgetHint')}>
          <input className="input input-short" id={`${id}-b`} inputMode="decimal" value={value.budget} placeholder="30" onChange={(e) => set({ budget: e.target.value })} aria-describedby={`${id}-b-hint`} />
        </Field>
      )}
      {!locked && (
        <Field label={t('draw.togetherLabel')} id={`${id}-t`} hint={<>{here && <><b>{t('clock.yourTime', { zone: zoneName(here) })}</b>{' '}</>}
          {t('draw.togetherHint')}
          {together && yourClock(together) !== null && <>{' '}{t('clock.opensAt', { when: dateTime(together) })}</>}</>}>
          <input className="input" id={`${id}-t`} type="datetime-local" value={value.together} onChange={(e) => set({ together: e.target.value })} aria-describedby={`${id}-t-hint`} />
        </Field>
      )}
      {!locked && (
        <fieldset className="ks-checks">
          <legend className="field-label">{t('draw.exclusions')}</legend>
          <p className="hint">{t('draw.exclusionsHint')}</p>
          {value.exclusions.length > 0 && (
            <ul className="group">
              {value.exclusions.map(([x, y]) => (
                <li key={`${x}-${y}`} className="row"><span className="row-main"><span className="row-title">{t('draw.pair', { a: name(x), b: name(y) })}</span></span>
                  <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" onClick={() => set({ exclusions: value.exclusions.filter((e) => !(e[0] === x && e[1] === y)) })}>{rich('draw.removePair', { a: name(x), b: name(y) }, SR)}</button></span></li>
              ))}
            </ul>
          )}
          <div className="ks-pair">
            <label className="sr-only" htmlFor={`${id}-a`}>{t('draw.onePerson')}</label>
            <select className="select" id={`${id}-a`} value={a} onChange={(e) => setA(e.target.value)}>
              <option value="">{t('draw.someone')}</option>{inDraw.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <span aria-hidden="true">{t('draw.pairAnd')}</span>
            <label className="sr-only" htmlFor={`${id}-c`}>{t('draw.theOther')}</label>
            <select className="select" id={`${id}-c`} value={b} onChange={(e) => setB(e.target.value)}>
              <option value="">{t('draw.someoneElse')}</option>{inDraw.filter((p) => p.id !== a).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" className="btn btn-sm" disabled={!a || !b || a === b} onClick={() => {
              if (!value.exclusions.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) set({ exclusions: [...value.exclusions, [a, b]] });
              setA(''); setB('');
            }}>{t('draw.add')}</button>
          </div>
        </fieldset>
      )}
      {!locked && yearly && <Switch label={t('draw.notLastYear')} hint={t(value.notLastYear ? 'draw.notLastYearOn' : 'draw.notLastYearOff')} checked={value.notLastYear} onChange={(v) => set({ notLastYear: v })} />}
      <Switch label={t('draw.reveal')} hint={t(value.reveal ? 'draw.revealOnHint' : 'draw.revealOffHint')} checked={value.reveal} onChange={(v) => set({ reveal: v })} />
      {value.reveal && (
        <Field label={t('draw.from')} id={`${id}-r`}><input className="input" id={`${id}-r`} type="date" value={value.revealOn} min={on ? dayAfter(on) : undefined} onChange={(e) => set({ revealOn: e.target.value })} /></Field>
      )}
    </>
  );
}

/** The draw's own sheet: a new draw for the celebration, or its options. */
export function DrawForm({ celebration, draw, onDone }: { celebration: Celebration; draw?: Draw; onDone: (d?: Draw) => void }) {
  const { household } = useHousehold();
  const ask = useConfirm();
  const kids = new Set(household.people.filter((p) => p.role === 'kid').map((p) => p.id));
  const [o, setO] = useState<DrawOptions>(() => {
    if (!draw) return defaultDrawOptions(celebration.people, kids, celebration.houseDate);
    const v = optionsOf(draw);
    return { ...v, budget: toMoneyText(draw.budgetMinor, draw.budgetCurrency ?? household.currency) };
  });
  const kept = keptBudget(draw);
  // the currency the box reads its figure in: the budget's own while it stays, else the household's (slice 3.4)
  const budgetIn = budgetCurrencyOf(o.budget, kept, household.currency);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = drawInput(o, budgetIn, { on: draw?.on ?? celebration.houseDate, drawn: draw?.drawn, revealOn: draw?.revealOn });
    if (typeof input === 'string') { setError(input); return; }
    if (!draw?.over && !(await bigBudgetOk(ask, input, kept, budgetIn))) return;
    const before = draw ? optionsOf(draw) : null;
    const key = (x: DrawOptions) => JSON.stringify([[...x.people].sort(), x.kidsDraw, x.notLastYear, x.exclusions.map((p) => [...p].sort().join()).sort()]);
    if (draw?.drawn && before && key(before) !== key(o)
      && !(await ask({ title: t('draw.saveAgainTitle'), body: t('draw.saveAgainBody'), confirm: t('draw.saveRedrawYes'), dismiss: t('draw.runNo') }))) return;
    if (!guard.start()) return; setError(null);
    try {
      const url = `/celebrations/${celebration.id}/draw`;
      const body = draw?.over ? { revealOn: input.revealOn } : input;
      onDone(await api<Draw>(url, { method: draw ? 'PATCH' : 'POST', body }));
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form onSubmit={save} noValidate>
      <DrawFields value={o} onChange={setO} people={celebration.people} yearly={celebration.recurrence === 'yearly'} locked={draw?.over} on={draw?.on ?? celebration.houseDate} kept={kept} />
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>{t(draw ? 'draw.save' : 'draw.setUp')}</button>
      {!draw && <p className="hint">{t('draw.whenSaid')}</p>}
    </form>
  );
}
