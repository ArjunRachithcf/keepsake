// Guest links (ADR 0009) on the household's side: a share link to someone else's wishes (another grown-up; a kid's:
// a parent; never the person, since it shows what is taken), and a personal draw link for a cousin (the celebration's
// host). A share link ends: at a time and after a number of opens, both picked when it is made (LinkSheet), and Keep
// longer gives it both again on the same address. New address (the same link, a new token) is the way back for a guest
// who lost it or used up the two devices it opens on; Stop ends it and frees what they only said they would get. A new
// link's address is shown to its maker once: only its hash is kept.
// Where the edge lets no guest in (household.guestLinks), no link is made.
import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { api, DEFAULT_EDGE_NAME, message, type GuestLink, type GuestLinkMade, type GuestLinks, type Language, type LinkLimitsInput, type LinkReadingInput, type ShareUntil } from './api';
import { addDays, ago, day, longDay, mediumDate, throughDay, houseToday, until } from './format';
import { HouseholdContext } from './household';
import { rows } from './motion';
import { AddRow, Chips, Field, Group, MadeLink, Notice, SR, Sheet, useBusy, useConfirm } from './ui';
import { toast } from './toast';
import { language, locale, rich, t, type MessageKey } from './i18n';
import { currencyOptions, SavingSelect } from './account';
import { languageOptions } from './language-pick';

/** "Works until 16 May, or 20 opens.", or null for a link with neither limit. */
const works = (l: GuestLink): string | null => {
  if (l.endsAt && l.maxOpens) return t('links.worksUntilOpens', { until: until(l.endsAt), opens: l.maxOpens });
  if (l.endsAt) return t('links.worksUntilOnly', { until: until(l.endsAt) });
  return l.maxOpens ? t('links.worksOpens', { opens: l.maxOpens }) : null;
};

/** What to tell the maker of a link they have just been shown. */
function MadeWords({ made }: { made: GuestLinkMade }) {
  const l = made.link;
  return (
    <MadeLink title={t('links.madeTitle', { label: l.label })} url={made.url} share>
      {works(l) && <p><strong>{works(l)}</strong></p>}
      <p>{t('links.sendYourself')}</p>
      {l.person
        ? <p>{t('links.dontOpenPerson', { name: l.person.name })}</p>
        : <p>{t('links.dontOpenDraw', { label: l.label })}</p>}
    </MadeLink>
  );
}

type Choice = 'gift' | 'quick' | 'own';
const TIMES = [{ id: '24h', label: 'links.24h' }, { id: '7d', label: 'links.7d' }, { id: '30d', label: 'links.30d' }, { id: '1y', label: 'links.1y' }] as const satisfies readonly { id: string; label: MessageKey }[];
const OPENS = ['1', '3', '5', '10', '20', 'any'] as const;
const DAYS = { '7d': 7, '30d': 30, '1y': 365 } as const;
const DAY_MS = 86_400_000;
/**
 * The last whole day a link made now with these limits works, household time, as the server works it out: through the
 * household's midnight ending that day. A 24-hour link ends 24 hours from now (guests.ts `endsAtFor`), partway through
 * tomorrow, so the last whole day it works is today.
 */
const lastDay = (l: LinkLimitsInput, usual: ShareUntil) =>
  (!l.lasts || l.lasts === 'celebration' ? usual.day : l.lasts === '24h' ? houseToday() : addDays(houseToday(), DAYS[l.lasts]));
/** When it ends, in words: the instant for a 24-hour link, else the household's midnight ending its last day. */
const endsIn = (l: LinkLimitsInput, usual: ShareUntil) => (l.lasts === '24h' ? until(new Date(Date.now() + DAY_MS).toISOString()) : throughDay(lastDay(l, usual)));

/** How long a link works and how often it opens: the usual, a quick look, or your own. */
function Limits({ usual, onChange }: { usual: ShareUntil; onChange: (l: LinkLimitsInput) => void }) {
  const id = useId();
  const [choice, setChoice] = useState<Choice>('gift');
  const [lasts, setLasts] = useState<(typeof TIMES)[number]['id']>('7d');
  const [opens, setOpens] = useState<(typeof OPENS)[number]>('10');
  // "Make it 30 days" goes away once pressed: the focus moves to the 30 days it chose, not to the page.
  const ownRef = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!moved) return;
    ownRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    setMoved(false);
  }, [moved]);
  const own = (l: typeof lasts, o: typeof opens): LinkLimitsInput => ({ lasts: l, opens: o === 'any' ? null : (Number(o) as 1 | 3 | 5 | 10 | 20) });
  const limitsOf = (c: Choice): LinkLimitsInput => (c === 'gift' ? { lasts: 'celebration', opens: 20 } : c === 'quick' ? { lasts: '24h', opens: 5 } : own(lasts, opens));
  const pick = (c: Choice) => { setChoice(c); onChange(limitsOf(c)); };
  // Until slice 7.2 lets the maker pick the celebration: the day it ends, and a word when that comes before one of the
  // person's celebrations in the next 30 days (a quick look ends early on purpose).
  const limits = limitsOf(choice);
  const last = lastDay(limits, usual);
  const before = choice === 'quick' ? undefined : usual.soon.find((c) => c.day > last);
  /** A later end: 30 days, which reaches every celebration in the next 30 days, as often as it opens now. */
  const later = () => {
    const o = choice === 'own' ? opens : '20';
    setChoice('own'); setLasts('30d'); setOpens(o); onChange(own('30d', o)); setMoved(true);
  };
  const option = (c: Choice, title: string, sub: string) => (
    <label className="ks-choice">
      <input type="radio" name={id} checked={choice === c} onChange={() => pick(c)} />
      <span><b>{title}</b><span>{sub}</span></span>
    </label>
  );
  return (
    <fieldset className="ks-choices">
      <legend>{t('links.howLong')}</legend>
      {option('gift', t('links.gift'), usual.celebration ? t('links.giftSub', { day: throughDay(usual.day), celebration: usual.celebration }) : t('links.giftSubNoCelebration', { day: throughDay(usual.day) }))}
      {option('quick', t('links.quick'), t('links.quickSub'))}
      {choice === 'quick' && <p className="ks-choice-note">{t('links.quickNote')}</p>}
      {option('own', t('links.own'), t('links.ownSub'))}
      {choice === 'own' && <div className="ks-choice-own" ref={ownRef}>
        <p>{t('links.worksFor')}</p>
        <Chips label={t('links.howLong')} value={lasts} options={TIMES.map((x) => ({ id: x.id, label: t(x.label) }))} onChange={(v) => { setLasts(v); onChange(own(v, opens)); }} />
        <p>{t('links.opensLabel')}</p>
        <Chips label={t('links.howOften')} value={opens} options={OPENS.map((o) => ({ id: o, label: o === 'any' ? t('links.anyNumber') : o === '1' ? t('links.once') : t('links.times', { n: Number(o) }) }))} onChange={(v) => { setOpens(v); onChange(own(lasts, v)); }} />
        <p className="ks-choice-note">{t('links.worksUntil', { day: endsIn(limits, usual) })}</p>
      </div>}
      {before && <div className="ks-link-before">
        <Notice>{t('links.endsBefore', { name: before.name, day: longDay(before.day) })}</Notice>
        <button type="button" className="btn btn-sm" onClick={later}>{t('links.laterEnd')}</button>
      </div>}
    </fieldset>
  );
}
const USUAL: LinkLimitsInput = { lasts: 'celebration', opens: 20 };

/** The language a new link opens in, by default the maker's own (ADR 0015): the page's, a development pseudo-locale as English. */
const ownLanguage = (): Language => { const l = language(); return l === 'pseudo' ? 'en' : l; };

/**
 * The language a link's page opens in and the currency its prices are read in (slice 2.5): on making it, two boxes; on
 * its row, the same two, each saved as soon as it is chosen (`save`). The guest can change both on their page.
 */
function Reading({ value, onChange, save }: { value: LinkReadingInput; onChange?: (v: LinkReadingInput) => void; save?: (v: LinkReadingInput) => Promise<unknown> }) {
  const id = useId();
  const family = useContext(HouseholdContext)?.household.currency ?? null;
  const currencies = currencyOptions(value.currency ?? null, locale());
  const box = (which: 'language' | 'currency', label: string, current: string, options: React.ReactNode, hint?: string) => {
    const read = (v: string): LinkReadingInput => ({ [which]: v || null });
    return (
      <Field label={label} id={`${id}-${which}`} hint={hint}>
        {save
          ? <SavingSelect id={`${id}-${which}`} value={current} describedBy={hint ? `${id}-${which}-hint` : undefined} save={(v) => save(read(v))}>{options}</SavingSelect>
          : <select className="select" id={`${id}-${which}`} value={current} aria-describedby={hint ? `${id}-${which}-hint` : undefined} onChange={(e) => onChange?.({ ...value, ...read(e.target.value) })}>{options}</select>}
      </Field>
    );
  };
  return (
    <div className="ks-link-reading">
      {box('language', t('links.language'), value.language ?? '', <><option value="">{t('links.languageNone')}</option>{languageOptions()}</>, t('links.languageHint'))}
      {box('currency', t('account.pricesIn'), value.currency ?? '', <>
        <option value="">{family ? t('account.pricesInFamily', { currency: family }) : t('account.pricesInFamilyUnset')}</option>
        {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
      </>)}
    </div>
  );
}

/** Making a share link, or keeping one longer: how long and how often, then (a new one) its address, once. */
function LinkSheet({ open, onClose, name, personId, usual, keep, onDone }: {
  open: boolean; onClose: () => void; name: string; personId: string; usual: ShareUntil; keep?: GuestLink; onDone: () => void;
}) {
  const id = useId();
  const [label, setLabel] = useState('');
  const [limits, setLimits] = useState(USUAL);
  const [reading, setReading] = useState<LinkReadingInput>({ language: ownLanguage(), currency: null });
  const [made, setMade] = useState<GuestLinkMade | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  useEffect(() => { if (open) { setLabel(''); setLimits(USUAL); setReading({ language: ownLanguage(), currency: null }); setMade(null); setError(null); } }, [open]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return;
    setError(null);
    try {
      if (keep) { await api(`/links/${keep.id}/keep`, { method: 'POST', body: limits }); onClose(); toast({ text: t('toast.linkKept', { label: keep.label }) }); }
      else { const m = await api<GuestLinkMade>(`/people/${personId}/links`, { method: 'POST', body: { label: label.trim(), ...limits, ...reading } }); setMade(m); toast({ text: t('toast.linkMade', { label: m.link.label }) }); }
      onDone();
    } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={made ? t('links.madeTitle', { label: made.link.label }) : keep ? t('links.keepTitle', { label: keep.label }) : t('links.newTitle', { name })}
      sub={made || !keep ? undefined : t('links.keepSub')}>
      {made ? <ul className="ks-made-only"><MadeWords made={made} /></ul> : (
        <form className="ks-stack" onSubmit={(e) => void save(e)} noValidate>
          {!keep && <Field label={t('links.whoFor')} id={`${id}-l`}><input className="input" id={`${id}-l`} maxLength={60} placeholder={t('links.whoForPlaceholder')} value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" /></Field>}
          {open && <Limits usual={usual} onChange={setLimits} />}
          {!keep && <Reading value={reading} onChange={setReading} />}
          {error && <Notice kind="error">{error}</Notice>}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || (!keep && !label.trim())}>{t(keep ? 'links.keepLonger' : 'links.make')}</button>
        </form>
      )}
    </Sheet>
  );
}

/** Where a link stands, in a line: ended, asked for, or how much is left. */
function stands(l: GuestLink, me?: string): string {
  if (l.revokedAt) {
    const when = ago(l.revokedAt);
    const line = !l.revokedBy ? t('links.stopped', { when }) : l.revokedBy.id === me ? t('links.stoppedByYou', { when }) : t('links.stoppedBy', { when, name: l.revokedBy.name });
    // What its guest still holds: stopping frees what they only said they'd get, and a bought one keeps nobody's name,
    // but a claim a draw still covers (or one on a wish waiting for a parent) stays theirs.
    return l.holds ? `${line} · ${t('links.stillTaken', { n: l.holds })}` : line;
  }
  if (l.askedOn) return t('links.asked', { when: ago(l.askedOn) });
  if (l.ended) return [l.ended === 'time' ? t('links.endedAgo', { when: ago(new Date(Date.parse(l.endsAt!) - 1).toISOString()) }) : t('links.opensUsed', { n: l.maxOpens ?? 0 }), l.holds ? t('links.stillTaken', { n: l.holds }) : null].filter(Boolean).join(' · ');
  if (l.kind === 'draw') return t('links.untilDay', { day: l.lastDay ? throughDay(l.lastDay, mediumDate) : mediumDate(l.createdAt) });
  return [l.endsAt ? t('links.untilDay', { day: until(l.endsAt) }) : t('links.noEnd'), l.maxOpens ? t('links.opensLeft', { left: l.maxOpens - l.opensUsed, max: l.maxOpens }) : null].filter(Boolean).join(' · ');
}

/** The open links the caller manages, filtered (one person's, one celebration's, or all). */
export function LinksList({ title, filter, make, footer, plain, share, onAsked }: {
  title: string; filter?: (l: GuestLink) => boolean; footer?: string;
  /** Told, each time the list is read, whether a guest asked for a new address to a link still standing (slice 4.9). */
  onAsked?: (asked: boolean) => void;
  /** In a section that names it already: the list without its own heading. */
  plain?: boolean;
  /** Making a draw link: its field's label and where it goes. */
  make?: { label: string; url: string; button: string };
  /** Making a share link: whose wishes, and until when it usually works. */
  share?: { personId: string; name: string; usual: ShareUntil };
}) {
  const id = useId();
  const ask = useConfirm();
  const household = useContext(HouseholdContext)?.household;
  const off = household?.guestLinks === false;
  const [links, setLinks] = useState<GuestLink[] | null>(null);
  const shown = useRef(false);
  /** The address just made, and where: under a link's row (a new address) or under the field ('new'). */
  const [made, setMade] = useState<{ at: string; made: GuestLinkMade } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [keeping, setKeeping] = useState<{ link: GuestLink; open: boolean } | null>(null);
  /** The row whose actions show; one that ended or was asked for shows them by itself. */
  const [at, setAt] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const next = (await api<GuestLinks>('/links')).links.filter(filter ?? (() => true));
      if (shown.current) rows(() => setLinks(next)); else setLinks(next);
      shown.current = true;
    } catch (e) { setError(message(e)); }
  }, [filter]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (links) onAsked?.(links.some((l) => !l.revokedAt && Boolean(l.askedOn))); }, [links, onAsked]);
  const run = async (f: () => Promise<unknown>) => { setError(null); try { await f(); await load(); } catch (e) { setError(message(e)); } };
  const me = household?.me.id;
  /** Whose wishes (or draw) it shares, where the list does not say it already, and who made it. */
  const whose = (l: GuestLink) => [
    share || make ? null : l.kind === 'share' ? t('links.wishesOf', { name: l.person?.name ?? t('person.someone') }) : l.celebration ? t('links.drawOf', { name: l.celebration.name }) : t('links.aDraw'),
    !l.madeBy ? null : l.madeBy.id === me ? t('links.byYou') : t('links.by', { name: l.madeBy.name }),
  ].filter(Boolean).join(' · ');
  const more = (l: GuestLink) => [
    !l.openedAt ? t('links.notOpened') : l.guestName && l.guestName !== l.label ? t('links.openedAs', { when: ago(l.openedAt), name: l.guestName }) : t('links.opened', { when: ago(l.openedAt) }),
    l.secondOpenedAt ? t('links.secondDevice', { when: ago(l.secondOpenedAt) }) : null,
    !l.reissuedAt ? null : l.reissueCount > 1 ? t('links.newAddressCount', { when: ago(l.reissuedAt), n: l.reissueCount }) : t('links.newAddress', { when: ago(l.reissuedAt) }),
    t('links.made', { day: day(l.createdAt) }),
  ].filter(Boolean).join(' · ');
  const address = async (l: GuestLink) => {
    if (!(await ask({ title: t('links.addressTitle', { label: l.label }), body: t('links.addressBody', { label: l.label }), confirm: t('links.addressYes'), dismiss: t('links.notNow') }))) return;
    void run(async () => { setMade({ at: l.id, made: await api<GuestLinkMade>(`/links/${l.id}/address`, { method: 'POST' }) }); toast({ text: t('toast.addressMade', { label: l.label }) }); });
  };
  const stop = async (l: GuestLink) => {
    const frees = l.kind === 'share' && l.holds ? ` ${t('links.stopFrees')}` : '';
    if (!(await ask({ title: t('links.stopTitle', { label: l.label }), body: t('links.stopBody') + frees, confirm: t('links.stopYes'), dismiss: t('links.keepIt'), destructive: true }))) return;
    void run(async () => { await api(`/links/${l.id}`, { method: 'DELETE' }); setLanding(l.id); setStoppedHere(true); });
  };
  /** A link stopped from this list: the section stays, with the stopped row to land on, until the page is left. */
  const [stoppedHere, setStoppedHere] = useState(false);
  // A stopped row loses its Stop button (the one the question gives the focus back to) and moves below the links that
  // stand: the focus goes to the row itself, once the list shows it stopped and the question has left (a modal's page
  // takes no focus until then).
  const [landing, setLanding] = useState<string | null>(null);
  useEffect(() => {
    if (!landing || !links?.find((x) => x.id === landing)?.revokedAt) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const land = () => {
      const row = document.querySelector<HTMLElement>(`li[data-row="${landing}"] .ks-link-row`);
      row?.focus();
      const lost = document.activeElement === document.body || Boolean(document.activeElement?.closest('dialog'));
      if (row && document.activeElement !== row && lost && ++tries < 20) timer = setTimeout(land, 50);
      else setLanding(null);
    };
    land();
    return () => clearTimeout(timer);
  }, [landing, links]);
  // A stopped link is history: below the ones that still stand; both newest made first, as the server lists them.
  const listed = links && [...links.filter((l) => !l.revokedAt), ...links.filter((l) => l.revokedAt)];
  // Where the edge lets no guest in, a person's "Shared by link" shows only while a link still stands (to stop it), or
  // to say the list could not be read. Stopping the last one keeps it until the page is left: the stopped row says the
  // stop happened and takes the focus, which would otherwise fall to the page.
  if (share && off && !error && !stoppedHere && !links?.some((l) => !l.revokedAt)) return null;
  return (
    <>
      <Group title={plain ? undefined : title} label={plain ? title : undefined} footer={footer}>
        {links?.length === 0 && !make && !share && <li className="row"><span className="row-sub">{t('links.none')}</span></li>}
        {listed?.map((l) => {
          const stopped = Boolean(l.revokedAt);
          const calls = !stopped && Boolean(l.ended || l.askedOn);
          const open = calls || at === l.id;
          const by = whose(l);
          return [
            <li key={l.id} className={`row ks-link${stopped ? ' is-stopped' : ''}`} data-row={l.id}>
              <button type="button" className="ks-link-row" aria-expanded={open} disabled={calls} onClick={() => setAt(open ? null : l.id)}>
                <span className="row-title wrap">{l.label}</span>
                {by && <span className="row-sub wrap">{by}</span>}
                <span className={`row-sub wrap${l.askedOn && !stopped ? ' is-asked' : ''}`}>{stands(l, me)}</span>
              </button>
              {open && <>
                <p className="row-sub wrap">{more(l)}</p>
                {/* never throws: a failed save says why under the list, and the box goes back to what is saved */}
                {!stopped && <Reading value={{ language: l.language ?? null, currency: l.currency ?? null }} save={async (v) => {
                  setError(null);
                  try {
                    const next = await api<GuestLink>(`/links/${l.id}`, { method: 'PATCH', body: v });
                    setLinks((xs) => xs && xs.map((x) => (x.id === next.id ? next : x)));
                    toast({ text: t('links.readingSaved', { label: l.label }) });
                  } catch (e) { setError(message(e)); }
                }} />}
                {!stopped && <span className="ks-link-actions">
                  {l.kind === 'share' && l.until && !off && <button type="button" className={`btn btn-sm${l.askedOn ? ' btn-primary' : ''}`} onClick={() => setKeeping({ link: l, open: true })}>{rich('links.keepLongerFor', { label: l.label }, SR)}</button>}
                  {!off && <button type="button" className="btn btn-sm" onClick={() => void address(l)}>{rich('links.newAddressFor', { label: l.label }, SR)}</button>}
                  <button type="button" className="btn btn-sm btn-destructive" onClick={() => void stop(l)}>{rich('links.stopFor', { label: l.label }, SR)}</button>
                </span>}
              </>}
            </li>,
            made?.at === l.id ? <MadeWords key={`${l.id}-made`} made={made.made} /> : null,
          ];
        })}
        {(make || share) && off && <li className="row"><span className="row-sub wrap">{t('links.off', { edge: household?.edgeName ?? DEFAULT_EDGE_NAME })}</span></li>}
        {share && !off && <AddRow label={t('links.makeRow')} icon="plus" onClick={() => setMaking(true)} />}
        {make && !off && (
          <li className="row">
            <form className="row-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { const m = await api<GuestLinkMade>(make.url, { method: 'POST', body: { name: text.trim(), language: ownLanguage() } }); setMade({ at: 'new', made: m }); setText(''); toast({ text: t('toast.linkMade', { label: m.link.label }) }); }); }}>
              <label className="sr-only" htmlFor={`${id}-l`}>{make.label}</label>
              <input className="input" id={`${id}-l`} maxLength={60} placeholder={make.label} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!text.trim()}>{make.button}</button>
            </form>
          </li>
        )}
        {made?.at === 'new' && <MadeWords made={made.made} />}
      </Group>
      {error && <Notice kind="error">{error}</Notice>}
      {share && <LinkSheet open={making} onClose={() => setMaking(false)} name={share.name} personId={share.personId} usual={share.usual} onDone={() => void load()} />}
      {keeping && <LinkSheet open={keeping.open} onClose={() => setKeeping({ ...keeping, open: false })} name={keeping.link.person?.name ?? ''} personId={keeping.link.person?.id ?? ''} usual={keeping.link.until!} keep={keeping.link} onDone={() => void load()} />}
    </>
  );
}

/** Share links to someone else's wishes, on their page (another grown-up; for a kid, a parent): the ones you made. */
export function ShareLinks({ personId, name, usual, onAsked }: { personId: string; name: string; usual: ShareUntil | null; onAsked?: (asked: boolean) => void }) {
  const filter = useCallback((l: GuestLink) => l.kind === 'share' && l.person?.id === personId, [personId]);
  return (
    <LinksList title={t('links.shared')} filter={filter} onAsked={onAsked}
      footer={t('links.sharedFoot', { name })}
      share={{ personId, name, usual: usual ?? { day: '', celebration: null, soon: [] } }} />
  );
}

/** A celebration's personal draw links, for its host. */
export function DrawGuests({ celebrationId }: { celebrationId: string }) {
  const filter = useCallback((l: GuestLink) => l.kind === 'draw' && l.celebration?.id === celebrationId, [celebrationId]);
  return (
    <LinksList title={t('links.cousins')} filter={filter}
      footer={t('links.cousinsFoot')}
      make={{ label: t('links.guestName'), url: `/celebrations/${celebrationId}/guests`, button: t('links.invite') }} />
  );
}
