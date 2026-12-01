import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { createQueueRepository } from './queue.js';
import { synchronizeQueue } from './synchronizer.js';
import {
  registerMalazServiceWorker,
  requestBackgroundSync,
} from '../pwa/register.js';

const OfflineContext = createContext(null);

export function OfflineProvider({ children, repository: providedRepository }) {
  const repository = useMemo(
    () => providedRepository ?? createQueueRepository(),
    [providedRepository],
  );
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [entries, setEntries] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [storageError, setStorageError] = useState(null);
  const [recentSuccesses, setRecentSuccesses] = useState([]);
  const [offlineReady, setOfflineReady] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const updateServiceWorker = useRef(() => Promise.resolve());

  const refresh = useCallback(async () => {
    try {
      await repository.removeExpiredSynchronized?.();
      setEntries(await repository.list());
      setStorageError(null);
    } catch (error) {
      setStorageError(error);
    }
  }, [repository]);

  const sync = useCallback(
    async ({ force = false } = {}) => {
      if (navigator.onLine === false) return [];
      setSyncing(true);
      try {
        const result = await synchronizeQueue({
          repository,
          force,
          onSuccess({ localId, response }) {
            setRecentSuccesses((current) => [
              {
                localId,
                data: response.data,
                receivedAt: new Date().toISOString(),
              },
              ...current.filter((item) => item.localId !== localId),
            ]);
          },
        });
        await refresh();
        return result;
      } finally {
        setSyncing(false);
      }
    },
    [refresh, repository],
  );

  const queueSubmission = useCallback(
    async (submission) => {
      const result = await repository.enqueue(submission);
      await refresh();
      await requestBackgroundSync();
      return result;
    },
    [refresh, repository],
  );

  const renewExpired = useCallback(
    async (id) => {
      const result = await repository.renewExpired(id);
      await refresh();
      if (navigator.onLine !== false) await sync();
      return result;
    },
    [refresh, repository, sync],
  );

  useEffect(() => {
    refresh();
    updateServiceWorker.current = registerMalazServiceWorker({
      onOfflineReady: () => setOfflineReady(true),
      onNeedRefresh: () => setUpdateAvailable(true),
    });
  }, [refresh]);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      sync();
    };
    const handleOffline = () => setOnline(false);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false)
        sync();
    };
    const handleServiceWorkerMessage = (event) => {
      if (event.data?.type === 'MALAZ_SYNC_REQUESTS') sync();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    navigator.serviceWorker?.addEventListener(
      'message',
      handleServiceWorkerMessage,
    );
    if (navigator.onLine !== false) sync();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      navigator.serviceWorker?.removeEventListener(
        'message',
        handleServiceWorkerMessage,
      );
    };
  }, [sync]);

  const value = useMemo(
    () => ({
      online,
      entries,
      // Requests still on their way; confirmed ones (code kept) are not pending.
      pendingCount: entries.filter(
        (entry) => !['expired', 'synchronized'].includes(entry.status),
      ).length,
      syncing,
      storageError,
      recentSuccesses,
      offlineReady,
      updateAvailable,
      queueSubmission,
      refresh,
      sync,
      renewExpired,
      dismiss: async (id) => {
        await repository.remove(id);
        await refresh();
      },
      activateUpdate: async () => {
        await updateServiceWorker.current(true);
        window.location.reload();
      },
    }),
    [
      entries,
      offlineReady,
      online,
      queueSubmission,
      recentSuccesses,
      refresh,
      renewExpired,
      repository,
      storageError,
      sync,
      syncing,
      updateAvailable,
    ],
  );

  return (
    <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>
  );
}

export function useOffline() {
  const context = useContext(OfflineContext);
  if (!context) throw new Error('useOffline requires OfflineProvider');
  return context;
}
