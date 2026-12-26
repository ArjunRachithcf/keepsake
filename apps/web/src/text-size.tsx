// The text size on this device (slice 0.7b, ADR 0015): Default, Large or Larger, kept in this browser only, on every
// page, the guest page and the pages before an account included. Every font size is in rem (0.7a), so one root size
// scales them all, on top of the browser's own text size; iOS Safari does not pass the system's text size to rem, so
// this is how a reader there gets larger words. Above Default <html> carries data-text-size, and the small balls of
// the orbs go (as they do at 360 px or less): they sit at px places clear of the words, and orbs.ts works in px.
// Breakpoints stay in px, so a larger text never changes which layout a screen gets.
import { useId, useState, type CSSProperties } from 'react';
import { t, useLocale, type MessageKey } from './i18n';

export const TEXT_SIZES = [
  { id: 'default', scale: 1, label: 'textSize.default' },
  { id: 'large', scale: 1.15, label: 'textSize.large' },
  { id: 'larger', scale: 1.3, label: 'textSize.larger' },
] as const satisfies readonly { id: string; scale: number; label: MessageKey }[];
export type TextSize = (typeof TEXT_SIZES)[number]['id'];
const KEY = 'keepsake.text-size';
const isSize = (v: unknown): v is TextSize => TEXT_SIZES.some((s) => s.id === v);

/** The text size this device chose (Default if none, or where the browser keeps nothing). */
export function savedTextSize(): TextSize {
  try { const v = localStorage.getItem(KEY); return isSize(v) ? v : 'default'; } catch { return 'default'; }
}

/** The text size the page is at now: what <html> carries, which holds even where the browser keeps nothing. */
export function currentTextSize(): TextSize {
  const v = document.documentElement.dataset.textSize;
  return isSize(v) ? v : savedTextSize();
}

/** How much larger than the browser's own size the words are. */
export const textScale = (v: TextSize) => TEXT_SIZES.find((s) => s.id === v)!.scale;

/** Sets the size on <html> (every rem follows at once) and keeps it for this device. Default leaves <html> without it. */
export function setTextSize(v: TextSize, keep = true): void {
  if (v === 'default') delete document.documentElement.dataset.textSize;
  else document.documentElement.dataset.textSize = v;
  if (keep) { try { localStorage.setItem(KEY, v); } catch { /* private mode: it holds until the page closes */ } }
}

/**
 * The text size picker: in the account sheet a section with a foot under Appearance (`sheet`, so its heading is an h3),
 * and on the guest page and the pages before an account a small labelled one at the foot of the page.
 */
export function TextSizePick({ sheet = false }: { sheet?: boolean }) {
  useLocale();
  const id = useId();
  const [size, setSize] = useState<TextSize>(currentTextSize);
  const pick = (v: TextSize) => { setSize(v); setTextSize(v); };
  const pos = TEXT_SIZES.findIndex((s) => s.id === size);
  const control = (
    <div className="segmented" role="radiogroup" aria-labelledby={id} style={{ '--n': TEXT_SIZES.length, '--pos': pos } as CSSProperties}>
      <span className="segmented-thumb" aria-hidden="true" />
      {TEXT_SIZES.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={s.id === size} onClick={() => pick(s.id)}>{t(s.label)}</button>
      ))}
    </div>
  );
  if (sheet) {
    return (
      <section className="ks-section ks-text-size-pick" aria-labelledby={id}>
        <div className="group-head"><h3 id={id}>{t('textSize.title')}</h3></div>
        {control}
        <p className="group-foot">{t('textSize.foot')}</p>
      </section>
    );
  }
  return (
    <section className="ks-text-size" aria-labelledby={id}>
      <h2 id={id}>{t('textSize.title')}</h2>
      {control}
    </section>
  );
}
