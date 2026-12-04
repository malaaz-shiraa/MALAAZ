import { createHmac } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import {
  createTrackingService,
  orderStatusHistory,
} from '../src/modules/tracking/tracking.service.js';
import { normalizeTrackingCode } from '../src/security/tracking-code.js';

const key = 'k'.repeat(32);
const code = 'MZ-0123-4567-89AB';
const digest = createHmac('sha256', key)
  .update(normalizeTrackingCode(code))
  .digest();
const at = (iso) => new Date(iso);
const center = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'مركز ملاذ',
  city: 'القاهرة',
  governorate: 'القاهرة',
  operationalStatus: 'active',
  // Fields a careless repository change might add must never leak.
  organizationId: 'org-secret',
  managedBy: 'internal',
};

function serviceFor(record) {
  return createTrackingService(
    { findCandidate: vi.fn().mockResolvedValue(record) },
    { keyProvider: () => [{ keyVersion: 1, formatVersion: 2, key }] },
  );
}
const base = (overrides = {}) => ({
  trackingCodeDigest: digest,
  trackingHmacKeyVersion: 1,
  status: 'new',
  createdAt: at('2026-11-20T08:00:00Z'),
  updatedAt: at('2026-11-20T08:00:00Z'),
  statusHistory: [],
  center,
  // Internal data present on the row must not be returned.
  requestText: 'نص خاص',
  aiPriorityScore: 90,
  aiPriorityReason: 'internal',
  organization: { id: 'org-secret', name: 'منظمة' },
  ...overrides,
});

describe('public tracking contract', () => {
  it('returns only the approved fields', async () => {
    const result = await serviceFor(
      base({
        status: 'in_review',
        statusHistory: [
          {
            fromStatus: null,
            toStatus: 'new',
            createdAt: at('2026-11-20T08:00:00Z'),
            actorType: 'system',
            reason: 'internal',
            changedByStaffId: 'staff-1',
          },
          {
            fromStatus: 'new',
            toStatus: 'in_review',
            createdAt: at('2026-11-21T09:00:00Z'),
            actorType: 'staff',
            changedByStaffId: 'staff-1',
          },
        ],
      }),
    ).lookup(code);
    expect(Object.keys(result).sort()).toEqual([
      'center',
      'history',
      'pendingTriage',
      'status',
      'submittedAt',
      'updatedAt',
    ]);
    expect(Object.keys(result.center).sort()).toEqual([
      'city',
      'governorate',
      'id',
      'name',
      'operationalStatus',
    ]);
    for (const entry of result.history)
      expect(Object.keys(entry).sort()).toEqual(['at', 'status']);
    const serialized = JSON.stringify(result);
    for (const secret of ['internal', 'staff', 'org-secret', 'نص خاص', '90'])
      expect(serialized).not.toContain(secret);
  });

  it('returns a request with no additional history', async () => {
    const result = await serviceFor(
      base({
        statusHistory: [
          {
            fromStatus: null,
            toStatus: 'new',
            createdAt: at('2026-11-20T08:00:00Z'),
            actorType: 'system',
          },
        ],
      }),
    ).lookup(code);
    expect(result.history).toEqual([
      { status: 'new', at: '2026-11-20T08:00:00.000Z' },
    ]);
  });

  it('passes an unknown status through without inventing history', async () => {
    const result = await serviceFor(
      base({ status: 'archived_legacy', statusHistory: [] }),
    ).lookup(code);
    expect(result.status).toBe('archived_legacy');
    expect(result.history).toEqual([]);
  });

  it('keeps an entry without a timestamp but never fabricates one', async () => {
    const result = await serviceFor(
      base({
        statusHistory: [
          {
            fromStatus: null,
            toStatus: 'new',
            createdAt: null,
            actorType: 'system',
          },
        ],
      }),
    ).lookup(code);
    expect(result.history).toEqual([{ status: 'new', at: null }]);
  });

  it('answers 404 for an unknown or mismatching code', async () => {
    await expect(serviceFor(null).lookup(code)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      serviceFor(base({ trackingCodeDigest: Buffer.alloc(32) })).lookup(code),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('exposes nothing internal through the HTTP endpoint', async () => {
    const trackingService = {
      lookup: vi.fn().mockRejectedValue(
        Object.assign(new Error('Tracking code was not found'), {
          status: 404,
        }),
      ),
    };
    const app = createApp({
      staffAuthenticator: (_req, _res, next) => next(),
      trackingService,
    });
    const response = await request(app)
      .post('/api/v1/tracking/lookup')
      .send({ trackingCode: code, includeHistory: 'all' });
    expect(response.status).toBe(400);
    expect(trackingService.lookup).not.toHaveBeenCalled();
  });
});

describe('history ordering', () => {
  const entry = (fromStatus, toStatus, iso) => ({
    fromStatus,
    toStatus,
    createdAt: iso ? at(iso) : null,
  });

  it('orders chronologically', () => {
    const ordered = orderStatusHistory([
      entry('new', 'in_review', '2026-11-21T00:00:00Z'),
      entry(null, 'new', '2026-11-20T00:00:00Z'),
    ]);
    expect(ordered.map((item) => item.toStatus)).toEqual(['new', 'in_review']);
  });

  it('resolves equal timestamps by following the status chain', () => {
    const same = '2026-11-20T00:00:00Z';
    const ordered = orderStatusHistory([
      entry('in_review', 'delivered', same),
      entry('new', 'in_review', same),
      entry(null, 'new', same),
    ]);
    expect(ordered.map((item) => item.toStatus)).toEqual([
      'new',
      'in_review',
      'delivered',
    ]);
  });

  it('is deterministic for ties without a chain and keeps untimed entries last', () => {
    const same = '2026-11-20T00:00:00Z';
    const input = [
      entry(null, 'new', null),
      entry('x', 'rejected', same),
      entry('y', 'cancelled', same),
    ];
    const first = orderStatusHistory(input).map((item) => item.toStatus);
    expect(first).toEqual(['rejected', 'cancelled', 'new']);
    expect(orderStatusHistory(input).map((item) => item.toStatus)).toEqual(
      first,
    );
  });
});
