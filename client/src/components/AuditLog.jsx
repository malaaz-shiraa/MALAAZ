import { formatDateTime } from '../lib/format.js';
import { auditActionLabels, labelFor } from '../lib/labels.js';
import { Card, Timeline } from './ui/DataDisplay.jsx';

const actionTones = {
  organization_created: 'brand',
  staff_created: 'brand',
  membership_created: 'brand',
  organization_activation_changed: 'warning',
  staff_activation_changed: 'warning',
  membership_deactivated: 'danger',
  sessions_revoked: 'danger',
  staff_password_reset: 'warning',
  center_ownership_changed: 'info',
};

export function AuditLog({
  events = [],
  title = 'سجل الإدارة',
  description = 'سجل غير قابل للتعديل لكل الإجراءات الإدارية.',
  empty = 'لا توجد إجراءات مسجلة.',
  describe,
}) {
  return (
    <Card title={title} description={description}>
      <Timeline
        empty={empty}
        items={events.map((event) => ({
          id: event.id,
          tone: actionTones[event.action] ?? 'neutral',
          title: labelFor(auditActionLabels, event.action),
          body: describe?.(event) ?? undefined,
          meta: (
            <>
              <span>{event.actor?.displayName ?? 'النظام'}</span>
              <time dateTime={event.createdAt}>
                {formatDateTime(event.createdAt)}
              </time>
            </>
          ),
        }))}
      />
    </Card>
  );
}
