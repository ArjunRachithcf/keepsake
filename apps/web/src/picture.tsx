// A wish's picture (ADR 0013): in its row, and taken, chosen or taken off in its form. Whatever it was, the shop's or a
// photo, this device draws it anew, small, on white: only that copy is sent, so nothing hidden in a photo leaves.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { api, message, type Picture, type PictureInput } from './api';
import { t } from './i18n';

const SIDE = 640;
/** What the server takes: 100 KB, here as the text it is sent as. */
const LONGEST = 130_000;

/** Pictures already asked for, by their name (another with each picture), so a list drawn again asks nothing. */
const kept = new Map<string, Promise<string>>();
function fetchOnce(key: string, url: string): Promise<string> {
  let p = kept.get(key);
  if (!p) {
    p = api<Picture>(url).then((x) => x.image);
    kept.set(key, p);
    p.catch(() => kept.delete(key));
    if (kept.size > 400) kept.delete(kept.keys().next().value!);
  }
  return p;
}
const pictureOf = (id: string, name: string, guest?: boolean): Promise<string> => fetchOnce(`${guest ? 'g' : ''}${name}`, `${guest ? '/guest' : ''}/wishes/${id}/picture`);

/** A picture once it is near the screen (`key` names it; null: none to fetch); undefined until then, null when it did not come. */
function useNearPicture(key: string | null, url: string) {
  const box = useRef<HTMLElement>(null);
  const [got, setGot] = useState<{ key: string; image: string | null } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!key || !el) return;
    let live = true;
    const look = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      look.disconnect();
      fetchOnce(key, url).then((image) => { if (live) setGot({ key, image }); }, () => { if (live) setGot({ key, image: null }); });
    }, { rootMargin: '300px' });
    look.observe(el);
    return () => { live = false; look.disconnect(); };
  }, [key, url]);
  return { box, image: got && got.key === key ? got.image : undefined };
}
const useWishPicture = (id: string, name: string | null, guest?: boolean) => useNearPicture(name && `${guest ? 'g' : ''}${name}`, `${guest ? '/guest' : ''}/wishes/${id}/picture`);

/**
 * Beside a wish: its picture, else its first letter. The name beside it says what it is. `onOpen` (a kid's list their
 * keeper reads, slice 5.7): a picture there is a button that opens it large.
 */
export function WishPicture({ wish, guest, onOpen }: { wish: { id: string; name: string; picture: string | null }; guest?: boolean; onOpen?: () => void }) {
  const { box, image } = useWishPicture(wish.id, wish.picture, guest);
  const waiting = wish.picture !== null && image === undefined;
  if (onOpen && wish.picture !== null && image !== null) {
    return <button type="button" className="ks-pic is-opens" ref={box as RefObject<HTMLButtonElement | null>} onClick={onOpen} aria-label={t('picture.open', { wish: wish.name })}>{image && <img src={image} alt="" />}</button>;
  }
  return <span className={`ks-pic${image || waiting ? '' : ' is-blank'}`} aria-hidden="true" ref={box as RefObject<HTMLSpanElement | null>}>{image ? <img src={image} alt="" /> : waiting ? null : [...wish.name.trim()][0]?.toUpperCase()}</span>;
}

/** A wish's picture large, in its read-only detail (slice 4.9); nothing where it has none or it did not come. */
export function WishPictureLarge({ wish, className = '' }: { wish: { id: string; name: string; picture: string | null }; className?: string }) {
  const { box, image } = useWishPicture(wish.id, wish.picture);
  if (!wish.picture || image === null) return null;
  return <span className={`ks-pic-big${image ? '' : ' is-waiting'}${className ? ` ${className}` : ''}`} aria-hidden="true" ref={box as RefObject<HTMLSpanElement | null>}>{image && <img src={image} alt="" />}</span>;
}

/**
 * A thank-you's photo or drawing (slice 5.7), large, once it is near the screen: what it shows is part of what is said, so
 * it is named for a screen reader. Nothing without one, or when it did not come.
 */
export function ThanksPicture({ wishId, picture, onDrop }: { wishId: string; picture: string | undefined; onDrop?: () => void }) {
  const { box, image } = useNearPicture(picture ? `t${picture}` : null, `/wishes/${wishId}/thanks/picture`);
  if (!picture || image === null) return null;
  return (
    <span className={`ks-pic-big is-thanks${image ? '' : ' is-waiting'}`} ref={box as RefObject<HTMLSpanElement | null>}>
      {image && <img src={image} alt={t('thanks.pictureAlt')} />}
      {onDrop && <button type="button" onClick={onDrop}>{t('picture.takeOff')}</button>}
    </span>
  );
}

/** Draws a picture anew: at most SIDE a side, on white, as a JPEG small enough to keep. */
async function drawn(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  let side = SIDE;
  for (const quality of [0.82, 0.7, 0.6, 0.6, 0.5]) {
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', quality);
    if (out.startsWith('data:image/jpeg') && out.length <= LONGEST) return out;
    side = Math.round(side * 0.8);
  }
  throw new Error(t('picture.unusable'));
}
/** The shop's picture of the page just read. */
export const shopPicture = async (ticket: string): Promise<PictureInput> => ({ image: await drawn((await api<Picture>('/link-preview/picture', { method: 'POST', body: { ticket } })).image), ticket });
/** A photo or a screenshot from this device. */
export async function ownPicture(file: File): Promise<PictureInput> {
  const src = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(new Error(t('picture.unopened')));
    r.readAsDataURL(file);
  });
  try { return { image: await drawn(src) }; } catch { throw new Error(t('picture.photoUnusable')); }
}

/** A picture as it arrives: it opens in a circle. */
export function OpeningPicture({ image, onDrop, dropLabel = t('picture.none') }: { image: string; onDrop?: () => void; dropLabel?: string }) {
  return (
    <div className="ks-pic-big">
      <img src={image} alt="" key={image.length} />
      {onDrop && <button type="button" onClick={onDrop}>{dropLabel}</button>}
    </div>
  );
}

/** What a form knows of its wish's picture: `undefined` untouched, `null` taken off. */
export type Chosen = PictureInput | null | undefined;

/** In the form: the picture there is or will be, and the ways to another. */
export function PictureField({ wish, chosen, onChoose, letter, canOwn, fromShop }: {
  wish?: { id: string; picture: string | null }; chosen: Chosen; onChoose: (c: Chosen) => void; letter: string; canOwn: boolean;
  /** "Get the picture": reads the wish's link for it. */
  fromShop?: () => Promise<PictureInput>;
}) {
  const [now, setNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const has = wish?.picture ?? null;
  useEffect(() => {
    if (!wish || !has) return;
    let live = true;
    pictureOf(wish.id, has).then((x) => { if (live) setNow(x); }, () => undefined);
    return () => { live = false; };
  }, [wish, has]);
  const image = chosen === undefined ? (has ? now : null) : chosen?.image ?? null;
  const get = async (f: () => Promise<PictureInput>) => {
    setBusy(true); setError(null);
    try { onChoose(await f()); } catch (e) { setError(message(e)); } finally { setBusy(false); }
  };
  if (!image && !canOwn && !fromShop) return null;
  return (
    <div className="ks-pic-field" role="group" aria-label={t('picture.label')}>
      {image ? <OpeningPicture image={image} onDrop={() => { setError(null); onChoose(null); }} dropLabel={t('picture.takeOff')} /> : null}
      <div className="ks-pic-ways">
        {!image && <span className="ks-pic is-blank" aria-hidden="true">{letter}</span>}
        {!image && fromShop && <button type="button" className="btn" disabled={busy} onClick={() => void get(fromShop)}>{busy ? t('picture.looking') : t('picture.get')}</button>}
        {canOwn && <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>{image ? t('picture.another') : t('picture.addOwn')}</button>}
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void get(() => ownPicture(f)); }} />
      </div>
      {error && <p className="ks-step-hint" role="alert">{error}</p>}
    </div>
  );
}
