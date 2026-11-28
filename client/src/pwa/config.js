export const PRECACHE_PREFIX = 'malaz-precache-';
export const PUBLIC_API_CACHE_NAME = 'malaz-public-api-v1';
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
  icons: [
    {
      src: '/icons/malaz.svg',
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any',
    },
    {
      src: '/icons/malaz-maskable.svg',
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'maskable',
    },
  ],
};

export function isCacheablePublicApiUrl(url, origin) {
  return (
    url.origin === origin &&
    (url.pathname.startsWith('/api/v1/guide') ||
      url.pathname.startsWith('/api/v1/centers'))
  );
}

export function isSensitiveApiUrl(url) {
  return (
    url.pathname.startsWith('/api/v1/requests') ||
    url.pathname.startsWith('/api/v1/tracking')
  );
}

export function obsoleteMalazCaches(keys, currentPrecacheName) {
  return keys.filter(
    (key) =>
      key.startsWith(CACHE_PREFIX) &&
      ![currentPrecacheName, PUBLIC_API_CACHE_NAME].includes(key),
  );
}
