import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RouteErrorBoundary } from './RouteErrorBoundary.jsx';

function Throws({ message }) {
  throw new Error(message);
}
const renderWith = (message) =>
  render(
    <MemoryRouter>
      <RouteErrorBoundary>
        <Throws message={message} />
      </RouteErrorBoundary>
    </MemoryRouter>,
  );

describe('route error boundary (no blank screens)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('explains that a page needs a connection when offline', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderWith(
      'Failed to fetch dynamically imported module: /assets/StaffUsersPage.js',
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'هذه الصفحة تحتاج إلى اتصال بالإنترنت',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('دليل الطوارئ');
    expect(
      screen.getByRole('button', { name: 'إعادة المحاولة' }),
    ).toBeInTheDocument();
  });

  it('asks to reload after a release when a chunk is missing online', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    renderWith('Failed to fetch dynamically imported module: /assets/old.js');
    expect(screen.getByRole('alert')).toHaveTextContent('صدر تحديث لملاذ');
  });

  it('shows a generic recoverable error otherwise', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    renderWith('boom');
    expect(screen.getByRole('alert')).toHaveTextContent('تعذر عرض هذه الصفحة');
    expect(
      screen.getByRole('link', { name: 'الصفحة الرئيسية' }),
    ).toHaveAttribute('href', '/');
  });
});
