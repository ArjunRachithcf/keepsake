// Keepsake's service worker (ADR 0010): the offline shell and Web Push. Nothing of the household is ever cached:
// /api is never touched here (every answer goes to the network, as the person, and is never kept), only the page and
// the build's files are. A push shows one fixed text and nothing from the push itself (its payload is always the
// same, {"v":1}); the text is in the language of the person this device's pushes are for, as their page told it
// (`keep-push-text`, ADR 0015), English otherwise; what is new is read from the API once Keepsake is open.
/* global self, caches, clients, fetch, Response */
// Still v5 after slice 2.7: the push's words are one more file beside KEPT, and nothing a v5 cache holds is wrong for
// this worker, so the name stays and nobody's kept page or language chunk is dropped for it.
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

// The push's two strings (ADR 0015, slice 2.7): the page of the person this device's pushes are for tells them in that
// person's language, at once and whenever it changes (`{ type: 'keep-push-text', title, body, lang, dir }`). They are
// kept in the shell cache under PUSH_TEXT, beside KEPT and outside /assets/, so keepShell never drops them. A new
// SHELL's install copies them from the cache it replaces (`carryPushText`): a person who never opens Keepsake may get
// the new worker from a push alone, with no page to tell them again. With them come the language's code and direction,
// so a screen reader speaks the words in their language. A push never carries words of its own: it stays {"v":1}, and
// without kept words (or with any that are not two short lines) it is in English.
const PUSH_TEXT = '/keepsake-push.json';
const ENGLISH = { title: 'Keepsake', body: 'Something new in Keepsake', lang: 'en', dir: 'ltr' };
/**
 * One short line of plain text: nothing longer or empty reaches a lock screen, and nothing that breaks or reorders it
 * (C0 and C1 controls, line and paragraph separators, bidirectional embeddings, overrides and isolates).
 */
const isLine = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= 120
  && ![...s].some((c) => c < ' ') && !/[\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(s);
/** A catalogue's code (`fr`, `hi`) and direction; anything else is left out, and the browser decides. */
const isLang = (s) => typeof s === 'string' && /^[a-z]{2,3}$/.test(s);
const isDir = (s) => s === 'ltr' || s === 'rtl';
async function pushText() {
  try {
    const r = await (await caches.open(SHELL)).match(PUSH_TEXT);
    const k = r ? await r.json() : null;
    if (k && isLine(k.title) && isLine(k.body)) {
      return { title: k.title, body: k.body, ...(isLang(k.lang) ? { lang: k.lang } : {}), ...(isDir(k.dir) ? { dir: k.dir } : {}) };
    }
  } catch { /* unreadable: English */ }
  return ENGLISH;
}
async function keepPushText({ title, body, lang, dir }) {
  const cache = await caches.open(SHELL);
  const words = { title, body, ...(isLang(lang) ? { lang } : {}), ...(isDir(dir) ? { dir } : {}) };
  await cache.put(PUSH_TEXT, new Response(JSON.stringify(words), { headers: { 'content-type': 'application/json' } }));
}
/** At install: the words the newest older shell kept, into this one (activate then drops the older one). */
async function carryPushText(cache) {
  if (await cache.match(PUSH_TEXT)) return;
  for (const name of (await caches.keys()).reverse()) {
    if (name === SHELL || !name.startsWith('keepsake-shell-')) continue;
    const old = await (await caches.open(name)).match(PUSH_TEXT);
    if (old) { await cache.put(PUSH_TEXT, old); return; }
  }
}

// One after another, in the order the page sent them: two messages close together (English while the page starts,
// then the person's French) must not let the first one's delete or put land after the second one's.
let queue = Promise.resolve();
const inTurn = (work) => { queue = queue.then(work, work); return queue; };
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || (event.origin && event.origin !== self.location.origin)) return;
  if (d.type === 'keep-language') {
    if (d.path !== null && !(typeof d.path === 'string' && LANGUAGE_CHUNK.test(d.path))) return;
    event.waitUntil(inTurn(() => keepLanguage(d.path)));
  } else if (d.type === 'keep-push-text') {
    if (!isLine(d.title) || !isLine(d.body)) return;
    event.waitUntil(inTurn(() => keepPushText(d)));
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(PRECACHE.map((p) => keep(cache, p)));
    await carryPushText(cache);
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

// A push: always the same words, whatever it carried, in the language its person's page kept. The tag keeps one
// notification, never a stack.
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    const { title, ...words } = await pushText();
    await self.registration.showNotification(title, { ...words, icon: '/icon-192.png', badge: '/icon-192.png', tag: 'keepsake', renotify: true });
  })());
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
