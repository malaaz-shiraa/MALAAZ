import { MessageCircleHeart, X } from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router';

import { OPEN_CITIZEN_CHAT_EVENT } from '../chat/widget-events.js';

const ConversationPage = lazy(() =>
  import('../pages/ConversationPage.jsx').then((module) => ({
    default: module.ConversationPage,
  })),
);

// Same breakpoint as the mobile tab bar (styles.css, max-width: 720px).
export const MOBILE_QUERY = '(max-width: 720px)';
const MOBILE_MAX_WIDTH = 720;

// On mobile the open panel covers the screen, so the page behind it must not
// scroll. matchMedia is missing in some embedded browsers and in jsdom; fall
// back to the viewport width instead of throwing.
export function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(MOBILE_QUERY).matches === true;
  }
  return window.innerWidth <= MOBILE_MAX_WIDTH;
}

function isTextField(element) {
  if (!element) return false;
  if (element.isContentEditable) return true;
  if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT')
    return true;
  return (
    element.tagName === 'INPUT' &&
    !['button', 'checkbox', 'radio', 'submit', 'reset', 'range'].includes(
      element.type,
    )
  );
}

// mode: 'closed' (launcher only), 'open', or 'minimized' (desktop: a compact
// bar; mobile: the launcher with an "in progress" mark). The conversation
// stays mounted after the first opening, so nothing is lost in between.
export function CitizenChatWidget() {
  const [mode, setMode] = useState('closed');
  const [hasOpened, setHasOpened] = useState(false);
  const [yielding, setYielding] = useState(false);
  const location = useLocation();
  const widgetRef = useRef(null);
  const launcherRef = useRef(null);
  const open = mode === 'open';

  const showChat = useCallback(() => {
    setHasOpened(true);
    setMode('open');
  }, []);
  const closeChat = useCallback(() => {
    setMode('closed');
    window.setTimeout(() => launcherRef.current?.focus(), 0);
  }, []);
  const minimizeChat = useCallback(() => setMode('minimized'), []);

  // Old /chat links redirect to the home page with { openChat: true }. The
  // flag is consumed once, so a reload does not reopen a closed chat.
  const navigate = useNavigate();
  const openRequested =
    location.pathname === '/chat' || location.state?.openChat === true;
  useEffect(() => {
    if (!openRequested) return;
    showChat();
    if (location.state?.openChat)
      navigate(`${location.pathname}${location.search}${location.hash}`, {
        replace: true,
        state: null,
      });
  }, [location, navigate, openRequested, showChat]);

  useEffect(() => {
    const openChat = () => showChat();
    window.addEventListener(OPEN_CITIZEN_CHAT_EVENT, openChat);
    return () => window.removeEventListener(OPEN_CITIZEN_CHAT_EVENT, openChat);
  }, [showChat]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') closeChat();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [closeChat, open]);

  // Mobile: lock the page behind the open panel.
  useEffect(() => {
    if (!open || !isMobileViewport()) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  // Mobile keyboard: keep the panel inside the visible area. The visual
  // viewport shrinks (or scrolls) when the on-screen keyboard opens.
  useEffect(() => {
    const viewport = window.visualViewport;
    const widget = widgetRef.current;
    if (!open || !viewport || !widget) return undefined;
    const update = () => {
      const keyboard = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop,
      );
      widget.style.setProperty('--chat-keyboard', `${Math.round(keyboard)}px`);
      widget.style.setProperty(
        '--chat-viewport-top',
        `${Math.round(viewport.offsetTop)}px`,
      );
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      widget.style.removeProperty('--chat-keyboard');
      widget.style.removeProperty('--chat-viewport-top');
    };
  }, [open]);

  // Mobile: while the citizen types into a field on the page itself (the
  // request form, tracking code, search), the launcher steps aside so it
  // never covers the field or its buttons.
  useEffect(() => {
    const onFocusIn = (event) => {
      const outside = !widgetRef.current?.contains(event.target);
      setYielding(outside && isTextField(event.target) && isMobileViewport());
    };
    const onFocusOut = () => setYielding(false);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return (
    <div
      ref={widgetRef}
      className={[
        'citizen-chat-widget',
        `is-${mode}`,
        yielding && mode !== 'open' && 'is-yielding',
      ]
        .filter(Boolean)
        .join(' ')}
      dir="rtl"
      data-chat-state={mode}
    >
      <section
        className="citizen-chat-panel"
        id="citizen-chat-panel"
        aria-label="محادثة مساعد ملاذ"
        role="dialog"
        aria-modal="false"
        aria-hidden={mode === 'closed'}
        hidden={mode === 'closed'}
      >
        {hasOpened && (
          <Suspense
            fallback={
              <div className="chat-embedded-loading">جارٍ فتح المحادثة…</div>
            }
          >
            <ConversationPage
              embedded
              active={open}
              minimized={mode === 'minimized'}
              onClose={closeChat}
              onMinimize={minimizeChat}
              onRestore={showChat}
            />
          </Suspense>
        )}
      </section>
      <button
        ref={launcherRef}
        type="button"
        className="citizen-chat-launcher"
        aria-label={open ? 'إغلاق مساعد ملاذ' : 'افتح مساعد ملاذ'}
        title={open ? 'إغلاق مساعد ملاذ' : 'مساعد ملاذ'}
        aria-expanded={open}
        aria-controls="citizen-chat-panel"
        onClick={() => (open ? closeChat() : showChat())}
      >
        {open ? (
          <X aria-hidden="true" />
        ) : (
          <MessageCircleHeart aria-hidden="true" />
        )}
        <span className="citizen-chat-launcher-label">
          {open ? 'إغلاق' : 'مساعد ملاذ'}
        </span>
        {mode === 'minimized' && (
          <span className="citizen-chat-launcher-badge">
            <span className="visually-hidden">محادثة جارية</span>
          </span>
        )}
      </button>
    </div>
  );
}
