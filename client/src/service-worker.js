import {
  buildPrecacheName,
  isCacheablePublicApiUrl,
  isSensitiveApiUrl,
  obsoleteMalazCaches,
  PUBLIC_API_CACHE_NAME,
} from './pwa/config.js';

const PRECACHE_URLS = self.__WB_MANIFEST.map((entry) =>
  typeof entry === 'string' ? entry : entry.url,
);
const PRECACHE_NAME = buildPrecacheName(PRECACHE_URLS);

async function warmEmergencyGuide() {
  try {
    const request = new Request('/api/v1/guide');
    const response = await fetch(request);
    await cachePublicResponse(request, response);
  } catch {
    // Installation must still succeed when the API is temporarily unavailable.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(PRECACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
      warmEmergencyGuide(),
    ]),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            obsoleteMalazCaches(keys, PRECACHE_NAME).map((key) =>
              caches.delete(key),
            ),
          ),
        ),
      self.clients.claim(),
    ]),
  );
});

async function cachePublicResponse(request, response) {
  const contentType = response.headers.get('content-type') ?? '';
  if (response.ok && contentType.includes('application/json')) {
    const cache = await caches.open(PUBLIC_API_CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

async function publicApiNetworkFirst(request) {
  try {
    return await cachePublicResponse(request, await fetch(request));
  } catch {
    const cached = await caches.match(request, { ignoreVary: true });
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set('X-Malaz-Cache', 'stale');
      return new Response(cached.body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    }
    throw new Error('PUBLIC_CONTENT_UNAVAILABLE_OFFLINE');
  }
}

async function navigationNetworkFirst(request) {
  try {
    return await fetch(request);
  } catch {
    const precache = await caches.open(PRECACHE_NAME);
    return (
      (await precache.match('/index.html', { ignoreVary: true })) ??
      (await precache.match('/', { ignoreVary: true })) ??
      (await precache.match('/offline.html', { ignoreVary: true }))
    );
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (isSensitiveApiUrl(url)) return;

  if (isCacheablePublicApiUrl(url, self.location.origin)) {
    event.respondWith(publicApiNetworkFirst(request));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(navigationNetworkFirst(request));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches
        .open(PRECACHE_NAME)
        .then((cache) => cache.match(request, { ignoreVary: true }))
        .then((hit) => hit ?? fetch(request)),
    );
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag !== 'malaz-sync-requests') return;
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) =>
        clients.forEach((client) =>
          client.postMessage({ type: 'MALAZ_SYNC_REQUESTS' }),
        ),
      ),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
