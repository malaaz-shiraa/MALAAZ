import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatChips, ChatComposer } from './ChatControls.jsx';

afterEach(cleanup);

function Harness({ onSend, busy = false, initial = '' }) {
  const [value, setValue] = useState(initial);
  return (
    <ChatComposer
      id="composer"
      label="رسالتك"
      value={value}
      onChange={setValue}
      onSend={onSend}
      busy={busy}
      maxLength={100}
    />
  );
}

const box = () => screen.getByLabelText('رسالتك');

describe('ChatComposer keyboard behaviour', () => {
  it('sends on Enter and prevents the newline', () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} initial="محتاجين مياه" />);
    const notPrevented = fireEvent.keyDown(box(), { key: 'Enter' });
    expect(notPrevented).toBe(false);
    expect(onSend).toHaveBeenCalledExactlyOnceWith('محتاجين مياه');
  });

  it('keeps Shift+Enter for a new line and does not send', () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} initial="سطر أول" />);
    const notPrevented = fireEvent.keyDown(box(), {
      key: 'Enter',
      shiftKey: true,
    });
    expect(notPrevented).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends a multiline Arabic message unchanged', () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    const text = 'احنا في الدور التاني\nومعانا طفل صغير\nمحتاجين أكل';
    fireEvent.change(box(), { target: { value: text } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith(text);
  });

  it.each(['', '   ', '\n\n  '])(
    'never sends an empty or whitespace-only message (%j)',
    (value) => {
      const onSend = vi.fn();
      render(<Harness onSend={onSend} initial={value} />);
      fireEvent.keyDown(box(), { key: 'Enter' });
      fireEvent.click(screen.getByRole('button', { name: 'إرسال' }));
      expect(onSend).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'إرسال' })).toBeDisabled();
    },
  );

  it('ignores Enter while an input method is composing and auto-repeat', () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} initial="نص" />);
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', repeat: true });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('blocks sending while busy (no duplicate submissions)', () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} busy initial="نص" />);
    fireEvent.keyDown(box(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'إرسال' }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'إرسال' })).toBeDisabled();
  });

  it('keeps the text when the parent rejects it, and shows the error', () => {
    function Rejecting() {
      const [value, setValue] = useState('قصير');
      const [error, setError] = useState('');
      return (
        <ChatComposer
          id="c"
          label="رسالتك"
          value={value}
          onChange={setValue}
          onSend={() => setError('اكتب تفاصيل أكتر')}
          error={error}
        />
      );
    }
    render(<Rejecting />);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box()).toHaveValue('قصير');
    expect(screen.getByRole('alert')).toHaveTextContent('اكتب تفاصيل أكتر');
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    expect(box()).toHaveAttribute('aria-describedby', 'c-error');
  });
});

describe('ChatChips', () => {
  it('reports the picked chip', () => {
    const onPick = vi.fn();
    render(
      <ChatChips
        label="ردود"
        chips={[
          { id: 'a', label: 'مش متأكد', value: '' },
          { id: 'b', label: '3', value: '3' },
        ]}
        onPick={onPick}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ value: '3' }),
    );
    expect(screen.getByRole('group', { name: 'ردود' })).toBeInTheDocument();
  });
});
