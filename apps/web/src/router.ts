// A small router over the History API: /, /wishes/:list, /family, /family/:id, /you, /household, /celebrations, /celebrations/:id,
// "Show {kid} their list" /show/:id (slice 5.7), and the
// one-time links /setup and /enrol, the guest page /guest (ADR 0009), and the public welcome /welcome (ADR 0014). The server answers every one of them with
// the page (apps/server/src/paths.ts). A move pushes deeper (a list to its detail), pops back, or fades between tabs,
// on motion.js's screen transitions; a person's page unfolds from their block and folds back into it (fold.ts).
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { fold, unfold } from './fold';
import { screen, type ScreenMove } from './motion';

export type Route =
  | { tab: 'wishes'; list?: string }
  | { tab: 'family'; person?: string }
  | { tab: 'household' }
  | { tab: 'you' }
  | { tab: 'celebrations'; celebration?: string }
  | { tab: 'show'; person: string }
  | { tab: 'setup' | 'enrol' | 'guest' | 'welcome' };

const ID = /^[0-9A-Za-z_-]{1,40}$/;

export function parse(path: string): Route {
  const [, a, b] = path.replace(/\/+$/, '').split('/');
  if (a === 'family') return b && ID.test(b) ? { tab: 'family', person: b } : { tab: 'family' };
  if (a === 'celebrations') return b && ID.test(b) ? { tab: 'celebrations', celebration: b } : { tab: 'celebrations' };
  if (a === 'wishes') return b && ID.test(b) ? { tab: 'wishes', list: b } : { tab: 'wishes' };
  if (a === 'household') return { tab: 'household' };
  if (a === 'you') return { tab: 'you' };
  // a kid's list, full screen, for them to see (slice 5.7); without whose, the family
  if (a === 'show') return b && ID.test(b) ? { tab: 'show', person: b } : { tab: 'family' };
  if (a === 'setup' || a === 'enrol' || a === 'guest' || a === 'welcome') return { tab: a };
  return { tab: 'wishes' };
}

/** Where a page sits: its section (the tab it is under) and how deep (a list 0, its detail 1). */
export function place(path: string): { section: string; depth: number } {
  const r = parse(path);
  if (r.tab === 'family') return { section: 'family', depth: r.person ? 1 : 0 };
  // Family settings and "About you" (slice 4.8) are one step into Family
  if (r.tab === 'household' || r.tab === 'you') return { section: 'family', depth: 1 };
  // "Show {kid} their list" is one step further into the kid's page (slice 5.7)
  if (r.tab === 'show') return { section: 'family', depth: 2 };
  if (r.tab === 'celebrations') return { section: 'celebrations', depth: r.celebration ? 1 : 0 };
  if (r.tab === 'wishes') return { section: 'wishes', depth: r.list ? 1 : 0 };
  return { section: r.tab, depth: 0 };
}

/** The path of a page of the app. */
export const pathOf = (r: Route): string => (r.tab === 'wishes' ? (r.list ? `/wishes/${r.list}` : '/') : r.tab === 'family' && r.person ? `/family/${r.person}`
  : r.tab === 'celebrations' && r.celebration ? `/celebrations/${r.celebration}` : r.tab === 'show' ? `/show/${r.person}` : `/${r.tab}`);

/** How the screen moves from one page to the next: deeper in a section pushes, back pops, anything else fades. */
export function move(from: string, to: string): ScreenMove {
  const a = place(from), b = place(to);
  if (a.section !== b.section) return 'fade';
  if (b.depth > a.depth) return 'push';
  if (b.depth < a.depth) return 'pop';
  return 'fade';
}

/** Set when the person moved to another page (a link, Back): the next page's heading then takes the focus. */
let moved = false;
export const takeMoved = () => { const m = moved; moved = false; return m; };

/** The page shown now (the last one moved to), to know how the next move goes. */
let at = typeof location === 'undefined' ? '/' : location.pathname;
/** The address the entry the next Back lands on takes (`backThen`), or null. */
let then: string | null = null;

/**
 * How a page came: the first one the app shows, by a screen change (push, pop, fade), or out of or back into a person's
 * block (fold). It is set on the page (#main's data-arrive) and stays as long as the page does, so a page's entrance
 * (its titles rising, its orbs settling) plays once, when it comes, and never again on a refresh of its data.
 */
export type Arrival = 'first' | ScreenMove | 'fold';

/** Shows the next page the way it moves there; `update` is told how it came. */
function change(from: string, to: string, update: (by: Arrival) => void): void {
  const how = move(from, to);
  const a = parse(from), b = parse(to);
  const by = (k: Arrival) => () => update(k);
  if (how === 'push' && b.tab === 'family' && b.person && unfold(to, by('fold'))) return;
  if (how === 'pop' && a.tab === 'family' && a.person && b.tab === 'family' && fold(from, by('fold'))) return;
  screen(by(how), how);
}

export function useRouter() {
  const [{ path, arrival }, setAt] = useState<{ path: string; arrival: Arrival }>(() => ({ path: location.pathname, arrival: 'first' }));
  // the same page again keeps how it came (its entrance does not play twice)
  const setPath = (to: string, by: Arrival) => setAt((was) => (was.path === to ? was : { path: to, arrival: by }));
  useEffect(() => {
    const pop = () => {
      if (then !== null) { history.replaceState(null, '', then); then = null; }
      const to = location.pathname;
      const from = at;
      at = to;
      moved = true;
      change(from, to, (by) => setPath(to, by));
    };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);
  const go = useCallback((to: string) => {
    const from = location.pathname;
    if (to !== from) history.pushState(null, '', to);
    at = to;
    moved = true;
    change(from, to, (by) => { setPath(to, by); scrollTo({ top: 0 }); });
  }, []);
  // Another page in this one's place (slice 1.7: a non-admin's /household is Family): the address changes, nothing
  // moves and no entrance plays again, and Back skips the old address.
  const replace = useCallback((to: string) => {
    history.replaceState(null, '', to);
    at = to;
    setAt((was) => ({ path: to, arrival: was.arrival }));
  }, []);
  // Back over a page's own entry on top (Show's guard, slice 5.7), then another page in the place of the entry it lands
  // on, which moves there as Back does: leaving a page that was opened first, Back then never reaches it again (5.7 review).
  const backThen = useCallback((to: string) => { then = to; history.back(); }, []);
  return { route: parse(path), path, arrival, go, replace, backThen };
}

export const Nav = createContext<(to: string) => void>(() => undefined);
export const useGo = () => useContext(Nav);
