import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  CHAT_DRAFT_TTL_MS,
  deleteChatDraft,
  loadChatDraft,
  saveChatDraft,
} from './draft-store.js';

let indexedDb;

beforeEach(() => {
  indexedDb = new IDBFactory();
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: indexedDb,
  });
});

describe('citizen chat draft storage', () => {
  it('persists a draft across reads and applies a 24-hour expiry', async () => {
    const draft = {
      step: 'review',
      description: 'نحتاج مياه شرب',
      peopleCount: '5',
      centerId: 'center-1',
      messages: [{ id: 'm1', role: 'assistant', text: 'أهلًا' }],
    };
    await saveChatDraft(draft, 1000);
    expect(await loadChatDraft(1001)).toMatchObject(draft);
    expect(CHAT_DRAFT_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(await loadChatDraft(1000 + CHAT_DRAFT_TTL_MS)).toBeNull();
  });

  it('deletes the draft when requested', async () => {
    await saveChatDraft({ step: 'describe', description: 'نحتاج دواء' });
    await deleteChatDraft();
    expect(await loadChatDraft()).toBeNull();
  });
});
