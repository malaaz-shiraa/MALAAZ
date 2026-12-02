import { Send } from 'lucide-react';
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';

import { Spinner } from '../ui/Button.jsx';

// Message composer used by the citizen assistant.
//
// Keyboard, as in common messaging apps:
// - Enter sends the message;
// - Shift+Enter inserts a new line;
// - Enter while an input method is composing (e.g. some Arabic keyboards)
//   or an auto-repeated Enter never sends;
// - empty or whitespace-only messages are never sent;
// - nothing is sent while `busy` or `disabled` (no duplicate submissions).
// The text stays in the box until the parent accepts it, so a rejected or
// failed message is never lost. The textarea grows with its content up to a
// maximum height (CSS max-block-size), then scrolls.
export const ChatComposer = forwardRef(function ChatComposer(
  {
    id,
    label,
    value,
    onChange,
    onSend,
    placeholder,
    error,
    busy = false,
    disabled = false,
    maxLength,
    inputMode,
  },
  ref,
) {
  const textareaRef = useRef(null);
  useImperativeHandle(ref, () => textareaRef.current, []);
  const errorId = `${id}-error`;
  const counterId = `${id}-counter`;
  const canSend = !busy && !disabled && value.trim().length > 0;
  const showCounter = maxLength && value.length > maxLength * 0.8;

  // Auto-size: shrink to the content, capped by the CSS max height.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const max = parseFloat(getComputedStyle(textarea).maxHeight) || 0;
    const next = textarea.scrollHeight;
    if (!next) {
      textarea.style.height = '';
      return;
    }
    textarea.style.height = `${max ? Math.min(next, max) : next}px`;
    textarea.style.overflowY = max && next > max ? 'auto' : 'hidden';
  }, [value]);

  function send() {
    if (!canSend) return;
    onSend(value);
  }

  function onKeyDown(event) {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (event.repeat) return;
    send();
  }

  return (
    <form
      className={`chat-composer ${error ? 'has-error' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      noValidate
    >
      {error && (
        <p className="chat-composer-error" id={errorId} role="alert">
          {error}
        </p>
      )}
      <div className="chat-composer-box">
        <label className="visually-hidden" htmlFor={id}>
          {label}
        </label>
        <textarea
          ref={textareaRef}
          id={id}
          className="chat-composer-input"
          rows={1}
          dir="auto"
          value={value}
          maxLength={maxLength}
          inputMode={inputMode}
          enterKeyHint="send"
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={
            [error && errorId, showCounter && counterId]
              .filter(Boolean)
              .join(' ') || undefined
          }
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button
          type="submit"
          className="chat-send"
          aria-label="إرسال"
          disabled={!canSend}
          aria-busy={busy || undefined}
        >
          {busy ? <Spinner /> : <Send aria-hidden="true" />}
        </button>
      </div>
      <div className="chat-composer-meta">
        <span>Enter للإرسال · Shift+Enter لسطر جديد</span>
        {showCounter && (
          <span id={counterId} className="tabular">
            {value.length} / {maxLength}
          </span>
        )}
      </div>
    </form>
  );
});

// Suggested replies as selectable chips. Each chip either sends a reply or
// fills the composer; the citizen can always type their own answer instead.
export function ChatChips({ label, chips, onPick, disabled = false }) {
  return (
    <div className="chat-chips" role="group" aria-label={label}>
      {chips.map((chip) => (
        <button
          type="button"
          key={chip.id}
          className="chat-chip"
          disabled={disabled}
          onClick={() => onPick(chip)}
        >
          {chip.icon && <chip.icon aria-hidden="true" />}
          {chip.label}
        </button>
      ))}
    </div>
  );
}

// Shown only while real work is in progress (loading centers, sending the
// request). The guided assistant answers instantly; no delay is simulated.
export function TypingIndicator({ label }) {
  return (
    <div className="chat-message chat-message-assistant chat-typing">
      <span className="chat-typing-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="chat-typing-label" role="status">
        {label}
      </span>
    </div>
  );
}
