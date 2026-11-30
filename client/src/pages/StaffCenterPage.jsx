import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Lock, MapPin } from 'lucide-react';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import {
  CenterStatusCard,
  CenterStatusHistory,
} from '../components/CenterStatusPanel.jsx';
import { Alert, ErrorState, SkeletonRows } from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { CenterStatusBadge } from '../components/ui/Badge.jsx';
import { buttonClass } from '../components/ui/Button.jsx';
import { centerTypeLabels, labelFor } from '../lib/labels.js';

// Center view for staff. The API returns the center only to platform
// administrators and members of the organization that explicitly owns it,
// and says whether this user may change its status (platform admin, or
// ngo_admin of the owning organization). The server enforces both.
export function StaffCenterPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ['center-status', id],
    queryFn: () => api.centerStatus(id).then((result) => result.data),
    // A 404/403 is a definite answer (outside the user's scope); retry only
    // transient failures.
    retry: (count, error) =>
      (!error?.status || error.status >= 500) && count < 2,
  });
  const breadcrumbs = [
    { label: 'لوحة العمليات', to: '/staff' },
    { label: 'المراكز' },
  ];

  if (query.isLoading)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="جاري التحميل…" />
        <div className="card">
          <SkeletonRows rows={4} />
        </div>
      </>
    );
  if (query.isError)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="المركز غير متاح" />
        <ErrorState
          title="لا يمكن عرض هذا المركز"
          error={query.error}
          onRetry={() => query.refetch()}
        />
      </>
    );

  const center = query.data;
  const platformAdmin = user?.roles?.includes('platform_admin');
  return (
    <>
      <StaffPageHeader
        breadcrumbs={[...breadcrumbs, { label: center.name }]}
        title={center.name}
        description={labelFor(centerTypeLabels, center.type)}
        meta={
          <>
            <span className="meta-item">
              <MapPin aria-hidden="true" />
              {center.city}، {center.governorate}
            </span>
            <CenterStatusBadge status={center.operationalStatus} />
          </>
        }
        actions={
          <>
            <Link
              className={buttonClass({ variant: 'primary' })}
              to={`/staff/requests?centerId=${center.id}`}
            >
              <ClipboardList className="btn-glyph" aria-hidden="true" />
              طلبات المركز
            </Link>
            {platformAdmin && (
              <Link
                className={buttonClass()}
                to={`/staff/centers/${center.id}/ownership`}
              >
                الملكية
              </Link>
            )}
          </>
        }
      />
      {!center.canChangeStatus && (
        <Alert tone="info" icon={Lock} className="gap-bottom">
          يمكنك متابعة حالة هذا المركز وسجلها. تغيير الحالة متاح لمدير منظمتك أو
          لمدير المنصة.
        </Alert>
      )}
      <div className="two-col">
        <CenterStatusCard center={center} canChange={center.canChangeStatus} />
        <CenterStatusHistory history={center.statusHistory} />
      </div>
    </>
  );
}
