// Raster tile provider for every map in the app (citizen centers map and
// staff dashboard map both render CenterMap, which reads this module).
//
// Default: OpenStreetMap Standard tiles, used per the OSMF tile usage policy
// (https://operations.osmfoundation.org/policies/tiles/):
// - the exact canonical HTTPS URL, no a/b/c subdomains;
// - a valid Referer: browsers must not be stopped from sending it, so tile
//   images use `strict-origin-when-cross-origin` (origin only, never the
//   page path);
// - visible attribution linked to the copyright page;
// - interactive viewing only: no bulk download, prefetch or offline tile
//   storage (the service worker never caches third-party requests), and a
//   small look-ahead buffer.
//
// Another provider can be configured at build time, without code changes:
//   VITE_MAP_TILE_URL          https URL with {z}, {x}, {y}
//   VITE_MAP_TILE_ATTRIBUTION  HTML attribution required by that provider
//   VITE_MAP_TILE_MAX_ZOOM     provider's maximum zoom (default 19)
// An invalid configuration falls back to OpenStreetMap.

export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const TILE_REFERRER_POLICY = 'strict-origin-when-cross-origin';

export function isValidTileUrl(url) {
  if (typeof url !== 'string') return false;
  if (!/\{z\}/.test(url) || !/\{x\}/.test(url) || !/\{y\}/.test(url))
    return false;
  try {
    const parsed = new URL(
      url.replace('{z}', '0').replace('{x}', '0').replace('{y}', '0'),
    );
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function resolveTileProvider(env = import.meta.env ?? {}) {
  const custom = env.VITE_MAP_TILE_URL;
  const useCustom =
    custom !== undefined && custom !== '' && isValidTileUrl(custom);
  const maxZoom = Number.parseInt(env.VITE_MAP_TILE_MAX_ZOOM ?? '', 10);
  return {
    url: useCustom ? custom : OSM_TILE_URL,
    // A custom provider must bring its own attribution; never show none.
    attribution:
      useCustom && env.VITE_MAP_TILE_ATTRIBUTION
        ? env.VITE_MAP_TILE_ATTRIBUTION
        : OSM_ATTRIBUTION,
    maxZoom:
      Number.isInteger(maxZoom) && maxZoom >= 1 && maxZoom <= 22 ? maxZoom : 19,
    referrerPolicy: TILE_REFERRER_POLICY,
    // Look-ahead limited to one ring of tiles around the view.
    keepBuffer: 1,
    usingFallback: custom !== undefined && custom !== '' && !useCustom,
  };
}

export const tileProvider = resolveTileProvider();
