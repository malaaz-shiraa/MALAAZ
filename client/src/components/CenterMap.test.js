import { describe, expect, it } from 'vitest';

import { DEFAULT_TILE_URL, OSM_ATTRIBUTION } from './CenterMap.jsx';

describe('map tile policy configuration', () => {
  it('uses HTTPS OpenStreetMap tiles with visible contributor attribution', () => {
    expect(DEFAULT_TILE_URL).toBe(
      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    );
    expect(OSM_ATTRIBUTION).toContain('OpenStreetMap');
    expect(OSM_ATTRIBUTION).toContain('/copyright');
  });
});
