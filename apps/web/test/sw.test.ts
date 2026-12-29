// The service worker's shell cache (PR #17 review, L4): sw.js is on the manifest's guest_paths, and under HomersLab `/`
// sits behind the edge's sign-in. The worker never precaches `/`, never follows or keeps a redirect, and keeps a
// navigation's page only when it is Keepsake's own (its shell mark), never the edge's sign-in page. Run in a stand-in
// worker scope: fake caches and fetch, the real source.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SRC = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const INDEX = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ORIGIN = 'https://gifts.example.org:9443';
const SIGN_IN = '<!doctype html><html><head><title>Sign in</title></head><body>Sign in to HomersLab</body></html>';

interface FakeRes { ok: boolean; status: number; redirected: boolean; type: string; headers: Headers; body: string; clone(): FakeRes; text(): Promise<string>; json(): Promise<unknown> }
const res = (body: string, o: { status?: number; redirected?: boolean; type?: string; ctype?: string } = {}): FakeRes => {
  const r: FakeRes = {
    ok: (o.status ?? 200) < 300, status: o.status ?? 200, redirected: o.redirected ?? false, type: o.type ?? 'basic',
    headers: new Headers({ 'content-type': o.ctype ?? 'text/html; charset=utf-8' }), body,
    clone: () => res(body, o), text: async () => body, json: async () => JSON.parse(body) as unknown,
  };
  return r;
};

type Store = Map<string, FakeRes>;
/** The origin's caches, by name in the order made, as a browser keeps them; shared by two workers to play an update. */
const storage = () => new Map<string, Store>(['keepsake-shell-v1', 'keepsake-shell-v2', 'keepsake-shell-v3', 'keepsake-shell-v4', 'keepsake-shell-v5'].map((n) => [n, new Map()]));
interface Options {
  /** The worker's source (another SHELL, to play an update). */
  src?: string;
  /** The caches it finds (an older worker's). */
  caches?: Map<string, Store>;
  /** How long a put waits before it lands (ms), by path and how many puts that path has had: a slow disk. */
  slow?: (path: string, n: number) => number;
}

/** The worker in a stand-in scope; `answer` plays the network (an edge in front of Keepsake). */
function worker(answer: (path: string, init?: RequestInit) => FakeRes, o: Options = {}) {
  const src = o.src ?? SRC;
  const handlers = new Map<string, (e: unknown) => void>();
  const stores = o.caches ?? storage();
  const fetched: { path: string; init?: RequestInit }[] = [];
  const shown: (NotificationOptions & { title: string })[] = [];
  const puts = new Map<string, number>();
  const key = (r: unknown) => new URL(typeof r === 'string' ? r : (r as { url: string }).url, ORIGIN).pathname;
  const cacheOf = (store: Store) => ({
    put: async (r: unknown, v: FakeRes) => {
      const path = key(r);
      const n = (puts.get(path) ?? 0) + 1;
      puts.set(path, n);
      const ms = o.slow?.(path, n) ?? 0;
      if (ms) await new Promise((done) => setTimeout(done, ms));
      store.set(path, v);
    },
    // a real cache answers each match with a fresh copy (a body is read once)
    match: async (r: unknown) => { const v = store.get(key(r)); return v && 'clone' in v ? v.clone() : v; },
    keys: async () => [...store.keys()].map((p) => ({ url: ORIGIN + p })),
    delete: async (r: unknown) => store.delete(key(r)),
  });
  const open = (n: string) => { if (!stores.has(n)) stores.set(n, new Map()); return cacheOf(stores.get(n)!); };
  const shellName = /const SHELL = '([^']+)';/.exec(src)![1]!;
  if (!stores.has(shellName)) stores.set(shellName, new Map());
  const store = stores.get(shellName)!;
  const caches = {
    open: async (n: string) => open(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n),
    // the first match across caches, in the order they were made
    match: async (r: unknown) => { for (const s of stores.values()) { const v = await cacheOf(s).match(r); if (v) return v; } return undefined; },
  };
  const self = {
    location: { origin: ORIGIN }, addEventListener: (t: string, f: (e: unknown) => void) => handlers.set(t, f),
    skipWaiting: async () => undefined, clients: { claim: async () => undefined },
    registration: { showNotification: async (title: string, o: NotificationOptions) => { shown.push({ title, ...o }); } },
  };
  const fetch = async (r: unknown, init?: RequestInit) => {
    const path = key(r);
    fetched.push({ path, init });
    const a = answer(path, init);
    // a redirect asked to be refused is a network error, as in a browser
    if (a.redirected && init?.redirect === 'error') throw new TypeError('redirect');
    return a;
  };
  // the real Response (the worker writes its note of the kept language with it), whose error() plays a failed page
  const R = class extends Response { static override error() { return res('', { status: 0, type: 'error' }) as unknown as Response; } };
  new Function('self', 'caches', 'clients', 'fetch', 'Response', src)(self, caches, {}, fetch, R);
  const run = async (type: string, e: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    let answered: Promise<unknown> | undefined;
    handlers.get(type)!({ ...e, waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<unknown>) => { answered = p; } });
    const out = await answered;
    await Promise.all(waits);
    await Promise.all(waits); // the navigation's own waitUntil, added while answering
    return out;
  };
  return {
    store, stores, fetched, shown,
    /** The caches' names, in the order made. */
    get names() { return new Set(stores.keys()); },
    install: () => run('install', {}),
    activate: () => run('activate', {}),
    navigate: (path: string) => run('fetch', { request: { method: 'GET', url: ORIGIN + path, mode: 'navigate' } }),
    /** A file the page asks for (a script, a chunk): what the worker answers, or undefined when it leaves it to the network. */
    get: (path: string) => run('fetch', { request: { method: 'GET', url: ORIGIN + path, mode: 'cors' } }) as Promise<FakeRes | undefined>,
    /** What the page posts to the worker (i18n/index.tsx: the language chunk it uses). */
    post: (data: unknown, origin = ORIGIN) => run('message', { data, origin }),
    /** A push arriving, with whatever it carries (Keepsake's is always {"v":1}). */
    push: (data: unknown = { json: () => ({ v: 1 }), text: () => '{"v":1}' }) => run('push', { data }),
  };
}

/** What a guest gets under HomersLab: guest paths from Keepsake, everything else bounced to the edge's sign-in. */
const edgeForAGuest = (path: string) => {
  const page = path === '/guest' || path === '/welcome';
  const guestPath = page || path === '/api/welcome' || path.startsWith('/assets/') || /^\/[a-z0-9-]+\.(?:ico|svg|png|webmanifest|js)$/.test(path);
  if (!guestPath) return res(SIGN_IN, { redirected: true });
  return page ? res(INDEX) : res('file', { ctype: 'image/png' });
};

describe('the service worker keeps only Keepsake\'s own shell (PR #17 review, L4)', () => {
  it('Keepsake\'s page carries the shell mark the worker looks for', () => {
    expect(INDEX).toContain('<meta name="keepsake-shell" content="1">');
  });

  it('installing never asks for /, and every precached file is fetched refusing redirects', async () => {
    const w = worker(edgeForAGuest);
    await w.install();
    expect(w.fetched.map((f) => f.path)).not.toContain('/');
    for (const f of w.fetched) expect(f.init?.redirect, f.path).toBe('error');
    expect(w.store.has('/')).toBe(false);
    expect([...w.store.keys()].sort()).toEqual(['/apple-touch-icon.png', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/site.webmanifest']);
  });

  it('a file the edge redirects to its sign-in is not kept', async () => {
    const w = worker((p) => (p === '/favicon.svg' ? res(SIGN_IN, { redirected: true }) : res('file', { ctype: 'image/png' })));
    await w.install();
    expect(w.store.has('/favicon.svg')).toBe(false);
  });

  it('a guest\'s navigation to /guest keeps Keepsake\'s page; a navigation the edge answers with its sign-in keeps nothing', async () => {
    const w = worker(edgeForAGuest);
    await w.navigate('/');
    expect(w.store.has('/')).toBe(false);
    await w.navigate('/guest');
    expect(w.store.get('/')?.body).toBe(INDEX);
  });

  it('a signed-out visitor\'s navigation to /welcome (ADR 0014) keeps Keepsake\'s page, so it opens offline too', async () => {
    const w = worker(edgeForAGuest);
    await w.navigate('/welcome');
    expect(w.store.get('/')?.body).toBe(INDEX);
  });

  it('the edge\'s sign-in page served on Keepsake\'s own origin without a redirect is not kept either (no shell mark)', async () => {
    const w = worker(() => res(SIGN_IN));
    await w.navigate('/');
    expect(w.store.has('/')).toBe(false);
  });

  it('an error page, another type of answer or a redirected Keepsake page is not kept', async () => {
    for (const r of [res(INDEX, { status: 500 }), res(INDEX, { type: 'opaqueredirect' }), res(INDEX, { redirected: true }), res(INDEX, { ctype: 'text/plain' })]) {
      const w = worker(() => r);
      await w.navigate('/');
      expect(w.store.has('/')).toBe(false);
    }
  });

  it('activating drops every older cache (v1 kept / whatever answered it), and a kept / without the shell mark goes', async () => {
    expect(SRC).toContain("const SHELL = 'keepsake-shell-v5';");
    const w = worker(edgeForAGuest);
    w.store.set('/', res(SIGN_IN));
    await w.install();
    expect(w.store.has('/')).toBe(false);
    await w.activate();
    expect([...w.names]).toEqual(['keepsake-shell-v5']);
    // Keepsake's own kept page stays
    const k = worker(() => res(INDEX));
    k.store.set('/', res(INDEX));
    await k.install();
    expect(k.store.get('/')?.body).toBe(INDEX);
  });

  it('a household member\'s navigation keeps the page as before', async () => {
    const w = worker(() => res(INDEX));
    await w.navigate('/family');
    expect(w.store.get('/')?.body).toBe(INDEX);
  });
});

describe('the service worker keeps the page\'s language chunk (ADR 0015, slice 0.4)', () => {
  // a built page: its own script named, the French chunk loaded by the script (never named by the HTML)
  const BUILT = INDEX.replace('/src/main.tsx', '/assets/index-abc123.js');
  const FR = '/assets/fr-d4e5f6.js';
  const built = (online: () => boolean) => (path: string) => {
    if (!online()) throw new TypeError('offline');
    return path === '/guest' || path === '/' ? res(BUILT) : res(`file ${path}`, { ctype: 'text/javascript' });
  };

  it('a language chunk survives keepShell: a later navigation keeps it, and drops a build file nothing uses', async () => {
    const w = worker(built(() => true));
    await w.navigate('/guest');
    await w.post({ type: 'keep-language', path: FR });
    expect(w.store.has(FR)).toBe(true);
    w.store.set('/assets/old-999.js', res('old'));
    await w.navigate('/guest');
    expect(w.store.has(FR)).toBe(true);
    expect(w.store.has('/assets/index-abc123.js')).toBe(true);
    expect(w.store.has('/assets/old-999.js')).toBe(false);
  });

  it('a guest link in French opens offline after one visit: the page and its French chunk come from the cache', async () => {
    let online = true;
    const w = worker(built(() => online));
    await w.navigate('/guest');
    await w.post({ type: 'keep-language', path: FR });
    online = false;
    expect(((await w.navigate('/guest')) as FakeRes).body).toBe(BUILT);
    expect((await w.get('/assets/index-abc123.js'))?.body).toBe('file /assets/index-abc123.js');
    expect((await w.get(FR))?.body).toBe(`file ${FR}`);
  });

  it('a new language replaces the kept one; English (in the main bundle) keeps none', async () => {
    const w = worker(built(() => true));
    await w.navigate('/guest');
    await w.post({ type: 'keep-language', path: FR });
    await w.post({ type: 'keep-language', path: '/assets/de-777.js' });
    expect([w.store.has(FR), w.store.has('/assets/de-777.js')]).toEqual([false, true]);
    await w.post({ type: 'keep-language', path: null });
    expect(w.store.has('/assets/de-777.js')).toBe(false);
    await w.navigate('/guest');
    expect([...w.store.keys()].filter((k) => k.startsWith('/assets/'))).toEqual(['/assets/index-abc123.js']);
  });

  it('two messages close together are kept in the order sent: English then French leaves French kept (review 0.4 #1)', async () => {
    const w = worker(built(() => true));
    await w.navigate('/');
    await w.post({ type: 'keep-language', path: FR });
    for (let i = 0; i < 5; i++) {
      await Promise.all([w.post({ type: 'keep-language', path: null }), w.post({ type: 'keep-language', path: FR })]);
      expect(w.store.has(FR), `round ${i}`).toBe(true);
      expect(await (await w.store.get('/keepsake-kept.json') as unknown as Response).clone().json()).toEqual({ language: FR });
    }
  });

  it('keeps nothing but a build script of this origin, and nothing a foreign page posts', async () => {
    const w = worker(built(() => true));
    for (const path of ['/api/household', '/assets/../api/x.js', 'https://elsewhere.example/assets/x.js', '/assets/x.css', '/guest', 42]) await w.post({ type: 'keep-language', path });
    await w.post({ type: 'keep-language', path: FR }, 'https://elsewhere.example');
    await w.post({ type: 'something-else', path: FR });
    expect(w.fetched).toEqual([]);
    expect(w.store.size).toBe(0);
  });
});

describe('a push\'s words are its reader\'s, and nothing from the push itself (ADR 0015, slice 2.7)', () => {
  const BUILT = INDEX.replace('/src/main.tsx', '/assets/index-abc123.js');
  const FR = '/assets/fr-d4e5f6.js';
  const built = (path: string) => (path === '/' ? res(BUILT) : res(`file ${path}`, { ctype: 'text/javascript' }));
  const FRENCH = { type: 'keep-push-text', title: 'Keepsake', body: 'Du nouveau dans Keepsake', lang: 'fr', dir: 'ltr' };
  const words = (w: ReturnType<typeof worker>) => w.shown.map(({ title, body }) => ({ title, body }));

  it('without words kept, a push is in English, with one tag so a second replaces the first', async () => {
    const w = worker(built);
    await w.push();
    expect(w.shown).toEqual([{ title: 'Keepsake', body: 'Something new in Keepsake', lang: 'en', dir: 'ltr', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'keepsake', renotify: true }]);
  });

  it('the words carry their language and direction, so a screen reader speaks them in it; a code or direction that is not one is left out', async () => {
    const w = worker(built);
    await w.post(FRENCH);
    await w.push();
    await w.post({ type: 'keep-push-text', title: 'Keepsake', body: 'Keepsake में कुछ नया', lang: 'hi-IN"><x', dir: 'sideways' });
    await w.push();
    expect(w.shown.map(({ lang, dir }) => ({ lang, dir }))).toEqual([{ lang: 'fr', dir: 'ltr' }, { lang: undefined, dir: undefined }]);
    expect(w.shown[1]).not.toHaveProperty('lang');
    expect(w.shown[1]).not.toHaveProperty('dir');
    expect(w.shown[1]?.body).toBe('Keepsake में कुछ नया');
    // the joiners Indic scripts are written with are words, not controls: an older Malayalam spelling keeps its ZWJ
    await w.post({ type: 'keep-push-text', title: 'Keepsake', body: 'Keepsake-\u0d32\u0d4d\u200d പുതിയത്', lang: 'ml', dir: 'ltr' });
    await w.push();
    expect(w.shown[2]).toMatchObject({ body: 'Keepsake-\u0d32\u0d4d\u200d പുതിയത്', lang: 'ml' });
  });

  it('a new SHELL keeps the words: a worker updated by a push alone, with no page open to tell them again, still speaks French', async () => {
    const v5 = worker(built);
    await v5.navigate('/');
    await v5.post(FRENCH);
    const v6 = worker(built, { src: SRC.replace("const SHELL = 'keepsake-shell-v5';", "const SHELL = 'keepsake-shell-v6';"), caches: v5.stores });
    await v6.install();
    await v6.activate();
    expect([...v6.names]).toEqual(['keepsake-shell-v6']);
    await v6.push();
    expect(v6.shown.map(({ title, body, lang }) => ({ title, body, lang }))).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake', lang: 'fr' }]);
    // words the new worker was already told are not replaced by the older cache's
    const v7 = worker(built, { src: SRC.replace("const SHELL = 'keepsake-shell-v5';", "const SHELL = 'keepsake-shell-v7';"), caches: v6.stores });
    await v7.post({ type: 'keep-push-text', title: 'Keepsake', body: 'Etwas Neues in Keepsake', lang: 'de', dir: 'ltr' });
    await v7.install();
    await v7.activate();
    await v7.push();
    expect(words(v7)).toEqual([{ title: 'Keepsake', body: 'Etwas Neues in Keepsake' }]);
  });

  it('the words the page kept are shown; a later language replaces them', async () => {
    const w = worker(built);
    await w.post(FRENCH);
    await w.push();
    await w.post({ type: 'keep-push-text', title: 'Keepsake', body: 'Etwas Neues in Keepsake' });
    await w.push();
    expect(words(w)).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake' }, { title: 'Keepsake', body: 'Etwas Neues in Keepsake' }]);
  });

  it('a push carrying words of its own still shows the kept ones: the payload is never read', async () => {
    const w = worker(built);
    await w.post(FRENCH);
    const said = { json: () => ({ title: 'Your draw', body: 'Robin got Sam' }), text: () => 'Robin got Sam' };
    await w.push(said);
    expect(words(w)).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake' }]);
    const handler = SRC.slice(SRC.indexOf("addEventListener('push'"), SRC.indexOf("addEventListener('notificationclick'"));
    expect(handler).not.toMatch(/event\.data|\.json\(|\.text\(/);
  });

  it('the words survive keepShell (a navigation that drops unused build files) and a new language chunk', async () => {
    const w = worker(built);
    await w.navigate('/');
    await w.post(FRENCH);
    await w.post({ type: 'keep-language', path: FR });
    w.store.set('/assets/old-999.js', res('old'));
    await w.navigate('/');
    await w.post({ type: 'keep-language', path: null });
    expect(w.store.has('/assets/old-999.js')).toBe(false);
    await w.push();
    expect(words(w)).toEqual([{ title: 'Keepsake', body: 'Du nouveau dans Keepsake' }]);
  });

  it('two messages close together are kept in the order sent, even when the first one\'s write is the slower', async () => {
    // every first write of a round (the English) lands late: without the queue the French would land first and be lost
    const w = worker(built, { slow: (path, n) => (path === '/keepsake-push.json' && n % 2 === 1 ? 15 : 0) });
    for (let i = 0; i < 5; i++) {
      await Promise.all([w.post({ type: 'keep-push-text', title: 'Keepsake', body: 'Something new in Keepsake' }), w.post(FRENCH)]);
      await w.push();
      expect(words(w).at(-1), `round ${i}`).toEqual({ title: 'Keepsake', body: 'Du nouveau dans Keepsake' });
    }
  });

  it('keeps nothing but two short lines from a page of this origin; words kept badly fall back to English', async () => {
    const w = worker(built);
    const bad = [
      { title: 'Keepsake' }, { title: '', body: 'x' }, { title: 'Keepsake', body: '   ' }, { title: 'Keepsake', body: 42 },
      { title: 'Keepsake', body: 'x'.repeat(121) }, { title: 'Keepsake', body: 'two\nlines' }, { title: ['Keepsake'], body: 'x' },
      // a line or paragraph separator, a C1 control (NEL), a bidi override or isolate: nothing that breaks or reorders a line
      { title: 'Keepsake', body: 'two\u2028lines' }, { title: 'Keepsake', body: 'two\u2029lines' }, { title: 'Keepsake', body: 'two\u0085lines' },
      { title: 'Keepsake', body: '\u202eekaspeeK' }, { title: '\u2066Keepsake\u2069', body: 'x' },
    ];
    for (const b of bad) await w.post({ type: 'keep-push-text', ...b });
    await w.post(FRENCH, 'https://elsewhere.example');
    expect(w.store.size).toBe(0);
    w.store.set('/keepsake-push.json', res('not json', { ctype: 'application/json' }));
    await w.push();
    w.store.set('/keepsake-push.json', res(JSON.stringify({ title: 'Keepsake', body: 'x'.repeat(200) }), { ctype: 'application/json' }));
    await w.push();
    expect(words(w)).toEqual([{ title: 'Keepsake', body: 'Something new in Keepsake' }, { title: 'Keepsake', body: 'Something new in Keepsake' }]);
  });
});
