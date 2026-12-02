import { describe, expect, it } from 'vitest';

import {
  isValidTileUrl,
  OSM_ATTRIBUTION,
  OSM_TILE_URL,
  resolveTileProvider,
} from './map-tiles.js';

describe('map tile provider (OSM tile usage policy)', () => {
  it('defaults to the canonical HTTPS OpenStreetMap URL with visible attribution', () => {
    const provider = resolveTileProvider({});
    expect(provider.url).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(provider.attribution).toContain('OpenStreetMap');
    expect(provider.attribution).toContain(
      'https://www.openstreetmap.org/copyright',
    );
    expect(provider.maxZoom).toBe(19);
  });

  it('lets tiles send an origin-only Referer and limits look-ahead', () => {
    const provider = resolveTileProvider({});
    expect(provider.referrerPolicy).toBe('strict-origin-when-cross-origin');
    expect(provider.keepBuffer).toBe(1);
  });

  it('accepts a configured HTTPS provider with its own attribution', () => {
    const provider = resolveTileProvider({
      VITE_MAP_TILE_URL: 'https://tiles.example.org/{z}/{x}/{y}.png',
      VITE_MAP_TILE_ATTRIBUTION: '&copy; Example, OpenStreetMap contributors',
      VITE_MAP_TILE_MAX_ZOOM: '17',
    });
    expect(provider).toMatchObject({
      url: 'https://tiles.example.org/{z}/{x}/{y}.png',
      attribution: '&copy; Example, OpenStreetMap contributors',
      maxZoom: 17,
      usingFallback: false,
    });
  });

  it.each([
    'http://tile.openstreetmap.org/{z}/{x}/{y}.png',
    'https://tile.example.org/tiles.png',
    'javascript:alert(1)//{z}{x}{y}',
    'not a url {z}{x}{y}',
  ])('rejects %s and falls back to OpenStreetMap', (url) => {
    expect(isValidTileUrl(url)).toBe(false);
    expect(resolveTileProvider({ VITE_MAP_TILE_URL: url })).toMatchObject({
      url: OSM_TILE_URL,
      attribution: OSM_ATTRIBUTION,
      usingFallback: true,
    });
  });

  it('never drops attribution for a custom provider', () => {
    expect(
      resolveTileProvider({
        VITE_MAP_TILE_URL: 'https://t.example.org/{z}/{x}/{y}.png',
      }).attribution,
    ).toBe(OSM_ATTRIBUTION);
  });

  it('ignores an out-of-range maximum zoom', () => {
    expect(resolveTileProvider({ VITE_MAP_TILE_MAX_ZOOM: '40' }).maxZoom).toBe(
      19,
    );
  });
});
