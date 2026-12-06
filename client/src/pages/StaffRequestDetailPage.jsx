import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Building2,
  CalendarClock,
  CircleCheck,
  Eye,
  EyeOff,
  Gauge,
  MapPin,
  PackageCheck,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { api } from '../api/client.js';
import { assessmentSourceOf, reasonIndicators } from '../lib/ai.js';
import {
  Alert,
  EmptyState,
  ErrorState,
  Skeleton,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { LocationCombobox } from '../components/LocationCombobox.jsx';
import { TRIAGE_LABEL } from '../components/TriageNotice.jsx';
import {
  Badge,
  PriorityBadge,
  RequestStatusBadge,
} from '../components/ui/Badge.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import {
  Card,
  DescriptionList,
  Tabs,
  Timeline,
} from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog, FormDialog } from '../components/ui/Dialog.jsx';
import { Field } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import {
  formatDateTime,
  formatEgp,
  formatPeople,
  shortId,
} from '../lib/format.js';
import {
  actorTypeLabels,
  aiAssessmentKindLabels,
  centerStatusLabels,
  labelFor,
  needTypeLabels,
  prioritySourceLabels,
  requestStatusLabels,
  requestStatusTones,
} from '../lib/labels.js';

const reasonDialogs = {
  reject: {
    title: 'رفض الطلب',
    description: 'سيُغلق الطلب بحالة «مرفوض» ويرى المواطن أن طلبه لم يُقبل.',
    submit: 'رفض الطلب',
    tone: 'danger',
    success: 'تم رفض الطلب',
  },
  cancel: {
    title: 'إلغاء الطلب',
    description:
      'سيُغلق الطلب بحالة «ملغى». استخدم هذا الإجراء للطلبات المكررة أو غير الصالحة.',
    submit: 'إلغاء الطلب',
    tone: 'danger',
    success: 'تم إلغاء الطلب',
  },
  reopen: {
    title: 'إعادة فتح الطلب',
    description: 'سيعود الطلب إلى قائمة المتابعة النشطة.',
    submit: 'إعادة الفتح',
    tone: 'default',
    success: 'تمت إعادة فتح الطلب',
  },
};

function ReasonField({
  hint = 'يُحفظ السبب في سجل الطلب ويظهر للفريق.',
  autoFocus = true,
}) {
  return (
    <Field label="السبب" htmlFor="action-reason" required hint={hint}>
      <textarea
        id="action-reason"
        name="reason"
        required
        maxLength={1000}
        rows={4}
        aria-describedby="action-reason-hint"
        autoFocus={autoFocus}
      />
    </Field>
  );
}

function DetailSkeleton() {
  return (
    <div className="detail-layout" role="status" aria-label="جاري التحميل…">
      <div className="detail-main">
        <div className="card" style={{ padding: 20, display: 'grid', gap: 12 }}>
          <Skeleton width="30%" />
          <Skeleton width="100%" height={90} />
        </div>
        <div className="card" style={{ padding: 20, display: 'grid', gap: 12 }}>
          <Skeleton width="40%" />
          <Skeleton width="100%" height={60} />
        </div>
      </div>
      <div className="card" style={{ padding: 20, display: 'grid', gap: 12 }}>
        <Skeleton width="50%" />
        <Skeleton width="100%" height={38} />
        <Skeleton width="100%" height={38} />
      </div>
    </div>
  );
}

export function StaffRequestDetailPage() {
  const { id } = useParams();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const [revealed, setRevealed] = useState(true);
  const [reassignmentLocationId, setReassignmentLocationId] = useState('');
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const query = useQuery({
    queryKey: ['staff-request', id],
    queryFn: () => api.getStaffRequest(id).then((result) => result.data),
  });
  const eligibleCenters = useQuery({
    queryKey: ['eligible-centers', id],
    queryFn: () =>
      api.listEligibleRequestCenters(id).then((result) => result.data),
    enabled: dialog === 'reassign',
  });
  const organizations = useQuery({
    queryKey: ['organizations-for-request'],
    queryFn: () =>
      api.listOrganizations({ page: 1, pageSize: 100 }).then((r) => r.data),
    enabled: dialog === 'assign-organization',
  });
  const mutation = useMutation({
    mutationFn: ({ operation }) => operation(),
    onSuccess: async (_result, { successMessage, redirect }) => {
      setDialog(null);
      toast.success(successMessage ?? 'تم حفظ التغيير بنجاح.');
      await cache.invalidateQueries({ queryKey: ['staff-requests'] });
      if (redirect) navigate(redirect, { replace: true });
      else await cache.invalidateQueries({ queryKey: ['staff-request', id] });
    },
  });

  const breadcrumbs = [
    { label: 'لوحة العمليات', to: '/staff' },
    { label: 'طلبات المساعدة', to: '/staff/requests' },
    { label: `#${shortId(id)}` },
  ];

  if (query.isLoading)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="تفاصيل الطلب" />
        <DetailSkeleton />
      </>
    );
  if (query.isError)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="تعذر عرض الطلب" />
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
        <Link
          className={buttonClass()}
          to="/staff/requests"
          style={{ justifySelf: 'start' }}
        >
          العودة إلى القائمة
        </Link>
      </>
    );

  const item = query.data;
  const assignableLocations = eligibleCenters.data ?? [];
  const can = (value) => item.capabilities.includes(value);
  const open = ['new', 'in_review'].includes(item.status);
  const closed = ['delivered', 'rejected', 'cancelled'].includes(item.status);
  const run = (operation, successMessage) =>
    mutation.mutate({ operation, successMessage });
  const openDialog = (name) => {
    mutation.reset();
    if (name === 'reassign') setReassignmentLocationId('');
    if (name === 'assign-organization') {
      setSelectedOrgId(
        item.assignedOrganization?.id ?? item.center?.organization?.id ?? '',
      );
    }
    setDialog(name);
  };
  const closeDialog = () => {
    if (!mutation.isPending) setDialog(null);
  };

  // Received without a center (no verified aid center was available):
  // it must be routed to a center before anyone accepts it.
  const pendingTriage = !item.center;
  const available = {
    accept: item.status === 'new' && !pendingTriage && can('accept'),
    deliver: item.status === 'in_review' && can('deliver'),
    reject: open && can('reject'),
    cancel: open && can('cancel'),
    reopen: closed && can('reopen'),
    reassign: open && can('reassign'),
    assignOrganization: open && can('assign_organization'),
    priority: can('priority_override'),
    delete: can('delete'),
  };
  const anyAction = Object.values(available).some(Boolean);
  const errorMessage = mutation.isError ? mutation.error.message : undefined;

  const statusItems = item.statusHistory.map((entry) => ({
    id: entry.id,
    tone:
      requestStatusTones[entry.toStatus] === 'neutral'
        ? 'neutral'
        : requestStatusTones[entry.toStatus],
    title: (
      <span className="arrow-flow">
        {entry.fromStatus ? (
          <>
            <span>{labelFor(requestStatusLabels, entry.fromStatus)}</span>
            <ArrowLeft aria-label="إلى" />
          </>
        ) : (
          <span>إنشاء الطلب</span>
        )}
        <RequestStatusBadge status={entry.toStatus} />
      </span>
    ),
    body: entry.reason,
    meta: (
      <>
        <span>
          {entry.staff?.displayName ??
            labelFor(actorTypeLabels, entry.actorType)}
        </span>
        <time dateTime={entry.createdAt}>
          {formatDateTime(entry.createdAt)}
        </time>
      </>
    ),
  }));
  const assignmentItems = item.assignmentHistory.map((entry) => ({
    id: entry.id,
    tone: 'info',
    title: (
      <span className="arrow-flow">
        <span>{entry.previousCenter?.name ?? '—'}</span>
        <ArrowLeft aria-label="إلى" />
        <span>{entry.newCenter.name}</span>
      </span>
    ),
    body:
      entry.amountSpent !== null && entry.amountSpent !== undefined
        ? [entry.reason, `المبلغ المصروف: ${formatEgp(entry.amountSpent)}`]
            .filter(Boolean)
            .join(' · ')
        : entry.reason,
    meta: (
      <>
        {entry.staff?.displayName && <span>{entry.staff.displayName}</span>}
        <time dateTime={entry.createdAt}>
          {formatDateTime(entry.createdAt)}
        </time>
      </>
    ),
  }));
  const organizationAssignmentItems = (
    item.organizationAssignmentHistory ?? []
  ).map((entry) => ({
    id: entry.id,
    tone: 'info',
    title: (
      <span className="arrow-flow">
        <span>{entry.previousOrganization?.name ?? 'بانتظار منظمة'}</span>
        <ArrowLeft aria-label="إلى" />
        <span>{entry.newOrganization?.name ?? 'بانتظار منظمة'}</span>
      </span>
    ),
    body: entry.reason,
    meta: (
      <>
        <span>
          {entry.staff?.displayName ??
            labelFor(actorTypeLabels, entry.actorType)}
        </span>
        <time dateTime={entry.createdAt}>
          {formatDateTime(entry.createdAt)}
        </time>
      </>
    ),
  }));
  const priorityItems = item.priorityOverrides.map((entry) => ({
    id: entry.id,
    tone: 'warning',
    title: (
      <span className="arrow-flow">
        <span className="tabular">{entry.previousScore ?? '—'}</span>
        <ArrowLeft aria-label="إلى" />
        <span className="tabular">{entry.newScore}</span>
      </span>
    ),
    body: entry.reason,
    meta: (
      <>
        {entry.staff?.displayName && <span>{entry.staff.displayName}</span>}
        <time dateTime={entry.createdAt}>
          {formatDateTime(entry.createdAt)}
        </time>
      </>
    ),
  }));

  // AI provenance: every stored assessment, oldest first, with its provider,
  // version and mode, so staff can see where each suggestion came from.
  const assessmentItems = (item.aiAssessments ?? []).map((entry) => ({
    id: entry.id,
    tone: 'info',
    title: labelFor(aiAssessmentKindLabels, entry.kind, entry.kind),
    body:
      entry.kind === 'classification'
        ? `${labelFor(needTypeLabels, entry.needType, 'غير مصنّف')} · ${
            entry.peopleCount ? formatPeople(entry.peopleCount) : 'عدد غير محدد'
          }`
        : `الدرجة ${entry.priorityScore ?? '—'}${
            entry.priorityReason ? ` · ${entry.priorityReason}` : ''
          }`,
    meta: (
      <>
        <span>
          {assessmentSourceOf(entry)?.label}
          {entry.providerVersion ? ` · الإصدار ${entry.providerVersion}` : ''}
        </span>
        <time dateTime={entry.createdAt}>
          {formatDateTime(entry.createdAt)}
        </time>
      </>
    ),
  }));

  // Where the current suggestions come from (latest assessment): local
  // simulated model, the AI service's model or its keyword fallback, or data
  // imported from the original dataset. Never hidden, never upgraded.
  const latestAssessment = (item.aiAssessments ?? []).at(-1);
  const assessmentSource = assessmentSourceOf(latestAssessment);
  // Advisory indicators read from the canonical priority reason.
  const indicators = reasonIndicators(item.priorityReason);
  const indicatorChips = [
    indicators.isUrgent && { tone: 'danger', label: 'حالة عاجلة' },
    indicators.isVulnerable && { tone: 'warning', label: 'فئة أولى بالرعاية' },
    !indicators.isRequest && {
      tone: 'neutral',
      label: 'رسالة ليست طلب مساعدة',
    },
  ].filter(Boolean);

  const reasonConfig = reasonDialogs[dialog];
  const reasonMethods = {
    reject: api.rejectRequest,
    cancel: api.cancelRequest,
    reopen: api.reopenRequest,
  };

  return (
    <>
      <StaffPageHeader
        breadcrumbs={breadcrumbs}
        title={`طلب #${shortId(item.id)}`}
        meta={
          <>
            <RequestStatusBadge status={item.status} />
            <PriorityBadge score={item.priority?.score} />
            <span className="meta-item">
              <CalendarClock aria-hidden="true" />
              {formatDateTime(item.createdAt)}
            </span>
          </>
        }
      />

      {pendingTriage && open && (
        <Alert
          tone="info"
          role="status"
          className="gap-bottom"
          title={TRIAGE_LABEL}
        >
          وصل هذا الطلب دون مركز لأنه لم يكن هناك مركز مساعدة مُتحقق منه متاحًا.
          أسنده إلى مركز مساعدة حقيقي («إعادة إسناد») قبل قبوله، أو ارفضه مع ذكر
          السبب. يرى المواطن حالة «قيد الفرز» في صفحة المتابعة.
        </Alert>
      )}
      {item.center?.isDemonstration && (
        <Alert
          tone="warning"
          className="gap-bottom"
          title="مركز تجريبي للعرض فقط"
        >
          هذا الطلب مسند إلى سجل تجريبي ليس نقطة مساعدة حقيقية. أعد إسناده إلى
          مركز حقيقي أو أغلقه مع ذكر السبب.
        </Alert>
      )}
      {item.center &&
        item.center.operationalStatus !== 'active' &&
        ['new', 'in_review'].includes(item.status) && (
          <Alert
            tone="warning"
            role="alert"
            className="gap-bottom"
            title={`المركز المسند ${labelFor(centerStatusLabels, item.center.operationalStatus)}`}
          >
            لن يُنقل هذا الطلب تلقائيًا. قرّر صراحةً: متابعة التنفيذ إن أمكن، أو
            إعادة إسناده إلى مركز نشط، أو رفضه أو إلغاؤه مع ذكر السبب.
          </Alert>
        )}
      <div className="detail-layout">
        <div className="detail-main detail-area-text">
          <Card
            className="detail-card-text"
            title="نص الطلب"
            actions={
              <Button
                size="sm"
                variant="ghost"
                icon={revealed ? EyeOff : Eye}
                onClick={() => setRevealed((current) => !current)}
                aria-pressed={!revealed}
              >
                {revealed ? 'إخفاء' : 'إظهار'}
              </Button>
            }
          >
            <div style={{ display: 'grid', gap: 10 }}>
              <span className="sensitive-label">
                <ShieldAlert aria-hidden="true" />
                معلومات حساسة — لا تنسخها خارج المنصة
              </span>
              {revealed ? (
                <p className="sensitive-text">{item.requestText}</p>
              ) : (
                <p className="sensitive-text text-subtle">النص مخفي.</p>
              )}
            </div>
          </Card>
        </div>
        <aside className="detail-side">
          <Card className="detail-card-actions" title="إجراءات الطلب">
            {anyAction ? (
              <div className="action-list">
                {available.accept && (
                  <Button
                    variant="primary"
                    icon={CircleCheck}
                    onClick={() => openDialog('accept')}
                  >
                    قبول ومراجعة
                  </Button>
                )}
                {available.deliver && (
                  <Button
                    variant="primary"
                    icon={PackageCheck}
                    onClick={() => openDialog('deliver')}
                  >
                    تأكيد التسليم
                  </Button>
                )}
                {available.reopen && (
                  <Button icon={RotateCcw} onClick={() => openDialog('reopen')}>
                    إعادة الفتح
                  </Button>
                )}
                {available.reassign && (
                  <Button
                    icon={ArrowLeftRight}
                    onClick={() => openDialog('reassign')}
                  >
                    إعادة الإسناد لمركز آخر
                  </Button>
                )}
                {available.assignOrganization && (
                  <Button
                    icon={Building2}
                    onClick={() => openDialog('assign-organization')}
                  >
                    إسناد الطلب لمنظمة
                  </Button>
                )}
                {available.priority && (
                  <Button icon={Gauge} onClick={() => openDialog('priority')}>
                    تعديل الأولوية
                  </Button>
                )}
                {(available.reject || available.cancel) && (
                  <span className="action-list-divider" aria-hidden="true" />
                )}
                {available.reject && (
                  <Button
                    variant="danger-outline"
                    icon={XCircle}
                    onClick={() => openDialog('reject')}
                  >
                    رفض الطلب
                  </Button>
                )}
                {available.cancel && (
                  <Button
                    variant="danger-outline"
                    icon={Ban}
                    onClick={() => openDialog('cancel')}
                  >
                    إلغاء الطلب
                  </Button>
                )}
                {available.delete && (
                  <Button
                    variant="danger-outline"
                    icon={Trash2}
                    onClick={() => openDialog('delete')}
                  >
                    حذف الطلب نهائيًا
                  </Button>
                )}
              </div>
            ) : (
              <EmptyState
                compact
                headingLevel={3}
                title="لا توجد إجراءات متاحة"
                description="لا يملك دورك إجراءات على الطلب في حالته الحالية."
              />
            )}
          </Card>
          <Card className="detail-card-center" title="المركز المسؤول">
            <DescriptionList
              columns={1}
              items={[
                {
                  term: 'المركز',
                  icon: Building2,
                  value: item.center ? (
                    <Link to={`/staff/centers/${item.center.id}`}>
                      {item.center.name}
                    </Link>
                  ) : (
                    TRIAGE_LABEL
                  ),
                },
                item.center && {
                  term: 'الموقع',
                  icon: MapPin,
                  value: `${item.center.city}، ${item.center.governorate}`,
                },
                {
                  term: 'المنظمة المسؤولة',
                  value: item.responsibleOrganization ? (
                    item.responsibleOrganization.name
                  ) : (
                    <Badge tone="neutral">بانتظار إسناد منظمة</Badge>
                  ),
                },
                { term: 'آخر تحديث', value: formatDateTime(item.updatedAt) },
                {
                  term: 'المعرّف الكامل',
                  value: <span className="id-chip">{item.id}</span>,
                },
              ]}
            />
          </Card>
        </aside>
        <div className="detail-main detail-area-rest">
          <Card
            className="detail-card-assessment"
            title="التقييم"
            actions={
              assessmentSource && (
                <Badge tone={assessmentSource.tone}>
                  {assessmentSource.label}
                </Badge>
              )
            }
            description={
              (item.aiAssessments ?? []).some((a) => a.providerMode === 'mock')
                ? 'توصيات من نموذج محاكاة ثابت (ليس ذكاءً اصطناعيًا حقيقيًا ولم تُقَس دقته بشكل مستقل). القرار للفريق ويمكنه تعديلها.'
                : 'التصنيف والأولوية توصيات آلية؛ القرار للفريق ويمكنه تعديلها.'
            }
          >
            <DescriptionList
              items={[
                {
                  term: 'نوع الاحتياج',
                  icon: PackageCheck,
                  value: labelFor(needTypeLabels, item.needType, 'غير مصنّف'),
                },
                {
                  term: 'عدد الأفراد',
                  icon: Users,
                  value: item.peopleCount
                    ? formatPeople(item.peopleCount)
                    : 'غير محدد',
                },
                {
                  term: 'الأولوية الفعلية',
                  icon: Gauge,
                  value: (
                    <span
                      style={{
                        display: 'inline-flex',
                        gap: 8,
                        alignItems: 'center',
                        flexWrap: 'wrap',
                      }}
                    >
                      <PriorityBadge score={item.priority?.score} />
                      <span className="text-subtle" style={{ fontWeight: 500 }}>
                        {labelFor(
                          prioritySourceLabels,
                          item.priority?.source,
                          '',
                        )}
                      </span>
                    </span>
                  ),
                },
                {
                  term: 'محافظة المصدر',
                  icon: MapPin,
                  value: item.sourceGovernorate ?? 'غير محددة',
                },
                item.amountSpent !== null &&
                  item.amountSpent !== undefined && {
                    term: 'المبلغ المصروف',
                    value: formatEgp(item.amountSpent),
                  },
                item.priorityReason && {
                  term: 'سبب الأولوية',
                  value: item.priorityReason,
                  full: true,
                },
                indicatorChips.length > 0 && {
                  term: 'مؤشرات استرشادية',
                  value: (
                    <span className="indicator-chips">
                      {indicatorChips.map((chip) => (
                        <Badge key={chip.label} tone={chip.tone}>
                          {chip.label}
                        </Badge>
                      ))}
                      <small className="text-subtle">
                        لا تغيّر حالة الطلب تلقائيًا؛ القرار للفريق.
                      </small>
                    </span>
                  ),
                  full: true,
                },
              ]}
            />
          </Card>

          <section className="card detail-card-history" aria-label="سجل الطلب">
            <Tabs
              label="سجل الطلب"
              tabs={[
                {
                  id: 'status',
                  label: 'سجل الحالة',
                  count: statusItems.length,
                  content: (
                    <Timeline items={statusItems} empty="لا توجد أحداث." />
                  ),
                },
                {
                  id: 'assignment',
                  label: 'سجل إسناد المراكز',
                  count: assignmentItems.length,
                  content: (
                    <Timeline items={assignmentItems} empty="لا توجد أحداث." />
                  ),
                },
                {
                  id: 'org-assignment',
                  label: 'سجل إسناد المنظمات',
                  count: organizationAssignmentItems.length,
                  content: (
                    <Timeline
                      items={organizationAssignmentItems}
                      empty="لم يُسند لمنظمة بعد."
                    />
                  ),
                },
                {
                  id: 'priority',
                  label: 'تعديلات الأولوية',
                  count: priorityItems.length,
                  content: (
                    <Timeline items={priorityItems} empty="لا توجد أحداث." />
                  ),
                },
                {
                  id: 'assessments',
                  label: 'تقييمات الذكاء الاصطناعي',
                  count: assessmentItems.length,
                  content: (
                    <Timeline
                      items={assessmentItems}
                      empty="لا توجد تقييمات محفوظة."
                    />
                  ),
                },
              ]}
            />
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={closeDialog}
        tone="danger"
        title="حذف الطلب نهائيًا؟"
        description="سيُلغى كود المتابعة وتُمحى بيانات المواطن والأسباب النصية. تُحفظ فقط سجلات التدقيق والمبالغ اللازمة للنزاهة المالية. لا يمكن التراجع عن هذا الإجراء."
        confirmLabel="حذف نهائي"
        loading={mutation.isPending}
        onConfirm={() =>
          mutation.mutate({
            operation: () => api.deleteRequest(id),
            successMessage: 'تم حذف الطلب وإلغاء كود المتابعة',
            redirect: '/staff/requests',
          })
        }
      >
        {errorMessage && <Alert tone="danger">{errorMessage}</Alert>}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === 'accept'}
        onClose={closeDialog}
        tone="default"
        title="قبول الطلب للمراجعة؟"
        description="ستتغير حالة الطلب إلى «قيد المراجعة» ويظهر ذلك للمواطن عند المتابعة."
        confirmLabel="قبول الطلب"
        loading={mutation.isPending}
        onConfirm={() =>
          run(() => api.changeRequestStatus(id, 'in_review'), 'تم قبول الطلب')
        }
      >
        {errorMessage && (
          <Alert tone="danger" role="alert">
            {errorMessage}
          </Alert>
        )}
      </ConfirmDialog>
      <FormDialog
        open={dialog === 'deliver'}
        onClose={closeDialog}
        title="تأكيد تسليم المساعدة"
        description="سيُسجّل الطلب على أنه «تم التسليم» مع المبلغ الذي صُرف عليه. تأكد من وصول المساعدة فعليًا."
        submitLabel="تأكيد التسليم"
        loading={mutation.isPending}
        error={errorMessage}
        onSubmit={(form) => {
          const amount = Number(String(form.get('amountSpent') ?? '').trim());
          if (!Number.isFinite(amount) || amount <= 0) return;
          run(
            () => api.changeRequestStatus(id, 'delivered', undefined, amount),
            'تم تسجيل التسليم والمصروف',
          );
        }}
      >
        <Field
          label="المبلغ المصروف (بالجنيه)"
          htmlFor="deliver-amount"
          required
          hint="يُسجّل مع التسليم ويظهر مجمّعًا في صفحة الشفافية."
        >
          <input
            id="deliver-amount"
            name="amountSpent"
            type="number"
            min="0.01"
            max="10000000"
            step="0.01"
            inputMode="decimal"
            dir="ltr"
            required
            autoFocus
            aria-describedby="deliver-amount-hint"
          />
        </Field>
      </FormDialog>

      <FormDialog
        open={Boolean(reasonConfig)}
        onClose={closeDialog}
        title={reasonConfig?.title}
        description={reasonConfig?.description}
        submitLabel={reasonConfig?.submit}
        tone={reasonConfig?.tone}
        loading={mutation.isPending}
        error={errorMessage}
        onSubmit={(form) => {
          const value = String(form.get('reason') ?? '').trim();
          if (!value) return;
          const method = reasonMethods[dialog];
          run(() => method(id, value), reasonConfig.success);
        }}
      >
        <ReasonField />
      </FormDialog>

      <FormDialog
        open={dialog === 'reassign'}
        onClose={closeDialog}
        title={pendingTriage ? 'إسناد الطلب إلى مركز' : 'إعادة إسناد الطلب'}
        description={
          pendingTriage
            ? 'الطلب قيد الفرز بلا موقع. اختر وجهة من المواقع التشغيلية المسجلة؛ تظهر الفئة والحالة الأصلية لكل موقع.'
            : `الموقع الحالي: ${item.center.name}. سينتقل الطلب إلى الموقع الجديد وفريقه وفق قواعد الصلاحيات الحالية.`
        }
        submitLabel="إعادة الإسناد"
        loading={mutation.isPending}
        error={
          errorMessage ??
          (eligibleCenters.isError ? eligibleCenters.error.message : undefined)
        }
        onSubmit={(form) => {
          const value = String(form.get('reason') ?? '').trim();
          if (!reassignmentLocationId || !value) return;
          run(
            () => api.reassignRequest(id, reassignmentLocationId, value),
            'تمت إعادة إسناد الطلب',
          );
        }}
      >
        <LocationCombobox
          id="reassign-center"
          label={`الوجهة الجديدة (${assignableLocations.length})`}
          locations={assignableLocations}
          value={reassignmentLocationId}
          loading={eligibleCenters.isLoading}
          error={eligibleCenters.isError ? eligibleCenters.error : null}
          onRetry={() => eligibleCenters.refetch()}
          onChange={setReassignmentLocationId}
          required
        />
        <ReasonField />
      </FormDialog>

      <FormDialog
        open={dialog === 'assign-organization'}
        onClose={closeDialog}
        title="إسناد الطلب لمنظمة"
        description={
          item.center
            ? `سيحتفظ الطلب بالمركز المختار (${item.center.name}) وتُحدَّد المنظمة المسؤولة عن التنفيذ والمتابعة.`
            : 'تحديد المنظمة المسؤولة عن متابعة هذا الطلب.'
        }
        submitLabel="حفظ إسناد المنظمة"
        loading={mutation.isPending}
        error={
          errorMessage ??
          (organizations.isError ? organizations.error.message : undefined)
        }
        onSubmit={(form) => {
          const reason = String(form.get('reason') ?? '').trim();
          if (!reason) return;
          run(
            () =>
              api.assignRequestOrganization(id, selectedOrgId || null, reason),
            'تم تحديث المنظمة المسؤولة عن الطلب',
          );
        }}
      >
        <Field label="المنظمة" htmlFor="request-assign-org">
          <select
            id="request-assign-org"
            value={selectedOrgId}
            onChange={(event) => setSelectedOrgId(event.target.value)}
          >
            <option value="">بانتظار إسناد منظمة</option>
            {(organizations.data ?? []).map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
                {org.isActive ? '' : ' (غير نشطة)'}
              </option>
            ))}
          </select>
        </Field>
        <ReasonField />
      </FormDialog>

      <FormDialog
        open={dialog === 'priority'}
        onClose={closeDialog}
        title="تعديل درجة الأولوية"
        description={`الدرجة الحالية: ${item.priority?.score ?? 'غير متاحة'}. يُسجّل التعديل باسمك ويحل محل التوصية الآلية.`}
        submitLabel="حفظ الأولوية"
        loading={mutation.isPending}
        error={errorMessage}
        onSubmit={(form) => {
          const score = String(form.get('score') ?? '').trim();
          const value = String(form.get('reason') ?? '').trim();
          if (!score || !/^-?\d+$/.test(score) || !value) return;
          run(
            () => api.overrideRequestPriority(id, Number(score), value),
            'تم تعديل الأولوية',
          );
        }}
      >
        <Field
          label="درجة الأولوية الجديدة"
          htmlFor="priority-score"
          required
          hint="عدد صحيح. الدرجات 70 فأكثر تُعرض كأولوية عالية."
        >
          <input
            id="priority-score"
            name="score"
            type="number"
            inputMode="numeric"
            step="1"
            required
            pattern="-?\d+"
            dir="ltr"
            defaultValue={item.priority?.score ?? ''}
            aria-describedby="priority-score-hint"
            autoFocus
          />
        </Field>
        <ReasonField autoFocus={false} />
      </FormDialog>
    </>
  );
}
