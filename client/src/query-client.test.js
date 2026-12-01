import { onlineManager, useMutation, useQuery } from '@tanstack/react-query';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createQueryClient } from './query-client.js';

const wrapper = (client) =>
  function Wrapper({ children }) {
    return createElement(QueryClientProvider, { client }, children);
  };

describe('query client network modes (offline behaviour)', () => {
  afterEach(() => onlineManager.setOnline(true));

  it('runs a mutation while offline so the request can be saved on the device', async () => {
    onlineManager.setOnline(false);
    const saveLocally = vi.fn().mockResolvedValue({ locallyQueued: true });
    const { result } = renderHook(
      () => useMutation({ mutationFn: saveLocally }),
      {
        wrapper: wrapper(createQueryClient()),
      },
    );
    act(() => result.current.mutate({ text: 'محتاجين مية' }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(saveLocally).toHaveBeenCalledTimes(1);
    expect(result.current.isPaused).toBe(false);
  });

  it('still asks the network (service worker cache) for queries while offline', async () => {
    onlineManager.setOnline(false);
    const fromCache = vi.fn().mockResolvedValue({ data: ['guide'] });
    const { result } = renderHook(
      () => useQuery({ queryKey: ['guide'], queryFn: fromCache }),
      { wrapper: wrapper(createQueryClient()) },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fromCache).toHaveBeenCalledTimes(1);
  });
});
