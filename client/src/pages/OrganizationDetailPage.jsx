import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronLeft,
  Link2,
  MapPin,
  Pencil,
  Power,
  UsersRound,
} from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { AuditLog } from '../components/AuditLog.jsx';
import {
  Alert,
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { ActiveBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Avatar, Card, StatCard } from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog, FormDialog } from '../components/ui/Dialog.jsx';
import { Field, SearchInput } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { countLabel, formatDate, formatNumber, nouns } from '../lib/format.js';
import { labelFor, membershipRoleLabels } from '../lib/labels.js';

export function OrganizationDetailPage() {
  const { id } = useParams();
  const client = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const query = useQuery({
    queryKey: ['organization', id],
    queryFn: () => api.getOrganization(id).then((result) => result.data),
  });
  const centers = useQuery({
    queryKey: ['organization-centers', id],
    queryFn: () =>
      api
        .listOwnedCenters({ organizationId: id, page: 1, pageSize: 100 })
        .then((result) => result.data),
  });
  // The API returns at most 100 centers per page, so the picker searches
  // server-side instead of listing only the first page.
  const [centerSearch, setCenterSearch] = useState('');
  const deferredCenterSearch = useDeferredValue(centerSearch.trim());
  const unassigned = useQuery({
    queryKey: ['unassigned-centers', deferredCenterSearch],
    queryFn: () =>
      api.listOwnedCenters({
        unassigned: true,
        page: 1,
        pageSize: 100,
        search: deferredCenterSearch || undefined,
      }),
    enabled: dialog === 'assign',
    placeholderData: keepPreviousData,
  });
  const unassignedItems = unassigned.data?.data;
  const unassignedTotal = unassigned.data?.meta?.total;
  const assignHint =
    unassignedItems && unassignedItems.length === 0
      ? deferredCenterSearch
        ? 'لا توجد مراكز غير مسندة مطابقة للبحث.'
        : 'لا توجد مراكز غير مسندة حاليًا.'
      : unassignedTotal > (unassignedItems?.length ?? 0)
        ? `تُعرض ${formatNumber(unassignedItems.length)} من ${countLabel(unassignedTotal, nouns.centers)}. ابحث لتضييق القائمة.`
        : undefined;
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['organization', id] });
  const update = useMutation({
    mutationFn: (name) => api.updateOrganization(id, { name }),
    onSuccess: () => {
      setDialog(null);
      toast.success('تم حفظ اسم المنظمة');
      return refresh();
    },
  });
  const activation = useMutation({
    mutationFn: (active) => api.setOrganizationActive(id, active),
    onSuccess: (_result, active) => {
      setDialog(null);
      toast.success(active ? 'تم تفعيل المنظمة' : 'تم تعطيل المنظمة');
      return refresh();
    },
  });
  const assign = useMutation({
    mutationFn: ({ centerId, reason }) =>
      api.changeCenterOwnership(centerId, { organizationId: id, reason }),
    onSuccess: () => {
      setDialog(null);
      toast.success('تم إسناد المركز إلى المنظمة');
      client.invalidateQueries({ queryKey: ['organization-centers', id] });
      client.invalidateQueries({ queryKey: ['unassigned-centers'] });
      refresh();
    },
  });

  const breadcrumbs = [
    { label: 'إدارة المنصة' },
    { label: 'المنظمات', to: '/staff/organizations' },
  ];

  if (query.isLoading)
    return (
      <>
        <StaffPageHeader breadcrumbs={breadcrumbs} title="جاري التحميل…" />
        <div className="card">
          <SkeletonRows rows={4} />
        </div>
      </>
    );
  if (query.isError)
    return (
      <>
        <StaffPageHeader
          breadcrumbs={breadcrumbs}
          title="المنظمة غير موجودة."
        />
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </>
    );

  const item = query.data;
  const activeMembers = item.memberships.filter(
    (membership) => membership.isActive,
  ).length;
  const ownedCenters = centers.data ?? [];
  const close = (mutation) => () => !mutation.isPending && setDialog(null);

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[...breadcrumbs, { label: item.name }]}
        title={item.name}
        meta={
          <>
            <ActiveBadge
              active={item.isActive}
              activeLabel="نشطة"
              inactiveLabel="غير نشطة"
            />
            {item.createdAt && (
              <span className="meta-item">
                <CalendarDays aria-hidden="true" />
                أُنشئت في {formatDate(item.createdAt)}
              </span>
            )}
          </>
        }
        actions={
          <>
            <Button
              icon={Pencil}
              onClick={() => {
                update.reset();
                setDialog('rename');
              }}
            >
              تعديل الاسم
            </Button>
            <Button
              variant={item.isActive ? 'danger-outline' : 'primary'}
              icon={Power}
              onClick={() => {
                activation.reset();
                setDialog('activation');
              }}
            >
              {item.isActive ? 'تعطيل المنظمة' : 'تفعيل المنظمة'}
            </Button>
          </>
        }
      />

      {!item.isActive && (
        <Alert tone="warning" title="المنظمة معطّلة">
          لا يستطيع أعضاؤها الوصول إلى طلبات مراكزها حتى يُعاد تفعيلها.
        </Alert>
      )}

      <div className="stat-grid">
        <StatCard
          label="المراكز المسندة"
          value={ownedCenters.length}
          icon={MapPin}
          tone="brand"
        />
        <StatCard
          label="العضويات النشطة"
          value={activeMembers}
          icon={UsersRound}
          tone="success"
        />
        <StatCard
          label="كل العضويات"
          value={item.memberships.length}
          icon={UsersRound}
          tone="neutral"
        />
      </div>

      <div className="two-col">
        <Card
          title="المراكز التابعة"
          description="تظهر طلبات هذه المراكز لأعضاء المنظمة."
          actions={
            <Button
              size="sm"
              icon={Link2}
              onClick={() => {
                assign.reset();
                setDialog('assign');
              }}
            >
              إسناد مركز
            </Button>
          }
        >
          {centers.isLoading ? (
            <SkeletonRows rows={3} />
          ) : ownedCenters.length ? (
            <ul className="entity-list">
              {ownedCenters.map((center) => (
                <li className="entity-row is-clickable" key={center.id}>
                  <span className="center-type-icon" aria-hidden="true">
                    <MapPin />
                  </span>
                  <div className="entity-row-main">
                    <Link
                      className="row-link"
                      to={`/staff/centers/${center.id}/ownership`}
                    >
                      {center.name}
                    </Link>
                    <small>{center.city}</small>
                  </div>
                  <ChevronLeft className="row-chevron" aria-hidden="true" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              headingLevel={3}
              icon={MapPin}
              title="لا توجد مراكز مسندة لهذه المنظمة."
              description="أسند مركزًا غير مملوك لتبدأ المنظمة باستقبال طلباته."
            />
          )}
        </Card>

        <Card title="العضويات" description="تُدار العضويات من صفحة كل حساب.">
          {item.memberships.length ? (
            <ul className="entity-list">
              {item.memberships.map((membership) => (
                <li className="entity-row is-clickable" key={membership.id}>
                  <Avatar name={membership.staff.displayName} size="sm" />
                  <div className="entity-row-main">
                    <Link
                      className="row-link"
                      to={`/staff/users/${membership.staff.id}`}
                    >
                      {membership.staff.displayName}
                    </Link>
                    <small>
                      {labelFor(membershipRoleLabels, membership.role)}
                    </small>
                  </div>
                  <ActiveBadge
                    active={membership.isActive}
                    activeLabel="نشطة"
                    inactiveLabel="معطلة"
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              headingLevel={3}
              icon={UsersRound}
              title="لا توجد عضويات."
              description="أضف أعضاء من صفحة حسابات الفريق."
            />
          )}
        </Card>
      </div>

      <AuditLog
        events={item.auditEvents}
        description="الإجراءات الإدارية المتعلقة بهذه المنظمة. السجل غير قابل للتعديل."
      />

      <FormDialog
        open={dialog === 'rename'}
        onClose={close(update)}
        title="تعديل اسم المنظمة"
        submitLabel="حفظ الاسم"
        loading={update.isPending}
        error={update.isError ? update.error.message : undefined}
        onSubmit={(form) => update.mutate(form.get('name'))}
      >
        <Field label="اسم المنظمة" htmlFor="rename-organization" required>
          <input
            id="rename-organization"
            name="name"
            defaultValue={item.name}
            required
            minLength="2"
            maxLength="160"
            autoFocus
          />
        </Field>
      </FormDialog>

      <ConfirmDialog
        open={dialog === 'activation'}
        onClose={close(activation)}
        tone={item.isActive ? 'danger' : 'default'}
        title={
          item.isActive ? `تعطيل «${item.name}»؟` : `تفعيل «${item.name}»؟`
        }
        description={
          item.isActive
            ? 'إجراء حساس يؤثر على كل أعضاء المنظمة.'
            : 'سيستعيد الأعضاء النشطون الوصول إلى طلبات مراكز المنظمة.'
        }
        confirmLabel={item.isActive ? 'تعطيل المنظمة' : 'تفعيل المنظمة'}
        loading={activation.isPending}
        onConfirm={() => activation.mutate(!item.isActive)}
      >
        {item.isActive && (
          <ul className="consequence-list">
            <li>تُنهى فورًا جلسات كل الأعضاء النشطين في المنظمة.</li>
            <li>يفقد الأعضاء الوصول إلى طلبات مراكز المنظمة.</li>
            <li>يُسجّل الإجراء في سجل الإدارة ويمكن التراجع عنه لاحقًا.</li>
          </ul>
        )}
        {activation.isError && (
          <Alert tone="danger" role="alert">
            {activation.error.message}
          </Alert>
        )}
      </ConfirmDialog>

      <FormDialog
        open={dialog === 'assign'}
        onClose={close(assign)}
        title="إسناد مركز إلى المنظمة"
        description={`ستنتقل طلبات المركز إلى نطاق «${item.name}» ويراها أعضاؤها.`}
        submitLabel="إسناد المركز"
        loading={assign.isPending}
        error={assign.isError ? assign.error.message : undefined}
        onSubmit={(form) =>
          assign.mutate({
            centerId: form.get('centerId'),
            reason: form.get('reason'),
          })
        }
      >
        <Field label="ابحث عن مركز" htmlFor="assign-center-search">
          <SearchInput
            id="assign-center-search"
            value={centerSearch}
            onChange={(event) => setCenterSearch(event.target.value)}
            onClear={() => setCenterSearch('')}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            placeholder="اسم المركز أو المدينة"
            autoComplete="off"
            autoFocus
          />
        </Field>
        <Field
          label="مركز غير مسند"
          htmlFor="assign-center"
          required
          hint={assignHint}
        >
          <select
            id="assign-center"
            name="centerId"
            required
            aria-describedby={assignHint ? 'assign-center-hint' : undefined}
          >
            <option value="">
              {unassigned.isLoading ? 'جارٍ التحميل…' : 'اختر مركزًا'}
            </option>
            {unassignedItems?.map((center) => (
              <option key={center.id} value={center.id}>
                {center.name} — {center.city}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="سبب الإسناد"
          htmlFor="assign-reason"
          required
          hint="يُحفظ في سجل ملكية المركز."
        >
          <textarea
            id="assign-reason"
            name="reason"
            required
            maxLength="1000"
            rows={3}
          />
        </Field>
      </FormDialog>
    </>
  );
}
