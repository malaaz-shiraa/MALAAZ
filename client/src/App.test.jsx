import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App from './App.jsx';

const center = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'مركز ملاذ - الدقي',
  type: 'aid_center',
  location: {
    latitude: 30.04,
    longitude: 31.2,
    governorate: 'الجيزة',
    city: 'الدقي',
  },
  phone: null,
  managedBy: 'ملاذ',
  operationalStatus: 'active',
  statusNote: null,
  statusUpdatedAt: '2026-11-27T00:00:00.000Z',
};

function response(body, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  });
}

function renderApp(path = '/') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Citizen portal', () => {
  it('renders the Arabic home page and primary journeys', () => {
    renderApp();

    expect(
      screen.getByRole('heading', { name: /المساعدة تبدأ/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'أرسل طلب مساعدة' }),
    ).toHaveAttribute('href', '/request');
    expect(screen.getByRole('link', { name: 'تابع طلبك' })).toHaveAttribute(
      'href',
      '/track',
    );
  });

  it('submits only center_id and text and shows a real tracking code', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, options = {}) => {
        if (String(url).includes('/centers'))
          return response({
            success: true,
            data: [center],
            meta: { total: 1 },
          });
        if (String(url).endsWith('/requests') && options.method === 'POST')
          return response(
            {
              success: true,
              data: {
                tracking_code: 'MZ-0123-4567-89AB',
                status: 'new',
                created_at: '2026-11-27T00:00:00.000Z',
              },
            },
            201,
          );
        throw new Error(`Unexpected request: ${url}`);
      });
    renderApp('/request');

    await screen.findByRole('option', { name: /مركز ملاذ/ });
    fireEvent.change(screen.getByLabelText('وصف الاحتياج'), {
      target: { value: 'نحتاج مياه شرب لخمسة أشخاص' },
    });
    fireEvent.change(screen.getByLabelText('مركز المساعدة'), {
      target: { value: center.id },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب المساعدة' }));

    expect(await screen.findByText('MZ-0123-4567-89AB')).toBeInTheDocument();
    const submission = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(JSON.parse(submission[1].body)).toEqual({
      center_id: center.id,
      text: 'نحتاج مياه شرب لخمسة أشخاص',
    });
    expect(submission[1].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reuses the same idempotency key when the same submission is retried', async () => {
    let submissionCount = 0;
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, options = {}) => {
        if (String(url).includes('/centers')) {
          return response({
            success: true,
            data: [center],
            meta: { total: 1 },
          });
        }
        if (String(url).endsWith('/requests') && options.method === 'POST') {
          submissionCount += 1;
          if (submissionCount === 1) return Promise.reject(new Error('lost'));
          return response(
            {
              success: true,
              data: {
                tracking_code: 'MZ-0123-4567-89AB',
                status: 'new',
                created_at: '2026-11-27T00:00:00.000Z',
              },
            },
            200,
          );
        }
        throw new Error(`Unexpected request: ${url}`);
      });
    renderApp('/request');

    await screen.findByRole('option', { name: /مركز ملاذ/ });
    fireEvent.change(screen.getByLabelText('وصف الاحتياج'), {
      target: { value: 'نحتاج مياه شرب' },
    });
    fireEvent.change(screen.getByLabelText('مركز المساعدة'), {
      target: { value: center.id },
    });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب المساعدة' }));
    await waitFor(() => expect(submissionCount).toBe(1));
    await screen.findByText('lost');

    fireEvent.click(screen.getByRole('button', { name: 'إرسال طلب المساعدة' }));
    expect(await screen.findByText('MZ-0123-4567-89AB')).toBeInTheDocument();

    const submissions = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(submissions).toHaveLength(2);
    expect(submissions[0][1].headers['Idempotency-Key']).toBe(
      submissions[1][1].headers['Idempotency-Key'],
    );
  });

  it('uses GPS locally to select a center without transmitting coordinates', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() =>
        response({ success: true, data: [center], meta: { total: 1 } }),
      );
    const getCurrentPosition = vi.fn((onSuccess) =>
      onSuccess({ coords: { latitude: 30.041, longitude: 31.201 } }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });
    renderApp('/request');

    await screen.findByRole('option', { name: /مركز ملاذ/ });
    fireEvent.click(screen.getByRole('button', { name: /حدد أقرب مركز/ }));

    expect(screen.getByLabelText('مركز المساعدة')).toHaveValue(center.id);
    expect(
      screen.getByText('تم اختيار أقرب مركز نشط على جهازك.'),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.every(
        ([url]) =>
          !String(url).includes('latitude') &&
          !String(url).includes('longitude'),
      ),
    ).toBe(true);
  });

  it('tracks a request and renders only safe public status information', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({
        success: true,
        data: {
          status: 'in_review',
          updatedAt: '2026-11-27T00:00:00.000Z',
          center: {
            id: center.id,
            name: center.name,
            city: 'الدقي',
            governorate: 'الجيزة',
            operationalStatus: 'active',
          },
        },
      }),
    );
    renderApp('/track');

    fireEvent.change(screen.getByLabelText('كود المتابعة'), {
      target: { value: 'MZ-0123-4567-89AB' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));

    expect(
      await screen.findByRole('heading', { name: 'قيد المراجعة' }),
    ).toBeInTheDocument();
    expect(screen.getByText(center.name)).toBeInTheDocument();
  });

  it('keeps map and list filters synchronized from cached API data', async () => {
    const clinic = {
      ...center,
      id: '22222222-2222-4222-8222-222222222222',
      name: 'عيادة ملاذ',
      type: 'clinic',
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({
        success: true,
        data: [center, clinic],
        meta: { total: 2, page: 1, totalPages: 1 },
      }),
    );
    renderApp('/centers');
    expect(await screen.findByText('2 مكانًا')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('نوع المكان'), {
      target: { value: 'aid_center' },
    });
    expect(await screen.findByText('1 مكانًا')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'القائمة' }));
    expect(screen.getByText(center.name)).toBeInTheDocument();
    expect(screen.queryByText(clinic.name)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('نوع المكان'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('بحث'), {
      target: { value: 'عيادة' },
    });
    expect(await screen.findByText('1 مكانًا')).toBeInTheDocument();
    expect(screen.getByText(clinic.name)).toBeInTheDocument();
    expect(screen.queryByText(center.name)).not.toBeInTheDocument();
  });

  it('finds the nearest active aid center locally without sending GPS', async () => {
    const farCenter = {
      ...center,
      id: '33333333-3333-4333-8333-333333333333',
      name: 'مركز بعيد',
      location: { ...center.location, latitude: 30.4, longitude: 31.5 },
    };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({
        success: true,
        data: [farCenter, center],
        meta: { total: 2, page: 1, totalPages: 1 },
      }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((success) =>
          success({ coords: { latitude: 30.041, longitude: 31.201 } }),
        ),
      },
    });
    renderApp('/centers');
    await screen.findByText('2 مكانًا');

    fireEvent.click(screen.getByRole('button', { name: /أقرب مركز مساعدة/ }));

    expect(
      await screen.findByText(/أقرب مركز مساعدة نشط يبعد/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('اختيار يدوي')).toHaveValue(center.id);
    expect(
      fetchMock.mock.calls.every(
        ([url]) =>
          !String(url).includes('latitude') &&
          !String(url).includes('longitude'),
      ),
    ).toBe(true);
  });

  it('keeps manual center selection available when geolocation is denied', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({
        success: true,
        data: [center],
        meta: { total: 1, page: 1, totalPages: 1 },
      }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((_success, error) => error()),
      },
    });
    renderApp('/centers');
    await screen.findByText('1 مكانًا');

    fireEvent.click(screen.getByRole('button', { name: /أقرب مركز مساعدة/ }));

    expect(
      await screen.findByText(/تعذر الوصول إلى موقعك/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('اختيار يدوي')).toBeInTheDocument();
  });

  it('renders guide source attribution and pending-review warning', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({
        success: true,
        data: [
          {
            id: 'gd_safety_01',
            category: 'safety',
            icon: 'shield',
            title: 'السلامة أثناء الطوارئ',
            summary: 'إرشادات مختصرة',
            steps: ['ابق هادئًا'],
            warnings: ['ابتعد عن الخطر'],
            source: 'مصدر موثوق',
            sourceUrl: 'https://example.com',
            reviewStatus: 'pending_expert_review',
            updatedAt: '2026-11-27T00:00:00Z',
          },
        ],
        meta: { total: 1 },
      }),
    );
    renderApp('/guide');

    expect(
      await screen.findByText('السلامة أثناء الطوارئ'),
    ).toBeInTheDocument();
    expect(screen.getByText('قيد مراجعة خبير')).toBeInTheDocument();
    expect(screen.getByText('المصدر: مصدر موثوق')).toBeInTheDocument();
  });
});
