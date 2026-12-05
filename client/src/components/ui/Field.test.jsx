import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { PasswordInput } from './Field.jsx';

afterEach(cleanup);

describe('PasswordInput', () => {
  it('uses RTL layout by default while keeping password characters LTR', () => {
    const { container } = render(<PasswordInput id="password" />);
    expect(container.querySelector('.password-input').dir).toBe('rtl');
    expect(container.querySelector('input').dir).toBe('ltr');
  });

  it('supports LTR layout and toggles visibility', () => {
    const { container } = render(<PasswordInput id="password" dir="ltr" />);
    const input = container.querySelector('input');
    expect(container.querySelector('.password-input').dir).toBe('ltr');
    expect(input.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }));
    expect(input.type).toBe('text');
  });
});
