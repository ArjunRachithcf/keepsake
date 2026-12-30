// The Fastify app: /api (contracts/openapi.yaml) and, when built, the web app's static files.
import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { authHook } from './auth/hook';
import { Challenges, simpleWebAuthn, type WebAuthn } from './auth/webauthn';
import type { Config } from './config';
import type { Db } from './db/open';
import { dataFor } from './data';
import { refusal } from './errors';
import { clientKey, dropUntrustedIdentity } from './identity';
import { isApi, servesPage } from './paths';
import { authRoutes } from './routes/auth';
import { celebrationRoutes } from './routes/celebrations';
import { drawRoutes } from './routes/draws';
import { systemRoutes } from './routes/system';
import { giftRoutes } from './routes/gifts';
import { householdRoutes } from './routes/household';
import { settingsRoutes } from './routes/settings';
import { wishRoutes } from './routes/wishes';
import { questionRoutes } from './routes/questions';
import { linkRoutes } from './routes/links';
import { guestRoutes } from './routes/guest';
import { importRoutes } from './routes/import';
import { calendarRoutes } from './routes/calendar';
import { noticeRoutes } from './routes/notices';
import { circleRoutes } from './routes/circles';
import { refreshRates, type Refreshed } from './money/rates';
import { syncHolidayFeeds } from './celebrations/holidays';
import { refreshHolidays, type HolidaysRefreshed } from './jobs/holidays';
import { fixDatesNow } from './jobs/morning';
import { createEgress, type Egress } from './net/egress';
import { Pusher, webPushTransport, type Transport } from './push/push';
import { usableVapid } from './push/keys';
import { routerFor, type Budget } from './router';
import { installSeam } from './seam';
import { SECURITY_HEADERS } from './security-headers';

export interface BuiltApp {
  app: FastifyInstance;
  apiRoutes: { method: string; url: string }[];
  /** The morning batch (jobs/morning.ts), for main.ts's scheduler and the tests. */
  morning: (now: Date) => void;
  /** Today's exchange rates asked for and kept (money/rates.ts, ADR 0016), for main.ts's rates job and the tests. */
  rates: (now: Date) => Promise<Refreshed>;
  /** The public holiday calendars that are due asked for and kept (jobs/holidays.ts, slice 6.2c), for main.ts and the tests. */
  holidays: (now: Date) => Promise<HolidaysRefreshed[]>;
  /** The push queue (push/push.ts): `idle()` resolves once every push woken so far has gone. */
  pusher: Pusher;
}
export interface AppOptions {
  logger?: boolean;
  webauthn?: WebAuthn;
  /** Tests: what sends a push (default: Web Push through the egress client, when there is a VAPID key). */
  pushTransport?: Transport;
  /** Tests: the egress client (default: the real one, off with KEEPSAKE_EGRESS=off). */
  egress?: Egress;
}

/** Headers the logger never writes (Fastify's request serializer logs none today; this holds if that changes). */
export const REDACTED = ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-homerslab-person"]', 'req.headers["x-homerslab-name"]', 'req.headers["x-homerslab-role"]'];

/** A calendar link's token is in its address (calendars send nothing else): no log line has it. */
export const loggedUrl = (url: string): string => url.replace(/^(\/+api\/+calendar\/+)[^/?]+/i, '$1…');
const loggedRequest = (req: FastifyRequest) => ({ method: req.method, url: loggedUrl(req.url), host: req.host, remoteAddress: req.ip, remotePort: req.socket.remotePort });

export async function buildApp(cfg: Config, db: Db, opts: AppOptions = {}): Promise<BuiltApp> {
  const app = Fastify({
    logger: opts.logger ? { redact: REDACTED, serializers: { req: loggedRequest } } : false,
    trustProxy: false,
    bodyLimit: 64 * 1024,
  });
  // First of all: X-HomersLab-* from anywhere but the trusted proxy are gone before anything reads them.
  app.addHook('onRequest', async (req) => dropUntrustedIdentity(cfg, req.socket.remoteAddress, req.headers));
  app.addHook('onSend', async (req, reply) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) void reply.header(name, value);
    if (isApi(req.url)) void reply.header('Cache-Control', 'no-store');
  });
  const apiRoutes: BuiltApp['apiRoutes'] = [];
  app.addHook('onRoute', (r) => {
    if (!isApi(r.url)) return;
    for (const m of [r.method].flat()) if (m !== 'HEAD') apiRoutes.push({ method: m, url: r.url });
  });
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, { global: false });
  const webauthn = opts.webauthn ?? simpleWebAuthn(cfg);
  const challenges = new Challenges();
  // The one way out (ADR 0011): pushes, shop pages, the exchange rates and the holiday calendars all go through it.
  const egress = opts.egress ?? createEgress({ enabled: cfg.egress });
  // The countries whose public holiday calendar is read (slice 6.2c), in step with KEEPSAKE_COUNTRY and KEEPSAKE_HOLIDAYS
  // as they are now: a country no longer listed, and every one with calendars off, goes with what its calendar gave.
  syncHolidayFeeds(db, cfg, () => fixDatesNow(db, cfg));
  const pusher = new Pusher(db, opts.pushTransport ?? (cfg.egress ? webPushTransport(egress, () => usableVapid(cfg), cfg.vapidSubject) : null), {
    warn: (message, fields) => app.log.warn(fields, message),
  });
  const data = dataFor(cfg, db, { pusher, egress });
  pusher.start();
  app.addHook('onClose', async () => pusher.stop());
  // What a stranger may try, a minute: 20 per client over a budget's routes together (its socket address or the address
  // a configured proxy saw; IPv6 by /64; Gate routes L3: the plugin's limit is per route, so it is kept only as a
  // backstop), and 300 for everyone together, counting only the tries a client's own limit let through: one client's
  // flood uses up its own budget and nobody else's (docs/security.md). Each budget is its own: a flood of guest links
  // keeps nobody of the family from signing in. Calendars read often and from few addresses, so theirs is wider.
  const keyOf = (req: FastifyRequest) => clientKey(cfg, req.socket.remoteAddress, req.headers);
  const BUDGETS: Record<Budget, { each: number; all: number }> = { 'sign-in': { each: 20, all: 300 }, guest: { each: 20, all: 300 }, calendar: { each: 60, all: 600 } };
  const limitOf = (b: Budget) => ({ max: BUDGETS[b].each, timeWindow: '1 minute', keyGenerator: keyOf });
  const tries = new Map<string, { start: number; n: number; clients: Map<string, number> }>();
  /** One more try of `client` in this minute of `name`: whether both limits allow it. */
  const allowed = (name: string, client: string, each: number, all: number): boolean => {
    const now = Date.now();
    let w = tries.get(name);
    if (!w || now - w.start > 60_000) tries.set(name, w = { start: now, n: 0, clients: new Map() });
    const mine = (w.clients.get(client) ?? 0) + 1;
    w.clients.set(client, mine);
    return mine <= each && ++w.n <= all;
  };
  /** What one guest changes in a minute (claims, their name, questions). */
  const GUEST_CHANGES = 60;
  await app.register(async (api) => {
    installSeam(api);
    api.addHook('onRequest', async () => data.newDay());
    api.addHook('onRequest', authHook(cfg, db));
    // preHandler: after the per-client limit (an onRequest hook on each of these routes), so refused tries do not count.
    api.addHook('preHandler', async (req, reply) => {
      const { budget, auth } = req.routeOptions.config;
      const ok = budget ? allowed(budget, keyOf(req), BUDGETS[budget].each, BUDGETS[budget].all)
        : auth === 'guest' && req.method !== 'GET' && req.guest ? allowed('guest changes', req.guest.id, GUEST_CHANGES, Infinity) : true;
      if (!ok) return reply.code(429).send(refusal('too_many_tries'));
    });
    const router = routerFor(api, limitOf);
    systemRoutes(router, data);
    authRoutes(router, cfg, data, webauthn, challenges);
    householdRoutes(router, cfg, data);
    circleRoutes(router, data);
    settingsRoutes(router, data);
    wishRoutes(router, data);
    giftRoutes(router, data);
    celebrationRoutes(router, data);
    drawRoutes(router, data);
    questionRoutes(router, data);
    linkRoutes(router, data);
    guestRoutes(router, data);
    importRoutes(router, data);
    noticeRoutes(router, data);
    calendarRoutes(router, data);
  }, { prefix: '/api' });
  const notFound = refusal('not_found');
  const webDir = cfg.webDir && existsSync(cfg.webDir) ? cfg.webDir : null;
  if (webDir) {
    // Routes for the build's files only (no wildcard): anything else reaches the handler below, which serves the page
    // only to a GET or HEAD outside /api and /assets/, and answers everything else with the JSON 404.
    await app.register(fastifyStatic, { root: webDir, wildcard: false });
  }
  app.setNotFoundHandler((req, reply) => (webDir && servesPage(req.method, req.url) ? reply.sendFile('index.html') : reply.code(404).send(notFound)));
  return {
    app, apiRoutes, morning: (now) => data.notices.morning(now), rates: (now) => refreshRates(db, egress, cfg, now),
    holidays: (now) => refreshHolidays(db, egress, cfg, now), pusher,
  };
}
