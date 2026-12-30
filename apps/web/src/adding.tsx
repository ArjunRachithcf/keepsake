// The one plus (the tab bar's): on the front pages it asks a grown-up "a wish or a celebration?" (on Family, "or
// someone?" too, slice 4.4), and is a new wish for a kid, who makes no celebrations. A page gives it its own meaning with usePlus: a wish on this list, "Suggest a wish for
// Robin", a new celebration on the year.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Celebration } from './api';
import { CelebrationForm } from './celebration-form';
import { useHousehold } from './household';
import { Icon } from './icons';
import { useGo } from './router';
import { Sheet } from './ui';
import { t, useLocale } from './i18n';
import { WishForm } from './wish-form';
import { celebratedOn } from './blocks';

/** `label` is the plus's words and its accessible name; `short`, if any, is what it shows below about 1000 px (1200 px
 *  above the Default text size), where the long label ("Suggest a wish for Ida Vandermeulen") would crowd the tabs
 *  (slice 0.7c). Where even the short words do not fit beside the tabs, the plus is its round "+". */
export interface Plus { label: string; short?: string; run: () => void }
interface Adding { plus: Plus; own: (p: Plus | null) => void; add: (forId?: string | null) => void; added: number;
  /** Opens a new celebration's form; it lands on its page, where `made` is its id until the page has `landed`. */
  celebrate: () => void; made: string | null; landed: () => void;
  /** While a page offers it (Family), the plus's question has a third choice, "Someone", which runs this. */
  someone: (run: (() => void) | null) => void }
const AddingContext = createContext<Adding | null>(null);
export const useAdding = () => useContext(AddingContext)!;

/** While this page is shown, the plus does this; `short` is its words on a narrower screen (the label stays its name). */
export function usePlus(label: string | null, run: () => void, short?: string) {
  const { own } = useAdding();
  const now = useRef(run);
  now.current = run;
  useEffect(() => { if (!label) return; own({ label, short, run: () => now.current() }); return () => own(null); }, [label, short, own]);
}

/** While this page is shown, a grown-up's plus also offers "Someone" (Family, slice 4.4), which runs `run`. */
export function useSomeoneChoice(run: () => void) {
  const { someone } = useAdding();
  const now = useRef(run);
  now.current = run;
  useEffect(() => { someone(() => now.current()); return () => someone(null); }, [someone]);
}

/** The plus: its long label is its name at every width; with a short one, the stylesheet shows the long words from
 *  1000 px (1200 px above the Default text size) and the short ones below (on a phone, and in a bar too narrow for its
 *  words, the words are hidden and the plus is a round "+"). */
export function PlusButton({ plus }: { plus: Plus }) {
  return (
    <button type="button" className="ks-plus" onClick={plus.run} aria-label={plus.label}>
      <Icon name="plus" />
      <span className="ks-wide">{plus.short ? <><span className="ks-plus-long">{plus.label}</span><span className="ks-plus-short">{plus.short}</span></> : plus.label}</span>
    </button>
  );
}

export function AddingProvider({ children }: { children: ReactNode }) {
  const { me } = useHousehold();
  const { language } = useLocale();
  const go = useGo();
  const [plus, own] = useState<Plus | null>(null);
  const [sheet, setSheet] = useState<{ celebrations: Celebration[]; for: string | null } | null>(null);
  const [added, setAdded] = useState(0);
  const [asking, setAsking] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const [made, setMade] = useState<string | null>(null);
  const celebrate = useCallback(() => setCelebrating(true), []);
  // the page's "Someone", if it offers one: kept by reference, the choice shown while there is one
  const someoneRun = useRef<(() => void) | null>(null);
  const [offersSomeone, setOffersSomeone] = useState(false);
  const someone = useCallback((run: (() => void) | null) => { someoneRun.current = run; setOffersSomeone(run !== null); }, []);
  const landed = useCallback(() => setMade(null), []);
  const kid = me.role === 'kid';
  // a new wish lands where one's list is shown: Wishes or a list of it (one's own list is on Wishes only, slice 4.8);
  // from anywhere else the reader is taken to Wishes to see it
  const shows = (path: string) => /^\/(wishes\/.*)?$/.test(path);
  // `forId`: the list it starts on (null: any time); not given, the next celebration's
  const add = useCallback((forId?: string | null) => {
    void api<{ upcoming: Celebration[] }>('/celebrations').then((c) => c.upcoming, () => []).then((all) => {
      // the lists of one's own: the celebrations one is celebrated on (slice 6.1)
      const mine = all.filter((c) => celebratedOn(c).includes(me.id));
      setSheet({ celebrations: mine, for: forId !== undefined ? forId : mine[0]?.id ?? null });
    });
  }, [me.id]);
  const value = useMemo(() => ({ plus: plus ?? (kid ? { label: t('plus.wish'), run: () => add() } : { label: t('adding.plus'), run: () => setAsking(true) }), own, add, added, celebrate, made, landed, someone }),
    // the language is a dependency: the plus's words are written here
    [plus, kid, add, added, celebrate, made, landed, someone, language]);
  return (
    <AddingContext.Provider value={value}>
      {children}
      <Sheet title={t('adding.title')} open={asking} onClose={() => setAsking(false)}>
        <div className="ks-ask">
          <button type="button" onClick={() => { setAsking(false); add(); }}><Icon name="plus" /><span><b>{t('adding.wish')}</b>{t('adding.wishSub')}</span></button>
          <button type="button" className="is-day" onClick={() => { setAsking(false); celebrate(); }}><Icon name="plus" /><span><b>{t('adding.celebration')}</b>{t('adding.celebrationSub')}</span></button>
          {offersSomeone && !kid && <button type="button" className="is-someone" onClick={() => { setAsking(false); someoneRun.current?.(); }}><Icon name="plus" /><span><b>{t('adding.someone')}</b>{t('adding.someoneSub')}</span></button>}
        </div>
      </Sheet>
      <Sheet title={t('adding.newCelebration')} open={celebrating} onClose={() => setCelebrating(false)}>
        {celebrating && <CelebrationForm onDone={(c) => { setCelebrating(false); if (c) { setMade(c.id); go(`/celebrations/${c.id}`); } }} />}
      </Sheet>
      <Sheet full title={t('adding.newWish')} open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet && <WishForm personId={me.id} celebrations={sheet.celebrations} initialFor={sheet.for}
          onDone={() => { setSheet(null); setAdded((n) => n + 1); if (!shows(location.pathname)) go('/'); }} />}
      </Sheet>
    </AddingContext.Provider>
  );
}
