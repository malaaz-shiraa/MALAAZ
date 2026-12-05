import { describe, expect, it } from 'vitest';

import {
  assignmentGovernorates,
  filterAssignmentLocations,
  normalizeLocationSearch,
} from './assignment-locations.js';

const locations = [
  {
    id: '1',
    name: 'مستشفى النور',
    type: 'hospital',
    governorate: 'القاهرة',
    city: 'مدينة نصر',
  },
  {
    id: '2',
    name: 'عيادة الأمل',
    type: 'clinic',
    governorate: 'الجيزة',
    city: 'الدقي',
  },
  {
    id: '3',
    name: 'نقطة مياه السلام',
    type: 'water_point',
    governorate: 'القاهرة',
    city: 'السلام',
  },
  {
    id: '4',
    name: 'مركز ملاذ',
    type: 'aid_center',
    governorate: 'الإسكندرية',
    city: 'المنتزه',
  },
];

describe('assignment location filters', () => {
  it('searches by name, category label, and governorate', () => {
    expect(
      filterAssignmentLocations(locations, { search: 'النور' }),
    ).toHaveLength(1);
    expect(filterAssignmentLocations(locations, { search: 'عيادة' })).toEqual([
      locations[1],
    ]);
    expect(
      filterAssignmentLocations(locations, { search: 'القاهرة' }),
    ).toHaveLength(2);
  });

  it('supports English categories, Arabic variations, whitespace, and digits', () => {
    expect(
      filterAssignmentLocations(locations, { search: ' hospital ' }),
    ).toEqual([locations[0]]);
    expect(filterAssignmentLocations(locations, { search: 'عياده' })).toEqual([
      locations[1],
    ]);
    expect(normalizeLocationSearch('  أمل  ١٢  ')).toBe('امل 12');
  });

  it('combines category and governorate filters', () => {
    expect(
      filterAssignmentLocations(locations, {
        type: 'water_point',
        governorate: 'القاهرة',
      }),
    ).toEqual([locations[2]]);
  });

  it('returns distinct sorted governorates', () => {
    expect(assignmentGovernorates(locations)).toEqual([
      'الإسكندرية',
      'الجيزة',
      'القاهرة',
    ]);
  });
});
