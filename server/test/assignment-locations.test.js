import request from 'supertest';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';

import { createAssignmentLocationsRepository } from '../src/modules/assignment-locations/assignment-locations.repository.js';
import { createAssignmentLocationsRouter } from '../src/modules/assignment-locations/assignment-locations.routes.js';
import { createAssignmentLocationsService } from '../src/modules/assignment-locations/assignment-locations.service.js';

const row = (id, centerType, operationalStatus = 'active') => ({
  id,
  name: `Location ${id}`,
  centerType,
  latitude: '30.000000',
  longitude: '31.000000',
  governorate: 'القاهرة',
  city: 'القاهرة',
  phoneRaw: null,
  phonePublic: true,
  source: 'osm',
  managedBy: null,
  operationalStatus,
  statusNote: null,
  statusUpdatedAt: new Date('2026-12-04T00:00:00Z'),
  isDemonstration: false,
  organizationId: null,
});

describe('unified assignment locations', () => {
  it('returns every category and preserves operational status', async () => {
    const rows = [
      row('1', 'aid_center'),
      row('2', 'hospital'),
      row('3', 'clinic', 'damaged'),
      row('4', 'water_point', 'permanently_unavailable'),
    ];
    const prisma = {
      center: {
        count: vi.fn().mockResolvedValue(rows.length),
        findMany: vi.fn().mockResolvedValue(rows),
      },
    };
    const service = createAssignmentLocationsService(
      createAssignmentLocationsRepository(prisma),
    );

    await expect(
      service.list({ page: 1, pageSize: 500 }),
    ).resolves.toMatchObject({
      data: [
        { type: 'aid_center', operationalStatus: 'active' },
        { type: 'hospital', operationalStatus: 'active' },
        { type: 'clinic', operationalStatus: 'damaged' },
        { type: 'water_point', operationalStatus: 'permanently_unavailable' },
      ],
      meta: { total: 4 },
    });
    expect(prisma.center.findMany.mock.calls[0][0].where).toEqual({});
  });

  it('exposes the same service through the public API', async () => {
    const service = {
      list: vi.fn().mockResolvedValue({
        data: [row('1', 'hospital')],
        meta: { page: 1, pageSize: 500, total: 1, totalPages: 1 },
      }),
    };
    const app = express();
    app.use(
      '/api/v1/assignment-locations',
      createAssignmentLocationsRouter(service),
    );

    const response = await request(app).get(
      '/api/v1/assignment-locations?page=1&pageSize=500',
    );
    expect(response.status).toBe(200);
    expect(response.body.meta.total).toBe(1);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 500 }),
    );
  });
});
