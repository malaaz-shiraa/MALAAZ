import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CalendarDays,
  Clock,
  LogOut,
  Plus,
  Power,
  UsersRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { AuditLog } from '../components/AuditLog.jsx';
import {
  Alert,
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { ActiveBadge, Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Avatar, Card } from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog, FormDialog } from '../components/ui/Dialog.jsx';
import { Field } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { formatDate, formatDateTime } from '../lib/format.js';
import {
  labelFor,
  membershipRoleDescriptions,
  membershipRoleLabels,
} from '../lib/labels.js';

const roles = ['ngo_admin', 'ngo_operator', 'ngo_viewer'];

export function StaffUserDetailPage() {
  const { id } = useParams();
  const { user: currentUser } = useAuth();
  const client = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['admin-staff-user', id] });
  const query = useQuery({
    queryKey: ['admin-staff-user', id],
    queryFn: () => api.getStaff(id).then((result) => result.data),
  });
  const organizations = useQuery({
    queryKey: ['organizations-for-membership'],
    queryFn: () =>
      api
        .listOrganizations({ page: 1, pageSize: 100 })
        .then((result) => result.data),
  });
  const done = (message) => () => {
    setDialog(null);
    toast.success(message);
    return refresh();
  };
  const activation = useMutation({
    mutationFn: (active) => api.setStaffActive(id, active),
    onSuccess: (_result, active) =>
      done(active ? 'تم تفعيل الحساب' : 'تم تعطيل الحساب')(),
  });
  const revoke = useMutation({
    mutationFn: () => api.revokeStaffSessions(id),
    onSuccess: done('تم إلغاء جميع الجلسات'),
  });
  const addMembership = useMutation({
    mutationFn: (body) => api.createMembership(id, body),
    onSuccess: done('تمت إضافة العضوية'),
  });
  const updateMembership = useMutation({
    mutationFn: ({ membershipId, body }) =>
      api.updateMembership(id, membershipId, body),
    onSuccess: done('تم تحديث العضوية'),
  });
  const removeMembership = useMutation({
    mutationFn: (membershipId) => api.deactivateMembership(id, membershipId),
    onSuccess: done('تم تعطيل العضوية'),
  });

  const breadcrumbs = [
    { label: 'إدارة المنصة' },
    { label: 'حسابات الفريق', to: '/staff/users' },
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
          title="المستخدم غير موجود."
        />
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </>
    );

  const user = query.data;
  const isSelf = currentUser?.id === user.id;
  const openDialog = (next, mutation) => {
    mutation?.reset();
    setDialog(next);
  };
  const closeWith = (mutation) => () => !mutation.isPending && setDialog(null);
  const errorOf = (mutation) =>
    mutation.isError ? mutation.error.message : undefined;
  const existingOrgIds = new Set(
    user.memberships.map((membership) => membership.organization?.id),
  );
  const availableOrganizations =
    organizations.data?.filter(
      (organization) => !existingOrgIds.has(organization.id),
    ) ?? [];

  const pendingRole = dialog?.type === 'role' ? dialog : null;
  const pendingMembership =
    dialog?.type === 'membership-toggle' ? dialog : null;

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[...breadcrumbs, { label: user.displayName }]}
        title={
          <span className="profile-head">
            <Avatar name={user.displayName} size="lg" />
            <span>
              {user.displayName}
              <small
                className="text-subtle"
                dir="ltr"
                style={{
                  display: 'block',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 500,
                  textAlign: 'end',
                }}
              >
                {user.username}
              </small>
            </span>
          </span>
        }
        meta={
          <>
            <ActiveBadge
              active={user.isActive}
              activeLabel="الحساب نشط"
              inactiveLabel="الحساب معطل"
            />
            <Badge tone={user.isPlatformAdmin ? 'brand' : 'neutral'}>
              {user.isPlatformAdmin ? 'مدير منصة' : 'موظف منظمة'}
            </Badge>
            <span className="meta-item">
              <Clock aria-hidden="true" />
              آخر دخول:{' '}
              {user.lastLoginAt
                ? formatDateTime(user.lastLoginAt)
                : 'لم يسجّل الدخول بعد'}
            </span>
            {user.createdAt && (
              <span className="meta-item">
                <CalendarDays aria-hidden="true" />
                أُنشئ في {formatDate(user.createdAt)}
              </span>
            )}
          </>
        }
      />

      <Card
        title="العضويات"
        description="تحدد العضوية المنظمة التي يصل الحساب إلى طلبات مراكزها، والدور داخلها."
        actions={
          <Button
            size="sm"
            icon={Plus}
            onClick={() => openDialog({ type: 'add' }, addMembership)}
          >
            إضافة عضوية
          </Button>
        }
      >
        {user.memberships.length ? (
          <ul className="entity-list">
            {user.memberships.map((membership) => (
              <li className="entity-row" key={membership.id}>
                <span className="center-type-icon" aria-hidden="true">
                  <Building2 />
                </span>
                <div className="entity-row-main">
                  <Link
                    to={`/staff/organizations/${membership.organization.id}`}
                  >
                    {membership.organization.name}
                  </Link>
                  <small>{membershipRoleDescriptions[membership.role]}</small>
                </div>
                <div className="entity-row-actions">
                  <ActiveBadge
                    active={membership.isActive}
                    activeLabel="نشطة"
                    inactiveLabel="معطلة"
                  />
                  <select
                    className="select"
                    aria-label={`دور ${membership.organization.name}`}
                    value={membership.role}
                    disabled={!membership.isActive}
                    onChange={(event) => {
                      updateMembership.reset();
                      setDialog({
                        type: 'role',
                        membership,
                        role: event.target.value,
                      });
                    }}
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {membershipRoleLabels[role]}
                      </option>
                    ))}
                  </select>
                  {membership.isActive ? (
                    <Button
                      size="sm"
                      variant="danger-outline"
                      onClick={() => {
                        removeMembership.reset();
                        setDialog({
                          type: 'membership-toggle',
                          membership,
                          active: false,
                        });
                      }}
                    >
                      تعطيل العضوية
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => {
                        updateMembership.reset();
                        setDialog({
                          type: 'membership-toggle',
                          membership,
                          active: true,
                        });
                      }}
                    >
                      إعادة التفعيل
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            compact
            headingLevel={3}
            icon={UsersRound}
            title={
              user.isPlatformAdmin
                ? 'لا عضويات — يملك صلاحيات المنصة'
                : 'لا توجد عضويات'
            }
            description={
              user.isPlatformAdmin
                ? 'مدير المنصة يصل إلى كل المنظمات دون عضوية.'
                : 'لن يرى هذا الحساب أي طلبات قبل إضافة عضوية في منظمة.'
            }
          />
        )}
      </Card>

      <Card
        className="danger-zone"
        title="الوصول والأمان"
        description="إجراءات تؤثر مباشرة على قدرة صاحب الحساب على الدخول."
      >
        <div>
          <div className="danger-row">
            <div>
              <strong>إلغاء جميع الجلسات</strong>
              <p>
                يُسجَّل خروج الحساب من كل الأجهزة. يمكنه الدخول مجددًا بكلمة المرور.
              </p>
            </div>
            <Button
              variant="danger-outline"
              icon={LogOut}
              onClick={() => openDialog({ type: 'revoke' }, revoke)}
            >
              إلغاء جميع الجلسات
            </Button>
          </div>
          <div className="danger-row">
            <div>
              <strong>{user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}</strong>
              <p>
                {isSelf
                  ? 'لا يمكنك تعطيل حسابك الحالي.'
                  : user.isActive
                    ? 'يمنع الدخول نهائيًا حتى يُعاد التفعيل، ويُنهي الجلسات الحالية.'
                    : 'يستعيد صاحب الحساب القدرة على تسجيل الدخول.'}
              </p>
            </div>
            <Button
              variant={user.isActive ? 'danger' : 'primary'}
              icon={Power}
              disabled={isSelf && user.isActive}
              onClick={() => openDialog({ type: 'activation' }, activation)}
            >
              {user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
            </Button>
          </div>
        </div>
      </Card>

      {/* The API returns events this account performed (actor), not events
          about it, so the copy says so explicitly. */}
      <AuditLog
        events={user.auditEvents}
        title="إجراءات نفّذها الحساب"
        description="آخر الإجراءات الإدارية التي نفّذها هذا الحساب. السجل غير قابل للتعديل."
        empty="لم ينفّذ هذا الحساب أي إجراء إداري."
      />

      <FormDialog
        open={dialog?.type === 'add'}
        onClose={closeWith(addMembership)}
        title="إضافة عضوية"
        description={`امنح ${user.displayName} وصولًا إلى طلبات مراكز منظمة.`}
        submitLabel="إضافة العضوية"
        loading={addMembership.isPending}
        error={errorOf(addMembership)}
        onSubmit={(data) =>
          addMembership.mutate({
            organizationId: data.get('organizationId'),
            role: data.get('role'),
          })
        }
      >
        <Field label="المنظمة" htmlFor="membership-organization" required>
          <select
            id="membership-organization"
            name="organizationId"
            required
            autoFocus
          >
            <option value="">
              {organizations.isLoading ? 'جارٍ التحميل…' : 'اختر منظمة'}
            </option>
            {availableOrganizations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.isActive ? '' : ' (غير نشطة)'}
              </option>
            ))}
          </select>
        </Field>
        <fieldset
          className="field"
          style={{ border: 0, padding: 0, margin: 0 }}
        >
          <legend className="field-label" style={{ marginBlockEnd: 8 }}>
            الدور
          </legend>
          <div className="radio-cards">
            {roles.map((role, index) => (
              <label className="radio-card" key={role}>
                <input
                  type="radio"
                  name="role"
                  value={role}
                  defaultChecked={index === 0}
                />
                <span>
                  <strong>{membershipRoleLabels[role]}</strong>
                  <small>{membershipRoleDescriptions[role]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(pendingRole)}
        onClose={closeWith(updateMembership)}
        tone="default"
        title="تغيير الدور؟"
        description={
          pendingRole &&
          `${user.displayName} في «${pendingRole.membership.organization.name}»`
        }
        confirmLabel="تغيير الدور"
        loading={updateMembership.isPending}
        onConfirm={() =>
          updateMembership.mutate({
            membershipId: pendingRole.membership.id,
            body: { role: pendingRole.role },
          })
        }
      >
        {pendingRole && (
          <div className="form-stack">
            <div className="change-summary">
              <div className="change-summary-row">
                <span>الدور الحالي</span>
                <strong>
                  {labelFor(membershipRoleLabels, pendingRole.membership.role)}
                </strong>
              </div>
              <div className="change-summary-row">
                <span>الدور الجديد</span>
                <strong>
                  {labelFor(membershipRoleLabels, pendingRole.role)}
                </strong>
              </div>
            </div>
            <Alert tone="warning">
              سيُسجَّل خروج الحساب من كل الجلسات الحالية لتطبيق الصلاحيات الجديدة.
            </Alert>
            {updateMembership.isError && (
              <Alert tone="danger" role="alert">
                {updateMembership.error.message}
              </Alert>
            )}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(pendingMembership)}
        onClose={closeWith(
          pendingMembership?.active ? updateMembership : removeMembership,
        )}
        tone={pendingMembership?.active ? 'default' : 'danger'}
        title={
          pendingMembership?.active ? 'إعادة تفعيل العضوية؟' : 'تعطيل العضوية؟'
        }
        description={
          pendingMembership &&
          `«${pendingMembership.membership.organization.name}»`
        }
        confirmLabel={
          pendingMembership?.active ? 'إعادة التفعيل' : 'تعطيل العضوية'
        }
        loading={updateMembership.isPending || removeMembership.isPending}
        onConfirm={() =>
          pendingMembership.active
            ? updateMembership.mutate({
                membershipId: pendingMembership.membership.id,
                body: { active: true },
              })
            : removeMembership.mutate(pendingMembership.membership.id)
        }
      >
        <div className="form-stack">
          <ul className="consequence-list">
            {pendingMembership?.active ? (
              <li>يستعيد الحساب الوصول إلى طلبات مراكز هذه المنظمة.</li>
            ) : (
              <li>يفقد الحساب الوصول إلى طلبات مراكز هذه المنظمة.</li>
            )}
            <li>يُسجَّل خروج الحساب من كل الجلسات الحالية.</li>
          </ul>
          {(updateMembership.isError || removeMembership.isError) && (
            <Alert tone="danger" role="alert">
              {(updateMembership.error ?? removeMembership.error)?.message}
            </Alert>
          )}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'revoke'}
        onClose={closeWith(revoke)}
        title="إلغاء جميع الجلسات؟"
        description={`سيُسجَّل خروج ${user.displayName} من كل الأجهزة فورًا.`}
        confirmLabel="إلغاء الجلسات"
        loading={revoke.isPending}
        onConfirm={() => revoke.mutate()}
      >
        {revoke.isError && (
          <Alert tone="danger" role="alert">
            {revoke.error.message}
          </Alert>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog?.type === 'activation'}
        onClose={closeWith(activation)}
        tone={user.isActive ? 'danger' : 'default'}
        title={
          user.isActive
            ? `تعطيل حساب ${user.displayName}؟`
            : `تفعيل حساب ${user.displayName}؟`
        }
        confirmLabel={user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
        loading={activation.isPending}
        onConfirm={() => activation.mutate(!user.isActive)}
      >
        <div className="form-stack">
          {user.isActive ? (
            <ul className="consequence-list">
              <li>لن يتمكن صاحب الحساب من تسجيل الدخول.</li>
              <li>تُنهى كل جلساته الحالية فورًا.</li>
              <li>تبقى العضويات وسجل الإجراءات كما هي، ويمكن التفعيل لاحقًا.</li>
            </ul>
          ) : (
            <p>سيتمكن صاحب الحساب من تسجيل الدخول مجددًا بعضوياته الحالية.</p>
          )}
          {activation.isError && (
            <Alert tone="danger" role="alert">
              {activation.error.message}
            </Alert>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
