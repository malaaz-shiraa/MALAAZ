import {
  CircleAlert,
  CircleCheck,
  CloudOff,
  Info,
  Inbox,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';

import { Button, Spinner } from './ui/Button.jsx';

const alertIcons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
};

export function Alert({
  tone = 'info',
  title,
  icon,
  role,
  className = '',
  children,
}) {
  const Icon = icon ?? alertIcons[tone];
  return (
    <div className={`alert alert-${tone} ${className}`} role={role}>
      <Icon className="alert-icon" aria-hidden="true" />
      <div className="alert-copy">
        {title && <strong className="alert-title">{title}</strong>}
        {children && <div className="alert-body">{children}</div>}
      </div>
    </div>
  );
}

export function LoadingState({ label = 'جارٍ التحميل...' }) {
  return (
    <div className="loading-state" role="status">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ width, height = 14, radius, className = '' }) {
  return (
    <span
      className={`skeleton ${className}`}
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}

export function SkeletonRows({ rows = 5, label = 'جارٍ التحميل...' }) {
  return (
    <div className="skeleton-rows" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-row" key={index}>
          <Skeleton width="18%" />
          <Skeleton width="32%" />
          <Skeleton width="14%" />
          <Skeleton width="20%" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  error,
  fallback = 'حدث خطأ غير متوقع.',
  title,
  onRetry,
}) {
  return (
    <div className="alert alert-danger" role="alert">
      <CircleAlert className="alert-icon" aria-hidden="true" />
      <div className="alert-copy">
        {title && <strong className="alert-title">{title}</strong>}
        <div className="alert-body">{error?.message ?? fallback}</div>
      </div>
      {onRetry && (
        <Button size="sm" icon={RefreshCw} onClick={onRetry}>
          إعادة المحاولة
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  headingLevel = 2,
  compact = false,
}) {
  const Heading = `h${headingLevel}`;
  return (
    <div className={`empty-state ${compact ? 'compact' : ''}`}>
      <span className="empty-state-icon" aria-hidden="true">
        <Icon />
      </span>
      <Heading>{title}</Heading>
      {description && <p>{description}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

export function CachedDataNotice() {
  return (
    <Alert tone="warning" icon={CloudOff} role="status">
      هذه بيانات محفوظة من آخر اتصال وليست حالة مباشرة. تحقق مجددًا عند عودة
      الشبكة.
    </Alert>
  );
}
