import { describe, expect, it, vi } from 'vitest';

import { ApiClientError } from '../api/client.js';
import {
  classifySyncError,
  resetSynchronizationLockForTests,
  synchronizeQueue,
} from './synchronizer.js';

const baseEntry = {
  id: '11111111-1111-4111-8111-111111111111',
  centerId: '22222222-2222-4222-8222-222222222222',
  text: 'نحتاج دواء',
  idempotencyKey: '33333333-3333-4333-8333-333333333333',
  createdAt: '2026-11-27T00:00:00.000Z',
  expiresAt: '2026-12-04T00:00:00.000Z',
  status: 'pending',
  attemptCount: 0,
  nextAttemptAt: null,
  lastError: null,
};

function fakeRepository(entries = [baseEntry]) {
  const state = new Map(entries.map((entry) => [entry.id, { ...entry }]));
  return {
    state,
    list: vi.fn(async () => [...state.values()]),
    update: vi.fn(async (id, changes) => {
      const updated = { ...state.get(id), ...changes };
      state.set(id, updated);
      return updated;
    }),
    remove: vi.fn(async (id) => state.delete(id)),
    markSynchronized: vi.fn(async (id, { trackingCode }) => {
      const rest = { ...state.get(id) };
      delete rest.text;
      state.set(id, { ...rest, status: 'synchronized', trackingCode });
    }),
  };
}

describe('offline synchronization', () => {
  it('submits once with the original key and keeps only the code after confirmation', async () => {
    const repository = fakeRepository();
    const submit = vi.fn().mockResolvedValue({
      success: true,
      data: { tracking_code: 'MZ-0123-4567-89AB' },
    });
    const onSuccess = vi.fn();

    const result = await synchronizeQueue({
      repository,
      submit,
      onSuccess,
      now: () => new Date('2026-11-28T00:00:00.000Z'),
    });

    expect(submit).toHaveBeenCalledWith({
      centerId: baseEntry.centerId,
      text: baseEntry.text,
      idempotencyKey: baseEntry.idempotencyKey,
    });
    expect(result[0].outcome).toBe('synchronized');
    expect(repository.markSynchronized).toHaveBeenCalledWith(baseEntry.id, {
      trackingCode: 'MZ-0123-4567-89AB',
      syncedAt: new Date('2026-11-28T00:00:00.000Z'),
    });
    expect(repository.remove).not.toHaveBeenCalled();
    expect(repository.state.get(baseEntry.id)).not.toHaveProperty('text');
    expect(onSuccess).toHaveBeenCalledOnce();

    // A later run never resubmits or expires the confirmed entry.
    submit.mockClear();
    await synchronizeQueue({
      repository,
      submit,
      now: () => new Date('2026-12-30T00:00:00.000Z'),
    });
    expect(submit).not.toHaveBeenCalled();
    expect(repository.state.get(baseEntry.id).status).toBe('synchronized');
  });

  it.each([
    [new TypeError('offline'), 'network'],
    [new ApiClientError('server', { status: 500 }), 'server'],
    [
      new ApiClientError('slow down', {
        status: 429,
        code: 'RATE_LIMITED',
        retryAfterMs: 30_000,
      }),
      'rate_limit',
    ],
  ])('keeps retryable failures queued: %s', async (error, kind) => {
    const repository = fakeRepository();
    await synchronizeQueue({
      repository,
      submit: vi.fn().mockRejectedValue(error),
      now: () => new Date('2026-11-28T00:00:00.000Z'),
    });

    const stored = repository.state.get(baseEntry.id);
    expect(stored.status).toBe('retry_wait');
    expect(stored.lastError.kind).toBe(kind);
    expect(stored.idempotencyKey).toBe(baseEntry.idempotencyKey);
    expect(repository.remove).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'VALIDATION_ERROR', 'needs_review'],
    [409, 'IDEMPOTENCY_PAYLOAD_MISMATCH', 'conflict'],
    [409, 'IDEMPOTENCY_RETRY_EXPIRED', 'conflict'],
  ])(
    'does not retry permanent response %s %s',
    async (status, code, expected) => {
      const classification = classifySyncError(
        new ApiClientError('rejected', { status, code }),
        1,
        new Date('2026-11-28T00:00:00.000Z'),
      );
      expect(classification.status).toBe(expected);
      expect(classification.retryable).toBe(false);
    },
  );

  it('marks expired entries and never submits them automatically', async () => {
    const repository = fakeRepository();
    const submit = vi.fn();
    await synchronizeQueue({
      repository,
      submit,
      now: () => new Date('2026-12-05T00:00:00.000Z'),
    });

    expect(submit).not.toHaveBeenCalled();
    expect(repository.state.get(baseEntry.id).status).toBe('expired');
  });

  it('respects retry backoff automatically but allows an explicit manual retry', async () => {
    const waiting = {
      ...baseEntry,
      status: 'retry_wait',
      nextAttemptAt: '2026-11-29T00:00:00.000Z',
    };
    const repository = fakeRepository([waiting]);
    const submit = vi.fn().mockResolvedValue({ data: {} });
    const now = () => new Date('2026-11-28T00:00:00.000Z');

    await synchronizeQueue({ repository, submit, now });
    expect(submit).not.toHaveBeenCalled();
    await synchronizeQueue({ repository, submit, now, force: true });
    expect(submit).toHaveBeenCalledOnce();
  });

  it('recovers an entry left syncing by a page reload', async () => {
    const repository = fakeRepository([
      { ...baseEntry, status: 'syncing', attemptCount: 1 },
    ]);
    const submit = vi.fn().mockResolvedValue({ data: {} });
    // A fixed clock inside the entry's 7-day lifetime (the fixture expires
    // on 2026-12-04; the real clock would make the test date-dependent).
    const now = () => new Date('2026-11-28T00:00:00.000Z');

    await synchronizeQueue({ repository, submit, now });

    expect(submit).toHaveBeenCalledOnce();
    expect(repository.state.size).toBe(0);
  });

  it('uses an origin-wide Web Lock when the browser supports it', async () => {
    const originalLocks = navigator.locks;
    const request = vi.fn(async (_name, _options, operation) => operation());
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request },
    });
    const repository = fakeRepository();

    try {
      await synchronizeQueue({
        repository,
        submit: vi.fn().mockResolvedValue({ data: {} }),
      });
      expect(request).toHaveBeenCalledWith(
        'malaz-offline-request-sync',
        { mode: 'exclusive' },
        expect.any(Function),
      );
    } finally {
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: originalLocks,
      });
    }
  });

  it('processes multiple entries and protects against simultaneous sync runs', async () => {
    resetSynchronizationLockForTests();
    const second = {
      ...baseEntry,
      id: '44444444-4444-4444-8444-444444444444',
      idempotencyKey: '55555555-5555-4555-8555-555555555555',
      text: 'نحتاج مياه',
    };
    const repository = fakeRepository([baseEntry, second]);
    let release;
    const submit = vi.fn(
      () => new Promise((resolve) => (release = () => resolve({ data: {} }))),
    );
    const now = () => new Date('2026-11-28T00:00:00.000Z');
    const firstRun = synchronizeQueue({ repository, submit, now });
    const secondRun = synchronizeQueue({ repository, submit, now });
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    release();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    release();

    expect(await firstRun).toEqual(await secondRun);
    expect(repository.state.size).toBe(0);
  });
});
