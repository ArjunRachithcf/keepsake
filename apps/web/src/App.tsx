// Keepsake's web app (spec §4): Wishes, Family and Year, one bar for every screen size (at the bottom of a phone, on top
// of anything wider), and the account; the sign-in and the one-time links before them. A screen never calls the network
// beyond Keepsake's own API.
import { setTimeZone } from './format';
import { useCallback, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { AddingProvider, PlusButton, useAdding } from './adding';
import { api, keepFailure, message, type AuthSession, type Failure, type Household, type Settings, type SettingsPatch } from './api';
import { HouseholdContext } from './household';
import { AskBirthday, needsBirthday } from './birthday';
import { Celebrations, CelebrationView } from './pages/Celebrations';
import { Family } from './pages/Family';
import { HouseholdPage } from './pages/HouseholdPage';
import { MyWishes } from './pages/MyWishes';
import { Person } from './pages/Person';
import { You } from './pages/You';
import { Show } from './pages/Show';
import { Enrol, SignIn, takeToken, Welcome } from './pages/SignIn';
import { Guest } from './pages/Guest';
import { Nav, pathOf, place, useRouter, type Route } from './router';
import { ConfirmHost, Link, Notice, Balls } from './ui';
import { hop, Loading, Logo, Mark } from './logo';
import { unsubscribeThisDevice, useKeepSubscription } from './notify';
import { AccountContext, AccountSheet, followDeviceZone } from './account';
import { useTilt } from './tilt';
import { Toasts } from './toast';
import { applyPersonLanguage, chooseLanguage, LocaleProvider, signedOutLanguage, t, useLocale, type MessageKey } from './i18n';
import { AuthFoot } from './language-pick';

const TABS: { to: string; tab: 'wishes' | 'family' | 'celebrations'; label: MessageKey }[] = [
  { to: '/', tab: 'wishes', label: 'tab.wishes' },
  { to: '/family', tab: 'family', label: 'tab.family' },
  { to: '/celebrations', tab: 'celebrations', label: 'tab.year' },
];
/** The tab a page is under (Family settings and "About you" are Family's). */
const tabOf = (r: Route) => (r.tab === 'household' || r.tab === 'you' ? 'family' : r.tab);

// The language around everything, the early screens (an error, the sign-in, a guest's page) included: a change of it
// draws the whole app again in the new one (i18n/index.tsx). The toast too is around every screen, a guest's page
// included (toast.tsx).
export function App() {
  return <LocaleProvider><ConfirmHost><Keepsake /></ConfirmHost><Toasts /></LocaleProvider>;
}

function Keepsake() {
  useLocale();
  const { route, path, arrival, go, replace, backThen } = useRouter();
  const [token] = useState(() => (route.tab === 'setup' || route.tab === 'enrol' ? takeToken() : null));
  const [session, setSession] = useState<AuthSession | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  // kept, not its words, so a change of language rewrites them (keepFailure)
  const [error, setError] = useState<Failure | null>(null);
  const [account, setAccount] = useState(false);

  const reload = useCallback(async () => {
    const show = (h: Household) => { setTimeZone(h.timeZone, h.placeName, h.me.timeZone ?? null); setHousehold(h); };
    const h = await api<Household>('/household');
    // their language (a choice made on this device while signed out is saved to them first), before anything is drawn in it
    await applyPersonLanguage(h.me, (language) => api('/me/settings', { method: 'PATCH', body: { language } }));
    show(h);
    // their zone follows this device while it is automatic (slice 3.5), after the page is drawn so nobody waits on it;
    // once one is sent the household is read again, and the days counted are then this device's: the page on screen
    // reads its own answer again as the reader's zone changes (useMyDay), so its counts and the web's agree
    if (await followDeviceZone(h.me, () => api<Settings>('/me/settings'), (body: SettingsPatch) => api('/me/settings', { method: 'PATCH', body }))) show(await api<Household>('/household'));
  }, []);
  // A guest's page and the welcome ask nothing of the household: under HomersLab their visitors are not signed in, and
  // /auth/session would answer them with the edge's redirect. Every other tab asks again when it is opened.
  const open = route.tab === 'guest' || route.tab === 'welcome';
  useEffect(() => { if (route.tab !== 'guest' && route.tab !== 'welcome') api<AuthSession>('/auth/session').then(setSession, (e) => setError(keepFailure(e))); }, [route.tab]);
  useEffect(() => { if (session?.signedIn) reload().catch((e) => setError(keepFailure(e))); }, [session, reload]);
  // Nobody signed in (a sign-out, an ended session): the last person's language and kid register go with them.
  useEffect(() => { if (session && !session.signedIn) void signedOutLanguage(); }, [session]);
  useKeepSubscription(session?.signedIn && !open ? household?.me.id ?? null : null);
  // Family settings are the admins' (slice 1.7): anyone else who opens /household lands on Family, at /family, which
  // says whom to ask. The line goes once they move on.
  const notAdmin = route.tab === 'household' && household !== null && household.me.role !== 'admin';
  const [askAdmin, setAskAdmin] = useState(false);
  useLayoutEffect(() => { if (notAdmin) { setAskAdmin(true); replace('/family'); } }, [notAdmin, replace]);
  useEffect(() => { if (path !== '/family' && path !== '/household') setAskAdmin(false); }, [path]);
  // One's own page is "About you" (slice 4.8, Family RC3: one home): /family/{own id} (a notice, a row of Family
  // settings, an old bookmark) is /you, in its place, as a non-admin's /household is /family.
  const ownPage = route.tab === 'family' && household !== null && route.person === household.me.id;
  useLayoutEffect(() => { if (ownPage) replace('/you'); }, [ownPage, replace]);

  const signedIn = (s: AuthSession) => { setSession(s); go('/'); };
  const signOut = async () => {
    // This device gets nothing more for this person (the server ends it with the session too).
    await unsubscribeThisDevice();
    await api('/auth/sign-out', { method: 'POST' }).catch(() => undefined);
    setAccount(false);
    setHousehold(null);
    setSession(await api<AuthSession>('/auth/session'));
    go('/');
  };

  // A guest has no account: their page needs no session (and the household's sign-in is never shown to them).
  if (route.tab === 'guest') return <Guest />;
  // Someone the edge sent here before signing in (ADR 0014): Keepsake's face and the edge's Sign in, nothing more.
  if (route.tab === 'welcome') return <Welcome />;
  // nobody known to be signed in: a language chosen here is this device's, saved to the person at their next sign-in
  if (error) return <main className="ks-auth tone-deep has-orbs" id="main"><Balls n={2} /><div className="ks-auth-inner"><Logo size="sm" /><Notice kind="error" title={t('shell.noAnswer')}>{message(error.e)}</Notice><AuthFoot choose={(code) => chooseLanguage(code, false)} /></div></main>;
  if (!session) return <main className="ks-auth" id="main"><Loading /></main>;
  if (route.tab === 'setup' || route.tab === 'enrol') return <Nav.Provider value={go}><Enrol kind={route.tab} token={token} onSignedIn={signedIn} /></Nav.Provider>;
  if (!session.signedIn) return <Nav.Provider value={go}><SignIn session={session} onSignedIn={signedIn} /></Nav.Provider>;
  if (!household) return <main className="ks-auth" id="main"><Loading /></main>;

  if (needsBirthday(household.me)) {
    return <HouseholdContext.Provider value={{ household, reload }}><AskBirthday onSignOut={household.mode === 'standalone' ? () => void signOut() : undefined} /></HouseholdContext.Provider>;
  }

  const shown: Route = notAdmin ? { tab: 'family' } : ownPage ? { tab: 'you' } : route;
  // "Show {kid} their list" (slice 5.7): the whole screen, no tab bar, no account; left by holding its corner
  if (shown.tab === 'show') {
    return (
      <Nav.Provider value={go}>
        <HouseholdContext.Provider value={{ household, reload }}>
          <Show key={shown.person} id={shown.person} arrival={arrival} leave={(how, to) => { if (how === 'back') history.go(-2); else if (how === 'over') backThen(to); else replace(to); }} />
        </HouseholdContext.Provider>
      </Nav.Provider>
    );
  }
  return (
    <Nav.Provider value={go}>
      <HouseholdContext.Provider value={{ household, reload }}>
        <AccountContext.Provider value={() => setAccount(true)}>
          <a className="skip" href="#main">{t('shell.skip')}</a>
          <AddingProvider>
            <Bar route={shown} onAccount={() => setAccount(true)} />
            {/* keyed by the page shown, so Family stays as it is when a non-admin's /household becomes /family */}
            <main id="main" className={`ks-page vt-screen${shown.tab === 'household' || shown.tab === 'you' || (shown.tab === 'celebrations' && !shown.celebration) ? ' is-plain' : ''}`} key={notAdmin ? '/family' : ownPage ? '/you' : path} data-arrive={arrival}>
              {shown.tab === 'wishes' && <MyWishes list={shown.list} />}
              {shown.tab === 'family' && (shown.person ? <Person key={shown.person} id={shown.person} /> : <Family askAdmin={askAdmin || notAdmin} />)}
              {shown.tab === 'household' && <HouseholdPage />}
              {shown.tab === 'you' && <You />}
              {shown.tab === 'celebrations' && (shown.celebration ? <CelebrationView key={shown.celebration} id={shown.celebration} /> : <Celebrations />)}
            </main>
          </AddingProvider>
          <AccountSheet open={account} onClose={() => setAccount(false)} onSignOut={household.mode === 'standalone' ? signOut : undefined} />
        </AccountContext.Provider>
      </HouseholdContext.Provider>
    </Nav.Provider>
  );
}

/**
 * The way round, the same three words on every screen: at the bottom under the thumb on a phone (with the plus), at the
 * top on anything wider (with "Add a wish").
 */
function Bar({ route, onAccount }: { route: Route; onAccount: () => void }) {
  const { household } = useContext(HouseholdContext)!;
  const { plus } = useAdding();
  const me = household.me;
  const deep = place(pathOf(route)).depth > 0;
  const tabs = useTilt<HTMLElement>('a', '.ks-tab-face');
  return (
    <header className={`ks-bar${deep ? ' is-deep' : ''}`}>
      <span className="ks-mark-tap" onClick={(e) => hop(e.currentTarget)}><Link to="/" className="ks-mark" aria-label={t('shell.home')}><Mark /></Link></span>
      <nav ref={tabs} className="ks-tabbar vt-tabs" aria-label="Keepsake">
        {TABS.map((tab) => <Link key={tab.tab} to={tab.to} aria-current={tabOf(route) === tab.tab ? 'page' : undefined}><span className="ks-tab-face">{t(tab.label)}</span></Link>)}
      </nav>
      <PlusButton plus={plus} />
      <button type="button" className="ks-me" onClick={onAccount} aria-label={t('shell.account', { name: me.name })}>{me.name.slice(0, 1).toUpperCase()}</button>
    </header>
  );
}
