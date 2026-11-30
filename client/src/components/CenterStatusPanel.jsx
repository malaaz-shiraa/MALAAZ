import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Power } from 'lucide-react';
import { useState } from 'react';

import { api } from '../api/client.js';
import { formatDateTime, formatNumber } from '../lib/format.js';
import {
  actorTypeLabels,
  centerStatusLabels,
  labelFor,
} from '../lib/labels.js';
import { Alert } from './Feedback.jsx';
import { CenterStatusBadge } from './ui/Badge.jsx';
import { Button } from './ui/Button.jsx';
import { Card, DescriptionList, Timeline } from './ui/DataDisplay.jsx';
import { FormDialog } from './ui/Dialog.jsx';
import { Field } from './ui/Field.jsx';
import { useToast } from './ui/Toast.jsx';

const statusOrder = [
  'active',
  'temporarily_closed',
  'damaged',
  'permanently_unavailable',
];
const statusTimelineTones = {
  active: 'success',
  temporarily_closed: 'warning',
  damaged: 'danger',
  permanently_unavailable: 'neutral',
};

// Counts come from the real request list (meta.total), never estimates.
function useOpenRequestCount(centerId, enabled) {
  return useQuery({
    queryKey: ['center-open-requests', centerId],
    enabled,
    queryFn: async () => {
      const [fresh, review] = await Promise.all(
        ['new', 'in_review'].map((status) =>
          api.listStaffRequests({ centerId, status, page: 1, pageSize: 1 }),
        ),
      );
      return (fresh.meta?.total ?? 0) + (review.meta?.total ?? 0);
    },
  });
}

export function CenterStatusCard({ center, canChange = true }) {
  const client = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const terminal = center.operationalStatus === 'permanently_unavailable';
  const openRequests = useOpenRequestCount(center.id, open);
  const change = useMutation({
    mutationFn: (body) => api.changeCenterStatus(center.id, body),
    onSuccess: (_result, body) => {
      setOpen(false);
      toast.success(
        'تم تحديث حالة المركز',
        labelFor(centerStatusLabels, body.status),
      );
      client.invalidateQueries({ queryKey: ['center-ownership', center.id] });
      client.invalidateQueries({ queryKey: ['center-status', center.id] });
      client.invalidateQueries({ queryKey: ['dashboard-centers'] });
      client.invalidateQueries({ queryKey: ['dashboard-summary'] });
      client.invalidateQueries({ queryKey: ['admin-centers'] });
      client.invalidateQueries({ queryKey: ['active-aid-centers'] });
    },
  });
  const options = statusOrder.filter(
    (status) => status !== center.operationalStatus,
  );
  const closing = target && target !== 'active';

  return (
    <Card
      title="حالة التشغيل"
      description="المراكز غير النشطة لا تستقبل طلبات جديدة وتظهر رمادية على خريطة المواطنين."
      actions={
        canChange &&
        !terminal && (
          <Button
            size="sm"
            icon={Power}
            onClick={() => {
              change.reset();
              setTarget(options[0]);
              setOpen(true);
            }}
          >
            تغيير الحالة
          </Button>
        )
      }
    >
      <DescriptionList
        items={[
          {
            term: 'الحالة الحالية',
            value: <CenterStatusBadge status={center.operationalStatus} />,
          },
          {
            term: 'آخر تحديث',
            value: formatDateTime(center.statusUpdatedAt),
          },
          center.statusNote && {
            term: 'ملاحظة الحالة',
            value: center.statusNote,
            full: true,
          },
        ]}
      />
      {terminal && (
        <Alert tone="info">
          هذا المركز غير متاح نهائيًا. لا يمكن إعادة تشغيله من هنا.
        </Alert>
      )}

      <FormDialog
        open={open}
        onClose={() => !change.isPending && setOpen(false)}
        title="تغيير حالة التشغيل"
        description={center.name}
        tone={closing ? 'danger' : 'default'}
        submitLabel="حفظ الحالة"
        loading={change.isPending}
        error={
          change.isError
            ? change.error?.code === 'CONCURRENT_CENTER_STATUS_CHANGE'
              ? 'تغيّرت حالة المركز من مكان آخر للتو. أعد تحميل الصفحة ثم حاول مجددًا.'
              : change.error?.code === 'CENTER_STATUS_FORBIDDEN'
                ? 'لا تملك صلاحية تغيير حالة هذا المركز.'
                : 'تعذر تحديث الحالة. حاول مرة أخرى.'
            : undefined
        }
        onSubmit={(form) =>
          change.mutate({
            status: form.get('status'),
            reason: form.get('reason')?.trim(),
            // The status the user saw; the server rejects stale decisions.
            expectedStatus: center.operationalStatus,
          })
        }
      >
        <Field label="الحالة الجديدة" htmlFor="center-status" required>
          <select
            id="center-status"
            name="status"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            required
          >
            {options.map((status) => (
              <option key={status} value={status}>
                {centerStatusLabels[status]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="سبب التغيير"
          htmlFor="center-status-reason"
          required
          hint="مطلوب لكل تغيير. يظهر للمواطنين كملاحظة على حالة المركز، ويُحفظ في سجل لا يمكن تعديله؛ لا تكتب بيانات شخصية."
        >
          <textarea
            id="center-status-reason"
            name="reason"
            rows={3}
            maxLength="1000"
            required
            aria-describedby="center-status-reason-hint"
          />
        </Field>
        <ul className="consequence-list">
          {closing ? (
            <>
              <li>لن يقبل المركز أي طلب جديد، ويظهر رماديًا للمواطنين.</li>
              <li>
                {openRequests.isLoading
                  ? 'جارٍ حساب الطلبات المفتوحة…'
                  : openRequests.isError
                    ? 'تعذر حساب الطلبات المفتوحة.'
                    : `الطلبات المفتوحة (جديد أو قيد المراجعة): ${formatNumber(openRequests.data)}. تبقى مسندة للمركز ويظهر عليها تنبيه حتى يقرر الفريق بشأنها.`}
              </li>
              {target === 'permanently_unavailable' && (
                <li>
                  «غير متاح» حالة نهائية: لا يمكن إعادة تشغيل المركز بعدها.
                </li>
              )}
            </>
          ) : (
            <li>سيعود المركز لاستقبال الطلبات الجديدة فورًا.</li>
          )}
        </ul>
      </FormDialog>
    </Card>
  );
}

export function CenterStatusHistory({ history = [] }) {
  return (
    <Card title="سجل حالة التشغيل">
      <Timeline
        empty="لم تتغير حالة هذا المركز منذ استيراده."
        items={history.map((entry) => ({
          id: entry.id,
          tone: statusTimelineTones[entry.toStatus] ?? 'neutral',
          title: (
            <span className="arrow-flow">
              <span>
                {entry.fromStatus
                  ? labelFor(centerStatusLabels, entry.fromStatus)
                  : 'بداية السجل'}
              </span>
              <ArrowLeft aria-label="إلى" />
              <span>{labelFor(centerStatusLabels, entry.toStatus)}</span>
            </span>
          ),
          body: entry.note,
          meta: (
            <>
              <span>
                {entry.changedBy?.displayName ??
                  labelFor(actorTypeLabels, entry.actorType)}
              </span>
              <time dateTime={entry.createdAt}>
                {formatDateTime(entry.createdAt)}
              </time>
            </>
          ),
        }))}
      />
    </Card>
  );
}
