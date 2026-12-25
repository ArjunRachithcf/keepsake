// What a link filled in, arriving: the name writes itself and the price counts up. A screen reader is given the whole of
// it at once, and nothing here is ever put into a box one can type in.
import { useEffect, useState } from 'react';
import { still } from './motion';

/** From 0 to 1 over `ms`, again whenever `key` changes; 1 at once under reduced motion. */
function useProgress(key: string | number, ms: number): number {
  const [at, setAt] = useState<{ key: string | number; p: number }>({ key, p: still() ? 1 : 0 });
  useEffect(() => {
    if (still()) { setAt({ key, p: 1 }); return; }
    const t0 = performance.now();
    let f = 0;
    const tick = () => { const p = Math.min(1, (performance.now() - t0) / ms); setAt({ key, p }); if (p < 1) f = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(f);
  }, [key, ms]);
  return at.key === key ? at.p : 0;
}

export function Typed({ text }: { text: string }) {
  const p = useProgress(text, Math.min(900, 200 + text.length * 22));
  if (p === 1) return <>{text}</>;
  const n = Math.ceil(text.length * p);
  // the rest keeps its room, so nothing below moves
  return <><span className="sr-only">{text}</span><span aria-hidden="true">{text.slice(0, n)}<span style={{ visibility: 'hidden' }}>{text.slice(n)}</span></span></>;
}

export function CountUp({ to, show }: { to: number; show: (n: number) => string }) {
  const p = useProgress(to, 700);
  if (p === 1) return <>{show(to)}</>;
  // whole units on the way, the exact price at the end
  return <><span className="sr-only">{show(to)}</span><span aria-hidden="true">{show(Math.round((to * (1 - (1 - p) ** 3)) / 100) * 100)}</span></>;
}
