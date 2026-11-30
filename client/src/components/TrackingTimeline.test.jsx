import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { buildTimeline, TrackingTimeline } from './TrackingTimeline.jsx';

const t = (day, hour = 8) =>
  `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

describe('tracking timeline', () => {
  afterEach(cleanup);
  it('marks completed, current and pending stages from real history', () => {
    const { stages } = buildTimeline({
      status: 'in_review',
      history: [
        { status: 'new', at: t(20) },
        { status: 'in_review', at: t(21) },
      ],
      submittedAt: t(20),
    });
    expect(stages).toEqual([
      { key: 'new', state: 'complete', at: t(20) },
      { key: 'in_review', state: 'current', at: t(21) },
      { key: 'delivered', state: 'pending', at: null },
    ]);
  });

  it('never invents a time for a stage without a recorded entry', () => {
    const { stages } = buildTimeline({
      status: 'delivered',
      history: [{ status: 'delivered', at: t(18) }],
      submittedAt: t(17),
    });
    expect(stages).toEqual([
      { key: 'new', state: 'complete', at: t(17) },
      { key: 'in_review', state: 'complete', at: null },
      { key: 'delivered', state: 'final', at: t(18) },
    ]);
  });

  it('does not present an imported legacy entry time as the stage time', () => {
    // The import stamps the migrated state with the creation time.
    const timeline = buildTimeline({
      status: 'delivered',
      history: [{ status: 'delivered', at: t(14), imported: true }],
      submittedAt: t(14),
    });
    expect(timeline.legacy).toBe(true);
    expect(timeline.stages).toEqual([
      { key: 'new', state: 'complete', at: t(14) },
      { key: 'in_review', state: 'complete', at: null },
      { key: 'delivered', state: 'final', at: null },
    ]);
  });

  it('shows only stages that happened before a rejection', () => {
    const { stages } = buildTimeline({
      status: 'rejected',
      history: [
        { status: 'new', at: t(20) },
        { status: 'rejected', at: t(22) },
      ],
    });
    expect(stages.map(({ key, state }) => `${key}:${state}`)).toEqual([
      'new:complete',
      'rejected:final',
    ]);
  });

  it('reports when a closed request was reopened', () => {
    const timeline = buildTimeline({
      status: 'in_review',
      history: [
        { status: 'new', at: t(20) },
        { status: 'cancelled', at: t(21) },
        { status: 'in_review', at: t(23) },
      ],
    });
    expect(timeline.reopenedAt).toBe(t(23));
    expect(timeline.stages[1]).toEqual({
      key: 'in_review',
      state: 'current',
      at: t(23),
    });
  });

  it('renders unknown statuses safely', () => {
    render(<TrackingTimeline status="archived_legacy" history={[]} />);
    expect(
      screen.getByText(/لا يمكن عرض مراحل هذا الطلب حاليًا/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('labels the current stage and what happens next', () => {
    render(
      <TrackingTimeline
        status="new"
        history={[{ status: 'new', at: t(20) }]}
        submittedAt={t(20)}
      />,
    );
    expect(screen.getByText('المرحلة الحالية')).toBeInTheDocument();
    expect(screen.getAllByText('لم تبدأ بعد')).toHaveLength(2);
    expect(screen.getByText('ماذا بعد؟')).toBeInTheDocument();
    // Pending stages never use past tense for things that did not happen.
    expect(
      screen.queryByText('سُجّلت المساعدة على أنها سُلّمت.'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('ستظهر هنا عند تسجيل تسليم المساعدة.'),
    ).toBeInTheDocument();
  });

  it('lists every recorded event separately from future stages', () => {
    render(
      <TrackingTimeline
        status="in_review"
        history={[
          { status: 'new', at: t(20) },
          { status: 'cancelled', at: t(21) },
          { status: 'in_review', at: t(23) },
        ]}
        submittedAt={t(20)}
      />,
    );
    const log = screen.getByRole('region', { name: 'ما سُجّل على طلبك' });
    const items = log.querySelectorAll('li');
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveTextContent('أُلغي الطلب');
    // Future stages never appear among recorded events.
    expect(log).not.toHaveTextContent('تسليم المساعدة');
  });

  it('marks imported legacy events without showing their technical time', () => {
    render(
      <TrackingTimeline
        status="delivered"
        history={[{ status: 'delivered', at: t(14), imported: true }]}
        submittedAt={t(14)}
      />,
    );
    const log = screen.getByRole('region', { name: 'ما سُجّل على طلبك' });
    expect(log).toHaveTextContent('منقولة من سجل سابق');
    expect(log.querySelector('time')).toBeNull();
  });
});
