// Shared by the API tests: contracts/openapi.yaml, a validator for it, sample requests, and a small invented
// household (fictional names only).
import { readFileSync } from 'node:fs';
import { createECDH, randomBytes } from 'node:crypto';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';
import { expect } from 'vitest';
import { createSession } from '../src/auth/sessions';
import { hashToken } from '../src/auth/tokens';
import type { WebAuthn } from '../src/auth/webauthn';
import { loadConfig } from '../src/config';
import { openDb, type Db } from '../src/db/open';
import { eq } from 'drizzle-orm';
import * as t from '../src/db/schema';
import { nextDate } from '../src/celebrations/dates';

export const ORIGIN = 'http://localhost:8080';
/** A guest link's token in the tests (made up; 43 characters like every token). */
export const GUEST_TOKEN = 'G'.repeat(43);
/** Sam's calendar link (withM4). */
export const CALENDAR_TOKEN = 'C'.repeat(43);

/** A JPEG by its parts: enough for a server that never decodes one. `extra` goes in before its frame. */
export function jpeg(o: { w?: number; h?: number; extra?: Buffer; after?: string; fill?: number } = {}): Buffer {
  const part = (kind: number, body: Buffer) => { const h = Buffer.alloc(4); h.writeUInt16BE(0xff00 | kind); h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
  const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  frame.writeUInt16BE(o.h ?? 480, 1); frame.writeUInt16BE(o.w ?? 640, 3);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xe0, Buffer.from('JFIF\0rest')), o.extra ?? Buffer.alloc(0), part(0xdb, Buffer.alloc(65)), part(0xc0, frame),
    part(0xda, Buffer.alloc(6)), Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]), Buffer.alloc(o.fill ?? 0, 7), Buffer.from([0xff, 0xd9]), Buffer.from(o.after ?? '')]);
}
export const asImage = (b: Buffer) => `data:image/jpeg;base64,${b.toString('base64')}`;

/** The tests' sealing key (made up for them; never a real one). */
export const TEST_KEY = Buffer.alloc(32, 7).toString('base64');
/** A browser's subscription key in the tests (a P-256 public key, made from a made-up scalar). */
export const TEST_P256DH = (() => { const e = createECDH('prime256v1'); e.setPrivateKey(Buffer.alloc(32, 5)); return e.getPublicKey().toString('base64url'); })();
/** The tests' VAPID key (made up for them; never a real one): a P-256 scalar, base64url. */
export const TEST_VAPID = Buffer.alloc(32, 9).toString('base64url');
// Test isolation: nothing in the tests may leave the machine. Egress is off unless a test turns it on, and then
// with its own egress client and push transport (test/notices.test.ts, test/egress.test.ts).
export const standalone = (env: NodeJS.ProcessEnv = {}) => loadConfig({ KEEPSAKE_MODE: 'standalone', KEEPSAKE_DATA_DIR: '/nonexistent', KEEPSAKE_SEALING_KEY: TEST_KEY, KEEPSAKE_VAPID_KEY: TEST_VAPID, KEEPSAKE_EGRESS: 'off', ...env });
export const homerslab = (proxy = '127.0.0.1', env: NodeJS.ProcessEnv = {}) => loadConfig({
  KEEPSAKE_MODE: 'homerslab', KEEPSAKE_EDGE_IDENTITY: 'homerslab-v1', KEEPSAKE_TRUSTED_PROXY: proxy, KEEPSAKE_ORIGIN: ORIGIN, KEEPSAKE_DATA_DIR: '/nonexistent',
  KEEPSAKE_SEALING_KEY: TEST_KEY, KEEPSAKE_VAPID_KEY: TEST_VAPID, KEEPSAKE_EGRESS: 'off', ...env,
});

export interface Schema { type?: string | string[]; enum?: unknown[]; pattern?: string; required?: string[]; properties?: Record<string, Schema>; items?: Schema; $ref?: string; allOf?: Schema[]; anyOf?: Schema[]; minItems?: number }
export interface Op { operationId: string; security?: Record<string, string[]>[]; parameters?: Param[]; requestBody?: { content: Record<string, { schema: Schema }> }; responses: Record<string, { $ref?: string; content?: Record<string, { schema: Schema }> }> }
export interface Param { $ref?: string; name: string; in: string; schema: Schema }

export const spec = parse(readFileSync(new URL('../../../contracts/openapi.yaml', import.meta.url), 'utf8'));
const deref = <T>(x: T & { $ref?: string }): T => (x.$ref ? deref(x.$ref.replace(/^#\//, '').split('/').reduce<any>((o, k) => o[k], spec)) : x); // eslint-disable-line @typescript-eslint/no-explicit-any
const METHODS = ['get', 'put', 'post', 'patch', 'delete'] as const;
export const ops: { method: string; path: string; op: Op; params: Param[] }[] = [];
for (const [path, item] of Object.entries<Record<string, unknown>>(spec.paths)) {
  for (const m of METHODS) {
    const op = item[m] as Op | undefined;
    if (op) ops.push({ method: m.toUpperCase(), path, op, params: [...((item.parameters as Param[]) ?? []), ...(op.parameters ?? [])].map(deref) });
  }
}
export type SpecOp = (typeof ops)[number];

export const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats.default(ajv);
ajv.addSchema(spec, 'openapi');
export const pointer = (...parts: string[]) => 'openapi#/' + parts.map((p) => p.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');

/** A small value that satisfies the schema (required properties only). */
export function sample(s0: Schema): unknown {
  const s = deref(s0);
  if (s.allOf) return Object.assign({}, ...s.allOf.map(sample));
  if (s.anyOf) return sample(s.anyOf[0]!);
  if (s.enum) return s.enum[0];
  if (s.pattern === '^\\d{4}-\\d{2}-\\d{2}$') return '2026-12-24';
  const type = Array.isArray(s.type) ? s.type[0] : s.type;
  switch (type) {
    case 'integer': case 'number': return 0;
    case 'boolean': return false;
    case 'array': return [];
    case 'object': return Object.fromEntries((s.required ?? []).map((k) => [k, sample(s.properties?.[k] ?? {})]));
    default: return 'x';
  }
}

export const security = (o: { op: Op }) => (o.op.security ?? spec.security) as Record<string, string[]>[];
export const isPublic = (o: { op: Op }) => security(o).length === 0;

/** Path parameters naming something real in household() that the admin may act on. */
const PARAMS: Record<string, Record<string, string>> = {
  getPerson: { personId: 'p_sam' }, editPerson: { personId: 'p_robin' }, removePerson: { personId: 'p_gone' },
  setManagers: { personId: 'p_mia' }, setBirthday: { personId: 'p_alex' }, invitePerson: { personId: 'p_robin' }, cancelInvite: { personId: 'p_robin' }, setProfile: { personId: 'p_alex' }, editPersonSettings: { personId: 'p_leo' },
  setWishOrder: { personId: 'p_alex' }, setNickname: { personId: 'p_sam' },
  getPicture: { wishId: 'w_alex_tent' }, setPicture: { wishId: 'w_alex_tent' }, removePicture: { wishId: 'w_alex_tent' }, guestPicture: { wishId: 'w_sam_book' }, letOwnPhotos: { personId: 'p_leo' },
  editWish: { wishId: 'w_alex_tent' }, removeWish: { wishId: 'w_alex_old' },
  approveWish: { wishId: 'w_leo_kite' }, declineWish: { wishId: 'w_sug_for_alex' }, restoreWish: { wishId: 'w_leo_removed' },
  removePasskey: { passkeyId: 'pk2' }, endSessions: { personId: 'p_mia' }, resetPasskeys: { personId: 'p_leo' }, cancelPasskeyReset: { personId: 'p_leo' },
  claimWish: { wishId: 'w_sam_book' }, editClaim: { wishId: 'w_sam_book' }, unclaimWish: { wishId: 'w_sam_book' },
  nameOnGift: { wishId: 'w_robin_scarf' },
  startGroupGift: { wishId: 'w_mia_bike' }, editGroupGift: { wishId: 'w_mia_bike' }, endGroupGift: { wishId: 'w_mia_bike' },
  chipIn: { wishId: 'w_sam_pan' }, withdrawShare: { wishId: 'w_sam_pan' },
  readCalendar: { token: CALENDAR_TOKEN }, celebrationFile: { celebrationId: 'c_xmas' },
  getCelebration: { celebrationId: 'c_xmas' }, editCelebration: { celebrationId: 'c_xmas' }, keepDate: { celebrationId: 'c_xmas' }, removeCelebration: { celebrationId: 'c_old' },
  mergeBirthdays: { celebrationId: 'c_b2' }, dropBirthdayAsk: { celebrationId: 'c_b2', otherId: 'c_b1' }, splitBirthdays: { celebrationId: 'c_b3' }, // withM4()
  askDays: { celebrationId: 'c_b3' }, pickDay: { celebrationId: 'c_b2' }, answerDays: { celebrationId: 'c_b1', planId: 'dp_b1' }, remindDays: { celebrationId: 'c_b1', planId: 'dp_b1' }, dropDay: { celebrationId: 'c_b1', planId: 'dp_b1' },
  // withDraws(): Christmas has a draw (Alex hosts it; Alex, Sam, Robin, Mia); the cousins' exchange has none yet
  getDraw: { celebrationId: 'c_xmas' }, createDraw: { celebrationId: 'c_cousins' }, editDraw: { celebrationId: 'c_xmas' },
  removeDraw: { celebrationId: 'c_cousins' }, runDraw: { celebrationId: 'c_xmas' }, openDraw: { celebrationId: 'c_xmas' },
  // withM4(): questions to Alex (delivered), one to Robin to remove, an idea for Sam, links, a guest of Sam's
  askQuestion: { personId: 'p_sam' }, removeQuestion: { questionId: 'q_robin' }, answerQuestion: { questionId: 'q_answer' },
  declineQuestion: { questionId: 'q_decline' }, answerWithWish: { questionId: 'q_wish' },
  editAnswer: { questionId: 'q_answered' }, removeAnswer: { questionId: 'q_answered' }, // routes.contract.test.ts adds it (slice 5.6)
  addIdea: { personId: 'p_sam' }, removeIdea: { ideaId: 'i_sam' },
  // a kid's own note (slice 4.6c): routes.contract.test.ts adds one of Mia's, and has Mia make and remove them
  addKidGift: { personId: 'p_robin' }, removeKidGift: { kidGiftId: 'kg_mia' },
  revokeLink: { linkId: 'l_robin' }, reissueLink: { linkId: 'l_leo' }, keepLink: { linkId: 'l_leo' }, editLink: { linkId: 'l_leo' }, shareLink: { personId: 'p_sam' }, inviteGuest: { celebrationId: 'c_xmas' },
  releaseImportedClaim: { wishId: 'w_robin_lamp' },
  // routes.contract.test.ts adds it: Alex claimed a wish of Robin's (slice 5.4), and gives it with Sam, then not
  addCoGiver: { wishId: 'w_robin_together' }, removeCoGiver: { wishId: 'w_robin_together', personId: 'p_sam' },
  bringOffList: { personId: 'p_robin' }, // slice 5.5: Alex brings Robin something not on her list
  markArrived: { wishId: 'w_leo_parcel' }, // routes.contract.test.ts adds it: Sam posted Leo a gift (slice 5.3); Alex keeps Leo
  // circles (slice 4.1c): the one everyone is in is renamed; routes.contract.test.ts adds two more, one to remove
  editCircle: { circleId: 'family' }, removeCircle: { circleId: 'ci_spare' }, setCircleMembers: { circleId: 'ci_extra' },
  relabelOddPrice: { wishId: 'w_robin_odd' }, // routes.contract.test.ts adds it: a price saved before 3.1 that looks like rupees
  setReminder: { personId: 'p_sam' }, writeThanks: { wishId: 'w_alex_mug' },
  // the thank-you just written, with its picture (slice 5.7); Leo, whom the admins keep while no parent is set
  getThanksPicture: { wishId: 'w_alex_mug' }, setThanksPicture: { wishId: 'w_alex_mug' }, removeThanksPicture: { wishId: 'w_alex_mug' }, showList: { personId: 'p_leo' },
  undoKidDid: { noticeId: 'n_leo_edit' }, // routes.contract.test.ts adds it: a change Leo made alone (slice 4.6b)
  // kept people (slice 4.5): routes.contract.test.ts adds two kept people, each with an account asked about them
  joinPeople: { personId: 'p_kept_one' }, notSamePerson: { personId: 'p_kept_two', accountId: 'p_new_two' },
  guestClaim: { wishId: 'w_sam_book' }, guestEditClaim: { wishId: 'w_sam_book' }, guestUnclaim: { wishId: 'w_sam_book' },
};

/** Bodies that name something real where a bare sample would be refused. */
const BODIES: Record<string, unknown> = {
  makeCalendarLink: { celebrations: true, birthdays: true, giftDays: false }, changeCalendarLink: { celebrations: true, birthdays: false, giftDays: true },
  addPerson: { name: 'Jordan', role: 'adult' },
  addChild: { name: 'Nora', birthday: '2021-06-04', guardian: true, managerIds: ['p_sam'] },
  addKept: { name: 'Elin', birthday: '1948-05-03', keeperIds: ['p_sam'] }, joinPeople: { accountId: 'p_new_one' },
  editHousehold: { currency: 'CHF' }, relabelOddPrice: { currency: 'INR' },
  editLink: { language: 'fr', currency: 'EUR' }, editGuestReading: { language: 'fr', currency: 'EUR' },
  setManagers: { managerIds: ['p_sam'] },
  setBirthday: { birthday: '2018-05-09' },
  addWish: { personId: 'p_alex', name: 'A rain jacket', celebrationId: 'c_xmas' },
  editWish: { note: 'Size M' },
  setPicture: { image: asImage(jpeg()) }, letOwnPhotos: { allowed: true },
  setWishOrder: { wishIds: ['w_alex_old', 'w_alex_tent'] }, // not the received mug: gone from Alex's list (Gate surprise L2)
  addCelebration: { name: 'Summer party', date: '2027-07-01', poster: 'gold', recurrence: 'none', people: ['p_alex'] },
  editCelebration: { place: 'The garden' },
  mergeBirthdays: { with: 'c_b1' },
  askDays: { options: [{ date: '2026-12-05', from: '15:00', to: '18:00' }, { date: '2026-12-06', from: null, to: null }], hidden: true, replaces: null }, pickDay: { date: '2026-12-06', from: '18:00', to: '22:00' }, answerDays: { answers: [{ option: 'do_b1', answer: 'yes' }] },
  setProfile: { likes: ['Hiking'] },
  editMySettings: { language: 'fr', timeZone: 'Asia/Tokyo', timeZoneAuto: false, currency: 'JPY', nightPush: true }, editPersonSettings: { language: 'ml', kidNotices: false },
  claimWish: { quantity: 1 },
  addCoGiver: { personId: 'p_sam' },
  bringOffList: { text: 'A wool scarf', celebrationId: null },
  editClaim: { state: 'bought', giveOn: null },
  nameOnGift: { named: true },
  startGroupGift: { targetMinor: 12000 },
  editGroupGift: { targetMinor: 15000 },
  chipIn: { amountMinor: 2500 },
  createDraw: { people: ['p_alex', 'p_sam', 'p_robin'], budgetMinor: null },
  editDraw: { drawTogetherAt: null },
  askQuestion: { text: 'Leather or wool?' },
  answerQuestion: { text: 'Wool, please' },
  editAnswer: { text: 'Dark green' },
  answerWithWish: { name: 'A reading lamp', celebrationId: null },
  addIdea: { text: 'Warm gloves' },
  addKidGift: { text: 'A drawing of the lake' },
  shareLink: { label: 'Godmother' },
  inviteGuest: { name: 'Cousin Ada' },
  importDryRun: { csv: 'Person,Item,Occasion\nAlex,A kite,Christmas\n' },
  importSheet: { csv: 'Person,Item,Occasion\nAlex,A kite,Christmas\n' },
  startGuest: { token: GUEST_TOKEN }, askForLink: { token: GUEST_TOKEN }, keepLink: { lasts: '24h', opens: 5 },
  setGuestName: { name: 'Ada' },
  guestClaim: { quantity: 1 },
  guestEditClaim: { giveOn: null },
  guestAsk: { text: 'Which colour?' },
  subscribePush: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', keys: { p256dh: TEST_P256DH, auth: Buffer.alloc(16, 3).toString('base64url') } },
  unsubscribePush: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-device' },
  setReminder: { days: 7 },
  writeThanks: { text: 'Thank you, the mug is lovely', image: asImage(jpeg()) }, setThanksPicture: { image: asImage(jpeg({ w: 300 })) },
  previewLink: { url: 'https://shop.example/a-kite' },
  addCircle: { name: 'Cousins', kind: 'kin' }, editCircle: { name: 'Everyone', autoJoin: true },
  setCircleMembers: { members: [{ personId: 'p_sam', steward: true }, { personId: 'p_robin', steward: false }] },
};

export function request(o: SpecOp) {
  let url = '/api' + o.path;
  for (const p of o.params) {
    if (p.in !== 'path') continue;
    url = url.replace(`{${p.name}}`, encodeURIComponent(PARAMS[o.op.operationId]?.[p.name] ?? 'x'));
  }
  const content = o.op.requestBody?.content ?? {};
  let payload: string | undefined;
  const headers: Record<string, string> = { origin: ORIGIN };
  if (content['application/json']) {
    payload = JSON.stringify(BODIES[o.op.operationId] ?? sample(content['application/json'].schema));
    headers['content-type'] = 'application/json';
  }
  return { method: o.method as 'GET', url, payload, headers };
}

/** The body validates against what the spec declares for this operation and status. */
export function expectValid(o: SpecOp, status: number, body: unknown) {
  const r = o.op.responses[String(status)];
  expect(r, `${o.op.operationId} declares ${status}`).toBeDefined();
  let ptr: string | null = null;
  if (r!.$ref) {
    const name = r!.$ref.split('/').pop()!;
    if (spec.components.responses[name].content?.['application/json']) ptr = pointer('components', 'responses', name, 'content', 'application/json', 'schema');
  } else if (r!.content?.['application/json']) {
    ptr = pointer('paths', o.path, o.method.toLowerCase(), 'responses', String(status), 'content', 'application/json', 'schema');
  }
  if (!ptr) return;
  const validate = ajv.getSchema(ptr)!;
  expect(validate(body), `${o.op.operationId} ${status}: ${JSON.stringify(validate.errors)}`).toBe(true);
}

const NOW = '2026-11-01T10:00:00.000Z';

/**
 * The tests insert people directly, not through `addPerson`: on this connection only (a temporary trigger, never in the
 * database's schema), each joins the circles that take new people as they arrive, as `joinAutoCircles` has them join
 * (ADR 0018). In a new database that is the one circle holding everyone, so circles hide nobody until a test shapes them.
 */
export function joinsCircles(db: Db): Db {
  db.$client.exec(`CREATE TEMP TRIGGER joins_circles AFTER INSERT ON main.person BEGIN
    INSERT OR IGNORE INTO circle_member (circle_id, person_id, steward) SELECT id, NEW.id, 0 FROM circle WHERE auto_join = 1;
  END`);
  return db;
}

/** The tests' first moment (test/clock.mjs): every test process starts its clock there. */
export const TEST_START = '2026-11-26T10:00:00.000Z';
/**
 * Migration 0021 stamps `prices_own_from` with SQLite's clock, the real one, while the tests run on their own day
 * (test/clock.mjs): every wish a test writes would count as written before it, and could land on "Prices that look like
 * another currency" (3.1 review). The tests' release is their first moment instead: what they write comes after it,
 * what the sample household holds (written on 1 November) before.
 */
export function pricesOwnFromTestStart(db: Db): Db {
  db.update(t.setting).set({ value: TEST_START }).where(eq(t.setting.key, 'prices_own_from')).run();
  return db;
}

/**
 * Alex (admin, two passkeys), Sam and Robin (adults), Mia (kid; Sam manages her), Leo (kid; nobody set, so the admins),
 * Pat (to be removed). Celebrations: Christmas (yearly; everyone), Mia's birthday (yearly; Mia), an old one-off.
 * Wishes in every state; Robin's scarf given by Alex last Christmas (over), Sam's pan a group gift Alex started.
 * Each joins the circle holding everyone (`joinsCircles`), unless `joinsCircles: false`: then they are in no circle.
 * All invented.
 */
export function household(o: { joinsCircles?: boolean } = {}): Db {
  const db = pricesOwnFromTestStart(o.joinsCircles === false ? openDb(':memory:') : joinsCircles(openDb(':memory:')));
  db.insert(t.person).values([
    { id: 'p_alex', externalId: 'hl-alex', name: 'Alex', role: 'admin', createdAt: NOW, adminSince: NOW },
    { id: 'p_sam', externalId: 'hl-sam', name: 'Sam', role: 'adult', createdAt: NOW },
    { id: 'p_robin', externalId: 'hl-robin', name: 'Robin', role: 'adult', createdAt: NOW },
    { id: 'p_mia', externalId: 'hl-mia', name: 'Mia', role: 'kid', createdAt: NOW },
    { id: 'p_leo', externalId: 'hl-leo', name: 'Leo', role: 'kid', createdAt: NOW },
    { id: 'p_gone', name: 'Pat', role: 'adult', createdAt: NOW },
  ]).run();
  db.insert(t.manager).values({ kidId: 'p_mia', managerId: 'p_sam' }).run();
  for (const [id, label] of [['pk1', 'Laptop'], ['pk2', 'Phone']] as const) db.insert(t.passkey).values({ id, personId: 'p_alex', publicKey: Buffer.from([1]), label, createdAt: NOW }).run();
  db.insert(t.celebration).values([
    { id: 'c_xmas', name: 'Christmas', date: '2024-12-24', poster: 'pine', recurrence: 'yearly', hostId: 'p_alex', createdAt: NOW },
    { id: 'c_mia', name: 'Mia\'s birthday', date: '2019-03-14', poster: 'berry', recurrence: 'yearly', hostId: 'p_sam', createdAt: NOW },
    { id: 'c_old', name: 'Old exchange', date: '2020-01-01', poster: 'night', recurrence: 'none', hostId: 'p_alex', createdAt: NOW },
  ]).run();
  for (const p of ['p_alex', 'p_sam', 'p_robin', 'p_mia', 'p_leo']) db.insert(t.celebrationPerson).values({ celebrationId: 'c_xmas', personId: p }).run();
  db.insert(t.celebrationPerson).values([{ celebrationId: 'c_mia', personId: 'p_mia' }, { celebrationId: 'c_old', personId: 'p_alex' }]).run();
  const w = (id: string, personId: string, name: string, state: 'listed' | 'awaiting_parent' | 'suggested', o: Partial<typeof t.wish.$inferInsert> = {}) =>
    ({ id, personId, name, state, position: 0, addedBy: personId, createdAt: NOW, updatedAt: NOW, celebrationId: null, wasSuggestion: state === 'suggested' ? 1 : 0, ...o });
  db.insert(t.wish).values([
    w('w_alex_tent', 'p_alex', 'A two-person tent', 'listed', { celebrationId: 'c_xmas', mostWanted: 1 }),
    w('w_alex_old', 'p_alex', 'Hiking socks', 'listed', { position: 1 }),
    w('w_sam_book', 'p_sam', 'A cookbook', 'listed', { celebrationId: 'c_xmas' }),
    w('w_mia_bike', 'p_mia', 'A red bike', 'listed', { celebrationId: 'c_mia' }),
    w('w_mia_slime', 'p_mia', 'Glitter slime kit', 'awaiting_parent', { celebrationId: 'c_xmas', position: 1 }),
    w('w_leo_kite', 'p_leo', 'A dragon kite', 'awaiting_parent'),
    w('w_sug_for_alex', 'p_alex', 'A bread course', 'suggested', { addedBy: 'p_robin', position: 2 }),
    w('w_sug_for_mia', 'p_mia', 'A paint set', 'suggested', { addedBy: 'p_robin', position: 2 }),
    w('w_robin_scarf', 'p_robin', 'A wool scarf', 'listed'),
    w('w_sam_pan', 'p_sam', 'A cast-iron pan', 'listed', { position: 1 }),
  ]).run();
  db.insert(t.claim).values({ id: 'cl_scarf', wishId: 'w_robin_scarf', giverId: 'p_alex', quantity: 1, state: 'given', givenOn: '2025-12-24', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(t.groupGift).values({ wishId: 'w_sam_pan', organizerId: 'p_alex', targetMinor: 8000, currency: 'CHF', state: 'open', createdAt: NOW, updatedAt: NOW }).run();
  return db;
}

/** The household's day `n` days from today (UTC, the tests' household time zone). */
export const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/**
 * household() plus draws: Christmas has one (hosted by Alex; Alex, Sam, Robin and, kids drawing too, Mia; not drawn yet), and a cousins'
 * exchange in ten days (Alex hosts; Alex, Sam, Robin) has none.
 */
export function withDraws(db: Db): Db {
  db.insert(t.celebration).values({ id: 'c_cousins', name: 'Cousins\' exchange', date: inDays(10), poster: 'gold', recurrence: 'none', hostId: 'p_alex', createdAt: NOW }).run();
  for (const p of ['p_alex', 'p_sam', 'p_robin']) db.insert(t.celebrationPerson).values({ celebrationId: 'c_cousins', personId: p }).run();
  const year = Number(nextDate({ date: '2024-12-24', recurrence: 'yearly' }, inDays(0)).slice(0, 4));
  db.insert(t.draw).values({ id: 'd_xmas', celebrationId: 'c_xmas', year, rulesVersion: 1, kidsDraw: 1, createdBy: 'p_alex', createdAt: NOW, updatedAt: NOW }).run();
  for (const p of ['alex', 'sam', 'robin', 'mia']) db.insert(t.drawParticipant).values({ id: `dp_${p}`, drawId: 'd_xmas', kind: 'person', personId: `p_${p}`, createdAt: NOW }).run();
  return db;
}

const PAST = '2026-01-01T07:00:00.000Z';
/**
 * M4's things for the contract tests: questions to Alex (delivered: to answer, decline, answer with a wish), one to
 * Robin (Alex removes it as an admin), an idea for Sam, a share link to Robin by Sam (Alex revokes it as an admin), Alex's
 * share link to Sam for a guest who gave the name Ada (GUEST_TOKEN), one to Leo (for a new address), and a wish of Robin's with an imported reservation.
 */
export function withM4(db: Db): Db {
  const q = (id: string, personId: string) => ({ id, personId, askerId: 'p_sam', text: 'Which size?', askedAt: PAST, deliverAt: PAST, state: 'open' as const });
  db.insert(t.question).values([q('q_answer', 'p_alex'), q('q_decline', 'p_alex'), q('q_wish', 'p_alex'), { ...q('q_robin', 'p_robin'), askerId: 'p_mia' }]).run();
  db.insert(t.idea).values({ id: 'i_sam', personId: 'p_sam', authorId: 'p_alex', text: 'A pasta machine', createdAt: NOW }).run();
  const link = (id: string, personId: string, by: string, token: string, guestName: string | null = null) =>
    ({ id, kind: 'share' as const, personId, label: 'Friends', guestName, tokenHash: hashToken(token), createdBy: by, approvedAt: NOW, createdAt: NOW });
  db.insert(t.guestLink).values([link('l_robin', 'p_robin', 'p_sam', 'a'.repeat(43)), link('l_sam', 'p_sam', 'p_alex', GUEST_TOKEN, 'Ada'), link('l_leo', 'p_leo', 'p_alex', 'b'.repeat(43))]).run();
  db.insert(t.wish).values({ id: 'w_robin_lamp', personId: 'p_robin', name: 'A reading lamp', state: 'listed', position: 5, addedBy: 'p_robin', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(t.claim).values({ id: 'cl_lamp', wishId: 'w_robin_lamp', giverId: null, imported: 1, quantity: 1, state: 'claimed', createdAt: NOW, updatedAt: NOW }).run();
  // Birthdays on the same day: Robin's and Leo's apart (Alex answers for Leo), Sam's and Mia's one.
  const b = (id: string, of: string, date: string, mergedInto: string | null = null) => ({ id, name: `${of}’s birthday`, date, poster: 'berry' as const, recurrence: 'yearly' as const, hostId: 'p_alex', createdAt: NOW, birthdayOf: of, birthYear: 1985, mergedInto });
  db.insert(t.celebration).values([b('c_b1', 'p_robin', '2025-12-01'), b('c_b2', 'p_leo', '2025-12-01'), b('c_b3', 'p_sam', '2025-12-02'), b('c_b4', 'p_mia', '2025-12-02', 'c_b3')]).run();
  db.insert(t.celebrationPerson).values([['c_b1', 'p_robin'], ['c_b2', 'p_leo'], ['c_b3', 'p_sam'], ['c_b3', 'p_mia']].map(([celebrationId, personId]) => ({ celebrationId: celebrationId!, personId: personId! }))).run();
  // Robin's is asked about, by Alex, without Robin.
  db.insert(t.dayPlan).values({ id: 'dp_b1', celebrationId: 'c_b1', forDate: '2026-12-01', was: '2026-12-01', hidden: 1, open: 1, askedBy: 'p_alex', createdAt: NOW }).run();
  db.insert(t.dayOption).values({ id: 'do_b1', planId: 'dp_b1', date: '2026-12-05' }).run();
  db.insert(t.calendarFeed).values([['p_sam', CALENDAR_TOKEN], ['p_alex', 'c'.repeat(43)]].map(([personId, token]) => ({ personId: personId!, tokenHash: hashToken(token!), celebrations: 1, birthdays: 1, giftDays: 0, createdAt: NOW }))).run();
  for (const wishId of ['w_alex_tent', 'w_sam_book']) {
    db.insert(t.wishPicture).values({ wishId, jpeg: jpeg() }).run();
    db.update(t.wish).set({ pictureId: `pic_${wishId}` }).where(eq(t.wish.id, wishId)).run();
  }
  // M5: a mug Sam gave Alex last Christmas (received: Alex writes its thank-you).
  db.insert(t.wish).values({ id: 'w_alex_mug', personId: 'p_alex', name: 'A blue mug', state: 'listed', position: 6, addedBy: 'p_alex', createdAt: NOW, updatedAt: NOW }).run();
  db.insert(t.claim).values({ id: 'cl_mug', wishId: 'w_alex_mug', giverId: 'p_sam', quantity: 1, state: 'given', givenOn: '2025-12-24', createdAt: NOW, updatedAt: NOW }).run();
  return db;
}

export function sessionCookie(db: Db, personId: string): string {
  return `__Host-keepsake_session=${createSession(db, personId).token}`;
}

/** The X-HomersLab-* headers the edge would send for someone of household(). */
export const hl = (id: string, name: string, role: string) => ({ 'x-homerslab-person': id, 'x-homerslab-name': name, 'x-homerslab-role': role });

/**
 * A stand-in authenticator: a "response" is { id, challenge } and verifies when the challenge is the one issued.
 * The real verification is @simplewebauthn's.
 */
export function fakeWebAuthn(): WebAuthn {
  const challenge = () => randomBytes(16).toString('base64url');
  return {
    async registrationOptions({ userId, userName }) {
      const c = challenge();
      return { challenge: c, options: { challenge: c, rp: { name: 'Keepsake', id: 'localhost' }, user: { id: userId, name: userName, displayName: userName }, pubKeyCredParams: [{ alg: -7, type: 'public-key' }] } };
    },
    async verifyRegistration({ response, challenge: c }) {
      const r = response as { id?: string; challenge?: string } | undefined;
      return r?.challenge === c && r.id ? { id: r.id, publicKey: new Uint8Array([9]), counter: 0, transports: ['internal'], backedUp: true } : null;
    },
    async authenticationOptions() { const c = challenge(); return { challenge: c, options: { challenge: c, rpId: 'localhost', userVerification: 'required' } }; },
    credentialId(response) { const id = (response as { id?: unknown } | undefined)?.id; return typeof id === 'string' ? id : null; },
    async verifyAuthentication({ response, challenge: c, credential }) {
      const r = response as { id?: string; challenge?: string } | undefined;
      return r?.challenge === c && r.id === credential.id ? { newCounter: credential.counter + 1 } : null;
    },
  };
}
