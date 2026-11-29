import { describe, expect, it } from 'vitest';

import {
  canChangeCenterStatus,
  NGO_ADMIN_CENTER_STATUS_APPROVED,
} from '../src/modules/center-ownership/center-status.policy.js';

const orgA = '11111111-1111-4111-8111-111111111111';
const orgB = '22222222-2222-4222-8222-222222222222';
const ownedByA = { id: 'c1', organizationId: orgA };
const unowned = { id: 'c2', organizationId: null };
const actor = (role, organizationId = orgA) => ({
  platformAdmin: false,
  organizations: [{ id: organizationId, role }],
});
const admin = { platformAdmin: true, organizations: [] };

describe('center status policy gate', () => {
  it('is not activated without explicit business approval', () => {
    expect(NGO_ADMIN_CENTER_STATUS_APPROVED).toBe(false);
  });

  describe('current behavior (not approved)', () => {
    it('allows only platform administrators', () => {
      expect(canChangeCenterStatus(admin, ownedByA)).toBe(true);
      expect(canChangeCenterStatus(admin, unowned)).toBe(true);
      for (const role of ['ngo_admin', 'ngo_operator', 'ngo_viewer'])
        expect(canChangeCenterStatus(actor(role), ownedByA)).toBe(false);
    });
  });

  describe('proposed behavior (once approved)', () => {
    const approved = { ngoAdminApproved: true };

    it('lets an NGO admin change only centers their organization owns', () => {
      expect(
        canChangeCenterStatus(actor('ngo_admin'), ownedByA, approved),
      ).toBe(true);
      expect(
        canChangeCenterStatus(actor('ngo_admin', orgB), ownedByA, approved),
      ).toBe(false);
      expect(canChangeCenterStatus(actor('ngo_admin'), unowned, approved)).toBe(
        false,
      );
    });

    it('never lets operators or viewers change center status', () => {
      expect(
        canChangeCenterStatus(actor('ngo_operator'), ownedByA, approved),
      ).toBe(false);
      expect(
        canChangeCenterStatus(actor('ngo_viewer'), ownedByA, approved),
      ).toBe(false);
    });

    it('uses the admin role in the owning organization, not any admin role', () => {
      const mixed = {
        platformAdmin: false,
        organizations: [
          { id: orgA, role: 'ngo_viewer' },
          { id: orgB, role: 'ngo_admin' },
        ],
      };
      expect(canChangeCenterStatus(mixed, ownedByA, approved)).toBe(false);
    });

    it('still allows platform administrators everywhere', () => {
      expect(canChangeCenterStatus(admin, unowned, approved)).toBe(true);
    });
  });
});
