/* The worker is deliberately a public shell cache, never an application/API cache. */
const CACHE = 'skilltools-public-shell-v1';
const ORIGIN = self.location.origin;
const INDEX = '/index.html';
const STATIC = new Set([
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png',
]);
const isAsset = (path) =>
  /^\/assets\/[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{6,}\.[a-zA-Z0-9]+$/.test(path) ||
  /^\/art\/[a-zA-Z0-9._-]+\.(?:svg|png|webp)$/.test(path);
const shellPath = (path) => path === '/' || path === INDEX;
const publicRequest = (path) =>
  new Request(new URL(path, ORIGIN), { credentials: 'omit', cache: 'reload', redirect: 'error' });
const appOffline = () => new Response(
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SkillTools — офлайн</title><h1>Нет подключения</h1><p>Чтобы войти в SkillTools и продолжить игру, подключитесь к интернету и обновите страницу.</p>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' }},
);

async function warmShell({renew = false} = {}) {
  const cache = await caches.open(CACHE);
  const html = await fetch(publicRequest(INDEX));
  const htmlType = html.headers.get('Content-Type');
  if (!html.ok || !htmlType?.includes('text/html')) throw new Error('Public app shell unavailable');
  const source = await html.clone().text();
  const assets = [...source.matchAll(/(?:src|href)=["'](\/[^"']+)["']/g)]
    .map((match) => match[1]).filter((path) => isAsset(path) || STATIC.has(path));
  await Promise.all([...new Set([...STATIC, ...assets])].map(async (path) => {
    if (!renew && await cache.match(path)) return;
    const response = await fetch(publicRequest(path));
    if (!response.ok || response.headers.get('Content-Type')?.includes('text/html'))
      throw new Error('Public asset unavailable: ' + path);
    await cache.put(path, response);
  }));
  // Commit index after all its referenced assets are available for offline use.
  await cache.put(INDEX, html);
}

self.addEventListener('install', (event) => {
  event.waitUntil(warmShell({renew: true}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((name) =>
      name.startsWith('skilltools-public-shell-') && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('authorization')) return;
  const url = new URL(req.url);
  if (url.origin !== ORIGIN || url.search || url.pathname.startsWith('/api/')) return;
  const path = url.pathname;
  if (req.mode === 'navigate' && shellPath(path)) {
    // Network-first navigation; do not cache any credentialed navigation response.
    const navigation = fetch(req);
    event.respondWith(navigation.catch(async () =>
      (await (await caches.open(CACHE)).match(INDEX)) ?? appOffline()));
    event.waitUntil(navigation.then((r) => { if (r.ok) return warmShell(); }).catch(() => undefined));
    return;
  }
  if (!isAsset(path) && !STATIC.has(path)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(path);
    if (cached) return cached;
    const response = await fetch(publicRequest(path));
    if (response.ok && !response.headers.get('Content-Type')?.includes('text/html')) {
      await cache.put(path, response.clone());
    }
    return response;
  })());
});
