import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { publicStats, shortages } from '../test/finance-fixtures.js';
import { TransparencyPage } from './TransparencyPage.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const reply = (body, status = 200) =>
  Promise.resolve({
    ok: status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  });

const renderPage = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <TransparencyPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('public transparency page', () => {
  it('shows the server figures and uses the aggregate endpoints only', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url) =>
        String(url).endsWith('/stats/public')
          ? reply({ success: true, data: publicStats })
          : reply({ success: true, data: shortages }),
      );
    renderPage();
    const figures = await screen.findByRole('region', {
      name: 'الأرقام المالية العامة',
    });
    expect(within(figures).getByText(/154[,٬]?800/)).toBeInTheDocument();
    expect(within(figures).getByText(/36[,٬]?030/)).toBeInTheDocument();
    expect(within(figures).getByText(/1[,٬]?915[.٫]65/)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.map(([url]) =>
        String(url).replace(/^.*\/api\/v1/, ''),
      ),
    ).toEqual(expect.arrayContaining(['/stats/public', '/stats/shortages']));
    for (const [url] of fetchMock.mock.calls)
      expect(String(url)).toMatch(/\/stats\/(public|shortages)$/);
  });

  it('explains shortages and links each underfunded need to a donation', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) =>
      String(url).endsWith('/stats/public')
        ? reply({ success: true, data: publicStats })
        : reply({ success: true, data: shortages }),
    );
    renderPage();
    expect(await screen.findByText('البنود ناقصة التمويل')).toBeInTheDocument();
    expect(screen.getByText(/بنود تحتاج دعمًا الآن/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /تبرّع لبند رعاية طبية/ }),
    ).toHaveAttribute('href', '/donate?need=medical');
    expect(screen.getAllByText('ناقص التمويل')).toHaveLength(1);
    expect(screen.getByText('مغطى وفق القاعدة')).toBeInTheDocument();
  });

  it('shows an error state with a retry when statistics fail', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      reply({ success: false, error: { message: 'down' } }, 503),
    );
    renderPage();
    expect(
      await screen.findByText('تعذر تحميل أرقام الشفافية'),
    ).toBeInTheDocument();
  });
});
