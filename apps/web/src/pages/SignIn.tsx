// Signing in (standalone: passkeys only), the public welcome under HomersLab (/welcome, ADR 0014 and 0020), and the one-time
// links: the first admin's setup link (/setup#token) and an invite (/enrol#token). The token is read from the #fragment,
// kept in memory only, and taken out of the address bar and history at once. The logo kit's lockup leads each of them;
// on a desktop the words sit beside the card.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, DEFAULT_EDGE_NAME, message, refused, type AuthSession, type Welcome as WelcomeAnswer } from '../api';
import { Icon } from '../icons';
import { enrolOptions, finishEnrol, PasskeyNotUsed, signIn } from '../passkeys';
import { Field, Notice, tabTitle, useBusy, Balls } from '../ui';
import { Logo } from '../logo';
import { TextSizePick } from '../text-size';
import { rich, t, useLocale, type MessageKey } from '../i18n';

export function takeToken(): string | null {
  const t = location.hash.slice(1);
  if (location.hash) history.replaceState(null, '', location.pathname);
  return /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
}

/** What this device is, in a word, for its passkey's name ("Inês’s iPhone"). */
export function deviceWord(ua: string): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return 'iPad';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  if (/CrOS/.test(ua)) return 'Chromebook';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Linux/.test(ua)) return 'Linux PC';
  return 'device';
}
/** A sensible name for the passkey made now: the person's and the device's ("Inês’s iPhone"), or the device's alone. */
export const passkeyName = (name: string, ua: string) => {
  const d = deviceWord(ua);
  const n = name.trim();
  return n ? `${n}’s ${d}` : d === 'device' ? 'This device' : `This ${d}`;
};

/** The server's code for a link that is unknown, used or expired (the same for each: it names no reason). */
const LINK_GONE = 'link_gone';
/** The server's code for a passkey that matched nobody (one answer for every failure). */
const NO_MATCH = 'passkey_no_match';
export const NO_PASSKEY = 'No passkey for Keepsake on this device yet. Ask an admin for a sign-in link.';

/**
 * Why signing in did not work, in words that say what to do: no passkey here matched anyone, or the browser used
 * none (it cannot tell us whether there was none for Keepsake on this device or the window was closed).
 */
export function signInWords(e: unknown): string {
  if (refused(e, 401, NO_MATCH)) return NO_PASSKEY;
  if (e instanceof PasskeyNotUsed) return `${NO_PASSKEY} If there is one, try again.`;
  return message(e);
}

/** Why a one-time link did not work: a setup link is replaced once it expired (within a minute, while Keepsake runs), or spent by its use. */
export function linkWords(kind: 'setup' | 'enrol', e: unknown): string {
  if (refused(e, 401, LINK_GONE)) {
    return kind === 'setup'
      ? 'This setup link has been replaced, used or has expired. Use the newest one in keys/setup-link.txt: one that expires is replaced there within a minute.'
      : 'This sign-in link was used, cancelled or replaced, or it has expired. Ask whoever made it for a new one.';
  }
  return message(e);
}

/** The frame of the pages before an account: the lockup, a line about this Keepsake, the words and the card, and the
 *  text size on this device at its foot (slice 0.7b). */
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
        <TextSizePick />
      </div>
    </main>
  );
}

const Host = () => <span className="pill"><span className="dot dot-green dot-sm" aria-hidden="true" /><span className="mono">{location.host}</span></span>;

/** What Keepsake is, beside the sign-in card (the welcome's own, in the catalogue, is `WelcomeIntro`; this one joins it with 2.2). */
const intro = (
  <>
    <h1>Wishes and celebrations for the family. <span className="ks-soft">The surprise stays a surprise.</span></h1>
    <p>Every wish for a birthday, for Christmas or for any time; names drawn so only you know yours; questions asked anonymously. What others get you, Keepsake never tells you.</p>
  </>
);

/** What the card under HomersLab says to someone it signed in without a role: the name is the household's (KEEPSAKE_EDGE_NAME), else Homeward. */
const signsYouIn = (edgeName: string | null | undefined) => `${edgeName ?? DEFAULT_EDGE_NAME} signs you in; Keepsake has no sign-in of its own here.`;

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

/** What Keepsake is, beside the welcome's card on a wide screen, in the page's language. */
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
    <a className={state === 'waiting' ? 'btn btn-lg btn-block ks-btn-outline' : 'btn btn-primary btn-lg btn-block'} href={answer.signInUrl}>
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
                  {answer.joinUrl && <a className="btn ks-door" href={answer.joinUrl}>{t('welcome.join')}</a>}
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

export function SignIn({ session, onSignedIn }: { session: AuthSession; onSignedIn: (s: AuthSession) => void }) {
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { document.title = tabTitle('Keepsake'); }, []);
  if (session.mode === 'homerslab') {
    return (
      <AuthFrame intro={intro}>
        <section className="glass-thick ks-auth-card" aria-labelledby="si-h">
          <div className="ks-card-head"><h2 className="title" id="si-h">Open Keepsake from {session.edgeName ?? DEFAULT_EDGE_NAME}</h2></div>
          <p className="ks-auth-lede">{signsYouIn(session.edgeName)}</p>
        </section>
      </AuthFrame>
    );
  }
  const go = async () => {
    if (!guard.start()) return; setError(null);
    try { onSignedIn(await signIn()); } catch (e) { setError(signInWords(e)); } finally { guard.end(); }
  };
  return (
    <AuthFrame badge={<Host />} intro={intro}>
      <section className="glass-thick ks-auth-card is-hero" aria-labelledby="si-h">
        <div className="ks-card-head">
          <div>
            <h1 className="ks-auth-title ks-narrow" id="si-h">Wishes and celebrations for the family</h1>
            <h2 className="title ks-wide">Sign in</h2>
            <p className="subhead ks-wide">With the passkey on this computer or your phone.</p>
          </div>
        </div>
        <p className="ks-auth-lede ks-narrow">What others get you stays a surprise. Your passkey signs you in; there is no password.</p>
        {session.setupNeeded && (
          <Notice title="Keepsake needs its first admin.">
            Open the setup link in the file <code>keys/setup-link.txt</code>, beside Keepsake’s data folder. It works once, for 24 hours; a restart keeps it until then, and a new one is written there once it expires.
          </Notice>
        )}
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void go()} aria-busy={busy} disabled={busy}>
          <Icon name="key" className="icon icon-md" />{busy ? 'Waiting for your passkey…' : 'Sign in with a passkey'}
        </button>
        {error && <Notice kind="error">{error}</Notice>}
        <ul className="group" aria-label="No passkey here?">
          <li className="row"><span className="row-lead"><Icon name="link" className="icon icon-md" /></span><span className="row-main"><span className="row-title">New here?</span><span className="row-sub wrap">An admin of the household makes you a sign-in link.</span></span></li>
          <li className="row"><span className="row-lead"><Icon name="shield" className="icon icon-md" /></span><span className="row-main"><span className="row-title">Lost every device?</span><span className="row-sub wrap">An admin can reset your passkeys; you are told first and can call it off. An admin who lost every passkey asks whoever runs Keepsake for a recovery link (<code>keepsake recover</code>).</span></span></li>
        </ul>
      </section>
    </AuthFrame>
  );
}

export function Enrol({ kind, token, onSignedIn }: { kind: 'setup' | 'enrol'; token: string | null; onSignedIn: (s: AuthSession) => void }) {
  const id = useId();
  const h1 = useRef<HTMLHeadingElement>(null);
  const [name, setName] = useState('');
  const [label, setLabel] = useState(() => passkeyName('', navigator.userAgent));
  const [labelTouched, setLabelTouched] = useState(false);
  const [invitee, setInvitee] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  const [error, setError] = useState<string | null>(token ? null : 'This link is incomplete. Open the whole link again.');
  useEffect(() => {
    if (!token) return;
    if (kind === 'enrol') { enrolOptions(token).then((s) => setInvitee(s.person.name), (e) => setError(linkWords(kind, e))); return; }
    // The setup link is checked before anyone types a name: without one the server answers "name: required" (400)
    // for a good link and the 401 for a replaced or used one, so a stale link says so at once.
    enrolOptions(token).then(() => undefined, (e) => { if (!(e instanceof ApiError && e.status === 400)) setError(linkWords(kind, e)); });
  }, [kind, token]);
  // The passkey's name follows the person's ("Inês’s iPhone") until they change it themselves.
  const who = kind === 'setup' ? name : invitee ?? '';
  useEffect(() => { if (!labelTouched) setLabel(passkeyName(who, navigator.userAgent)); }, [who, labelTouched]);
  const title = kind === 'setup' ? 'Set up Keepsake' : invitee ? `Welcome, ${invitee}` : 'Make your passkey';
  useEffect(() => { document.title = tabTitle(title); }, [title]);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!guard.start()) return; setError(null);
    try { onSignedIn(await finishEnrol(await enrolOptions(token, kind === 'setup' ? name.trim() : undefined), label.trim() || 'Passkey')); }
    catch (err) { setError(linkWords(kind, err)); } finally { guard.end(); }
  };
  const lede = kind === 'setup' ? 'You become the household’s admin. A passkey on this device signs you in; there is no password.' : 'A passkey on this device signs you in; there is no password.';
  return (
    <AuthFrame badge={<span className="pill">{kind === 'setup' ? 'One-time setup link' : 'One-time sign-in link'}</span>}
      intro={<><p className="ks-auth-display" aria-hidden="true">{title}. <span className="ks-soft">No password, ever.</span></p><p>{lede}</p></>}
      foot={kind === 'setup' ? 'The link works once and only on this machine’s address. Nobody becomes admin by arriving first.' : 'The link works once. Whoever made it can make you another.'}>
      <section className="glass-thick ks-auth-card" aria-labelledby={`${id}-h`}>
        <div className="ks-center">
          <h1 className="ks-auth-title" id={`${id}-h`} ref={h1} tabIndex={-1}>{title}</h1>
          <p className="ks-auth-lede">{lede}</p>
        </div>
        <form className="fields" onSubmit={go} noValidate>
          {kind === 'setup' && (
            <Field label="Your name" id={`${id}-n`} hint="As the family calls you.">
              <input className="input" id={`${id}-n`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="given-name" aria-describedby={`${id}-n-hint`} />
            </Field>
          )}
          <Field label="A name for this passkey" id={`${id}-l`} hint="So you know it again in your list of passkeys.">
            <input className="input" id={`${id}-l`} value={label} onChange={(e) => { setLabel(e.target.value); setLabelTouched(true); }} maxLength={40} autoComplete="off" aria-describedby={`${id}-l-hint`} />
          </Field>
          <button type="submit" className="btn btn-primary btn-lg btn-block" aria-busy={busy} disabled={busy || !token || (kind === 'setup' && !name.trim())}>
            <Icon name="key" className="icon icon-md" />{busy ? 'Waiting for your passkey…' : 'Create a passkey'}
          </button>
          {error && <Notice kind="error">{error}</Notice>}
        </form>
      </section>
    </AuthFrame>
  );
}
