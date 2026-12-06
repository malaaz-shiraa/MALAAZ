import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ClipboardList,
  RotateCcw,
  SearchX,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { TRIAGE_LABEL } from '../components/TriageNotice.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import {
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { PriorityBadge, RequestStatusBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Pagination } from '../components/ui/DataDisplay.jsx';
import { Field, SearchInput } from '../components/ui/Field.jsx';
import {
  countLabel,
  formatDate,
  formatPeople,
  formatRelative,
  nouns,
  shortId,
} from '../lib/format.js';
import {
  centerStatusLabels,
  labelFor,
  needTypeLabels,
  requestStatusLabels,
} from '../lib/labels.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const initialFilters = {
  page: 1,
  pageSize: 20,
  status: '',
  needType: '',
  centerId: '',
  pendingOrganization: '',
  prioritySort: 'desc',
};
const OPEN_STATUSES = ['new', 'in_review'];
// Center filter value for requests received without a center (triage).
const TRIAGE = 'pending-triage';

function listParameters(filters) {
  const base =
    filters.centerId === TRIAGE
      ? { ...filters, centerId: undefined, pendingTriage: 'true' }
      : { ...filters };
  if (!base.pendingOrganization) delete base.pendingOrganization;
  return base;
}

export function StaffRequestsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isPlatformAdmin = Boolean(user?.roles?.includes('platform_admin'));
  // Deep links (dashboard map, alerts) may preset the center and status.
  // The server still scopes every result to the caller's organizations.
  const [filters, setFilters] = useState(() => {
    const centerId = searchParams.get('centerId') ?? '';
    const status = searchParams.get('status') ?? '';
    const pendingOrganization =
      searchParams.get('pendingOrganization') === 'true' ? 'true' : '';
    return {
      ...initialFilters,
      centerId: UUID_PATTERN.test(centerId)
        ? centerId
        : searchParams.get('pendingTriage') === 'true'
          ? TRIAGE
          : '',
      status: Object.hasOwn(requestStatusLabels, status) ? status : '',
      pendingOrganization,
    };
  });
  const [searchDraft, setSearchDraft] = useState('');
  const [searchError, setSearchError] = useState('');
  const query = useQuery({
    queryKey: ['staff-requests', filters],
    queryFn: () => api.listStaffRequests(listParameters(filters)),
    placeholderData: keepPreviousData,
  });
  // Requests may be routed to any verified active operational location.
  // The dashboard endpoint remains scoped to the signed-in staff member.
  const aidCenters = useQuery({
    queryKey: ['aid-centers-filter'],
    queryFn: () => api.dashboardCenters().then((result) => result.data ?? []),
    staleTime: 5 * 60 * 1000,
  });

  const update = (patch) =>
    setFilters((current) => ({ ...current, page: 1, ...patch }));
  const filtered = Boolean(
    filters.status ||
    filters.needType ||
    filters.centerId ||
    filters.pendingOrganization ||
    filters.search,
  );

  // The API accepts a full request UUID only; partial input is not sent.
  const applySearch = (value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setSearchError('');
      update({ search: undefined });
      return;
    }
    if (!UUID_PATTERN.test(trimmed)) {
      setSearchError('أدخل معرّف الطلب الكامل كما يظهر في صفحة التفاصيل.');
      return;
    }
    setSearchError('');
    update({ search: trimmed.toLowerCase() });
  };

  const reset = () => {
    setFilters(initialFilters);
    setSearchDraft('');
    setSearchError('');
  };

  const total = query.data?.meta?.total;

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[
          { label: 'لوحة العمليات', to: '/staff' },
          { label: 'طلبات المساعدة' },
        ]}
        title="طلبات المساعدة"
        description="راجع الطلبات الواردة إلى مراكز منظمتك، مرتبة حسب الأولوية."
        meta={
          total !== undefined && (
            <span className="meta-item">
              <ClipboardList aria-hidden="true" />
              {countLabel(total, nouns.requests)}
            </span>
          )
        }
      />
      <section className="card" aria-label="قائمة الطلبات">
        <form
          className="filter-bar"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            applySearch(searchDraft);
          }}
        >
          <Field
            label="معرف الطلب"
            htmlFor="request-search"
            className="grow"
            error={searchError}
          >
            <SearchInput
              id="request-search"
              value={searchDraft}
              onChange={(event) => {
                setSearchDraft(event.target.value);
                if (searchError) setSearchError('');
                if (
                  UUID_PATTERN.test(event.target.value.trim()) ||
                  !event.target.value
                )
                  applySearch(event.target.value);
              }}
              onClear={() => {
                setSearchDraft('');
                applySearch('');
              }}
              placeholder="الصق المعرّف الكامل ثم اضغط Enter"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={searchError ? true : undefined}
              aria-describedby={
                searchError ? 'request-search-error' : undefined
              }
            />
          </Field>
          <Field label="الحالة" htmlFor="filter-status">
            <select
              id="filter-status"
              value={filters.status}
              onChange={(event) => update({ status: event.target.value })}
            >
              <option value="">كل الحالات</option>
              {Object.entries(requestStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="نوع الاحتياج" htmlFor="filter-need">
            <select
              id="filter-need"
              value={filters.needType}
              onChange={(event) => update({ needType: event.target.value })}
            >
              <option value="">كل الاحتياجات</option>
              {['food', 'medical', 'water', 'shelter', 'other'].map((value) => (
                <option key={value} value={value}>
                  {needTypeLabels[value]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="المركز" htmlFor="filter-center">
            <select
              id="filter-center"
              value={filters.centerId}
              onChange={(event) => update({ centerId: event.target.value })}
            >
              <option value="">كل المراكز</option>
              {isPlatformAdmin && (
                <option value={TRIAGE}>{TRIAGE_LABEL} (بلا مركز)</option>
              )}
              {(aidCenters.data ?? []).map((center) => (
                <option key={center.id} value={center.id}>
                  {center.name}
                </option>
              ))}
            </select>
          </Field>
          {isPlatformAdmin && (
            <Field label="إسناد المنظمة" htmlFor="filter-org-assignment">
              <select
                id="filter-org-assignment"
                value={filters.pendingOrganization}
                onChange={(event) =>
                  update({ pendingOrganization: event.target.value })
                }
              >
                <option value="">كل الطلبات</option>
                <option value="true">بانتظار إسناد منظمة</option>
                <option value="false">مسند لمنظمة</option>
              </select>
            </Field>
          )}
          <Field label="ترتيب الأولوية" htmlFor="filter-sort">
            <select
              id="filter-sort"
              value={filters.prioritySort}
              onChange={(event) => update({ prioritySort: event.target.value })}
            >
              <option value="desc">الأعلى أولًا</option>
              <option value="asc">الأقل أولًا</option>
            </select>
          </Field>
          {filtered && (
            <Button variant="ghost" icon={RotateCcw} onClick={reset}>
              مسح
            </Button>
          )}
        </form>

        {query.isLoading ? (
          <SkeletonRows rows={8} label="جاري التحميل…" />
        ) : query.isError ? (
          <div className="card-pad">
            <ErrorState
              title="تعذر تحميل الطلبات."
              error={query.error}
              onRetry={() => query.refetch()}
            />
          </div>
        ) : query.data.data.length === 0 ? (
          <div className="card-pad">
            <EmptyState
              compact
              icon={filtered ? SearchX : ClipboardList}
              title={filtered ? 'لا توجد طلبات مطابقة' : 'لا توجد طلبات بعد'}
              description={
                filtered
                  ? 'جرّب تغيير الفلاتر أو مسحها.'
                  : 'ستظهر هنا الطلبات الواردة إلى مراكز منظمتك.'
              }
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
              <table className="data-table stack requests-table">
                <thead>
                  <tr>
                    <th scope="col">الطلب</th>
                    <th scope="col">الحالة</th>
                    <th scope="col">الاحتياج</th>
                    <th scope="col">الأولوية</th>
                    <th scope="col">المركز</th>
                    <th scope="col">التاريخ</th>
                    <th scope="col">
                      <span className="visually-hidden">فتح</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.data.map((item) => (
                    <tr
                      key={item.id}
                      className="is-clickable"
                      onClick={(event) => {
                        if (event.target.closest('a')) return;
                        navigate(`/staff/requests/${item.id}`);
                      }}
                    >
                      <td className="cell-full">
                        <Link
                          className="row-link"
                          to={`/staff/requests/${item.id}`}
                          aria-label={`تفاصيل الطلب ${shortId(item.id)}`}
                        >
                          <span className="id-chip">#{shortId(item.id)}</span>
                        </Link>
                      </td>
                      <td data-label="الحالة">
                        <RequestStatusBadge status={item.status} />
                      </td>
                      <td data-label="الاحتياج">
                        {labelFor(needTypeLabels, item.needType ?? 'unknown')}
                        {item.peopleCount ? (
                          <span className="text-subtle">
                            {' '}
                            · {formatPeople(item.peopleCount)}
                          </span>
                        ) : null}
                      </td>
                      <td data-label="الأولوية">
                        <div className="cell-primary">
                          <PriorityBadge score={item.priority?.score} />
                          <small className="priority-reason">
                            {item.priority?.source === 'staff_override'
                              ? 'عدّلها فريق المنظمة'
                              : item.priorityReason}
                          </small>
                        </div>
                      </td>
                      <td data-label="المركز">
                        {!item.center ? (
                          <div className="cell-primary">
                            <span>{TRIAGE_LABEL}</span>
                            {OPEN_STATUSES.includes(item.status) && (
                              <small className="center-warning">
                                <TriangleAlert aria-hidden="true" />
                                يحتاج إسنادًا إلى مركز
                              </small>
                            )}
                          </div>
                        ) : (
                          <div className="cell-primary">
                            <span>
                              {item.center.name}
                              {item.center.isDemonstration && (
                                <Badge tone="neutral"> تجريبي</Badge>
                              )}
                            </span>
                            {item.center.operationalStatus !== 'active' &&
                            OPEN_STATUSES.includes(item.status) ? (
                              <small className="center-warning">
                                <TriangleAlert aria-hidden="true" />
                                المركز{' '}
                                {labelFor(
                                  centerStatusLabels,
                                  item.center.operationalStatus,
                                )}{' '}
                                — يحتاج قرارًا
                              </small>
                            ) : (
                              <small>
                                {item.center.city}
                                {item.responsibleOrganization
                                  ? ` · ${item.responsibleOrganization.name}`
                                  : ' · بانتظار إسناد منظمة'}
                              </small>
                            )}
                          </div>
                        )}
                      </td>
                      <td data-label="التاريخ">
                        <div className="cell-primary">
                          <span>{formatDate(item.createdAt)}</span>
                          {/* Older than a week, the relative form is the
                              same date; do not repeat it. */}
                          {formatRelative(item.createdAt) !==
                            formatDate(item.createdAt) && (
                            <small>{formatRelative(item.createdAt)}</small>
                          )}
                        </div>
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
              page={filters.page}
              totalPages={query.data.meta.totalPages || 1}
              total={query.data.meta.total}
              label="طلب"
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
