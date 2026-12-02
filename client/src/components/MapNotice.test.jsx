import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MapUnavailableNotice } from './MapNotice.jsx';

describe('map unavailable notice', () => {
  afterEach(cleanup);

  it('explains an offline base map and offers the center list', () => {
    const onShowList = vi.fn();
    render(<MapUnavailableNotice reason="offline" onShowList={onShowList} />);
    expect(screen.getByRole('status')).toHaveTextContent('أنت غير متصل');
    fireEvent.click(screen.getByRole('button', { name: 'عرض قائمة المراكز' }));
    expect(onShowList).toHaveBeenCalledOnce();
  });

  it('explains a failing tile server without a list action when none is given', () => {
    render(<MapUnavailableNotice reason="failed" />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'تعذر تحميل خريطة الأساس',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
