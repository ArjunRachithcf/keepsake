// Family settings, for admins (spec §4, board 5b; the path stays /household): the currency, the time zone (set on the
// server) and the name of the household's place that clock times give (ADR 0017), the countries whose public holiday
// calendars festivals' dates come from (slice 6.2c), the people (each row opens their
// page and sums them up, with where they live, when they last opened Keepsake and, where an action is missing, why;
// kids' parents, one-time sign-in links shown right under whom they are for, signing out and resetting passkeys; "Add
// someone", slice 4.4: a child, or a grown-up who signs in, standalone with their link and under HomersLab through the
// edge's invitation when it gives its address), the circles that decide who sees whom (slice 4.2), every
// guest link, and the sheet's one-time import.
// Removing someone is on their own page, which their row opens.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { HOLIDAY_COUNTRIES, MAX_HOLIDAY_COUNTRIES } from '@keepsake/contracts';
import { api, DEFAULT_EDGE_NAME, message, type Celebration, type Household, type OneTimeLink, type PasskeyReset, type Person } from '../api';
import { BirthdayForm } from '../birthday';
import { useFreshSignIn } from '../fresh';
import { batchClock, birthdayText, countryName, dateTime, day, weekdayDate, zoneName } from '../format';
import { decidersOf, parentNames, roleLabel, useHousehold } from '../household';
import { ImportWizard, SHEET } from '../import';
import { LinksList } from '../links';
import { Icon } from '../icons';
import { AddRow, Avatar, Check, Link, MadeLink, Notice, PageHead, SR, Sheet, TopLine, useConfirm } from '../ui';
import { toast } from '../toast';
import { language, locale, rich, t, useLocale } from '../i18n';
import { withEdgeLanguage } from '../edge-language';
import { currencyOptions } from '../account';
import { OddPrices } from '../odd-prices';
import { CirclesSection, keepsWhom } from '../circles';
import { useParentTick } from '../parents';
import { AddSomeone } from '../someone';

function Sec({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="sec" aria-labelledby={id}>
      <div className="sec-head"><h2 id={id}>{title}</h2>{sub && <p>{sub}</p>}</div>
      <div className="sec-body">{children}</div>
    </section>
  );
}

/**
 * What changing the currency does (slice 3.4, ADR 0016): every amount keeps the currency it has (`n` of them, those the
 * admin sees in the one it was), and only new prices and draw budgets start in the new one. Nothing is converted or
 * relabelled, so currencies with other cents (CHF and JPY) need no word of their own.
 */
export function currencyChange(n: number, before: string, after: string): string {
  return t('currency.changeBody', { n, before, after });
}

/**
 * The line under someone's name on Family settings (slice 1.12): "Kid · no account · Parents: Anne · lives in Reykjavík
 * · birthday 3 May 2018" (where they live from their home's place, slice 4.4). No account: standalone, no passkey yet; under HomersLab, a kid added here (the one person an admin may remove
 * there, `canRemove`), whom the edge does not know.
 */
export function personSummary(p: Person, h: Pick<Household, 'me' | 'people' | 'mode'>): string {
  const account = p.kept ? t('settings.noAccount') : h.mode === 'standalone' ? t(p.signsIn ? 'settings.passkey' : 'settings.noAccount')
    : p.role === 'kid' && p.canRemove ? t('settings.noAccount') : null;
  // a kept grown-up's keepers (slice 4.5), as a kid's parents are named
  const keepers = p.role === 'kid' || !p.kept ? null : p.managers.length ? t('kept.line', { names: parentNames(p.managers, h.me.id, h, t('parents.you')) }) : t('kept.lineAdmins');
  // the parents as `decidersOf` has them: one chosen who has since become a kid is no parent (as on the kid's page)
  const ids = p.role === 'kid' ? decidersOf(p, h.people).ids : [];
  const parents = p.role !== 'kid' ? null : !p.managers.length ? t('parents.none')
    : ids.length ? t('parents.line', { names: parentNames(ids, h.me.id, h, t('parents.you')) }) : t('parents.noneLeft');
  // where they live, from their home's place (slice 4.4)
  const lives = p.livesIn ? t('settings.livesIn', { place: p.livesIn }) : null;
  return [roleLabel(p), account, parents, keepers, lives, p.birthday ? t('settings.birthday', { date: birthdayText(p.birthday) }) : null].filter(Boolean).join(' · ');
}

/**
 * Why someone's row has no birthday button, in words that stay true when kids act alone (slice 1.12, before 4.6): a
 * grown-up sets their own; a kid's is changed on the kid's page, by no one named (the kid may too). Where every parent
 * chosen has since become a kid (`decidersOf` names none), no grown-up may, the admins included (`managesKid`), until
 * parents are chosen again. Null where the reader sets it.
 */
export function birthdayWhy(p: Person, h: Pick<Household, 'me' | 'people'>): string | null {
  if (p.setsBirthday) return null;
  // someone without an account has never opened Keepsake: they add it once they sign in, not "next"
  if (p.role !== 'kid') return t(p.birthday ? 'settings.birthdayTheirs' : p.signsIn === false ? 'settings.birthdayFirst' : 'settings.birthdayLater', { name: p.name });
  const left = p.managers.length > 0 && !decidersOf(p, h.people).ids.length;
  return t(left ? 'settings.birthdayNoParents' : 'settings.birthdayParents', { kid: p.name });
}

export function HouseholdPage() {
  const { household, me, reload } = useHousehold();
  const lang = useLocale().language;
  const ask = useConfirm();
  const freshly = useFreshSignIn();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  /**
   * What appears under one person's row: their new sign-in link, or what a reset is waiting for. The note is written
   * when it is drawn (`say`), so it follows the reader's language if they switch while it shows.
   */
  const [under, setUnder] = useState<{ person: string; link?: OneTimeLink; say?: () => string } | null>(null);
  const [birthday, setBirthday] = useState<Person | null>(null);
  const [adding, setAdding] = useState(false);
  const [currency, setCurrency] = useState(household.currency ?? '');
  const [place, setPlace] = useState(household.placeName ?? '');
  const [links, setLinks] = useState<number | null>(null);
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const standalone = household.mode === 'standalone';
  // What signs people in under HomersLab, by the name its household gives it (KEEPSAKE_EDGE_NAME).
  const edge = household.edgeName ?? DEFAULT_EDGE_NAME;
  useEffect(() => { api<{ upcoming: Celebration[] }>('/celebrations').then((c) => setCelebrations(c.upcoming), () => undefined); }, []);
  // The links that still stand: a stopped one is history in the list below (slice 1.5).
  useEffect(() => { api<{ links: { revokedAt: string | null }[] }>('/links').then((l) => setLinks(l.links.filter((x) => !x.revokedAt).length), () => undefined); }, []);
  const run = async (f: () => Promise<unknown>) => {
    setError(null);
    try { await f(); await reload(); } catch (e) { setError(message(e)); }
  };
  const grownUps = household.people.filter((p) => p.role !== 'kid');
  const currencies = useMemo(() => currencyOptions(household.currency, locale()), [household.currency, lang]);

  /**
   * The household's currency (slices 1.4, 3.4): a code the browser knows, from a list. Changing it changes only what
   * new prices and draw budgets start in; the admin is told first how many amounts already here stay in the old one.
   * Choosing the first one asks nothing. With no amount the admin sees it still asks, with no number: the count leaves
   * out what they may not see (a group gift for their own wish), and asking only sometimes would tell them something is
   * there.
   */
  const saveCurrency = async () => {
    const before = household.currency;
    if (!currency || currency === before) return;
    const n = household.amounts ?? 0;
    if (before && !(await ask({
      title: t('currency.changeTitle', { code: currency }), body: currencyChange(n, before, currency),
      confirm: t('currency.changeYes', { code: currency }), dismiss: t('currency.changeNo', { code: before }),
    }))) { setCurrency(before); return; }
    void run(async () => { await api('/household', { method: 'PATCH', body: { currency } }); toast({ text: t('toast.currencySaved') }); });
  };

  /**
   * A kid's parents, one tick at a time (slice 1.4): asked first, then "Saved." (parents.tsx, which the kid's page uses
   * too, slice 4.4). A no leaves the page as it was: no reload, and an error already said stays said.
   */
  const tick = useParentTick();
  const tickParent = (kid: Person, g: Person, on: boolean) => void (async () => {
    try {
      if (!(await tick(kid, g, on))) return;
      setError(null);
      await reload();
    } catch (e) { setError(message(e)); }
  })();

  /** A one-time sign-in link; with one waiting, the new one ends it. */
  const invite = async (p: Person) => {
    if (p.invite && !(await ask({ title: t('signInLink.newTitle', { name: p.name }), body: t('signInLink.newBody'), confirm: t('signInLink.newYes'), dismiss: t('signInLink.notNow') }))) return;
    setUnder(null);
    try {
      const link = await freshly(() => api<OneTimeLink>(`/people/${p.id}/invites`, { method: 'POST' }));
      if (!link) return;
      setUnder({ person: p.id, link });
      await reload();
    } catch (e) {
      // message() leaves for the front door when the edge's session is gone (and says nothing): only a refusal is shown.
      if (message(e)) setUnder({ person: p.id, say: () => message(e) });
    }
  };
  const cancelInvite = async (p: Person) => {
    if (!(await ask({ title: t('signInLink.cancelTitle', { name: p.name }), body: t('household.cancelBody', { name: p.name }), confirm: t('signInLink.cancelYes'), dismiss: t('signInLink.keepIt'), destructive: true }))) return;
    void run(async () => { await api(`/people/${p.id}/invites`, { method: 'DELETE' }); setUnder(null); });
  };
  const signOutDevices = async (p: Person) => {
    if (!(await ask({ title: t('household.signOutTitle', { name: p.name }), body: t('household.signOutBody'), confirm: t('household.signOutYes'), dismiss: t('household.notNow') }))) return;
    void run(() => api(`/people/${p.id}/sessions/end`, { method: 'POST' }));
  };
  const reset = async (p: Person) => {
    if (!(await ask({
      title: t('household.resetTitle', { name: p.name }),
      body: t('household.resetBody', { name: p.name }),
      confirm: t('household.resetYes'), dismiss: t('household.notNow'), destructive: true,
    }))) return;
    void run(async () => {
      setUnder(null);
      const r = await api<PasskeyReset>(`/people/${p.id}/passkeys/reset`, { method: 'POST' });
      if (r.state === 'done') { setUnder({ person: p.id, link: await api<OneTimeLink>(`/people/${p.id}/invites`, { method: 'POST' }) }); return; }
      const from = () => ({ when: r.notBefore ? 'at' : 'tomorrow', from: r.notBefore ? dateTime(r.notBefore) : '', name: p.name });
      setUnder({ person: p.id, say: r.waitsFor === 'an_hour'
        ? () => t('household.resetApproved', { ...from(), admin: r.approvedBy?.name ?? t('household.anotherAdmin') })
        : () => t('household.resetAsked', from()) });
    });
  };

  return (
    <>
      <TopLine back={{ to: '/family', label: t('tab.family') }} />
      <PageHead title={t('family.settings')} sub={links === null ? t('settings.sub', { people: household.people.length }) : t('settings.subLinks', { people: household.people.length, links })} />
      {error && <Notice kind="error">{error}</Notice>}

      <div>
        <Sec title={t('currency.title')} sub={t('currency.sub')}>
          <ul className="group glass">
            <li className="row">
              <form className="row-form ks-currency-form" onSubmit={(e) => { e.preventDefault(); void saveCurrency(); }}>
                <label className="row-main" htmlFor={`${id}-cur`}><span className="row-title">{t('currency.label')}</span></label>
                <select className="select" id={`${id}-cur`} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {!household.currency && <option value="" disabled>{t('currency.unset')}</option>}
                  {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
                <button type="submit" className="btn btn-sm" disabled={!currency || currency === household.currency}>{t('household.save')}</button>
              </form>
            </li>
          </ul>
        </Sec>

        {household.oddPrices ? <OddPrices /> : null}

        <Sec title={t('household.clock')} sub={t('household.clockSub', { time: batchClock() })}>
          <ul className="group glass">
            <li className="row"><span className="row-main"><span className="row-title">{t('household.timeZone', { zone: household.timeZone })}</span></span></li>
            <li className="row">
              <form className="row-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api('/household', { method: 'PATCH', body: { placeName: place.trim() || null } }); toast({ text: t('toast.placeNameSaved') }); }); }}>
                <label className="row-main" htmlFor={`${id}-place`}><span className="row-title">{t('household.placeName')}</span></label>
                <input className="input" style={{ width: 140, flex: 'none' }} id={`${id}-place`} value={place} maxLength={60} placeholder={zoneName(household.timeZone)} autoComplete="off" onChange={(e) => setPlace(e.target.value)} aria-describedby={`${id}-place-hint`} />
                <button type="submit" className="btn btn-sm">{t('household.save')}</button>
              </form>
            </li>
          </ul>
          <p className="group-foot" id={`${id}-place-hint`}>{t('household.placeNameHint', { place: place.trim() || zoneName(household.timeZone) })}</p>
        </Sec>

        <Sec title={t('holidays.title')} sub={t('holidays.sub')}>
          <HolidayCountries holidays={household.holidays} onSaved={reload} onError={setError} />
        </Sec>

        <Sec title={t('household.people')} sub={standalone ? t('household.peopleSub') : t('household.peopleSubEdge', { edge })}>
          {/* one way to add anyone (slice 4.4): a child, or a grown-up who signs in (standalone with their link, under
              HomersLab through the edge's invitation) */}
          <ul className="group glass"><AddRow label={t('someone.title')} onClick={() => setAdding(true)} /></ul>
          {/* the edge's invitation stays a row of its own here too, as it was before the chooser */}
          {!standalone && household.inviteUrl && <InviteRow url={household.inviteUrl} edgeName={edge} />}
          <ul className="group glass lead-md ks-people">
            {household.people.map((p) => {
              const why = birthdayWhy(p, household);
              // what is done from here: a birthday the reader sets, and standalone a sign-in link, signing out, a reset
              const signsOut = standalone && p.id !== me.id && p.signsIn === true;
              const resets = standalone && p.signsIn === true && p.role !== 'admin';
              // one home for one's own birthday and the age shown (slice 4.8): "About you", which this row opens
              const setsBirthday = p.setsBirthday && p.id !== me.id;
              const buttons = setsBirthday || (standalone && p.signsIn === false) || signsOut || resets;
              return [
                <li key={p.id} data-row={p.id}>
                  {/* the row opens their page (Family › their name): removing them, and all else of theirs, is there */}
                  <Link to={`/family/${p.id}`} className="row row-link">
                    <span className="row-lead"><Avatar id={p.id} name={p.name} /></span>
                    <span className="row-main">
                      <span className="row-title">{p.id === me.id ? t('settings.you', { name: p.name }) : p.name}</span>
                      <span className="row-sub wrap">{personSummary(p, household)}</span>
                      {p.id !== me.id && (p.opened === 'recently' || p.opened === 'longAgo') && <span className="row-sub wrap">{t('settings.opened', { when: p.opened })}</span>}
                      {p.invite && <span className="row-sub wrap">{t('household.linkMade', { made: day(p.invite.createdAt), until: day(p.invite.expiresAt) })}</span>}
                      {why && <span className="row-sub wrap">{why}</span>}
                      {/* in no circle, they see only themselves until placed below (slice 4.2); an admin sees everyone */}
                      {household.circles && p.role !== 'admin' && p.circles?.length === 0 && <span className="row-sub wrap">{t('settings.noCircle', { name: p.name, kids: keepsWhom(p.id, household) })}</span>}
                      {standalone && p.role === 'admin' && p.signsIn && <span className="row-sub wrap">{t('settings.adminRecovers')}</span>}
                    </span>
                    <Icon name="chevronRight" className="icon row-chev" />
                  </Link>
                  {(p.role === 'kid' || buttons) && (
                    <div className="ks-row-tools">
                      {p.role === 'kid' && (
                        <fieldset className="ks-checks" aria-describedby={`${id}-${p.id}-parents`}>
                          <legend>{t('parents.title')}</legend>
                          <p className="row-sub wrap" id={`${id}-${p.id}-parents`}>{t('settings.parentsHint', { kid: p.name })}</p>
                          <span className="ks-checks-row">
                            {grownUps.map((g) => (
                              <Check key={g.id} label={g.id === me.id ? t('settings.you', { name: g.name }) : g.name} checked={p.managers.includes(g.id)} onChange={(on) => tickParent(p, g, on)} />
                            ))}
                          </span>
                        </fieldset>
                      )}
                      {buttons && (
                        <span className="ks-row-buttons">
                          {setsBirthday && (p.birthday
                            ? <button type="button" className="btn btn-sm" onClick={() => setBirthday(p)}>{t('person.changeBirthday')}<span className="sr-only"> ({p.name})</span></button>
                            : <button type="button" className="btn btn-sm btn-primary" onClick={() => setBirthday(p)}>{t('person.addBirthday', { name: p.name })}</button>)}
                          {standalone && <>
                            {p.signsIn === false && (
                              <button type="button" className={`btn btn-sm${p.invite ? '' : ' btn-primary'}`} onClick={() => void invite(p)}>
                                {rich(p.invite ? 'household.newLink' : 'household.makeLink', { name: p.name }, SR)}
                              </button>
                            )}
                            {p.signsIn === false && p.invite && <button type="button" className="btn btn-sm btn-destructive" onClick={() => void cancelInvite(p)}>{rich('household.cancelLink', { name: p.name }, SR)}</button>}
                            {signsOut && <button type="button" className="btn btn-sm" onClick={() => void signOutDevices(p)}>{rich('household.signOutDevices', { name: p.name }, SR)}</button>}
                            {resets && <button type="button" className="btn btn-sm" onClick={() => void reset(p)}>{rich('household.resetButton', { name: p.name }, SR)}</button>}
                          </>}
                        </span>
                      )}
                    </div>
                  )}
                </li>,
                under?.person === p.id && under.link ? (
                  <MadeLink key={`${p.id}-link`} indented title={t('signInLink.title', { name: p.name })} url={under.link.url}>
                    <p>{t('household.linkSend', { name: p.name, date: weekdayDate(under.link.expiresAt) })}</p>
                  </MadeLink>
                ) : under?.person === p.id && under.say ? (
                  <li key={`${p.id}-asked`} className="ks-made is-indented" role="status"><p>{under.say()}</p></li>
                ) : null,
              ];
            })}
          </ul>
          <p className="group-foot">{standalone ? t('settings.foot') : t('settings.footEdge', { edge })}</p>
        </Sec>

        {household.circles && <Sec title={t('circles.title')} sub={t('circles.sub')}>
          <CirclesSection />
        </Sec>}

        <Sec title={t('household.links')} sub={t('household.linksSub')}>
          <LinksList plain title={t('household.links')} />
        </Sec>

        <Sec title={t('household.import')} sub={t('household.importSub', { tab: SHEET.tab })}>
          <ImportWizard celebrations={celebrations} />
        </Sec>
      </div>
      <AddSomeone open={adding} onClose={() => setAdding(false)} onAdded={() => void reload()} />
      <Sheet title={t('household.birthdayOf', { name: birthday?.name ?? '' })} open={birthday !== null} onClose={() => setBirthday(null)}>
        {birthday && <BirthdayForm person={birthday} onDone={() => setBirthday(null)} />}
      </Sheet>
    </>
  );
}

/**
 * The public holiday calendars festivals' dates come from (slice 6.2c, ADR 0019): the server's country, set on the
 * server and read first, and those the admins add (Singapore for Deepavali, France for its Mother's Day), each removable, at
 * most `MAX_HOLIDAY_COUNTRIES`. Countries are named in the reader's language and listed in its order. With calendars
 * off on the server, only a line that says so: nothing is read, so there is nothing to add.
 */
export function HolidayCountries({ holidays, onSaved, onError }: { holidays: Household['holidays'] | undefined; onSaved: () => Promise<void>; onError: (e: string | null) => void }) {
  const id = useId();
  const lang = useLocale().language;
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const added = useMemo(() => holidays?.countries ?? [], [holidays]);
  const choices = useMemo(() => HOLIDAY_COUNTRIES.filter((c) => c !== holidays?.country && !added.includes(c))
    .map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name, locale())), [holidays, added, lang]);
  if (!holidays?.on) return <ul className="group glass"><li className="row"><span className="row-main"><span className="row-sub wrap">{t('holidays.off')}</span></span></li></ul>;
  const save = async (countries: string[]) => {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      await api('/household', { method: 'PATCH', body: { holidayCountries: countries } });
      setPick('');
      await onSaved();
      toast({ text: t('toast.holidaysSaved') });
    } catch (e) { onError(message(e)); } finally { setBusy(false); }
  };
  const full = added.length >= MAX_HOLIDAY_COUNTRIES;
  return (
    <>
      <ul className="group glass ks-holidays">
        {holidays.country && (
          <li className="row"><span className="row-main"><span className="row-title">{countryName(holidays.country)}</span><span className="row-sub wrap">{t('holidays.server')}</span></span></li>
        )}
        {added.map((c) => (
          <li className="row" key={c}>
            <span className="row-main"><span className="row-title">{countryName(c)}</span></span>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void save(added.filter((x) => x !== c))}>{rich('holidays.remove', { country: countryName(c) }, SR)}</button>
          </li>
        ))}
        {!holidays.country && !added.length && <li className="row"><span className="row-main"><span className="row-sub wrap">{t('holidays.none')}</span></span></li>}
        {!full && (
          <li className="row">
            <form className="row-form" onSubmit={(e) => { e.preventDefault(); if (pick) void save([...added, pick]); }}>
              <label className="row-main" htmlFor={`${id}-country`}><span className="row-title">{t('holidays.add')}</span></label>
              <select className="select" id={`${id}-country`} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="" disabled>{t('holidays.choose')}</option>
                {choices.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
              <button type="submit" className="btn btn-sm" disabled={!pick || busy}>{t('holidays.addButton')}</button>
            </form>
          </li>
        )}
      </ul>
      <p className="group-foot">{full ? `${t('holidays.max', { max: MAX_HOLIDAY_COUNTRIES })} ` : ''}{t('holidays.foot')}</p>
    </>
  );
}

/**
 * HomersLab: people join at the edge (KEEPSAKE_INVITE_URL), another site, so it opens in a new tab, asking the edge's
 * flow page for the admin's language (slice 2.5).
 */
export function InviteRow({ url, edgeName = DEFAULT_EDGE_NAME }: { url: string; edgeName?: string }) {
  return (
    <ul className="group glass">
      <li>
        <a className="row row-link row-action" href={withEdgeLanguage(url, language())} target="_blank" rel="noopener noreferrer">
          <span className="row-lead" style={{ color: 'var(--accent)' }}><Icon name="plus" className="icon icon-md" /></span>
          <span className="row-main"><span className="row-label">{t('household.invite')}</span><span className="row-sub">{t('household.inviteSub', { edge: edgeName })}</span></span>
          <Icon name="external" className="icon row-chev" />
        </a>
      </li>
    </ul>
  );
}
