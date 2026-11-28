import { describe, expect, it } from 'vitest';

import {
  buildPrecacheName,
  CACHE_PREFIX,
  isCacheablePublicApiUrl,
  isSensitiveApiUrl,
  obsoleteMalazCaches,
  PRECACHE_PREFIX,
  PUBLIC_API_CACHE_NAME,
  pwaManifest,
} from './config.js';

describe('PWA configuration', () => {
  it('provides an installable Arabic RTL standalone manifest', () => {
    expect(pwaManifest).toMatchObject({
      lang: 'ar',
      dir: 'rtl',
      display: 'standalone',
      start_url: '/',
      scope: '/',
    });
    expect(pwaManifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(
      true,
    );
  });

  it('versions caches and limits public runtime caching', () => {
    const precacheName = buildPrecacheName([
      'assets/index-AbC123.js',
      'index.html',
    ]);
    expect(precacheName).toBe('malaz-precache-AbC123');
    expect(PRECACHE_PREFIX).toBe('malaz-precache-');
    expect(PUBLIC_API_CACHE_NAME).toMatch(/^malaz-public-api-v\d+$/);
    expect(precacheName.startsWith(CACHE_PREFIX)).toBe(true);
    expect(
      isCacheablePublicApiUrl(
        new URL('https://malaz.test/api/v1/guide'),
        'https://malaz.test',
      ),
    ).toBe(true);
    expect(
      isCacheablePublicApiUrl(
        new URL('https://malaz.test/api/v1/centers?page=1'),
        'https://malaz.test',
      ),
    ).toBe(true);
  });

  it('removes obsolete MALAZ caches without touching unrelated origins', () => {
    const currentPrecache = 'malaz-precache-current';
    expect(
      obsoleteMalazCaches(
        [
          currentPrecache,
          PUBLIC_API_CACHE_NAME,
          'malaz-precache-v0',
          'another-application-cache',
        ],
        currentPrecache,
      ),
    ).toEqual(['malaz-precache-v0']);
  });

  it('excludes request and tracking APIs from caches', () => {
    expect(
      isSensitiveApiUrl(new URL('https://malaz.test/api/v1/requests')),
    ).toBe(true);
    expect(
      isSensitiveApiUrl(new URL('https://malaz.test/api/v1/tracking/lookup')),
    ).toBe(true);
    expect(
      isCacheablePublicApiUrl(
        new URL('https://malaz.test/api/v1/requests'),
        'https://malaz.test',
      ),
    ).toBe(false);
  });
});
