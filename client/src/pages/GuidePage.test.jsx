import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api/client.js';
import { GuidePage } from './GuidePage.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const article = (id, category, title) => ({
  id,
  category,
  icon: 'baby',
  title,
  summary: 'ملخص',
  steps: ['خطوة'],
  warnings: ['تحذير'],
  source: 'WHO',
  sourceUrl: 'https://www.who.int/',
  reviewStatus: 'approved',
  updatedAt: '2026-11-24T00:00:00Z',
});

describe('guide categories (data schema v1)', () => {
  it('offers the maternal category and filters its articles', async () => {
    vi.spyOn(api, 'listGuide').mockResolvedValue({
      data: [
        article('gd_water_01', 'water', 'تنقية المياه بالغلي'),
        article('gd_maternal_01', 'maternal', 'رعاية الحامل'),
      ],
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <GuidePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('رعاية الحامل');
    fireEvent.click(screen.getByRole('button', { name: /الحمل والرضع/ }));
    expect(screen.getByText('رعاية الحامل')).toBeInTheDocument();
    expect(screen.queryByText('تنقية المياه بالغلي')).toBeNull();
  });
});
