// The account (the avatar in a phone's top line, the account row at the sidebar's foot): who you are, a way to "About
// you" (sizes, likes and the birthday live there, not here), what is yours to set wherever you sign in (the language,
// the time zone, the currency you read prices in: GET/PATCH /api/me/settings), this device's appearance (the text size,
// the transparency, the motion) and notifications, and standalone your passkeys, another device and signing out; under
// HomersLab signing out at the edge, when it gives its address. The passkeys and signing out show on Family too (the
// design's board 5a).
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, DEFAULT_EDGE_NAME, message, Unreachable, type Language, type OneTimeLink, type Passkeys, type Settings, type SettingsPatch } from './api';
import { currentZone, LANGUAGES } from '@keepsake/contracts';
import { LANGUAGE_NAMES, READY } from '@keepsake/i18n';
import { day, deviceZone, houseToday, weekdayDate, zoneName } from './format';
import { useFreshSignIn } from './fresh';
import { HouseholdContext, roleLabel, useHousehold } from './household';
import { choosePersonLanguage, language, locale, rich, t, useLocale } from './i18n';
import { Icon } from './icons';
import { currentMotion, GLASS_LEVELS, MOTION_LEVELS, savedGlass, setGlass, setMotion, type GlassLevel, type MotionLevel } from './motion';
import { PushSwitch, unsubscribeThisDevice } from './notify';
import { useGo } from './router';
import { TextSizePick } from './text-size';
import { toast } from './toast';
import { Avatar, Group, MadeLink, Notice, Sheet, useConfirm } from './ui';

/** Opens the account sheet. */
export const AccountContext = createContext<() => void>(() => undefined);
export const useAccount = () => useContext(AccountContext);

export function AccountSheet({ open, onClose, onSignOut }: { open: boolean; onClose: () => void; onSignOut?: () => void }) {
  useLocale();
  const { me, household } = useHousehold();
  return (
    <Sheet plain focusField={false} title={me.name} sub={roleLabel(me)} open={open} onClose={onClose} icon={<Avatar id={me.id} name={me.name} size="xl" />}>
      <AboutYou onClose={onClose} />
      <YourSettings />
      <Appearance />
      <PushSwitch />
      {onSignOut ? <You onSignOut={onSignOut} /> : household.signOutUrl && <EdgeSignOut url={household.signOutUrl} />}
    </Sheet>
  );
}

/**
 * "About you": where your sizes, likes and birthday are (Family RC3: the birthday has one home, so it is not in this
 * sheet). Your own page on Family until slice 4.8 gives "About you" its own page at /you.
 */
export function AboutYou({ onClose }: { onClose: () => void }) {
  const { me } = useHousehold();
  const go = useGo();
  const to = `/family/${me.id}`;
  return (
    <Group>
      <li>
        <a className="row row-link" href={to} onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onClose();
          go(to);
        }}>
          <span className="row-main"><span className="row-title">{t('account.aboutYou')}</span><span className="row-sub">{t('account.aboutYouSub')}</span></span>
          <Icon name="chevronRight" className="icon row-chev" />
        </a>
      </li>
    </Group>
  );
}

export { deviceZone, zoneName } from './format';

/**
 * What this device last found chosen by hand (its zone and the saved one, and on which day), kept across reloads so a
 * zone chosen by hand is read once a day, not at every start; the next day it is read again, in case it was set back to
 * automatic on another device without changing the zone.
 */
const ZONE_CHECKED = 'keepsake.zone-checked';
const checkedToday = (key: string, on: string) => { try { return localStorage.getItem(ZONE_CHECKED) === `${on} ${key}`; } catch { return false; } };
const markChecked = (key: string, on: string) => { try { localStorage.setItem(ZONE_CHECKED, `${on} ${key}`); } catch { /* private mode: read again at the next start */ } };
/** Asked already since this page opened (whatever the answer): once per person, device zone and saved zone. */
let zoneAsked: string | null = null;
/**
 * Keeps a person's saved zone in step with this device while it is automatic (ADR 0017, slice 3.5): where the zone the
 * household's answer gives for them is not this device's, the settings are read again and this device's zone is sent,
 * with `timeZoneAuto: true`, only while they still say automatic; so a zone chosen by hand (by them, or by a parent for
 * a kid) on another device since is never overwritten. True when it sent one: the household is then read again, as
 * the days it counts are the person's. A failure changes nothing, and is tried again at the next reload.
 */
export async function followDeviceZone(me: { id: string; timeZone?: string | null }, read: () => Promise<Settings>, save: (p: SettingsPatch) => Promise<unknown>, here = deviceZone(), on = houseToday()): Promise<boolean> {
  if (!here || me.timeZone === here) return false;
  const key = `${me.id} ${here} ${me.timeZone ?? ''}`;
  if (zoneAsked === key || checkedToday(key, on)) return false;
  zoneAsked = key;
  try {
    const s = await read();
    if (!s.timeZoneAuto) markChecked(key, on);
    if (!s.timeZoneAuto || s.timeZone === here) return false;
    await save({ timeZone: here, timeZoneAuto: true });
    return true;
  } catch {
    zoneAsked = null;
    return false;
  }
}

/**
 * The time zones the browser knows, grouped by region (`Europe`, `America`, …), each once under its current name (the
 * one the server saves: Ho Chi Minh, not Saigon), with UTC (which browsers leave out of the list) and `keep` among them.
 */
export function zoneGroups(keep: string | null, all: readonly string[] = Intl.supportedValuesOf('timeZone')): { region: string | null; zones: string[] }[] {
  const zones = [...new Set([...all, 'UTC', ...(keep ? [keep] : [])].map(currentZone))];
  const groups = new Map<string | null, string[]>();
  for (const z of zones) {
    const region = z.includes('/') ? z.slice(0, z.indexOf('/')) : null;
    groups.set(region, [...(groups.get(region) ?? []), z]);
  }
  return [...groups].map(([region, list]) => ({ region, zones: list.sort((a, b) => zoneName(a).localeCompare(zoneName(b))) }))
    .sort((a, b) => (a.region === null ? -1 : b.region === null ? 1 : a.region.localeCompare(b.region)));
}

/** The time zones of `zoneGroups` as a select's options, under their regions' names; `keep` among them. */
export function ZoneOptions({ keep }: { keep: string | null }) {
  const zones = useMemo(() => zoneGroups(keep), [keep]);
  return zones.map((g) => (g.region === null
    ? g.zones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)
    : <optgroup key={g.region} label={regionName(g.region)}>{g.zones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)}</optgroup>));
}

/** The currencies the browser knows (the server checks the same list: money/currencies.ts), named in the page's language, by name; `keep` among them. */
export function currencyOptions(keep: string | null, lang: string = locale(), all: readonly string[] = Intl.supportedValuesOf('currency')): { code: string; label: string }[] {
  const codes = keep && !all.includes(keep) ? [...all, keep] : [...all];
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames([lang], { type: 'currency' }); } catch { /* no names: codes only */ }
  return codes.map((code) => {
    const name = names?.of(code);
    return { code, label: name && name !== code ? t('account.currencyOption', { name, code }) : code };
  }).sort((a, b) => a.label.localeCompare(b.label, lang));
}

/** A failure in words: Keepsake out of reach is the catalogue's sentence, in the page's language. */
const failure = (e: unknown) => (e instanceof Unreachable ? t('shell.noAnswer') : message(e));

const REGIONS = {
  Africa: 'zone.Africa', America: 'zone.America', Antarctica: 'zone.Antarctica', Arctic: 'zone.Arctic', Asia: 'zone.Asia',
  Atlantic: 'zone.Atlantic', Australia: 'zone.Australia', Europe: 'zone.Europe', Indian: 'zone.Indian', Pacific: 'zone.Pacific',
} as const;
/** The region of a time zone ("Europe", "America", …) in the page's language; one the catalogue lacks as IANA writes it. */
export const regionName = (region: string) => (Object.hasOwn(REGIONS, region) ? t(REGIONS[region as keyof typeof REGIONS]) : region.replace(/_/g, ' '));

type Which = 'language' | 'zone' | 'currency';

/**
 * What is yours wherever you sign in (slice 0.2's settings): the language (the page changes to it at once), the time zone
 * and the currency you read prices in. Each is saved as soon as it is chosen; a failed save leaves the choice as it was
 * and says why under the box that failed, where the eye is (a notice after all three sat below a phone's screen).
 */
export function YourSettings() {
  useLocale();
  const { household, reload } = useHousehold();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Which, string>>>({});
  useEffect(() => { api<Settings>('/me/settings').then(setSettings, (e) => setLoadError(failure(e))); }, []);
  const patch = (body: SettingsPatch) => api<Settings>('/me/settings', { method: 'PATCH', body });
  // never throws: a failed save says why under its box, and the box goes back to what is saved
  const run = (which: Which) => async (f: () => Promise<string>) => {
    setErrors((x) => ({ ...x, [which]: undefined }));
    try { toast({ text: await f() }); } catch (e) { const m = failure(e); setErrors((x) => ({ ...x, [which]: m })); }
  };
  const chooseLanguage = (code: Language) => run('language')(async () => {
    await choosePersonLanguage(code, async (l) => setSettings(await patch({ language: l })));
    // the server's own words (a birthday's name, "Someone") follow the language from the household's next answer
    void reload().catch(() => undefined);
    return t('toast.languageSaved');
  });
  const chooseZone = (v: string) => run('zone')(async () => {
    setSettings(await patch(v ? { timeZone: v } : { timeZoneAuto: true, timeZone: deviceZone() ?? null }));
    // the days counted (the countdown, "today", Year) are the person's from the household's next answer (slice 3.5)
    void reload().catch(() => undefined);
    return t('toast.timeZoneSaved');
  });
  const chooseCurrency = (v: string) => run('currency')(async () => {
    setSettings(await patch({ currency: v || null }));
    return v ? t('toast.pricesInSaved', { currency: v }) : t('toast.pricesInFamily');
  });

  const lang = language();
  const shown: Language = settings?.language ?? (lang === 'pseudo' ? 'en' : lang);
  const auto = settings ? settings.timeZoneAuto || !settings.timeZone : true;
  const here = deviceZone();
  const currencies = useMemo(() => currencyOptions(settings?.currency ?? null, locale()), [settings?.currency, lang]);
  const off = !settings;
  return (
    <>
      {loadError && <Notice kind="error">{loadError}</Notice>}
      <Setting className="ks-language-pick" title={t('account.language')} foot={t('account.languageFoot')} error={errors.language}>
        {(id, describedBy) => (
          <SavingSelect id={id} describedBy={describedBy} value={shown} save={(v) => chooseLanguage(v as Language)}>
            {LANGUAGES.map((code) => (
              <option key={code} value={code} lang={code}>{READY.includes(code) ? LANGUAGE_NAMES[code] : t('account.languageBeta', { name: LANGUAGE_NAMES[code] })}</option>
            ))}
          </SavingSelect>
        )}
      </Setting>
      <Setting className="ks-zone-pick" title={t('account.timeZone')} foot={t('account.timeZoneFoot')} error={errors.zone}>
        {(id, describedBy) => (
          <SavingSelect id={id} describedBy={describedBy} value={auto ? '' : currentZone(settings!.timeZone!)} disabled={off} save={chooseZone}>
            <option value="">{t('account.timeZoneAuto', { zone: here ? zoneName(here) : '–' })}</option>
            <ZoneOptions keep={settings?.timeZone ?? null} />
          </SavingSelect>
        )}
      </Setting>
      <Setting className="ks-prices-pick" title={t('account.pricesIn')} foot={t('account.pricesInFoot')} error={errors.currency}>
        {(id, describedBy) => (
          <SavingSelect id={id} describedBy={describedBy} value={settings?.currency ?? ''} disabled={off} save={chooseCurrency}>
            <option value="">{household.currency ? t('account.pricesInFamily', { currency: household.currency }) : t('account.pricesInFamilyUnset')}</option>
            {currencies.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </SavingSelect>
        )}
      </Setting>
    </>
  );
}

/** How long a keyboard step through a closed box waits for the next one before the choice is saved. */
export const STEP_MS = 900;

/**
 * A box saved as soon as it is chosen, which stays usable while it saves (disabling it would throw the focus out of the
 * sheet). A choice from the list (a click, a tap, Enter) is saved at once; arrow keys and typing on a closed box (Chrome
 * changes the value at each step) are saved once they stop for STEP_MS, or when Enter is pressed or the focus leaves,
 * so stepping past five languages saves one. A choice made while a save runs is saved after it. Until it is saved the
 * box shows the choice; a failed save shows what is saved again. Escape drops a step still waiting (it reads as "never
 * mind", and closes the sheet), so the box shows what is saved again and nothing is sent.
 */
export function SavingSelect({ id, value, disabled, save, describedBy, children }: { id: string; value: string; disabled?: boolean; save: (v: string) => Promise<unknown>; describedBy?: string; children: ReactNode }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const stepping = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const running = useRef(false);
  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (running.current) return; // the running save takes it next
    running.current = true;
    setBusy(true);
    try {
      while (pending.current !== null && !timer.current) {
        const v = pending.current;
        pending.current = null;
        await save(v);
      }
    } finally {
      running.current = false;
      setBusy(false);
      if (pending.current === null) setDraft(null);
    }
  };
  const latest = useRef(flush);
  latest.current = flush;
  // a step still waiting when the sheet closes otherwise (a tap outside, the back button) is saved all the same
  useEffect(() => () => { if (timer.current) void latest.current(); }, []);
  return (
    <select className="select" id={id} value={draft ?? value} disabled={disabled} aria-busy={busy || undefined} aria-describedby={describedBy}
      onPointerDown={() => { stepping.current = false; }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { stepping.current = false; if (timer.current) void flush(); return; }
        if (e.key === 'Escape' && timer.current) {
          clearTimeout(timer.current);
          timer.current = null;
          pending.current = null;
          if (!running.current) setDraft(null);
        }
        stepping.current = e.key !== ' ' && e.key !== 'Tab' && e.key !== 'Escape' && !e.altKey;
      }}
      onBlur={() => { stepping.current = false; if (timer.current) void flush(); }}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        pending.current = v;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        if (stepping.current) timer.current = setTimeout(() => void latest.current(), STEP_MS);
        else void flush();
        stepping.current = false;
      }}>
      {children}
    </select>
  );
}

/**
 * One setting of the sheet: its heading names the box (a click on it reaches the box), the box, why its last save failed
 * (right under it), and a line on what it does; the box is described by the failure and the line.
 */
function Setting({ className, title, foot, error, children }: { className: string; title: string; foot: string; error?: string; children: (id: string, describedBy: string) => ReactNode }) {
  const id = useId();
  return (
    <section className={`ks-section ks-setting ${className}`} aria-labelledby={`${id}-h`}>
      <div className="group-head"><h2 id={`${id}-h`}><label htmlFor={id}>{title}</label></h2></div>
      {children(id, [error && `${id}-e`, `${id}-f`].filter(Boolean).join(' '))}
      {error && <p className="row-error ks-setting-error" id={`${id}-e`} role="alert">{error}</p>}
      <p className="group-foot" id={`${id}-f`}>{foot}</p>
    </section>
  );
}

/** How Keepsake looks on this device: the text size, the transparency (the glass level) and the motion. */
export function Appearance() {
  useLocale();
  return (
    <section className="ks-section ks-appearance" aria-labelledby="appearance">
      <div className="group-head"><h2 id="appearance">{t('account.appearance')}</h2></div>
      <TextSizePick sheet />
      <GlassLevel />
      <MotionPick />
    </section>
  );
}

/**
 * Leaving for the edge's sign-out (KEEPSAKE_SIGN_OUT_URL): this device's push subscription ends first, so a signed-out
 * phone gets nothing more for this person. Nothing else of theirs is kept here (the service worker keeps no API
 * answer). Then a full navigation, never a fetch: the edge ends its own session and shows its own page.
 */
export async function leaveForSignOut(url: string, unsubscribe: () => Promise<void> = unsubscribeThisDevice, go: (u: string) => void = (u) => window.location.assign(u)): Promise<void> {
  await Promise.race([unsubscribe().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
  go(url);
}

/**
 * A kid is asked before signing out (slice 1.12; persona review 3.10, a kid on a shared tablet): coming back takes their
 * passkey, or under HomersLab the edge's sign-in, which a parent may have to help with. On a yes their parents are told
 * first (slice 4.6b, `POST /me/signing-out`: under HomersLab the edge ends the session where Keepsake does not see it),
 * waiting at most 3 seconds, so a slow answer never keeps a kid signed in. Anyone else signs out at once.
 */
export function useKidSignOut(tell: () => Promise<unknown> = () => api('/me/signing-out', { method: 'POST' })): () => Promise<boolean> {
  const household = useContext(HouseholdContext)?.household;
  const ask = useConfirm();
  return async () => {
    if (!household || household.me.role !== 'kid') return true;
    const yes = await ask({
      title: t('signOut.kidTitle'),
      body: household.mode === 'standalone' ? t('signOut.kidBody') : t('signOut.kidBodyEdge', { edge: household.edgeName ?? DEFAULT_EDGE_NAME }),
      confirm: t('signOut.kidYes'), dismiss: t('signOut.kidNo'),
    });
    if (yes) await Promise.race([tell().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
    return yes;
  };
}

/** HomersLab: Sign out, a plain link to the edge's sign-out (it works without the app's script too). */
export function EdgeSignOut({ url }: { url: string }) {
  const [leaving, setLeaving] = useState(false);
  const sure = useKidSignOut();
  return (
    <section className="ks-buttons" aria-label={t('account.signingOut')}>
      <a className="btn btn-block" href={url} aria-disabled={leaving || undefined} onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (leaving) return;
        void sure().then((yes) => {
          if (!yes) return;
          setLeaving(true);
          void leaveForSignOut(url);
        });
      }}>{leaving ? t('account.leaving') : t('account.signOut')}</a>
    </section>
  );
}

/** The transparency of this device (its glass level): Clear, Balanced, Frosted or Solid (kept in this browser only). */
export function GlassLevel() {
  useLocale();
  const [level, setLevel] = useState<GlassLevel>(savedGlass);
  const pick = (v: GlassLevel) => { setLevel(v); setGlass(v); };
  const pos = GLASS_LEVELS.findIndex((l) => l.id === level);
  return (
    <section className="ks-section ks-glass-pick" aria-labelledby="glass-level">
      <div className="group-head"><h3 id="glass-level">{t('account.transparency')}</h3></div>
      <div className="segmented" role="radiogroup" aria-labelledby="glass-level" style={{ '--n': 4, '--pos': pos } as React.CSSProperties}>
        <span className="segmented-thumb" aria-hidden="true" />
        {GLASS_LEVELS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={l.id === level} onClick={() => pick(l.id)}>{t(l.label)}</button>
        ))}
      </div>
      <p className="group-foot">{t('account.transparencyFoot')}</p>
    </section>
  );
}

/** Motion on this device: Full or Reduced (kept in this browser only); the system's Reduce motion always wins. */
export function MotionPick() {
  useLocale();
  const [level, setLevel] = useState<MotionLevel>(currentMotion);
  const pick = (v: MotionLevel) => { setLevel(v); setMotion(v); };
  const pos = MOTION_LEVELS.findIndex((l) => l.id === level);
  return (
    <section className="ks-section ks-motion-pick" aria-labelledby="motion-level">
      <div className="group-head"><h3 id="motion-level">{t('account.motion')}</h3></div>
      <div className="segmented" role="radiogroup" aria-labelledby="motion-level" style={{ '--n': 2, '--pos': pos } as React.CSSProperties}>
        <span className="segmented-thumb" aria-hidden="true" />
        {MOTION_LEVELS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={l.id === level} onClick={() => pick(l.id)}>{t(l.label)}</button>
        ))}
      </div>
      <p className="group-foot">{t('account.motionFoot')}</p>
    </section>
  );
}

/** Standalone: your passkeys (remove one: its sessions end; the last stays), another device, sign out, everywhere. */
export function You({ onSignOut }: { onSignOut: () => void }) {
  const ask = useConfirm();
  const sure = useKidSignOut();
  const freshly = useFreshSignIn();
  const [link, setLink] = useState<OneTimeLink | null>(null);
  const [keys, setKeys] = useState<Passkeys['passkeys']>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Passkeys>('/me/passkeys').then((p) => setKeys(p.passkeys), (e) => setError(message(e)));
  useEffect(() => { void load(); }, []);
  const run = async (f: () => Promise<unknown>) => { setError(null); try { await f(); } catch (e) { setError(message(e)); } };
  const remove = async (k: Passkeys['passkeys'][number]) => {
    if (!(await ask({ title: t('account.passkeyRemoveTitle', { label: k.label }), body: t('account.passkeyRemoveBody'), confirm: t('account.passkeyRemoveYes'), dismiss: t('account.passkeyRemoveNo'), destructive: true }))) return;
    void run(async () => { await api(`/me/passkeys/${encodeURIComponent(k.id)}`, { method: 'DELETE' }); await load(); });
  };
  const everywhere = async () => {
    if (!(await ask({ title: t('account.everywhereTitle'), body: t('account.everywhereBody'), confirm: t('account.everywhere'), dismiss: t('account.everywhereNo'), destructive: true }))) return;
    void run(async () => { await api('/me/sessions/end', { method: 'POST' }); onSignOut(); });
  };
  return (
    <>
      <Group title={t('account.passkeys')} footer={t('account.passkeysFoot')}>
        {keys.map((k) => (
          <li className="row" key={k.id} data-row={k.id}>
            <span className="row-main">
              <span className="row-title">{k.label}</span>
              <span className="row-sub">{[k.lastUsedAt ? t('account.passkeyUsed', { date: day(k.lastUsedAt) }) : t('account.passkeyUnused'), k.invitedBy ? t('account.passkeyInvite', { name: k.invitedBy }) : null].filter(Boolean).join(' · ')}</span>
            </span>
            {keys.length > 1 && (
              <span className="row-trail"><button type="button" className="btn btn-plain btn-sm" onClick={() => void remove(k)}>{rich('account.passkeyRemove', { label: k.label }, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}</button></span>
            )}
          </li>
        ))}
      </Group>
      <section className="ks-buttons" aria-label={t('account.devices')}>
        <button type="button" className="btn btn-block" onClick={() => void run(async () => setLink(await freshly(() => api<OneTimeLink>('/me/passkeys/invite', { method: 'POST' })) ?? null))}>{t('account.another')}</button>
        {link && (
          <ul className="group glass">
            <MadeLink title={t('account.anotherTitle')} url={link.url}>
              <p>{t('account.anotherUntil', { date: weekdayDate(link.expiresAt) })}</p>
            </MadeLink>
          </ul>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        <button type="button" className="btn btn-block" onClick={() => void sure().then((yes) => { if (yes) onSignOut(); })}>{t('account.signOut')}</button>
        <button type="button" className="btn btn-destructive btn-block" onClick={() => void everywhere()}>{t('account.everywhere')}</button>
      </section>
    </>
  );
}
