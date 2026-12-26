// A stopped link and the end a new one gets (slice 1.5): a link's row says who made it and who stopped it, and the
// make-link sheet is given the person's celebrations in the next 30 days, to warn when the chosen end comes before one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGIN, sessionCookie, withDraws } from './helpers';
import { makeHome, type Home } from './m4';

const DAY = 86_400_000;
let h: Home;
beforeEach(async () => { h = await makeHome(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now()); });
afterEach(async () => { vi.useRealTimers(); await h.built.app.close(); });
const by = (who: string) => ({
  send: (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => h.built.app.inject({ method, url: `/api${url}`, payload, headers: { cookie: sessionCookie(h.db, `p_${who}`), origin: ORIGIN } }),
});
const share = async (who: string, of: string) => {
  const r = await by(who).send('POST', `/people/${of}/links`, { label: 'Godmother' });
  expect(r.statusCode, r.body).toBe(201);
  return (r.json() as { link: { id: string } }).link.id;
};
type Listed = { id: string; madeBy: unknown; revokedBy: unknown; revokedAt: string | null };
const listed = async (who: string, id: string) => ((await by(who).send('GET', '/links')).json().links as Listed[]).find((l) => l.id === id);

describe('who made a link, and who stopped it', () => {
  it('names its maker to whoever manages it, and who stopped it once stopped', async () => {
    const id = await share('sam', 'p_robin');
    expect(await listed('sam', id)).toMatchObject({ madeBy: { id: 'p_sam', name: 'Sam' }, revokedBy: null, revokedAt: null, until: { soon: expect.any(Array) } });
    expect(await listed('alex', id)).toMatchObject({ madeBy: { id: 'p_sam', name: 'Sam' }, revokedBy: null });
    expect((await by('alex').send('DELETE', `/links/${id}`)).statusCode).toBe(204);
    const stopped = await listed('sam', id);
    expect(stopped).toMatchObject({ madeBy: { id: 'p_sam', name: 'Sam' }, revokedBy: { id: 'p_alex', name: 'Alex' } });
    expect(stopped!.revokedAt).not.toBeNull();
    // A stopped link is never kept longer: no end is worked out for it.
    expect((stopped as unknown as { until: unknown }).until).toBeNull();
    // The person it shares never sees it, stopped or not.
    expect(await listed('robin', id)).toBeUndefined();
  });

  it('a kid\'s link made by a parent: the other parents and admins see who made it', async () => {
    const id = await share('sam', 'p_mia');
    expect(await listed('alex', id)).toMatchObject({ madeBy: { id: 'p_sam', name: 'Sam' } });
    expect((await by('sam').send('DELETE', `/links/${id}`)).statusCode).toBe(204);
    expect(await listed('sam', id)).toMatchObject({ revokedBy: { id: 'p_sam', name: 'Sam' } });
  });

  it('a draw link its draw took with it is stopped by nobody: no one is named', async () => {
    withDraws(h.db);
    const made = await by('alex').send('POST', '/celebrations/c_xmas/guests', { name: 'Cousin Ada' });
    expect(made.statusCode, made.body).toBe(201);
    const id = (made.json() as { link: { id: string } }).link.id;
    expect(await listed('alex', id)).toMatchObject({ kind: 'draw', madeBy: { id: 'p_alex', name: 'Alex' }, revokedBy: null, revokedAt: null, until: null });
    const removed = await by('alex').send('DELETE', '/celebrations/c_xmas/draw');
    expect(removed.statusCode, removed.body).toBeLessThan(300);
    const stopped = await listed('alex', id);
    expect(stopped).toMatchObject({ revokedBy: null, madeBy: { id: 'p_alex', name: 'Alex' } });
    expect(stopped!.revokedAt).not.toBeNull();
  });
});

describe('the end a new link gets', () => {
  it('lists the person\'s celebrations in the next 30 days, soonest first, as their page names them', async () => {
    const page = (await by('alex').send('GET', '/people/p_robin')).json() as { shareUntil: { soon: { name: string; day: string }[] }; celebrations: { name: string; nextDate: string }[] };
    const today = new Date().toISOString().slice(0, 10);
    const last = new Date(Date.parse(today) + 30 * DAY).toISOString().slice(0, 10);
    const expected = page.celebrations.map((c) => ({ name: c.name, day: c.nextDate.slice(0, 10) }))
      .filter((c) => c.day >= today && c.day <= last).sort((a, b) => a.day.localeCompare(b.day));
    expect(page.shareUntil.soon).toEqual(expected);
    // A link's own "keep longer" end carries the same list.
    const id = await share('alex', 'p_robin');
    expect(((await listed('alex', id)) as unknown as { until: { soon: unknown } }).until.soon).toEqual(expected);
  });

  it('a celebration 20 days off is listed; one 40 days off is not', async () => {
    const page = async () => (await by('alex').send('GET', '/people/p_robin')).json() as { shareUntil: { soon: { name: string; day: string }[] }; celebrations: { name: string; nextDate: string }[] };
    const { celebrations } = await page();
    const next = celebrations.map((c) => c.nextDate.slice(0, 10)).sort()[0]!;
    vi.setSystemTime(Date.parse(`${next}T12:00:00Z`) - 20 * DAY);
    expect((await page()).shareUntil.soon.map((c) => c.day)).toContain(next);
    vi.setSystemTime(Date.parse(`${next}T12:00:00Z`) - 40 * DAY);
    expect((await page()).shareUntil.soon.map((c) => c.day)).not.toContain(next);
  });
});
