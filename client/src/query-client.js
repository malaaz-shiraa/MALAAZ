import { QueryClient } from '@tanstack/react-query';

// Network modes matter for the offline-first citizen portal:
// - Queries use 'offlineFirst': they always try once, so the service worker
//   can answer from its cache (guide, centers) after the device goes offline
//   mid-session, instead of pausing until the connection returns.
// - Mutations use 'always': they run immediately. The request form decides
//   itself whether to send or to save on the device; staff actions fail fast
//   with a clear error instead of waiting forever.
export const queryDefaults = {
  queries: { retry: 1, staleTime: 30_000, networkMode: 'offlineFirst' },
  mutations: { retry: false, networkMode: 'always' },
};

export function createQueryClient() {
  return new QueryClient({ defaultOptions: queryDefaults });
}
