import { registerSW } from 'virtual:pwa-register';

export function registerMalazServiceWorker({
  onOfflineReady = () => {},
  onNeedRefresh = () => {},
  onRegistered = () => {},
  onError = () => {},
} = {}) {
  if (!('serviceWorker' in navigator)) return () => Promise.resolve();
  return registerSW({
    immediate: true,
    onOfflineReady,
    onNeedRefresh,
    onRegisteredSW(_url, registration) {
      onRegistered(registration);
    },
    onRegisterError: onError,
  });
}

export async function requestBackgroundSync() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!('sync' in registration)) return false;
    await registration.sync.register('malaz-sync-requests');
    return true;
  } catch {
    return false;
  }
}
