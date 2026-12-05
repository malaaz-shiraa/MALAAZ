import {
  buildPrecacheName,
  isCacheablePublicApiUrl,
  isSensitiveApiUrl,
  isStorableResponse,
  obsoleteMalazCaches,
  PUBLIC_API_CACHE_NAME,
  publicApiUrls,
} from './pwa/config.js';

const PRECACHE_URLS = self.__WB_MANIFEST.map((entry) =>
  typeof entry === 'string' ? entry : entry.url,
);
const PRECACHE_NAME = buildPrecacheName(PRECACHE_URLS);

async function warm(url) {
  const request = new Request(url);
  const response = await fetch(request);
  await cachePublicResponse(request, response);
  return response.ok ? response.clone().json() : null;
}

// The plan: the guide, the emergency numbers (in the app bundle) and the
// centers are stored as soon as the site first opens, so they work offline.
// Every step is best-effort: installation succeeds even when the API is down.
async function warmOfflineContent() {
  const settle = (promise) => promise.catch(() => null);
  const [guide, firstCentersPage] = await Promise.all([
    settle(warm(publicApiUrls.guide())),
    settle(warm(publicApiUrls.centersPage(1))),
    settle(warm(publicApiUrls.activeAidCenters())),
    settle(warm(publicApiUrls.assignmentLocations())),
  ]);
  const articles = (guide?.data ?? []).map((article) =>
    settle(warm(publicApiUrls.guideArticle(article.id))),
  );
  const totalPages = Math.min(firstCentersPage?.meta?.totalPages ?? 1, 20);
  const centerPages = Array.from({ length: totalPages - 1 }, (_, index) =>
    settle(warm(publicApiUrls.centersPage(index + 2))),
  );
  await Promise.all([...articles, ...centerPages]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(PRECACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
      warmOfflineContent(),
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
  if (isStorableResponse(response)) {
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

  // Third-party requests (notably map tiles) go straight to the network:
  // never cached, prefetched or stored for offline use (OSM tile policy).
  if (url.origin !== self.location.origin) return;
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
