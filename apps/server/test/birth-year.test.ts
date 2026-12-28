// Slice 4.3 (ADR 0018): someone who does not show their age has their birth year read by nobody but themselves and
// whoever keeps them. Every answer a GET gives each seeded person and a guest (test/answers.ts) is swept: a birthday
// is MM-DD, no celebration says what age they turn, and the year written as a date's start (in JSON or a calendar
// file) is nowhere in it.
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as t from '../src/db/schema';
import { answers, seeded } from './answers';

// In `seeded`, Sam's and Mia's birthdays are one celebration; Sam is Mia's parent; nobody is set for Leo, so the admins
// (Alex) keep him. Each hidden person gets a year of their own, so a year found in an answer is theirs. Their
// birthday's first date is moved to that year too, as when a birthday is set within a year of the birth (a baby's) or
// a celebration made by hand on the birthdate becomes theirs (review of 4.3): its `date` must not carry it.
const HIDDEN: Record<string, { year: number; keepers: string[] }> = {
  p_sam: { year: 1971, keepers: ['p_sam'] },
  p_mia: { year: 2016, keepers: ['p_mia', 'p_sam'] },
  p_leo: { year: 2018, keepers: ['p_leo', 'p_alex'] },
};

describe('a hidden age leaves through no answer', () => {
  it('to anyone but the person and their keepers, while the others still read the ages that are shown', async () => {
    const db = seeded();
    for (const [id, h] of Object.entries(HIDDEN)) {
      db.update(t.person).set({ showAge: 0 }).where(eq(t.person.id, id)).run();
      const b = db.select().from(t.celebration).where(eq(t.celebration.birthdayOf, id)).get()!;
      db.update(t.celebration).set({ birthYear: h.year, date: `${h.year}-${b.date.slice(5)}` }).where(eq(t.celebration.id, b.id)).run();
    }
    const all = await answers(db);
    const whole = new Map<string, number>();
    const ages = new Map<string, number>();
    let robinsAge = 0;
    for (const [key, { body }] of Object.entries(all) as [string, { body: unknown }][]) {
      const who = key.split(' ')[0]!;
      const reads = (id: string) => HIDDEN[id]!.keepers.includes(who);
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) return v.forEach(walk);
        if (!v || typeof v !== 'object') return;
        const o = v as Record<string, unknown>;
        // a person: their birthday
        if (typeof o.id === 'string' && o.id in HIDDEN && 'setsBirthday' in o && typeof o.birthday === 'string') {
          expect(o.birthday.length, `${key}: ${o.id}'s birthday`).toBe(reads(o.id) ? 10 : 5);
          if (reads(o.id)) whole.set(`${who} ${o.id}`, 1);
        }
        // a celebration's birthdays: the age each turns
        if (typeof o.personId === 'string' && 'turns' in o) {
          if (o.personId in HIDDEN) {
            if (!reads(o.personId)) expect(o.turns, `${key}: ${o.personId}'s age`).toBeNull();
            else if (o.turns !== null) ages.set(`${who} ${o.personId}`, 1);
          } else if (o.personId === 'p_robin' && o.turns !== null) robinsAge++;
        }
        Object.values(o).forEach(walk);
      };
      walk(body);
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      // as a date's start in JSON (1971-03-02) or in a calendar file (19710302)
      for (const [id, h] of Object.entries(HIDDEN)) if (!reads(id)) expect(new RegExp(`${h.year}(-|\\d{4})`).test(text), `${key}: ${id}'s year`).toBe(false);
    }
    // Not swept over nothing: each keeper read the whole date and the age, and an age that is shown still shows.
    for (const [id, h] of Object.entries(HIDDEN)) for (const k of h.keepers) {
      expect(whole.has(`${k} ${id}`), `${k} reads ${id}'s whole birthday`).toBe(true);
      expect(ages.has(`${k} ${id}`), `${k} reads ${id}'s age`).toBe(true);
    }
    expect(robinsAge).toBeGreaterThan(0);
  });
});
