import { beforeEach, describe, expect, it, vi } from 'vitest';

const registerSW = vi.fn(() => vi.fn());

vi.mock('virtual:pwa-register', () => ({ registerSW }));

describe('service worker registration', () => {
  beforeEach(() => {
    registerSW.mockClear();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({}) },
    });
  });

  it('registers immediately with safe update lifecycle callbacks', async () => {
    const { registerMalazServiceWorker } = await import('./register.js');
    const onOfflineReady = vi.fn();
    const onNeedRefresh = vi.fn();
    registerMalazServiceWorker({ onOfflineReady, onNeedRefresh });

    expect(registerSW).toHaveBeenCalledWith(
      expect.objectContaining({
        immediate: true,
        onOfflineReady,
        onNeedRefresh,
      }),
    );
  });
});
