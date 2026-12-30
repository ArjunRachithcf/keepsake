// Shared pieces on HomersLab's design system (UI round 4): page heads, inset grouped lists on glass, chips, notices,
// the app's sheets (never the browser's boxes), fields, switches, the logo and the made-here link. Every
// control is a real button, link or form field; every sheet keeps the focus inside, closes on Escape and gives the
// focus back to what opened it.
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './icons';
import { still } from './motion';
import { takeMoved, useGo } from './router';
import { layer } from './toast';
import { rich, t } from './i18n';

/** What a screen reader alone hears: the `<sr>` tag of a message (`rich(key, params, SR)`). */
export const SR = { sr: (c: ReactNode[]) => <span key="sr" className="sr-only">{c}</span> };

/** The browser tab's title: "My wishes · Keepsake", and only "Keepsake" for Keepsake's own pages. */
export const tabTitle = (title: string) => (title === 'Keepsake' || !title ? 'Keepsake' : t('shell.tabTitle', { page: title }));

/**
 * A page's heading: names the browser tab, and after a move to this page takes the focus, so a screen reader says
 * where the person is now (the page itself keeps its scroll at the top).
 */
export function usePageTitle(title: string, heading: RefObject<HTMLHeadingElement | null>) {
  useEffect(() => {
    document.title = tabTitle(title);
    if (heading.current && takeMoved()) heading.current.focus({ preventScroll: true });
  }, [title, heading]);
}

/**
 * The way back (a round button on a phone, beside its words on anything wider), and a page's own actions. `labelled`:
 * its words on a phone too, where the page's own header also leads back (a person's page: "Family", slice 4.9).
 */
export function TopLine({ back, end, labelled }: { back?: { to: string; label: string }; end?: ReactNode; labelled?: boolean }) {
  return (
    <div className="ks-top">
      {back && <Link to={back.to} className={`ks-back${labelled ? ' is-labelled' : ''}`}><Icon name="chevronLeft" /><span>{back.label}</span></Link>}
      {end && <div className="ks-top-end ks-narrow">{end}</div>}
    </div>
  );
}

/** A row that adds something ("Add a wish for Christmas", "Ask Leo something"): the list's last row. */
export function AddRow({ label, onClick, icon = 'plus' }: { label: string; onClick: () => void; icon?: IconName }) {
  return (
    <li>
      <button type="button" className="row row-link row-action" onClick={onClick}>
        <span className="row-lead" style={{ color: 'var(--accent)' }}><Icon name={icon} className="icon icon-md" /></span>
        <span className="row-main"><span className="row-label">{label}</span></span>
      </button>
    </li>
  );
}

/** A glass capsule with an icon: a top line's action. */
export function IconButton({ icon, label, onClick, children }: { icon?: IconName; label: string; onClick: () => void; children?: ReactNode }) {
  return <button type="button" className="icon-btn" aria-label={label} onClick={onClick}>{children ?? (icon && <Icon name={icon} />)}</button>;
}

export function PageHead({ title, sub, eyebrow, actions, ident, wideSub }: {
  title: string; sub?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode; ident?: ReactNode;
  /** The line under the title only from a tablet up (a phone's screen is short). */
  wideSub?: boolean;
}) {
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle(title, h1);
  const text = (
    <div>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 ref={h1} tabIndex={-1}>{title}</h1>
      {sub && <p className={`page-sub${wideSub ? ' ks-wide' : ''}`}>{sub}</p>}
    </div>
  );
  return (
    <header className="ks-head">
      {ident ? <div className="page-ident">{ident}{text}</div> : text}
      {actions && <div className="page-actions ks-wide">{actions}</div>}
    </header>
  );
}

/** The level of a group's heading: 2 on a page, 3 inside a `Part` ("More for givers", "Manage Léo"; slice 4.9). */
const Depth = createContext<2 | 3>(2);

/** The tag of a group's heading where it is drawn: h2 on a page, h3 inside a `Part`. For a group that draws its own head. */
export const useGroupHeading = (): 'h2' | 'h3' => (useContext(Depth) === 3 ? 'h3' : 'h2');

export function Group({ title, head, children, footer, label, lead }: {
  title?: string; head?: ReactNode; children: ReactNode; footer?: ReactNode; label?: string; lead?: 'sm' | 'md';
}) {
  const id = useId();
  const H = useGroupHeading();
  return (
    <section className="ks-section" aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label}>
      {title && <div className="group-head"><H id={id}>{title}</H>{head}</div>}
      <ul className={`group glass${lead ? ` lead-${lead}` : ''}`}>{children}</ul>
      {footer && <p className="group-foot">{footer}</p>}
    </section>
  );
}

const PHONE = '(max-width: 640px)';
/** Whether the screen is a phone's (the 640 px of the page's own rules), following a turn or a resize. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => typeof matchMedia === 'function' && matchMedia(PHONE).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(PHONE);
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

/** A `Part` to open on the page a notice leads to, set as the notice is followed (`openOnArrival`). */
let arriving: string | null = null;
/** "More for givers" on someone's page: what an answer to the reader's question or a guest's ask for a link leads to. */
export const morePart = (personId: string) => `more:${personId}`;
/** The next page drawn opens this part (`useArrivedOpen`): a notice leading to what is in it (4.9 review, finding 2). */
export const openOnArrival = (key: string) => { arriving = key; };
/** Whether the page was reached to open this part; read once, as the page comes, and then forgotten. */
export function useArrivedOpen(key: string): boolean {
  const [yes] = useState(() => arriving === key);
  useEffect(() => { if (arriving === key) arriving = null; }, [key]);
  return yes;
}

/**
 * Groups under a heading of their own, whose own headings are one level below it (slice 4.9: "More for givers",
 * "Manage Léo" on a person's page). `fold`: on a phone the heading is a button that opens it, shut at first; wider, it
 * is open and its heading is only a heading. Shut, what is in it stays drawn (hidden), so nothing in it loses what was
 * typed or asks the server again on opening. `opens`: something in it waits for the reader (a notice led here, a guest
 * asked for a new link), so it opens, then or once that is known; the reader may shut it again.
 */
export function Part({ title, fold, opens, children, className }: { title: string; fold?: boolean; opens?: boolean; children: ReactNode; className?: string }) {
  const id = useId();
  const phone = usePhone();
  const [open, setOpen] = useState(Boolean(opens));
  useEffect(() => { if (opens) setOpen(true); }, [opens]);
  const folds = Boolean(fold && phone);
  const shut = folds && !open;
  return (
    <section className={`ks-part${className ? ` ${className}` : ''}${shut ? ' is-shut' : ''}`} aria-labelledby={`${id}-h`}>
      <h2 className="ks-part-head" id={`${id}-h`}>
        {folds ? (
          <button type="button" className="ks-part-fold" aria-expanded={!shut} aria-controls={`${id}-b`} onClick={() => setOpen(!open)}>
            <span>{title}</span><Icon name="chevronDown" />
          </button>
        ) : title}
      </h2>
      <div className="ks-part-body" id={`${id}-b`} hidden={shut}><Depth.Provider value={3}>{children}</Depth.Provider></div>
    </section>
  );
}

/** The small orb's company in a card with orbs: smaller balls of its colour that move with it (orbs.ts). */
export function Balls({ n = 1 }: { n?: 1 | 2 }) {
  return <>{Array.from({ length: n }, (_, i) => <span key={i} className="ks-ball" aria-hidden="true" />)}</>;
}

/** An in-app link that keeps the page (History API), still a real <a href>. */
/** A link to a page of the app. `onFollow`: told when it is followed, in this tab or another. */
export function Link({ to, className, children, onFollow, ...rest }: { to: string; className?: string; children: ReactNode; onFollow?: () => void; 'aria-current'?: 'page' | undefined; 'aria-label'?: string }) {
  const go = useGo();
  return (
    <a href={to} className={className} {...rest} onClick={(e) => {
      onFollow?.();
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      go(to);
    }}>{children}</a>
  );
}

/** `labelledBy`: a visible label's id, named instead of `label`; `describedBy`: a hint's id. */
export function Chips<T extends string>({ label, value, options, onChange, labelledBy, describedBy }: {
  label: string; value: T; options: { id: T; label: string}[]; onChange: (v: T) => void; labelledBy?: string; describedBy?: string;
}) {
  return (
    <div className="ks-chips" role="group" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} aria-describedby={describedBy}>
      {options.map((o) => (
        <button key={o.id} type="button" className="chip" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          <Icon name="check" className="icon chip-check" />
          <span className="ks-chip-words">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Notice({ kind = 'info', title, children, id }: { kind?: 'info' | 'error' | 'ok'; title?: string; children?: ReactNode; id?: string }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'} id={id}>
      <Icon name={kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : 'info'} />
      <div className="notice-body">
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}

// ======================================================================== sheets

/**
 * An action that runs once at a time: `start()` is false while it already runs (a double click, a click on a sheet
 * that is leaving), so the caller returns; `end()` when the call has settled. `busy` disables its buttons.
 */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const on = useRef(false);
  const guard = useMemo(() => ({
    start: () => { if (on.current) return false; on.current = true; setBusy(true); return true; },
    end: () => { on.current = false; setBusy(false); },
  }), []);
  return [busy, guard] as const;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** How long the kit's sheet takes to leave (its snappy spring); none under reduced motion. */
const LEAVE_MS = 420;

/**
 * The app's sheet: from the bottom on a phone, centred on a desktop, on a scrim that dims the page (the kit's .sheet
 * and .scrim, inside a native modal <dialog>, so the page behind is inert). It springs in when opened and out when
 * closed; Escape and the scrim ask to close (`onClose`); Tab stays inside; the focus goes back to what opened it.
 * `footer`: its named action buttons. While it leaves it keeps showing what it showed.
 */
/** The full sheet's way back: inside it, a step sets where Back goes (null: it closes the sheet). */
const SheetBack = createContext<{ current: (() => void) | null } | null>(null);
export function useSheetBack(back: (() => void) | null) {
  const ref = useContext(SheetBack);
  useLayoutEffect(() => { if (!ref) return; ref.current = back; return () => { ref.current = null; }; });
}

export function Sheet({ title, sub, open, onClose, children, footer, icon, closable = true, wide, full = false, plain = false, focusField = true, describedBy, onGone }: {
  title: string; sub?: ReactNode; open: boolean; onClose: () => void; children?: ReactNode; footer?: ReactNode;
  /** Told once it has gone and given the focus back: what moves the focus elsewhere next does it then (slice 4.9). */
  onGone?: () => void;
  /**
   * The id of a sentence in the body that describes the sheet (in place of `sub`): read with its title as it opens,
   * which a live region already filled in when it appears often is not.
   */
  describedBy?: string;
  icon?: ReactNode; closable?: boolean; wide?: boolean;
  /** One thing at a time (add a wish, choose a day): the whole screen on a phone, with a way back and its own headings. */
  full?: boolean;
  /** Read at arm's length (the account): a solid sheet, larger words and controls. */
  plain?: boolean;
  /**
   * On opening, focus the first field (a form). False where a field saves as soon as it changes (the account's
   * Language): one arrow key there would change it, so the first focusable thing gets the focus instead.
   */
  focusField?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const kept = useRef({ title, sub, children, footer, icon, full });
  if (open) kept.current = { title, sub, children, footer, icon, full };
  const k = kept.current;
  const close = useRef(onClose);
  close.current = onClose;
  const gone = useRef(onGone);
  gone.current = onGone;
  const back = useRef<(() => void) | null>(null);

  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      if (!d.open) {
        opener.current = document.activeElement;
        if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
      }
      layer(d, 'open');
      const raf = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(raf);
    }
    setShown(false);
    layer(d, 'leaving');
    const done = () => {
      if (d.open) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
      setMounted(false);
      const back = opener.current as HTMLElement | null;
      opener.current = null;
      if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
      gone.current?.();
    };
    if (still()) { done(); return; }
    const t = setTimeout(done, LEAVE_MS);
    return () => clearTimeout(t);
  }, [open, mounted]);
  // The toast is drawn in the topmost open sheet (everything outside it is inert): it is told when this one is gone.
  useLayoutEffect(() => {
    const d = ref.current;
    return d ? () => layer(d, 'gone') : undefined;
  }, [mounted]);

  // Once it is shown (the kit's sheet is hidden until then, and hidden things take no focus): the first field (unless
  // `focusField` is false), else the first focusable thing, or the sheet itself (never a destructive button by default).
  useEffect(() => {
    if (!shown || !panel.current) return;
    if (panel.current.contains(document.activeElement) && document.activeElement !== panel.current) return;
    const body = panel.current.querySelector('.sheet-body');
    const first = (focusField ? body?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled])') : null)
      ?? body?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel.current).focus({ preventScroll: true });
  }, [shown]);

  if (!mounted) return null;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (open) close.current(); return; }
    if (e.key !== 'Tab' || !panel.current) return;
    // a toast drawn in this sheet (its See or Undo) is in the round too
    const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE), ...(ref.current?.querySelectorAll<HTMLElement>(':scope > .ks-toasts button') ?? [])];
    if (!all.length) { e.preventDefault(); panel.current.focus(); return; }
    const first = all[0]!, last = all[all.length - 1]!;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || (!panel.current.contains(at) && !all.includes(at as HTMLElement)))) { e.preventDefault(); first.focus(); }
  };
  const body = k.children !== undefined && k.children !== null && k.children !== false;
  // In <body>, outside the page's markup: a sheet may be opened from inside a row.
  return createPortal(
    <dialog ref={ref} className="ks-dialog" aria-labelledby={`${id}-t`} aria-describedby={describedBy ?? (k.sub ? `${id}-s` : undefined)}
      onCancel={(e) => { e.preventDefault(); if (open) close.current(); }} onKeyDown={onKey}>
      <div className={`scrim${shown ? ' is-open' : ''}${open ? '' : ' is-leaving'}`} onClick={() => { if (open) close.current(); }} aria-hidden="true" />
      <section ref={panel} className={`sheet${wide ? ' sheet-wide' : ''}${k.full ? ' ks-full' : ''}${shown ? ' is-open' : ''}${plain ? ' is-plain' : ''}${open ? '' : ' is-leaving'}`} tabIndex={-1}
        inert={!open} aria-hidden={open ? undefined : true}>
        <span className="sheet-grab" aria-hidden="true" />
        <div className="sheet-head">
          {k.full && <button type="button" className="icon-btn" aria-label={t('sheet.back')} onClick={() => (back.current ?? close.current)()}><Icon name="chevronLeft" /></button>}
          <div className="sheet-head-text">
            {k.icon}
            <h2 className={k.full ? 'sr-only' : 'sheet-title'} id={`${id}-t`}>{k.title}</h2>
            {k.sub && <div className="sheet-sub" id={`${id}-s`}>{k.sub}</div>}
          </div>
          {closable && !k.full && <button type="button" className="sheet-close" aria-label={t('sheet.close')} onClick={() => close.current()}><Icon name="x" /></button>}
        </div>
        {/* a sheet opened from inside a part starts its own headings again */}
        {body && <div className="sheet-body"><Depth.Provider value={2}><SheetBack.Provider value={back}>{k.children}</SheetBack.Provider></Depth.Provider></div>}
        {k.footer && <div className="sheet-foot">{k.footer}</div>}
      </section>
    </dialog>,
    document.body,
  );
}

/** A question the app asks before something that cannot be undone, in its own sheet. */
export interface Ask {
  title: string;
  body?: ReactNode;
  /** The action's own name: "Remove", "Stop", "Import". */
  confirm: string;
  /** What leaving it is called: "Keep it", "Not yet"; "Cancel" only where something is cancelled. */
  dismiss: string;
  destructive?: boolean;
}
type Asker = (a: Ask) => Promise<boolean>;
const ConfirmContext = createContext<Asker>(async () => false);
export const useConfirm = () => useContext(ConfirmContext);

/** Holds the app's one question sheet; `useConfirm()` asks it and resolves with the answer. */
export function ConfirmHost({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<{ a: Ask; done: (v: boolean) => void } | null>(null);
  const answered = useRef(false);
  const asker = useCallback<Asker>((a) => new Promise<boolean>((resolve) => { answered.current = false; setAsk({ a, done: resolve }); }), []);
  // The first answer counts; a second click (or one on the leaving sheet) does nothing.
  const answer = (v: boolean) => { if (answered.current) return; answered.current = true; ask?.done(v); setAsk(null); };
  return (
    <ConfirmContext.Provider value={asker}>
      {children}
      <Sheet title={ask?.a.title ?? ''} open={ask !== null} onClose={() => answer(false)} closable={false}
        icon={ask?.a.destructive ? <span className="sheet-icon is-red" aria-hidden="true"><Icon name="alert" /></span> : undefined}
        sub={ask?.a.body}
        footer={ask && <>
          <button type="button" className="btn" onClick={() => answer(false)}>{ask.a.dismiss}</button>
          <button type="button" className={`btn ${ask.a.destructive ? 'btn-danger' : 'btn-primary'}`} onClick={() => answer(true)}>{ask.a.confirm}</button>
        </>} />
    </ConfirmContext.Provider>
  );
}

// ======================================================================== the rest


export function Field({ label, hint, children, id }: { label: string; hint?: ReactNode; children: ReactNode; id: string }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

/** A switch with its label and, when it has one, a line saying what its state means. */
export function Switch({ label, checked, onChange, hint, row, disabled }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; row?: boolean; disabled?: boolean;
}) {
  const id = useId();
  const body = (
    <>
      <span>
        <label htmlFor={id}>{label}</label>
        {hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}
      </span>
      <input id={id} type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        aria-describedby={hint ? `${id}-hint` : undefined} />
    </>
  );
  return row ? <li className="row ks-switch-row">{body}</li> : <div className="ks-switch-row">{body}</div>;
}

/** A full sheet's step ends on the teal level: its one next thing to do (and, when it failed, why). */
export function Level({ children, error }: { children: ReactNode; error?: ReactNode }) {
  return <div className="ks-level">{error}{children}</div>;
}

/** A line of a step: what it is, a word about it, and its control or value at the end. */
export function StepRow({ label, sub, children }: { label: string; sub?: ReactNode; children?: ReactNode }) {
  return <div className="ks-step-row"><span className="ks-step-main"><b>{label}</b>{sub && <span className="wrap">{sub}</span>}</span>{children}</div>;
}

/** A labelled checkbox (tied to its name by id, so it is never read out as "on"). */
export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <span className="ks-check">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </span>
  );
}

/** A person's avatar: their initial on their own hue (an identity, never data). */
export function Avatar({ id, name, size }: { id: string; name: string; size?: 'sm' | 'xl' }) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return <span className={`avatar${size ? ` avatar-${size}` : ''}`} style={{ '--h': h } as React.CSSProperties} aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>;
}

/**
 * A link made here (a sign-in link, a guest link), shown right under what made it: what to do with it, the address,
 * and Copy. It is shown only now; the server keeps no copy.
 */
export function MadeLink({ title, url, children, indented, share }: { title: string; url: string; children?: ReactNode; indented?: boolean; share?: boolean }) {
  const [copied, setCopied] = useState(false);
  const canShare = share && typeof navigator !== 'undefined' && 'share' in navigator;
  const canCopy = typeof navigator !== 'undefined' && 'clipboard' in navigator;
  return (
    <li className={`ks-made${indented ? ' is-indented' : ''}`} role="status">
      <b>{title}</b>
      {children}
      <div className="cmd">
        <code>{url}</code>
        {canCopy && (
          <button type="button" className={`btn btn-sm ks-copy${copied ? ' is-copied' : ''}`} onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => undefined)}>
            <Icon name={copied ? 'check' : 'copy'} />{rich(copied ? 'made.copied' : 'made.copy', {}, { sr: (c) => <span key="sr" className="sr-only">{c}</span> })}
          </button>
        )}
      </div>
      {canShare && <button type="button" className="btn btn-primary btn-block" onClick={() => void navigator.share({ url }).catch(() => undefined)}>{t('made.share')}</button>}
    </li>
  );
}
