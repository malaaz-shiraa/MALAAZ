import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api/client.js';

export function CenterOwnershipPage() {
  const { id } = useParams();
  const client = useQueryClient();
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
      client.invalidateQueries({ queryKey: ['center-ownership', id] });
      client.invalidateQueries({ queryKey: ['organization-centers'] });
    },
  });
  if (center.isLoading)
    return <main className="staff-page">جاري التحميل…</main>;
  if (center.isError)
    return <main className="staff-page">المركز غير موجود.</main>;
  const item = center.data;
  const submit = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    change.mutate({
      organizationId: data.get('organizationId') || null,
      reason: data.get('reason'),
    });
  };
  return (
    <main className="staff-page">
      <Link to="/staff/organizations">العودة إلى المنظمات</Link>
      <h1>ملكية المركز</h1>
      <section className="staff-panel">
        <h2>{item.name}</h2>
        <p>
          {item.governorate} — {item.city}
        </p>
        <p>المالك الحالي: {item.organization?.name ?? 'غير مسند'}</p>
        <form className="admin-create" onSubmit={submit}>
          <label>
            المنظمة
            <select
              name="organizationId"
              defaultValue={item.organization?.id ?? ''}
            >
              <option value="">بدون منظمة</option>
              {organizations.data?.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            سبب التغيير
            <input name="reason" required maxLength="1000" />
          </label>
          <button disabled={change.isPending}>حفظ الملكية</button>
        </form>
        {change.isError && (
          <p role="alert">تعذر تغيير الملكية. أعد تحميل الصفحة وحاول مجددًا.</p>
        )}
      </section>
      <section className="staff-panel">
        <h2>سجل الملكية</h2>
        {item.history.length ? (
          <ul>
            {item.history.map((entry) => (
              <li key={entry.id}>
                {entry.previousOrganization?.name ?? 'غير مسند'} ←{' '}
                {entry.newOrganization?.name ?? 'غير مسند'} — {entry.reason} —{' '}
                {new Date(entry.createdAt).toLocaleString('ar-EG')}
              </li>
            ))}
          </ul>
        ) : (
          <p>لا توجد تغييرات ملكية مسجلة.</p>
        )}
      </section>
    </main>
  );
}
