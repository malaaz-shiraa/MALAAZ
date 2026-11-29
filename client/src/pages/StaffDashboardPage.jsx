import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CalendarDays,
  ChevronLeft,
  CircleCheck,
  CircleX,
  ClipboardList,
  Eye,
  Inbox,
  Layers,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { EmptyState, ErrorState, Skeleton } from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { RequestStatusBadge } from '../components/ui/Badge.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { BarList, Card, StatCard } from '../components/ui/DataDisplay.jsx';
import {
  formatDateTime,
  formatLongDay,
  formatRelative,
  percent,
  shortId,
} from '../lib/format.js';
import {
  actorTypeLabels,
  labelFor,
  needTypeLabels,
  priorityBand,
  requestStatusLabels,
  requestStatusTones,
} from '../lib/labels.js';

const statusCards = [
  { key: 'new', icon: Inbox },
  { key: 'in_review', icon: Eye },
  { key: 'delivered', icon: CircleCheck },
  { key: 'rejected', icon: CircleX },
  { key: 'cancelled', icon: Ban },
];

function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="جاري تحميل الإحصاءات…"
      style={{ display: 'grid', gap: 16 }}
    >
      <div className="stat-grid">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="stat-card" key={index}>
            <Skeleton width="50%" />
            <Skeleton width="40%" height={30} />
            <Skeleton width="100%" height={4} />
          </div>
        ))}
      </div>
      <div className="dashboard-grid">
        <div className="card" style={{ padding: 20, display: 'grid', gap: 16 }}>
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} width="100%" height={22} />
          ))}
        </div>
        <div className="card" style={{ padding: 20, display: 'grid', gap: 16 }}>
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} width="100%" height={22} />
          ))}
        </div>
      </div>
    </div>
  );
}

function priorityDistribution(rows = []) {
  const buckets = { high: 0, medium: 0, low: 0, none: 0 };
  for (const row of rows) {
    const band = priorityBand(row.score);
    buckets[band ? band.key : 'none'] += row.count;
  }
  return [
    {
      key: 'high',
      label: 'أولوية عالية (70 فأكثر)',
      value: buckets.high,
      tone: 'danger',
    },
    {
      key: 'medium',
      label: 'أولوية متوسطة (50–69)',
      value: buckets.medium,
      tone: 'warning',
    },
    {
      key: 'low',
      label: 'أولوية منخفضة (أقل من 50)',
      value: buckets.low,
      tone: 'neutral',
    },
    ...(buckets.none
      ? [
          {
            key: 'none',
            label: 'دون تقييم',
            value: buckets.none,
            tone: 'neutral',
          },
        ]
      : []),
  ];
}

export function StaffDashboardPage() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => api.dashboardSummary().then((result) => result.data),
  });
  const isPlatformAdmin = user?.roles.includes('platform_admin');
  const scope = isPlatformAdmin
    ? 'كل المنظمات'
    : (user?.organizations ?? []).map((item) => item.name).join('، ') || '—';

  const header = (
    <StaffPageHeader
      title="نظرة عامة"
      description="ملخص مباشر لحالة طلبات المساعدة ونشاط فريق الاستجابة."
      meta={
        <>
          <span className="meta-item">
            <CalendarDays aria-hidden="true" />
            {formatLongDay()}
          </span>
          <span className="meta-item">
            <Layers aria-hidden="true" />
            نطاق البيانات: {scope}
          </span>
        </>
      }
      actions={
        <>
          <Button
            icon={RefreshCw}
            onClick={() => query.refetch()}
            loading={query.isFetching && !query.isLoading}
          >
            تحديث
          </Button>
          <Link
            className={buttonClass({ variant: 'primary' })}
            to="/staff/requests"
          >
            <ClipboardList className="btn-glyph" aria-hidden="true" />
            عرض الطلبات
          </Link>
        </>
      }
    />
  );

  if (query.isLoading)
    return (
      <>
        {header}
        <DashboardSkeleton />
      </>
    );
  if (query.isError)
    return (
      <>
        {header}
        <ErrorState
          title="تعذر تحميل لوحة المتابعة"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      </>
    );

  const data = query.data;
  const needs = [...data.byNeedType]
    .sort((first, second) => second.count - first.count)
    .map((item) => ({
      key: item.needType,
      label: labelFor(needTypeLabels, item.needType),
      value: item.count,
    }));
  const priorities = priorityDistribution(data.byPriorityScore);
  const open = (data.byStatus.new ?? 0) + (data.byStatus.in_review ?? 0);

  return (
    <>
      {header}
      <section aria-label="إحصاءات الطلبات" className="stat-grid">
        <StatCard
          label="إجمالي الطلبات"
          value={data.total}
          hint={`${open} طلبًا مفتوحًا بحاجة إلى متابعة`}
          icon={ClipboardList}
          tone="brand"
          className="stat-featured"
        />
        {statusCards.map(({ key, icon }) => (
          <StatCard
            key={key}
            label={requestStatusLabels[key]}
            value={data.byStatus[key] ?? 0}
            icon={icon}
            tone={requestStatusTones[key]}
            share={percent(data.byStatus[key], data.total)}
            hint={`${percent(data.byStatus[key], data.total)}% من الإجمالي`}
          />
        ))}
      </section>

      <div className="dashboard-grid">
        <Card
          title="آخر النشاطات"
          description="آخر تغييرات الحالة المسجلة على الطلبات."
        >
          {data.recentActivity.length === 0 ? (
            <EmptyState
              compact
              title="لا يوجد نشاط بعد"
              icon={Inbox}
              headingLevel={3}
            />
          ) : (
            <ul className="activity-list">
              {data.recentActivity.map((item) => (
                <li className="activity-item" key={item.id}>
                  <div className="activity-copy">
                    <span className="activity-title">
                      <RequestStatusBadge status={item.status} />
                      {item.requestId && (
                        <span className="id-chip" dir="ltr">
                          #{shortId(item.requestId)}
                        </span>
                      )}
                    </span>
                    <small>
                      بواسطة {labelFor(actorTypeLabels, item.actorType)} ·{' '}
                      <time
                        dateTime={item.createdAt}
                        title={formatDateTime(item.createdAt)}
                      >
                        {formatRelative(item.createdAt)}
                      </time>
                    </small>
                  </div>
                  {item.requestId && (
                    <Link
                      to={`/staff/requests/${item.requestId}`}
                      aria-label={`عرض الطلب ${shortId(item.requestId)}`}
                      className={buttonClass({
                        variant: 'ghost',
                        size: 'sm',
                        iconOnly: true,
                      })}
                    >
                      <ChevronLeft className="btn-glyph" aria-hidden="true" />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <Card title="حسب نوع الاحتياج" description="تصنيف آلي قابل للمراجعة.">
            {needs.length ? (
              <BarList items={needs} total={data.total} />
            ) : (
              <p className="text-subtle">لا توجد بيانات.</p>
            )}
          </Card>
          <Card title="توزيع الأولوية">
            <BarList items={priorities} total={data.total} />
          </Card>
        </div>
      </div>
    </>
  );
}
