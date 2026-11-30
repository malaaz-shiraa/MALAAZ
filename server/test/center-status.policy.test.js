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

describe('approved center status policy', () => {
  it('is activated by explicit business approval', () => {
    expect(NGO_ADMIN_CENTER_STATUS_APPROVED).toBe(true);
  });

  it('allows platform administrators on every center', () => {
    expect(canChangeCenterStatus(admin, ownedByA)).toBe(true);
    expect(canChangeCenterStatus(admin, unowned)).toBe(true);
  });

  it('lets an NGO admin change only centers their organization owns', () => {
    expect(canChangeCenterStatus(actor('ngo_admin'), ownedByA)).toBe(true);
    expect(canChangeCenterStatus(actor('ngo_admin', orgB), ownedByA)).toBe(
      false,
    );
    expect(canChangeCenterStatus(actor('ngo_admin'), unowned)).toBe(false);
  });

  it('never lets operators or viewers change center status', () => {
    expect(canChangeCenterStatus(actor('ngo_operator'), ownedByA)).toBe(false);
    expect(canChangeCenterStatus(actor('ngo_viewer'), ownedByA)).toBe(false);
  });

  it('uses the admin role in the owning organization, not any admin role', () => {
    const mixed = {
      platformAdmin: false,
      organizations: [
        { id: orgA, role: 'ngo_viewer' },
        { id: orgB, role: 'ngo_admin' },
      ],
    };
    expect(canChangeCenterStatus(mixed, ownedByA)).toBe(false);
  });

  it('denies missing actors or centers', () => {
    expect(canChangeCenterStatus(null, ownedByA)).toBe(false);
    expect(canChangeCenterStatus(admin, null)).toBe(false);
  });

  it('falls back to platform-admin only when approval is withdrawn', () => {
    expect(
      canChangeCenterStatus(actor('ngo_admin'), ownedByA, {
        ngoAdminApproved: false,
      }),
    ).toBe(false);
  });
});
