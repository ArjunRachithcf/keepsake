// Keepsake's web app (spec §4): Wishes, Family and Year, one bar for every screen size (at the bottom of a phone, on top
// of anything wider), and the account; the sign-in and the one-time links before them. A screen never calls the network
// beyond Keepsake's own API.
import { setTimeZone } from './format';
import { useCallback, useContext, useEffect, useState } from 'react';
import { AddingProvider, useAdding } from './adding';
import { api, message, type AuthSession, type Household } from './api';
import { HouseholdContext } from './household';
import { AskBirthday, needsBirthday } from './birthday';
import { Celebrations, CelebrationView } from './pages/Celebrations';
import { Family } from './pages/Family';
import { HouseholdPage } from './pages/HouseholdPage';
import { MyWishes } from './pages/MyWishes';
import { Person } from './pages/Person';
import { Enrol, SignIn, takeToken, Welcome } from './pages/SignIn';
import { Guest } from './pages/Guest';
import { Nav, pathOf, place, useRouter, type Route } from './router';
import { ConfirmHost, Link, Notice, Balls } from './ui';
import { hop, Loading, Logo, Mark } from './logo';
import { Icon } from './icons';
import { unsubscribeThisDevice, useKeepSubscription } from './notify';
import { AccountContext, AccountSheet } from './account';
import { useTilt } from './tilt';

const TABS: { to: string; tab: 'wishes' | 'family' | 'celebrations'; label: string }[] = [
  { to: '/', tab: 'wishes', label: 'Wishes' },
  { to: '/family', tab: 'family', label: 'Family' },
  { to: '/celebrations', tab: 'celebrations', label: 'Year' },
];
/** The tab a page is under (Household is Family's, on a phone). */
const tabOf = (r: Route) => (r.tab === 'household' ? 'family' : r.tab);

export function App() {
  return <ConfirmHost><Keepsake /></ConfirmHost>;
}

function Keepsake() {
  const { route, path, arrival, go } = useRouter();
  const [token] = useState(() => (route.tab === 'setup' || route.tab === 'enrol' ? takeToken() : null));
  const [session, setSession] = useState<AuthSession | null>(null);
  const [household, setHousehold] = useState<Household | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState(false);

  const reload = useCallback(async () => { const h = await api<Household>('/household'); setTimeZone(h.timeZone); setHousehold(h); }, []);
  // A guest's page and the welcome ask nothing of the household: under HomersLab their visitors are not signed in, and
  // /auth/session would answer them with the edge's redirect. Every other tab asks again when it is opened.
  const open = route.tab === 'guest' || route.tab === 'welcome';
  useEffect(() => { if (route.tab !== 'guest' && route.tab !== 'welcome') api<AuthSession>('/auth/session').then(setSession, (e) => setError(message(e))); }, [route.tab]);
  useEffect(() => { if (session?.signedIn) reload().catch((e) => setError(message(e))); }, [session, reload]);
  useKeepSubscription(session?.signedIn && !open ? household?.me.id ?? null : null);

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
  if (error) return <main className="ks-auth tone-deep has-orbs" id="main"><Balls n={2} /><div className="ks-auth-inner"><Logo size="sm" /><Notice kind="error" title="Keepsake did not answer.">{error}</Notice></div></main>;
  if (!session) return <main className="ks-auth" id="main"><Loading /></main>;
  if (route.tab === 'setup' || route.tab === 'enrol') return <Nav.Provider value={go}><Enrol kind={route.tab} token={token} onSignedIn={signedIn} /></Nav.Provider>;
  if (!session.signedIn) return <Nav.Provider value={go}><SignIn session={session} onSignedIn={signedIn} /></Nav.Provider>;
  if (!household) return <main className="ks-auth" id="main"><Loading /></main>;

  if (needsBirthday(household.me)) {
    return <HouseholdContext.Provider value={{ household, reload }}><AskBirthday onSignOut={household.mode === 'standalone' ? () => void signOut() : undefined} /></HouseholdContext.Provider>;
  }

  const admin = household.me.role === 'admin';
  return (
    <Nav.Provider value={go}>
      <HouseholdContext.Provider value={{ household, reload }}>
        <AccountContext.Provider value={() => setAccount(true)}>
          <a className="skip" href="#main">Skip to the page</a>
          <AddingProvider>
            <Bar route={route} onAccount={() => setAccount(true)} />
            <main id="main" className={`ks-page vt-screen${route.tab === 'household' || (route.tab === 'celebrations' && !route.celebration) ? ' is-plain' : ''}`} key={path} data-arrive={arrival}>
              {route.tab === 'wishes' && <MyWishes list={route.list} />}
              {route.tab === 'family' && (route.person ? <Person key={route.person} id={route.person} /> : <Family />)}
              {route.tab === 'household' && (admin ? <HouseholdPage /> : <Family />)}
              {route.tab === 'celebrations' && (route.celebration ? <CelebrationView key={route.celebration} id={route.celebration} /> : <Celebrations />)}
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
      <span className="ks-mark-tap" onClick={(e) => hop(e.currentTarget)}><Link to="/" className="ks-mark" aria-label="Keepsake, my wishes"><Mark /></Link></span>
      <nav ref={tabs} className="ks-tabbar vt-tabs" aria-label="Keepsake">
        {TABS.map((t) => <Link key={t.tab} to={t.to} aria-current={tabOf(route) === t.tab ? 'page' : undefined}><span className="ks-tab-face">{t.label}</span></Link>)}
      </nav>
      <button type="button" className="ks-plus" onClick={plus.run} aria-label={plus.label}><Icon name="plus" /><span className="ks-wide">{plus.label}</span></button>
      <button type="button" className="ks-me" onClick={onAccount} aria-label={`${me.name}, your account`}>{me.name.slice(0, 1).toUpperCase()}</button>
    </header>
  );
}
