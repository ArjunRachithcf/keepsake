// Settings from the environment (contracts/homerslab-app.yaml, docker-compose.yml). Secrets are read here and
// nowhere else, and never logged. Security settings live here only, never in an editable database row (spec §10).
import { existsSync, realpathSync, statSync } from 'node:fs';
import { isIP } from 'node:net';
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { isHolidayCountry } from '@keepsake/contracts';

export type Mode = 'homerslab' | 'standalone';

export interface Config {
  mode: Mode;
  dataDir: string;
  /**
   * KEEPSAKE_KEYS_DIR (default ./keys): standalone's key files and its one-time admin links (setup, `keepsake recover`),
   * kept out of the data folder and so out of its backups (Gate routes L2).
   */
  keysDir: string;
  dbFile: string;
  host: string;
  port: number;
  /** The household's time zone (IANA): what "today" is for celebrations. */
  timezone: string;
  webDir: string | null;
  /** homerslab: the only address whose X-HomersLab-* headers are trusted (compared with the socket's address). */
  trustedProxy: string | null;
  /**
   * The proxy in front of Keepsake (homerslab: the edge; standalone: optional, e.g. an https reverse proxy), whose
   * X-Forwarded-For is used for one thing only: the sign-in rate limit's key, so clients behind it are counted apart.
   * Never for identity in standalone mode.
   */
  rateLimitProxy: string | null;
  /** The address people open (scheme, host, port): WebAuthn's origin, and the Origin every change must carry. */
  origin: string;
  rpId: string;
  /**
   * Where the key that seals the draws comes from (ADR 0004; never the database): KEEPSAKE_SEALING_KEY (base64, 32
   * bytes) or KEEPSAKE_SEALING_KEY_FILE; standalone falls back to a file it makes once in KEEPSAKE_KEYS_DIR (default
   * ./keys; /keys in the image), its own folder, never the data folder a backup copies. null: no key, so no draw is
   * made or opened (homerslab mode without the secret). The value never reaches a log (`toJSON` hides it).
   */
  sealingKey: SealingKeySource | null;
  /**
   * A previous key (KEEPSAKE_SEALING_KEY_PREVIOUS or _PREVIOUS_FILE), only to open rows it sealed: after a rotation, a
   * new draw seals with the new key and `keepsake rotate-key` reseals the old rows.
   */
  sealingKeyPrevious: SealingKeySource | null;
  /**
   * Web Push's VAPID key (ADR 0010; never the database, kept as the sealing key is): KEEPSAKE_VAPID_KEY (base64url, the
   * 32-byte P-256 private scalar) or KEEPSAKE_VAPID_KEY_FILE; standalone makes KEEPSAKE_KEYS_DIR/vapid.key once. null:
   * no push (homerslab mode without the secret). Hidden from logs like the sealing key.
   */
  vapidKey: SealingKeySource | null;
  /**
   * Who runs this Keepsake, for the push services (VAPID `sub`): KEEPSAKE_VAPID_SUBJECT (mailto: or https:), else a
   * neutral `mailto:` that names no household (PR #12 review, L2): the origin would go to every push service with every push.
   */
  vapidSubject: string;
  /** false: nothing leaves Keepsake (KEEPSAKE_EGRESS=off): no push, no page read from a shop link (ADR 0011). */
  egress: boolean;
  /**
   * The shops whose pages "Add from a link" may read (ADR 0011), https only: `[ANY_SHOP]` (KEEPSAKE_SHOP_HOSTS=*, and
   * standalone's default), any public shop; exact host names (comma separated), only those; empty (`off`, and
   * homerslab's default, whose edge lists each host), the feature is off and no shop page is ever fetched.
   */
  shopHosts: readonly string[];
  /**
   * Exchange rates (ADR 0016, slice 3.2): KEEPSAKE_RATES (on by default, off with it or with KEEPSAKE_EGRESS=off),
   * once a day all of the European Central Bank's reference rates against EUR from `ratesHost`, so prices in another
   * currency can show "about" an amount in the reader's. false: nothing is asked and no rate is used.
   */
  rates: boolean;
  /**
   * KEEPSAKE_RATES_HOST: where the rates are asked for (a host name, https on 443, a public address like every egress
   * host), a copy of the Frankfurter service someone runs; default `DEFAULT_RATES_HOST`. The path is the service's own.
   */
  ratesHost: string;
  /**
   * The country the server is in (KEEPSAKE_COUNTRY, an ISO 3166-1 alpha-2 code such as JP; HomersLab gives its
   * HOME_COUNTRY), whose public holiday calendar gives festivals' dates first (slice 6.2c, ADR 0019); null: none, only
   * the countries the admins add. One Google has no calendar for refuses to start.
   */
  country: string | null;
  /**
   * Public holiday calendars (KEEPSAKE_HOLIDAYS, slice 6.2c): on by default, off with it or with KEEPSAKE_EGRESS=off.
   * On: about once a month, each listed country's calendar from Google (`HOLIDAY_HOST`). false: nothing is asked and
   * no calendar's date is used (the rules, the table and the host give them).
   */
  holidays: boolean;
  /**
   * Whether people outside the household may use a guest link (ADR 0009), and calendars a calendar link (ADR 0012).
   * Standalone: always. homerslab: once the edge promises it lets exactly those paths through
   * (contracts/edge-paths-v1.md: KEEPSAKE_EDGE_GUESTS, KEEPSAKE_EDGE_CALENDARS); until then none is made or opened.
   */
  guestLinks: boolean;
  calendarLinks: boolean;
  /**
   * homerslab only: where "Sign out" goes (KEEPSAKE_SIGN_OUT_URL), and where an admin invites someone
   * (KEEPSAKE_INVITE_URL). The edge signs people in, so these are its addresses: a path on this origin ("/…", not
   * "//…") or an absolute https:// address (`edgeUrl`). null: not shown.
   */
  signOutUrl: string | null;
  inviteUrl: string | null;
  /**
   * homerslab only: where the public welcome's "Sign in" goes (KEEPSAKE_SIGN_IN_URL), the edge's start of sign-in
   * (ADR 0014). Checked like the two above; it is the one address a signed-out visitor is shown. null: no button.
   */
  signInUrl: string | null;
  /**
   * homerslab only: where the public welcome's "New in the family?" door goes (KEEPSAKE_JOIN_URL), the edge's own way
   * to ask to join (ADR 0020). Checked like the three above; the same for every visitor. null: the door says to ask for
   * an invitation, with no button.
   */
  joinUrl: string | null;
  /**
   * homerslab only: the name people read for what signs them in (KEEPSAKE_EDGE_NAME), e.g. the household's own brand;
   * default "Homeward" (Homeward ADR 0022). Words only, never a machine name: the headers, the contract and the mode
   * keep HomersLab's. Checked strictly (`edgeNameOf`); in standalone it is the default and unused.
   */
  edgeName: string;
}

/** KEEPSAKE_SHOP_HOSTS=*: any public shop (standalone's default; homerslab's only when whoever runs it says so). */
export const ANY_SHOP = '*';

export type SealingKeySource = { value: string } | { file: string; create: boolean };

/**
 * What HomersLab's edge must promise before Keepsake trusts its identity headers (HomersLab #236): it deletes every
 * X-HomersLab-* header a client sends and sets X-HomersLab-Person, -Name and -Role itself. HomersLab sets
 * KEEPSAKE_EDGE_IDENTITY to this value once its edge does that; until then homerslab mode does not start.
 */
export const EDGE_IDENTITY = 'homerslab-v1';

/** What the edge must promise before guests and calendars reach Keepsake under homerslab (contracts/edge-paths-v1.md). */
export const EDGE_GUESTS = 'homerslab-guests-v1';
export const EDGE_CALENDARS = 'homerslab-calendars-v1';
/** Standalone: on. homerslab: only the exact promise; unset or empty is off, anything else refuses to start. */
function edgePromise(env: NodeJS.ProcessEnv, mode: Mode, key: 'KEEPSAKE_EDGE_GUESTS' | 'KEEPSAKE_EDGE_CALENDARS', promise: string): boolean {
  const v = env[key];
  if (!v) return mode === 'standalone';
  if (mode !== 'homerslab') throw new Error(`${key} is for homerslab mode only (standalone has no edge to promise it)`);
  if (v !== promise) throw new Error(`${key} must be ${promise} or unset, not ${JSON.stringify(v)}`);
  return true;
}

/** The VAPID subject when none is set: a reserved domain (RFC 2606), so it names no household (ADR 0010). */
export const DEFAULT_VAPID_SUBJECT = 'mailto:keepsake@example.org';

/** The public Frankfurter service (ADR 0016), checked live on 2026-12-28: `/v2/rates` there, v1 deprecated. */
export const DEFAULT_RATES_HOST = 'api.frankfurter.dev';

/** What signs people in under HomersLab, when KEEPSAKE_EDGE_NAME names nothing else (Homeward ADR 0022). */
export const DEFAULT_EDGE_NAME = 'Homeward';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const mode = env.KEEPSAKE_MODE ?? 'standalone';
  if (mode !== 'homerslab' && mode !== 'standalone') throw new Error(`KEEPSAKE_MODE must be homerslab or standalone, not ${mode}`);
  const port = Number(env.KEEPSAKE_PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`KEEPSAKE_PORT must be a port number, not ${env.KEEPSAKE_PORT}`);
  // Under HomersLab the address and the edge are HomersLab's to give; a guess would make every Origin check wrong, and
  // trusting headers from an edge that does not strip them would let anyone be anyone.
  if (mode === 'homerslab' && !env.KEEPSAKE_ORIGIN) throw new Error('KEEPSAKE_ORIGIN must be set in homerslab mode');
  if (mode === 'homerslab' && env.KEEPSAKE_EDGE_IDENTITY !== EDGE_IDENTITY) {
    throw new Error(`homerslab mode needs an edge that strips and sets the X-HomersLab-* headers (HomersLab #236): KEEPSAKE_EDGE_IDENTITY=${EDGE_IDENTITY}`);
  }
  if (mode === 'homerslab' && !env.KEEPSAKE_TRUSTED_PROXY) throw new Error('KEEPSAKE_TRUSTED_PROXY must be set in homerslab mode');
  const proxy = env.KEEPSAKE_TRUSTED_PROXY ? canonicalIp(env.KEEPSAKE_TRUSTED_PROXY) : null;
  if (env.KEEPSAKE_TRUSTED_PROXY && !proxy) {
    throw new Error(`KEEPSAKE_TRUSTED_PROXY must be one IP address (no host name, range or port), not ${env.KEEPSAKE_TRUSTED_PROXY}`);
  }
  const timezone = env.KEEPSAKE_TZ ?? 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new Error(`KEEPSAKE_TZ must be an IANA time zone, not ${timezone}`); }
  const dataDir = resolve(env.KEEPSAKE_DATA_DIR ?? './data');
  const origin = parseOrigin(env.KEEPSAKE_ORIGIN ?? `http://localhost:${port}`);
  const sealingKey = keySource(env, mode, dataDir);
  const sealingKeyPrevious = previousKeySource(env, dataDir);
  const vapidKey = keySource(env, mode, dataDir, VAPID);
  const egress = (env.KEEPSAKE_EGRESS ?? 'on') !== 'off';
  if (env.KEEPSAKE_EGRESS && env.KEEPSAKE_EGRESS !== 'on' && env.KEEPSAKE_EGRESS !== 'off') throw new Error(`KEEPSAKE_EGRESS must be on or off, not ${env.KEEPSAKE_EGRESS}`);
  // Only a subject someone set is checked: the default is fixed and fits every origin (http on loopback included).
  const vapidSubject = env.KEEPSAKE_VAPID_SUBJECT ?? DEFAULT_VAPID_SUBJECT;
  if (env.KEEPSAKE_VAPID_SUBJECT !== undefined && !/^(?:mailto:[^\s@/]+@[^\s@/]+\.[^\s@/]+|https:\/\/[^\s/]+(?:\/\S*)?)$/.test(vapidSubject)) {
    throw new Error(`KEEPSAKE_VAPID_SUBJECT must be mailto:… or https://…, not ${vapidSubject}`);
  }
  if (env.KEEPSAKE_RATES && env.KEEPSAKE_RATES !== 'on' && env.KEEPSAKE_RATES !== 'off') throw new Error(`KEEPSAKE_RATES must be on or off, not ${env.KEEPSAKE_RATES}`);
  // Rates follow egress: KEEPSAKE_EGRESS=off sends nothing, whatever KEEPSAKE_RATES says.
  const rates = egress && env.KEEPSAKE_RATES !== 'off';
  const ratesHost = ratesHostOf(env.KEEPSAKE_RATES_HOST);
  if (env.KEEPSAKE_HOLIDAYS && env.KEEPSAKE_HOLIDAYS !== 'on' && env.KEEPSAKE_HOLIDAYS !== 'off') throw new Error(`KEEPSAKE_HOLIDAYS must be on or off, not ${env.KEEPSAKE_HOLIDAYS}`);
  // Calendars follow egress, as rates do: KEEPSAKE_EGRESS=off sends nothing.
  const holidays = egress && env.KEEPSAKE_HOLIDAYS !== 'off';
  const country = countryOf(env.KEEPSAKE_COUNTRY);
  const signOutUrl = edgeUrl(env, mode, 'KEEPSAKE_SIGN_OUT_URL');
  const inviteUrl = edgeUrl(env, mode, 'KEEPSAKE_INVITE_URL');
  const signInUrl = edgeUrl(env, mode, 'KEEPSAKE_SIGN_IN_URL');
  const joinUrl = edgeUrl(env, mode, 'KEEPSAKE_JOIN_URL');
  const edgeName = edgeNameOf(env.KEEPSAKE_EDGE_NAME, mode);
  return {
    mode,
    dataDir,
    keysDir: resolve(env.KEEPSAKE_KEYS_DIR ?? './keys'),
    dbFile: env.KEEPSAKE_DB_FILE ?? join(dataDir, 'keepsake.sqlite'),
    // Standalone binds to localhost unless told otherwise (docs/security.md); the container sets KEEPSAKE_HOST=0.0.0.0
    // and compose publishes the port on 127.0.0.1 only.
    host: env.KEEPSAKE_HOST ?? '127.0.0.1',
    port,
    timezone,
    webDir: env.KEEPSAKE_WEB_DIR ?? null,
    trustedProxy: mode === 'homerslab' ? proxy : null,
    rateLimitProxy: proxy,
    origin: origin.origin,
    rpId: origin.hostname,
    sealingKey,
    sealingKeyPrevious,
    vapidKey,
    vapidSubject,
    egress,
    shopHosts: Object.freeze(shopHostsOf(env.KEEPSAKE_SHOP_HOSTS, mode)),
    rates,
    ratesHost,
    country,
    holidays,
    guestLinks: edgePromise(env, mode, 'KEEPSAKE_EDGE_GUESTS', EDGE_GUESTS),
    calendarLinks: edgePromise(env, mode, 'KEEPSAKE_EDGE_CALENDARS', EDGE_CALENDARS),
    signOutUrl,
    inviteUrl,
    signInUrl,
    joinUrl,
    edgeName,
  };
}

/**
 * KEEPSAKE_EDGE_NAME (homerslab only, like the edge's addresses): trimmed, 1 to 40 letters, digits, spaces and . - '
 * only, at least one of them a letter or digit, so it reads as a name wherever the app shows it and carries no markup
 * or control characters. Unset or empty: "Homeward".
 */
function edgeNameOf(v: string | undefined, mode: Mode): string {
  const name = (v ?? '').trim().normalize('NFC');
  if (name === '') return DEFAULT_EDGE_NAME;
  if (mode !== 'homerslab') throw new Error('KEEPSAKE_EDGE_NAME is for homerslab mode only (standalone signs people in itself)');
  if (!/^[\p{L}\p{N} .'-]{1,40}$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
    throw new Error(`KEEPSAKE_EDGE_NAME must be 1 to 40 letters, digits, spaces and . - ' (a name people read), not ${JSON.stringify(v)}`);
  }
  return name;
}

/**
 * One of the edge's addresses (homerslab only; standalone signs people in itself, so one set there is refused): a path
 * on this origin, "/" then no second "/" or "\" (a browser reads "//host" and "/\host" as another site), or an
 * absolute https:// address without credentials. Never a control character, a space or a backslash anywhere, never
 * another scheme (javascript:, data:, http:). Unset or empty: null.
 */
function edgeUrl(env: NodeJS.ProcessEnv, mode: Mode, key: 'KEEPSAKE_SIGN_OUT_URL' | 'KEEPSAKE_INVITE_URL' | 'KEEPSAKE_SIGN_IN_URL' | 'KEEPSAKE_JOIN_URL'): string | null {
  const v = env[key];
  if (v === undefined || v === '') return null;
  if (mode !== 'homerslab') throw new Error(`${key} is for homerslab mode only (standalone signs people in itself)`);
  const refuse = () => new Error(`${key} must be a path on this origin (/…) or an https:// address, not ${JSON.stringify(v)}`);
  // eslint-disable-next-line no-control-regex
  if (v.length > 2000 || /[\u0000-\u0020\u007f-\u00a0\u2028\u2029\\]/.test(v)) throw refuse();
  if (v.startsWith('/')) {
    if (v.startsWith('//')) throw refuse();
    const base = 'https://keepsake.invalid';
    let u: URL;
    try { u = new URL(v, base); } catch { throw refuse(); }
    if (u.origin !== base) throw refuse();
    return v;
  }
  // "https://", then a host written out (no credentials: no "@" before the path), as a browser and a person read it alike.
  if (!/^https:\/\/[^/?#@]+(?:[/?#]|$)/.test(v)) throw refuse();
  let u: URL;
  try { u = new URL(v); } catch { throw refuse(); }
  if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) throw refuse();
  return u.href;
}

/** A host name as a shop's address names it: lower case letters, digits, dots and hyphens, two labels at least; no IP, no port. */
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
function shopHostsOf(v: string | undefined, mode: Mode): string[] {
  // Unset or empty (compose passes an empty one): the mode's default.
  const set = v?.trim().toLowerCase() || (mode === 'standalone' ? ANY_SHOP : 'off');
  if (set === 'off') return [];
  if (set === ANY_SHOP) return [ANY_SHOP];
  const hosts = set.split(',').map((h) => h.trim()).filter(Boolean);
  for (const h of hosts) if (!HOST.test(h) || isIP(h)) throw new Error(`KEEPSAKE_SHOP_HOSTS: host names only (no scheme, port, path or IP address), not ${h}`);
  if (hosts.length > 100) throw new Error('KEEPSAKE_SHOP_HOSTS: at most 100 shops');
  return [...new Set(hosts)];
}

/** KEEPSAKE_RATES_HOST: one host name as a shop's is written (no scheme, port, path or IP); unset or empty, the public service. */
function ratesHostOf(v: string | undefined): string {
  const host = v?.trim().toLowerCase();
  if (!host) return DEFAULT_RATES_HOST;
  if (!HOST.test(host) || isIP(host)) throw new Error(`KEEPSAKE_RATES_HOST: one host name (no scheme, port, path or IP address), not ${v}`);
  return host;
}

/**
 * KEEPSAKE_COUNTRY: an ISO 3166-1 alpha-2 code, any case ("jp" is JP), of a country with a public holiday calendar
 * (`HOLIDAY_COUNTRIES`); unset or empty, none.
 */
function countryOf(v: string | undefined): string | null {
  const code = v?.trim().toUpperCase();
  if (!code) return null;
  if (!isHolidayCountry(code)) throw new Error(`KEEPSAKE_COUNTRY must be a country's two-letter ISO code (such as JP or FR) with a public holiday calendar, not ${JSON.stringify(v)}`);
  return code;
}

/** A path with every existing part resolved through symlinks (what is missing kept as written). */
function real(p: string): string {
  let q = resolve(p);
  const rest: string[] = [];
  while (!existsSync(q) && dirname(q) !== q) { rest.unshift(basename(q)); q = dirname(q); }
  return join(realpathSync(q), ...rest);
}
/**
 * Whether `file` is inside (or is) `dir`: by real paths, and by device and inode, so neither a symlink nor a bind
 * mount of the data folder under another name gets a key file into it.
 */
export function isInside(dir: string, file: string): boolean {
  const r = relative(real(dir), real(file));
  if (r === '' || (!r.startsWith('..') && !isAbsolute(r))) return true;
  if (!existsSync(dir)) return false;
  const d = statSync(dir);
  for (let q = real(file); ; q = dirname(q)) {
    if (existsSync(q)) { const s = statSync(q); if (s.dev === d.dev && s.ino === d.ino) return true; }
    if (dirname(q) === q) return false;
  }
}
const hidden = <T extends object>(o: T): T => Object.defineProperty(o, 'toJSON', { value: () => ({ value: '[hidden]' }), enumerable: false });
const NOT_IN_DATA = 'the sealing key must not be in KEEPSAKE_DATA_DIR (a backup of the data would carry it): set KEEPSAKE_KEYS_DIR or KEEPSAKE_SEALING_KEY_FILE elsewhere';

/** Which key: the draws' sealing key, or Web Push's VAPID key (the same rules, ADR 0010). */
interface KeyNames { value: string; file: string; standalone: string; notInData: string }
const SEALING: KeyNames = { value: 'KEEPSAKE_SEALING_KEY', file: 'KEEPSAKE_SEALING_KEY_FILE', standalone: 'sealing.key', notInData: NOT_IN_DATA };
const VAPID: KeyNames = {
  value: 'KEEPSAKE_VAPID_KEY', file: 'KEEPSAKE_VAPID_KEY_FILE', standalone: 'vapid.key',
  notInData: 'the VAPID key must not be in KEEPSAKE_DATA_DIR (a backup of the data would carry it): set KEEPSAKE_KEYS_DIR or KEEPSAKE_VAPID_KEY_FILE elsewhere',
};

function previousKeySource(env: NodeJS.ProcessEnv, dataDir: string): SealingKeySource | null {
  if (env.KEEPSAKE_SEALING_KEY_PREVIOUS) return Object.freeze(hidden({ value: env.KEEPSAKE_SEALING_KEY_PREVIOUS }));
  if (!env.KEEPSAKE_SEALING_KEY_PREVIOUS_FILE) return null;
  const file = resolve(env.KEEPSAKE_SEALING_KEY_PREVIOUS_FILE);
  if (isInside(dataDir, file)) throw new Error(NOT_IN_DATA);
  return Object.freeze({ file, create: false });
}

/** A key's source; refuses a key file inside the data folder (a backup of it would carry the key). */
function keySource(env: NodeJS.ProcessEnv, mode: Mode, dataDir: string, k: KeyNames = SEALING): SealingKeySource | null {
  const value = env[k.value];
  if (value) return Object.freeze(hidden({ value }));
  const named = env[k.file];
  const file = named ? resolve(named) : mode === 'standalone' ? join(resolve(env.KEEPSAKE_KEYS_DIR ?? './keys'), k.standalone) : null;
  if (!file) return null;
  if (isInside(dataDir, file)) throw new Error(k.notInData);
  return Object.freeze({ file, create: !named });
}

/** One spelling per address: IPv4-mapped IPv6 as IPv4, IPv6 compressed and lower case; null if it is not an IP. */
export function canonicalIp(v: string): string | null {
  let ip = v.trim();
  if (/^::ffff:/i.test(ip) && isIP(ip.slice(7)) === 4) ip = ip.slice(7);
  const kind = isIP(ip);
  if (kind === 4) return ip;
  if (kind !== 6) return null;
  const host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  return /^::ffff:\d/.test(host) ? host.slice(7) : host.replace(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/, (_m, a: string, b: string) => {
    const n = (parseInt(a, 16) << 16) + parseInt(b, 16);
    return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  });
}

/** Loopback host names an http origin may have (a secure context in browsers). */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

function parseOrigin(v: string): URL {
  let u: URL;
  try { u = new URL(v); } catch { throw new Error(`KEEPSAKE_ORIGIN must be scheme://host[:port], not ${v}`); }
  if (u.pathname !== '/' || u.search || u.hash || u.username || u.password) throw new Error(`KEEPSAKE_ORIGIN must be scheme://host[:port], not ${v}`);
  // WebAuthn and Secure cookies need a secure context: https, or http only on localhost.
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOOPBACK.has(u.hostname))) {
    throw new Error(`KEEPSAKE_ORIGIN must be https (or http://localhost), not ${v}`);
  }
  return u;
}
