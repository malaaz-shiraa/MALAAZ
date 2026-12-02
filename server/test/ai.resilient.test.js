import { describe, expect, it, vi } from 'vitest';

import { createResilientAiService } from '../src/modules/ai/index.js';

const real = (assessment) => ({ assessRequest: vi.fn(async () => assessment) });
const valid = {
  classification: {
    needType: 'water',
    peopleCount: 4,
    provider: 'malaz_model',
    providerVersion: '2027.1',
    providerMode: 'production',
  },
  priority: {
    priorityScore: 72,
    priorityReason: 'احتياج مياه + 4 أفراد',
    provider: 'malaz_model',
    providerVersion: '2027.1',
    providerMode: 'production',
  },
};
const text = 'احنا ٤ افراد ومحتاجين مية';

describe('resilient AI boundary (real provider + deterministic fallback)', () => {
  it('passes a valid real assessment through, with its production provenance', async () => {
    const ai = createResilientAiService({ primary: real(valid) });
    expect(await ai.assessRequest(text)).toEqual(valid);
  });

  it('falls back to the deterministic stand-in on error, and says so in provenance', async () => {
    const logger = { warn: vi.fn() };
    const ai = createResilientAiService({
      primary: {
        assessRequest: vi.fn(async () => {
          throw new Error('model down');
        }),
      },
      logger,
    });
    const result = await ai.assessRequest(text);
    expect(result.classification).toMatchObject({
      providerMode: 'mock',
      needType: 'water',
      peopleCount: 4,
    });
    expect(logger.warn).toHaveBeenCalledWith(
      { code: 'AI_PROVIDER_ERROR' },
      expect.any(String),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(text);
  });

  it('falls back when the provider is too slow', async () => {
    vi.useFakeTimers();
    const ai = createResilientAiService({
      primary: { assessRequest: () => new Promise(() => {}) },
      timeoutMs: 50,
    });
    const pending = ai.assessRequest(text);
    await vi.advanceTimersByTimeAsync(60);
    expect((await pending).priority.providerMode).toBe('mock');
    vi.useRealTimers();
  });

  it.each([
    [
      'an unknown need type',
      {
        ...valid,
        classification: { ...valid.classification, needType: 'weapons' },
      },
    ],
    [
      'a guessed zero head count',
      { ...valid, classification: { ...valid.classification, peopleCount: 0 } },
    ],
    [
      'a score above 100',
      { ...valid, priority: { ...valid.priority, priorityScore: 140 } },
    ],
    [
      'an empty reason',
      { ...valid, priority: { ...valid.priority, priorityReason: ' ' } },
    ],
    [
      'missing provenance',
      { ...valid, priority: { ...valid.priority, provider: undefined } },
    ],
  ])('rejects %s and uses the fallback', async (_label, bad) => {
    const ai = createResilientAiService({ primary: real(bad) });
    expect((await ai.assessRequest(text)).classification.providerMode).toBe(
      'mock',
    );
  });

  it('is the plain deterministic service when no real provider is configured', async () => {
    const ai = createResilientAiService();
    expect((await ai.assessRequest(text)).classification.provider).toBe(
      'malaz_deterministic_mock',
    );
  });
});
