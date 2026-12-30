// Shared by the rebuild releases' snapshot tests (ADR 0021: every release with a table rebuild proves that every answer
// to every seeded viewer is byte for byte what the release before gave): a data folder stopped at a migration, the
// tests' household with money everywhere, its rows copied into the release before's database, every row of every
// table, and every answer a GET gives each seeded person and Sam's guest.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app';
import { openDb, type Db } from '../src/db/open';
import * as t from '../src/db/schema';
import { startGuestSession } from '../src/guests/guests';
import { today } from '../src/celebrations/dates';
import { languageOf, WORDS } from '../src/words';
import { GUEST_TOKEN, ORIGIN, fakeWebAuthn, household, sessionCookie, standalone, withDraws, withM4 } from './helpers';

const drizzle = new URL('../drizzle', import.meta.url).pathname;

/**
 * A data folder whose journal stops at `upTo`, and the way to open its database with every migration since (the
 * variable unset, so `openDb` reads drizzle/ itself).
 */
export function folder(upTo: number) {
  const dir = mkdtempSync(join(tmpdir(), 'keepsake-mig-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(readFileSync(join(drizzle, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
  const entries = journal.entries.filter((e) => e.idx <= upTo);
  writeFileSync(join(dir, 'meta/_journal.json'), JSON.stringify({ ...journal, entries }));
  for (const e of entries) copyFileSync(join(drizzle, `${e.tag}.sql`), join(dir, `${e.tag}.sql`));
  const file = join(dir, 'k.sqlite');
  /** The database as the release before left it (only the migrations up to `upTo`), raw. */
  const old = () => {
    process.env.KEEPSAKE_MIGRATIONS_DIR = dir;
    try { openDb(file).$client.close(); } finally { delete process.env.KEEPSAKE_MIGRATIONS_DIR; }
    return new Database(file);
  };
  const cleanup = () => { delete process.env.KEEPSAKE_MIGRATIONS_DIR; rmSync(dir, { recursive: true, force: true }); };
  return { dir, file, old, cleanup };
}

const NOW = '2026-11-01T10:00:00.000Z';
/**
 * The tests' household with money everywhere: a household currency, prices on wishes in every state (a guest sees
 * one, a big one in small units), Sam's pan a group gift with two shares, Mia's bike one with none, and a budget on the
 * Christmas draw. Copied with `copyRows`, it holds only the columns the release before has.
 */
export function seeded(): Db {
  const db = withM4(withDraws(household()));
  db.insert(t.setting).values({ key: 'currency', value: 'CHF' }).run();
  const price = (id: string, priceMinor: number) => db.update(t.wish).set({ priceMinor, priceCurrency: 'CHF' }).where(eq(t.wish.id, id)).run();
  price('w_alex_tent', 24900); price('w_sam_book', 3500); price('w_mia_slime', 1990); price('w_sug_for_alex', 0);
  price('w_robin_scarf', 99_999_999); price('w_sam_pan', 8000); price('w_robin_lamp', 4500);
  db.insert(t.share).values([
    { id: 's_robin', wishId: 'w_sam_pan', giverId: 'p_robin', amountMinor: 3000, named: 1, createdAt: NOW, updatedAt: NOW },
    { id: 's_alex', wishId: 'w_sam_pan', giverId: 'p_alex', amountMinor: 2000, createdAt: NOW, updatedAt: NOW },
  ]).run();
  db.insert(t.groupGift).values({ wishId: 'w_mia_bike', organizerId: 'p_sam', targetMinor: 30000, currency: 'CHF', state: 'open', createdAt: NOW, updatedAt: NOW }).run();
  db.update(t.draw).set({ budgetMinor: 5000, budgetCurrency: 'CHF' }).where(eq(t.draw.id, 'd_xmas')).run();
  return db;
}

/** Copies every row of `from` into the raw database `to`, the columns both have. */
export function copyRows(from: Db, to: Database.Database, dir: string): void {
  const src = join(dir, 'src.sqlite');
  from.$client.exec(`VACUUM INTO '${src}'`);
  to.pragma('foreign_keys = OFF');
  to.exec(`ATTACH DATABASE '${src}' AS src`);
  const tables = to.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'").all() as { name: string }[];
  to.transaction(() => {
    for (const { name } of tables) {
      const theirs = new Set((to.prepare(`select name from pragma_table_info(?, 'src')`).all(name) as { name: string }[]).map((c) => c.name));
      const cols = (to.prepare(`select name from pragma_table_info(?, 'main')`).all(name) as { name: string }[]).map((c) => c.name).filter((c) => theirs.has(c));
      const list = cols.map((c) => `"${c}"`).join(', ');
      // in the order the rows were made (a SELECT of some columns may read them from an index, in its order instead)
      to.exec(`INSERT INTO main."${name}" (${list}) SELECT ${list} FROM src."${name}" ORDER BY rowid`);
    }
  })();
  to.exec('DETACH DATABASE src');
  to.pragma('foreign_keys = ON');
}

/**
 * Every row of every table (the columns in `leaveOut` left out: the ones a migration adds; `['*']` leaves out a whole
 * table a migration adds), in a fixed order.
 */
export function everyRow(db: Database.Database, leaveOut: Record<string, string[]> = {}): Record<string, string[]> {
  const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name").all() as { name: string }[];
  const out: Record<string, string[]> = {};
  for (const { name } of tables) {
    if (leaveOut[name]?.includes('*')) continue;
    const rows = (db.prepare(`select * from "${name}"`).all() as Record<string, unknown>[]).map((r) => {
      for (const c of leaveOut[name] ?? []) delete r[c];
      return JSON.stringify(r, (_k, v: unknown) => (Buffer.isBuffer(v) ? v.toString('hex') : v));
    }).sort();
    if (rows.length) out[name] = rows;
  }
  return out;
}

export const PEOPLE = ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo', 'p_gone'];

/** The tables and columns of the migrations after 0017, left out when a release before them is compared with now. */
export const SINCE_0017: Record<string, string[]> = {
  // kid_removal (0018); suggestions (0024): who said yes or no, when, the word and the state it was declined from;
  // kid_acts (0026): what it read before a kid's change; was_suggestion (0028): where it came from (its own test in
  // migrations.contract.test.ts); hold_for (0029): who gets a suggestion if it is a yes, empty on every row it finds
  wish: ['removed_at', 'removed_by', 'removed_from', 'decided_at', 'decided_by', 'decline_word', 'declined_from', 'before_json', 'was_suggestion', 'hold_for'],
  // kid_acts (0026): what a profile read before a kid's change, empty on every row it finds
  profile: ['before_json'],
  // opened_week (0019); kept_people (0025): nobody kept (everyone has an edge id), nobody asked about
  person: ['seen_week_before', 'kept', 'join_candidate_of'],
  // circles (0020): the circle holding everyone, and everyone in it (test/circles.contract.test.ts)
  circle: ['*'], circle_member: ['*'],
  // celebration_zone (0023): each celebration's own zone, null (the household's) for every one made before it;
  // festival (0037): a movable one's festival (none), and a yearly one's offer to move, due (its own test in
  // migrations.contract.test.ts)
  celebration: ['time_zone', 'festival', 'festival_offer'],
  // holidays (0038): whose public calendar gave a date fixed from one, none so far
  celebration_date: ['country'],
  // claims_more (0031): how a claim goes, when it was bought, arrived and asked about, empty on every row it finds
  // but a bought claim's `bought_on` (its own test in migrations.contract.test.ts)
  claim: ['how', 'bought_on', 'arrived_at', 'asked_on', 'asks'],
  // answers (0033): whom an answer is for and when it was changed, empty on every row it finds
  question: ['answer_to', 'answer_edited_at'],
  // celebrated (0035): who is celebrated and who joins in (its own test in migrations.contract.test.ts)
  celebration_person: ['role'],
};

/** Every answer a GET gives each seeded person and Sam's guest (pictures left out: they hold no amount or state). */
export async function answers(db: Db): Promise<Record<string, unknown>> {
  const built = await buildApp(standalone(), db, { webauthn: fakeWebAuthn() });
  await built.app.ready();
  try {
    const celebrations = db.select({ id: t.celebration.id }).from(t.celebration).all().map((c) => c.id).sort();
    const out: Record<string, unknown> = {};
    const get = async (who: string, url: string, headers: Record<string, string>) => {
      const res = await built.app.inject({ method: 'GET', url, headers: { origin: ORIGIN, ...headers } });
      out[`${who} ${url}`] = { status: res.statusCode, body: res.headers['content-type']?.toString().startsWith('application/json') ? res.json() : res.body };
    };
    for (const p of PEOPLE) {
      const cookie = { cookie: sessionCookie(db, p) };
      for (const url of ['/api/auth/session', '/api/household', '/api/home', '/api/me/settings', '/api/me/passkeys', '/api/celebrations', '/api/calendar', '/api/links', '/api/notices', '/api/push']) await get(p, url, cookie);
      for (const id of PEOPLE) await get(p, `/api/people/${id}`, cookie);
      for (const id of celebrations) for (const tail of ['', '/draw', '/event.ics']) await get(p, `/api/celebrations/${id}${tail}`, cookie);
    }
    const device = startGuestSession(db, GUEST_TOKEN, today('UTC')).device;
    await get('guest', '/api/guest', { cookie: `__Host-keepsake_guest=${device}`, 'x-keepsake-link': 'l_sam' });
    return out;
  } finally {
    await built.app.close();
  }
}

/**
 * A snapshot with the changes later slices made on purpose to the same answers, each named here (the snapshot file is
 * never rewritten). Slice 1.13: a kid's parent (`letsPhotos` is that same test, `managesKid`) may set the kid's
 * birthdate, signed in or not, so `setsBirthday` reads true wherever `letsPhotos` does. Slice 1.2: the household's
 * answer and a guest's page name the household's place right after its zone (`placeName`, null until an admin names it).
 * Slice 1.4: the household's answer says, right after its currency, how many amounts keep their numbers if it changes
 * (`amounts`: wish prices, group-gift targets and draw budgets): for Alex, its one admin, what he sees of the seeded
 * household; null for everyone else. Slice 1.5: a guest link names who made it (`madeBy`) and who stopped it
 * (`revokedBy`, null for every seeded link); a share link's end lists the person's celebrations in the next 30 days
 * (`soon`). Slice 1.12: an admin reads when each person last opened Keepsake (`opened`, after the person's other
 * fields), judged as of the start of the week: a visit this week, Alex's own included, shows from next Monday, so to
 * Alex nobody has opened it yet. Slice 1.10: a guest's page names the days they may give on (`occasions`, last): for
 * Sam's guest, the celebrations Sam's wishes count for (an any-time one: the next) and Sam's own birthday, marked and
 * named for Sam alone though it is one with Mia's.
 */
/** Who made each of `seeded`'s links (slice 1.5's `GuestLink.madeBy`). */
const MADE_BY: Record<string, { id: string; name: string }> = { l_robin: { id: 'p_sam', name: 'Sam' }, l_sam: { id: 'p_alex', name: 'Alex' }, l_leo: { id: 'p_alex', name: 'Alex' } };
/** Each person's celebrations in the 30 days after 10 December 2026 (slice 1.5's `ShareUntil.soon`). */
const COUSINS = [{ name: 'Cousins\' exchange', day: '2026-12-20' }, { name: 'Christmas', day: '2026-12-24' }];
const SOON: Record<string, { name: string; day: string }[]> = { p_alex: COUSINS, p_sam: COUSINS, p_robin: COUSINS, p_mia: [COUSINS[1]!], p_leo: [COUSINS[1]!], p_gone: [] };
/** The amounts Alex sees in `seeded` (slice 1.4's `Household.amounts`): six wish prices, two group gifts, one budget. */
const ALEX_AMOUNTS = 9;
/** The prices Alex's "Prices that look like another currency" lists in `seeded` (slice 3.1): Robin's scarf. */
const ALEX_ODD_PRICES = 1;
/** Puts `key` in `o` right after `before`, keeping the order of the keys after it (an answer's JSON is compared as text). */
function after(o: Record<string, unknown>, before: string, key: string, value: unknown): void {
  const rest = Object.keys(o).slice(Object.keys(o).indexOf(before) + 1);
  const moved = rest.map((k) => [k, o[k]] as const);
  for (const k of rest) delete o[k];
  o[key] = value;
  for (const [k, x] of moved) o[k] = x;
}
/** The days Sam's guest may give on, as of 10 December 2026 (slice 1.10's `GuestPage.occasions`). */
const SAM_OCCASIONS = [
  { id: 'c_cousins', name: 'Cousins\' exchange', date: '2026-12-20', birthday: false },
  { id: 'c_xmas', name: 'Christmas', date: '2026-12-24', birthday: false },
  { id: 'c_b3', name: 'Sam’s birthday', date: '2027-12-02', birthday: true },
];
export function sinceSnapshot(snapshot: string): string {
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (o.role === 'kid' && o.letsPhotos === true && 'setsBirthday' in o) o.setsBirthday = true;
    if (typeof o.timeZone === 'string' && !('placeName' in o) && ('addFromLink' in o || 'opensLeft' in o)) {
      const after = Object.keys(o).slice(Object.keys(o).indexOf('timeZone') + 1);
      const moved = after.map((k) => [k, o[k]] as const);
      for (const k of after) delete o[k];
      o.placeName = null;
      for (const [k, x] of moved) o[k] = x;
    }
    // Slice 1.5: a link names who made it and who stopped it (after `holds`); a share link's end lists the person's
    // celebrations in the next 30 days (after its celebration).
    if ('reissueCount' in o && 'holds' in o && !('madeBy' in o)) { o.madeBy = MADE_BY[o.id as string] ?? null; o.revokedBy = null; }
    for (const k of ['shareUntil', 'until']) {
      const until = o[k] as Record<string, unknown> | null | undefined;
      const person = (o.person as { id?: string } | null | undefined)?.id;
      if (until && typeof until === 'object' && !('soon' in until) && person) until.soon = SOON[person] ?? [];
    }
    if ('opensLeft' in o && 'sharedBy' in o && 'reissued' in o && !('occasions' in o)) o.occasions = SAM_OCCASIONS;
    // Slice 2.1: a guest's page says who answers for a kid (after `occasions`); the guest's person here is a grown-up.
    if ('opensLeft' in o && 'sharedBy' in o && 'reissued' in o && !('answeredBy' in o)) o.answeredBy = null;
    // Slice 2.5: a link says the language its page opens in and the currency its prices are read in (after
    // `revokedBy`), and a guest's page says the link's language and the currency the guest reads prices in (after
    // `answeredBy`). The links of the release before have neither.
    if ('reissueCount' in o && 'revokedBy' in o && !('language' in o)) { o.language = null; o.currency = null; }
    if ('opensLeft' in o && 'sharedBy' in o && 'answeredBy' in o && !('pricesIn' in o)) { o.language = null; o.pricesIn = null; }
    if ('addFromLink' in o && 'currency' in o && !('amounts' in o)) {
      const after = Object.keys(o).slice(Object.keys(o).indexOf('currency') + 1);
      const moved = after.map((k) => [k, o[k]] as const);
      for (const k of after) delete o[k];
      o.amounts = (o.me as { role?: string } | undefined)?.role === 'admin' ? ALEX_AMOUNTS : null;
      for (const [k, x] of moved) o[k] = x;
    }
    // Slice 4.1c: a person names their circles the viewer reads and where they live (after `role`), and the household
    // lists the circles and where parcels go (after `edgeName`): everyone is in the one circle the migration made, which
    // reads "Family" in the viewer's language, and it is kin, so nobody lives anywhere and no parcel note is read.
    if ('setsBirthday' in o && 'managers' in o && 'role' in o && !('circles' in o)) {
      const after = Object.keys(o).slice(Object.keys(o).indexOf('role') + 1);
      const moved = after.map((k) => [k, o[k]] as const);
      for (const k of after) delete o[k];
      o.circles = [t.FAMILY_CIRCLE];
      o.livesIn = null;
      for (const [k, x] of moved) o[k] = x;
    }
    if ('addFromLink' in o && 'edgeName' in o && !('circles' in o)) {
      const me = o.me as { role: string; language?: string | null };
      const admin = me.role === 'admin';
      o.circles = [{
        id: t.FAMILY_CIRCLE, name: WORDS[languageOf(me.language)].family, kind: 'kin', autoJoin: true, place: null,
        members: [...PEOPLE].sort().map((personId) => ({ personId, steward: false })), canChange: admin, canSetMembers: admin,
      }];
      o.parcels = [];
    }
    // Slice 4.5: a person says whether they are kept (after `role`): everyone in `seeded` has an edge id, so
    // kept_people (0025) keeps nobody.
    if ('setsBirthday' in o && 'managers' in o && 'role' in o && !('kept' in o)) after(o, 'role', 'kept', false);
    // Slice 3.1: a wish names its price's currency (after `priceMinor`) and a group gift its own (after `targetMinor`),
    // francs everywhere in `seeded`; the household's answer says, after `amounts`, how many prices "Prices that look
    // like another currency" lists: for Alex, its one admin, Robin's scarf of 999,999.99 francs; null for everyone else.
    if ('priceMinor' in o && 'mostWanted' in o && !('priceCurrency' in o)) after(o, 'priceMinor', 'priceCurrency', o.priceMinor === null ? null : 'CHF');
    if ('targetMinor' in o && 'enough' in o && !('currency' in o)) after(o, 'targetMinor', 'currency', 'CHF');
    if ('addFromLink' in o && 'amounts' in o && !('oddPrices' in o)) after(o, 'amounts', 'oddPrices', (o.me as { role?: string } | undefined)?.role === 'admin' ? ALEX_ODD_PRICES : null);
    // Slice 3.4: a draw names its budget's currency (after `budgetMinor`), to its members and on a guest's page, francs
    // in `seeded`; `amounts` counts only amounts in the household currency, every one of them in `seeded`.
    if ('budgetMinor' in o && ('kidsDraw' in o || 'openedCount' in o) && !('budgetCurrency' in o)) after(o, 'budgetMinor', 'budgetCurrency', o.budgetMinor === null ? null : 'CHF');
    // Slice 3.3a: the household's answer lists the currencies with an exchange rate (after `parcels`): none, as no rate
    // is kept in `seeded`, so no wish has an "about" amount either.
    if ('addFromLink' in o && 'parcels' in o && !('converts' in o)) o.converts = [];
    // Slice 6.2c: the household's answer says which public holiday calendars are read (last): none, with egress off in
    // `seeded` (as in every test home).
    if ('addFromLink' in o && 'converts' in o && !('holidays' in o)) o.holidays = { on: false, country: null, countries: [] };
    // Slice 3.5: a celebration names the household's next time (after `nextDate`), which every rule counts from: the
    // reader's own next time in `seeded`, where nobody has a zone of their own.
    if ('nextDate' in o && 'canPlan' in o && !('houseDate' in o)) after(o, 'nextDate', 'houseDate', o.nextDate);
    // Slice 3.8: a celebration names its own time zone (after `place`): none in `seeded`, so each is on the household's.
    if ('canPlan' in o && 'place' in o && 'poster' in o && !('timeZone' in o)) after(o, 'place', 'timeZone', null);
    // Slice 6.2a: a celebration says whether its next date is still to be given (after `recurrence`): none in `seeded`
    // moves, so never.
    if ('canPlan' in o && 'recurrence' in o && !('dateNeeded' in o)) after(o, 'recurrence', 'dateNeeded', false);
    // Slice 6.2b: its festival, where its date comes from and the offer to let it move (after `dateNeeded`): none in
    // `seeded` moves, and a yearly one is offered only once the morning batch has looked at it, which these do not run.
    if ('canPlan' in o && 'dateNeeded' in o && !('festival' in o)) {
      after(o, 'dateNeeded', 'festival', null);
      after(o, 'festival', 'dateSource', null);
      after(o, 'dateSource', 'festivalOffer', null);
    }
    // Slice 6.2c: whose public calendar gave its date (after `dateSource`): none in `seeded`, which reads no calendar.
    if ('canPlan' in o && 'dateSource' in o && !('dateCountry' in o)) after(o, 'dateSource', 'dateCountry', null);
    // Slice 4.3: whether others read someone's age is one of their settings (last), and goes with a person's language,
    // zone and currency to whoever reads those (after `currency`): on, everyone's in `seeded`, so every age still shows.
    if ('timeZoneAuto' in o && 'kidNotices' in o && !('showAge' in o)) o.showAge = true;
    if ('setsBirthday' in o && 'timeZone' in o && 'currency' in o && !('showAge' in o)) after(o, 'currency', 'showAge', true);
    // Slice 4.7: the name someone chose to go by is one of their settings (last), and goes with their age switch to
    // whoever reads it (after `showAge`): nobody chose one in `seeded`.
    if ('timeZoneAuto' in o && 'kidNotices' in o && 'showAge' in o && !('displayName' in o)) o.displayName = null;
    if ('setsBirthday' in o && 'showAge' in o && !('displayName' in o)) after(o, 'showAge', 'displayName', null);
    // Slice 6.1: a celebration says who of its people is celebrated (after `people`): everyone in `seeded`, where no
    // birthday keeps anyone else for its draw.
    if ('canSplit' in o && 'people' in o && 'toApprove' in o && !('celebrated' in o)) after(o, 'people', 'celebrated', o.people);
    Object.values(o).forEach(walk);
  };
  const all = JSON.parse(snapshot) as Record<string, unknown>;
  walk(all);
  const seen = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(seen);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('canRemove' in o && 'setsBirthday' in o && !('opened' in o)) o.opened = 'never';
    Object.values(o).forEach(seen);
  };
  for (const [k, v] of Object.entries(all)) if (k.startsWith('p_alex ')) seen(v);
  // Slice 3.3c: a giver's gift says whether "Share the cost with others" is on the list (after `mine`): a listed wish
  // nobody claimed, no group gift, from 100 francs (every price in `seeded` is in francs, and no rate is kept); never
  // on a guest's page.
  const offers = (v: unknown, guest: boolean): void => {
    if (Array.isArray(v)) return v.forEach((x) => offers(x, guest));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const g = o.gift as { group: unknown; claims: unknown[]; shareOffered?: boolean } | undefined;
    if ('mostWanted' in o && g && !('shareOffered' in g)) {
      g.shareOffered = !guest && o.state === 'listed' && g.group === null && g.claims.length === 0 && typeof o.priceMinor === 'number' && o.priceMinor >= 10_000;
    }
    Object.values(o).forEach((x) => offers(x, guest));
  };
  for (const [k, v] of Object.entries(all)) offers(v, k.startsWith('guest '));
  // Slice 4.6d: a kid reads a suggestion someone made for them as its name and picture only (the same keys, emptied):
  // no link, price, note or suggester, never "most wanted", and changed when it was made. In `seeded`, Robin's paint set for Mia.
  const bare = (v: unknown, kid: string): void => {
    if (Array.isArray(v)) return v.forEach((x) => bare(x, kid));
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('mostWanted' in o && 'canApprove' in o && o.state === 'suggested' && o.personId === kid && (o.addedBy as { id?: string } | null)?.id !== kid) {
      Object.assign(o, { link: null, priceMinor: null, priceCurrency: null, note: null, mostWanted: false, addedBy: null, updatedAt: o.createdAt });
      delete o.approx;
    }
    Object.values(o).forEach((x) => bare(x, kid));
  };
  for (const kid of ['p_mia', 'p_leo']) for (const [k, v] of Object.entries(all)) if (k.startsWith(`${kid} `)) bare(v, kid);
  // Slice 5.3: a claim says how it goes and whether it arrived (after `mine`), the caller's own claim how, when it
  // arrived and what they are asked (after `giveOn`), and a gift whether its reader may say a parcel arrived (last). No
  // claim in `seeded` says how, none is past its day, and nothing was posted.
  const howWent = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(howWent);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('imported' in o && 'quantity' in o && 'mine' in o && !('how' in o)) Object.assign(o, { how: null, arrived: false });
    if ('forDate' in o && 'giveOn' in o && !('how' in o)) Object.assign(o, { how: null, arrivedAt: null, ask: null });
    if ('shareOffered' in o && 'claims' in o && !('canSayArrived' in o)) o.canSayArrived = false;
    Object.values(o).forEach(howWent);
  };
  howWent(all);
  // Slice 5.4: a claim says whether it is the one the caller acts on (`acting`) and who gives it with its giver (after
  // `mine`), and the caller's own claim whether they give it with its giver, with whom, whether they may add someone,
  // whom, what that names to whom, and another claim they give with (last). Nobody in `seeded` gives a claim with
  // another, so the claim that is `mine` is the one they act on.
  const together = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(together);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('imported' in o && 'quantity' in o && 'mine' in o && !('with' in o)) {
      const entries = Object.entries(o);
      for (const k of Object.keys(o)) delete o[k];
      for (const [k, x] of entries) { o[k] = x; if (k === 'mine') Object.assign(o, { acting: x, with: [] }); }
    }
    if ('forDate' in o && 'giveOn' in o && !('coGiver' in o)) Object.assign(o, { coGiver: false, with: [], canAddWith: false, withTells: false, withShows: [], canAdd: [], alsoWith: null });
    Object.values(o).forEach(together);
  };
  together(all);
  forGivers(all);
  kidsCall(all);
  // Slice 5.6: a question says whether it is named, who asked it to whoever answers it, whom its answer is for and
  // whether it was changed (last; whether the reader may change it only once answered), one waiting for an answer
  // whether it is named and by whom (last), and home lists the answers its reader gave (`answers`, after
  // `questions`). Every question in `seeded` is anonymous and open.
  const asked = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(asked);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('arrivesAt' in o && 'mine' in o && 'state' in o && !('named' in o)) Object.assign(o, { named: false, from: null, to: null, edited: false });
    if ('for' in o && 'text' in o && 'on' in o && !('state' in o) && !('named' in o)) Object.assign(o, { named: false, from: null });
    if ('questions' in o && 'suggested' in o && 'toApprove' in o && !('answers' in o)) after(o, 'questions', 'answers', []);
    Object.values(o).forEach(asked);
  };
  asked(all);
  return JSON.stringify(all, null, 1);
}

/**
 * Slice 4.7: a person's page lists, for whoever decides for a kid who sees that person, what each such kid calls them
 * (`kidsCall`, before `toApprove`, only when there is one): nothing, as nobody named anyone in `seeded`. Alex, its
 * admin, decides for Leo (who has no parent), Sam for Mia; everyone is in the one circle, so each kid sees every page's
 * person; a kid's own page lists nobody.
 */
function kidsCall(all: Record<string, unknown>): void {
  for (const [parent, kid] of [['p_alex', 'p_leo'], ['p_sam', 'p_mia']] as const) {
    for (const id of PEOPLE) {
      const r = all[`${parent} /api/people/${id}`] as { status: number; body: Record<string, unknown> } | undefined;
      if (!r || r.status !== 200 || id === kid || 'kidsCall' in r.body) continue;
      const rest = 'toApprove' in r.body ? { toApprove: r.body.toApprove } : {};
      delete r.body.toApprove;
      Object.assign(r.body, { kidsCall: [{ kidId: kid, name: null }] }, rest);
    }
  }
}

type SnapWish = { id: string; name: string; personId: string; state: string; gift?: { left: number; mine: { state: string; forDate: string | null; giveOn: string | null } | null } };
type SnapList = { person: { id: string; name: string }; wishes: SnapWish[]; counts?: unknown };
/**
 * Slice 5.2: what a giver reads of a list, read off the same answers. Each list on a celebration's page has its counts
 * (last): its listed wishes, those with some left, those the reader gives; null on the reader's own list and to a kid.
 * A person's page lists first what waits for the reader's yes (`toApprove`, last, only when there is one): home's
 * `toApprove` of that person, never on one's own page. Home says what the reader gives and has not given yet
 * (`giving`, after `saidNo`), from the wishes their pages of others carry, soonest first; and the next three
 * celebrations of others within 60 days (`comingUp`), as the reader's celebrations list them, with their pages' counts
 * added up.
 */
function forGivers(all: Record<string, unknown>): void {
  const body = (k: string) => (all[k] as { body?: Record<string, unknown> } | undefined)?.body;
  for (const p of PEOPLE) {
    const kid = (body(`${p} /api/auth/session`)?.person as { role?: string } | undefined)?.role === 'kid';
    const countsOf = (l: SnapList) => {
      if (kid || l.person.id === p) return null;
      const listed = l.wishes.filter((w) => w.state === 'listed' && w.gift);
      return { total: listed.length, free: listed.filter((w) => w.gift!.left > 0).length, mine: listed.filter((w) => w.gift!.mine !== null).length };
    };
    const pages = Object.keys(all).filter((k) => k.startsWith(`${p} /api/celebrations/`) && !k.slice(p.length + 21).includes('/'));
    for (const k of pages) for (const l of (body(k)?.lists ?? []) as SnapList[]) l.counts = countsOf(l);
    const home = body(`${p} /api/home`);
    if (!home) continue;
    for (const id of PEOPLE) {
      const page = body(`${p} /api/people/${id}`);
      const waiting = (home.toApprove as SnapWish[]).filter((w) => w.personId === id);
      if (page && id !== p && waiting.length) page.toApprove = waiting;
    }
    const giving = new Map<string, { wish: SnapWish; person: { id: string; name: string } }>();
    for (const id of PEOPLE) {
      const page = body(`${p} /api/people/${id}`);
      if (!page || id === p) continue;
      for (const w of page.wishes as SnapWish[]) if (w.gift?.mine && w.gift.mine.state !== 'given') giving.set(w.id, { wish: w, person: { id, name: (page.person as { name: string }).name } });
    }
    const on = (w: SnapWish) => w.gift!.mine!.giveOn ?? w.gift!.mine!.forDate ?? '9999-12-31';
    home.giving = [...giving.values()].sort((a, b) => on(a.wish).localeCompare(on(b.wish)) || a.wish.name.localeCompare(b.wish.name) || a.wish.id.localeCompare(b.wish.id));
    type C = { id: string; daysUntil: number; people: string[]; birthdays: { personId: string }[] };
    const others = (c: C) => (c.birthdays.length ? c.birthdays.some((b) => b.personId !== p) : c.people.some((x) => x !== p));
    home.comingUp = ((body(`${p} /api/celebrations`)?.upcoming ?? []) as C[]).filter((c) => c.daysUntil <= 60 && others(c)).slice(0, 3).map((c) => {
      const counts = ((body(`${p} /api/celebrations/${c.id}`)?.lists ?? []) as SnapList[]).map((l) => l.counts as { total: number; free: number; mine: number } | null).filter((x) => x !== null);
      return { celebration: c, counts: kid || !counts.length ? null : counts.reduce((a, x) => ({ total: a.total + x.total, free: a.free + x.free, mine: a.mine + x.mine })) };
    });
  }
}
