const DATABASE_NAME = 'malaz-chat-drafts';
const STORE_NAME = 'drafts';
const DATABASE_VERSION = 1;
const DRAFT_KEY = 'citizen-request';
export const CHAT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

function openDatabase(indexedDb = globalThis.indexedDB) {
  if (!indexedDb) return Promise.reject(new Error('CHAT_STORAGE_UNAVAILABLE'));
  return new Promise((resolve, reject) => {
    const request = indexedDb.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME))
        request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveChatDraft(draft, now = Date.now()) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    await requestResult(
      transaction.objectStore(STORE_NAME).put({
        id: DRAFT_KEY,
        ...draft,
        updatedAt: now,
        expiresAt: now + CHAT_DRAFT_TTL_MS,
      }),
    );
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export async function loadChatDraft(now = Date.now()) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const record = await requestResult(
      transaction.objectStore(STORE_NAME).get(DRAFT_KEY),
    );
    if (!record) return null;
    if (!Number.isFinite(record.expiresAt) || record.expiresAt <= now) {
      await deleteChatDraft();
      return null;
    }
    return record;
  } finally {
    database.close();
  }
}

export async function deleteChatDraft() {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(DRAFT_KEY);
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}
