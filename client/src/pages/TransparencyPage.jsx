import { useQuery } from '@tanstack/react-query';
import { ChartPie, HandHeart, Lock, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import {
  CenterStatsCard,
  DonationChannelsCard,
  DonationTrendCard,
  ExpensesByCenterCard,
  ExpensesByNeedCard,
  FinanceStatGrid,
  FundingShortages,
  FundingSplitCard,
} from '../components/finance/FinanceWidgets.jsx';
import { Alert, ErrorState, Skeleton } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { formatDateTime } from '../lib/format.js';

// Public transparency (plan-add.pdf): aggregate figures only, from
// GET /stats/public and GET /stats/shortages. No donor, donation, request
// text, tracking code or private organization data is requested or shown.

function TransparencySkeleton() {
  return (
    <div
      role="status"
      aria-label="جاري تحميل أرقام الشفافية…"
      className="stack"
    >
      <div className="stat-grid">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="stat-card" key={index}>
            <Skeleton width="50%" />
            <Skeleton width="60%" height={30} />
          </div>
        ))}
      </div>
      <Skeleton width="100%" height={180} />
    </div>
  );
}

export function TransparencyPage() {
  const stats = useQuery({
    queryKey: ['public-stats'],
    queryFn: () => api.publicStats().then((result) => result.data),
  });
  const shortages = useQuery({
    queryKey: ['funding-shortages'],
    queryFn: () => api.fundingShortages().then((result) => result.data),
  });
  const refreshing =
    (stats.isFetching && !stats.isLoading) ||
    (shortages.isFetching && !shortages.isLoading);

  return (
    <>
      <PageHeader
        eyebrow="الشفافية"
        title="أين تذهب التبرعات؟"
        description="أرقام مجمعة ومباشرة لما سُجّل من تبرعات وما صُرف على الطلبات المسلَّمة، دون أي بيانات شخصية."
        icon={ChartPie}
      />
      <section className="section">
        <div className="container stack">
          <div className="transparency-toolbar">
            <p className="text-subtle">
              <Lock className="inline-icon" aria-hidden="true" /> لا تُعرض أسماء
              متبرعين أو تبرعات فردية أو نصوص طلبات. المبالغ بالجنيه المصري.
              {stats.data && (
                <>
                  {' '}
                  آخر تحديث:{' '}
                  <time dateTime={stats.data.generatedAt}>
                    {formatDateTime(stats.data.generatedAt)}
                  </time>
                  .
                </>
              )}
            </p>
            <div className="transparency-actions">
              <Button
                icon={RefreshCw}
                onClick={() => {
                  stats.refetch();
                  shortages.refetch();
                }}
                loading={refreshing}
              >
                تحديث
              </Button>
              <Link
                className={buttonClass({ variant: 'primary' })}
                to="/donate"
              >
                <HandHeart className="btn-glyph" aria-hidden="true" />
                تبرّع الآن
              </Link>
            </div>
          </div>

          <Alert tone="info" title="لا يُحصّل الموقع أي أموال">
            التبرعات المعروضة هنا مُسجَّلة لمعالجتها يدويًا لدى فريق المنصة. لا توجد
            بوابة دفع في ملاذ، ولا تعني الأرقام أن المبالغ وصلت إلى حساب.
          </Alert>
          {stats.isLoading ? (
            <TransparencySkeleton />
          ) : stats.isError ? (
            <ErrorState
              title="تعذر تحميل أرقام الشفافية"
              error={stats.error}
              onRetry={() => stats.refetch()}
            />
          ) : (
            <>
              <FinanceStatGrid
                totals={stats.data.totals}
                label="الأرقام المالية العامة"
              />
              <div className="dashboard-grid dashboard-charts">
                <DonationTrendCard rows={stats.data.donationsByDate} />
                <ExpensesByNeedCard
                  rows={stats.data.expensesByNeedType}
                  total={stats.data.totals.expenses}
                />
                <FundingSplitCard
                  funding={stats.data.funding}
                  total={stats.data.totals.incoming}
                />
                <DonationChannelsCard
                  rows={stats.data.donationsByChannel}
                  total={stats.data.totals.incoming}
                />
                <ExpensesByCenterCard
                  rows={stats.data.expensesByCenter}
                  total={stats.data.totals.expenses}
                />
                <CenterStatsCard centers={stats.data.centers} />
              </div>
            </>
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
            <FundingShortages data={shortages.data} />
          )}
        </div>
      </section>
    </>
  );
}
