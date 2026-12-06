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
import {
  Badge,
  CenterStatusBadge,
  CenterVerificationBadge,
} from '../components/ui/Badge.jsx';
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
import {
  centerTypeLabels,
  centerVerificationLabels,
  labelFor,
  needTypeLabels,
} from '../lib/labels.js';
import { allowedCategoriesForCenterType } from './assignment-locations.js';

export function CenterOwnershipPage() {
  const { id } = useParams();
  const client = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const [formKey, setFormKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState(null);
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
      client.invalidateQueries({ queryKey: ['admin-centers'] });
    },
  });
  const verifyMutation = useMutation({
    mutationFn: (body) => api.changeCenterVerification(id, body),
    onSuccess: () => {
      toast.success('تم تحديث حالة التحقق للمركز');
      client.invalidateQueries({ queryKey: ['center-ownership', id] });
      client.invalidateQueries({ queryKey: ['admin-centers'] });
      client.invalidateQueries({
        queryKey: ['active-assignment-locations'],
      });
    },
  });
  const categoriesMutation = useMutation({
    mutationFn: (body) => api.changeCenterCategories(id, body),
    onSuccess: () => {
      setSelectedCategories(null);
      toast.success('تم تحديث فئات المساعدة المدعومة');
      client.invalidateQueries({ queryKey: ['center-ownership', id] });
      client.invalidateQueries({ queryKey: ['admin-centers'] });
      client.invalidateQueries({
        queryKey: ['active-assignment-locations'],
      });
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
  const activeCategories = selectedCategories ?? item.supportedNeedTypes ?? [];
  const allowedCategories = allowedCategoriesForCenterType(item.type);
  const verifiedAndOperational =
    item.verificationStatus === 'verified' &&
    item.operationalStatus === 'active' &&
    !item.isDemonstration;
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
            {verifiedAndOperational && (
              <Badge tone="success" dot>
                مُتحقق منه ويعمل
              </Badge>
            )}
            <CenterVerificationBadge status={item.verificationStatus} />
            <CenterStatusBadge status={item.operationalStatus} />
            <Badge tone={item.organization ? 'brand' : 'neutral'} dot>
              {item.organization
                ? `المنظمة: ${item.organization.name}`
                : 'بانتظار إسناد منظمة'}
            </Badge>
            <Badge
              tone={item.availableForRecommendations ? 'success' : 'neutral'}
              dot
            >
              {item.availableForRecommendations
                ? 'متاح للتوصيات العامة'
                : 'غير متاح للتوصيات العامة'}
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
            {
              term: 'فئات المساعدة المدعومة',
              value: (item.supportedNeedTypes ?? []).length
                ? item.supportedNeedTypes
                    .map((need) => needTypeLabels[need] ?? need)
                    .join('، ')
                : 'غير محددة',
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

      {!item.isDemonstration && (
        <div className="two-col gap-bottom">
          <Card
            title="التحقق من المركز"
            description="التحقق من هوية المركز وموقعه وقدرته مستقل عن حالة التشغيل أو إسناد المنظمة."
          >
            <form
              key={`verify-${item.verificationStatus}-${item.updatedAt}`}
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                verifyMutation.reset();
                verifyMutation.mutate({
                  verificationStatus: data.get('verificationStatus'),
                  expectedUpdatedAt: item.updatedAt,
                  reason: String(data.get('reason') ?? '').trim(),
                });
              }}
            >
              <Field label="حالة التحقق" htmlFor="verification-status">
                <select
                  id="verification-status"
                  name="verificationStatus"
                  defaultValue={item.verificationStatus}
                >
                  {Object.entries(centerVerificationLabels).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </Field>
              <Field
                label="سبب تحديث التحقق"
                htmlFor="verification-reason"
                required
              >
                <textarea
                  id="verification-reason"
                  name="reason"
                  required
                  maxLength="1000"
                  rows={2}
                />
              </Field>
              {verifyMutation.isError && (
                <Alert tone="danger" role="alert">
                  {verifyMutation.error?.code ===
                  'CENTER_VERIFICATION_UNCHANGED'
                    ? 'المركز يحمل نفس حالة التحقق بالفعل.'
                    : 'تعذر تحديث حالة التحقق. حاول مرة أخرى.'}
                </Alert>
              )}
              <div>
                <Button
                  type="submit"
                  variant="primary"
                  loading={verifyMutation.isPending}
                >
                  حفظ حالة التحقق
                </Button>
              </div>
            </form>
          </Card>

          <Card
            title="فئات المساعدة المدعومة"
            description="تحدد أنواع الاحتياجات التي يظهر هذا المركز لها في التوصيات العامة واستقبال الطلبات."
          >
            <form
              key={`categories-${(item.supportedNeedTypes ?? []).join(',')}`}
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                categoriesMutation.reset();
                categoriesMutation.mutate({
                  supportedNeedTypes: activeCategories,
                  expectedUpdatedAt: item.updatedAt,
                  reason: String(data.get('reason') ?? '').trim(),
                });
              }}
            >
              <div className="badge-row">
                {allowedCategories.map((need) => (
                  <label key={need} className="check-row">
                    <input
                      type="checkbox"
                      checked={activeCategories.includes(need)}
                      onChange={(event) =>
                        setSelectedCategories(
                          event.target.checked
                            ? [...activeCategories, need]
                            : activeCategories.filter((x) => x !== need),
                        )
                      }
                    />
                    <span>{needTypeLabels[need]}</span>
                  </label>
                ))}
              </div>
              <Field
                label="سبب تعديل الفئات"
                htmlFor="categories-reason"
                required
              >
                <textarea
                  id="categories-reason"
                  name="reason"
                  required
                  maxLength="1000"
                  rows={2}
                />
              </Field>
              {categoriesMutation.isError && (
                <Alert tone="danger" role="alert">
                  {categoriesMutation.error?.code ===
                  'CENTER_CATEGORIES_UNCHANGED'
                    ? 'لم تتغير فئات المساعدة المدعومة.'
                    : 'تعذر تحديث فئات المساعدة. حاول مرة أخرى.'}
                </Alert>
              )}
              <div>
                <Button
                  type="submit"
                  variant="primary"
                  loading={categoriesMutation.isPending}
                >
                  حفظ الفئات المدعومة
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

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
