// Family settings, for admins (spec §4, board 5b; the path stays /household): the currency, the time zone (set on the
// server) and the name of the household's place that clock times give (ADR 0017), the people (each row opens their
// page and sums them up, with when they last opened Keepsake and, where an action is missing, why; kids' parents,
// one-time sign-in links shown right under whom they are for, signing out and resetting passkeys; under HomersLab
// inviting someone at the edge, when it gives its address), every guest link, and the sheet's one-time import.
// Removing someone is on their own page, which their row opens.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { api, DEFAULT_EDGE_NAME, message, refused, type Celebration, type Household, type OneTimeLink, type PasskeyReset, type Person } from '../api';
import { BirthdayForm } from '../birthday';
import { AddChild } from '../child';
import { useFreshSignIn } from '../fresh';
import { batchClock, birthdayText, dateTime, day, fractionDigits, money, weekdayDate, zoneName } from '../format';
import { decidersOf, parentNames, roleLabel, useHousehold } from '../household';
import { ImportWizard } from '../import';
import { LinksList } from '../links';
import { Icon } from '../icons';
import { AddRow, Avatar, Check, Link, MadeLink, Notice, PageHead, Sheet, TopLine, useConfirm } from '../ui';
import { toast } from '../toast';
import { language, locale, t, useLocale } from '../i18n';
import { withEdgeLanguage } from '../edge-language';
import { currencyOptions } from '../account';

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
 * What changing the currency does to the amounts already there: they keep their stored numbers, which read the same
 * between currencies with the same cents, and otherwise read as another amount (2500 is CHF 25.00, then ¥2,500).
 */
export function currencyChange(n: number, before: string, after: string): string {
  if (fractionDigits(before) === fractionDigits(after)) return t('currency.changeBody', { n });
  const x = 25 * 10 ** fractionDigits(before);
  return t('currency.changeBodyDigits', { n, before: money(x, before), after: money(x, after) });
}

/**
 * The line under someone's name on Family settings (slice 1.12): "Kid · no account · Parents: Anne · birthday 3 May
 * 2018". No account: standalone, no passkey yet; under HomersLab, a kid added here (the one person an admin may remove
 * there, `canRemove`), whom the edge does not know.
 */
export function personSummary(p: Person, h: Pick<Household, 'me' | 'people' | 'mode'>): string {
  const account = h.mode === 'standalone' ? t(p.signsIn ? 'settings.passkey' : 'settings.noAccount')
    : p.role === 'kid' && p.canRemove ? t('settings.noAccount') : null;
  // the parents as `decidersOf` has them: one chosen who has since become a kid is no parent (as on the kid's page)
  const ids = p.role === 'kid' ? decidersOf(p, h.people).ids : [];
  const parents = p.role !== 'kid' ? null : !p.managers.length ? t('parents.none')
    : ids.length ? t('parents.line', { names: parentNames(ids, h.me.id, h, t('parents.you')) }) : t('parents.noneLeft');
  return [roleLabel(p), account, parents, p.birthday ? t('settings.birthday', { date: birthdayText(p.birthday) }) : null].filter(Boolean).join(' · ');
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
  /** What appears under one person's row: their new sign-in link, or what a reset is waiting for. */
  const [under, setUnder] = useState<{ person: string; link?: OneTimeLink; text?: string } | null>(null);
  const [birthday, setBirthday] = useState<Person | null>(null);
  const [child, setChild] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Person['role']>('adult');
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
   * The household's currency (slice 1.4): a code the browser knows, from a list; changing it relabels every amount
   * (prices, group-gift targets, draw budgets), so an admin is told how many keep their numbers first, and, between
   * currencies with other cents (CHF and JPY), what one reads as after. Choosing the first one asks nothing. With no
   * amount the admin sees it still asks, with no number: the count leaves out what they may not see (a group gift for
   * their own wish), which changes too, and asking only sometimes would tell them something is there.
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
   * A kid's parents, one tick at a time (slice 1.4): asked first, since a parent says yes to the kid's wishes and answers
   * for them (and the one made a parent is told), then "Saved."
   */
  const tickParent = async (kid: Person, g: Person, on: boolean) => {
    const you = g.id === me.id;
    const next = on ? [...kid.managers, g.id] : kid.managers.filter((m) => m !== g.id);
    const p = { name: g.name, kid: kid.name };
    const extra = on && kid.managers.length === 0 ? ` ${t('parents.first')}` : !on && next.length === 0 ? ` ${t('parents.last')}` : '';
    const yes = await ask(on
      ? { title: t(you ? 'parents.makeTitleYou' : 'parents.makeTitle', p), body: t(you ? 'parents.makeBodyYou' : 'parents.makeBody', p) + extra,
        confirm: t(you ? 'parents.makeYesYou' : 'parents.makeYes', p), dismiss: t('parents.no') }
      : { title: t(you ? 'parents.dropTitleYou' : 'parents.dropTitle', p), body: t(you ? 'parents.dropBodyYou' : 'parents.dropBody', p) + extra,
        confirm: t('parents.dropYes'), dismiss: t('parents.no') });
    if (!yes) return;
    void run(async () => { await api(`/people/${kid.id}/managers`, { method: 'PUT', body: { managerIds: next } }); toast({ text: t('toast.saved') }); });
  };

  /** Adds someone; a name like a guest's by link is asked about first (their claims would read alike). */
  const add = async () => {
    const n = name.trim();
    try {
      await api('/people', { method: 'POST', body: { name: n, role } });
    } catch (e) {
      if (!refused(e, 409, 'member_name_guest_like')) throw e;
      if (!(await ask({ title: `Add ${n} anyway?`, body: `A guest by link is called ${n} too, so their claims would read alike.`, confirm: `Add ${n}`, dismiss: 'Change the name' }))) return;
      await api('/people', { method: 'POST', body: { name: n, role, confirmName: true } });
    }
    setName('');
  };
  /** A one-time sign-in link; with one waiting, the new one ends it. */
  const invite = async (p: Person) => {
    if (p.invite && !(await ask({ title: `A new link for ${p.name}?`, body: 'The one made before stops working at once.', confirm: 'Make a new link', dismiss: 'Not now' }))) return;
    setUnder(null);
    try {
      const link = await freshly(() => api<OneTimeLink>(`/people/${p.id}/invites`, { method: 'POST' }));
      if (!link) return;
      setUnder({ person: p.id, link });
      await reload();
    } catch (e) { setUnder({ person: p.id, text: message(e) }); }
  };
  const cancelInvite = async (p: Person) => {
    if (!(await ask({ title: `Cancel ${p.name}’s link?`, body: `It stops working at once, whoever has it. ${p.name} and their wishes stay; you can make a new link any time.`, confirm: 'Cancel the link', dismiss: 'Keep it', destructive: true }))) return;
    void run(async () => { await api(`/people/${p.id}/invites`, { method: 'DELETE' }); setUnder(null); });
  };
  const signOutDevices = async (p: Person) => {
    if (!(await ask({ title: `Sign ${p.name} out on every device?`, body: 'Their passkeys stay: they sign in again with one.', confirm: 'Sign out', dismiss: 'Not now' }))) return;
    void run(() => api(`/people/${p.id}/sessions/end`, { method: 'POST' }));
  };
  const reset = async (p: Person) => {
    if (!(await ask({
      title: `Reset ${p.name}’s passkeys?`,
      body: `For when they lost every device. ${p.name} is told at once and can call it off. Their passkeys go and they are signed out everywhere an hour after another admin says yes too (or a day from now); then you send them a new sign-in link.`,
      confirm: 'Reset passkeys', dismiss: 'Not now', destructive: true,
    }))) return;
    void run(async () => {
      setUnder(null);
      const r = await api<PasskeyReset>(`/people/${p.id}/passkeys/reset`, { method: 'POST' });
      if (r.state === 'done') { setUnder({ person: p.id, link: await api<OneTimeLink>(`/people/${p.id}/invites`, { method: 'POST' }) }); return; }
      const from = r.notBefore ? dateTime(r.notBefore) : 'tomorrow';
      setUnder({ person: p.id, text: r.waitsFor === 'an_hour'
        ? `${r.approvedBy?.name ?? 'Another admin'} said yes: press Reset passkeys again from ${from} to reset them. ${p.name} is told, and can call it off until then.`
        : `Asked: press Reset passkeys again from ${from} to reset them, or sooner, an hour after another admin presses it too. ${p.name}, the other admins and the people of their draws are told; ${p.name} can call it off.` });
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

        <Sec title="People" sub={standalone ? 'Add someone, then make them a one-time sign-in link. It appears right where you made it.' : `People and roles come from ${edge}. Children can be added here, and kids’ parents are set here.`}>
          {standalone && (
            <ul className="group glass">
              <li className="row">
                <form className="row-form" onSubmit={(e) => { e.preventDefault(); void run(add); }}>
                  <label className="sr-only" htmlFor={`${id}-name`}>Name</label>
                  <input className="input" id={`${id}-name`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />
                  <label className="sr-only" htmlFor={`${id}-role`}>Role</label>
                  <select className="select" style={{ width: 140, height: 36, flex: 'none' }} id={`${id}-role`} value={role} onChange={(e) => setRole(e.target.value as Person['role'])}>
                    <option value="adult">Grown-up</option><option value="admin">Admin</option>
                  </select>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={!name.trim()}>Add</button>
                </form>
              </li>
            </ul>
          )}
          <ul className="group glass"><AddRow label={t('child.title')} onClick={() => setChild(true)} /></ul>
          {!standalone && household.inviteUrl && <InviteRow url={household.inviteUrl} edgeName={edge} />}
          <ul className="group glass lead-md ks-people">
            {household.people.map((p) => {
              const why = birthdayWhy(p, household);
              // what is done from here: a birthday the reader sets, and standalone a sign-in link, signing out, a reset
              const signsOut = standalone && p.id !== me.id && p.signsIn === true;
              const resets = standalone && p.signsIn === true && p.role !== 'admin';
              const buttons = p.setsBirthday || (standalone && p.signsIn === false) || signsOut || resets;
              return [
                <li key={p.id} data-row={p.id}>
                  {/* the row opens their page (Family › their name): removing them, and all else of theirs, is there */}
                  <Link to={`/family/${p.id}`} className="row row-link">
                    <span className="row-lead"><Avatar id={p.id} name={p.name} /></span>
                    <span className="row-main">
                      <span className="row-title">{p.id === me.id ? t('settings.you', { name: p.name }) : p.name}</span>
                      <span className="row-sub wrap">{personSummary(p, household)}</span>
                      {p.id !== me.id && (p.opened === 'recently' || p.opened === 'longAgo') && <span className="row-sub wrap">{t('settings.opened', { when: p.opened })}</span>}
                      {p.invite && <span className="row-sub wrap">Link made {day(p.invite.createdAt)}, works until {day(p.invite.expiresAt)}</span>}
                      {why && <span className="row-sub wrap">{why}</span>}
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
                              <Check key={g.id} label={g.id === me.id ? t('settings.you', { name: g.name }) : g.name} checked={p.managers.includes(g.id)} onChange={(on) => void tickParent(p, g, on)} />
                            ))}
                          </span>
                        </fieldset>
                      )}
                      {buttons && (
                        <span className="ks-row-buttons">
                          {p.setsBirthday && (p.birthday
                            ? <button type="button" className="btn btn-sm" onClick={() => setBirthday(p)}>{t('person.changeBirthday')}<span className="sr-only"> ({p.name})</span></button>
                            : <button type="button" className="btn btn-sm btn-primary" onClick={() => setBirthday(p)}>{p.id === me.id ? t('person.addYourBirthday') : t('person.addBirthday', { name: p.name })}</button>)}
                          {standalone && <>
                            {p.signsIn === false && (
                              <button type="button" className={`btn btn-sm${p.invite ? '' : ' btn-primary'}`} onClick={() => void invite(p)}>
                                {p.invite ? 'Make a new link' : 'Make a sign-in link'}<span className="sr-only"> for {p.name}</span>
                              </button>
                            )}
                            {p.signsIn === false && p.invite && <button type="button" className="btn btn-sm btn-destructive" onClick={() => void cancelInvite(p)}>Cancel link<span className="sr-only"> ({p.name})</span></button>}
                            {signsOut && <button type="button" className="btn btn-sm" onClick={() => void signOutDevices(p)}>Sign out their devices<span className="sr-only"> ({p.name})</span></button>}
                            {resets && <button type="button" className="btn btn-sm" onClick={() => void reset(p)}>Reset passkeys<span className="sr-only"> ({p.name})</span></button>}
                          </>}
                        </span>
                      )}
                    </div>
                  )}
                </li>,
                under?.person === p.id && under.link ? (
                  <MadeLink key={`${p.id}-link`} indented title={`A one-time link for ${p.name}`} url={under.link.url}>
                    <p>Send it to {p.name} yourself. It works once, until {weekdayDate(under.link.expiresAt)}.</p>
                  </MadeLink>
                ) : under?.person === p.id && under.text ? (
                  <li key={`${p.id}-asked`} className="ks-made is-indented" role="status"><p>{under.text}</p></li>
                ) : null,
              ];
            })}
          </ul>
          <p className="group-foot">{standalone ? t('settings.foot') : t('settings.footEdge', { edge })}</p>
        </Sec>

        <Sec title="Guest links" sub="Every share link and personal draw link but those to your own wishes. No address is shown again; Stop ends one at once.">
          <LinksList plain title="Guest links" />
        </Sec>

        <Sec title="Import the sheet, once" sub="The “Gift List” tab saved as CSV. First a dry run: nothing is written until you import.">
          <ImportWizard celebrations={celebrations} />
        </Sec>
      </div>
      <AddChild open={child} onClose={() => setChild(false)} onAdded={() => { setChild(false); void reload(); }} />
      <Sheet title={birthday?.id === me.id ? 'Your birthday' : `${birthday?.name ?? ''}’s birthday`} open={birthday !== null} onClose={() => setBirthday(null)}>
        {birthday && <BirthdayForm person={birthday} onDone={() => setBirthday(null)} />}
      </Sheet>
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
          <span className="row-main"><span className="row-label">Invite someone</span><span className="row-sub">In {edgeName}, in a new tab. They appear here once they open Keepsake.</span></span>
          <Icon name="external" className="icon row-chev" />
        </a>
      </li>
    </ul>
  );
}
