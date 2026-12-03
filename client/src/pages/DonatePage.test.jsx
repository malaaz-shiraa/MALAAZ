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

let online = true;
vi.mock('../offline/OfflineProvider.jsx', () => ({
  useOffline: () => ({ online }),
}));

const { buildDonation, DonatePage, parseAmount, stepErrors } =
  await import('./DonatePage.jsx');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  online = true;
});

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const reply = (body, status = 200) =>
  Promise.resolve({
    ok: status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  });

const receipt = {
  success: true,
  data: {
    id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    amount: 250,
    currency: 'EGP',
    channel: 'vodafone_cash',
    earmarkNeedType: null,
    earmarkCenter: null,
    createdAt: '2026-12-03T10:00:00.000Z',
  },
};
const shortages = {
  success: true,
  data: {
    threshold: 0.5,
    underfunded: ['medical'],
    needTypes: [],
    unearmarkedIncoming: 0,
  },
};

// Routes the page's requests; `donation` answers POST /donations.
function mockApi(donation = () => reply(receipt, 201)) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
    if (String(url).endsWith('/stats/shortages')) return reply(shortages);
    if (String(url).includes('/centers')) return reply({ data: [], meta: {} });
    if (String(url).endsWith('/donations') && options?.method === 'POST')
      return donation(options);
    return reply({}, 404);
  });
}

const donationCalls = (fetchMock) =>
  fetchMock.mock.calls.filter(
    ([url, options]) =>
      String(url).endsWith('/donations') && options?.method === 'POST',
  );

const renderPage = (path = '/donate') =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <DonatePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const next = () =>
  fireEvent.click(screen.getByRole('button', { name: 'التالي' }));

// Money, 250 EGP, general, anonymous, Vodafone Cash → review.
async function fillToReview() {
  renderPage();
  next(); // type: money (default)
  fireEvent.click(screen.getByRole('button', { name: /250/ }));
  next();
  next(); // destination: general (default)
  fireEvent.click(screen.getByRole('radio', { name: 'فودافون كاش' }));
  next();
  await screen.findByRole('button', { name: 'تأكيد تسجيل التبرع' });
}

describe('donation form rules', () => {
  it('parses amounts, including Arabic digits, to two decimals', () => {
    expect(parseAmount('250')).toBe(250);
    expect(parseAmount('٧٥٫٥')).toBe(75.5);
    expect(parseAmount('1,000')).toBe(1000);
    for (const bad of ['', '0', '-5', '1.001', 'abc', '10000000.01'])
      expect(parseAmount(bad), bad).toBeNull();
  });

  it('builds exactly the API body', () => {
    const base = {
      kind: 'money',
      amount: '500',
      inKindDescription: '',
      destination: 'earmarked',
      needType: 'medical',
      centerId: '',
      anonymous: true,
      donorName: 'لن يُرسل',
      donorType: 'individual',
      country: ' ',
      channel: 'instapay',
    };
    expect(buildDonation(base)).toEqual({
      amount: 500,
      channel: 'instapay',
      donor_type: 'individual',
      donor_name: null,
      country: 'مصر',
      earmark_need_type: 'medical',
      earmark_center_id: null,
      in_kind_description: null,
    });
    expect(
      buildDonation({
        ...base,
        kind: 'in_kind',
        inKindDescription: ' 50 بطانية ',
        destination: 'general',
        anonymous: false,
        donorName: ' شركة النور ',
      }),
    ).toMatchObject({
      channel: 'in_kind',
      in_kind_description: '50 بطانية',
      donor_name: 'شركة النور',
      earmark_need_type: null,
    });
  });

  it('validates each step', () => {
    const form = {
      kind: 'in_kind',
      amount: '',
      inKindDescription: '',
      destination: 'earmarked',
      needType: '',
      centerId: '',
      anonymous: false,
      donorName: '',
      channel: '',
    };
    expect(Object.keys(stepErrors('amount', form)).sort()).toEqual([
      'amount',
      'inKindDescription',
    ]);
    expect(stepErrors('destination', form)).toHaveProperty('destination');
    expect(stepErrors('donor', { ...form, kind: 'money' })).toEqual({
      donorName: expect.any(String),
      channel: expect.any(String),
    });
  });
});

describe('donation journey', () => {
  it('records a donation once and never claims a payment', async () => {
    const fetchMock = mockApi();
    await fillToReview();
    expect(screen.getByText('تبرع عام لكل الاحتياجات')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد تسجيل التبرع' }));

    expect(await screen.findByText('لم يتم تحصيل أي مبلغ')).toBeInTheDocument();
    const calls = donationCalls(fetchMock);
    expect(calls).toHaveLength(1);
    const [, options] = calls[0];
    expect(options.headers['Idempotency-Key']).toMatch(UUID_V4);
    expect(JSON.parse(options.body)).toEqual({
      amount: 250,
      channel: 'vodafone_cash',
      donor_type: 'individual',
      donor_name: null,
      country: 'مصر',
      earmark_need_type: null,
      earmark_center_id: null,
      in_kind_description: null,
    });
    expect(document.body.textContent).not.toMatch(/تم الدفع|تمت عملية الدفع/);
  });

  it('retries a failed submission with the same key', async () => {
    let attempt = 0;
    const fetchMock = mockApi(() =>
      ++attempt === 1
        ? Promise.reject(new TypeError('network down'))
        : reply(receipt, 201),
    );
    await fillToReview();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد تسجيل التبرع' }));
    expect(await screen.findByText('لم يُسجَّل التبرع')).toBeInTheDocument();
    expect(screen.getByText(/لن يُسجَّل التبرع مرتين/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'إعادة المحاولة' }));
    await screen.findByText('لم يتم تحصيل أي مبلغ');
    const keys = donationCalls(fetchMock).map(
      ([, options]) => options.headers['Idempotency-Key'],
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('sends one request however often confirm is pressed', async () => {
    let release;
    const fetchMock = mockApi(
      () =>
        new Promise((resolve) => {
          release = () => resolve(reply(receipt, 201));
        }),
    );
    await fillToReview();
    const confirm = screen.getByRole('button', { name: 'تأكيد تسجيل التبرع' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(donationCalls(fetchMock)).toHaveLength(1));
    release();
    await screen.findByText('لم يتم تحصيل أي مبلغ');
    expect(donationCalls(fetchMock)).toHaveLength(1);
  });

  it('uses a new key when the donation changes after a failure', async () => {
    const fetchMock = mockApi(() => Promise.reject(new TypeError('down')));
    await fillToReview();
    fireEvent.click(screen.getByRole('button', { name: 'تأكيد تسجيل التبرع' }));
    await screen.findByText('لم يُسجَّل التبرع');
    fireEvent.click(screen.getByRole('button', { name: 'السابق' }));
    fireEvent.click(screen.getByRole('radio', { name: 'إنستاباي' }));
    next();
    fireEvent.click(
      await screen.findByRole('button', { name: 'تأكيد تسجيل التبرع' }),
    );
    await waitFor(() => expect(donationCalls(fetchMock)).toHaveLength(2));
    const [first, second] = donationCalls(fetchMock).map(
      ([, options]) => options.headers['Idempotency-Key'],
    );
    expect(first).not.toBe(second);
  });

  it('requires a description for an in-kind donation', async () => {
    mockApi();
    renderPage();
    fireEvent.click(screen.getByRole('radio', { name: /تبرع عيني/ }));
    next();
    fireEvent.change(screen.getByLabelText('القيمة التقديرية (جنيه)'), {
      target: { value: '700' },
    });
    next();
    expect(
      screen.getByText('صف ما تتبرع به (النوع والكمية).'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('وصف التبرع العيني'), {
      target: { value: '100 بطانية' },
    });
    next();
    expect(screen.getByRole('heading', { name: 'الوجهة' })).toBeInTheDocument();
  });

  it('preselects an underfunded need from the link (?need=medical)', async () => {
    mockApi();
    renderPage('/donate?need=medical');
    next();
    fireEvent.change(screen.getByLabelText('مبلغ آخر (جنيه)'), {
      target: { value: '75.5' },
    });
    next();
    expect(screen.getByRole('radio', { name: /تبرع مخصص/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'رعاية طبية' })).toBeChecked();
  });

  it('does not submit while offline', async () => {
    online = false;
    const fetchMock = mockApi();
    await fillToReview();
    expect(
      screen.getByRole('button', { name: 'تأكيد تسجيل التبرع' }),
    ).toBeDisabled();
    expect(screen.getByText('أنت غير متصل الآن')).toBeInTheDocument();
    expect(donationCalls(fetchMock)).toHaveLength(0);
  });
});
