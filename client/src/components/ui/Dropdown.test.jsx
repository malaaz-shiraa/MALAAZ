import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Menu, Select } from './Dropdown.jsx';

afterEach(cleanup);

const options = [
  { value: 'a', label: 'مركز الدقي', description: 'الجيزة' },
  { value: 'b', label: 'مركز شبرا', disabled: true },
  { value: 'c', label: 'مركز المعادي' },
  { value: 'd', label: 'مركز الزمالك' },
];

function Harness({ onChange = vi.fn() }) {
  const [value, setValue] = useState('');
  return (
    <>
      <Select
        label="مركز المساعدة"
        value={value}
        options={options}
        placeholder="اختار"
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <button type="button">خارج القائمة</button>
    </>
  );
}

const trigger = () => screen.getByRole('button', { name: /مركز المساعدة/ });
const activeOption = () =>
  document.getElementById(
    screen.getByRole('listbox').getAttribute('aria-activedescendant'),
  );

describe('Select (custom dropdown)', () => {
  it('opens from the keyboard and moves focus into the list', () => {
    render(<Harness />);
    expect(trigger()).toHaveAttribute('aria-haspopup', 'listbox');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox')).toHaveFocus();
    expect(activeOption()).toHaveTextContent('مركز الدقي');
  });

  it('navigates with arrows, skipping disabled options, and Home/End', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const list = screen.getByRole('listbox');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(activeOption()).toHaveTextContent('مركز المعادي');
    fireEvent.keyDown(list, { key: 'End' });
    expect(activeOption()).toHaveTextContent('مركز الزمالك');
    fireEvent.keyDown(list, { key: 'Home' });
    expect(activeOption()).toHaveTextContent('مركز الدقي');
    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(activeOption()).toHaveTextContent('مركز الزمالك');
    expect(screen.getByRole('option', { name: /مركز شبرا/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('selects with Enter, closes and returns focus to the trigger', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveTextContent('مركز المعادي');
    // The selected option is marked when reopened.
    fireEvent.click(trigger());
    expect(
      screen.getByRole('option', { name: /مركز المعادي/ }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('closes on Escape without selecting, and does not leak Escape', () => {
    const onChange = vi.fn();
    const pageEscape = vi.fn();
    window.addEventListener('keydown', pageEscape);
    render(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    window.removeEventListener('keydown', pageEscape);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger()).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    expect(pageEscape).not.toHaveBeenCalled();
  });

  it('closes on a click outside', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'خارج القائمة' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('selects with a click and ignores disabled options', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('option', { name: /مركز شبرا/ }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('option', { name: /مركز الزمالك/ }));
    expect(onChange).toHaveBeenCalledWith('d');
  });

  it('supports typeahead in Arabic', () => {
    render(<Harness />);
    fireEvent.click(trigger());
    const list = screen.getByRole('listbox');
    for (const key of 'مركز الم') fireEvent.keyDown(list, { key });
    expect(activeOption()).toHaveTextContent('مركز المعادي');
  });
});

describe('Menu', () => {
  it('runs an item from the keyboard and closes on Escape', () => {
    const restart = vi.fn();
    const form = vi.fn();
    render(
      <Menu
        label="خيارات المحادثة"
        items={[
          { id: 'r', label: 'مسح المحادثة', onSelect: restart },
          { id: 'f', label: 'النموذج العادي', onSelect: form },
        ]}
      />,
    );
    const button = screen.getByRole('button', { name: 'خيارات المحادثة' });
    fireEvent.click(button);
    const menu = screen.getByRole('menu');
    expect(menu).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(form).toHaveBeenCalledOnce();
    expect(restart).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });
});
