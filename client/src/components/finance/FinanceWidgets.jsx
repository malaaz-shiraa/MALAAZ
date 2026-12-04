import {
  Banknote,
  CircleCheck,
  HandCoins,
  HandHeart,
  PackageCheck,
  Receipt,
  Scale,
  TriangleAlert,
} from 'lucide-react';
import { Link } from 'react-router';

import { formatDate, formatEgp, formatNumber } from '../../lib/format.js';
import {
  centerStatusLabels,
  centerTypeLabels,
  donationChannelLabels,
  labelFor,
  needTypeLabels,
} from '../../lib/labels.js';
import { Alert } from '../Feedback.jsx';
import { Badge } from '../ui/Badge.jsx';
import { buttonClass } from '../ui/Button.jsx';
import { BarList, Card, ColumnChart, StatCard } from '../ui/DataDisplay.jsx';

// Shared, read-only finance views. Every figure comes from the server as
// given (sums, balance, averages and shortages are computed there, in
// piasters); the browser only lays them out.

const money = (value) => formatEgp(value);

function EmptyNote({ children = 'لا توجد بيانات بعد.' }) {
  return <p className="text-subtle">{children}</p>;
}

export function FinanceStatGrid({ totals, label = 'الأرقام المالية' }) {
  return (
    <section aria-label={label} className="stat-grid finance-stat-grid">
      <StatCard
        label="إجمالي التبرعات المسجلة"
        value={totals.incoming}
        format={money}
        icon={HandCoins}
        tone="brand"
        hint={`${formatNumber(totals.donationCount)} تبرع مُسجَّل يدويًا`}
      />
      <StatCard
        label="إجمالي المصروفات"
        value={totals.expenses}
        format={money}
        icon={Receipt}
        tone="info"
        hint="ما صُرف على الطلبات المسلَّمة"
      />
      <StatCard
        label="الرصيد حسب السجل"
        value={totals.balance}
        format={money}
        icon={Scale}
        tone={totals.balance < 0 ? 'danger' : 'success'}
        hint="المسجل − المصروف"
      />
      <StatCard
        label="عدد التبرعات"
        value={totals.donationCount}
        icon={Banknote}
        tone="neutral"
      />
      <StatCard
        label="الطلبات المسلَّمة"
        value={totals.deliveredRequests}
        icon={PackageCheck}
        tone="success"
      />
      <StatCard
        label="متوسط المصروف لكل طلب مسلَّم"
        value={totals.averageExpensePerDelivered}
        format={(value) => (value === null ? '—' : money(value))}
        icon={Receipt}
        tone="neutral"
        hint="محسوب من الطلبات التي سُجّل مصروفها"
      />
    </section>
  );
}

// Daily donations (Cairo days as reported by the server; no filled gaps).
export function DonationTrendCard({ rows }) {
  const items = rows.map((row) => ({
    key: row.date,
    label: formatDate(`${row.date}T12:00:00`),
    shortLabel: String(Number(row.date.slice(8, 10))),
    value: row.amount,
  }));
  return (
    <Card
      title="التبرعات حسب اليوم"
      description="بالجنيه المصري، بتوقيت القاهرة."
    >
      {items.length ? (
        <ColumnChart
          items={items}
          caption="قيمة التبرعات المسجلة في كل يوم (جنيه)"
          valueLabel="التبرعات (جنيه)"
        />
      ) : (
        <EmptyNote>لا توجد تبرعات بعد.</EmptyNote>
      )}
    </Card>
  );
}

export function ExpensesByNeedCard({ rows, total }) {
  const items = rows
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({
      key: row.needType,
      label: labelFor(needTypeLabels, row.needType),
      value: row.amount,
      tone: 'info',
    }));
  return (
    <Card title="الإنفاق حسب الاحتياج" description="بالجنيه المصري.">
      {items.length ? (
        <BarList items={items} total={total} format={money} />
      ) : (
        <EmptyNote>لم يُسجَّل إنفاق بعد.</EmptyNote>
      )}
    </Card>
  );
}

export function ExpensesByCenterCard({ rows, total, limit = 8 }) {
  const items = rows.slice(0, limit).map((row) => ({
    key: row.centerId,
    label: [row.centerName ?? 'مركز', row.city].filter(Boolean).join(' · '),
    value: row.amount,
  }));
  return (
    <Card
      title="الإنفاق حسب المركز"
      description={
        rows.length > limit
          ? `أعلى ${formatNumber(limit)} مراكز من ${formatNumber(rows.length)}.`
          : 'بالجنيه المصري.'
      }
    >
      {items.length ? (
        <BarList items={items} total={total} format={money} />
      ) : (
        <EmptyNote>لم يُسجَّل إنفاق بعد.</EmptyNote>
      )}
    </Card>
  );
}

export function DonationChannelsCard({ rows, total }) {
  const items = rows
    .filter((row) => row.count > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((row) => ({
      key: row.channel,
      label: `${labelFor(donationChannelLabels, row.channel)} (${formatNumber(row.count)})`,
      value: row.amount,
      tone: row.channel === 'in_kind' ? 'warning' : 'brand',
    }));
  return (
    <Card
      title="قنوات التبرع"
      description="القيمة وعدد التبرعات لكل قناة. التبرع العيني بقيمته التقديرية."
    >
      {items.length ? (
        <BarList items={items} total={total} format={money} />
      ) : (
        <EmptyNote>لا توجد تبرعات بعد.</EmptyNote>
      )}
    </Card>
  );
}

// General (no need type, no center) versus earmarked donations.
export function FundingSplitCard({ funding, total }) {
  const items = [
    {
      key: 'general',
      label: `تبرعات عامة (${formatNumber(funding.general.count)})`,
      value: funding.general.amount,
      tone: 'brand',
    },
    {
      key: 'earmarked',
      label: `تبرعات مخصصة (${formatNumber(funding.earmarked.count)})`,
      value: funding.earmarked.amount,
      tone: 'info',
    },
  ];
  return (
    <Card
      title="التمويل العام والمخصص"
      description="العام يُوجَّه لأي احتياج؛ المخصص محدد ببند أو بمركز."
    >
      {total > 0 ? (
        <>
          <BarList items={items} total={total} format={money} />
          <p className="finance-footnote">
            من المخصص: لبند احتياج{' '}
            <strong className="tabular">
              {money(funding.earmarkedToNeedType.amount)}
            </strong>
            ، ولمركز محدد{' '}
            <strong className="tabular">
              {money(funding.earmarkedToCenter.amount)}
            </strong>{' '}
            (قد يجمع التبرع الواحد الاثنين).
          </p>
        </>
      ) : (
        <EmptyNote>لا توجد تبرعات بعد.</EmptyNote>
      )}
    </Card>
  );
}

export function CenterStatsCard({ centers }) {
  const types = Object.entries(centers.byType ?? {}).map(([type, count]) => ({
    key: type,
    label: labelFor(centerTypeLabels, type),
    value: count,
  }));
  const statuses = Object.entries(centers.byOperationalStatus ?? {})
    .filter(([, count]) => count > 0)
    .map(([status, count]) => ({
      key: status,
      label: labelFor(centerStatusLabels, status),
      value: count,
      tone: status === 'active' ? 'brand' : 'warning',
    }));
  return (
    <Card
      title="المراكز"
      description={`${formatNumber(centers.total)} مركزًا: حسب النوع وحالة التشغيل.`}
    >
      {centers.total ? (
        <div className="finance-split">
          <BarList items={types} total={centers.total} />
          <BarList items={statuses} total={centers.total} />
        </div>
      ) : (
        <EmptyNote>لا توجد مراكز في هذا النطاق.</EmptyNote>
      )}
    </Card>
  );
}

const percentOf = (ratio) =>
  ratio === null ? '—' : `${formatNumber(Math.round(ratio * 100))}%`;

// Funding shortages exactly as GET /stats/shortages reports them.
export function FundingShortages({
  data,
  donateAction = true,
  headingLevel = 2,
}) {
  const Heading = `h${headingLevel}`;
  const threshold = Math.round(data.threshold * 100);
  const rows = data.needTypes.filter(
    (row) => row.expenses > 0 || row.earmarkedIncoming > 0,
  );
  return (
    <section className="card shortage-card" aria-labelledby="shortages-title">
      <header className="card-header">
        <div>
          <Heading className="card-title" id="shortages-title">
            البنود ناقصة التمويل
          </Heading>
          <p className="card-description">
            يُعد البند ناقص التمويل عندما تقل التبرعات المخصصة له عن{' '}
            <span className="tabular">{formatNumber(threshold)}%</span> مما صُرف
            عليه. التبرعات العامة لا تدخل في هذه القاعدة وتظهر منفصلة.
          </p>
        </div>
      </header>
      {data.underfunded.length === 0 ? (
        <Alert tone="success" icon={CircleCheck}>
          لا توجد بنود ناقصة التمويل حاليًا.
        </Alert>
      ) : (
        <Alert tone="warning" icon={TriangleAlert} role="status">
          بنود تحتاج دعمًا الآن:{' '}
          <strong>
            {data.underfunded
              .map((type) => labelFor(needTypeLabels, type))
              .join('، ')}
          </strong>
        </Alert>
      )}
      {rows.length > 0 && (
        <ul className="shortage-list">
          {rows.map((row) => (
            <li
              key={row.needType}
              className={`shortage-row ${row.underfunded ? 'is-under' : ''}`}
            >
              <div className="shortage-head">
                <strong>{labelFor(needTypeLabels, row.needType)}</strong>
                {row.underfunded ? (
                  <Badge tone="danger" dot>
                    ناقص التمويل
                  </Badge>
                ) : row.expenses > 0 ? (
                  <Badge tone="success" dot>
                    مغطى وفق القاعدة
                  </Badge>
                ) : (
                  <Badge tone="neutral">لا إنفاق بعد</Badge>
                )}
              </div>
              <dl className="shortage-figures">
                <div>
                  <dt>المخصص له</dt>
                  <dd className="tabular">{money(row.earmarkedIncoming)}</dd>
                </div>
                <div>
                  <dt>المصروف عليه</dt>
                  <dd className="tabular">{money(row.expenses)}</dd>
                </div>
                <div>
                  <dt>نسبة التغطية</dt>
                  <dd className="tabular">{percentOf(row.coverageRatio)}</dd>
                </div>
                {row.underfunded && (
                  <div>
                    <dt>فجوة التمويل</dt>
                    <dd className="tabular shortage-gap">
                      {money(row.shortfall)}
                    </dd>
                  </div>
                )}
              </dl>
              {row.coverageRatio !== null && (
                <span
                  className={`bar-track ${row.underfunded ? 'tone-danger' : 'tone-brand'}`}
                  aria-hidden="true"
                >
                  <span
                    style={{
                      inlineSize: `${Math.min(100, Math.round(row.coverageRatio * 100))}%`,
                    }}
                  />
                </span>
              )}
              {donateAction && row.underfunded && (
                <Link
                  className={buttonClass({
                    size: 'sm',
                    variant: 'primary',
                    className: 'shortage-donate',
                  })}
                  to={`/donate?need=${row.needType}`}
                >
                  <HandHeart className="btn-glyph" aria-hidden="true" />
                  تبرّع لبند {labelFor(needTypeLabels, row.needType)}
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="finance-footnote">
        تبرعات عامة متاحة لكل البنود (غير مخصصة لبند):{' '}
        <strong className="tabular">{money(data.unearmarkedIncoming)}</strong>
      </p>
    </section>
  );
}
