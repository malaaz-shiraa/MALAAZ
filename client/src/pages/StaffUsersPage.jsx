import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  SearchX,
  ShieldCheck,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { api } from '../api/client.js';
import {
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { ActiveBadge, Badge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Avatar } from '../components/ui/DataDisplay.jsx';
import { FormDialog } from '../components/ui/Dialog.jsx';
import { Field, PasswordInput, SearchInput } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { countLabel, formatRelative, nouns } from '../lib/format.js';
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES_HINT,
  isPasswordRejection,
  passwordProblem,
} from '../lib/password-policy.js';

export function StaffUsersPage() {
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['admin-staff', search],
    queryFn: () => api.listStaff({ page: 1, pageSize: 100, search }),
  });
  const create = useMutation({
    mutationFn: api.createStaff,
    onSuccess: (_result, body) => {
      setCreating(false);
      toast.success(
        'تم إنشاء الحساب',
        `${body.displayName} — أضف له عضوية من صفحة الحساب.`,
      );
      return client.invalidateQueries({ queryKey: ['admin-staff'] });
    },
  });
  const submit = (data) => {
    if (data.get('password') !== data.get('passwordConfirmation')) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    const problem = passwordProblem(data.get('password'), data.get('username'));
    setPasswordError(problem);
    if (problem) return;
    create.mutate({
      username: data.get('username'),
      displayName: data.get('displayName'),
      password: data.get('password'),
      passwordConfirmation: data.get('passwordConfirmation'),
      memberships: [],
    });
  };
  const items = query.data?.data ?? [];

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[{ label: 'إدارة المنصة' }, { label: 'حسابات الفريق' }]}
        title="حسابات الفريق"
        description="حسابات العاملين في المنظمات ومديري المنصة، وأدوارهم وحالة وصولهم."
        actions={
          <Button
            variant="primary"
            icon={UserPlus}
            onClick={() => {
              create.reset();
              setMismatch(false);
              setPasswordError('');
              setCreating(true);
            }}
          >
            إنشاء حساب
          </Button>
        }
      />
      <section className="card" aria-label="قائمة الحسابات">
        <div className="filter-bar">
          <Field label="بحث" htmlFor="staff-search" className="grow">
            <SearchInput
              id="staff-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch('')}
              placeholder="ابحث بالاسم أو اسم المستخدم"
            />
          </Field>
        </div>
        {query.isLoading ? (
          <SkeletonRows rows={6} label="جاري التحميل…" />
        ) : query.isError ? (
          <div className="card-pad">
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div className="card-pad">
            <EmptyState
              compact
              icon={search ? SearchX : UsersRound}
              title={search ? 'لا توجد حسابات مطابقة' : 'لا توجد حسابات بعد'}
            />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table stack">
              <thead>
                <tr>
                  <th scope="col">الحساب</th>
                  <th scope="col">النوع</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">آخر دخول</th>
                  <th scope="col">
                    <span className="visually-hidden">فتح</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="is-clickable"
                    onClick={(event) => {
                      if (event.target.closest('a')) return;
                      navigate(`/staff/users/${item.id}`);
                    }}
                  >
                    <td className="cell-full">
                      <div className="cell-with-avatar">
                        <Avatar name={item.displayName} />
                        <div className="cell-primary">
                          <Link
                            className="row-link"
                            to={`/staff/users/${item.id}`}
                          >
                            {item.displayName}
                          </Link>
                          <small dir="ltr" style={{ textAlign: 'end' }}>
                            {item.username}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td data-label="النوع">
                      {item.isPlatformAdmin ? (
                        <Badge tone="brand">
                          <ShieldCheck
                            aria-hidden="true"
                            style={{ inlineSize: 12 }}
                          />
                          مدير المنصة
                        </Badge>
                      ) : (
                        <span>
                          {countLabel(
                            item.memberships.length,
                            nouns.memberships,
                          )}
                        </span>
                      )}
                    </td>
                    <td data-label="الحالة">
                      <ActiveBadge active={item.isActive} />
                    </td>
                    <td data-label="آخر دخول">
                      {item.lastLoginAt ? (
                        formatRelative(item.lastLoginAt)
                      ) : (
                        <span className="text-subtle">لم يسجّل الدخول بعد</span>
                      )}
                    </td>
                    <td className="cell-end">
                      <ChevronLeft aria-hidden="true" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <FormDialog
        open={creating}
        onClose={() => !create.isPending && setCreating(false)}
        title="إنشاء حساب"
        description="يُنشأ الحساب دون عضويات. أضف العضوية والدور من صفحة الحساب بعد الإنشاء."
        submitLabel="إنشاء الحساب"
        loading={create.isPending}
        error={
          mismatch
            ? 'كلمتا المرور غير متطابقتين.'
            : passwordError
              ? passwordError
              : create.isError
                ? isPasswordRejection(create.error)
                  ? `كلمة المرور لا تستوفي الشروط: ${PASSWORD_RULES_HINT}`
                  : 'تعذر إنشاء الحساب. تحقق من عدم تكرار اسم المستخدم.'
                : undefined
        }
        onSubmit={submit}
      >
        <div className="form-row">
          <Field label="اسم المستخدم" htmlFor="new-username" required>
            <input
              id="new-username"
              name="username"
              required
              minLength="3"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
            />
          </Field>
          <Field label="الاسم الظاهر" htmlFor="new-display-name" required>
            <input
              id="new-display-name"
              name="displayName"
              required
              minLength="2"
            />
          </Field>
        </div>
        <Field
          label="كلمة مرور مؤقتة"
          htmlFor="new-password"
          required
          hint={`${PASSWORD_RULES_HINT} شاركها مع صاحب الحساب عبر قناة آمنة.`}
        >
          <PasswordInput
            id="new-password"
            name="password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            autoComplete="new-password"
            aria-describedby="new-password-hint"
          />
        </Field>
        <Field
          label="تأكيد كلمة المرور المؤقتة"
          htmlFor="new-password-confirmation"
          required
        >
          <PasswordInput
            id="new-password-confirmation"
            name="passwordConfirmation"
            required
            autoComplete="new-password"
          />
        </Field>
      </FormDialog>
    </>
  );
}
