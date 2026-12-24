// The one plus (the tab bar's, "Add a wish" on a wide screen): a new wish for you, on the page's own list. A page about
// someone else gives it its own meaning ("Suggest a wish for Robin") with usePlus.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Celebration } from './api';
import { useHousehold } from './household';
import { useGo } from './router';
import { Sheet } from './ui';
import { WishForm } from './wish-form';

interface Plus { label: string; run: () => void }
interface Adding { plus: Plus; own: (p: Plus | null) => void; add: (forId?: string | null) => void; added: number }
const AddingContext = createContext<Adding | null>(null);
export const useAdding = () => useContext(AddingContext)!;

/** While this page is shown, the plus does this. */
export function usePlus(label: string | null, run: () => void) {
  const { own } = useAdding();
  const now = useRef(run);
  now.current = run;
  useEffect(() => { if (!label) return; own({ label, run: () => now.current() }); return () => own(null); }, [label, own]);
}

export function AddingProvider({ children }: { children: ReactNode }) {
  const { me } = useHousehold();
  const go = useGo();
  const [plus, own] = useState<Plus | null>(null);
  const [sheet, setSheet] = useState<{ celebrations: Celebration[]; for: string | null } | null>(null);
  const [added, setAdded] = useState(0);
  // `forId`: the list it starts on (null: any time); not given, the next celebration's
  const add = useCallback((forId?: string | null) => {
    void api<{ upcoming: Celebration[] }>('/celebrations').then((c) => c.upcoming, () => []).then((all) => {
      const mine = all.filter((c) => c.people.includes(me.id));
      setSheet({ celebrations: mine, for: forId !== undefined ? forId : mine[0]?.id ?? null });
    });
  }, [me.id]);
  const value = useMemo(() => ({ plus: plus ?? { label: 'Add a wish', run: () => add() }, own, add, added }), [plus, add, added]);
  return (
    <AddingContext.Provider value={value}>
      {children}
      <Sheet full title="New wish" open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet && <WishForm personId={me.id} celebrations={sheet.celebrations} initialFor={sheet.for}
          onDone={() => { setSheet(null); setAdded((n) => n + 1); if (!/^\/(wishes\/.*)?$/.test(location.pathname)) go('/'); }} />}
      </Sheet>
    </AddingContext.Provider>
  );
}
