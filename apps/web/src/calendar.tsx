// Keepsake in the person's own calendar: the family's year at a link their calendar follows (one per grown-up, shown once,
// theirs to replace and stop), and one celebration added once. The two differ in one thing, said where either is
// chosen: a followed one moves by itself. Where the edge lets no calendar in (household.calendarLinks), no link is made.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, message, saveGuestFile, type CalendarLink, type CalendarLinkMade, type CalendarShows } from './api';
import { dateTime, timeZone } from './format';
import { appleLink, googleEvent, googleFollow, type OneEvent } from './calendar-links';
import { useHousehold } from './household';
import { Icon } from './icons';
import { Level, Notice, Sheet, Switch, useBusy, useConfirm } from './ui';
import { rich, t, useLocale } from './i18n';

const FIRST: CalendarShows = { celebrations: true, birthdays: true, giftDays: false };

function Shows({ value, onChange, disabled }: { value: CalendarShows; onChange: (v: CalendarShows) => void; disabled?: boolean }) {
  const warn = useRef<HTMLParagraphElement>(null);
  const before = useRef(value.giftDays);
  // Just switched on: its warning comes into view, above the bar at the bottom.
  useEffect(() => { if (value.giftDays && !before.current) warn.current?.scrollIntoView({ block: 'nearest' }); before.current = value.giftDays; }, [value.giftDays]);
  return (
    <div className="ks-cal-shows">
      <Switch label={t('calendar.showCelebrations')} hint={t('calendar.showCelebrationsHint')} checked={value.celebrations} disabled={disabled} onChange={(celebrations) => onChange({ ...value, celebrations })} />
      <Switch label={t('calendar.showBirthdays')} hint={t('calendar.showBirthdaysHint')} checked={value.birthdays} disabled={disabled} onChange={(birthdays) => onChange({ ...value, birthdays })} />
      <Switch label={t('calendar.showGiftDays')} hint={t('calendar.showGiftDaysHint')} checked={value.giftDays} disabled={disabled} onChange={(giftDays) => onChange({ ...value, giftDays })} />
      {value.giftDays && <p ref={warn} className="ks-cal-warn" role="status">{t('calendar.giftDaysWarn')}</p>}
    </div>
  );
}

/** A way into a calendar: a link to where it opens. */
function Way({ href, title, sub, out, icon = 'chevronRight' }: { href: string; title: string; sub: string; out?: boolean; icon?: 'chevronRight' | 'file' }) {
  return <a className="ks-cal-way" href={href} {...(out ? { target: '_blank', rel: 'noreferrer' } : {})}><span><b>{title}</b><small>{sub}</small></span><Icon name={icon} /></a>;
}

/** The year's button, and the sheet it opens. */
export function YearInCalendar() {
  useLocale();
  const { me, household } = useHousehold();
  const can = me.role !== 'kid' && household.calendarLinks;
  const [link, setLink] = useState<CalendarLink['link'] | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => api<CalendarLink>('/calendar').then((x) => setLink(x.link), () => undefined), []);
  useEffect(() => { if (can) void load(); }, [can, load]);
  if (!can || link === undefined) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => { setOpen(true); void load(); }}>{t(link ? 'calendar.inYours' : 'calendar.toYours')}</button>
      <Sheet full title={t('calendar.title')} open={open} onClose={() => setOpen(false)}><Follow link={link} setLink={setLink} /></Sheet>
    </>
  );
}

function Follow({ link, setLink }: { link: CalendarLink['link']; setLink: (l: CalendarLink['link']) => void }) {
  const ask = useConfirm();
  const [shows, setShows] = useState<CalendarShows>(FIRST);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const run = async (f: () => Promise<void>) => {
    if (!guard.start()) return;
    setError(null);
    try { await f(); } catch (e) { setError(message(e)); } finally { guard.end(); }
  };
  const make = (v: CalendarShows) => run(async () => {
    const made = await api<CalendarLinkMade>('/calendar', { method: 'POST', body: v });
    setCopied(false); setStopped(false); setUrl(made.url); setLink(made.link);
  });
  const wrong = error && <Notice kind="error">{error}</Notice>;

  if (url) {
    return (
      <div className="ks-step">
        <h3 className="ks-step-title">{t('calendar.ready')}</h3>
        <p className="ks-step-sub">{t('calendar.where')}</p>
        <div className="ks-cal-ways">
          <Way href={appleLink(url)} title={t('calendar.apple')} sub={t('calendar.appleSub')} />
          <Way href={googleFollow(url)} title={t('calendar.google')} sub={t('calendar.googleFollowSub')} out />
        </div>
        <div className="ks-cal-link">
          <code>{url}</code>
          <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => undefined)}>{rich(copied ? 'calendar.copied' : 'calendar.copy', {}, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button>
        </div>
        <p className="ks-step-sub">{t('calendar.secret')}</p>
        <p className="ks-step-sub">{t('calendar.moves')}</p>
        <button type="button" className="btn ks-cal-done" onClick={() => setUrl(null)}>{t('calendar.done')}</button>
      </div>
    );
  }
  if (link) {
    const now = { celebrations: link.celebrations, birthdays: link.birthdays, giftDays: link.giftDays };
    return (
      <div className="ks-step">
        <h3 className="ks-step-title">{t('calendar.inYours')}</h3>
        <p className="ks-step-sub">{link.lastReadAt ? t('calendar.lastRead', { when: dateTime(link.lastReadAt) }) : t('calendar.neverRead')}</p>
        <Shows value={now} disabled={busy} onChange={(v) => void run(async () => setLink((await api<CalendarLink>('/calendar', { method: 'PUT', body: v })).link))} />
        {wrong}
        <div className="ks-cal-ends">
          <button type="button" className="btn" disabled={busy} onClick={async () => {
            if (await ask({ title: t('calendar.newTitle'), body: t('calendar.newBody'), confirm: t('calendar.newYes'), dismiss: t('calendar.newNo') })) void make(now);
          }}>{t('calendar.newLink')}</button>
          <button type="button" className="btn btn-destructive" disabled={busy} onClick={async () => {
            if (await ask({ title: t('calendar.stopTitle'), body: t('calendar.stopBody'), confirm: t('calendar.stopYes'), dismiss: t('calendar.stopNo'), destructive: true })) {
              void run(async () => { await api('/calendar', { method: 'DELETE' }); setShows(now); setStopped(true); setLink(null); });
            }
          }}>{t('calendar.stop')}</button>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="ks-step">
        <h3 className="ks-step-title">{t('calendar.what')}</h3>
        {stopped && <p className="ks-step-sub" role="status">{t('calendar.stopped')}</p>}
        <Shows value={shows} disabled={busy} onChange={setShows} />
        <p className="ks-step-sub">{t('calendar.follows')}</p>
      </div>
      <Level error={wrong}>
        <button type="button" className="ks-cta" disabled={busy || !(shows.celebrations || shows.birthdays || shows.giftDays)} aria-busy={busy} onClick={() => void make(shows)}><span>{t('calendar.make')}</span></button>
      </Level>
    </>
  );
}

/** One celebration, once: on its page and, for a guest, on their draw's. */
export function AddToCalendar({ event, file, yearly, guest, label, className = 'ks-cal-add' }: {
  event: OneEvent;
  /** The button's words ("Add to calendar") and class (the hero's white one), where another place needs others. */
  label?: string;
  className?: string;
  /** Its file: where the browser opens it (a guest's is fetched, since their requests name their link). */
  file?: string;
  /** It comes every year, on this day of its own: offered as such. */
  yearly?: { date: string; hint: string };
  guest?: boolean;
}) {
  useLocale();
  const [open, setOpen] = useState(false);
  const [every, setEvery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const what: OneEvent = every && yearly ? { ...event, date: yearly.date, time: null, yearly: true } : event;
  return (
    <>
      <button type="button" className={className} onClick={() => { setError(null); setOpen(true); }}>{label ?? t('calendar.add')}</button>
      <Sheet title={t('calendar.addTitle', { name: event.name })} open={open} onClose={() => setOpen(false)}>
        {yearly && <div className="ks-cal-every"><Switch label={t('calendar.everyYear')} hint={yearly.hint} checked={every} onChange={setEvery} /></div>}
        <div className="ks-cal-ways">
          {file ? <Way href={`${file}${every ? '?every=year' : ''}`} title={t('calendar.file')} sub={t('calendar.fileSub')} icon="file" />
            : <button type="button" className="ks-cal-way" onClick={() => void saveGuestFile('/guest/event.ics', 'celebration.ics').catch((e: unknown) => setError(message(e)))}><span><b>{t('calendar.file')}</b><small>{t('calendar.fileSub')}</small></span><Icon name="file" /></button>}
          <Way href={googleEvent(what, timeZone())} title={t('calendar.google')} sub={t('calendar.googleSub')} out />
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <p className="ks-step-sub">{t('calendar.once')}{guest ? '' : ` ${t('calendar.followYear', { tab: t('tab.year'), button: t('calendar.toYours') })}`}</p>
      </Sheet>
    </>
  );
}
