import { generateIdempotencyKey } from '../utils/idempotency-key.js';

export const QUEUE_DATABASE_NAME = 'malaz-offline';
export const QUEUE_STORE_NAME = 'pending-requests';
export const QUEUE_EXPIRATION_DAYS = 7;

const DATABASE_VERSION = 1;
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const activeStatuses = new Set([
  'pending',
  'syncing',
  'retry_wait',
  'needs_review',
  'conflict',
]);

export class OfflineStorageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OfflineStorageError';
    this.code = code;
  }
}

function storageError(error) {
  const quota = error?.name === 'QuotaExceededError';
  return new OfflineStorageError(
    quota ? 'OFFLINE_STORAGE_QUOTA' : 'OFFLINE_STORAGE_UNAVAILABLE',
    quota
      ? 'مساحة التخزين على الجهاز غير كافية لحفظ الطلب.'
      : 'تعذر فتح التخزين الآمن على هذا الجهاز.',
  );
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function openQueueDatabase(indexedDb = globalThis.indexedDB) {
  if (!indexedDb) return Promise.reject(storageError());
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(QUEUE_DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      const store = database.createObjectStore(QUEUE_STORE_NAME, {
        keyPath: 'id',
      });
      store.createIndex('createdAt', 'createdAt');
      store.createIndex('status', 'status');
      store.createIndex('fingerprint', 'fingerprint');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(storageError(request.error));
    request.onblocked = () =>
      reject(
        new OfflineStorageError(
          'OFFLINE_STORAGE_BLOCKED',
          'تعذر تحديث التخزين المحلي. أغلق النوافذ القديمة وحاول مجددًا.',
        ),
      );
  });
}

// centerId null: a pending-triage request (no verified aid center was
// available when it was written).
const validCenterId = (centerId) =>
  centerId === null || UUID_V4.test(String(centerId).toLowerCase());

function validateSubmission({ centerId, text, idempotencyKey }) {
  const normalizedText = typeof text === 'string' ? text.trim() : '';
  if (centerId === undefined || !validCenterId(centerId))
    throw new OfflineStorageError('INVALID_CENTER', 'معرّف المركز غير صالح.');
  if (normalizedText.length < 1 || normalizedText.length > 5000)
    throw new OfflineStorageError('INVALID_TEXT', 'نص الطلب غير صالح.');
  if (!UUID_V4.test(String(idempotencyKey).toLowerCase()))
    throw new OfflineStorageError(
      'INVALID_IDEMPOTENCY_KEY',
      'تعذر إنشاء هوية آمنة للطلب.',
    );
  return {
    centerId: centerId === null ? null : centerId.toLowerCase(),
    text: normalizedText,
    idempotencyKey: idempotencyKey.toLowerCase(),
  };
}

async function fingerprint({ centerId, text }) {
  const bytes = new TextEncoder().encode(
    `${centerId ?? 'pending-triage'}\0${text}`,
  );
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

const TRACKING_CODE = /^[A-Z0-9-]{4,40}$/i;

// After the server confirms a submission, the device keeps only what the
// citizen needs to follow it: the tracking code, the center and the times.
// The request text is deleted. The record expires like a pending one.
function validSynchronizedRecord(record) {
  return (
    UUID_V4.test(record.id) &&
    validCenterId(record.centerId) &&
    typeof record.trackingCode === 'string' &&
    TRACKING_CODE.test(record.trackingCode) &&
    typeof record.syncedAt === 'string' &&
    typeof record.expiresAt === 'string' &&
    !('text' in record)
  );
}

function validRecord(record) {
  if (record?.status === 'synchronized') return validSynchronizedRecord(record);
  return (
    record &&
    UUID_V4.test(record.id) &&
    validCenterId(record.centerId) &&
    UUID_V4.test(record.idempotencyKey) &&
    typeof record.text === 'string' &&
    record.text.length > 0 &&
    record.text.length <= 5000 &&
    typeof record.createdAt === 'string' &&
    typeof record.expiresAt === 'string' &&
    typeof record.attemptCount === 'number' &&
    typeof record.status === 'string'
  );
}

export function createQueueRepository({
  openDatabase = openQueueDatabase,
  now = () => new Date(),
} = {}) {
  async function withStore(mode, operation) {
    let database;
    try {
      database = await openDatabase();
      const transaction = database.transaction(QUEUE_STORE_NAME, mode);
      const result = await operation(transaction.objectStore(QUEUE_STORE_NAME));
      await transactionDone(transaction);
      return result;
    } catch (error) {
      if (error instanceof OfflineStorageError) throw error;
      throw storageError(error);
    } finally {
      database?.close();
    }
  }

  return {
    async enqueue(input) {
      const normalized = validateSubmission(input);
      const payloadFingerprint = await fingerprint(normalized);
      return withStore('readwrite', async (store) => {
        const existing = await requestResult(
          store.index('fingerprint').getAll(payloadFingerprint),
        );
        const duplicate = existing.find((entry) =>
          activeStatuses.has(entry.status),
        );
        if (duplicate) return { entry: duplicate, duplicate: true };

        const createdAt = now();
        const entry = {
          id: generateIdempotencyKey(),
          ...normalized,
          fingerprint: payloadFingerprint,
          createdAt: createdAt.toISOString(),
          expiresAt: new Date(
            createdAt.getTime() + QUEUE_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
          ).toISOString(),
          status: 'pending',
          attemptCount: 0,
          nextAttemptAt: null,
          lastError: null,
        };
        await requestResult(store.add(entry));
        return { entry, duplicate: false };
      });
    },

    async list() {
      const entries = await withStore('readonly', (store) =>
        requestResult(store.index('createdAt').getAll()),
      );
      return entries.map((entry) =>
        validRecord(entry)
          ? entry
          : {
              ...entry,
              status: 'needs_review',
              lastError: { kind: 'corrupt', code: 'INVALID_LOCAL_RECORD' },
            },
      );
    },

    async update(id, changes) {
      return withStore('readwrite', async (store) => {
        const current = await requestResult(store.get(id));
        if (!current) return null;
        const updated = { ...current, ...changes, id: current.id };
        await requestResult(store.put(updated));
        return updated;
      });
    },

    async remove(id) {
      return withStore('readwrite', (store) => requestResult(store.delete(id)));
    },

    async markSynchronized(id, { trackingCode, syncedAt = now() }) {
      if (typeof trackingCode !== 'string' || !TRACKING_CODE.test(trackingCode))
        throw new OfflineStorageError(
          'INVALID_TRACKING_CODE',
          'لم يُرجع الخادم كود متابعة صالحًا.',
        );
      return withStore('readwrite', async (store) => {
        const current = await requestResult(store.get(id));
        if (!current) return null;
        const synced = syncedAt instanceof Date ? syncedAt : new Date(syncedAt);
        const record = {
          id: current.id,
          centerId: current.centerId,
          idempotencyKey: current.idempotencyKey,
          createdAt: current.createdAt,
          attemptCount: current.attemptCount,
          status: 'synchronized',
          trackingCode,
          syncedAt: synced.toISOString(),
          expiresAt: new Date(
            synced.getTime() + QUEUE_EXPIRATION_DAYS * 24 * 60 * 60 * 1000,
          ).toISOString(),
          nextAttemptAt: null,
          lastError: null,
        };
        await requestResult(store.put(record));
        return record;
      });
    },

    async removeExpiredSynchronized() {
      const cutoff = now().getTime();
      return withStore('readwrite', async (store) => {
        const entries = await requestResult(store.getAll());
        const expired = entries.filter(
          (entry) =>
            entry.status === 'synchronized' &&
            new Date(entry.expiresAt).getTime() <= cutoff,
        );
        for (const entry of expired)
          await requestResult(store.delete(entry.id));
        return expired.length;
      });
    },

    async renewExpired(id) {
      const entries = await this.list();
      const current = entries.find((entry) => entry.id === id);
      if (!current || current.status !== 'expired') {
        throw new OfflineStorageError(
          'QUEUE_ENTRY_NOT_EXPIRED',
          'هذا الطلب غير مؤهل لإعادة الإنشاء.',
        );
      }
      const renewed = await this.enqueue({
        centerId: current.centerId,
        text: current.text,
        idempotencyKey: generateIdempotencyKey(),
      });
      await this.remove(id);
      return renewed;
    },
  };
}
