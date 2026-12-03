import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrackingPage } from './TrackingPage.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const found = {
  success: true,
  data: {
    status: 'new',
    submittedAt: '2026-12-03T00:00:00.000Z',
    updatedAt: '2026-12-03T00:00:00.000Z',
    history: [{ status: 'new', at: '2026-12-03T00:00:00.000Z' }],
    center: {
      id: 'c',
      name: 'مركز ملاذ',
      city: 'الدقي',
      governorate: 'الجيزة',
      operationalStatus: 'active',
    },
  },
};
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
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      <MemoryRouter>
        <TrackingPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('tracking page', () => {
  it('formats typed or pasted codes and looks up the normalized code', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => reply(found));
    renderPage();
    const input = screen.getByLabelText('كود المتابعة');
    fireEvent.change(input, { target: { value: 'mz7k29' } });
    expect(input).toHaveValue('MZ-7K29');
    fireEvent.change(input, { target: { value: '  MZ–7K9D 4Q2H x8pm ' } }); // pasted
    expect(input).toHaveValue('MZ-7K9D-4Q2H-X8PM');
    fireEvent.submit(input.closest('form'));
    expect(
      await screen.findByText('مركز ملاذ', { exact: false }),
    ).toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls.at(-1)[1].body)).toEqual({
      trackingCode: 'MZ-7K9D-4Q2H-X8PM',
    });
  });

  it('explains an incomplete code in Arabic without calling the server', () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    renderPage();
    const input = screen.getByLabelText('كود المتابعة');
    fireEvent.change(input, { target: { value: 'MZ-7K2' } });
    fireEvent.submit(input.closest('form'));
    expect(screen.getByRole('alert')).toHaveTextContent('ناقص أو زيادة');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      404,
      {
        success: false,
        error: { code: 'NOT_FOUND', message: 'Tracking code was not found' },
      },
      /مش لاقيين طلب/,
    ],
    [
      429,
      {
        success: false,
        error: { code: 'TRACKING_TEMPORARILY_LIMITED', message: 'x' },
      },
      /محاولات كتير/,
    ],
  ])('shows the %s answer in Arabic', async (status, body, text) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => reply(body, status));
    renderPage();
    const input = screen.getByLabelText('كود المتابعة');
    fireEvent.change(input, { target: { value: 'MZ-7K29' } });
    fireEvent.submit(input.closest('form'));
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/Tracking code was not found/)).toBeNull();
  });
});
