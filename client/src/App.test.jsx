import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  getDefaultNormalizer,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import App from './App.jsx';
import { saveChatDraft } from './chat/draft-store.js';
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

async function waitForCenterCombobox() {
  return screen.findByRole('button', { name: 'فتح قائمة مركز المساعدة' });
}

async function chooseTestCenter() {
  fireEvent.click(await waitForCenterCombobox());
  fireEvent.click(
    await screen.findByRole('option', { name: /مركز ملاذ - الدقي/ }),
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
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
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
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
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
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        )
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
      text: '[ملخص راجعه المواطن] الاحتياجات: غير محدد | عدد الأشخاص: 5\nنحتاج مياه شرب\nالمية مقطوعة من يومين',
    });
    expect(submissions[0][1].headers['Idempotency-Key']).toMatch(
      /^[0-9a-f-]{36}$/,
    );
  });

  it('minimizes, restores and closes the assistant, keeping the draft', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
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
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        )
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
    expect(JSON.parse(posts[1][1].body).text).toBe(
      '[ملخص راجعه المواطن] الاحتياجات: غير محدد | عدد الأشخاص: غير محدد\nمحتاجين علاج لأمي',
    );
  });

  it('understands a natural message, confirms, takes corrections and submits once', async () => {
    const draftOf = (needs, count, status) => ({
      has_description: true,
      need_types: needs,
      people_count: count,
      people_count_status: status,
    });
    const turnReply = (step, message, draft, extra = {}) => ({
      success: true,
      data: {
        draft,
        asked: ['people_count'],
        adds_detail: false,
        next: { step, message, suggestions: [] },
        understanding: {
          intent: 'answer',
          need_types_added: [],
          need_types_removed: [],
          people_count_changed: false,
          confidence: { need_types: 0.8, people_count: 0.9 },
        },
        provenance: {
          provider: 'malaz_conversation_mock',
          provider_version: '1',
          mode: 'mock',
        },
        ...extra,
      },
    });
    const replies = [
      turnReply(
        'people_count',
        'فهمت إنكم محتاجين أكل ومياه. يعني انتو 3 أشخاص؟',
        draftOf(['food', 'water'], 3, 'proposed'),
        {
          adds_detail: true,
          next: {
            step: 'people_count',
            message: 'فهمت إنكم محتاجين أكل ومياه. يعني انتو 3 أشخاص؟',
            suggestions: [
              { label: 'أيوه، 3', value: 'أيوه', kind: 'reply' },
              { label: 'عدد تاني', value: '', kind: 'compose' },
              { label: 'مش متأكد', value: 'مش متأكد', kind: 'reply' },
            ],
          },
        },
      ),
      turnReply(
        'center',
        'تمام، 3 أفراد. فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.',
        draftOf(['food', 'water'], 3, 'stated'),
      ),
      turnReply(
        'review',
        'تمام، عدّلت العدد لـ 5. راجع طلبك بالتعديل الجديد.',
        draftOf(['food', 'water'], 5, 'stated'),
      ),
    ];
    const turns = [];
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, options = {}) => {
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        )
          return response({
            success: true,
            data: [center],
            meta: { total: 1 },
          });
        if (String(url).endsWith('/conversation/turn')) {
          turns.push(JSON.parse(options.body));
          return response(replies.shift());
        }
        if (String(url).endsWith('/requests') && options.method === 'POST')
          return response(
            {
              success: true,
              data: {
                tracking_code: 'MZ-CHAT-0001-AAAA',
                status: 'new',
                created_at: '2026-12-03T00:00:00.000Z',
                urgent: false,
              },
            },
            201,
          );
        throw new Error(`Unexpected request: ${url}`);
      });
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, {
      target: { value: 'أنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين' },
    });
    fireEvent.keyDown(box, { key: 'Enter' });

    expect(await screen.findByText(/يعني انتو 3 أشخاص؟/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'أيوه، 3' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /مركز المساعدة/ }),
    );
    fireEvent.click(screen.getByRole('option', { name: /مركز ملاذ - الدقي/ }));
    expect(
      await screen.findByText('أكل، مياه', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('3', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();

    // A correction typed at the review updates the draft and returns to it.
    const message = screen.getByLabelText('رسالة لمساعد ملاذ');
    fireEvent.change(message, { target: { value: 'لا احنا 5 مش 3' } });
    fireEvent.keyDown(message, { key: 'Enter' });
    expect(
      await screen.findByText('5', { selector: '.chat-review-row p' }),
    ).toBeInTheDocument();

    // Each turn carries the latest message and structured context only.
    expect(turns.map((t) => t.message)).toEqual([
      'أنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين',
      'أيوه',
      'لا احنا 5 مش 3',
    ]);
    expect(turns.map((t) => t.pending_field)).toEqual([
      'description',
      'people_count',
      'review',
    ]);
    for (const t of turns)
      expect(Object.keys(t).sort()).toEqual([
        'asked',
        'draft',
        'message',
        'pending_field',
      ]);
    expect(JSON.stringify(turns.slice(1))).not.toContain('طفلين');
    expect(JSON.stringify(turns)).not.toContain(center.id);

    const confirm = screen.getByRole('button', { name: 'تأكيد وإرسال الطلب' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByText('MZ-CHAT-0001-AAAA')).toBeInTheDocument();
    const posts = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/requests'),
    );
    expect(posts).toHaveLength(1);
    expect(JSON.parse(posts[0][1].body)).toEqual({
      center_id: center.id,
      text: '[ملخص راجعه المواطن] الاحتياجات: أكل، مياه | عدد الأشخاص: 5\nأنا عندي طفلين ومحتاج أكل ومياه ومش عارف أروح فين',
    });
  });

  describe('optimistic messages (delayed fake AI, no network)', () => {
    const fresh = {
      has_description: false,
      need_types: [],
      people_count: null,
      people_count_status: 'not_mentioned',
    };
    const turnReply = (message, mode = 'remote') => ({
      success: true,
      data: {
        draft: { ...fresh, has_description: true, need_types: ['water'] },
        asked: ['people_count'],
        adds_detail: true,
        next: { step: 'people_count', message, suggestions: [] },
        understanding: null,
        provenance: {
          provider: mode === 'remote' ? 'gemini' : 'malaz_conversation_mock',
          provider_version: 'x',
          mode,
        },
      },
    });
    // A turn endpoint that answers only when the test says so.
    function delayedTurns() {
      const pending = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        )
          return response({
            success: true,
            data: [center],
            meta: { total: 1 },
          });
        if (String(url).endsWith('/conversation/turn'))
          return new Promise((resolve) => pending.push(resolve));
        throw new Error(`Unexpected request: ${url}`);
      });
      return {
        pending,
        answer: async (body, status = 200) => {
          await act(async () => {
            pending.shift()({
              ok: status < 300,
              status,
              json: () => Promise.resolve(body),
            });
          });
        },
      };
    }
    // Exact text, line breaks included (no whitespace collapsing).
    const bubbles = (text) =>
      screen.queryAllByText(text, {
        selector: '.chat-message-user p',
        normalizer: getDefaultNormalizer({ collapseWhitespace: false }),
      });
    const open = async () => {
      renderApp('/');
      fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
      return screen.findByLabelText('وصف احتياجك');
    };

    it('shows the message and clears the composer before the reply, then reconciles once', async () => {
      const turns = delayedTurns();
      const box = await open();
      fireEvent.change(box, { target: { value: 'محتاجين مياه للعيلة' } });
      fireEvent.keyDown(box, { key: 'Enter' });

      // Immediately: bubble visible, composer empty, typing indicator below.
      expect(bubbles('محتاجين مياه للعيلة')).toHaveLength(1);
      expect(box).toHaveValue('');
      expect(screen.getByText('بنراجع رسالتك…')).toBeInTheDocument();
      expect(turns.pending).toHaveLength(1);
      const transcript = document.querySelector('.chat-transcript');
      const last = [...transcript.querySelectorAll('.chat-message')].at(-1);
      expect(last).toHaveClass('chat-typing');

      // Typing the next message while waiting is fine; sending it is not.
      fireEvent.change(box, { target: { value: 'وكمان بطاطين' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(turns.pending).toHaveLength(1);
      expect(bubbles('وكمان بطاطين')).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'إرسال' })).toBeDisabled();

      await turns.answer(turnReply('تمام، وصلتني. كام شخص؟'));
      expect(
        await screen.findByText('تمام، وصلتني. كام شخص؟'),
      ).toBeInTheDocument();
      expect(bubbles('محتاجين مياه للعيلة')).toHaveLength(1);
      expect(
        document.querySelector('.chat-message-user.is-pending'),
      ).toBeNull();
      // The text typed while waiting is kept.
      expect(screen.getByLabelText('عدد الأشخاص')).toHaveValue('وكمان بطاطين');
    });

    it('sends a multiline Arabic message with Shift+Enter, exactly once', async () => {
      const turns = delayedTurns();
      const box = await open();
      fireEvent.change(box, { target: { value: 'السطر الأول' } });
      expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(
        true,
      );
      expect(turns.pending).toHaveLength(0);
      fireEvent.change(box, {
        target: { value: 'السطر الأول\nالسطر التاني محتاجين أكل' },
      });
      fireEvent.keyDown(box, { key: 'Enter' });
      fireEvent.click(screen.getByRole('button', { name: 'إرسال' }));
      expect(turns.pending).toHaveLength(1);
      expect(bubbles('السطر الأول\nالسطر التاني محتاجين أكل')).toHaveLength(1);
      await turns.answer(turnReply('تمام.', 'fallback'));
      expect(
        await screen.findByText(/Gemini مش متاح دلوقتي/),
      ).toBeInTheDocument();
      expect(bubbles('السطر الأول\nالسطر التاني محتاجين أكل')).toHaveLength(1);
    });

    it('keeps the pending message through minimize and restore', async () => {
      const turns = delayedTurns();
      const box = await open();
      fireEvent.change(box, { target: { value: 'محتاجين علاج' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      fireEvent.click(screen.getByRole('button', { name: 'تصغير المحادثة' }));
      fireEvent.click(screen.getByRole('button', { name: 'توسيع المحادثة' }));
      expect(bubbles('محتاجين علاج')).toHaveLength(1);
      await turns.answer(turnReply('سلامتك. كام شخص؟'));
      expect(await screen.findByText('سلامتك. كام شخص؟')).toBeInTheDocument();
      expect(bubbles('محتاجين علاج')).toHaveLength(1);
    });

    it('recovers a message left pending when the page closed, with a retry', async () => {
      await saveChatDraft({
        version: 2,
        step: 'description',
        description: '',
        structured: fresh,
        asked: [],
        centerId: '',
        suggestions: [],
        editing: null,
        messages: [
          { id: 'w', role: 'assistant', text: 'أهلًا بيك في ملاذ.' },
          {
            id: 'p1',
            role: 'user',
            text: 'محتاجين مياه',
            value: 'محتاجين مياه',
            status: 'pending',
          },
        ],
      });
      const turns = delayedTurns();
      await open();
      expect(bubbles('محتاجين مياه')).toHaveLength(1);
      const retry = await screen.findByRole('button', {
        name: 'إعادة المحاولة',
      });
      fireEvent.click(retry);
      expect(turns.pending).toHaveLength(1);
      await turns.answer(turnReply('تمام. كام شخص؟'));
      expect(await screen.findByText('تمام. كام شخص؟')).toBeInTheDocument();
      expect(bubbles('محتاجين مياه')).toHaveLength(1);
      expect(
        screen.queryByRole('button', { name: 'إعادة المحاولة' }),
      ).toBeNull();
    });

    it('a message the guided questions reject stays visible and can be edited', async () => {
      const turns = delayedTurns();
      const box = await open();
      fireEvent.change(box, { target: { value: 'اكل' } });
      fireEvent.keyDown(box, { key: 'Enter' });
      // Server down → guided questions locally, which need more detail.
      await turns.answer({ success: false }, 503);
      expect(await screen.findByText(/تفاصيل أكتر/)).toBeInTheDocument();
      expect(bubbles('اكل')).toHaveLength(1);
      fireEvent.change(box, { target: { value: 'نص جديد' } });
      fireEvent.click(screen.getByRole('button', { name: 'تعديل' }));
      // Newer text in the composer is never overwritten.
      expect(box).toHaveValue('نص جديد');
      expect(bubbles('اكل')).toHaveLength(0);
    });
  });

  it('says honestly whether Gemini, a fallback or local rules answered', async () => {
    const reply = (mode, message, step = 'description') => ({
      success: true,
      data: {
        draft: {
          has_description: false,
          need_types: [],
          people_count: null,
          people_count_status: 'not_mentioned',
        },
        asked: [],
        adds_detail: false,
        next: { step, message, suggestions: [] },
        understanding: {
          intent: 'question',
          need_types_added: [],
          need_types_removed: [],
          people_count_changed: false,
          is_urgent: false,
          faq_topic: 'tracking',
          confidence: { need_types: 0, people_count: 0 },
        },
        provenance: {
          provider: mode === 'remote' ? 'gemini' : 'malaz_conversation_mock',
          provider_version: '1',
          mode,
        },
      },
    });
    const replies = [
      reply(
        'remote',
        'بعد ما تبعت الطلب هتاخد كود متابعة. لو محتاج مساعدة، احكيلي محتاج إيه.',
      ),
      reply('fallback', 'أهلًا بيك. احكيلي باختصار: محتاج مساعدة في إيه؟'),
    ];
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
        return response({ success: true, data: [center], meta: { total: 1 } });
      if (String(url).endsWith('/conversation/turn'))
        return response(replies.shift());
      throw new Error(`Unexpected request: ${url}`);
    });
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    // Before any reply, no provider is claimed.
    expect(await screen.findByText(/مساعد آلي · متاح/)).toBeInTheDocument();
    expect(screen.queryByText(/Gemini/)).toBeNull();
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, { target: { value: 'ازاي اتابع طلبي؟' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText(/هتاخد كود متابعة/)).toBeInTheDocument();
    expect(screen.getByText(/اتفهمت بنموذج Gemini/)).toBeInTheDocument();
    expect(screen.getByText(/مساعد آلي · Gemini/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('وصف احتياجك'), {
      target: { value: 'السلام عليكم' },
    });
    fireEvent.keyDown(screen.getByLabelText('وصف احتياجك'), { key: 'Enter' });
    expect(
      await screen.findByText(/Gemini مش متاح دلوقتي/),
    ).toBeInTheDocument();
    expect(screen.getByText(/مساعد آلي · قواعد محلية/)).toBeInTheDocument();
  });

  it('falls back to guided questions when the assistant is unavailable', async () => {
    let turnCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
        return response({ success: true, data: [center], meta: { total: 1 } });
      if (String(url).endsWith('/conversation/turn')) {
        turnCalls += 1;
        return response(
          { success: false, error: { code: 'INTERNAL_ERROR', message: 'x' } },
          503,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, { target: { value: 'محتاجين مياه شرب للعيلة' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(
      await screen.findByText(/المساعد مش متاح دلوقتي/),
    ).toBeInTheDocument();
    const count = await screen.findByLabelText('عدد الأشخاص');
    fireEvent.change(count, { target: { value: '۴' } });
    fireEvent.keyDown(count, { key: 'Enter' });
    expect(
      await screen.findByRole('button', { name: /مركز المساعدة/ }),
    ).toBeInTheDocument();
    // No repeated waiting: the endpoint is not called again this visit.
    expect(turnCalls).toBe(1);
  });

  it('recovers a draft saved by the previous chat version', async () => {
    await saveChatDraft({
      step: 'people',
      description: 'محتاجين بطاطين للعيال',
      peopleCount: '',
      centerId: '',
      messages: [
        { id: 'w', role: 'assistant', text: 'أهلًا بيك في ملاذ.' },
        { id: 'u', role: 'user', text: 'محتاجين بطاطين للعيال' },
      ],
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
        return response({ success: true, data: [center], meta: { total: 1 } });
      throw new Error(`Unexpected request: ${url}`);
    });
    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    expect(
      await screen.findByText('محتاجين بطاطين للعيال'),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('عدد الأشخاص')).toBeInTheDocument();
  });

  it('submits only center_id and text and shows a real tracking code', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url, options = {}) => {
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        )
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

    await waitForCenterCombobox();
    fireEvent.change(screen.getByLabelText('وصف الاحتياج'), {
      target: { value: 'نحتاج مياه شرب لخمسة أشخاص' },
    });
    await chooseTestCenter();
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
        if (
          String(url).includes('/centers') ||
          String(url).includes('/assignment-locations')
        ) {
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

    await waitForCenterCombobox();
    fireEvent.change(screen.getByLabelText('وصف الاحتياج'), {
      target: { value: 'نحتاج مياه شرب' },
    });
    await chooseTestCenter();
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

    await waitForCenterCombobox();
    fireEvent.click(screen.getByRole('button', { name: /حدد أقرب مركز/ }));

    expect(screen.getByRole('combobox', { name: /مركز المساعدة/ })).toHaveValue(
      center.name,
    );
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

    await waitForCenterCombobox();
    fireEvent.click(screen.getByRole('button', { name: /حدد أقرب مركز/ }));

    expect(screen.getByText(/لم يُسمح بالوصول إلى الموقع/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /مركز المساعدة/ })).toHaveValue(
      '',
    );
    await chooseTestCenter();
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

    await waitForCenterCombobox();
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

    expect(await screen.findByText(/أقرب موقع نشط يبعد/)).toBeInTheDocument();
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

  it('shows verified Maadi water points without contradiction and preserves selected centerId on submission', async () => {
    const maadiWater = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'سبيل',
      type: 'water_point',
      location: {
        latitude: 29.9612,
        longitude: 31.2504,
        governorate: 'القاهرة',
        city: 'المعادي',
      },
      phone: null,
      managedBy: null,
      verificationStatus: 'verified',
      supportedNeedTypes: ['water'],
      operationalStatus: 'active',
      statusNote: null,
      statusUpdatedAt: '2026-12-06T00:00:00.000Z',
      organizationId: null,
      organization: null,
    };
    const unrelatedHospital = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'مستشفى المعادي',
      type: 'hospital',
      location: {
        latitude: 29.962,
        longitude: 31.251,
        governorate: 'القاهرة',
        city: 'المعادي',
      },
      phone: null,
      managedBy: null,
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'active',
      statusNote: null,
      statusUpdatedAt: '2026-12-06T00:00:00.000Z',
      organizationId: null,
      organization: null,
    };
    let submittedPayload = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
      const target = String(url);
      if (target.includes('/assignment-locations')) {
        return response({
          success: true,
          data: [maadiWater, unrelatedHospital],
          meta: { total: 2, page: 1, totalPages: 1 },
        });
      }
      if (target.includes('/conversation/turn')) {
        return response({
          success: true,
          data: {
            draft: {
              has_description: true,
              need_types: ['water'],
              people_count: 3,
              people_count_status: 'stated',
            },
            asked: [],
            adds_detail: true,
            next: {
              step: 'center',
              message:
                'فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك. أقرب الاختيارات المناسبة من البيانات: سبيل (المعادي).',
              suggestions: [],
            },
            understanding: {
              intent: 'describe_need',
              need_types_added: ['water'],
              need_types_removed: [],
              people_count_changed: true,
              is_urgent: false,
              faq_topic: null,
              location_hint: 'المعادي',
              confidence: { need_types: 0.95, people_count: 0.9 },
            },
            recommended_centers: [
              {
                id: maadiWater.id,
                name: maadiWater.name,
                type: 'water_point',
                governorate: 'القاهرة',
                city: 'المعادي',
                operationalStatus: 'active',
              },
            ],
            provenance: {
              provider: 'gemini',
              provider_version: 'gemini-2.5-flash',
              mode: 'remote',
            },
          },
        });
      }
      if (target.includes('/requests') && options?.method === 'POST') {
        submittedPayload = JSON.parse(options.body);
        return response(
          {
            success: true,
            data: {
              tracking_code: 'MZ-WATER-TEST-1111',
              status: 'new',
              pending_triage: false,
              created_at: '2026-12-06T00:00:00.000Z',
              urgent: false,
            },
          },
          201,
        );
      }
      throw new Error(`Unexpected request: ${target}`);
    });

    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));

    const input = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(input, {
      target: { value: 'محتاجين مياه شرب في المعادي واحنا 3' },
    });
    fireEvent.submit(input.closest('form'));

    const recButton = await screen.findByRole('button', {
      name: /سبيل.*نقطة مياه — المعادي/,
    });
    expect(
      screen.queryByText(/لا يوجد مركز مساعدة مُتحقق منه متاح الآن/),
    ).not.toBeInTheDocument();

    // Selecting the recommended center moves to review and preserves center_id on submit.
    fireEvent.click(recButton);
    fireEvent.click(
      await screen.findByRole('button', { name: 'تأكيد وإرسال الطلب' }),
    );

    expect(await screen.findByText('MZ-WATER-TEST-1111')).toBeInTheDocument();
    expect(submittedPayload.center_id).toBe(maadiWater.id);
  });

  it('explains no matching center and allows manual coordination when no compatible center exists', async () => {
    const hospitalOnly = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'مستشفى المعادي',
      type: 'hospital',
      location: {
        latitude: 29.962,
        longitude: 31.251,
        governorate: 'القاهرة',
        city: 'المعادي',
      },
      phone: null,
      managedBy: null,
      verificationStatus: 'verified',
      supportedNeedTypes: ['medical'],
      operationalStatus: 'active',
      statusNote: null,
      statusUpdatedAt: '2026-12-06T00:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const target = String(url);
      if (target.includes('/assignment-locations')) {
        return response({
          success: true,
          data: [hospitalOnly],
          meta: { total: 1, page: 1, totalPages: 1 },
        });
      }
      if (target.includes('/conversation/turn')) {
        return response({
          success: true,
          data: {
            draft: {
              has_description: true,
              need_types: ['food'],
              people_count: 4,
              people_count_status: 'stated',
            },
            asked: [],
            adds_detail: true,
            next: {
              step: 'center',
              message:
                'حاليًا لا يوجد مركز مساعدة مُتحقق منه متاح لنوع المساعدة المطلوب. تقدر ترسل طلبك الآن لفريق ملاذ للمراجعة والتنسيق اليدوي.',
              suggestions: [],
            },
            understanding: {
              intent: 'describe_need',
              need_types_added: ['food'],
              need_types_removed: [],
              people_count_changed: true,
              is_urgent: false,
              faq_topic: null,
              location_hint: 'المعادي',
              confidence: { need_types: 0.95, people_count: 0.9 },
            },
            recommended_centers: [],
            provenance: {
              provider: 'gemini',
              provider_version: 'gemini-2.5-flash',
              mode: 'remote',
            },
          },
        });
      }
      throw new Error(`Unexpected request: ${target}`);
    });

    renderApp('/');
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));

    const input = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(input, {
      target: { value: 'محتاجين أكل في المعادي واحنا 4' },
    });
    fireEvent.submit(input.closest('form'));

    expect(
      await screen.findByText('لا يوجد مركز مساعدة مُتحقق منه متاح الآن'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'أرسل طلبي لفريق ملاذ للفرز' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/مستشفى المعادي/)).not.toBeInTheDocument();
  });
});
