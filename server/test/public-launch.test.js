import { describe, expect, it, vi } from 'vitest';

import { toCenterDto } from '../src/modules/centers/centers.dto.js';
import {
  defaultPhonePublic,
  isDemonstrationCenter,
  isMobileOnlyPhone,
} from '../src/modules/centers/center-classification.js';
import {
  createCenterSchema,
  updateCenterSchema,
} from '../src/modules/center-ownership/center-ownership.schemas.js';
import { publicRequestBodySchema } from '../src/modules/requests/requests.schemas.js';
import { createRequestsService } from '../src/modules/requests/requests.service.js';
import { passwordPolicyIssues } from '../src/security/password-policy.js';

describe('center classification (public launch safety)', () => {
  it('flags only the synthetic aid centers managed by ملاذ', () => {
    expect(
      isDemonstrationCenter({
        source: 'manual',
        managedBy: 'ملاذ',
        centerType: 'aid_center',
      }),
    ).toBe(true);
    for (const center of [
      { source: 'osm', managedBy: 'ملاذ', centerType: 'aid_center' },
      { source: 'manual', managedBy: 'other', centerType: 'aid_center' },
      { source: 'manual', managedBy: 'ملاذ', centerType: 'clinic' },
      { source: 'staff', managedBy: 'ملاذ', centerType: 'aid_center' },
    ])
      expect(isDemonstrationCenter(center)).toBe(false);
  });

  it('hides OpenStreetMap phones made only of mobile numbers', () => {
    for (const phone of [
      '01001234567',
      '+201112345678',
      '0020 122 345 6789',
      '01501234567; 01001234567',
    ])
      expect(isMobileOnlyPhone(phone)).toBe(true);
    for (const phone of [
      '0233334444',
      '0233334444; 01001234567',
      '19999',
      '',
      null,
    ])
      expect(isMobileOnlyPhone(phone)).toBe(false);
    expect(defaultPhonePublic({ source: 'osm', phoneRaw: '01001234567' })).toBe(
      false,
    );
    expect(
      defaultPhonePublic({ source: 'manual', phoneRaw: '01001234567' }),
    ).toBe(true);
  });

  it('never returns an unpublished phone in the public DTO', () => {
    const base = {
      id: 'c',
      name: 'n',
      centerType: 'clinic',
      latitude: '30',
      longitude: '31',
      governorate: 'g',
      city: 'c',
      phoneRaw: '01001234567',
      managedBy: null,
      source: 'osm',
      operationalStatus: 'active',
      statusNote: null,
      statusUpdatedAt: new Date(0),
    };
    expect(toCenterDto({ ...base, phonePublic: false }).phone).toBeNull();
    expect(toCenterDto({ ...base, phonePublic: true }).phone).toBe(
      '01001234567',
    );
  });
});

describe('center management validation', () => {
  const valid = {
    name: 'مركز',
    type: 'aid_center',
    governorate: 'الجيزة',
    city: 'الدقي',
    latitude: 30.0380001,
    longitude: 31.211,
  };

  it('accepts Egyptian coordinates and governorates only', () => {
    expect(createCenterSchema.parse(valid)).toMatchObject({
      latitude: 30.038,
      phone: null,
      phonePublic: true,
      managedBy: null,
    });
    for (const patch of [
      { governorate: 'Paris' },
      { latitude: 48.85 },
      { longitude: 2.35 },
      { latitude: Number.NaN },
      { phone: 'call me' },
      { type: 'warehouse' },
      { isDemonstration: true },
    ])
      expect(createCenterSchema.safeParse({ ...valid, ...patch }).success).toBe(
        false,
      );
  });

  it('requires a version, a reason and a change for edits', () => {
    const version = new Date().toISOString();
    expect(
      updateCenterSchema.safeParse({
        city: 'x',
        expectedUpdatedAt: version,
        reason: 'r',
      }).success,
    ).toBe(true);
    for (const body of [
      { city: 'x', reason: 'r' },
      { city: 'x', expectedUpdatedAt: version },
      { expectedUpdatedAt: version, reason: 'r' },
    ])
      expect(updateCenterSchema.safeParse(body).success).toBe(false);
  });
});

describe('pending-triage requests', () => {
  it('accepts a public request without a center', () => {
    expect(publicRequestBodySchema.parse({ text: 'x' }).center_id).toBeNull();
    expect(
      publicRequestBodySchema.parse({ center_id: null, text: 'x' }).center_id,
    ).toBeNull();
    expect(
      publicRequestBodySchema.safeParse({ center_id: 'demo', text: 'x' })
        .success,
    ).toBe(false);
  });

  function serviceWith(current) {
    const transaction = {
      findActiveStaff: vi.fn().mockResolvedValue({ id: 'staff' }),
      findMutationState: vi.fn().mockResolvedValue(current),
      updateStatusIfCurrent: vi.fn().mockResolvedValue({ count: 1 }),
      createStatusHistory: vi.fn(),
    };
    const repository = {
      transaction: vi.fn((operation) => operation(transaction)),
    };
    return {
      transaction,
      service: createRequestsService(repository, {
        authorize: async () => {},
        aiService: { assessRequest: vi.fn() },
        idempotencyService: { prepare: vi.fn(), replay: vi.fn() },
        trackingKeyProvider: () => ({ keyVersion: 1, key: Buffer.alloc(32) }),
      }),
    };
  }
  const platform = { staffUserId: 'staff', platformAdmin: true };

  it('cannot be accepted before it is routed to a center', async () => {
    const { service, transaction } = serviceWith({
      id: 'r',
      status: 'new',
      centerId: null,
      center: null,
    });
    await expect(
      service.changeStatus({
        id: 'r',
        nextStatus: 'in_review',
        actor: platform,
      }),
    ).rejects.toMatchObject({ code: 'CENTER_ASSIGNMENT_REQUIRED' });
    expect(transaction.updateStatusIfCurrent).not.toHaveBeenCalled();
  });

  it('can be rejected, and reopens into triage', async () => {
    const { service, transaction } = serviceWith({
      id: 'r',
      status: 'rejected',
      centerId: null,
      center: null,
    });
    const result = await service.reopen({
      id: 'r',
      reason: 'again',
      actor: platform,
    });
    expect(result.status).toBe('new');
    expect(transaction.updateStatusIfCurrent).toHaveBeenCalledWith(
      'r',
      'rejected',
      'new',
      { amountSpent: null },
    );
  });
});

describe('staff password policy', () => {
  it('requires 12 characters and refuses common or username-based passwords', () => {
    expect(passwordPolicyIssues('river lantern 42')).toEqual([]);
    expect(passwordPolicyIssues('short')).toHaveLength(1);
    expect(passwordPolicyIssues('password1234')).toContain(
      'Password is too common',
    );
    expect(passwordPolicyIssues('١٢٣٤٥٦٧٨٩٠١٢')).toContain(
      'Password is too common',
    );
    expect(
      passwordPolicyIssues('my-ops.admin-password', { username: 'ops.admin' }),
    ).toContain('Password must not contain the username');
    expect(passwordPolicyIssues('x'.repeat(257)).join()).toMatch(/at most/);
  });
});
