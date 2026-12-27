/**
 * MINDFORGE - service worker (offline support)
 *
 * Strategy
 *  - App files (HTML, JS, CSS, manifest): network first, so a new release shows up on the next visit.
 *    If the network is slow (4 s) or offline, the cached copy is used.
 *  - Fonts, icons and the Mermaid library: stale-while-revalidate (instant, refreshed in the background).
 *  - Never cached: /api/* (the AI endpoint, including its health check) and Google's Gemini endpoint.
 *
 * Bump VERSION whenever you change CORE_ASSETS. Old caches are deleted on activate.
 */

const VERSION = 'mindforge-3.5.0';
const SHELL_CACHE = VERSION + '-shell';
const RUNTIME_CACHE = VERSION + '-runtime';
const NETWORK_TIMEOUT_MS = 4000;

const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.json',
  './styles/mindforge.css',
  './styles/games.css',
  './styles/fonts/OpenDyslexic-Regular.woff',
  './styles/fonts/OpenDyslexic-Bold.woff',
  './scripts/boot.js',
  './scripts/ui.js',
  './scripts/focus-engine.js',
  './scripts/storage.js',
  './scripts/demo-data.js',
  './scripts/gemini-service.js',
  './scripts/speech-engine.js',
  './scripts/reader-tools.js',
  './scripts/creative-studio.js',
  './scripts/brain-gym.js',
  './scripts/app.js',
  './scripts/focus-camera.js',
  './scripts/game-registry.js',
  './scripts/game-data-adapter.js',
  './scripts/games/asteroid-blast.js',
  './scripts/games/memory-flip.js',
  './scripts/games/word-catcher.js',
  './scripts/games/sequence-bridge.js',
  './scripts/games/binary-dash.js',
  './scripts/games/connect-nodes.js',
  './scripts/games/concept-buckets.js',
  './scripts/games/chunk-builder.js',
  './scripts/games/orbit-dial.js',
  './scripts/games/signal-decode.js',
  './scripts/focus-game-service.js',
  './scripts/focus-game-runner.js',
  './scripts/focus-intervention.js',
  './scripts/focus-signals.js',
  './icons/icon.svg',
  './icons/favicon.svg',
  './icons/favicon-32.png',
  './icons/apple-touch-icon.png',
  './icons/logo-mark.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

// Fetched once at install if online, so the first offline visit still has fonts and flowcharts.
const CDN_ASSETS = [
  'https://fonts.googleapis.com/css2?family=Lexend:wght@300;400;500;600;700&display=swap',
  'https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js'
];

const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    for (const url of CORE_ASSETS) {
      try {
        await shell.add(new Request(url, { cache: 'reload' }));
      } catch (err) {
        console.warn('[sw] could not pre-cache', url, err);
      }
    }
    const runtime = await caches.open(RUNTIME_CACHE);
    for (const url of CDN_ASSETS) {
      try {
        // cors: matches <script crossorigin="anonymous" integrity="..."> so SRI works offline too.
        const res = await fetch(new Request(url, { mode: 'cors' }));
        if (res.ok) await runtime.put(url, res);
      } catch (err) {
        // offline at install time: fine, they are cached on first use
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, RUNTIME_CACHE];
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const fresh = await withTimeout(fetch(request), NETWORK_TIMEOUT_MS);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('You are offline and this file has not been saved yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((res) => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  if (cached) return cached;
  const fresh = await refresh;
  return fresh || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never touch the AI endpoint or Google's API: answers must be live, and keys must not be cached.
  if (url.hostname === 'generativelanguage.googleapis.com') return;
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  if (url.origin === self.location.origin) {
    const isApp = request.mode === 'navigate' || /\.(?:html|js|css|json)$/.test(url.pathname) || url.pathname.endsWith('/');
    event.respondWith(isApp ? networkFirst(request) : staleWhileRevalidate(request, SHELL_CACHE));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
  }
  // anything else: default browser behaviour
});
