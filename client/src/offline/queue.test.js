import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

import {
  createQueueRepository,
  openQueueDatabase,
  QUEUE_EXPIRATION_DAYS,
} from './queue.js';

const centerId = '11111111-1111-4111-8111-111111111111';
const idempotencyKey = '22222222-2222-4222-8222-222222222222';
const text = 'نحتاج إلى مياه شرب';

function repositoryAt(time = '2026-11-27T00:00:00.000Z') {
  const indexedDb = new IDBFactory();
  const openDatabase = () => openQueueDatabase(indexedDb);
  return {
    repository: createQueueRepository({
      openDatabase,
      now: () => new Date(time),
    }),
    openDatabase,
  };
}

describe('IndexedDB offline queue', () => {
  it('initializes, inserts, retrieves, and persists across repository instances', async () => {
    const { repository, openDatabase } = repositoryAt();
    const inserted = await repository.enqueue({
      centerId,
      text,
      idempotencyKey,
    });
    const reloadedRepository = createQueueRepository({ openDatabase });

    expect(inserted.duplicate).toBe(false);
    expect(await reloadedRepository.list()).toEqual([inserted.entry]);
    expect(inserted.entry.expiresAt).toBe('2026-12-04T00:00:00.000Z');
    expect(QUEUE_EXPIRATION_DAYS).toBe(7);
  });

  it('prevents duplicate active payloads without changing the original key', async () => {
    const { repository } = repositoryAt();
    const first = await repository.enqueue({ centerId, text, idempotencyKey });
    const duplicate = await repository.enqueue({
      centerId,
      text,
      idempotencyKey: '33333333-3333-4333-8333-333333333333',
    });

    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.entry.id).toBe(first.entry.id);
    expect(duplicate.entry.idempotencyKey).toBe(idempotencyKey);
    expect(await repository.list()).toHaveLength(1);
  });

  it('stores only the approved queue fields and never GPS or tracking codes', async () => {
    const { repository } = repositoryAt();
    await repository.enqueue({
      centerId,
      text,
      idempotencyKey,
      latitude: 30.04,
      longitude: 31.2,
      trackingCode: 'MZ-SECRET-CODE',
      serverSecret: 'not-stored',
    });
    const [stored] = await repository.list();

    expect(stored).not.toHaveProperty('latitude');
    expect(stored).not.toHaveProperty('longitude');
    expect(stored).not.toHaveProperty('trackingCode');
    expect(stored).not.toHaveProperty('serverSecret');
    expect(JSON.stringify(stored)).not.toContain('MZ-SECRET-CODE');
  });

  it('surfaces quota failures without pretending the request was saved', async () => {
    const repository = createQueueRepository({
      openDatabase: () =>
        Promise.reject(
          new DOMException('Storage quota exhausted', 'QuotaExceededError'),
        ),
    });

    await expect(
      repository.enqueue({ centerId, text, idempotencyKey }),
    ).rejects.toMatchObject({ code: 'OFFLINE_STORAGE_QUOTA' });
  });

  it('marks malformed persisted records for review rather than deleting them', async () => {
    const { repository, openDatabase } = repositoryAt();
    const database = await openDatabase();
    const transaction = database.transaction('pending-requests', 'readwrite');
    transaction.objectStore('pending-requests').add({
      id: '44444444-4444-4444-8444-444444444444',
      centerId,
      createdAt: '2026-11-27T00:00:00.000Z',
      status: 'pending',
    });
    await new Promise((resolve) => {
      transaction.oncomplete = resolve;
    });
    database.close();

    const [record] = await repository.list();
    expect(record.status).toBe('needs_review');
    expect(record.lastError).toEqual({
      kind: 'corrupt',
      code: 'INVALID_LOCAL_RECORD',
    });
  });
});
