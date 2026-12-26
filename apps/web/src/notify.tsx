// What is new (ADR 0010): the notices on My wishes, push on this device (Family), "Remind me" (a person's page) and
// writing a thank-you. A push itself says only "Something new in Keepsake" (public/sw.js); what it was about is read
// here, through the API, as the person.
import { useCallback, useEffect, useId, useState } from 'react';
import { api, message, type Notice as NoticeT, type Notices, type PushInfo, type Thanks } from './api';
import { batchDaily, day } from './format';
import { b64uToBytes, browserOwner, freshSubscription, syncSubscription, type PushServer } from './push';
import { useHousehold } from './household';
import { Avatar, Group, Link, Notice, Switch, useBusy } from './ui';
import { Icon } from './icons';
import { play } from './motion';
import { t, useLocale } from './i18n';

/** A kind this release does not know yet renders nothing (slice 0.8): a newer server may send one to a shell the service
 * worker kept, or to a tab left open across a release. The `never` keeps the switch exhaustive for the type checker. */
const unknownKind = (_kind: never): null => null;

/**
 * A notice's sentence and where it leads. `isKid`: whether someone is a kid, whose questions their parents answer
 * (slice 1.3): a question for a kid reaches the parent, not the kid, and an answer to one is the parent's.
 */
export function noticeText(n: NoticeT, isMe: (id: string | undefined) => boolean, isKid: (id: string) => boolean = () => false): { text: string; to: string | null } | null {
  const c = n.celebration;
  switch (n.kind) {
    case 'question': return { text: n.person && !isMe(n.person.id) ? t('notice.questionFor', { name: n.person.name }) : t('notice.question'), to: '/' };
    case 'answered': return { text: n.person && isKid(n.person.id) ? t('notice.answeredKid', { name: n.person.name }) : t('notice.answered', { name: n.person?.name ?? t('person.someone') }), to: n.person ? `/family/${n.person.id}` : null };
    case 'draw': return { text: c ? `Names are drawn for ${c.name}: open yours` : 'Names are drawn: open yours', to: c ? `/celebrations/${c.id}` : null };
    case 'remind': return { text: n.person ? `${n.person.name}’s ${c?.name ?? 'celebration'} is coming` : `${c?.name ?? 'A celebration'} is coming`, to: n.person ? `/family/${n.person.id}` : c ? `/celebrations/${c.id}` : null };
    case 'reveal': return { text: c ? `${c.name}: everyone’s draw is shown now` : 'A draw is shown now', to: c ? `/celebrations/${c.id}` : null };
    // to the person, and to a kid's parents: the gifts may be the kid's
    case 'say_thanks': return { text: c ? t('notice.sayThanks', { celebration: c.name }) : t('notice.sayThanksAny'), to: null };
    case 'thanked': return { text: `${n.person?.name ?? 'Someone'} thanked you`, to: null };
    // Gate routes M1: a reset of someone's sign-in, asked or done, and by whom.
    case 'reset_asked': return n.person && isMe(n.person.id)
      ? { text: `${n.by?.name ?? 'An admin'} asked to reset your sign-in: if you did not lose your devices, call it off`, to: null }
      : { text: `${n.by?.name ?? 'An admin'} asked to reset ${n.person?.name ?? 'someone'}’s sign-in`, to: '/family' };
    case 'signin_reset': return n.person && isMe(n.person.id)
      ? { text: `Your sign-in was reset by ${n.by?.name ?? 'an admin'}: confirm it was you to open your draws`, to: null }
      : { text: `${n.person?.name ?? 'Someone'}’s sign-in was reset by ${n.by?.name ?? 'an admin'}`, to: null };
    // Gate re-attack 2: a new admin (C1), being signed out by someone else (C2), a group gift's target raised (Q3).
    case 'new_admin': return { text: `${n.person?.name ?? 'Someone'} is an admin now`, to: '/family' };
    case 'sessions_ended': return n.person && isMe(n.person.id)
      ? { text: `${n.by?.name ?? 'An admin'} signed you out everywhere`, to: null }
      : { text: `${n.by?.name ?? 'Someone'} signed ${n.person?.name ?? 'someone'} out everywhere`, to: null };
    case 'day_asked': return { text: c ? `Which day suits you for ${c.name}?` : 'Which day suits you?', to: c ? `/celebrations/${c.id}` : null };
    case 'day_set': return { text: c ? `The day for ${c.name} is chosen` : 'A day is chosen', to: c ? `/celebrations/${c.id}` : null };
    case 'link_asked': return { text: `${n.guest ?? 'Someone'} asked for a new link to ${n.person ? `${n.person.name}’s wishes` : c ? `${c.name}’s draw` : 'a list'}`, to: n.person ? `/family/${n.person.id}` : c ? `/celebrations/${c.id}` : null };
    // a kid's parent may have asked, and the birthday asked about may be the reader's kid's
    case 'birthday_asked': {
      const name = n.person?.name ?? t('person.someone');
      return { text: c ? t('notice.birthdayAsked', { name, celebration: c.name }) : t('notice.birthdayAskedAny', { name }), to: '/' };
    }
    case 'birthday_joined': return { text: c ? `It’s a yes: ${c.name} is one celebration` : 'It’s a yes: one celebration for both birthdays', to: c ? `/celebrations/${c.id}` : null };
    // slice 1.4: an admin ticked the reader as a kid's parent (or added the child with them as one)
    case 'parent_made': return { text: t('notice.parentMade', { by: n.by?.name ?? t('person.someone'), kid: n.person?.name ?? t('person.someone') }), to: n.person ? `/family/${n.person.id}` : null };
    case 'target_raised': return { text: `The target of a group gift for ${n.person?.name ?? 'someone'} went up`, to: n.person ? `/family/${n.person.id}` : null };
    default: return unknownKind(n.kind);
  }
}

/** The notices at the top of My wishes, while any is unread; "Mark seen" marks them read. */
export function NoticesGroup({ refresh }: { refresh: number }) {
  const { who, me, person } = useHousehold();
  const [data, setData] = useState<Notices | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => { try { setData(await api<Notices>('/notices')); } catch { setData(null); } }, []);
  useEffect(() => { void load(); }, [load, refresh]);
  // only the kinds this release can say; the unread count is theirs too, so an unknown kind never shows as "New · 1"
  const known = (data?.notices ?? []).flatMap((n) => { const t = noticeText(n, (id) => (id ? who(id).me : false), (id) => person(id)?.role === 'kid'); return t ? [{ n, t }] : []; });
  const unread = known.filter(({ n }) => !n.read).length;
  if (!data || (!unread && !all)) return known.length ? <p><button type="button" className="btn btn-plain" onClick={() => setAll(true)}>Earlier news</button></p> : null;
  const shown = all ? known : known.filter(({ n }) => !n.read);
  // read, they fold away one after another
  const seen = async (e: React.MouseEvent<HTMLElement>) => {
    const rows = [...(e.currentTarget.closest('.ks-section')?.querySelectorAll<HTMLElement>('li[data-row]') ?? [])];
    const folding = rows.slice(0, 8).map((r, i) => play(r, [{ height: `${r.offsetHeight}px`, opacity: 1, overflow: 'clip' }, { opacity: 0, offset: 0.5, overflow: 'clip' }, { height: '0px', opacity: 0, overflow: 'clip' }], 320, { delay: i * 80, fill: 'both' }));
    await Promise.all([api('/notices/read', { method: 'POST' }).catch(() => undefined), ...folding.map((a) => a?.finished.catch(() => undefined))]);
    setAll(false);
    await load();
    folding.forEach((a) => a?.cancel());
  };
  return (
    <Group title={all ? 'News' : `New · ${unread}`} lead="sm"
      head={unread ? <button type="button" className="btn btn-plain" onClick={(e) => void seen(e)}>Mark seen</button> : undefined}>
      {shown.map(({ n, t }) => {
        // Your own sign-in's reset: call it off while it waits, or confirm it on your new device (Gate routes M1).
        const mine = n.person?.id === me.id && (n.kind === 'reset_asked' || n.kind === 'signin_reset');
        const lead = <span className="row-lead">{n.celebration ? <Icon name="calendar" className="icon icon-md" />
          : n.person ? <Avatar id={n.person.id} name={n.person.name} /> : <Icon name="bell" className="icon icon-md" />}</span>;
        const text = <span className="row-main"><span className="row-title wrap">{t.text}</span><span className="row-sub">{day(n.on)}</span></span>;
        if (mine) {
          return (
            <li key={n.id} className="row" data-row={n.id}>
              {lead}{text}
              <span className="row-trail">
                <button type="button" className="btn btn-sm" onClick={() => void (n.kind === 'reset_asked'
                  ? api(`/people/${me.id}/passkeys/reset`, { method: 'DELETE' })
                  : api('/me/reset/confirm', { method: 'POST' })).catch(() => undefined).then(load)}>
                  {n.kind === 'reset_asked' ? 'Call it off' : 'That was me'}
                </button>
              </span>
            </li>
          );
        }
        return (
          <li key={n.id} data-row={n.id}>
            {t.to ? <Link to={t.to} className="row row-link">{lead}{text}<Icon name="chevronRight" className="icon row-chev" /></Link>
              : <div className="row">{lead}{text}</div>}
          </li>
        );
      })}
    </Group>
  );
}

const server: PushServer = {
  put: (subscription, sync) => api('/push/subscription', { method: 'PUT', body: sync ? { ...subscription, sync: true } : subscription }),
  drop: (endpoint) => api('/push/unsubscribe', { method: 'POST', body: { endpoint } }),
};

let pushKey: string | null | undefined;
/** Sends this device's subscription again, if it has one: the server keeps it with the session it came in. */
export async function keepSubscription(me: string): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    pushKey ??= (await api<PushInfo>('/push')).publicKey;
    await syncSubscription(reg.pushManager, pushKey, server, me, browserOwner);
  } catch { /* the next start or showing tries again */ }
}

/** Keeps it at the app's start and whenever it is shown (PR #12 review, M2, L7). */
export function useKeepSubscription(me: string | null): void {
  useEffect(() => {
    if (!me) return;
    const shown = () => { if (document.visibilityState === 'visible') void keepSubscription(me); };
    void keepSubscription(me);
    document.addEventListener('visibilitychange', shown);
    return () => document.removeEventListener('visibilitychange', shown);
  }, [me]);
}

/** This device's push subscription, if the browser has one for Keepsake. */
async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Ends this device's subscription here and at the server (sign-out does this too). */
export async function unsubscribeThisDevice(): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  await api('/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => undefined);
  await sub.unsubscribe().catch(() => undefined);
  browserOwner.set(null);
}

/** "Notifications on this device": a push says only "Something new in Keepsake", never what or who. */
export function PushSwitch() {
  useLocale();
  const { me } = useHousehold();
  const [info, setInfo] = useState<PushInfo | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  useEffect(() => {
    api<PushInfo>('/push').then(setInfo, () => setInfo(null));
    void currentSubscription().then((s) => setOn(Boolean(s) && browserOwner.get() === me.id), () => setOn(false));
  }, [me.id]);
  if (!info) return null;
  const set = async (want: boolean) => {
    setError(null);
    try {
      if (!want) { await unsubscribeThisDevice(); setOn(false); return; }
      if (await Notification.requestPermission() !== 'granted') { setError(t('account.notifyBlocked')); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await freshSubscription(reg.pushManager, b64uToBytes(info.publicKey!), server);
      await server.put(sub.toJSON());
      browserOwner.set(me.id);
      setOn(true);
    } catch (e) { setError(message(e)); }
  };
  const phone = typeof navigator !== 'undefined' && /iPhone|Android.+Mobile/.test(navigator.userAgent);
  return (
    <Group title={t('account.notifications')} footer={info.available
      ? undefined
      : t('account.notifyOff')}>
      {info.available && supported && <Switch row label={t(phone ? 'account.notifyPhone' : 'account.notifyDevice')} checked={on} onChange={(v) => void set(v)}
        hint={t('account.notifyHint', { time: batchDaily() })} />}
      {info.available && !supported && <li className="row"><span className="row-sub wrap">{t('account.notifyUnsupported')}</span></li>}
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

const REMIND = [null, 1, 3, 7, 14, 30] as const;
/** "Remind me" before someone's celebrations: only you see it. */
export function RemindMe({ personId, name, days, onChanged }: { personId: string; name: string; days: number | null; onChanged: () => void }) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const set = async (v: string) => {
    setError(null);
    try { await api(`/people/${personId}/reminder`, { method: 'PUT', body: { days: v ? Number(v) : null } }); onChanged(); } catch (e) { setError(message(e)); }
  };
  return (
    <Group title="Remind me" footer={`A note on My wishes (and a notification, if this device has them) before each of ${name}’s celebrations, in the morning. Only you see it.`}>
      <li className="row">
        <label className="row-main row-label wrap" htmlFor={id}>Before {name}’s celebrations</label>
        <select className="select input-short" id={id} value={days ?? ''} onChange={(e) => void set(e.target.value)}>
          {REMIND.map((d) => <option key={String(d)} value={d ?? ''}>{d === null ? 'Off' : d === 1 ? 'A day before' : `${d} days before`}</option>)}
        </select>
      </li>
      {error && <li className="row"><p className="row-error" role="alert">{error}</p></li>}
    </Group>
  );
}

/** A received gift's thank-you: written once, it goes to everyone who gave it (named or not); you never learn who. */
export function ThankYou({ thanks, onChanged }: { thanks: Thanks; onChanged: () => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, guard] = useBusy();
  if (thanks.sent) return <p className="row-note">You said: “{thanks.sent.text}” ({day(thanks.sent.on)}{thanks.sent.by ? `, written by ${thanks.sent.by.name}` : ''})</p>;
  if (!open) return <span className="ks-wish-actions"><button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>Say thank you<span className="sr-only"> for {thanks.wish.name}</span></button></span>;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guard.start()) return; setError(null);
    try { await api(`/wishes/${thanks.wish.id}/thanks`, { method: 'PUT', body: { text: text.trim() } }); onChanged(); } catch (err) { setError(message(err)); } finally { guard.end(); }
  };
  return (
    <form className="ks-stack" onSubmit={send} style={{ marginTop: 10 }}>
      <label className="field-label" htmlFor={id}>Your thank-you</label>
      <textarea className="textarea" id={id} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-hint`} />
      <p className="hint" id={`${id}-hint`}>It goes to everyone who gave it, also those who kept it a surprise. You will not learn who they are. Once sent, it stays.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="btn-row"><button type="submit" className="btn btn-primary" disabled={busy || !text.trim()} aria-busy={busy}>Send</button></div>
    </form>
  );
}
