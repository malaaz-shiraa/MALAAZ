import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  ChevronRight,
  Clock,
  HandHeart,
  Info,
  MapPin,
  Phone,
} from 'lucide-react';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { CenterTypeIcon } from '../components/CenterCard.jsx';
import { OsmDataAttribution } from '../components/DataAttribution.jsx';
import { Alert, ErrorState, Skeleton } from '../components/Feedback.jsx';
import {
  CenterStatusBadge,
  CenterVerificationBadge,
} from '../components/ui/Badge.jsx';
import { buttonClass } from '../components/ui/Button.jsx';
import { DescriptionList } from '../components/ui/DataDisplay.jsx';
import { formatDateTime } from '../lib/format.js';
import { centerTypeLabels, needTypeLabels } from '../lib/labels.js';

function BackLink() {
  return (
    <Link to="/centers" className="back-link">
      <ChevronRight aria-hidden="true" />
      العودة إلى المراكز
    </Link>
  );
}

// The first number of a field that may list several ("02…; 02…").
function dialable(phone) {
  return String(phone)
    .split(/[;,/]/)[0]
    .replace(/[^\d+]/g, '');
}

export function CenterDetailPage() {
  const { id } = useParams();
  const center = useQuery({
    queryKey: ['center', id],
    queryFn: () => api.getCenter(id),
  });
  if (center.isLoading)
    return (
      <section className="section">
        <div
          className="container narrow"
          role="status"
          aria-label="جارٍ التحميل"
        >
          <BackLink />
          <div className="detail-card">
            <div className="detail-hero">
              <Skeleton width={56} height={56} radius={12} />
              <div
                className="detail-hero-copy"
                style={{ display: 'grid', gap: 10 }}
              >
                <Skeleton width="30%" />
                <Skeleton width="70%" height={26} />
                <Skeleton width={90} height={22} radius={999} />
              </div>
            </div>
            <div className="detail-card-body">
              <Skeleton width="100%" height={80} />
            </div>
          </div>
        </div>
      </section>
    );
  if (center.isError)
    return (
      <section className="section">
        <div className="container narrow">
          <BackLink />
          <ErrorState error={center.error} onRetry={() => center.refetch()} />
        </div>
      </section>
    );
  const data = center.data.data;
  const canRequest =
    data.operationalStatus === 'active' &&
    !data.isDemonstration &&
    (data.verificationStatus ?? 'verified') === 'verified';
  return (
    <section className="section">
      <div className="container narrow">
        <BackLink />
        <article className="detail-card">
          <header className="detail-hero">
            <CenterTypeIcon type={data.type} size="lg" />
            <div className="detail-hero-copy">
              <span className="eyebrow">{centerTypeLabels[data.type]}</span>
              <h1>{data.name}</h1>
              <div className="badge-row">
                <CenterStatusBadge status={data.operationalStatus} />
                {data.verificationStatus && (
                  <CenterVerificationBadge status={data.verificationStatus} />
                )}
              </div>
            </div>
          </header>
          <div className="detail-card-body">
            <DescriptionList
              items={[
                {
                  term: 'الموقع',
                  icon: MapPin,
                  value: `${data.location.city}، ${data.location.governorate}`,
                },
                {
                  term: 'الإدارة',
                  icon: Building2,
                  value:
                    data.organization?.name ?? data.managedBy ?? 'غير محدد',
                },
                {
                  term: 'فئات المساعدة المدعومة',
                  icon: HandHeart,
                  value: (data.supportedNeedTypes ?? []).length
                    ? data.supportedNeedTypes
                        .map((need) => needTypeLabels[need] ?? need)
                        .join('، ')
                    : 'غير محددة',
                },
                {
                  term: 'الهاتف',
                  icon: Phone,
                  value: data.phone ? (
                    <a
                      className="text-link"
                      href={`tel:${dialable(data.phone)}`}
                      dir="ltr"
                    >
                      {data.phone}
                    </a>
                  ) : (
                    'غير متاح'
                  ),
                },
                {
                  term: 'آخر تحديث للحالة',
                  icon: Clock,
                  value: formatDateTime(data.statusUpdatedAt),
                },
              ]}
            />
            {data.statusNote && (
              <Alert tone="info" icon={Info} title="ملاحظة حول الحالة">
                {data.statusNote}
              </Alert>
            )}
            {data.source === 'osm' && <OsmDataAttribution />}
          </div>
          <footer className="detail-actions">
            {canRequest && (
              <Link
                className={buttonClass({ variant: 'primary' })}
                to={`/request?center=${encodeURIComponent(data.id)}`}
              >
                <HandHeart className="btn-glyph" aria-hidden="true" />
                اطلب مساعدة من هذا المركز
              </Link>
            )}
            {data.phone && (
              <a className={buttonClass()} href={`tel:${dialable(data.phone)}`}>
                <Phone className="btn-glyph" aria-hidden="true" />
                اتصال
              </a>
            )}
            <Link className={buttonClass({ variant: 'ghost' })} to="/centers">
              عرض على الخريطة
            </Link>
          </footer>
        </article>
      </div>
    </section>
  );
}
