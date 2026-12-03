import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { HandCoins, RotateCcw, SearchX } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import {
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { Pagination } from '../components/ui/DataDisplay.jsx';
import { Field } from '../components/ui/Field.jsx';
import { formatDateTime, formatEgp, shortId } from '../lib/format.js';
import {
  donationChannelLabels,
  donorTypeLabels,
  labelFor,
  NEED_TYPES,
  needTypeLabels,
} from '../lib/labels.js';

// Platform administrators only (route guard + donations:read on the API):
// the only screen that shows donors' names.

const initialFilters = {
  page: 1,
  channel: '',
  earmarkNeedType: '',
  anonymous: '',
};

export function StaffDonationsPage() {
  const [filters, setFilters] = useState(initialFilters);
  const query = useQuery({
    queryKey: ['staff-donations', filters],
    queryFn: () => api.listDonations({ ...filters, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
  const update = (patch) =>
    setFilters((current) => ({ ...current, ...patch, page: 1 }));
  const filtered = Boolean(
    filters.channel || filters.earmarkNeedType || filters.anonymous,
  );

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[
          { label: 'المالية', to: '/staff/finance' },
          { label: 'سجل التبرعات' },
        ]}
        title="سجل التبرعات"
        description="كل التبرعات المسجلة. أسماء المتبرعين تظهر هنا فقط لمديري المنصة ولا تُعرض للعامة."
        actions={
          <Link className={buttonClass({})} to="/transparency">
            صفحة الشفافية العامة
          </Link>
        }
      />
      <section className="card">
        <form
          className="filter-bar"
          role="search"
          aria-label="تصفية التبرعات"
          onSubmit={(event) => event.preventDefault()}
        >
          <Field label="القناة" htmlFor="filter-channel">
            <select
              id="filter-channel"
              value={filters.channel}
              onChange={(event) => update({ channel: event.target.value })}
            >
              <option value="">كل القنوات</option>
              {Object.entries(donationChannelLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="التخصيص" htmlFor="filter-earmark">
            <select
              id="filter-earmark"
              value={filters.earmarkNeedType}
              onChange={(event) =>
                update({ earmarkNeedType: event.target.value })
              }
            >
              <option value="">الكل</option>
              <option value="general">دون بند (عام أو لمركز فقط)</option>
              {NEED_TYPES.map((value) => (
                <option key={value} value={value}>
                  بند {needTypeLabels[value]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الاسم" htmlFor="filter-anonymous">
            <select
              id="filter-anonymous"
              value={filters.anonymous}
              onChange={(event) => update({ anonymous: event.target.value })}
            >
              <option value="">الكل</option>
              <option value="true">دون اسم</option>
              <option value="false">باسم</option>
            </select>
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              icon={RotateCcw}
              onClick={() => setFilters(initialFilters)}
            >
              مسح
            </Button>
          )}
        </form>

        {query.isLoading ? (
          <SkeletonRows rows={8} label="جاري التحميل…" />
        ) : query.isError ? (
          <div className="card-pad">
            <ErrorState
              title="تعذر تحميل التبرعات."
              error={query.error}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.data.data.length === 0 ? (
          <div className="card-pad">
            <EmptyState
              compact
              icon={filtered ? SearchX : HandCoins}
              title={filtered ? 'لا توجد تبرعات مطابقة' : 'لا توجد تبرعات بعد'}
            />
          </div>
        ) : (
          <>
            <p className="card-pad finance-footnote" role="status">
              إجمالي النتائج المطابقة:{' '}
              <strong className="tabular">
                {formatEgp(query.data.meta.totalAmount)}
              </strong>
            </p>
            <div className="table-wrap">
              <table className="data-table stack">
                <caption className="visually-hidden">التبرعات المسجلة</caption>
                <thead>
                  <tr>
                    <th scope="col">المرجع</th>
                    <th scope="col">القيمة</th>
                    <th scope="col">القناة</th>
                    <th scope="col">المتبرع</th>
                    <th scope="col">التخصيص</th>
                    <th scope="col">التاريخ</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.data.map((item) => (
                    <tr key={item.id}>
                      <td className="cell-full">
                        <span className="id-chip" dir="ltr">
                          {item.sourceId ?? `#${shortId(item.id)}`}
                        </span>
                      </td>
                      <td data-label="القيمة" className="tabular">
                        {formatEgp(item.amount)}
                      </td>
                      <td data-label="القناة">
                        <div className="cell-primary">
                          <span>
                            {labelFor(donationChannelLabels, item.channel)}
                          </span>
                          {item.inKindDescription && (
                            <small>{item.inKindDescription}</small>
                          )}
                        </div>
                      </td>
                      <td data-label="المتبرع">
                        <div className="cell-primary">
                          {item.anonymous ? (
                            <Badge tone="neutral">دون اسم</Badge>
                          ) : (
                            <span>{item.donorName}</span>
                          )}
                          <small>
                            {labelFor(donorTypeLabels, item.donorType)} ·{' '}
                            {item.country}
                          </small>
                        </div>
                      </td>
                      <td data-label="التخصيص">
                        {item.earmarkNeedType || item.earmarkCenter
                          ? [
                              item.earmarkNeedType &&
                                `بند ${labelFor(needTypeLabels, item.earmarkNeedType)}`,
                              item.earmarkCenter?.name,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'عام'}
                      </td>
                      <td data-label="التاريخ">
                        {formatDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={filters.page}
              totalPages={query.data.meta.totalPages || 1}
              total={query.data.meta.total}
              label="تبرع"
              onChange={(page) =>
                setFilters((current) => ({ ...current, page }))
              }
            />
          </>
        )}
      </section>
    </>
  );
}
