import { describe, expect, it } from 'vitest';

import {
  buildPrecacheName,
  CACHE_PREFIX,
  isCacheablePublicApiUrl,
  isSensitiveApiUrl,
  isStorableResponse,
  obsoleteMalazCaches,
  PRECACHE_PREFIX,
  PUBLIC_API_CACHE_NAME,
  publicApiUrls,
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

  it('caches only public guide and center resources, never staff views', () => {
    const origin = 'https://malaz.test';
    const cacheable = (path) =>
      isCacheablePublicApiUrl(new URL(path, origin), origin);
    expect(cacheable('/api/v1/guide')).toBe(true);
    expect(cacheable('/api/v1/guide/first-aid-burns')).toBe(true);
    expect(cacheable('/api/v1/centers?page=2&pageSize=100')).toBe(true);
    expect(cacheable('/api/v1/assignment-locations?page=1&pageSize=500')).toBe(
      true,
    );
    expect(
      cacheable('/api/v1/centers/0a000000-0000-4000-8000-000000000001'),
    ).toBe(true);
    expect(
      cacheable('/api/v1/centers/0a000000-0000-4000-8000-000000000001/status'),
    ).toBe(false);
    expect(cacheable('/api/v1/dashboard/centers')).toBe(false);
    expect(cacheable('/api/v1/admin/centers')).toBe(false);
    expect(cacheable('/api/v1/stats/public')).toBe(false);
    expect(cacheable('/api/v1/donations')).toBe(false);
    expect(
      isCacheablePublicApiUrl(
        new URL('https://evil.test/api/v1/guide'),
        origin,
      ),
    ).toBe(false);
    for (const path of [
      '/api/v1/centers/x/status',
      '/api/v1/admin/staff',
      '/api/v1/dashboard/summary',
      '/api/v1/dashboard/finance',
      '/api/v1/auth/me',
      // Financial data is always fetched fresh, never kept offline.
      '/api/v1/donations',
      '/api/v1/stats/public',
      '/api/v1/stats/shortages',
    ])
      expect(isSensitiveApiUrl(new URL(path, origin))).toBe(true);
    expect(isSensitiveApiUrl(new URL('/api/v1/centers', origin))).toBe(false);
  });

  it('never stores private or no-store responses', () => {
    const response = (headers, status = 200) =>
      new Response('{}', {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      });
    expect(isStorableResponse(response({ 'cache-control': 'no-cache' }))).toBe(
      true,
    );
    expect(isStorableResponse(response({}))).toBe(true);
    expect(isStorableResponse(response({ 'cache-control': 'no-store' }))).toBe(
      false,
    );
    expect(
      isStorableResponse(response({ 'cache-control': 'private, max-age=60' })),
    ).toBe(false);
    expect(isStorableResponse(response({}, 500))).toBe(false);
    expect(
      isStorableResponse(
        new Response('<html>', { headers: { 'content-type': 'text/html' } }),
      ),
    ).toBe(false);
  });

  it('warms exactly the URLs the pages request', () => {
    const asClient = (parameters) =>
      `/api/v1/centers?${new URLSearchParams(parameters)}`;
    expect(publicApiUrls.centersPage(3)).toBe(
      asClient({ page: '3', pageSize: '100' }),
    );
    expect(publicApiUrls.activeAidCenters()).toBe(
      asClient({ type: 'aid_center', status: 'active', pageSize: '100' }),
    );
    expect(publicApiUrls.guideArticle('a b')).toBe('/api/v1/guide/a%20b');
    expect(publicApiUrls.assignmentLocations()).toBe(
      '/api/v1/assignment-locations?page=1&pageSize=500',
    );
  });
});
