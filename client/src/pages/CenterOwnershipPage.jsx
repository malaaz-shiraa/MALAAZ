import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Building2, MapPin, Pencil } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';

import { api } from '../api/client.js';
import {
  CenterStatusCard,
  CenterStatusHistory,
} from '../components/CenterStatusPanel.jsx';
import { CenterEditorDialog } from '../components/CenterEditorDialog.jsx';
import { Alert, ErrorState, SkeletonRows } from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { Badge, CenterStatusBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import {
  Card,
  DescriptionList,
  Timeline,
} from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog } from '../components/ui/Dialog.jsx';
import { Field } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { formatDateTime } from '../lib/format.js';
import { centerTypeLabels, labelFor } from '../lib/labels.js';

export function CenterOwnershipPage() {
  const { id } = useParams();
  const client = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const center = useQuery({
    queryKey: ['center-ownership', id],
    queryFn: () => api.getCenterOwnership(id).then((result) => result.data),
  });
  const organizations = useQuery({
    queryKey: ['organizations-for-ownership'],
    queryFn: () =>
      api
        .listOrganizations({ page: 1, pageSize: 100 })
        .then((result) => result.data),
  });
  const change = useMutation({
    mutationFn: (body) => api.changeCenterOwnership(id, body),
    onSuccess: () => {
      setPending(null);
      setFormKey((key) => key + 1);
      toast.success('تم تغيير ملكية المركز');
      client.invalidateQueries({ queryKey: ['center-ownership', id] });
      client.invalidateQueries({ queryKey: ['organization-centers'] });
    },
  });

  const breadcrumbs = [
    { label: 'إدارة المنصة' },
    { label: 'المراكز', to: '/staff/centers' },
  ];

  if (center.isLoading)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="إدارة المركز" />
        <div className="card">
          <SkeletonRows rows={4} label="جاري التحميل…" />
        </div>
      </>
    );
  if (center.isError)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="المركز غير موجود." />
        <ErrorState error={center.error} onRetry={() => center.refetch()} />
      </>
    );

  const item = center.data;
  const currentOwnerId = item.organization?.id ?? '';
  const organizationName = (organizationId) =>
    organizations.data?.find(
      (organization) => organization.id === organizationId,
    )?.name ?? 'بدون منظمة';

  const submit = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    change.reset();
    setPending({
      organizationId: data.get('organizationId') || null,
      reason: data.get('reason'),
    });
  };

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[...breadcrumbs, { label: item.name }]}
        title={item.name}
        description="حالة تشغيل المركز والمنظمة المسؤولة عنه. ترى المنظمة المالكة طلبات المركز وتديرها."
        meta={
          <>
            <span className="meta-item">
              <MapPin aria-hidden="true" />
              {item.governorate} — {item.city}
            </span>
            <CenterStatusBadge status={item.operationalStatus} />
            <Badge tone={item.organization ? 'brand' : 'neutral'} dot>
              {item.organization
                ? `المالك: ${item.organization.name}`
                : 'غير مسند'}
            </Badge>
          </>
        }
      />

      {item.isDemonstration && (
        <Alert tone="warning" className="gap-bottom" title="سجل تجريبي">
          هذا المركز جزء من بيانات العرض وليس نقطة مساعدة حقيقية. لا يظهر للعامة
          ولا تُحال إليه الطلبات، ولا يمكن تعديل بياناته.
        </Alert>
      )}
      <Card
        className="gap-bottom"
        title="بيانات المركز"
        description="ما يراه العامة في دليل المراكز والخريطة."
        actions={
          !item.isDemonstration && (
            <Button icon={Pencil} onClick={() => setEditing(true)}>
              تعديل البيانات
            </Button>
          )
        }
      >
        <DescriptionList
          items={[
            { term: 'النوع', value: labelFor(centerTypeLabels, item.type) },
            {
              term: 'الموقع',
              value: `${item.city}، ${item.governorate}`,
            },
            {
              term: 'الإحداثيات',
              ltr: true,
              value: `${item.latitude}, ${item.longitude}`,
            },
            {
              term: 'الهاتف',
              ltr: Boolean(item.phone),
              value: item.phone
                ? `${item.phone}${item.phonePublic ? '' : ' — غير معروض للعامة'}`
                : 'غير مسجل',
            },
            { term: 'الجهة المشغّلة', value: item.managedBy ?? '—' },
            {
              term: 'المصدر',
              value:
                item.source === 'osm'
                  ? 'OpenStreetMap'
                  : item.source === 'staff'
                    ? 'أضافه فريق المنصة'
                    : item.source,
            },
          ]}
        />
      </Card>
      <CenterEditorDialog
        open={editing}
        onClose={() => setEditing(false)}
        center={item}
      />

      <div className="two-col">
        <CenterStatusCard center={item} canChange />
        <Card
          title="تغيير الملكية"
          description="يُسجّل كل تغيير مع سببه في سجل الملكية."
        >
          <form key={formKey} className="form-stack" onSubmit={submit}>
            <Field label="المنظمة" htmlFor="ownership-organization">
              <select
                id="ownership-organization"
                name="organizationId"
                defaultValue={currentOwnerId}
              >
                <option value="">بدون منظمة</option>
                {organizations.data?.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                    {organization.isActive ? '' : ' (غير نشطة)'}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="سبب التغيير"
              htmlFor="ownership-reason"
              required
              hint="مثال: اتفاقية تشغيل جديدة مع المنظمة."
            >
              <textarea
                id="ownership-reason"
                name="reason"
                required
                maxLength="1000"
                rows={3}
                aria-describedby="ownership-reason-hint"
              />
            </Field>
            {change.isError && !pending && (
              <Alert tone="danger" role="alert">
                تعذر تغيير الملكية. أعد تحميل الصفحة وحاول مجددًا.
              </Alert>
            )}
            <div>
              <Button type="submit" variant="primary">
                مراجعة التغيير
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <div className="two-col gap-top">
        <CenterStatusHistory history={item.statusHistory} />
        <Card title="سجل الملكية">
          <Timeline
            empty="لا توجد تغييرات ملكية مسجلة."
            items={item.history.map((entry) => ({
              id: entry.id,
              tone: 'info',
              title: (
                <span className="arrow-flow">
                  <span>{entry.previousOrganization?.name ?? 'غير مسند'}</span>
                  <ArrowLeft aria-label="إلى" />
                  <span>{entry.newOrganization?.name ?? 'غير مسند'}</span>
                </span>
              ),
              body: entry.reason,
              meta: (
                <time dateTime={entry.createdAt}>
                  {formatDateTime(entry.createdAt)}
                </time>
              ),
            }))}
          />
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(pending)}
        onClose={() => !change.isPending && setPending(null)}
        tone={pending && !pending.organizationId ? 'danger' : 'default'}
        title="تأكيد تغيير الملكية"
        description={item.name}
        confirmLabel="حفظ الملكية"
        loading={change.isPending}
        onConfirm={() => change.mutate(pending)}
      >
        {pending && (
          <div className="form-stack">
            <div className="ownership-flow">
              <div className="ownership-node">
                <span>المالك الحالي</span>
                <strong>{item.organization?.name ?? 'غير مسند'}</strong>
              </div>
              <ArrowLeft aria-label="إلى" />
              <div className="ownership-node">
                <span>المالك الجديد</span>
                <strong>
                  <Building2
                    aria-hidden="true"
                    style={{
                      display: 'inline',
                      inlineSize: 14,
                      marginInlineEnd: 4,
                    }}
                  />
                  {organizationName(pending.organizationId)}
                </strong>
              </div>
            </div>
            <ul className="consequence-list">
              {pending.organizationId ? (
                <li>ستنتقل رؤية طلبات المركز وإدارتها إلى المنظمة الجديدة.</li>
              ) : (
                <li>
                  لن تتمكن أي منظمة من رؤية طلبات المركز حتى يُسند مجددًا (يبقى
                  متاحًا لمديري المنصة).
                </li>
              )}
              {item.organization && (
                <li>
                  يفقد أعضاء «{item.organization.name}» الوصول إلى طلبات هذا
                  المركز.
                </li>
              )}
              <li>السبب: {pending.reason}</li>
            </ul>
            {change.isError && (
              <Alert tone="danger" role="alert">
                تعذر تغيير الملكية. أعد تحميل الصفحة وحاول مجددًا.
              </Alert>
            )}
          </div>
        )}
      </ConfirmDialog>
    </>
  );
}
