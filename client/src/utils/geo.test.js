import { describe, expect, it } from 'vitest';

import {
  distanceInKilometers,
  findNearestActiveAidCenter,
  formatDistance,
} from './geo.js';

const location = (latitude, longitude) => ({ latitude, longitude });
const center = (id, type, operationalStatus, latitude, longitude) => ({
  id,
  type,
  operationalStatus,
  location: location(latitude, longitude),
});

describe('center geolocation utilities', () => {
  it('calculates stable local distances', () => {
    expect(
      distanceInKilometers(location(30.0444, 31.2357), location(30.05, 31.24)),
    ).toBeGreaterThan(0.7);
    expect(formatDistance(0.42)).toBe('420 متر');
    expect(formatDistance(3.46)).toBe('3.5 كم');
  });

  it('selects only the nearest active aid center', () => {
    const centers = [
      center('hospital', 'hospital', 'active', 30.001, 31.001),
      center('closed', 'aid_center', 'damaged', 30.002, 31.002),
      center('far', 'aid_center', 'active', 30.2, 31.2),
      center('nearest', 'aid_center', 'active', 30.01, 31.01),
    ];
    expect(
      findNearestActiveAidCenter(centers, location(30, 31)).center.id,
    ).toBe('nearest');
  });
});
