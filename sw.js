/* Araragi Gallery — service worker
   هر بار فایل‌های shell رو تغییر دادی، VERSION رو بالا ببر. */
const VERSION = 'v1';
const SHELL   = `araragi-shell-${VERSION}`;
const IMGS    = `araragi-img-${VERSION}`;
const API     = `araragi-api-${VERSION}`;

const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(SHELL).then((c) =>
      Promise.all(PRECACHE.map((url) =>
        c.add(url).catch((err) => console.warn('[sw] precache miss:', url, err))
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => ![SHELL, IMGS, API].includes(k)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

const MEDIA_PROXIES = new Set(['wsrv.nl', 'images.weserv.nl', 'cdn.donmai.us']);
const CORS_PROXIES  = new Set(['api.allorigins.win', 'corsproxy.io', 'api.codetabs.com']);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 1) Danbooru API → network-first (تازه‌ترین داده، آفلاین از کش)
  if (url.hostname === 'danbooru.donmai.us') {
    if (url.pathname.endsWith('.json') || url.pathname.startsWith('/explore/')) {
      e.respondWith(networkFirst(req, API));
      return;
    }
    // ویدیوها کش نشن (حجم بالا)
    if (/\.(mp4|webm)(\?|$)/i.test(url.pathname)) return;
    // تصاویر دانبورو → cache-first
    e.respondWith(cacheFirst(req, IMGS));
    return;
  }

  // 2) پروکسی‌های مدیا → cache-first
  if (MEDIA_PROXIES.has(url.hostname)) {
    e.respondWith(cacheFirst(req, IMGS));
    return;
  }

  // 3) CORS proxyها (هم برای API، هم برای تصویر استفاده می‌شن)
  if (CORS_PROXIES.has(url.hostname)) {
    let target = url.searchParams.get('url') || url.searchParams.get('quest') || '';
    if (!target) { try { target = decodeURIComponent(url.search.slice(1)); } catch (err) {} }
    if (target.includes('danbooru.donmai.us') &&
        (target.includes('.json') || target.includes('/explore/'))) {
      e.respondWith(networkFirst(req, API));
      return;
    }
    // پیش‌فرض: تصویر
    e.respondWith(cacheFirst(req, IMGS));
    return;
  }

  // 4) shell (همین اوریجین) → cache-first
  if (url.origin === self.location.origin) {
    e.respondWith(cacheFirst(req, SHELL));
    return;
  }
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      try { await cache.put(req, res.clone()); } catch (err) {}
    }
    return res;
  } catch (err) {
    return Response.error();
  }
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      try { await cache.put(req, res.clone()); } catch (err) {}
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    // پاسخ خالی تا UI نشکنه
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
}
