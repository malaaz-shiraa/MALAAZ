import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  ClipboardList,
  HandCoins,
  Layers,
  PackageCheck,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import {
  CenterStatsCard,
  DonationChannelsCard,
  DonationTrendCard,
  ExpensesByCenterCard,
  ExpensesByNeedCard,
  FundingShortages,
  FundingSplitCard,
} from '../components/finance/FinanceWidgets.jsx';
import { Alert, ErrorState, Skeleton } from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { BarList, Card, StatCard } from '../components/ui/DataDisplay.jsx';
import { formatEgp, formatNumber } from '../lib/format.js';
import {
  labelFor,
  needTypeLabels,
  requestStatusLabels,
  requestStatusTones,
} from '../lib/labels.js';

// Financial view for every staff role (GET /dashboard/finance). The server
// scopes it by center ownership; nothing here widens or recomputes it.

const money = (value) => formatEgp(value);

function FinanceSkeleton() {
  return (
    <div role="status" aria-label="جاري تحميل الملخص المالي…" className="stack">
      <div className="stat-grid">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="stat-card" key={index}>
            <Skeleton width="50%" />
            <Skeleton width="60%" height={30} />
          </div>
        ))}
      </div>
      <Skeleton width="100%" height={200} />
    </div>
  );
}

// Platform administrators: trends, channels and shortages (public figures,
// same numbers as the transparency page).
function PlatformFinanceExtras() {
  const stats = useQuery({
    queryKey: ['public-stats'],
    queryFn: () => api.publicStats().then((result) => result.data),
  });
  const shortages = useQuery({
    queryKey: ['funding-shortages'],
    queryFn: () => api.fundingShortages().then((result) => result.data),
  });
  return (
    <>
      {stats.isLoading ? (
        <Skeleton width="100%" height={180} />
      ) : stats.isError ? (
        <ErrorState
          title="تعذر تحميل اتجاهات التبرع"
          error={stats.error}
          onRetry={() => stats.refetch()}
        />
      ) : (
        <div className="dashboard-grid dashboard-charts">
          <DonationTrendCard rows={stats.data.donationsByDate} />
          <DonationChannelsCard
            rows={stats.data.donationsByChannel}
            total={stats.data.totals.incoming}
          />
        </div>
      )}
      {shortages.isLoading ? (
        <Skeleton width="100%" height={160} />
      ) : shortages.isError ? (
        <ErrorState
          title="تعذر تحميل البنود ناقصة التمويل"
          error={shortages.error}
          onRetry={() => shortages.refetch()}
        />
      ) : (
        <FundingShortages data={shortages.data} donateAction={false} />
      )}
    </>
  );
}

export function StaffFinancePage() {
  const { user } = useAuth();
  const isPlatformAdmin = user?.roles.includes('platform_admin');
  const finance = useQuery({
    queryKey: ['dashboard-finance'],
    queryFn: () => api.dashboardFinance().then((result) => result.data),
  });
  const scopeLabel = isPlatformAdmin
    ? 'كل المنظمات'
    : (user?.organizations ?? []).map((item) => item.name).join('، ') || '—';

  const header = (
    <StaffPageHeader
      title="المالية"
      description={
        isPlatformAdmin
          ? 'التبرعات والمصروفات على مستوى المنصة.'
          : 'مصروفات مراكز منظمتك والتبرعات المخصصة لها.'
      }
      meta={
        <span className="meta-item">
          <Layers aria-hidden="true" />
          نطاق البيانات: {scopeLabel}
        </span>
      }
      actions={
        <>
          <Button
            icon={RefreshCw}
            onClick={() => finance.refetch()}
            loading={finance.isFetching && !finance.isLoading}
          >
            تحديث
          </Button>
          {isPlatformAdmin && (
            <Link
              className={buttonClass({ variant: 'primary' })}
              to="/staff/donations"
            >
              <HandCoins className="btn-glyph" aria-hidden="true" />
              سجل التبرعات
            </Link>
          )}
        </>
      }
    />
  );

  if (finance.isLoading)
    return (
      <>
        {header}
        <FinanceSkeleton />
      </>
    );
  if (finance.isError)
    return (
      <>
        {header}
        <ErrorState
          title="تعذر تحميل الملخص المالي"
          error={finance.error}
          onRetry={() => finance.refetch()}
        />
      </>
    );

  const data = finance.data;
  const ownScope = data.donationsBasis === 'donations_earmarked_to_own_centers';
  const statuses = Object.entries(data.requests.byStatus).map(
    ([status, count]) => ({
      key: status,
      label: labelFor(requestStatusLabels, status),
      value: count,
      tone:
        { success: 'brand', warning: 'warning', danger: 'danger' }[
          requestStatusTones[status]
        ] ?? 'neutral',
    }),
  );
  const earmarkedByNeed = data.donations.earmarkedByNeedType
    .filter((row) => row.amount > 0)
    .map((row) => ({
      key: row.needType,
      label: `${labelFor(needTypeLabels, row.needType)} (${formatNumber(row.count)})`,
      value: row.amount,
    }));
  const donationsByCenter = data.donations.byCenter.map((row) => ({
    key: row.centerId,
    label: `${row.centerName ?? 'مركز'} (${formatNumber(row.count)})`,
    value: row.amount,
  }));

  return (
    <>
      {header}
      {ownScope && (
        <Alert tone="info" className="gap-bottom">
          تظهر هنا التبرعات المخصصة لمراكز منظمتك فقط، دون أسماء المتبرعين.
          التبرعات العامة والمخصصة لبند احتياج دون مركز تظهر مجمعة في{' '}
          <Link to="/transparency">صفحة الشفافية</Link>.
        </Alert>
      )}
      <section aria-label="الملخص المالي" className="stat-grid">
        <StatCard
          label={ownScope ? 'تبرعات مخصصة لمراكزكم' : 'إجمالي التبرعات'}
          value={data.donations.total}
          format={money}
          icon={HandCoins}
          tone="brand"
          hint={`${formatNumber(data.donations.count)} تبرع`}
          className="stat-featured"
        />
        <StatCard
          label="المصروفات المسجلة"
          value={data.expenses.total}
          format={money}
          icon={Receipt}
          tone="info"
        />
        <StatCard
          label="الطلبات المسلَّمة"
          value={data.requests.delivered}
          icon={PackageCheck}
          tone="success"
          hint={`منها بمصروف مسجل: ${formatNumber(data.requests.withRecordedExpense)}`}
        />
        <StatCard
          label="متوسط المصروف لكل طلب مسلَّم"
          value={data.expenses.averagePerDelivered}
          format={(value) => (value === null ? '—' : money(value))}
          icon={Receipt}
          tone="neutral"
        />
        <StatCard
          label="الطلبات في النطاق"
          value={data.requests.total}
          icon={ClipboardList}
          tone="neutral"
        />
        <StatCard
          label="المراكز في النطاق"
          value={data.centers.total}
          icon={Building2}
          tone="neutral"
        />
      </section>

      {data.requests.deliveredWithoutExpense > 0 && (
        <Alert tone="warning" className="gap-bottom">
          طلبات سُلّمت قبل تسجيل المصروفات ولا يوجد لها مبلغ:{' '}
          <strong className="tabular">
            {formatNumber(data.requests.deliveredWithoutExpense)}
          </strong>
          . المتوسط محسوب من الطلبات التي سُجّل مصروفها فقط.
        </Alert>
      )}

      <div className="dashboard-grid dashboard-charts">
        <Card title="حالات الطلبات" description="كل الطلبات في نطاقك.">
          {data.requests.total ? (
            <BarList items={statuses} total={data.requests.total} />
          ) : (
            <p className="text-subtle">لا توجد طلبات في نطاقك.</p>
          )}
        </Card>
        <ExpensesByNeedCard
          rows={data.expenses.byNeedType}
          total={data.expenses.total}
        />
        <ExpensesByCenterCard
          rows={data.expenses.byCenter}
          total={data.expenses.total}
          limit={10}
        />
        <Card
          title={ownScope ? 'التبرعات حسب المركز' : 'التبرعات المخصصة لمراكز'}
          description="قيمة وعدد التبرعات المخصصة لكل مركز."
        >
          {donationsByCenter.length ? (
            <BarList
              items={donationsByCenter}
              total={data.donations.funding.earmarkedToCenter.amount}
              format={money}
            />
          ) : (
            <p className="text-subtle">لا توجد تبرعات مخصصة لمراكز.</p>
          )}
        </Card>
        <Card
          title="التبرعات المخصصة حسب البند"
          description="ما خصصه المتبرعون لكل بند احتياج."
        >
          {earmarkedByNeed.length ? (
            <BarList
              items={earmarkedByNeed}
              total={data.donations.funding.earmarkedToNeedType.amount}
              format={money}
            />
          ) : (
            <p className="text-subtle">لا توجد تبرعات مخصصة لبنود.</p>
          )}
        </Card>
        <FundingSplitCard
          funding={data.donations.funding}
          total={data.donations.total}
        />
        <CenterStatsCard centers={data.centers} />
      </div>

      {isPlatformAdmin && <PlatformFinanceExtras />}
    </>
  );
}
