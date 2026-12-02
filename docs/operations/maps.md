# Maps (base tiles)

Both maps render the same component, `client/src/components/CenterMap.jsx`:

- the citizen **مراكز المساعدة** map;
- the staff dashboard map of the organization's centers.

The base-map provider is configured in one place,
`client/src/lib/map-tiles.js`. Markers, clusters, status colours, request
counts and the "nearest center" calculation do not depend on the tiles.
Location never leaves the browser.

## Default: OpenStreetMap Standard tiles

Used under the [OSMF tile usage policy](https://operations.osmfoundation.org/policies/tiles/):

| Policy requirement                                                                        | How MALAZ meets it                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browsers must send a valid `Referer`; no restrictive `Referrer-Policy` that suppresses it | Tile images use `referrerpolicy="strict-origin-when-cross-origin"` (origin only, e.g. `https://malaz.0xcode7.xyz/`, never the page path), and preview pages send the same policy.                                         |
| Exact canonical URL `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; HTTP prohibited     | This is the default. Configured URLs must be HTTPS and contain `{z}`, `{x}` and `{y}`, or they fall back to the default.                                                                                                  |
| Visible attribution linked to the copyright page                                          | "© OpenStreetMap contributors" in the map corner, linked to `/copyright`. Never hidden.                                                                                                                                   |
| No bulk download, prefetch or offline tile storage                                        | The service worker ignores every third-party request, so tiles are never cached, warmed or stored for offline use. Leaflet's look-ahead buffer is limited to one ring (`keepBuffer: 1`). There is no "save area" feature. |
| No `no-cache` request headers                                                             | None are set; browsers use the tiles' own caching headers.                                                                                                                                                                |

**Root cause of the "Access blocked" tiles (Dec 2026).** Preview pages sent
`Referrer-Policy: no-referrer`, so browsers sent tile requests **without a
Referer**. The policy forbids this, and such traffic may be blocked without
notice. The development server never sent that header, which is why maps
worked during development. The API keeps `no-referrer`, because it only
serves JSON.

## When tiles are unavailable

If the device is offline, or tile requests keep failing (at least 3 failures
and more failures than successes), a notice appears over the map. The
centers stay on the map, and the **عرض قائمة المراكز** button switches to the
list. The list works offline from the service-worker cache. If the map code
itself cannot load, `MapBoundary` shows the same notice.

A blocked tile served as an image with status 200 cannot be detected by the
browser. In that case check the policy points above first.

## Switching provider (build time, no code change)

```bash
VITE_MAP_TILE_URL='https://…/{z}/{x}/{y}.png' \
VITE_MAP_TILE_ATTRIBUTION='&copy; <a href="…">Provider</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' \
VITE_MAP_TILE_MAX_ZOOM=19 \
scripts/preview/start.sh --rebuild
```

If OpenStreetMap keeps refusing tiles despite compliance, use a legitimate
provider instead of working around the block. Options:

- a commercial OSM-based tile service with a free or paid plan;
- self-hosted tiles built from OpenStreetMap data.

Check, at the time you choose:

- the provider's current terms and free-tier quota;
- its required attribution;
- whether its API key can be restricted to the site's domain. A browser key
  is public by nature; keep it domain-restricted and out of Git (pass it
  through the build environment).
