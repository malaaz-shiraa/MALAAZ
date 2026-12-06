import { describe, expect, it, vi } from 'vitest';

import { createRequestsRepository } from '../src/modules/requests/requests.repository.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';

describe('request assignment locations', () => {
  it('lists every verified active category with unified eligibility filters', async () => {
    const rows = [
      { id: '1', centerType: 'hospital', operationalStatus: 'active' },
      { id: '2', centerType: 'clinic', operationalStatus: 'damaged' },
      {
        id: '3',
        centerType: 'water_point',
        operationalStatus: 'permanently_unavailable',
      },
      { id: '4', centerType: 'aid_center', operationalStatus: 'active' },
    ];
    const client = { center: { findMany: vi.fn().mockResolvedValue(rows) } };
    const repository = createRequestsRepository(client);

    await expect(repository.listEligibleCenters()).resolves.toEqual(rows);
    expect(client.center.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isDemonstration: false,
          verificationStatus: 'verified',
          operationalStatus: 'active',
          governorate: { not: '' },
          city: { not: '' },
        },
      }),
    );
  });

  it('keeps organization scoping and exposes category as type', async () => {
    const organizationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const repository = {
      findMutationState: vi.fn().mockResolvedValue({
        id: 'request',
        center: { organizationId },
      }),
      listEligibleCenters: vi.fn().mockResolvedValue([
        {
          id: 'location',
          centerType: 'hospital',
          verificationStatus: 'verified',
          supportedNeedTypes: ['medical'],
          operationalStatus: 'active',
          organizationId,
        },
      ]),
    };
    const service = createRequestsService(repository, {
      authorize: vi.fn(),
    });
    const actor = { platformAdmin: false };

    await expect(
      service.listEligibleCenters('request', actor),
    ).resolves.toEqual([
      {
        id: 'location',
        type: 'hospital',
        verificationStatus: 'verified',
        supportedNeedTypes: ['medical'],
        operationalStatus: 'active',
        organizationId,
      },
    ]);
    expect(repository.listEligibleCenters).toHaveBeenCalledWith(organizationId);
  });
});
