import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from './client.js';

const response = (body) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

describe('centers API pagination', () => {
  afterEach(() => vi.restoreAllMocks());

  it('retrieves and de-duplicates all 495 centers across API pages', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url) => {
        const parsed = new URL(String(url), 'http://malaz.test');
        const page = Number(parsed.searchParams.get('page'));
        const start = (page - 1) * 100;
        const count = page === 5 ? 95 : 100;
        return response({
          success: true,
          data: Array.from({ length: count }, (_, index) => ({
            id: `center-${start + index + 1}`,
          })),
          meta: { total: 495, page, pageSize: 100, totalPages: 5 },
        });
      });

    const result = await api.listAllCenters();

    expect(result.data).toHaveLength(495);
    expect(result.meta.total).toBe(495);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(
      fetchMock.mock.calls.every(([url]) =>
        String(url).includes('pageSize=100'),
      ),
    ).toBe(true);
  });
});

describe('request delivery records the amount spent', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends amount_spent only when delivering', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => response({ success: true, data: {} }));

    await api.changeRequestStatus('r1', 'delivered', undefined, 1310.5);
    await api.changeRequestStatus('r1', 'in_review');

    const bodies = fetchMock.mock.calls.map(([, options]) =>
      JSON.parse(options.body),
    );
    expect(bodies[0]).toEqual({ status: 'delivered', amount_spent: 1310.5 });
    expect(bodies[1]).toEqual({ status: 'in_review' });
    expect(fetchMock.mock.calls[0][1].method).toBe('PATCH');
  });
});
