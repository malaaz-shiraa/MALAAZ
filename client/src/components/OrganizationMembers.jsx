import { useMutation, useQuery } from '@tanstack/react-query';
import { UserPlus, UsersRound } from 'lucide-react';
import { useDeferredValue, useRef, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { countLabel, nouns } from '../lib/format.js';
import {
  labelFor,
  membershipRoleDescriptions,
  membershipRoleLabels,
} from '../lib/labels.js';
import { Alert, EmptyState } from './Feedback.jsx';
import { ActiveBadge, Badge } from './ui/Badge.jsx';
import { Button } from './ui/Button.jsx';
import { Avatar, Card } from './ui/DataDisplay.jsx';
import { ConfirmDialog, FormDialog } from './ui/Dialog.jsx';
import { Field, SearchInput } from './ui/Field.jsx';
import { useToast } from './ui/Toast.jsx';

const roles = ['ngo_admin', 'ngo_operator', 'ngo_viewer'];

// Membership management from the organization's point of view. Platform
// administrators only (the route is guarded and the API enforces it). Server
// behavior: adding a membership does not touch sessions; changing a role,
// deactivating or reactivating revokes all of that person's sessions.
export function OrganizationMembers({ organization, onChanged }) {
  const toast = useToast();
  const [dialog, setDialog] = useState(null);
  const addButton = useRef(null);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim());

  const candidates = useQuery({
    queryKey: ['membership-candidates', deferredSearch],
    enabled: dialog?.type === 'add',
    queryFn: () =>
      api
        .listStaff({
          page: 1,
          pageSize: 100,
          search: deferredSearch || undefined,
        })
        .then((result) => result.data),
  });
  const memberIds = new Set(
    organization.memberships.map((membership) => membership.staff.id),
  );
  // People already in this organization (active or not) are changed in place,
  // not added again; platform administrators need no membership.
  const available = (candidates.data ?? []).filter(
    (staff) => !memberIds.has(staff.id) && !staff.isPlatformAdmin,
  );

  const finish = async (message) => {
    setDialog(null);
    toast.success(message);
    await onChanged();
    // The control that opened the dialog may have moved or disappeared (a row
    // changes group); keep keyboard focus inside this card instead of
    // dropping it to the top of the page.
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || !active.isConnected)
        addButton.current?.focus();
    });
  };
  const add = useMutation({
    mutationFn: ({ staffId, role }) =>
      api.createMembership(staffId, { organizationId: organization.id, role }),
    onSuccess: () => finish('تمت إضافة العضو'),
  });
  const update = useMutation({
    mutationFn: ({ membership, body }) =>
      api.updateMembership(membership.staff.id, membership.id, body),
    onSuccess: (_result, { body }) =>
      finish(body.active ? 'تمت إعادة تفعيل العضوية' : 'تم تغيير الدور'),
  });
  const deactivate = useMutation({
    mutationFn: (membership) =>
      api.deactivateMembership(membership.staff.id, membership.id),
    onSuccess: () => finish('تم تعطيل العضوية'),
  });
  const open = (next, ...mutations) => {
    mutations.forEach((mutation) => mutation.reset());
    setDialog(next);
  };
  const busy = add.isPending || update.isPending || deactivate.isPending;
  const close = () => !busy && setDialog(null);

  const active = organization.memberships.filter((item) => item.isActive);
  const inactive = organization.memberships.filter((item) => !item.isActive);
  const pendingRole = dialog?.type === 'role' ? dialog : null;
  const pendingToggle = dialog?.type === 'toggle' ? dialog : null;
  const mutationError = (update.error ?? deactivate.error)?.message;

  const row = (membership) => (
    <li className="entity-row" key={membership.id}>
      <Avatar name={membership.staff.displayName} size="sm" />
      <div className="entity-row-main">
        <Link to={`/staff/users/${membership.staff.id}`}>
          {membership.staff.displayName}
        </Link>
        <small dir="ltr" className="ltr-inline">
          {membership.staff.username}
        </small>
        {!membership.staff.isActive && (
          <Badge tone="neutral">الحساب معطل</Badge>
        )}
      </div>
      <div className="entity-row-actions">
        <ActiveBadge
          active={membership.isActive}
          activeLabel="نشطة"
          inactiveLabel="معطلة"
        />
        {membership.isActive ? (
          <>
            <select
              className="select"
              aria-label={`دور ${membership.staff.displayName}`}
              value={membership.role}
              onChange={(event) =>
                open(
                  { type: 'role', membership, role: event.target.value },
                  update,
                )
              }
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {membershipRoleLabels[role]}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="danger-outline"
              onClick={() =>
                open({ type: 'toggle', membership, active: false }, deactivate)
              }
            >
              تعطيل
            </Button>
          </>
        ) : (
          <>
            <span className="text-subtle">
              {labelFor(membershipRoleLabels, membership.role)}
            </span>
            <Button
              size="sm"
              onClick={() =>
                open({ type: 'toggle', membership, active: true }, update)
              }
            >
              إعادة التفعيل
            </Button>
          </>
        )}
      </div>
    </li>
  );

  return (
    <Card
      title="أعضاء المنظمة"
      description={`${countLabel(active.length, nouns.memberships)} نشطة · يرى الأعضاء طلبات مراكز المنظمة حسب أدوارهم.`}
      actions={
        <Button
          ref={addButton}
          size="sm"
          icon={UserPlus}
          onClick={() => {
            setSearch('');
            open({ type: 'add' }, add);
          }}
        >
          إضافة عضو
        </Button>
      }
    >
      {organization.memberships.length === 0 ? (
        <EmptyState
          compact
          headingLevel={3}
          icon={UsersRound}
          title="لا يوجد أعضاء بعد"
          description="لن يرى أحد طلبات مراكز هذه المنظمة قبل إضافة عضو."
        />
      ) : (
        <div className="stack">
          {active.length > 0 && (
            <ul className="entity-list">{active.map(row)}</ul>
          )}
          {inactive.length > 0 && (
            <section aria-label="عضويات معطلة">
              <h3 className="list-subheading">
                عضويات معطلة ({inactive.length})
              </h3>
              <ul className="entity-list">{inactive.map(row)}</ul>
            </section>
          )}
        </div>
      )}

      <FormDialog
        open={dialog?.type === 'add'}
        onClose={close}
        title="إضافة عضو"
        description={`إلى «${organization.name}»`}
        submitLabel="إضافة العضو"
        loading={add.isPending}
        error={add.isError ? add.error.message : undefined}
        onSubmit={(form) =>
          add.mutate({ staffId: form.get('staffId'), role: form.get('role') })
        }
      >
        <Field label="ابحث عن حساب" htmlFor="member-search">
          <SearchInput
            id="member-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            placeholder="الاسم أو اسم المستخدم"
            autoComplete="off"
            autoFocus
          />
        </Field>
        <Field
          label="الحساب"
          htmlFor="member-staff"
          required
          hint={
            candidates.isLoading
              ? 'جارٍ التحميل…'
              : available.length === 0
                ? 'لا توجد حسابات متاحة. أنشئ الحساب أولًا من «حسابات الفريق».'
                : 'الأعضاء الحاليون ومديرو المنصة لا يظهرون هنا.'
          }
        >
          <select
            id="member-staff"
            name="staffId"
            required
            aria-describedby="member-staff-hint"
          >
            <option value="">اختر حسابًا</option>
            {available.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.displayName} ({staff.username})
                {staff.isActive ? '' : ' — معطل'}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="field plain-fieldset">
          <legend className="field-label">الدور</legend>
          <div className="radio-cards">
            {roles.map((role, index) => (
              <label className="radio-card" key={role}>
                <input
                  type="radio"
                  name="role"
                  value={role}
                  defaultChecked={index === roles.length - 1}
                />
                <span>
                  <strong>{membershipRoleLabels[role]}</strong>
                  <small>{membershipRoleDescriptions[role]}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="field-hint">
          تبدأ الصلاحية من الدخول التالي؛ لا تُلغى جلسات الحساب عند الإضافة.
        </p>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(pendingRole)}
        onClose={close}
        tone="default"
        title="تغيير الدور؟"
        description={pendingRole?.membership.staff.displayName}
        confirmLabel="تغيير الدور"
        loading={update.isPending}
        onConfirm={() =>
          update.mutate({
            membership: pendingRole.membership,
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
              سيُسجَّل خروج هذا الحساب من كل جلساته الحالية فورًا لتطبيق الصلاحيات
              الجديدة.
            </Alert>
            {update.isError && (
              <Alert tone="danger" role="alert">
                {update.error.message}
              </Alert>
            )}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(pendingToggle)}
        onClose={close}
        tone={pendingToggle?.active ? 'default' : 'danger'}
        title={
          pendingToggle?.active ? 'إعادة تفعيل العضوية؟' : 'تعطيل العضوية؟'
        }
        description={pendingToggle?.membership.staff.displayName}
        confirmLabel={pendingToggle?.active ? 'إعادة التفعيل' : 'تعطيل العضوية'}
        loading={update.isPending || deactivate.isPending}
        onConfirm={() =>
          pendingToggle.active
            ? update.mutate({
                membership: pendingToggle.membership,
                body: { active: true },
              })
            : deactivate.mutate(pendingToggle.membership)
        }
      >
        <div className="form-stack">
          <ul className="consequence-list">
            {pendingToggle?.active ? (
              <li>
                يستعيد الحساب الوصول إلى طلبات مراكز «{organization.name}» بدور{' '}
                {labelFor(membershipRoleLabels, pendingToggle.membership.role)}.
              </li>
            ) : (
              <li>
                يفقد الحساب الوصول إلى طلبات مراكز «{organization.name}». تبقى
                العضوية وسجلها محفوظين ويمكن إعادة تفعيلها.
              </li>
            )}
            <li>يُسجَّل خروج الحساب من كل جلساته الحالية فورًا.</li>
            <li>يُسجَّل التغيير في سجل الإدارة غير القابل للتعديل.</li>
          </ul>
          {mutationError && (update.isError || deactivate.isError) && (
            <Alert tone="danger" role="alert">
              {mutationError}
            </Alert>
          )}
        </div>
      </ConfirmDialog>
    </Card>
  );
}
