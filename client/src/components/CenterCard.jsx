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

import { centerStatusLabels, centerTypeLabels } from '../lib/labels.js';
import { CenterStatusBadge } from './ui/Badge.jsx';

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

export function CenterCard({ center, compact = false }) {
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
