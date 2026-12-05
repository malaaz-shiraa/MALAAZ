import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocationCombobox } from './LocationCombobox.jsx';

afterEach(cleanup);

const locations = [
  {
    id: 'hospital',
    name: 'مستشفى النور',
    type: 'hospital',
    operationalStatus: 'active',
    location: { governorate: 'الجيزة', city: 'الدقي' },
  },
  {
    id: 'water',
    name: 'نقطة مياه ١٢',
    type: 'water_point',
    operationalStatus: 'temporarily_closed',
    location: { governorate: 'الفيوم', city: 'سنورس' },
  },
];

describe('LocationCombobox', () => {
  it('searches in English and selects with the keyboard', () => {
    const onChange = vi.fn();
    render(
      <LocationCombobox
        label="وجهة المساعدة"
        locations={locations}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole('combobox', { name: /وجهة المساعدة/ });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'hospital' } });
    expect(screen.getByText('مستشفى النور')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('hospital', locations[0]);
  });

  it('shows status and a clear empty-search state', () => {
    render(
      <LocationCombobox
        label="الوجهة"
        locations={locations}
        onChange={() => {}}
      />,
    );
    const input = screen.getByRole('combobox', { name: /الوجهة/ });
    fireEvent.focus(input);
    expect(screen.getAllByText(/مغلق مؤقتًا/)).toHaveLength(1);
    fireEvent.change(input, { target: { value: 'غير موجود' } });
    expect(screen.getByText('لا توجد مواقع مطابقة للبحث')).toBeTruthy();
  });
});
