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
import {
  Alert,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../components/Feedback.jsx';
import { OrgCentersMap } from '../components/OrgCentersMap.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { PriorityBadge, RequestStatusBadge } from '../components/ui/Badge.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import {
  BarList,
  Card,
  ColumnChart,
  StatCard,
} from '../components/ui/DataDisplay.jsx';
import {
  countLabel,
  formatDate,
  formatDateTime,
  formatEgp,
  formatLongDay,
  formatNumber,
  formatPeople,
  formatRelative,
  nouns,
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

// Days between the first and last day with requests, oldest first. Days in
// between with no request are real zeros, not estimates; nothing is added
// outside the range the server reported.
function dailySeries(byDay = []) {
  const counts = new Map(byDay.map((item) => [item.day, item.count]));
  const keys = [...counts.keys()].sort();
  if (!keys.length) return [];
  const series = [];
  const end = new Date(`${keys.at(-1)}T12:00:00Z`);
  for (
    let day = new Date(`${keys[0]}T12:00:00Z`);
    day <= end && series.length < 62;
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    const key = day.toISOString().slice(0, 10);
    series.push({
      key,
      label: formatDate(`${key}T12:00:00`),
      shortLabel: String(day.getUTCDate()),
      value: counts.get(key) ?? 0,
    });
  }
  return series;
}

function UrgentQueue() {
  // Highest-priority requests still waiting for a first decision.
  const urgent = useQuery({
    queryKey: ['dashboard-urgent'],
    queryFn: () =>
      api.listStaffRequests({
        status: 'new',
        prioritySort: 'desc',
        page: 1,
        pageSize: 5,
      }),
  });
  const items = urgent.data?.data ?? [];
  return (
    <Card
      title="بانتظار القرار الأول"
      description="أعلى الطلبات الجديدة أولوية. الأولوية توصية آلية، والقرار لفريقك."
      actions={
        <Link
          className={buttonClass({ size: 'sm', variant: 'ghost' })}
          to="/staff/requests"
        >
          كل الطلبات
        </Link>
      }
    >
      {urgent.isLoading ? (
        <div className="stack">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} width="100%" height={40} />
          ))}
        </div>
      ) : urgent.isError ? (
        <ErrorState
          error={urgent.error}
          onRetry={() => urgent.refetch()}
          title="تعذر تحميل الطلبات العاجلة"
        />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          icon={CircleCheck}
          headingLevel={3}
          title="لا توجد طلبات جديدة"
          description="كل الطلبات الواردة حصلت على قرار أول."
        />
      ) : (
        <ul className="urgent-list">
          {items.map((item) => (
            <li key={item.id}>
              <Link className="urgent-item" to={`/staff/requests/${item.id}`}>
                <PriorityBadge score={item.priority?.score} />
                <span className="urgent-copy">
                  <strong>
                    {labelFor(needTypeLabels, item.needType ?? 'unknown')}
                    {item.peopleCount
                      ? ` · ${formatPeople(item.peopleCount)}`
                      : ''}
                  </strong>
                  <small>
                    {item.center?.name ?? 'قيد الفرز'} ·{' '}
                    {formatRelative(item.createdAt)}
                  </small>
                </span>
                <ChevronLeft className="row-chevron" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// Financial summary in the session's scope (GET /dashboard/finance); the
// full view is /staff/finance.
function FinanceSummary() {
  const finance = useQuery({
    queryKey: ['dashboard-finance'],
    queryFn: () => api.dashboardFinance().then((result) => result.data),
  });
  const data = finance.data;
  const ownScope =
    data?.donationsBasis === 'donations_earmarked_to_own_centers';
  return (
    <Card
      title="الملخص المالي"
      description={
        ownScope
          ? 'مصروفات مراكز منظمتك والتبرعات المخصصة لها.'
          : 'التبرعات والمصروفات على مستوى المنصة.'
      }
      actions={
        <Link
          className={buttonClass({ size: 'sm', variant: 'ghost' })}
          to="/staff/finance"
        >
          التفاصيل المالية
        </Link>
      }
      className="gap-bottom"
    >
      {finance.isLoading ? (
        <Skeleton width="100%" height={60} />
      ) : finance.isError ? (
        <ErrorState
          error={finance.error}
          onRetry={() => finance.refetch()}
          title="تعذر تحميل الملخص المالي"
        />
      ) : (
        <dl className="finance-summary">
          <div>
            <dt>{ownScope ? 'تبرعات مخصصة لمراكزكم' : 'إجمالي التبرعات'}</dt>
            <dd className="tabular">{formatEgp(data.donations.total)}</dd>
          </div>
          <div>
            <dt>المصروفات المسجلة</dt>
            <dd className="tabular">{formatEgp(data.expenses.total)}</dd>
          </div>
          <div>
            <dt>الطلبات المسلَّمة</dt>
            <dd className="tabular">{formatNumber(data.requests.delivered)}</dd>
          </div>
          <div>
            <dt>متوسط المصروف للطلب</dt>
            <dd className="tabular">
              {data.expenses.averagePerDelivered === null
                ? '—'
                : formatEgp(data.expenses.averagePerDelivered)}
            </dd>
          </div>
        </dl>
      )}
    </Card>
  );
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
  const governorates = (data.byGovernorate ?? []).map((item) => ({
    key: item.governorate ?? 'pending-triage',
    label: item.governorate ?? 'قيد الفرز (بلا مركز)',
    value: item.count,
  }));
  const days = dailySeries(data.byDay);
  const daysTotal = days.reduce((sum, item) => sum + item.value, 0);
  const recent = data.recentActivity.slice(0, 6);
  const open = (data.byStatus.new ?? 0) + (data.byStatus.in_review ?? 0);

  return (
    <>
      {header}
      <section aria-label="إحصاءات الطلبات" className="stat-grid">
        <StatCard
          label="إجمالي الطلبات"
          value={data.total}
          hint={`بحاجة إلى متابعة: ${countLabel(open, nouns.requests)}`}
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

      {data.openAtUnavailableCenters > 0 && (
        <Alert
          tone="warning"
          role="alert"
          className="gap-bottom"
          title={`طلبات مفتوحة في مراكز متوقفة: ${formatNumber(data.openAtUnavailableCenters)}`}
        >
          هذه الطلبات لن تُنقل تلقائيًا. افتح كل طلب وقرّر: متابعة التنفيذ، أو
          إعادة الإسناد لمركز نشط، أو الرفض أو الإلغاء مع ذكر السبب.{' '}
          <Link to="/staff/requests">عرض الطلبات</Link>
        </Alert>
      )}

      {data.pendingTriage > 0 && (
        <Alert
          tone="warning"
          className="gap-bottom"
          title={`طلبات قيد الفرز بلا مركز: ${formatNumber(data.pendingTriage)}`}
        >
          وصلت هذه الطلبات حين لم يكن هناك مركز مساعدة مُتحقق منه متاحًا. أسند كل
          طلب إلى مركز مساعدة حقيقي، أو ارفضه مع ذكر السبب.{' '}
          <Link to="/staff/requests?pendingTriage=true">
            عرض الطلبات قيد الفرز
          </Link>
        </Alert>
      )}

      {data.openAtUnassignedCenters > 0 && (
        <Alert
          tone="info"
          className="gap-bottom"
          title={`طلبات مفتوحة بانتظار الإسناد لمنظمة: ${formatNumber(data.openAtUnassignedCenters)}`}
        >
          لا يرى هذه الطلبات أي فريق منظمة؛ يراها مديرو المنصة فقط. يمكنك إسناد
          الطلب لمنظمة مباشرة مع الاحتفاظ بالمركز المختار، أو إسناد المركز
          لمنظمة.{' '}
          <Link to="/staff/requests?pendingOrganization=true">
            عرض الطلبات بانتظار منظمة
          </Link>{' '}
          ·{' '}
          <Link to="/staff/centers?unassigned=true">
            عرض المراكز غير المسندة
          </Link>
        </Alert>
      )}

      <div className="dashboard-grid dashboard-priority">
        <UrgentQueue />
        <Card
          title="آخر النشاطات"
          description="آخر تغييرات الحالة المسجلة على الطلبات."
        >
          {recent.length === 0 ? (
            <EmptyState
              compact
              title="لا يوجد نشاط بعد"
              icon={Inbox}
              headingLevel={3}
            />
          ) : (
            <ul className="activity-list">
              {recent.map((item) => (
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
      </div>

      <FinanceSummary />

      <OrgCentersMap platformAdmin={isPlatformAdmin} />

      <div className="dashboard-grid dashboard-charts">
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
        <Card title="حسب المحافظة" description="بحسب موقع المركز المسند.">
          {governorates.length ? (
            <BarList items={governorates} total={data.total} />
          ) : (
            <p className="text-subtle">لا توجد بيانات.</p>
          )}
        </Card>
        <Card
          title="الطلبات الواردة يوميًا"
          description={`آخر ${data.dailyWindowDays} يومًا · ${countLabel(daysTotal, nouns.requests)}.`}
        >
          {days.length ? (
            <ColumnChart
              items={days}
              caption="عدد الطلبات الواردة في كل يوم"
              valueLabel="الطلبات"
            />
          ) : (
            <p className="text-subtle">لا توجد طلبات في هذه الفترة.</p>
          )}
        </Card>
      </div>
    </>
  );
}
