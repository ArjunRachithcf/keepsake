// Signing in (standalone: passkeys only), the public welcome under HomersLab (/welcome, ADR 0014 and 0020), and the one-time
// links: the first admin's setup link (/setup#token) and an invite (/enrol#token). The token is read from the #fragment,
// kept in memory only, and taken out of the address bar and history at once. The logo kit's lockup leads each of them;
// on a desktop the words sit beside the card.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, DEFAULT_EDGE_NAME, keepFailure, message, refused, type AuthSession, type Failure, type Welcome as WelcomeAnswer } from '../api';
import { Icon } from '../icons';
import { enrolOptions, finishEnrol, PasskeyNotUsed, signIn } from '../passkeys';
import { Field, Notice, tabTitle, useBusy, Balls } from '../ui';
import { Logo } from '../logo';
import { AuthFoot } from '../language-pick';
import { chooseLanguage, language, rich, t, useLocale, type MessageKey } from '../i18n';

/** The one-time link's token, taken out of the address at once; the query stays (`?l=fr`: the page's language, which
 *  the page reads again once it finds nobody signed in). */
export function takeToken(): string | null {
  const t = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
}

/** What kind of device this is, as the catalogue's `passkey.*` messages choose by it (`other` for one it cannot tell). */
export type DeviceKind = 'iPhone' | 'iPad' | 'mac' | 'androidPhone' | 'androidTablet' | 'chromebook' | 'windows' | 'linux' | 'other';
export function deviceKind(ua: string): DeviceKind {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return 'iPad';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'androidPhone' : 'androidTablet';
  if (/CrOS/.test(ua)) return 'chromebook';
  if (/Windows/.test(ua)) return 'windows';
  if (/Linux/.test(ua)) return 'linux';
  return 'other';
}
/**
 * A sensible name for the passkey made now, in the page's language: the person's and the device's ("Inês’s iPhone",
 * "iPhone d’Inês"), or the device's alone ("This iPhone"). It is only filled in: the person may change it.
 */
export const passkeyName = (name: string, ua: string) => {
  const device = deviceKind(ua);
  const n = name.trim();
  return n ? t('passkey.nameOf', { name: n, device }) : t('passkey.nameThis', { device });
};

/** The server's code for a link that is unknown, used or expired (the same for each: it names no reason). */
const LINK_GONE = 'link_gone';
/** The server's code for a passkey that matched nobody (one answer for every failure). */
const NO_MATCH = 'passkey_no_match';
/** Where the setup link is written, beside the data folder (the server's keys folder): a path, never translated. */
const SETUP_FILE = 'keys/setup-link.txt';

/**
 * Why signing in did not work, in words that say what to do: no passkey here matched anyone, or the browser used
 * none (it cannot tell us whether there was none for Keepsake on this device or the window was closed).
 */
export function signInWords(e: unknown): string {
  if (refused(e, 401, NO_MATCH)) return t('signIn.noPasskey');
  if (e instanceof PasskeyNotUsed) return t('signIn.noPasskeyRetry');
  return message(e);
}

/** Why a one-time link did not work: a setup link is replaced once it expired (within a minute, while Keepsake runs), or spent by its use. */
export function linkWords(kind: 'setup' | 'enrol', e: unknown): string {
  if (refused(e, 401, LINK_GONE)) return kind === 'setup' ? t('enrol.setupGone', { file: SETUP_FILE }) : t('enrol.inviteGone');
  return message(e);
}

/** The frame of the pages before an account: the lockup, a line about this Keepsake, the words and the card, and at its
 *  foot the language (slice 2.5: this device's, saved to the person at their next sign-in) and the text size on this
 *  device (slice 0.7b). */
function AuthFrame({ badge, intro, children, foot }: { badge?: ReactNode; intro: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="ks-auth tone-deep has-orbs" id="main">
      <Balls n={2} />
      <div className="ks-auth-inner">
        <div className="ks-auth-bar">
          <span className="ks-narrow"><Logo size="sm" /></span>
          <span className="ks-wide" aria-hidden="true" />
          {badge}
        </div>
        <div className="ks-auth-split">
          <div className="ks-auth-intro"><Logo size="lg" />{intro}</div>
          {children}
        </div>
        {foot && <p className="footnote">{foot}</p>}
        <AuthFoot choose={signedOutChoice} />
      </div>
    </main>
  );
}

/** A language chosen before an account: this device's, saved to the person once they sign in. */
const signedOutChoice = (code: Parameters<typeof chooseLanguage>[0]) => chooseLanguage(code, false);

const Host = () => <span className="pill"><span className="dot dot-green dot-sm" aria-hidden="true" /><span className="mono">{location.host}</span></span>;


/**
 * Where someone stands, as the edge's own pages and mails say it (ADR 0020): `?s=waiting` after asking to join,
 * `approved` once let in, `invited` once an invitation made the account. Any other value, or none, is the plain welcome.
 * Read by the page only: never sent to the server, and it grants nothing (anyone may type it). `invited` is where the
 * invitation flow lands once the account exists, never the invitation message itself (its token cannot pass through
 * here). The words say to sign in even without a sign-in address (homerslab with KEEPSAKE_SIGN_IN_URL unset, so no
 * button): the edge's links come from an edge that has one, and its front door still signs people in.
 */
export type WelcomeState = 'waiting' | 'approved' | 'invited';
export function welcomeState(search: string): WelcomeState | null {
  const s = new URLSearchParams(search).get('s');
  return s === 'waiting' || s === 'approved' || s === 'invited' ? s : null;
}
const STATE_WORDS: Record<WelcomeState, { title: MessageKey; text: MessageKey }> = {
  waiting: { title: 'welcome.waitingTitle', text: 'welcome.waitingText' },
  approved: { title: 'welcome.approvedTitle', text: 'welcome.approvedText' },
  invited: { title: 'welcome.invitedTitle', text: 'welcome.invitedText' },
};

/**
 * An edge address carrying the page's language where the edge honours it (slice 2.5, ADR 0015): Authentik's flow pages
 * (`/if/flow/…`) read `?locale=` and draw their own screens in it when Authentik ships that language (French and
 * German; Hindi and Malayalam readers get English). Any other address is left as it is: whether a locale survives the
 * outpost's start of sign-in is not verified (ADR 0015), and an address Keepsake cannot read is never changed.
 */
export function withEdgeLanguage(url: string, lang: string, origin: string = location.origin): string {
  let u: URL;
  try { u = new URL(url, origin); } catch { return url; }
  if (!/\/if\/flow\//.test(u.pathname) || lang === 'pseudo') return url;
  u.searchParams.set('locale', lang);
  return u.origin === new URL(origin).origin && url.startsWith('/') ? u.pathname + u.search + u.hash : u.href;
}

/** What Keepsake is, beside the welcome's and the sign-in's card on a wide screen, in the page's language. */
const WelcomeIntro = () => (
  <>
    <h1>{rich('welcome.introTitle', {}, { soft: (c) => <span key="soft" className="ks-soft">{c}</span> })}</h1>
    <p>{t('welcome.introText')}</p>
  </>
);

/**
 * The public welcome (ADR 0014, 0020): where HomersLab's edge sends someone who opens Keepsake signed out, instead of
 * straight to its sign-in. It asks the server one thing, `/api/welcome` (a guest path: operator settings, nothing of the
 * household), and offers three doors: "Sign in with your {edge} account", a plain link to the edge's start of sign-in
 * (never a fetch: the edge's flow needs the whole page); "New in the family?", a plain link to the edge's way to ask
 * to join (`joinUrl`), or without one a word to ask for an invitation; and "Got a link from someone?", which says
 * where a guest's link opens. The edge is named only in the sign-in button. `?s=` (`welcomeState`) swaps the doors for
 * where someone stands. Without a sign-in address there is no button; standalone signs people in itself, so it goes to
 * its sign-in. Any failure, the edge's redirect of `/api/welcome` too, leaves the page where it is: going to the front
 * door from here could only bring it back here.
 */
export function Welcome() {
  useLocale();
  const [answer, setAnswer] = useState<WelcomeAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const [state] = useState(() => welcomeState(location.search));
  useEffect(() => { document.title = tabTitle('Keepsake'); }, []);
  useEffect(() => {
    api<WelcomeAnswer>('/welcome').then((a) => {
      if (a.mode === 'standalone') location.replace('/');
      else setAnswer(a);
    }, () => setFailed(true));
  }, []);
  const words = state ? STATE_WORDS[state] : null;
  const title = t(words ? words.title : 'welcome.title');
  const lede = t(words ? words.text : 'welcome.lede');
  // Someone waiting has nothing to sign in to yet: the button is there for once they are in, not the first thing to do,
  // so it is an outline, not the filled one.
  const signIn = answer?.signInUrl ? (
    <a className={state === 'waiting' ? 'btn btn-lg btn-block ks-btn-outline' : 'btn btn-primary btn-lg btn-block'} href={withEdgeLanguage(answer.signInUrl, language())}>
      {t('welcome.signIn', { edge: answer.edgeName ?? DEFAULT_EDGE_NAME })}
    </a>
  ) : null;
  return (
    <AuthFrame intro={<WelcomeIntro />}>
      <section className="glass-thick ks-auth-card is-hero ks-welcome" aria-labelledby="wl-h">
        <div className="ks-card-head">
          <div>
            <h1 className="ks-auth-title ks-narrow" id="wl-h">{words ? title : t('welcome.display')}</h1>
            <h2 className="title ks-wide">{title}</h2>
            <p className="subhead ks-wide">{lede}</p>
          </div>
        </div>
        <p className="ks-auth-lede ks-narrow">{lede}</p>
        {signIn}
        {/* Offline (the worker serves the kept page) or Keepsake not answering, which a page cannot tell apart reliably:
            the page stays, without a way on, and says one thing for both. */}
        {failed && <Notice>{t('welcome.offline')}</Notice>}
        {/* The other two doors, once the answer says whether the edge takes newcomers (offline: only the link's). */}
        {!state && (answer || failed) && (
          <ul className="group ks-doors" aria-label={t('welcome.doors')}>
            {answer && (
              <li className="row">
                <span className="row-lead"><Icon name="people" className="icon icon-md" /></span>
                <span className="row-main">
                  <span className="row-title wrap">{t('welcome.newTitle')}</span>
                  <span className="row-sub wrap">{t(answer.joinUrl ? 'welcome.newText' : 'welcome.newAsk')}</span>
                  {answer.joinUrl && <a className="btn ks-door" href={withEdgeLanguage(answer.joinUrl, language())}>{t('welcome.join')}</a>}
                </span>
              </li>
            )}
            <li className="row">
              <span className="row-lead"><Icon name="link" className="icon icon-md" /></span>
              <span className="row-main">
                <span className="row-title wrap">{t('welcome.linkTitle')}</span>
                <span className="row-sub wrap">{t('welcome.linkText')}</span>
              </span>
            </li>
          </ul>
        )}
      </section>
    </AuthFrame>
  );
}

/** A command or a file in a sentence (<code>). */
const code = (c: ReactNode[]) => <code key="code">{c}</code>;

export function SignIn({ session, onSignedIn }: { session: AuthSession; onSignedIn: (s: AuthSession) => void }) {
  useLocale();
  const [busy, guard] = useBusy();
  // the failure, written when shown (keepFailure): a change of language rewrites it
  const [error, setError] = useState<Failure | null>(null);
  useEffect(() => { document.title = tabTitle('Keepsake'); }, []);
  if (session.mode === 'homerslab') {
    return (
      <AuthFrame intro={<WelcomeIntro />}>
        <section className="glass-thick ks-auth-card" aria-labelledby="si-h">
          <div className="ks-card-head"><h2 className="title" id="si-h">{t('signIn.fromEdge', { edge: session.edgeName ?? DEFAULT_EDGE_NAME })}</h2></div>
          {/* the name is the household's (KEEPSAKE_EDGE_NAME), else Homeward */}
          <p className="ks-auth-lede">{t('signIn.edgeSignsIn', { edge: session.edgeName ?? DEFAULT_EDGE_NAME })}</p>
        </section>
      </AuthFrame>
    );
  }
  const go = async () => {
    if (!guard.start()) return; setError(null);
    try { onSignedIn(await signIn()); } catch (e) { setError(keepFailure(e)); } finally { guard.end(); }
  };
  return (
    <AuthFrame badge={<Host />} intro={<WelcomeIntro />}>
      <section className="glass-thick ks-auth-card is-hero" aria-labelledby="si-h">
        <div className="ks-card-head">
          <div>
            <h1 className="ks-auth-title ks-narrow" id="si-h">{t('welcome.display')}</h1>
            <h2 className="title ks-wide">{t('signIn.title')}</h2>
            <p className="subhead ks-wide">{t('signIn.sub')}</p>
          </div>
        </div>
        <p className="ks-auth-lede ks-narrow">{t('signIn.lede')}</p>
        {session.setupNeeded && <Notice title={t('signIn.setupTitle')}>{rich('signIn.setupBody', { file: SETUP_FILE }, { code })}</Notice>}
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void go()} aria-busy={busy} disabled={busy}>
          <Icon name="key" className="icon icon-md" />{t(busy ? 'signIn.waiting' : 'signIn.button')}
        </button>
        {error && <Notice kind="error">{signInWords(error.e)}</Notice>}
        <ul className="group" aria-label={t('signIn.noPasskeyHere')}>
          <li className="row"><span className="row-lead"><Icon name="link" className="icon icon-md" /></span><span className="row-main"><span className="row-title">{t('signIn.newTitle')}</span><span className="row-sub wrap">{t('signIn.newText')}</span></span></li>
          <li className="row"><span className="row-lead"><Icon name="shield" className="icon icon-md" /></span><span className="row-main"><span className="row-title">{t('signIn.lostTitle')}</span><span className="row-sub wrap">{rich('signIn.lostText', { command: 'keepsake recover' }, { code })}</span></span></li>
        </ul>
      </section>
    </AuthFrame>
  );
}

export function Enrol({ kind, token, onSignedIn }: { kind: 'setup' | 'enrol'; token: string | null; onSignedIn: (s: AuthSession) => void }) {
  const { language } = useLocale();
  const id = useId();
  const h1 = useRef<HTMLHeadingElement>(null);
  const [name, setName] = useState('');
  const [label, setLabel] = useState(() => passkeyName('', navigator.userAgent));
  const [labelTouched, setLabelTouched] = useState(false);
  const [invitee, setInvitee] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  // what went wrong, written when shown so a change of language rewrites it: a link without its token, or a failure
  const [error, setError] = useState<Failure | 'incomplete' | null>(token ? null : 'incomplete');
  useEffect(() => {
    if (!token) return;
    if (kind === 'enrol') { enrolOptions(token).then((s) => setInvitee(s.person.name), (e) => setError(keepFailure(e))); return; }
    // The setup link is checked before anyone types a name: without one the server answers "name: required" (400)
    // for a good link and the 401 for a replaced or used one, so a stale link says so at once.
    enrolOptions(token).then(() => undefined, (e) => { if (!(e instanceof ApiError && e.status === 400)) setError(keepFailure(e)); });
  }, [kind, token]);
  // The passkey's name follows the person's ("Inês’s iPhone") and the page's language until they change it themselves.
  const who = kind === 'setup' ? name : invitee ?? '';
  useEffect(() => { if (!labelTouched) setLabel(passkeyName(who, navigator.userAgent)); }, [who, labelTouched, language]);
  const title = kind === 'setup' ? t('enrol.setupTitle') : invitee ? t('enrol.welcome', { name: invitee }) : t('enrol.makeTitle');
  useEffect(() => { document.title = tabTitle(title); }, [title]);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!guard.start()) return; setError(null);
    try { onSignedIn(await finishEnrol(await enrolOptions(token, kind === 'setup' ? name.trim() : undefined), label.trim() || t('passkey.default'))); }
    catch (err) { setError(keepFailure(err)); } finally { guard.end(); }
  };
  const lede = t(kind === 'setup' ? 'enrol.setupLede' : 'enrol.lede');
  return (
    <AuthFrame badge={<span className="pill">{t(kind === 'setup' ? 'enrol.setupBadge' : 'enrol.inviteBadge')}</span>}
      intro={<><p className="ks-auth-display" aria-hidden="true">{rich('enrol.display', { title }, { soft: (c) => <span key="soft" className="ks-soft">{c}</span> })}</p><p>{lede}</p></>}
      foot={t(kind === 'setup' ? 'enrol.setupFoot' : 'enrol.foot')}>
      <section className="glass-thick ks-auth-card" aria-labelledby={`${id}-h`}>
        <div className="ks-center">
          <h1 className="ks-auth-title" id={`${id}-h`} ref={h1} tabIndex={-1}>{title}</h1>
          <p className="ks-auth-lede">{lede}</p>
        </div>
        <form className="fields" onSubmit={go} noValidate>
          {kind === 'setup' && (
            <Field label={t('enrol.name')} id={`${id}-n`} hint={t('enrol.nameHint')}>
              <input className="input" id={`${id}-n`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="given-name" aria-describedby={`${id}-n-hint`} />
            </Field>
          )}
          <Field label={t('enrol.label')} id={`${id}-l`} hint={t('enrol.labelHint')}>
            <input className="input" id={`${id}-l`} value={label} onChange={(e) => { setLabel(e.target.value); setLabelTouched(true); }} maxLength={40} autoComplete="off" aria-describedby={`${id}-l-hint`} />
          </Field>
          <button type="submit" className="btn btn-primary btn-lg btn-block" aria-busy={busy} disabled={busy || !token || (kind === 'setup' && !name.trim())}>
            <Icon name="key" className="icon icon-md" />{t(busy ? 'signIn.waiting' : 'enrol.create')}
          </button>
          {error && <Notice kind="error">{error === 'incomplete' ? t('enrol.incomplete') : linkWords(kind, error.e)}</Notice>}
        </form>
      </section>
    </AuthFrame>
  );
}
