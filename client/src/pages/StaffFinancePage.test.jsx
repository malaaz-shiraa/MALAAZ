import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

let user;
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ user }) }));
const { StaffFinancePage } = await import('./StaffFinancePage.jsx');
const { publicStats, shortages } = await import('../test/finance-fixtures.js');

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

const summary = (overrides = {}) => ({
  currency: 'EGP',
  scope: 'organizations',
  donationsBasis: 'donations_earmarked_to_own_centers',
  requests: {
    total: 200,
    byStatus: {
      new: 75,
      in_review: 63,
      delivered: 62,
      rejected: 0,
      cancelled: 0,
    },
    delivered: 62,
    withRecordedExpense: 62,
    deliveredWithoutExpense: 0,
  },
  expenses: {
    total: 118770,
    averagePerDelivered: 1915.65,
    byNeedType: [{ needType: 'food', amount: 30560 }],
    byCenter: [],
  },
  donations: {
    total: 13750,
    count: 55,
    funding: {
      general: { amount: 0, count: 0 },
      earmarked: { amount: 13750, count: 55 },
      earmarkedToNeedType: { amount: 13750, count: 55 },
      earmarkedToCenter: { amount: 13750, count: 55 },
    },
    earmarkedByNeedType: [],
    byCenter: [],
  },
  centers: {
    total: 12,
    byType: { aid_center: 12 },
    byOperationalStatus: { active: 12 },
  },
  ...overrides,
});

function routeFetch(finance) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const path = String(url);
    if (path.endsWith('/dashboard/finance'))
      return reply({ success: true, data: finance });
    if (path.endsWith('/stats/public'))
      return reply({ success: true, data: publicStats });
    if (path.endsWith('/stats/shortages'))
      return reply({ success: true, data: shortages });
    return reply({}, 404);
  });
}

const renderPage = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <StaffFinancePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('staff finance page', () => {
  it('shows an organization its own scope without donor data or the donor list', async () => {
    user = {
      roles: ['ngo_viewer'],
      organizations: [{ id: 'o', name: 'ملاذ', role: 'ngo_viewer' }],
    };
    const fetchMock = routeFetch(summary());
    renderPage();
    expect(
      await screen.findByText('تبرعات مخصصة لمراكزكم'),
    ).toBeInTheDocument();
    expect(screen.getByText(/نطاق البيانات: ملاذ/)).toBeInTheDocument();
    expect(screen.getByText(/دون أسماء المتبرعين/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /سجل التبرعات/ })).toBeNull();
    expect(screen.queryByText('البنود ناقصة التمويل')).toBeNull();
    for (const [url] of fetchMock.mock.calls)
      expect(String(url)).not.toMatch(/\/donations/);
  });

  it('gives platform administrators the donor list, trends and shortages', async () => {
    user = { roles: ['platform_admin'], organizations: [] };
    routeFetch(summary({ scope: 'platform', donationsBasis: 'all_donations' }));
    renderPage();
    expect(await screen.findByText('إجمالي التبرعات')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /سجل التبرعات/ })).toHaveAttribute(
      'href',
      '/staff/donations',
    );
    expect(await screen.findByText('البنود ناقصة التمويل')).toBeInTheDocument();
    expect(screen.getByText('التبرعات حسب اليوم')).toBeInTheDocument();
    // Staff screens never offer the citizen donation action.
    expect(screen.queryByRole('link', { name: /تبرّع لبند/ })).toBeNull();
  });

  it('warns about deliveries recorded before expenses existed', async () => {
    user = { roles: ['ngo_admin'], organizations: [] };
    const data = summary();
    data.requests = { ...data.requests, deliveredWithoutExpense: 4 };
    routeFetch(data);
    renderPage();
    expect(
      await screen.findByText(/طلبات سُلّمت قبل تسجيل المصروفات/),
    ).toBeInTheDocument();
  });
});
