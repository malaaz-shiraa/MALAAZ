import { useQuery } from '@tanstack/react-query';
import { ClipboardList, MapPinned } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import {
  countLabel,
  formatDateTime,
  formatNumber,
  nouns,
} from '../lib/format.js';
import { requestStatusLabels } from '../lib/labels.js';
import { EmptyState, ErrorState, Skeleton } from './Feedback.jsx';
import { MapBoundary } from './MapBoundary.jsx';
import { CenterStatusBadge } from './ui/Badge.jsx';
import { buttonClass } from './ui/Button.jsx';
import { Card } from './ui/DataDisplay.jsx';

const CenterMap = lazy(() =>
  import('./CenterMap.jsx').then((module) => ({ default: module.CenterMap })),
);

const openCount = (center) => center.requests.open;
const statusOrder = ['new', 'in_review', 'delivered', 'rejected', 'cancelled'];

// Centers explicitly owned by the caller's organizations (all owned centers,
// plus unowned centers that hold requests, for platform administrators), with
// real per-status request counts from /dashboard/centers.
export function OrgCentersMap({ platformAdmin }) {
  const query = useQuery({
    queryKey: ['dashboard-centers'],
    queryFn: () => api.dashboardCenters().then((result) => result.data),
  });
  const centers = useMemo(() => query.data ?? [], [query.data]);
  const [selectedId, setSelectedId] = useState(null);
  // The center list beside the map works without map tiles.
  const showList = () => {
    const list = document.querySelector('.org-map-list');
    list?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    list?.querySelector('button, a')?.focus({ preventScroll: true });
  };
  const selected =
    centers.find((center) => center.id === selectedId) ?? centers[0] ?? null;

  return (
    <Card
      className="org-map-card gap-bottom"
      title={platformAdmin ? 'المراكز على الخريطة' : 'مراكز منظمتك'}
      description="الرقم على كل مركز هو عدد طلباته المفتوحة (جديد وقيد المراجعة). المراكز المتوقفة تظهر رمادية."
    >
      {query.isLoading ? (
        <div className="org-map-layout" aria-busy="true">
          <Skeleton width="100%" height={360} />
          <div className="stack">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} width="100%" height={44} />
            ))}
          </div>
        </div>
      ) : query.isError ? (
        <ErrorState
          title="تعذر تحميل المراكز"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      ) : centers.length === 0 ? (
        <EmptyState
          compact
          headingLevel={3}
          icon={MapPinned}
          title="لا توجد مراكز مسندة لمنظمتك بعد"
          description="يسند مدير المنصة المراكز إلى المنظمات. ستظهر هنا مع طلباتها فور إسنادها."
        />
      ) : (
        <div className="org-map-layout">
          <div className="org-map-frame">
            <MapBoundary onShowList={showList}>
              <Suspense fallback={<Skeleton width="100%" height={360} />}>
                <CenterMap
                  centers={centers}
                  selectedId={selected?.id}
                  onSelect={setSelectedId}
                  badgeFor={openCount}
                  onShowList={showList}
                  label="خريطة مراكز المنظمة وعدد الطلبات المفتوحة"
                />
              </Suspense>
            </MapBoundary>
          </div>
          <div className="org-map-side">
            {selected && (
              <section className="org-map-detail" aria-live="polite">
                <div className="org-map-detail-head">
                  <h3>{selected.name}</h3>
                  <CenterStatusBadge status={selected.operationalStatus} />
                </div>
                <p className="text-subtle">
                  {selected.location.city}، {selected.location.governorate}
                  {platformAdmin &&
                    ` · ${selected.organization?.name ?? 'بلا منظمة مسؤولة'}`}
                </p>
                {selected.operationalStatus !== 'active' &&
                  selected.statusNote && (
                    <p className="org-map-note">
                      {selected.statusNote}
                      <small>
                        {' '}
                        · {formatDateTime(selected.statusUpdatedAt)}
                      </small>
                    </p>
                  )}
                <dl className="org-map-counts">
                  {statusOrder.map((status) => (
                    <div key={status}>
                      <dt>{requestStatusLabels[status]}</dt>
                      <dd className="tabular">
                        {formatNumber(selected.requests.byStatus[status])}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="org-map-actions">
                  <Link
                    className={buttonClass({ variant: 'primary', size: 'sm' })}
                    to={`/staff/requests?centerId=${selected.id}`}
                  >
                    <ClipboardList className="btn-glyph" aria-hidden="true" />
                    كل طلبات المركز (
                    {countLabel(selected.requests.total, nouns.requests)})
                  </Link>
                  <Link
                    className={buttonClass({ size: 'sm' })}
                    to={`/staff/centers/${selected.id}`}
                  >
                    {selected.canChangeStatus ? 'إدارة الحالة' : 'سجل الحالة'}
                  </Link>
                  {selected.requests.byStatus.new > 0 && (
                    <Link
                      className={buttonClass({ size: 'sm' })}
                      to={`/staff/requests?centerId=${selected.id}&status=new`}
                    >
                      الجديدة فقط
                    </Link>
                  )}
                </div>
              </section>
            )}
            <ul className="org-map-list" aria-label="قائمة المراكز">
              {centers.map((center) => (
                <li key={center.id}>
                  <button
                    type="button"
                    className="org-map-item"
                    aria-pressed={center.id === selected?.id}
                    aria-label={`${center.name}، الطلبات المفتوحة: ${center.requests.open}`}
                    onClick={() => setSelectedId(center.id)}
                  >
                    <span
                      className={`org-map-dot ${center.operationalStatus === 'active' ? 'is-active' : 'is-inactive'}`}
                      aria-hidden="true"
                    />
                    <span className="org-map-item-name">{center.name}</span>
                    <span className="org-map-item-count tabular">
                      {formatNumber(center.requests.open)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
