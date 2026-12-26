// Links that end (ADR 0009, 2026-12-25): by time and by how often they open, kept longer by whoever may make them, and
// asked for by their guest. The pinned clock: 26 November 2026; the household's zone is UTC here.
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as t from '../src/db/schema';
import { ORIGIN, sessionCookie } from './helpers';
import { makeHome, ok, setNow, type Home } from './m4';

const HOUR = 3_600_000;
let h: Home;
let t0: number;
beforeEach(async () => { h = await makeHome(); t0 = Date.now(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(t0); });
afterEach(async () => { vi.useRealTimers(); await h.built.app.close(); });
const later = (hours: number) => setNow(new Date(t0 + hours * HOUR));
/** Signed in anew at the present time (a session idles out). */
const by = (who: string) => ({
  send: (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) => h.built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(h.db, `p_${who}`), origin: ORIGIN } }),
});
const share = async (limits: object = {}, who = 'alex', of = 'p_robin') => {
  const r = await by(who).send('POST', `/people/${of}/links`, { label: 'Godmother', ...limits });
  expect(r.statusCode, r.body).toBe(201);
  const { link, url } = r.json() as { link: { id: string }; url: string };
  return { id: link.id, token: url.split('#')[1]!, link: link as Record<string, unknown> };
};
const open = (key: object, cookie?: string) => h.built.app.inject({ method: 'POST', url: '/api/guest/session', payload: key, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) } });
const cookieOf = (r: { headers: Record<string, unknown> }) => String([r.headers['set-cookie']].flat()[0]).split(';')[0]!;
const page = (cookie: string, id: string) => h.built.app.inject({ url: '/api/guest', headers: { cookie, 'x-keepsake-link': id } });
const claim = (cookie: string, id: string, wish: string) => h.built.app.inject({ method: 'PUT', url: `/api/guest/wishes/${wish}/claim`, payload: { quantity: 1 }, headers: { cookie, 'x-keepsake-link': id, origin: ORIGIN } });
const askFor = (key: object, cookie?: string) => h.built.app.inject({ method: 'POST', url: '/api/guest/ask', payload: key, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) } });
const row = (id: string) => h.db.select().from(t.guestLink).where(eq(t.guestLink.id, id)).get()!;
const listed = async (who: string, id: string) => ((await by(who).send('GET', '/links')).json().links as { id: string }[]).find((l) => l.id === id) as Record<string, unknown> | undefined;
const news = async (who: string) => { await h.built.pusher.idle(); return ((await by(who).send('GET', '/notices')).json().notices as { kind: string; guest: string | null }[]).filter((n) => n.kind === 'link_asked'); };

describe('how long, and how often', () => {
  it('for choosing a gift when nothing is said: a week after their next celebration, 20 opens', async () => {
    const { shareUntil } = (await by('alex').send('GET', '/people/p_robin')).json();
    const { link } = await share();
    const last = new Date(Date.parse(link.endsAt as string) - 1).toISOString().slice(0, 10);
    expect({ last, opens: link.maxOpens }).toEqual({ last: shareUntil.day, opens: 20 });
    const next = (await by('alex').send('GET', '/people/p_robin')).json().celebrations[0];
    expect(shareUntil).toMatchObject({ celebration: next.name, day: new Date(Date.parse(next.nextDate) + 7 * 24 * HOUR).toISOString().slice(0, 10) });
    // Whoever may not share their wishes is told nothing about it.
    expect((await by('robin').send('GET', '/people/p_robin')).json().shareUntil).toBeNull();
    expect((await by('mia').send('GET', '/people/p_robin')).json().shareUntil).toBeNull();
  });

  it('24 hours to the minute; days to the end of the last; only the numbers it knows', async () => {
    expect((await share({ lasts: '24h', opens: 5 })).link).toMatchObject({ endsAt: new Date(t0 + 24 * HOUR).toISOString(), maxOpens: 5, opensUsed: 0, ended: null });
    expect((await share({ lasts: '7d', opens: null })).link).toMatchObject({ endsAt: `${new Date(t0 + 8 * 24 * HOUR).toISOString().slice(0, 10)}T00:00:00.000Z`, maxOpens: null });
    for (const bad of [{ opens: 2 }, { opens: 0 }, { opens: '5' }, { lasts: '2d' }, { lasts: null }]) expect((await by('alex').send('POST', '/people/p_robin/links', { label: 'X', ...bad })).statusCode, JSON.stringify(bad)).toBe(400);
  });

  it('one open is one visit: reading, reloading and a second tap are free; the last one is told', async () => {
    const { id, token } = await share({ lasts: '7d', opens: 3 });
    const first = await open({ token });
    expect(first.json()).toMatchObject({ opensLeft: 2, sharedBy: 'Alex', endsAt: row(id).endsAt });
    const c = cookieOf(first);
    for (let i = 0; i < 3; i++) { await ok(page(c, id)); await ok(open({ token }, c)); await ok(open({ link: id }, c)); }
    expect(row(id).opensUsed).toBe(1);
    // unused for more than twelve hours: the visit is over, and Open, which now names the link, starts another
    later(13);
    expect((await page(c, id)).statusCode).toBe(401);
    expect((await open({ link: id }, c)).json().opensLeft).toBe(1);
    later(26);
    expect((await open({ link: id }, c)).json().opensLeft).toBe(0);
    // the visit it paid for goes on; then nothing new opens, by token or by name, here or on another device
    later(30);
    expect((await page(c, id)).statusCode).toBe(200);
    later(43);
    for (const r of [await page(c, id), await open({ link: id }, c), await open({ token }, c), await open({ token })]) expect([r.statusCode, r.json().error]).toEqual([410, 'this link has ended']);
    expect(row(id).opensUsed).toBe(3);
  });

  it('two taps at once never both take the last open', async () => {
    const { id, token } = await share({ lasts: '7d', opens: 1 });
    const rs = await Promise.all([open({ token }), open({ token })]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([200, 410]);
    expect(row(id).opensUsed).toBe(1);
  });

  it('time ends everything at once, and what they took stays taken until it is stopped', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 5 });
    const wish = (await by('robin').send('POST', '/wishes', { personId: 'p_robin', name: 'A kite', celebrationId: null })).json().id as string;
    const c = cookieOf(await open({ token }));
    await h.built.app.inject({ method: 'PUT', url: '/api/guest/name', payload: { name: 'Ada' }, headers: { cookie: c, 'x-keepsake-link': id, origin: ORIGIN } });
    await ok(claim(c, id, wish));
    later(23.9);
    await ok(open({ token }, c)); // a visit of its own, minutes before the end
    await ok(page(c, id));
    later(24.1);
    expect((await page(c, id)).statusCode).toBe(410);
    expect((await claim(c, id, wish)).statusCode).toBe(410);
    expect(await listed('alex', id)).toMatchObject({ ended: 'time', holds: 1 });
    const claims = () => h.db.select().from(t.claim).where(eq(t.claim.wishId, wish)).all();
    expect(claims()).toHaveLength(1);
    await ok(by('alex').send('DELETE', `/links/${id}`));
    expect(claims()).toEqual([]);
    expect((await page(c, id)).statusCode).toBe(401);
  });

  it('naming a link opens it only for a device that holds it, and "ended" is said only to whoever knows it', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 5 });
    expect((await open({ link: id })).statusCode).toBe(401);
    const other = cookieOf(await open({ token: (await share({}, 'alex', 'p_sam')).token }));
    expect((await open({ link: id }, other)).statusCode).toBe(401);
    expect((await open({ link: id, token })).statusCode).toBe(400);
    later(25);
    for (const r of [await open({ link: id }), await open({ link: id }, other), await page(other, id)]) expect(r.statusCode).toBe(401);
    // Robin, whose wishes it shows, hears the one answer of an unknown link, ended or not.
    expect((await open({ token }, sessionCookie(h.db, 'p_robin'))).statusCode).toBe(401);
    // Forgotten on a device, it is not opened there by its name either.
    const mine = await share({ lasts: '7d', opens: 5 });
    const c = cookieOf(await open({ token: mine.token }));
    await h.built.app.inject({ method: 'POST', url: '/api/guest/sign-out', headers: { cookie: c, 'x-keepsake-link': mine.id, origin: ORIGIN } });
    expect((await open({ link: mine.id }, c)).statusCode).toBe(401);
  });
});

describe('keeping it longer', () => {
  it('the same address and devices again, with new time and all its opens; audited', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 1 });
    const c = cookieOf(await open({ token }));
    later(25);
    expect((await open({ token }, c)).statusCode).toBe(410);
    const kept = await by('alex').send('POST', `/links/${id}/keep`, { lasts: '7d', opens: 3 });
    expect(kept.json()).toMatchObject({ id, maxOpens: 3, opensUsed: 0, ended: null, askedOn: null });
    expect((await open({ token }, c)).json().opensLeft).toBe(2);
    expect(h.db.select().from(t.audit).all().filter((a) => a.action === 'link_kept')).toMatchObject([{ actorId: 'p_alex', subjectId: id }]);
  });

  it('only by whoever may make it now: never its person or a kid; not a stopped one, nor a draw link', async () => {
    const { id } = await share();
    for (const [who, status] of [['robin', 404], ['mia', 404], ['sam', 404]] as const) expect((await by(who).send('POST', `/links/${id}/keep`, {})).statusCode, who).toBe(status);
    await ok(by('alex').send('DELETE', `/links/${id}`));
    expect((await by('alex').send('POST', `/links/${id}/keep`, {})).statusCode).toBe(404);
    const draw = (await by('alex').send('POST', '/celebrations/c_cousins/guests', { name: 'Cousin Ada' }));
    if (draw.statusCode === 201) {
      expect(draw.json().link).toMatchObject({ endsAt: null, maxOpens: null, until: null });
      expect((await by('alex').send('POST', `/links/${draw.json().link.id}/keep`, {})).statusCode).toBe(409);
    } else expect(draw.statusCode).toBeLessThan(500);
  });

  it('a new address has all its opens again, and time when its own was up', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 1 });
    await open({ token });
    later(25);
    const made = (await by('alex').send('POST', `/links/${id}/address`)).json();
    expect(made.link).toMatchObject({ opensUsed: 0, ended: null });
    expect((await open({ token: made.url.split('#')[1] })).statusCode).toBe(200);
  });
});

describe('asking for a new link', () => {
  it('its maker is told, once a day, and never its person; the answer is the same for every link', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 5 });
    // while it works there is nothing to ask for
    expect((await askFor({ token })).statusCode).toBe(204);
    expect(row(id).askedOn).toBeNull();
    later(25);
    const answers = [await askFor({ token }), await askFor({ token }), await askFor({ token: 'z'.repeat(43) }), await askFor({ link: id }), await askFor({})];
    expect(answers.map((r) => [r.statusCode, r.body])).toEqual(answers.map(() => [204, '']));
    expect(await news('alex')).toMatchObject([{ kind: 'link_asked', guest: 'Godmother' }]);
    for (const who of ['robin', 'sam', 'mia']) expect(await news(who), who).toEqual([]);
    expect(await listed('alex', id)).toMatchObject({ askedOn: new Date().toISOString().slice(0, 10) });
    later(49);
    await askFor({ token });
    expect(await news('alex')).toHaveLength(2);
    // answered: nothing waits any more
    await ok(by('alex').send('POST', `/links/${id}/keep`, {}));
    expect(await news('alex')).toEqual([]);
  });

  it('a third device may ask as well; the link\'s own person never does', async () => {
    const { id, token } = await share();
    await open({ token }); await open({ token });
    expect((await open({ token })).statusCode).toBe(409);
    await askFor({ token }, sessionCookie(h.db, 'p_robin'));
    expect(row(id).askedOn).toBeNull();
    await askFor({ token });
    expect(await news('alex')).toHaveLength(1);
  });

  it('a stopped link asks nobody', async () => {
    const { id, token } = await share({ lasts: '24h', opens: 5 });
    await ok(by('alex').send('DELETE', `/links/${id}`));
    await askFor({ token });
    expect(await news('alex')).toEqual([]);
  });
});
