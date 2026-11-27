import { Link } from 'react-router';

const typeLabels = {
  aid_center: 'مركز مساعدة',
  hospital: 'مستشفى',
  clinic: 'عيادة',
  water_point: 'نقطة مياه',
};
const statusLabels = {
  active: 'يعمل الآن',
  temporarily_closed: 'مغلق مؤقتًا',
  damaged: 'متضرر',
  permanently_unavailable: 'غير متاح',
};

export function CenterCard({ center, compact = false }) {
  return (
    <article className={`center-card ${compact ? 'compact' : ''}`}>
      <div className="card-heading">
        <span className={`status-dot ${center.operationalStatus}`} />
        <div>
          <span className="eyebrow">{typeLabels[center.type]}</span>
          <h2>{center.name}</h2>
        </div>
      </div>
      <p className="muted">
        {center.location.city}، {center.location.governorate}
      </p>
      <div className="card-meta">
        <span className={`status-badge ${center.operationalStatus}`}>
          {statusLabels[center.operationalStatus]}
        </span>
        {center.phone && <span dir="ltr">{center.phone}</span>}
      </div>
      {!compact && (
        <Link className="text-link" to={`/centers/${center.id}`}>
          عرض تفاصيل المركز ←
        </Link>
      )}
    </article>
  );
}

export { statusLabels, typeLabels };
