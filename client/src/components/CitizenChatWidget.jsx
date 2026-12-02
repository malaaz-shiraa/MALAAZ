import { MessageCircleHeart, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router';

import { OPEN_CITIZEN_CHAT_EVENT } from '../chat/widget-events.js';

const ConversationPage = lazy(() =>
  import('../pages/ConversationPage.jsx').then((module) => ({
    default: module.ConversationPage,
  })),
);

const MOBILE_QUERY = '(max-width: 760px)';

// The panel covers the screen on mobile, so the page behind it must not
// scroll. matchMedia is missing in some embedded browsers and in jsdom; fall
// back to the viewport width instead of throwing.
export function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(MOBILE_QUERY).matches === true;
  }
  return window.innerWidth <= 760;
}

export function CitizenChatWidget() {
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const location = useLocation();

  const showChat = useCallback(() => {
    setHasOpened(true);
    setOpen(true);
  }, []);

  useEffect(() => {
    if (location.pathname === '/chat') showChat();
  }, [location.pathname, showChat]);

  useEffect(() => {
    const openChat = showChat;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener(OPEN_CITIZEN_CHAT_EVENT, openChat);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener(OPEN_CITIZEN_CHAT_EVENT, openChat);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [showChat]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    if (isMobileViewport()) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <div className={`citizen-chat-widget ${open ? 'is-open' : ''}`} dir="rtl">
      <section
        className="citizen-chat-panel"
        id="citizen-chat-panel"
        aria-label="محادثة مساعد ملاذ"
        role="dialog"
        aria-modal="false"
        aria-hidden={!open}
        hidden={!open}
      >
        {hasOpened && (
          <Suspense
            fallback={
              <div className="chat-embedded-loading">جارٍ فتح المحادثة…</div>
            }
          >
            <ConversationPage embedded onClose={() => setOpen(false)} />
          </Suspense>
        )}
      </section>
      <button
        type="button"
        className="citizen-chat-launcher"
        aria-label={open ? 'إغلاق مساعد ملاذ' : 'افتح مساعد ملاذ'}
        aria-expanded={open}
        aria-controls="citizen-chat-panel"
        onClick={() => {
          if (open) setOpen(false);
          else showChat();
        }}
      >
        {open ? (
          <X aria-hidden="true" />
        ) : (
          <MessageCircleHeart aria-hidden="true" />
        )}
        <span>{open ? 'إغلاق' : 'مساعد ملاذ'}</span>
      </button>
    </div>
  );
}
