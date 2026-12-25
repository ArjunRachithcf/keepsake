// Keepsake's service worker (ADR 0010): the offline shell and Web Push. Nothing of the household is ever cached:
// /api is never touched here (every answer goes to the network, as the person, and is never kept), only the page and
// the build's files are. A push shows one fixed text and nothing from the push itself (its payload is always the
// same, {"v":1}); what is new is read from the API once Keepsake is open.
/* global self, caches, clients, fetch, Response */
// v5 (slice 0.4): keeps the page's language chunk with the shell (`keep-language` below), so a page in French opens
// offline in French; activating it drops v4's cache, whose kept page names no language chunk.
// v4 (slice 0.8): the first shell that renders nothing for a notice kind or wish state it does not know; activating it
// drops v3's kept page, which would throw on one.
// v3: the Kept Orb icons (a kept icon is served as it is until the name changes).
// v2 (PR #17): v1 kept `/` whatever answered it; activating v2 drops v1's cache with whatever it holds.
const SHELL = 'keepsake-shell-v5';
// The shell's static files, all on the manifest's guest_paths, so they are reachable for anyone this worker runs for.
// Never `/`: under HomersLab it sits behind the edge's sign-in, which must never be kept as the shell (PR #17 review,
// L4). The page itself is kept from a navigation that brings Keepsake's own page (`isShell`).
const PRECACHE = ['/site.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];
/** In Keepsake's index.html only: a page without it (an edge's sign-in page, an error page) is never kept. */
const SHELL_MARK = '<meta name="keepsake-shell" content="1">';

/** Keeps one same-origin file, only as Keepsake served it: no redirect (to a sign-in) is ever followed or kept. */
async function keep(cache, path) {
  try {
    const res = await fetch(path, { redirect: 'error', credentials: 'same-origin' });
    if (res.ok && !res.redirected && res.type === 'basic') await cache.put(path, res);
  } catch { /* not reachable now: fetched from the network when asked for */ }
}

/** Whether a navigation's answer is Keepsake's own page: same origin, not redirected, HTML, with the shell's mark. */
const isShell = (res, html) => res.ok && !res.redirected && res.type === 'basic'
  && (res.headers.get('content-type') ?? '').startsWith('text/html') && html.includes(SHELL_MARK);

/** The build's files a page names (/assets/…, hashed, never changing). */
const assetsOf = (html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map((m) => m[1]);

// The language chunk the page uses (ADR 0015): a build file the page loads by itself, so its HTML never names it. The
// page tells this worker its path (`keep-language`); the path is kept in the shell cache under KEPT, next to the page,
// and keepShell keeps that file as one of the page's own. English is in the main bundle: its path is null.
const KEPT = '/keepsake-kept.json';
/** Only a build file of this origin: `/assets/<name>.js`, nothing else a message could name. */
const LANGUAGE_CHUNK = /^\/assets\/[A-Za-z0-9._-]+\.js$/;
async function keptFiles(cache) {
  const r = await cache.match(KEPT);
  if (!r) return [];
  try { const k = await r.json(); return typeof k.language === 'string' && LANGUAGE_CHUNK.test(k.language) ? [k.language] : []; } catch { return []; }
}

/** The page and the files it names (and its language chunk), kept for offline; build files it no longer uses are dropped. */
async function keepShell(cache, html) {
  const wanted = new Set([...assetsOf(html), ...(await keptFiles(cache))]);
  await Promise.all([...wanted].map(async (a) => { if (!(await cache.match(a))) await keep(cache, a); }));
  // read again: the page may have named another language while the files were fetched
  for (const k of await keptFiles(cache)) wanted.add(k);
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/') && !wanted.has(path)) await cache.delete(req);
  }
}

/**
 * The page's language chunk (`{ type: 'keep-language', path }`, path null for English): remembered and kept now, and the
 * one it replaces dropped unless the kept page names it. Only from a page of this origin, and only a build file's path.
 */
async function keepLanguage(path) {
  const cache = await caches.open(SHELL);
  const before = await keptFiles(cache);
  await cache.put(KEPT, new Response(JSON.stringify({ language: path }), { headers: { 'content-type': 'application/json' } }));
  if (path) await keep(cache, path);
  const page = await cache.match('/');
  const named = new Set(page ? assetsOf(await page.text()) : []);
  for (const old of before) if (old !== path && !named.has(old)) await cache.delete(old);
}

let languageQueue = Promise.resolve();
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'keep-language') return;
  if (event.origin && event.origin !== self.location.origin) return;
  if (d.path !== null && !(typeof d.path === 'string' && LANGUAGE_CHUNK.test(d.path))) return;
  // one after another, in the order the page sent them: two messages close together (English while the page starts,
  // then the person's French) must not let the first one's delete land after the second one's put
  languageQueue = languageQueue.then(() => keepLanguage(d.path), () => keepLanguage(d.path));
  event.waitUntil(languageQueue);
});

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(PRECACHE.map((p) => keep(cache, p)));
    // A page kept by an earlier version: its build files again (the page itself only ever comes from a navigation).
    const page = await cache.match('/');
    if (page) {
      const html = await page.text();
      // a kept page that is not Keepsake's own (no shell mark) goes
      if (html.includes(SHELL_MARK)) await keepShell(cache, html); else await cache.delete('/');
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only this origin's GETs; never the API, never the guest page's own requests (they are /api too).
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    // The page: from the network (so a new build shows at once), the kept one when offline.
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected && res.type === 'basic') {
          // Kept as it came, its security headers (the CSP) with it, and only if it is Keepsake's own page.
          const [kept, read] = [res.clone(), res.clone()];
          event.waitUntil((async () => {
            const html = await read.text();
            if (!isShell(kept, html)) return;
            await cache.put('/', kept);
            await keepShell(cache, html);
          })());
        }
        return res;
      } catch {
        return (await cache.match('/')) ?? Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/assets/') || PRECACHE.includes(url.pathname)) {
    event.respondWith((async () => (await caches.match(req)) ?? fetch(req))());
  }
});

// A push: always the same words, whatever it carried. The tag keeps one notification, never a stack.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Keepsake', {
    body: 'Something new in Keepsake', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'keepsake', renotify: true,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const open = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const here = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (here) { await here.focus(); return here.navigate('/').catch(() => undefined); }
    return clients.openWindow('/');
  })());
});
