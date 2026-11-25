import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import App from './App.jsx';

describe('App', () => {
  it('identifies the MALAZ application', () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: 'ملاذ للمساعدات الإنسانية' }),
    ).toBeInTheDocument();
  });
});
