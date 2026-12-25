// Family (spec §4): a block per person, whoever celebrates next first and largest, with how many wishes they have and
// how many wait for your yes. You come last (your sizes and likes are on your page). Admins reach the Household here.
import { useEffect, useRef, useState } from 'react';
import { useAdding } from '../adding';
import { api, type Celebration, type Home, type Person, type PersonPage } from '../api';
import { AddChild } from '../child';
import { Icon } from '../icons';
import { useGo } from '../router';
import { Block, isOwnDay, Strip, turning, type Tone } from '../blocks';
import { inDays, longDay } from '../format';
import { useHousehold } from '../household';
import { usePageTitle } from '../ui';

const TONES: Tone[] = ['violet', 'teal', 'deep', 'soft'];
const SIZES = [96, 64, 48, 38];

/** Someone's next day: their own (a birthday) if one is coming, else the next celebration they are in. */
export function nextOf(id: string, upcoming: Celebration[]): Celebration | undefined {
  const theirs = upcoming.filter((c) => c.people.includes(id));
  return theirs.find(isOwnDay) ?? theirs[0];
}

export function Family() {
  const { household, me } = useHousehold();
  const { added } = useAdding();
  const [upcoming, setUpcoming] = useState<Celebration[] | null>(null);
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  const [wishes, setWishes] = useState<Record<string, number>>({});
  const [adding, setAdding] = useState(false);
  const go = useGo();
  const h1 = useRef<HTMLHeadingElement>(null);
  usePageTitle('Family', h1);
  const others = household.people.filter((p) => p.id !== me.id);
  const ids = others.map((p) => p.id).join(' ');
  useEffect(() => {
    api<{ upcoming: Celebration[] }>('/celebrations').then((c) => setUpcoming(c.upcoming), () => setUpcoming([]));
    api<Home>('/home').then((h) => {
      const n: Record<string, number> = {};
      for (const w of h.toApprove) n[w.personId] = (n[w.personId] ?? 0) + 1;
      setWaiting(n);
    }, () => undefined);
    let live = true;
    for (const id of ids.split(' ').filter(Boolean)) api<PersonPage>(`/people/${id}`).then((p) => { if (live) setWishes((w) => ({ ...w, [id]: p.wishes.length })); }, () => undefined);
    return () => { live = false; };
  }, [ids, added]);

  const at = (p: Person) => (upcoming && nextOf(p.id, upcoming)) || undefined;
  const order = [...others].sort((a, b) => {
    const x = at(a), y = at(b);
    // own days first, by how soon; then the rest in the household's order
    const rank = (c?: Celebration) => (c && isOwnDay(c) ? c.daysUntil : 10_000);
    return rank(x) - rank(y);
  });
  const sub = (p: Person) => {
    const c = at(p);
    const n = wishes[p.id];
    return [
      c ? `${turning(c, p.id) ? `Turns ${turning(c, p.id)}` : c.name} ${c.daysUntil <= 31 ? inDays(c.daysUntil) : `on ${longDay(c.nextDate)}`}` : null,
      n === undefined ? null : n === 0 ? 'No\u00a0wishes\u00a0yet' : `${n}\u00a0${n === 1 ? 'wish' : 'wishes'}`,
      waiting[p.id] ? `${waiting[p.id]} waiting for your yes` : null,
    ].filter(Boolean).join('. ');
  };
  return (
    <>
      <header className="ks-plain-head">
        <h1 className="ks-step-title" ref={h1} tabIndex={-1}>Family</h1>
        <p className="ks-step-sub">{others.length ? 'Whoever celebrates next is the biggest.' : 'Nobody else is here yet.'}</p>
      </header>
      {upcoming && <nav className="ks-blocks is-people" aria-label="The family">
        {order.map((p, i) => <Block key={p.id} to={`/family/${p.id}`} tone={TONES[i % 4]!} large={p.name} sub={sub(p) || (p.role === 'kid' ? 'Kid' : 'Grown-up')} max={SIZES[Math.min(i, 3)]!} wide={i ? 72 : 136} orbs={i === 0} className={`is-size-${Math.min(i, 3)}`} />)}
        {me.role !== 'kid' && (
          <button type="button" className="ks-add-child" onClick={() => setAdding(true)}>
            <Icon name="plus" /><span><b>Add a child</b>{household.mode === 'standalone' ? 'With or without their own phone' : 'For their parents and legal guardians'}</span>
          </button>
        )}
        {me.role === 'admin' && <Strip to="/household" tone="deep" title="Household: people, links and roles" />}
        <Strip to={`/family/${me.id}`} tone="soft" title="You: your sizes and likes" />
      </nav>}
      <AddChild open={adding} onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); go(`/family/${id}`); }} />
    </>
  );
}
