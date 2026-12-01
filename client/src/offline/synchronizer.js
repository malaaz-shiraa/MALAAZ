import { ApiClientError, api } from '../api/client.js';

let activeSynchronization = null;

function retryDelay(attemptCount) {
  return Math.min(60 * 60 * 1000, 2 ** Math.min(attemptCount, 8) * 5000);
}

export function classifySyncError(error, attemptCount, now = new Date()) {
  if (!(error instanceof ApiClientError) || !error.status) {
    return {
      status: 'retry_wait',
      retryable: true,
      lastError: { kind: 'network', code: 'NETWORK_UNAVAILABLE' },
      nextAttemptAt: new Date(now.getTime() + retryDelay(attemptCount)),
    };
  }
  if (error.status === 429) {
    const delay = error.retryAfterMs ?? retryDelay(attemptCount);
    return {
      status: 'retry_wait',
      retryable: true,
      lastError: { kind: 'rate_limit', code: error.code ?? 'RATE_LIMITED' },
      nextAttemptAt: new Date(now.getTime() + delay),
    };
  }
  if (error.status >= 500) {
    return {
      status: 'retry_wait',
      retryable: true,
      lastError: { kind: 'server', code: error.code ?? 'SERVER_ERROR' },
      nextAttemptAt: new Date(now.getTime() + retryDelay(attemptCount)),
    };
  }
  if (
    ['IDEMPOTENCY_PAYLOAD_MISMATCH', 'IDEMPOTENCY_RETRY_EXPIRED'].includes(
      error.code,
    )
  ) {
    return {
      status: 'conflict',
      retryable: false,
      lastError: { kind: 'conflict', code: error.code },
      nextAttemptAt: null,
    };
  }
  return {
    status: 'needs_review',
    retryable: false,
    lastError: { kind: 'validation', code: error.code ?? 'INVALID_REQUEST' },
    nextAttemptAt: null,
  };
}

export async function synchronizeQueue({
  repository,
  submit = api.submitRequest,
  now = () => new Date(),
  onSuccess = () => {},
  force = false,
} = {}) {
  if (activeSynchronization) return activeSynchronization;
  const execute = async () => {
    const entries = await repository.list();
    const results = [];
    for (const entry of entries) {
      const currentTime = now();
      if (entry.status === 'synchronized') continue;
      if (new Date(entry.expiresAt).getTime() <= currentTime.getTime()) {
        await repository.update(entry.id, {
          status: 'expired',
          nextAttemptAt: null,
          lastError: { kind: 'expired', code: 'QUEUE_ENTRY_EXPIRED' },
        });
        results.push({ id: entry.id, outcome: 'expired' });
        continue;
      }
      if (!['pending', 'retry_wait', 'syncing'].includes(entry.status))
        continue;
      if (
        !force &&
        entry.nextAttemptAt &&
        new Date(entry.nextAttemptAt).getTime() > currentTime.getTime()
      ) {
        continue;
      }

      const attemptCount = entry.attemptCount + 1;
      await repository.update(entry.id, {
        status: 'syncing',
        attemptCount,
        lastError: null,
      });
      try {
        const response = await submit({
          centerId: entry.centerId,
          text: entry.text,
          idempotencyKey: entry.idempotencyKey,
        });
        // Keep the tracking code on the device (text is dropped) so the
        // citizen can still read it after a reload.
        const trackingCode = response?.data?.tracking_code;
        if (repository.markSynchronized && trackingCode)
          await repository.markSynchronized(entry.id, {
            trackingCode,
            syncedAt: now(),
          });
        else await repository.remove(entry.id);
        onSuccess({ localId: entry.id, response });
        results.push({ id: entry.id, outcome: 'synchronized' });
      } catch (error) {
        const classification = classifySyncError(error, attemptCount, now());
        await repository.update(entry.id, {
          status: classification.status,
          attemptCount,
          nextAttemptAt: classification.nextAttemptAt?.toISOString() ?? null,
          lastError: classification.lastError,
        });
        results.push({ id: entry.id, outcome: classification.status });
      }
    }
    return results;
  };
  activeSynchronization = globalThis.navigator?.locks?.request
    ? globalThis.navigator.locks.request(
        'malaz-offline-request-sync',
        { mode: 'exclusive' },
        execute,
      )
    : execute();
  try {
    return await activeSynchronization;
  } finally {
    activeSynchronization = null;
  }
}

export function resetSynchronizationLockForTests() {
  activeSynchronization = null;
}
