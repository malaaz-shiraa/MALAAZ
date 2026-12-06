import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, MapPinned, Plus, RotateCcw, SearchX } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { api } from '../api/client.js';
import { CenterTypeIcon } from '../components/CenterCard.jsx';
import { CenterEditorDialog } from '../components/CenterEditorDialog.jsx';
import {
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import {
  Badge,
  CenterStatusBadge,
  CenterVerificationBadge,
} from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Pagination } from '../components/ui/DataDisplay.jsx';
import { Field, SearchInput } from '../components/ui/Field.jsx';
import { countLabel, nouns } from '../lib/format.js';
import {
  centerStatusLabels,
  centerTypeLabels,
  centerVerificationLabels,
  labelFor,
  needTypeLabels,
} from '../lib/labels.js';

const initialFilters = {
  type: '',
  status: '',
  verificationStatus: '',
  ownership: '',
};

export function AdminCentersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  // Deep links (e.g. from dashboard alerts) may preset filters.
  const [filters, setFilters] = useState(() => ({
    type: searchParams.get('type') ?? '',
    status: searchParams.get('status') ?? '',
    verificationStatus: Object.hasOwn(
      centerVerificationLabels,
      searchParams.get('verificationStatus') ?? '',
    )
      ? searchParams.get('verificationStatus')
      : '',
    ownership: ['true', 'false'].includes(searchParams.get('unassigned'))
      ? searchParams.get('unassigned')
      : '',
  }));
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const deferredSearch = useDeferredValue(search.trim());
  const parameters = {
    page,
    pageSize: 25,
    search: deferredSearch || undefined,
    type: filters.type || undefined,
    status: filters.status || undefined,
    verificationStatus: filters.verificationStatus || undefined,
    unassigned: filters.ownership || undefined,
  };
  const query = useQuery({
    queryKey: ['admin-centers', parameters],
    queryFn: () => api.listOwnedCenters(parameters),
    placeholderData: keepPreviousData,
  });
  const update = (patch) => {
    setPage(1);
    setFilters((current) => ({ ...current, ...patch }));
  };
  const filtered = Boolean(
    deferredSearch ||
    filters.type ||
    filters.status ||
    filters.verificationStatus ||
    filters.ownership,
  );
  const reset = () => {
    setSearch('');
    setPage(1);
    setFilters(initialFilters);
  };
  const items = query.data?.data ?? [];
  const total = query.data?.meta?.total;

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[{ label: 'إدارة المنصة' }, { label: 'المراكز' }]}
        title="المراكز"
        description="حالة تشغيل كل مركز والمنظمة المسؤولة عنه. افتح المركز لتعديل بياناته أو حالته أو ملكيته."
        actions={
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => setCreating(true)}
          >
            إضافة مركز
          </Button>
        }
        meta={
          total !== undefined && (
            <span className="meta-item">
              <MapPinned aria-hidden="true" />
              {countLabel(total, nouns.centers)}
            </span>
          )
        }
      />
      <section className="card" aria-label="قائمة المراكز">
        <div className="filter-bar">
          <Field label="بحث" htmlFor="center-search" className="grow">
            <SearchInput
              id="center-search"
              value={search}
              onChange={(event) => {
                setPage(1);
                setSearch(event.target.value);
              }}
              onClear={() => setSearch('')}
              placeholder="اسم المركز أو المدينة"
              autoComplete="off"
            />
          </Field>
          <Field label="النوع" htmlFor="center-type-filter">
            <select
              id="center-type-filter"
              value={filters.type}
              onChange={(event) => update({ type: event.target.value })}
            >
              <option value="">كل الأنواع</option>
              {Object.entries(centerTypeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="التحقق" htmlFor="center-verification-filter">
            <select
              id="center-verification-filter"
              value={filters.verificationStatus}
              onChange={(event) =>
                update({ verificationStatus: event.target.value })
              }
            >
              <option value="">كل حالات التحقق</option>
              {Object.entries(centerVerificationLabels).map(
                ([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </Field>
          <Field label="الحالة" htmlFor="center-status-filter">
            <select
              id="center-status-filter"
              value={filters.status}
              onChange={(event) => update({ status: event.target.value })}
            >
              <option value="">كل الحالات</option>
              {Object.entries(centerStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="الانتماء للمنظمة" htmlFor="center-ownership-filter">
            <select
              id="center-ownership-filter"
              value={filters.ownership}
              onChange={(event) => update({ ownership: event.target.value })}
            >
              <option value="">الكل</option>
              <option value="false">مسند لمنظمة</option>
              <option value="true">بانتظار إسناد منظمة</option>
            </select>
          </Field>
          {filtered && (
            <Button variant="ghost" icon={RotateCcw} onClick={reset}>
              مسح
            </Button>
          )}
        </div>

        {query.isLoading ? (
          <SkeletonRows rows={8} label="جاري التحميل…" />
        ) : query.isError ? (
          <div className="card-pad">
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className="card-pad">
            <EmptyState
              compact
              icon={filtered ? SearchX : MapPinned}
              title={filtered ? 'لا توجد مراكز مطابقة' : 'لا توجد مراكز'}
              action={
                filtered && (
                  <Button icon={RotateCcw} onClick={reset}>
                    مسح الفلاتر
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            <div
              className="table-wrap"
              aria-busy={query.isFetching || undefined}
            >
              <table className="data-table stack">
                <thead>
                  <tr>
                    <th scope="col">المركز</th>
                    <th scope="col">النوع والفئات</th>
                    <th scope="col">التحقق والتشغيل</th>
                    <th scope="col">المنظمة المشغّلة</th>
                    <th scope="col">
                      <span className="visually-hidden">فتح</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((center) => (
                    <tr
                      key={center.id}
                      className="is-clickable"
                      onClick={(event) => {
                        if (event.target.closest('a')) return;
                        navigate(`/staff/centers/${center.id}/ownership`);
                      }}
                    >
                      <td className="cell-full">
                        <div className="cell-with-avatar">
                          <CenterTypeIcon type={center.type} />
                          <div className="cell-primary">
                            <Link
                              className="row-link"
                              to={`/staff/centers/${center.id}/ownership`}
                            >
                              {center.name}
                            </Link>
                            {center.isDemonstration && (
                              <Badge tone="neutral">
                                تجريبي — غير معروض للعامة
                              </Badge>
                            )}
                            <small>
                              {center.city}، {center.governorate}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td data-label="النوع والفئات">
                        <div className="cell-primary">
                          <span>{labelFor(centerTypeLabels, center.type)}</span>
                          <small>
                            {(center.supportedNeedTypes ?? []).length
                              ? center.supportedNeedTypes
                                  .map((need) => needTypeLabels[need] ?? need)
                                  .join('، ')
                              : 'بدون فئات دعم'}
                          </small>
                        </div>
                      </td>
                      <td data-label="التحقق والتشغيل">
                        <div className="badge-row">
                          <CenterVerificationBadge
                            status={center.verificationStatus}
                          />
                          <CenterStatusBadge
                            status={center.operationalStatus}
                          />
                          <Badge
                            tone={
                              center.availableForRecommendations
                                ? 'success'
                                : 'neutral'
                            }
                          >
                            {center.availableForRecommendations
                              ? 'متاح للتوصيات العامة'
                              : 'غير متاح للتوصيات'}
                          </Badge>
                        </div>
                      </td>
                      <td data-label="المنظمة المشغّلة">
                        {center.organization ? (
                          <span>
                            {center.organization.name}
                            {!center.organization.isActive && (
                              <Badge tone="neutral"> غير نشطة</Badge>
                            )}
                          </span>
                        ) : (
                          <Badge tone="neutral">بانتظار إسناد منظمة</Badge>
                        )}
                      </td>
                      <td className="cell-end">
                        <ChevronLeft aria-hidden="true" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              totalPages={query.data.meta.totalPages || 1}
              total={total}
              label="مركز"
              onChange={setPage}
            />
          </>
        )}
      </section>
      <CenterEditorDialog
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(center) => navigate(`/staff/centers/${center.id}/ownership`)}
      />
    </>
  );
}
