export const PRECACHE_PREFIX = 'malaz-precache-';
// v3: assignment eligibility now includes every verified active operational
// location. Drop v2 so an offline copy cannot keep showing the old empty
// aid-center-only result after this production fix.
export const PUBLIC_API_CACHE_NAME = 'malaz-public-api-v3';
export const CACHE_PREFIX = 'malaz-';

export function buildPrecacheName(urls) {
  const entry = urls.find((url) => /(^|\/)assets\/index-[\w-]+\.js$/.test(url));
  const version = entry?.match(/index-([\w-]+)\.js$/)?.[1] ?? 'fallback-v1';
  return `${PRECACHE_PREFIX}${version}`;
}

export const pwaManifest = {
  id: '/',
  name: 'ملاذ للمساعدات الإنسانية',
  short_name: 'ملاذ',
  description: 'الوصول إلى المساعدة ومعلومات الطوارئ وقت الأزمات',
  lang: 'ar',
  dir: 'rtl',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait-primary',
  theme_color: '#0f766e',
  background_color: '#f7f8f4',
  categories: ['medical', 'utilities', 'government'],
  // Generated from icons/malaz.svg by scripts/generate-icons.mjs.
  icons: [
    {
      src: '/icons/icon-192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/icons/icon-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/icons/icon-maskable-192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/icon-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/malaz-icon.svg',
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any',
    },
  ],
};

// Public, non-personal API content that may be kept for offline use: the
// guide and the center list, plus a single guide article or center. Nothing
// deeper (e.g. /api/v1/centers/:id/status, a staff view) is ever cached.
const PUBLIC_API_PATH =
  /^\/api\/v1\/(?:guide|centers|assignment-locations)(?:\/[A-Za-z0-9_-]+)?$/;

export function isCacheablePublicApiUrl(url, origin) {
  return url.origin === origin && PUBLIC_API_PATH.test(url.pathname);
}

// Requests the service worker must never answer from or write to a cache.
export function isSensitiveApiUrl(url) {
  return (
    /^\/api\/v1\/(?:requests|tracking|auth|admin|dashboard|donations|stats)(?:\/|$)/.test(
      url.pathname,
    ) || /^\/api\/v1\/centers\/[^/]+\/.+/.test(url.pathname)
  );
}

// Responses the server marks as private are never stored, whatever the URL.
export function isStorableResponse(response) {
  const cacheControl = response.headers.get('cache-control') ?? '';
  const contentType = response.headers.get('content-type') ?? '';
  return (
    response.ok &&
    contentType.includes('application/json') &&
    !/(?:^|,)\s*(?:no-store|private)\b/i.test(cacheControl)
  );
}

// URLs the pages request for offline-capable public content. The service
// worker warms exactly these at install, so the cache keys always match.
export const CENTER_PAGE_SIZE = 100;
export const publicApiUrls = {
  guide: () => '/api/v1/guide',
  guideArticle: (id) => `/api/v1/guide/${encodeURIComponent(id)}`,
  centersPage: (page) =>
    `/api/v1/centers?page=${page}&pageSize=${CENTER_PAGE_SIZE}`,
  activeAidCenters: () =>
    `/api/v1/centers?type=aid_center&status=active&pageSize=${CENTER_PAGE_SIZE}`,
  assignmentLocations: () => '/api/v1/assignment-locations?page=1&pageSize=500',
};

export function obsoleteMalazCaches(keys, currentPrecacheName) {
  return keys.filter(
    (key) =>
      key.startsWith(CACHE_PREFIX) &&
      ![currentPrecacheName, PUBLIC_API_CACHE_NAME].includes(key),
  );
}
