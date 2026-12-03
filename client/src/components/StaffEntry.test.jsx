import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App from '../App.jsx';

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
const userWith = (roles, permissions) => ({
  staffUserId: '44444444-4444-4444-8444-444444444444',
  username: 'qa',
  displayName: 'موظف تجريبي',
  roles,
  permissions,
  organizations: roles.includes('platform_admin')
    ? []
    : [{ id: 'o1', name: 'منظمة تجريبية', role: roles[0] }],
});
function mockApi(user) {
  vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    if (String(url).endsWith('/auth/me'))
      return user
        ? json({ success: true, data: user })
        : json({ success: false, error: { code: 'UNAUTHENTICATED' } }, 401);
    return json({
      success: true,
      data: [],
      meta: { total: 0, page: 1, pageSize: 25 },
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
// The header entry (the footer has a second link with the same name).
const headerEntry = async () =>
  within(await screen.findByRole('banner')).getByRole('link', {
    name: 'دخول الإدارة',
  });

describe('staff entry from the citizen site', () => {
  it('shows "دخول الإدارة" in the header, linking to the staff area', async () => {
    mockApi(null);
    renderAt('/');
    const entry = await headerEntry();
    expect(entry).toHaveAttribute('href', '/staff');
    expect(entry).toHaveClass('btn-secondary');
    // The citizen CTA stays the primary action.
    expect(
      within(screen.getByRole('banner')).getByRole('link', {
        name: /طلب مساعدة/,
      }),
    ).toHaveClass('btn-primary');
    // The footer offers the same entry.
    expect(
      within(screen.getByRole('contentinfo')).getByRole('link', {
        name: 'دخول الإدارة',
      }),
    ).toHaveAttribute('href', '/staff');
  });

  it('sends signed-out users to the admin login page, without the citizen chatbot', async () => {
    mockApi(null);
    renderAt('/');
    fireEvent.click(await headerEntry());
    expect(
      await screen.findByRole('heading', { name: 'تسجيل دخول الإدارة' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('بوابة المنظمات وفرق إدارة المساعدات'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /العودة للصفحة الرئيسية/ }),
    ).toHaveAttribute('href', '/');
    expect(screen.getByLabelText('اسم المستخدم')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'افتح مساعد ملاذ' }),
    ).toBeNull();
  });

  it('opens the dashboard for a signed-in organization user, without platform administration', async () => {
    mockApi(userWith(['ngo_viewer'], ['dashboard:read', 'requests:read']));
    renderAt('/');
    fireEvent.click(await headerEntry());
    expect(
      await screen.findByRole('navigation', {
        name: 'التنقل في لوحة العمليات',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('إدارة المنصة')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'افتح مساعد ملاذ' }),
    ).toBeNull();
  });

  it('keeps platform pages for platform administrators only', async () => {
    mockApi(
      userWith(
        ['ngo_admin'],
        ['dashboard:read', 'requests:read', 'organization:manage'],
      ),
    );
    renderAt('/staff/users');
    expect(
      await screen.findByRole('heading', { name: 'غير مصرح لك' }),
    ).toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();
    mockApi(
      userWith(
        ['platform_admin'],
        ['platform:admin', 'dashboard:read', 'requests:read'],
      ),
    );
    renderAt('/staff');
    expect(await screen.findByText('إدارة المنصة')).toBeInTheDocument();
  });
});
