import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App from '../App.jsx';
import { publicStats, shortages } from '../test/finance-fixtures.js';

// Donations, transparency and finance pages inside the existing navigation.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const json = (body, status = 200) =>
  Promise.resolve({
    ok: status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  });
const userWith = (roles) => ({
  staffUserId: '44444444-4444-4444-8444-444444444444',
  username: 'qa',
  displayName: 'موظف تجريبي',
  roles,
  permissions: ['dashboard:read', 'requests:read'],
  organizations: roles.includes('platform_admin')
    ? []
    : [{ id: 'o1', name: 'منظمة تجريبية', role: roles[0] }],
});
function mockApi(user) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const path = String(url);
    if (path.endsWith('/auth/me'))
      return user
        ? json({ success: true, data: user })
        : json({ success: false, error: { code: 'UNAUTHENTICATED' } }, 401);
    if (path.endsWith('/stats/public'))
      return json({ success: true, data: publicStats });
    if (path.endsWith('/stats/shortages'))
      return json({ success: true, data: shortages });
    return json({
      success: true,
      data: [],
      meta: { total: 0, page: 1, pageSize: 25, totalPages: 1, totalAmount: 0 },
    });
  });
}
const renderAt = (path) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('citizen navigation', () => {
  it('links the donation and transparency pages from the header and footer', async () => {
    mockApi(null);
    renderAt('/');
    const header = await screen.findByRole('navigation', {
      name: 'التنقل الرئيسي',
    });
    expect(within(header).getByRole('link', { name: 'تبرّع' })).toHaveAttribute(
      'href',
      '/donate',
    );
    expect(
      within(header).getByRole('link', { name: 'الشفافية' }),
    ).toHaveAttribute('href', '/transparency');
    const footer = screen.getByRole('contentinfo');
    expect(
      within(footer).getByRole('link', { name: /تبرّع لدعم الاستجابة/ }),
    ).toBeInTheDocument();
    expect(
      within(footer).getByRole('link', { name: /الشفافية/ }),
    ).toBeInTheDocument();
  });

  it('keeps the citizen chatbot on the donation and transparency pages', async () => {
    mockApi(null);
    for (const path of ['/donate', '/transparency']) {
      renderAt(path);
      expect(
        await screen.findByRole('button', { name: 'افتح مساعد ملاذ' }),
      ).toBeInTheDocument();
      cleanup();
    }
  });
});

describe('staff navigation', () => {
  it('offers finance to organization staff, not the donor list', async () => {
    mockApi(userWith(['ngo_operator']));
    renderAt('/staff');
    const nav = await screen.findByRole('navigation', {
      name: 'التنقل في لوحة العمليات',
    });
    expect(within(nav).getByRole('link', { name: 'المالية' })).toHaveAttribute(
      'href',
      '/staff/finance',
    );
    expect(
      within(nav).queryByRole('link', { name: 'سجل التبرعات' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'افتح مساعد ملاذ' }),
    ).toBeNull();
  });

  it('refuses the donor list to organization staff', async () => {
    mockApi(userWith(['ngo_admin']));
    renderAt('/staff/donations');
    expect(
      await screen.findByRole('heading', { name: 'غير مصرح لك' }),
    ).toBeInTheDocument();
  });

  it('gives platform administrators the donor list in administration', async () => {
    const fetchMock = mockApi(userWith(['platform_admin']));
    renderAt('/staff/donations');
    expect(
      await screen.findByRole('heading', { name: 'سجل التبرعات' }),
    ).toBeInTheDocument();
    const nav = screen.getByRole('navigation', {
      name: 'التنقل في لوحة العمليات',
    });
    expect(
      within(nav).getByRole('link', { name: 'سجل التبرعات' }),
    ).toHaveAttribute('href', '/staff/donations');
    expect(
      fetchMock.mock.calls.some(([url]) =>
        /\/donations\?page=1&pageSize=25$/.test(String(url)),
      ),
    ).toBe(true);
    expect(
      screen.queryByRole('button', { name: 'افتح مساعد ملاذ' }),
    ).toBeNull();
  });
});
