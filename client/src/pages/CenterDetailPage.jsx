import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { statusLabels, typeLabels } from '../components/CenterCard.jsx';
import { ErrorState, LoadingState } from '../components/Feedback.jsx';

export function CenterDetailPage() {
  const { id } = useParams();
  const center = useQuery({
    queryKey: ['center', id],
    queryFn: () => api.getCenter(id),
  });
  if (center.isLoading)
    return (
      <section className="section">
        <div className="container">
          <LoadingState />
        </div>
      </section>
    );
  if (center.isError)
    return (
      <section className="section">
        <div className="container narrow">
          <ErrorState error={center.error} />
          <Link to="/centers" className="text-link">
            العودة إلى المراكز
          </Link>
        </div>
      </section>
    );
  const data = center.data.data;
  return (
    <section className="section">
      <div className="container narrow">
        <Link to="/centers" className="back-link">
          → العودة إلى المراكز
        </Link>
        <article className="detail-card">
          <span className="eyebrow">{typeLabels[data.type]}</span>
          <h1>{data.name}</h1>
          <span className={`status-badge ${data.operationalStatus}`}>
            {statusLabels[data.operationalStatus]}
          </span>
          <dl className="details-list">
            <div>
              <dt>الموقع</dt>
              <dd>
                {data.location.city}، {data.location.governorate}
              </dd>
            </div>
            <div>
              <dt>الإدارة</dt>
              <dd>{data.managedBy ?? 'غير محدد'}</dd>
            </div>
            <div>
              <dt>الهاتف</dt>
              <dd dir="ltr">{data.phone ?? 'غير متاح'}</dd>
            </div>
            <div>
              <dt>آخر تحديث للحالة</dt>
              <dd>{new Date(data.statusUpdatedAt).toLocaleString('ar-EG')}</dd>
            </div>
          </dl>
          {data.statusNote && <div className="alert">{data.statusNote}</div>}
        </article>
      </div>
    </section>
  );
}
