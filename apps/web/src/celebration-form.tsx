// A celebration's form (spec §4): its name, day, place, time zone, who is celebrated and who joins in (slice 6.1), ticked one by
// one or a group at a time, and for a new one its draw. Opened by the plus, the year's own slot and the front page (adding.tsx), and by a celebration's page.
import { useId, useState } from 'react';
import { currentZone, FESTIVAL_KEYS, festivalFor, festivalNext, festivalUntil, isFestival, type FestivalKey } from '@keepsake/contracts';
import { api, message, type Celebration, type CelebrationInput, type CelebrationPatch, type Person, type Recurrence } from './api';
import { DrawFields, bigBudgetOk, defaultDrawOptions, drawInput, type DrawOptions } from './draw';
import { ZoneOptions } from './account';
import { mediumDate, nextOn, houseToday, placeName, zoneName } from './format';
import { useHousehold } from './household';
import { Icon } from './icons';
import { Check, Chips, Field, Notice, Switch, useBusy, useConfirm } from './ui';
import { t, type MessageKey } from './i18n';
import { celebratedOn } from './blocks';

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Whom one tap ticks: everyone, the grown-ups, the kids (each named by its catalogue key). Nothing where ticking one by one is as quick. */
export function groupsOf(people: Pick<Person, 'id' | 'role'>[]): { label: MessageKey; ids: string[] }[] {
  if (people.length < 3) return [];
  const of = (kid: boolean) => people.filter((p) => (p.role === 'kid') === kid).map((p) => p.id);
  const all = { label: 'celebrationForm.everyone' as const, ids: people.map((p) => p.id) };
  return of(true).length && of(false).length ? [all, { label: 'celebrationForm.adults', ids: of(false) }, { label: 'celebrationForm.kids', ids: of(true) }] : [all];
}

/** A name compared as typed: one way to write an accent (NFC), lower case, single spaces. */
const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * Names that come back each year on the same date, in the languages Keepsake is written in (a name is typed in the
 * family's language): English, French, German, Hindi and Malayalam. French "anniversaire" is a birthday and a wedding
 * anniversary alike. Vishu keeps its day (14 or 15 April), so it is here.
 */
const YEARLY = /birthday|christmas|xmas|secret santa|anniversary|name day|anniversaire|noël|père noël secret|geburtstag|weihnachten|wichteln|namenstag|vishu|जन्मदिन|क्रिसमस|सीक्रेट सांता|പിറന്നാൾ|ക്രിസ്മസ്|സീക്രട്ട് സാന്റ|വിഷു/u;
/**
 * Names whose date moves from year to year (spec §17, review of 6.2a): Easter and what hangs on it, the lunar and
 * lunisolar festivals, and the days set as "the second Sunday of May". A Latin word counts only as a whole word, so a
 * holiday is not Holi and Heidi is not Eid; Devanagari and Malayalam ones also as the start of a word with its endings.
 */
const MOVABLE = /(?<!\p{L})(?:easter|p[âa]ques?|ostern|pentecost|whitsun|pentec[ôo]te|pfingsten|carnival|carnaval|karneval|fasnacht|fasching|diwali|deepavali|holi|eid|ramadan|navratri|raksha ?bandhan|rakhi|karva chauth|onam|hanukk?ah|chanukk?ah|passover|pess?a[ck]?h|rosh hashanah?|lunar new year|chinese new year|nouvel an chinois|chinesisches neujahr|mother['’]?s? day|f[êe]te des m[èe]res|muttertag|father['’]?s? day|f[êe]te des p[èe]res|vatertag|thanksgiving)(?![\p{L}\p{M}])|ईस्टर|दिवाली|दीपावली|होली|ईद|रक्षा ?बंधन|राखी|नवरात्रि|करवा चौथ|मदर्स डे|मातृ दिवस|ഈസ്റ്റർ|ദീപാവലി|ഓണം|ഹോളി|ഈദ്|റംസാൻ|ബക്രീദ്/u;
/** Someone's or a couple's own day, on its date whatever festival its name also says ("Ada's birthday at Easter"). */
const OWN_DAY = /birthday|anniversary|anniversaire|name day|geburtstag|namenstag|जन्मदिन|പിറന്നാൾ/u;
/**
 * How often a new celebration comes back, as the form chooses while its name is typed and its choice is not touched:
 * someone's own day on its date, then a festival that moves ("Easter" never repeats on this year's date), then one on
 * a fixed date; a name that says none of them once, nothing typed yet every year.
 */
export function repeatsOf(name: string): Recurrence {
  const n = plain(name);
  if (n === '' || OWN_DAY.test(n)) return 'yearly';
  return MOVABLE.test(n) ? 'movable' : YEARLY.test(n) ? 'yearly' : 'none';
}
/** Words that only ever say "birthday". */
const BIRTHDAY = /birthday|geburtstag|जन्मदिन|പിറന്നാൾ/u;
/**
 * French "mon anniversaire", "ton", "son": one person's own, unless what follows says it is a couple's ("mon anniversaire
 * de mariage", "de rencontre"). "Notre", "votre" and "leur anniversaire" are how a couple names its wedding anniversary,
 * so they are made by hand, except the shared birthday's own name, "notre anniversaire commun" (the server's words.ts).
 */
const OWN_ANNIVERSAIRE = /(?:^|[\s'’])(?:(?:mon|ton|son) anniversaire(?! (?:de |d['’] ?|des )(?:mariage|noces|rencontre|fian[cç]ailles|pacs|couple|union|adoption))|notre anniversaire commun)/u;
/** French "anniversaire de …", "anniversaire d’…": what follows says whose or what of. */
const ANNIVERSAIRE_OF = /anniversaire (?:de |d['’] ?)(.+)/u;
/**
 * A name that says it is someone's birthday, which Keepsake makes by itself. French "anniversaire" is a wedding
 * anniversary too ("anniversaire de mariage", "de noces", "des grands-parents", "notre anniversaire"): it says a birthday
 * only as one person's own ("mon anniversaire", never "notre") or followed by the name of someone in the family
 * ("Anniversaire de Léo").
 */
export function namesBirthday(name: string, family: readonly string[]): boolean {
  const n = plain(name);
  if (BIRTHDAY.test(n) || OWN_ANNIVERSAIRE.test(n)) return true;
  const of = ANNIVERSAIRE_OF.exec(n)?.[1];
  if (!of) return false;
  return family.map(plain).some((p) => p !== '' && (of === p || of.startsWith(`${p} `) || of.startsWith(`${p},`)));
}

/**
 * A celebration's own zone as the server keeps it: its current name, or '' where it is the household's. A new one starts
 * from its host's this way.
 */
export const ownZone = (zone: string | null | undefined, house: string): string => (zone && currentZone(zone) !== currentZone(house) ? currentZone(zone) : '');

/**
 * What a celebration's times will say, before it is saved: "18:00 in {place}"; a time already chosen keeps its hour
 * there, and whoever it concerns is told (the server). The household's zone picked from the list is the household's:
 * stored as none and named by the household's place (slice 3.8 review, 5). On someone else's birthday, whoever's it is
 * sees the zone too (review, 2).
 */
export function zoneHintOf(o: { zone: string; house: string; place: string; celebration?: Pick<Celebration, 'time' | 'timeZone' | 'birthdays'>; meId: string }): string {
  const own = ownZone(o.zone, o.house);
  const c = o.celebration;
  return [
    own ? t('celebrationForm.timeZoneOwn', { place: o.place.trim() || zoneName(own) }) : t('celebrationForm.timeZoneSame'),
    c?.time && own !== (c.timeZone ?? '') ? t('celebrationForm.timeZoneKeeps', { time: c.time.from }) : null,
    c?.birthdays.length && !c.birthdays.some((b) => b.personId === o.meId) ? t('celebrationForm.timeZoneSeen') : null,
  ].filter(Boolean).join(' ');
}

/** A festival's name as the picker lists it, in the reader's language (slice 6.2b); null for a key not known here. */
export const festivalName = (key: string | null | undefined): string | null => (isFestival(key) ? t(`festival.${key}`) : null);
/**
 * A festival's name in running text (review of 6.2b): without the picker's brackets, and in French with its "de" ("la
 * date de la Pentecôte"); null for a key this page does not know.
 */
export const festivalInText = (key: string | null | undefined): string | null => (isFestival(key) ? t(`festivalIn.${key}`) : null);

/**
 * What the form says under "Which festival" (slice 6.2b): that Keepsake works out its date, or knows its dates until a
 * year; with none chosen, that its host gives each year's.
 */
export function festivalHint(key: string | null): string {
  const name = festivalInText(key);
  if (!name) return t('celebrationForm.movesHint');
  const until = festivalUntil(key);
  return until === null ? t('celebrationForm.festivalRule', { festival: name }) : t('celebrationForm.festivalTable', { festival: name, year: String(until) });
}

/** The names many families start from, in the reader's language; the last comes with its draw. */
const COMMON = ['celebrationForm.christmas', 'celebrationForm.easter', 'celebrationForm.secretSanta'] as const satisfies readonly MessageKey[];

export function CelebrationForm({ celebration, onDone }: { celebration?: Celebration; onDone: (c?: Celebration) => void }) {
  const { household, me, reload } = useHousehold();
  const id = useId();
  const birthday = Boolean(celebration?.birthdays.length);
  const [name, setName] = useState(celebration?.name ?? '');
  // Birthdays make themselves: none is made by hand, and nobody is added to one made by hand before.
  const called = namesBirthday(name, household.people.map((p) => p.name));
  // A movable one (slice 6.2a) shows its date next time, which a change gives or corrects; none while it is not in.
  const [date, setDate] = useState(celebration?.recurrence === 'movable' ? (celebration.dateNeeded ? '' : celebration.ownDate) : celebration?.date ?? '');
  const [place, setPlace] = useState(celebration?.place ?? '');
  // Its own zone (ADR 0017, slice 3.8): a new one starts at its host's where that is not the household's, shown here
  // before it is saved (the server never copies it); '' is the household's.
  const [zone, setZone] = useState(() => (celebration ? celebration.timeZone ?? '' : ownZone(me.timeZone, household.timeZone)));
  const [repeats, setRepeats] = useState<Recurrence>(celebration?.recurrence ?? 'yearly');
  // The festival a movable one follows (slice 6.2b): chosen by its name while untouched, as how often it comes back is.
  const [festival, setFestival] = useState<FestivalKey | null>(isFestival(celebration?.festival) ? celebration.festival : null);
  const [touchedFestival, setTouchedFestival] = useState(Boolean(celebration));
  // Chosen in the picker: only then does a change send it, so a festival this page does not know (a later release's)
  // stays as it is on any other change (review of 6.2b).
  const [pickedFestival, setPickedFestival] = useState(false);
  // The date the form filled in from a festival, until someone types another: a festival chosen next fills in its own.
  // A public calendar's date (slice 6.2c) is the festival's too, not one its host typed.
  const [filled, setFilled] = useState(celebration?.dateSource === 'rule' || celebration?.dateSource === 'table' || celebration?.dateSource === 'calendar' ? celebration.ownDate : '');
  const yearly = repeats !== 'none';
  const [touchedYearly, setTouchedYearly] = useState(Boolean(celebration));
  // Everyone on it, and who of them joins in (slice 6.1): the others are celebrated and have a list for it.
  const [people, setPeople] = useState<string[]>(celebration?.people ?? [me.id]);
  const [joins, setJoins] = useState<string[]>(() => (celebration ? celebration.people.filter((p) => !celebratedOn(celebration).includes(p)) : []));
  const celebrated = people.filter((p) => !joins.includes(p));
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const ask = useConfirm();
  // The celebration was made but its draw was refused: why, and the way to its page.
  const [made, setMade] = useState<{ c: Celebration; why: string } | null>(null);
  const kids = new Set(household.people.filter((p) => p.role === 'kid').map((p) => p.id));
  const [drawing, setDrawing] = useState(false);
  const [draw, setDraw] = useState<DrawOptions>(() => defaultDrawOptions([], kids, ''));
  // The draw's day: the typed one, or for a yearly one typed in the past its next return (as the server works it out);
  // a movable one typed in the past has none until its next date is given.
  const today = houseToday(undefined, household.timeZone);
  // A movable one typed in the past: its festival's next date when Keepsake knows it (slice 6.2b), else none yet.
  const follows = repeats === 'movable' ? festival : null;
  const next = !date ? '' : repeats === 'movable' ? (date >= today ? date : (follows && festivalNext(follows, today)) || '') : nextOn(date, yearly, today);
  // What a date typed in the past becomes (slice 6.2a): a yearly one's next return; a movable one's next date is asked for.
  const dateHint = !date || date >= today || birthday ? undefined
    : repeats === 'yearly' ? t('celebrationForm.nextOn', { date: mediumDate(next) })
    : repeats === 'movable' ? (next ? t('celebrationForm.nextOn', { date: mediumDate(next) }) : t('celebrationForm.movesPast')) : undefined;
  // The draw's people follow the celebration's until the host picks them.
  const drawOpts: DrawOptions = { ...draw, people: draw.people.filter((p) => people.includes(p)), revealOn: draw.revealOn || (next ? defaultDrawOptions([], kids, next).revealOn : '') };
  /** A group ticked as celebrated: whoever joins in and is not in it still joins in. */
  const pick = (group: string[]) => {
    const next = [...group, ...joins.filter((p) => !group.includes(p))];
    setPeople(next);
    setJoins(joins.filter((p) => !group.includes(p)));
    setDraw({ ...draw, people: next.filter((p) => draw.kidsDraw || !kids.has(p)) });
  };
  /** Someone ticked or unticked in one of the two groups: in one at most; whoever joins in may be in the draw too. */
  const tick = async (p: Pick<Person, 'id' | 'role' | 'name'>, as: 'celebrated' | 'joins', on: boolean) => {
    // Switching someone celebrated before to "joins in" asks first, unticked under "Who is celebrated" first or not: their
    // wishes for it become any-time ones. "Keep celebrated" keeps them so, ticked again where they were unticked.
    if (on && as === 'joins' && celebration !== undefined && celebratedOn(celebration).includes(p.id)
      && !(await ask({ title: t('celebrationForm.joinsAskTitle', { name: p.name }), body: t('celebrationForm.joinsAskBody', { name: p.name }), confirm: t('celebrationForm.joinsAskYes'), dismiss: t('celebrationForm.joinsAskNo') }))) {
      if (!people.includes(p.id)) setPeople([...people, p.id]);
      return;
    }
    const was = people.includes(p.id);
    setPeople(on ? (was ? people : [...people, p.id]) : people.filter((x) => x !== p.id));
    setJoins(on && as === 'joins' ? [...joins.filter((x) => x !== p.id), p.id] : joins.filter((x) => x !== p.id));
    if (on && !was && (p.role !== 'kid' || draw.kidsDraw)) setDraw({ ...draw, people: [...draw.people, p.id] });
  };
  const drawOn = (v: boolean) => {
    setDrawing(v);
    if (v) setDraw({ ...draw, people: people.filter((p) => !kids.has(p) || draw.kidsDraw) });
  };
  /**
   * A festival chosen (slice 6.2b): its next date fills the date while that is empty or the one filled in before, so
   * the host sees the day it will be; none chosen takes back a date it filled in.
   */
  const follow = (key: FestivalKey | null) => {
    setFestival(key);
    if (date && date !== filled) return;
    const on = key ? festivalNext(key, today) ?? '' : '';
    setDate(on);
    setFilled(on);
  };
  const call = (n: string) => {
    setName(n);
    // its festival from its name (the date typed chooses between two that share one, "Fête des mères")
    const key = touchedFestival ? festival : festivalFor(n, date && date !== filled ? date : null);
    if (!touchedYearly) setRepeats(key ? 'movable' : repeatsOf(n));
    if (!touchedFestival) follow(key);
  };
  // A movable one whose next date is missing, kept so: saved without a date (its other changes stand; review of 6.2a).
  const keepsNoDate = celebration?.recurrence === 'movable' && repeats === 'movable' && !date;
  /**
   * What a change sends of its date (review of 6.2a): a birthday none; a movable one kept so with its date missing none;
   * one no longer movable none when it stays on its first date (only a page from before 6.2a sends that, which the
   * server refuses); a movable one whose date next time is corrected, the date it shows (`replacesDate`), so that its
   * year's date goes when the new one is in another year, but only while that date is still to come on the household's
   * day: on its own day, next year's date typed over it is added and today's stays (review of 6.2a, second round).
   */
  const dateOfChange = (c: Celebration): CelebrationPatch => {
    if (birthday || keepsNoDate) return { date: undefined };
    // A movable one's date next time as it was, or the one its new festival filled in (slice 6.2b), also when it had no
    // next date (review of 6.2b): nothing to give, so a date Keepsake works out stays its festival's rather than
    // becoming one its host gave.
    if (c.recurrence === 'movable' && repeats === 'movable' && ((!c.dateNeeded && date === c.ownDate) || (festival !== c.festival && date !== '' && date === filled))) return { date: undefined };
    if (c.recurrence === 'movable' && repeats !== 'movable' && date === c.date) return { date: undefined };
    if (c.recurrence === 'movable' && repeats === 'movable' && !c.dateNeeded && date !== c.ownDate && c.ownDate > today) return { date, replacesDate: c.ownDate };
    return { date };
  };
  const groups = groupsOf(household.people);
  const zoneHint = zoneHintOf({ zone, house: household.timeZone, place, celebration, meId: me.id });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: CelebrationInput = { name: name.trim(), date, place: place.trim() || null, poster: celebration?.poster ?? 'pine', recurrence: repeats, people, joins, timeZone: zone || null,
      festival: repeats === 'movable' ? festival : null };
    // A change sends its festival only once it is chosen here: left out, the server keeps the one it has.
    const festivalOfChange: CelebrationPatch = pickedFestival ? {} : { festival: undefined };
    // the reveal day is checked against the draw's day: the typed one, or a yearly one's next return
    const drawBody = drawing ? drawInput(drawOpts, household.currency, next ? { on: next } : undefined) : null;
    if (typeof drawBody === 'string') { setError(drawBody); return; }
    if (drawBody && !(await bigBudgetOk(ask, drawBody, null, household.currency))) return;
    if (!guard.start()) return; setError(null);
    try {
      const c = celebration ? await api<Celebration>(`/celebrations/${celebration.id}`, { method: 'PATCH', body: { ...body, ...festivalOfChange, ...dateOfChange(celebration), ...(birthday ? { people: undefined, joins: undefined } : {}) } satisfies CelebrationPatch })
        : await api<Celebration>('/celebrations', { method: 'POST', body });
      // The celebration is made; if its draw is refused, the form says why and the host sets it up on its page.
      if (!celebration && drawBody) {
        // A public holiday calendar may start it on another day than the one shown here (slice 6.2c): a reveal day left
        // at its default, the day after the one shown, then follows that day, so that it is still after it (review of 6.2c).
        const moved = next && drawBody.revealOn === defaultDrawOptions([], kids, next).revealOn && !c.dateNeeded && c.nextDate && c.nextDate !== next;
        const input = moved ? { ...drawBody, revealOn: defaultDrawOptions([], kids, c.nextDate).revealOn } : drawBody;
        try { await api(`/celebrations/${c.id}/draw`, { method: 'POST', body: input }); } catch (err) { setMade({ c, why: message(err) }); return; }
      }
      if (birthday) await reload();
      onDone(celebration ? undefined : c);
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  if (made) {
    return (
      <>
        <Notice kind="error" title={t('celebrationForm.addedNoDraw', { name: made.c.name })}>{made.why}</Notice>
        <p className="hint">{t('celebrationForm.setUpLater')}</p>
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => onDone(made.c)}>{t('celebrationForm.open', { name: made.c.name })}</button>
      </>
    );
  }
  return (
    <form onSubmit={save} noValidate>
      <Field label={t('celebrationForm.name')} id={`${id}-n`}>
        <input className="input" id={`${id}-n`} value={name} maxLength={60} required onChange={(e) => call(e.target.value)} />
      </Field>
      {!celebration && <div className="ks-picks" role="group" aria-label={t('celebrationForm.common')}>
        {COMMON.map((k) => { const n = t(k); return <button key={k} type="button" className="chip" aria-pressed={name === n} onClick={() => { call(n); if (k === 'celebrationForm.secretSanta') drawOn(true); }}>{n}</button>; })}
      </div>}
      <div className="fields fields-2">
        {!birthday && <Field label={t('celebrationForm.date')} id={`${id}-d`} hint={dateHint}><input className="input" id={`${id}-d`} type="date" value={date} required onChange={(e) => setDate(e.target.value)} aria-describedby={dateHint ? `${id}-d-hint` : undefined} /></Field>}
        <Field label={t('celebrationForm.place')} id={`${id}-p`} hint={t('celebrationForm.optional')}><input className="input" id={`${id}-p`} value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} aria-describedby={`${id}-p-hint`} /></Field>
      </div>
      <Field label={t('celebrationForm.timeZone')} id={`${id}-z`} hint={zoneHint}>
        <select className="select" id={`${id}-z`} value={zone} onChange={(e) => setZone(e.target.value)} aria-describedby={`${id}-z-hint`}>
          <option value="">{t('celebrationForm.timeZoneFamily', { place: placeName() })}</option>
          <ZoneOptions keep={zone || null} />
        </select>
      </Field>
      {/* a birthday stays yearly, and theirs */}
      {!birthday && <div className="field">
        <span className="field-label" id={`${id}-r`}>{t('celebrationForm.repeats')}</span>
        <Chips label={t('celebrationForm.repeats')} labelledBy={`${id}-r`} describedBy={repeats === 'movable' ? `${id}-f-hint` : `${id}-r-hint`} value={repeats} onChange={(v) => { setRepeats(v); setTouchedYearly(true); }} options={[
          { id: 'none', label: t('celebrationForm.once') }, { id: 'yearly', label: t('celebrationForm.yearly') }, { id: 'movable', label: t('celebrationForm.moves') },
        ]} />
        {repeats !== 'movable' && <p className="hint" id={`${id}-r-hint`}>{t(yearly ? 'celebrationForm.yearlyOn' : 'celebrationForm.yearlyOff')}</p>}
      </div>}
      {/* the festival it follows (slice 6.2b): Keepsake works out its dates, or its host gives each */}
      {!birthday && repeats === 'movable' && <Field label={t('celebrationForm.festival')} id={`${id}-f`} hint={festivalHint(festival)}>
        <select className="select" id={`${id}-f`} value={festival ?? ''} aria-describedby={`${id}-f-hint`}
          onChange={(e) => { setTouchedFestival(true); setPickedFestival(true); follow(isFestival(e.target.value) ? e.target.value : null); }}>
          <option value="">{t('celebrationForm.festivalNone')}</option>
          {FESTIVAL_KEYS.map((k) => <option key={k} value={k}>{festivalName(k)}</option>)}
        </select>
      </Field>}
      {birthday ? <p className="hint">{t('celebrationForm.birthdayHint')}</p>
        : !celebration && called ? <Notice title={t('celebrationForm.birthdaysCome')}>{t('celebrationForm.birthdaysComeBody')}</Notice>
        : <>
        <fieldset className="ks-checks">
        <legend className="field-label">{t('celebrationForm.forWhom')}</legend>
        <p className="hint">{t('celebrationForm.forWhomHint')}</p>
        {!called && groups.length > 0 && <div className="ks-picks" role="group" aria-label={t('celebrationForm.tickGroup')}>
          {groups.map((g) => {
            const on = same(g.ids, celebrated);
            return <button key={g.label} type="button" className="chip" aria-pressed={on} onClick={() => pick(on ? [me.id] : g.ids)}><Icon name="check" className="icon chip-check" />{t(g.label)}</button>;
          })}
        </div>}
        <span className="ks-checks-row">
          {household.people.map((p) => (
            <Check key={p.id} label={p.id === me.id ? t('settings.you', { name: p.name }) : p.name} checked={celebrated.includes(p.id)} disabled={called && !celebration?.people.includes(p.id)} onChange={(on) => void tick(p, 'celebrated', on)} />
          ))}
        </span>
        {same(celebrated, [me.id]) && household.people.length > 1 && <p className="hint">{t('celebrationForm.onlyYou')}</p>}
        {people.length > 0 && celebrated.length === 0 && <p className="hint">{t('celebrationForm.someoneCelebrated')}</p>}
      </fieldset>
      {household.people.length > 1 && <fieldset className="ks-checks">
        <legend className="field-label">{t('celebrationForm.joinsIn')}</legend>
        <p className="hint">{t('celebrationForm.joinsInHint')}</p>
        <span className="ks-checks-row">
          {household.people.map((p) => (
            <Check key={p.id} label={p.id === me.id ? t('settings.you', { name: p.name }) : p.name} checked={joins.includes(p.id)} disabled={called && !celebration?.people.includes(p.id)} onChange={(on) => void tick(p, 'joins', on)} />
          ))}
        </span>
      </fieldset>}
      </>}
      {!celebration && !called && (
        <>
          <Switch label={t('celebrationForm.draw')} hint={t(drawing ? 'celebrationForm.drawOn' : 'celebrationForm.drawOff')} checked={drawing} onChange={drawOn} />
          {drawing && <DrawFields value={drawOpts} onChange={setDraw} people={people} yearly={yearly} on={next || undefined} />}
        </>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (!celebration && called) || !name.trim() || (!date && !keepsNoDate) || celebrated.length === 0}>{t(celebration ? 'celebrationForm.save' : 'celebrationForm.add')}</button>
    </form>
  );
}
