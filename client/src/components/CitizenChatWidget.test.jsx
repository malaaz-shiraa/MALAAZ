import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OPEN_CITIZEN_CHAT_EVENT } from '../chat/widget-events.js';
import { CitizenChatWidget, isMobileViewport } from './CitizenChatWidget.jsx';

// The conversation itself is covered by App.test.jsx; here only the widget
// shell (open/close and page scroll lock) is under test.
vi.mock('../pages/ConversationPage.jsx', () => ({
  ConversationPage: () => <p>conversation</p>,
}));

const originalMatchMedia = window.matchMedia;
const originalWidth = window.innerWidth;
function setViewport({ matchMedia, width }) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: matchMedia,
  });
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}
afterEach(() => {
  cleanup();
  setViewport({ matchMedia: originalMatchMedia, width: originalWidth });
  document.body.style.overflow = '';
});

const renderWidget = () =>
  render(
    <MemoryRouter>
      <CitizenChatWidget />
    </MemoryRouter>,
  );

describe('CitizenChatWidget', () => {
  it('opens once when an old /chat link redirects to the home page', async () => {
    let location;
    function Probe() {
      location = useLocation();
      return null;
    }
    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/', state: { openChat: true } }]}
      >
        <CitizenChatWidget />
        <Probe />
      </MemoryRouter>,
    );
    expect(await screen.findByText('conversation')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'إغلاق مساعد ملاذ' }),
    ).toHaveAttribute('aria-expanded', 'true');
    // The flag is consumed, so a reload does not reopen a closed chat.
    expect(location.state).toBeNull();
  });

  it('works without matchMedia, locking scroll on a narrow screen', async () => {
    setViewport({ matchMedia: undefined, width: 390 });
    expect(isMobileViewport()).toBe(true);
    renderWidget();
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    expect(await screen.findByText('conversation')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'إغلاق مساعد ملاذ' }));
    expect(document.body.style.overflow).toBe('');
  });

  it('does not lock scroll on desktop without matchMedia', async () => {
    setViewport({ matchMedia: undefined, width: 1440 });
    renderWidget();
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    expect(await screen.findByText('conversation')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  it('uses the media query when available', async () => {
    const matchMedia = vi.fn((query) => ({
      matches: query === '(max-width: 720px)',
    }));
    setViewport({ matchMedia, width: 1440 });
    renderWidget();
    fireEvent.click(screen.getByRole('button', { name: 'افتح مساعد ملاذ' }));
    expect(await screen.findByText('conversation')).toBeInTheDocument();
    expect(matchMedia).toHaveBeenCalledWith('(max-width: 720px)');
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('opens from the page event, closes with Escape and reopens', async () => {
    setViewport({ matchMedia: undefined, width: 1440 });
    renderWidget();
    const launcher = screen.getByRole('button', { name: 'افتح مساعد ملاذ' });
    act(() => window.dispatchEvent(new Event(OPEN_CITIZEN_CHAT_EVENT)));
    expect(await screen.findByText('conversation')).toBeInTheDocument();
    expect(launcher).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('dialog', { hidden: true })).not.toBeVisible();
    fireEvent.click(launcher);
    expect(launcher).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('conversation')).toBeVisible();
  });
});
