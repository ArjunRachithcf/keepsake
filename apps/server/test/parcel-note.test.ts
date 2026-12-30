// Where parcels go, over many shapes of circles (slice 4.2, ADR 0018; Q10): a property test. For circles drawn at random
// over the tests' household (homes with a note each, other circles, people in several or in none), the household's
// answer to each grown-up holds exactly the notes of the homes they share a circle with someone of (being an admin is
// not enough), and no other answer holds a note: no GET of the contract to a kid, to a guest by link or to anyone
// signed out, and no GET but the household's to a grown-up. Each GET is read with real ids (people, celebrations, wishes,
// circles, each grown-up's calendar link), and the test checks that each answered with what it holds at least once. The leak sweep checks one shape (test/leak-sweep.test.ts);
// this one checks many. The draws are seeded, so a failure names a shape that can be run again.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { makeFeed } from '../src/celebrations/calendar';
import { today } from '../src/celebrations/dates';
import type { Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { seeded, PEOPLE } from './answers';
import { GUEST_TOKEN, isPublic, jpeg, ops, ORIGIN, sessionCookie, standalone } from './helpers';

/** A small seeded generator (mulberry32), so each shape can be drawn again from its number. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = '2026-11-01T10:00:00.000Z';
const KIDS = ['p_mia', 'p_leo'];
const SHAPES = 12;

interface Shape { homes: { id: string; note: string; members: string[] }[]; kin: { id: string; members: string[] }[] }

/** Circles drawn at random: one to three homes (each person in one at most), up to two other circles, anyone in none. */
function shape(n: number): Shape {
  const r = random(1000 + n);
  const homes = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => ({ id: `ci_h${i}`, note: `PARCELS-${n}-${i}`, members: [] as string[] }));
  for (const p of PEOPLE) { const i = Math.floor(r() * (homes.length + 1)); if (i < homes.length) homes[i]!.members.push(p); }
  const kin = Array.from({ length: Math.floor(r() * 3) }, (_, i) => ({ id: `ci_k${i}`, members: PEOPLE.filter(() => r() < 0.4) }));
  return { homes, kin };
}

function shaped(s: Shape): Db {
  const db = seeded();
  // Alex's thank-you for the mug Sam gave, with its drawing (slice 5.7): so its picture is read too, not swept as a 404.
  db.insert(t.thankYou).values({ id: 'ty_mug', wishId: 'w_alex_mug', writtenBy: 'p_alex', text: 'Thank you', day: '2026-11-02' }).run();
  db.insert(t.thankYouPicture).values({ thankYouId: 'ty_mug', id: 'tp_mug', jpeg: jpeg() }).run();
  db.delete(t.circleMember).run();
  db.delete(t.circle).run();
  for (const h of s.homes) {
    db.insert(t.circle).values({ id: h.id, name: h.id, kind: 'home', place: `Place ${h.id}`, parcelNote: h.note, createdAt: NOW }).run();
    for (const p of h.members) db.insert(t.circleMember).values({ circleId: h.id, personId: p, steward: 0 }).run();
  }
  for (const k of s.kin) {
    db.insert(t.circle).values({ id: k.id, name: k.id, kind: 'kin', createdAt: NOW }).run();
    for (const p of k.members) db.insert(t.circleMember).values({ circleId: k.id, personId: p, steward: 0 }).run();
  }
  return db;
}

/** The notes a viewer may read: a grown-up's, of each home with someone they share a circle with (themselves included). */
function reads(s: Shape, viewer: string): string[] {
  if (KIDS.includes(viewer)) return [];
  const circles = [...s.homes, ...s.kin].filter((c) => c.members.includes(viewer));
  const together = new Set(circles.flatMap((c) => c.members));
  return s.homes.filter((h) => h.members.some((p) => together.has(p))).map((h) => h.note).sort();
}

describe('where parcels go, over circles drawn at random', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T09:00:00.000Z') }); });
  afterAll(() => { vi.useRealTimers(); });

  for (let n = 0; n < SHAPES; n++) {
    it(`shape ${n}: each grown-up's household holds the notes of the homes they share a circle with someone of, and no other answer holds one`, async () => {
      const s = shape(n);
      const db = shaped(s);
      const notes = s.homes.map((h) => h.note);
      const built = await buildApp(standalone(), db, {});
      await built.app.ready();
      try {
        const values: Record<string, string[]> = {
          personId: db.select({ id: t.person.id }).from(t.person).all().map((x) => x.id),
          celebrationId: db.select({ id: t.celebration.id }).from(t.celebration).all().map((x) => x.id),
          wishId: db.select({ id: t.wish.id }).from(t.wish).all().map((x) => x.id),
          // a calendar link of each grown-up, read like any other (the guest token only gets a 404 there)
          token: [GUEST_TOKEN, ...db.select().from(t.person).all().filter((p) => !KIDS.includes(p.id))
            .map((p) => makeFeed(db, p as never, { celebrations: true, birthdays: true, giftDays: true }))],
          // no GET takes a circle's id today; one that comes is read with real ids, not only a 404
          circleId: [...s.homes, ...s.kin].map((c) => c.id),
        };
        const read = new Set<string>();
        const guest = { cookie: `__Host-keepsake_guest=${startGuestSession(db, GUEST_TOKEN, today('UTC')).device}`, 'x-keepsake-link': 'l_sam' };
        const viewers: { who: string; headers: Record<string, string>; signedIn: boolean; guest: boolean }[] = [
          ...PEOPLE.map((p) => ({ who: p, headers: { cookie: sessionCookie(db, p) }, signedIn: true, guest: false })),
          { who: 'guest', headers: guest, signedIn: false, guest: true },
          { who: 'signed out', headers: {}, signedIn: false, guest: false },
        ];
        for (const v of viewers) {
          for (const o of ops.filter((x) => x.method === 'GET')) {
            const guestRoute = o.path === '/guest' || o.path.startsWith('/guest/');
            if (!isPublic(o) && (v.guest ? !guestRoute : !v.signedIn || guestRoute)) continue;
            let urls = ['/api' + o.path];
            for (const p of o.params.filter((x) => x.in === 'path')) urls = urls.flatMap((u) => (values[p.name] ?? ['x']).map((x) => u.replace(`{${p.name}}`, encodeURIComponent(x))));
            for (const url of urls) {
              const r = await built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...v.headers } });
              if (r.statusCode === 200) read.add(o.path);
              const found = notes.filter((x) => r.body.includes(x)).sort();
              if (url === '/api/household' && v.signedIn) {
                expect(found, `${v.who} ${url}`).toEqual(reads(s, v.who));
                // the people of each note are among those the viewer sees, and the home is named only by its place
                for (const x of (r.json() as { parcels: { circle: string; place: string | null; people: string[] }[] }).parcels) {
                  const h = s.homes.find((y) => y.id === x.circle)!;
                  expect(x.place).toBe(`Place ${h.id}`);
                  expect(x.people.every((p) => h.members.includes(p)), `${v.who} ${url}`).toBe(true);
                }
              } else {
                expect(found, `${v.who} ${url}`).toEqual([]);
              }
            }
          }
        }
        // every GET of the contract answered someone at least once with what it holds, so none was swept only as a 404;
        // but a draw link's calendar file (the guest here holds a share link; the file is one celebration's name and day)
        expect(ops.filter((x) => x.method === 'GET').map((x) => x.path).filter((x) => !read.has(x) && x !== '/guest/event.ics')).toEqual([]);
      } finally {
        await built.app.close();
      }
    }, 120_000);
  }

  it('the shapes drawn cover what matters: a kid in a home, a grown-up in none, someone reading a note of a home they are not in', () => {
    const all = Array.from({ length: SHAPES }, (_, n) => shape(n));
    expect(all.some((s) => s.homes.some((h) => h.members.some((p) => KIDS.includes(p))))).toBe(true);
    expect(all.some((s) => PEOPLE.some((p) => !KIDS.includes(p) && ![...s.homes, ...s.kin].some((c) => c.members.includes(p))))).toBe(true);
    expect(all.some((s) => PEOPLE.some((p) => reads(s, p).some((note) => !s.homes.find((h) => h.note === note)!.members.includes(p))))).toBe(true);
  });
});
