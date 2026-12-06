import {
  ChevronLeft,
  Droplet,
  HandHeart,
  Hospital,
  MapPin,
  Phone,
  Stethoscope,
} from 'lucide-react';
import { Link } from 'react-router';

import {
  centerStatusLabels,
  centerTypeLabels,
  needTypeLabels,
} from '../lib/labels.js';
import { formatDistance } from '../utils/geo.js';
import { Badge, CenterStatusBadge } from './ui/Badge.jsx';

export const centerTypeIcons = {
  aid_center: HandHeart,
  hospital: Hospital,
  clinic: Stethoscope,
  water_point: Droplet,
};

export function CenterTypeIcon({ type, size }) {
  const Icon = centerTypeIcons[type] ?? MapPin;
  return (
    <span
      className={`center-type-icon ${type} ${size ?? ''}`}
      aria-hidden="true"
    >
      <Icon />
    </span>
  );
}

export function CenterCard({ center, compact = false, distance = null }) {
  const supported = center.supportedNeedTypes ?? [];
  return (
    <article className={`center-card ${compact ? 'compact' : ''}`}>
      <div className="center-card-head">
        <CenterTypeIcon type={center.type} />
        <div className="center-card-title">
          <span className="eyebrow">{centerTypeLabels[center.type]}</span>
          <h2>{center.name}</h2>
        </div>
      </div>
      <div className="center-card-meta">
        <span>
          <MapPin aria-hidden="true" />
          {center.location.city}، {center.location.governorate}
          {distance !== null && Number.isFinite(distance)
            ? ` · ${formatDistance(distance)}`
            : ''}
        </span>
        {center.phone && (
          <span>
            <Phone aria-hidden="true" />
            <a href={`tel:${center.phone}`} dir="ltr">
              {center.phone}
            </a>
          </span>
        )}
      </div>
      {supported.length > 0 && !compact && (
        <div className="badge-row">
          {supported.map((need) => (
            <Badge key={need} tone="neutral">
              {needTypeLabels[need] ?? need}
            </Badge>
          ))}
        </div>
      )}
      <div className="center-card-foot">
        <CenterStatusBadge status={center.operationalStatus} />
        <Link className="text-link" to={`/centers/${center.id}`}>
          عرض التفاصيل
          <ChevronLeft aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

// Backwards-compatible exports used by the map and other modules.
export { centerStatusLabels as statusLabels, centerTypeLabels as typeLabels };
