import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ChevronLeft, Plus, SearchX } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { api } from '../api/client.js';
import {
  EmptyState,
  ErrorState,
  SkeletonRows,
} from '../components/Feedback.jsx';
import { StaffPageHeader } from '../components/PageHeader.jsx';
import { ActiveBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { FormDialog } from '../components/ui/Dialog.jsx';
import { Field, SearchInput } from '../components/ui/Field.jsx';
import { useToast } from '../components/ui/Toast.jsx';
import { formatDate, formatNumber } from '../lib/format.js';

export function OrganizationsPage() {
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const query = useQuery({
    queryKey: ['organizations', search],
    queryFn: () => api.listOrganizations({ page: 1, pageSize: 100, search }),
  });
  const create = useMutation({
    mutationFn: (name) => api.createOrganization({ name }),
    onSuccess: (_result, name) => {
      setCreating(false);
      toast.success('تم إنشاء المنظمة', name);
      return queryClient.invalidateQueries({ queryKey: ['organizations'] });
    },
  });
  const items = query.data?.data ?? [];

  return (
    <>
      <StaffPageHeader
        breadcrumbs={[{ label: 'إدارة المنصة' }, { label: 'المنظمات' }]}
        title="المنظمات"
        description="المنظمات الإنسانية المسجلة، وعضوياتها، والمراكز التي تديرها."
        actions={
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              create.reset();
              setCreating(true);
            }}
          >
            إضافة منظمة
          </Button>
        }
      />
      <section className="card" aria-label="قائمة المنظمات">
        <div className="filter-bar">
          <Field label="بحث" htmlFor="organization-search" className="grow">
            <SearchInput
              id="organization-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onClear={() => setSearch('')}
              placeholder="ابحث باسم المنظمة"
            />
          </Field>
        </div>
        {query.isLoading ? (
          <SkeletonRows rows={5} label="جاري التحميل…" />
        ) : query.isError ? (
          <div style={{ padding: 20 }}>
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: 20 }}>
            <EmptyState
              compact
              icon={search ? SearchX : Building2}
              title={search ? 'لا توجد منظمات مطابقة' : 'لا توجد منظمات بعد'}
              description={
                search
                  ? 'جرّب كلمة بحث أخرى.'
                  : 'أضف أول منظمة لبدء إسناد المراكز والعضويات.'
              }
            />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table stack">
              <thead>
                <tr>
                  <th scope="col">المنظمة</th>
                  <th scope="col">الحالة</th>
                  <th scope="col">العضويات</th>
                  <th scope="col">المراكز</th>
                  <th scope="col">تاريخ الإنشاء</th>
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
                      navigate(`/staff/organizations/${item.id}`);
                    }}
                  >
                    <td className="cell-full">
                      <div className="cell-with-avatar">
                        <span className="center-type-icon" aria-hidden="true">
                          <Building2 />
                        </span>
                        <Link
                          className="row-link"
                          to={`/staff/organizations/${item.id}`}
                        >
                          {item.name}
                        </Link>
                      </div>
                    </td>
                    <td data-label="الحالة">
                      <ActiveBadge
                        active={item.isActive}
                        activeLabel="نشطة"
                        inactiveLabel="غير نشطة"
                      />
                    </td>
                    <td data-label="العضويات" className="tabular">
                      {formatNumber(item.counts?.memberships)}
                    </td>
                    <td data-label="المراكز" className="tabular">
                      {formatNumber(item.counts?.centers)}
                    </td>
                    <td data-label="تاريخ الإنشاء">
                      {formatDate(item.createdAt)}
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
        title="إضافة منظمة"
        description="تُنشأ المنظمة نشطة. يمكنك بعد ذلك إسناد المراكز وإضافة أعضاء الفريق."
        submitLabel="إنشاء المنظمة"
        loading={create.isPending}
        error={create.isError ? 'تعذر إنشاء المنظمة.' : undefined}
        onSubmit={(form) => create.mutate(form.get('name'))}
      >
        <Field
          label="اسم المنظمة"
          htmlFor="organization-name"
          required
          hint="من 2 إلى 160 حرفًا."
        >
          <input
            id="organization-name"
            name="name"
            minLength="2"
            maxLength="160"
            required
            autoFocus
            aria-describedby="organization-name-hint"
          />
        </Field>
      </FormDialog>
    </>
  );
}
