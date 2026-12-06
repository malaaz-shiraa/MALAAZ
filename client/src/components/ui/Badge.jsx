import {
  centerStatusLabels,
  centerStatusTones,
  centerVerificationLabels,
  centerVerificationTones,
  labelFor,
  priorityBand,
  requestStatusLabels,
  requestStatusTones,
} from '../../lib/labels.js';

export function Badge({
  tone = 'neutral',
  dot = false,
  className = '',
  children,
}) {
  return (
    <span className={`badge badge-${tone} ${className}`}>
      {dot && <span className="badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function RequestStatusBadge({ status }) {
  return (
    <Badge tone={requestStatusTones[status] ?? 'neutral'} dot>
      {labelFor(requestStatusLabels, status)}
    </Badge>
  );
}

export function CenterStatusBadge({ status }) {
  return (
    <Badge tone={centerStatusTones[status] ?? 'neutral'} dot>
      {labelFor(centerStatusLabels, status)}
    </Badge>
  );
}

export function CenterVerificationBadge({ status }) {
  return (
    <Badge tone={centerVerificationTones[status] ?? 'neutral'} dot>
      {labelFor(centerVerificationLabels, status)}
    </Badge>
  );
}

export function PriorityBadge({ score }) {
  const band = priorityBand(score);
  if (!band) return <span className="text-subtle">—</span>;
  return (
    <span
      className={`priority priority-${band.key}`}
      title={`أولوية ${band.label}`}
    >
      <span className="priority-bars" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="tabular">{score}</span>
      <span className="priority-label">{band.label}</span>
    </span>
  );
}

export function ActiveBadge({
  active,
  activeLabel = 'نشط',
  inactiveLabel = 'معطّل',
}) {
  return (
    <Badge tone={active ? 'success' : 'neutral'} dot>
      {active ? activeLabel : inactiveLabel}
    </Badge>
  );
}
