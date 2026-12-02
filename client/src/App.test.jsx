import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App from './App.jsx';
import { createQueueRepository, QUEUE_DATABASE_NAME } from './offline/queue.js';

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

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(QUEUE_DATABASE_NAME);
    request.onsuccess = resolve;
    request.onerror = resolve;
    request.onblocked = resolve;
  });
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('malaz-chat-drafts');
    request.onsuccess = resolve;
    request.onerror = resolve;
    request.onblocked = resolve;
  });
});

describe('Citizen portal', () => {
  it('renders the Arabic home page and primary journeys', () => {
    renderApp();

    expect(
      screen.getByRole('heading', { name: /اطلب المساعدة/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'أرسل طلب مساعدة' }),
    ).toHaveAttribute('href', '/request');
    expect(screen.getByRole('link', { name: 'تابع طلبك' })).toHaveAttribute(
      'href',
      '/track',
    );
  });

  it('opens the floating citizen assistant without navigating away', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/centers'))
        return response({ success: true, data: [center], meta: { total: 1 } });
      throw new Error(`Unexpected request: ${url}`);
    });
    renderApp('/');

    const launcher = screen.getByRole('button', { name: 'افتح مساعد ملاذ' });
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(launcher);

    expect(await screen.findByText(/أهلًا بيك في ملاذ/)).toBeInTheDocument();
    expect(launcher).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('heading', { name: 'اطلب المساعدة وتابعها بأمان' }),
    ).toBeInTheDocument();

    fireEvent.click(launcher);
    expect(launcher).toHaveAttribute('aria-expanded', 'false');

    // Reopening keeps the same conversation mounted (no reload, no navigation).
    fireEvent.click(launcher);
    expect(launcher).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/أهلًا بيك في ملاذ/)).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'اطلب المساعدة وتابعها بأمان' }),
    ).toBeInTheDocument();
  });

  it('opens the floating assistant from the home-page call to action', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/centers'))
        return response({ success: true, data: [center], meta: { total: 1 } });
      throw new Error(`Unexpected request: ${url}`);
    });
    renderApp('/');

    fireEvent.click(screen.getByRole('button', { name: 'تحدث مع مساعد ملاذ' }));
    expect(await screen.findByText(/أهلًا بيك في ملاذ/)).toBeInTheDocument();
  });

  it('completes a request through the floating assistant with one submission', async () => {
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
                urgent: false,
              },
            },
            201,
          );
        throw new Error(`Unexpected request: ${url}`);
      });
    renderApp('/');

    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    await screen.findByText(/أهلًا بيك في ملاذ/);
    const describe = screen.getByLabelText('وصف احتياجك');

    // Empty and whitespace-only messages are never sent.
    fireEvent.keyDown(describe, { key: 'Enter' });
    fireEvent.change(describe, { target: { value: '   ' } });
    fireEvent.keyDown(describe, { key: 'Enter' });
    expect(screen.getByLabelText('وصف احتياجك')).toBeInTheDocument();

    // Shift+Enter keeps writing (a new line), Enter sends a multiline message.
    fireEvent.change(describe, { target: { value: 'نحتاج مياه شرب' } });
    expect(fireEvent.keyDown(describe, { key: 'Enter', shiftKey: true })).toBe(
      true,
    );
    expect(screen.getByLabelText('وصف احتياجك')).toBeInTheDocument();
    fireEvent.change(describe, {
      target: { value: 'نحتاج مياه شرب\nالمية مقطوعة من يومين' },
    });
    expect(fireEvent.keyDown(describe, { key: 'Enter' })).toBe(false);

    // The count step is optional; a typed count is echoed as typed.
    const count = await screen.findByLabelText('عدد الأشخاص');
    expect(
      screen.getByRole('button', { name: 'مش متأكد' }),
    ).toBeInTheDocument();
    fireEvent.change(count, { target: { value: '٥' } });
    fireEvent.keyDown(count, { key: 'Enter' });
    expect(await screen.findByText('٥')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'مش متأكد' })).toBeNull();

    // Center from the custom dropdown, with the keyboard.
    const centerSelect = await screen.findByRole('button', {
      name: /مركز المساعدة/,
    });
    fireEvent.keyDown(centerSelect, { key: 'ArrowDown' });
    const listbox = screen.getByRole('listbox');
    expect(
      screen.getByRole('option', { name: /مركز ملاذ - الدقي/ }),
    ).toBeInTheDocument();
    fireEvent.keyDown(listbox, { key: 'Enter' });

    // Review before sending shows the normalized count.
    expect(
      await screen.findByText('5', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/requests')),
    ).toBe(false);
    const confirm = screen.getByRole('button', { name: 'تأكيد وإرسال الطلب' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(await screen.findByText('MZ-0123-4567-89AB')).toBeInTheDocument();
    const submissions = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(submissions).toHaveLength(1);
    expect(JSON.parse(submissions[0][1].body)).toEqual({
      center_id: center.id,
      text: 'نحتاج مياه شرب\nالمية مقطوعة من يومين\nعددنا 5 أفراد',
    });
    expect(submissions[0][1].headers['Idempotency-Key']).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it('minimizes, restores and closes the assistant, keeping the draft', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (String(url).includes('/centers'))
        return response({ success: true, data: [center], meta: { total: 1 } });
      throw new Error(`Unexpected request: ${url}`);
    });
    const view = renderApp('/');
    const launcher = screen.getByRole('button', { name: 'افتح مساعد ملاذ' });
    fireEvent.click(launcher);
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, { target: { value: 'محتاجين بطاطين للأطفال' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await screen.findByLabelText('عدد الأشخاص');

    const widget = document.querySelector('.citizen-chat-widget');
    fireEvent.click(screen.getByRole('button', { name: 'تصغير المحادثة' }));
    expect(widget).toHaveAttribute('data-chat-state', 'minimized');
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'توسيع المحادثة' }));
    expect(widget).toHaveAttribute('data-chat-state', 'open');
    expect(screen.getByText('محتاجين بطاطين للأطفال')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'إغلاق المحادثة' }));
    expect(widget).toHaveAttribute('data-chat-state', 'closed');
    expect(screen.getByRole('dialog', { hidden: true })).not.toBeVisible();
    fireEvent.click(launcher);
    expect(await screen.findByLabelText('عدد الأشخاص')).toBeVisible();

    // A full reload restores the saved draft from this device.
    await new Promise((resolve) => setTimeout(resolve, 400));
    view.unmount();
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    expect(
      await screen.findByText('محتاجين بطاطين للأطفال'),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('عدد الأشخاص')).toBeInTheDocument();
  });

  it('keeps the review after a rejected submission and retries with the same key', async () => {
    let attempts = 0;
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, options = {}) => {
        if (String(url).includes('/centers'))
          return response({
            success: true,
            data: [center],
            meta: { total: 1 },
          });
        if (String(url).endsWith('/requests') && options.method === 'POST') {
          attempts += 1;
          if (attempts === 1)
            return response(
              {
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'تعذر قبول الطلب' },
              },
              400,
            );
          return response(
            {
              success: true,
              data: {
                tracking_code: 'MZ-AAAA-BBBB-CCCC',
                status: 'new',
                created_at: '2026-11-27T00:00:00.000Z',
                urgent: false,
              },
            },
            201,
          );
        }
        throw new Error(`Unexpected request: ${url}`);
      });
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, { target: { value: 'محتاجين علاج لأمي' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'مش متأكد' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /مركز المساعدة/ }),
    );
    fireEvent.click(screen.getByRole('option', { name: /مركز ملاذ - الدقي/ }));
    expect(
      await screen.findByText('غير محدد', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال الطلب' }));
    expect(await screen.findByText(/تعذر/)).toBeInTheDocument();
    expect(
      screen.getByText('محتاجين علاج لأمي', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد وإرسال الطلب' }));
    expect(await screen.findByText('MZ-AAAA-BBBB-CCCC')).toBeInTheDocument();

    const posts = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(posts).toHaveLength(2);
    expect(posts[0][1].headers['Idempotency-Key']).toBe(
      posts[1][1].headers['Idempotency-Key'],
    );
    expect(JSON.parse(posts[1][1].body).text).toBe('محتاجين علاج لأمي');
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

  it('queues a lost response with the original idempotency key', async () => {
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
          return Promise.reject(new Error('lost'));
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
    expect(
      await screen.findByRole('heading', {
        name: 'لم يصل الطلب إلى المنظمة بعد',
      }),
    ).toBeInTheDocument();

    const submissions = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(submissions).toHaveLength(1);
    const [queued] = await createQueueRepository().list();
    expect(queued.idempotencyKey).toBe(
      submissions[0][1].headers['Idempotency-Key'],
    );
    expect(queued.text).toBe('نحتاج مياه شرب');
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

  it('explains denied location permission and keeps manual selection', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({ success: true, data: [center], meta: { total: 1 } }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((_onSuccess, onError) =>
          onError({ code: 1, message: 'denied' }),
        ),
      },
    });
    renderApp('/request');

    await screen.findByRole('option', { name: /مركز ملاذ/ });
    fireEvent.click(screen.getByRole('button', { name: /حدد أقرب مركز/ }));

    expect(screen.getByText(/لم يُسمح بالوصول إلى الموقع/)).toBeInTheDocument();
    expect(screen.getByLabelText('مركز المساعدة')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('مركز المساعدة'), {
      target: { value: center.id },
    });
    expect(screen.getByText('سيُرسل طلبك إلى')).toBeInTheDocument();
  });

  it('distinguishes an unavailable position from a denied permission', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      response({ success: true, data: [center], meta: { total: 1 } }),
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: vi.fn((_onSuccess, onError) =>
          onError({ code: 2, message: 'unavailable' }),
        ),
      },
    });
    renderApp('/request');

    await screen.findByRole('option', { name: /مركز ملاذ/ });
    fireEvent.click(screen.getByRole('button', { name: /حدد أقرب مركز/ }));
    expect(screen.getByText(/تعذر تحديد موقعك الآن/)).toBeInTheDocument();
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
    expect(await screen.findByText('مكانان')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('نوع المكان'), {
      target: { value: 'aid_center' },
    });
    expect(await screen.findByText('مكان واحد')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'القائمة' }));
    expect(screen.getByText(center.name)).toBeInTheDocument();
    expect(screen.queryByText(clinic.name)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('نوع المكان'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByLabelText('بحث'), {
      target: { value: 'عيادة' },
    });
    expect(await screen.findByText('مكان واحد')).toBeInTheDocument();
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
    await screen.findByText('مكانان');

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
    await screen.findByText('مكان واحد');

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
