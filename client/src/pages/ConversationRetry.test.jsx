import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Both paths fail: the assistant endpoint is down AND the local guided
// questions throw unexpectedly (forced once here). The citizen's message
// must stay visible with a retry that never duplicates it.
let failLocalOnce = true;
vi.mock('../chat/assistant.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    localGuidedTurn: (...args) => {
      if (failLocalOnce) {
        failLocalOnce = false;
        throw new Error('simulated local failure');
      }
      return actual.localGuidedTurn(...args);
    },
  };
});

const { ConversationPage } = await import('./ConversationPage.jsx');
vi.mock('../offline/OfflineProvider.jsx', () => ({
  useOffline: () => ({ online: true, queueSubmission: vi.fn() }),
}));

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('malaz-chat-drafts');
    request.onsuccess = resolve;
    request.onerror = resolve;
  });
});

const json = (body, status) =>
  Promise.resolve({
    ok: status < 300,
    status,
    json: () => Promise.resolve(body),
  });

describe('retry after both paths fail', () => {
  it('keeps one bubble, retries in place and leaves newer composer text alone', async () => {
    const releases = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      if (
        String(url).includes('/centers') ||
        String(url).includes('/assignment-locations')
      )
        return json({ success: true, data: [], meta: { total: 0 } }, 200);
      return new Promise((resolve) =>
        releases.push(() =>
          resolve({ ok: false, status: 503, json: () => Promise.resolve({}) }),
        ),
      );
    });
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <MemoryRouter>
          <ConversationPage embedded />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const box = await screen.findByLabelText('وصف احتياجك');
    fireEvent.change(box, { target: { value: 'محتاجين مياه شرب للعيلة' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(async () => releases.shift()());

    const retry = await screen.findByRole('button', { name: 'إعادة المحاولة' });
    expect(screen.getByText(/الرسالة موصلتش/)).toBeInTheDocument();
    const bubbles = () =>
      screen.queryAllByText('محتاجين مياه شرب للعيلة', {
        selector: '.chat-message-user p',
      });
    expect(bubbles()).toHaveLength(1);

    // The citizen started a new message meanwhile.
    fireEvent.change(box, { target: { value: 'رسالة جديدة' } });
    fireEvent.click(retry);
    expect(bubbles()).toHaveLength(1);
    // The endpoint already failed this visit, so the retry goes straight to
    // the local guided questions (no new request), which now answer.
    expect(
      await screen.findByText(/كام شخص محتاج المساعدة/),
    ).toBeInTheDocument();
    expect(releases).toHaveLength(0);
    expect(bubbles()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'إعادة المحاولة' })).toBeNull();
    expect(screen.getByLabelText('عدد الأشخاص')).toHaveValue('رسالة جديدة');
  });
});
