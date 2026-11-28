import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api/client.js';
export function OrganizationDetailPage() {
  const { id } = useParams();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['organization', id],
    queryFn: () => api.getOrganization(id).then((result) => result.data),
  });
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['organization', id] });
  const update = useMutation({
    mutationFn: (name) => api.updateOrganization(id, { name }),
    onSuccess: refresh,
  });
  const activation = useMutation({
    mutationFn: (active) => api.setOrganizationActive(id, active),
    onSuccess: refresh,
  });
  if (query.isLoading) return <main className="staff-page">جاري التحميل…</main>;
  if (query.isError)
    return <main className="staff-page">المنظمة غير موجودة.</main>;
  const item = query.data;
  return (
    <main className="staff-page">
      <Link to="/staff/organizations">العودة</Link>
      <h1>{item.name}</h1>
      <form
        className="admin-create"
        onSubmit={(event) => {
          event.preventDefault();
          update.mutate(new FormData(event.currentTarget).get('name'));
        }}
      >
        <input
          name="name"
          defaultValue={item.name}
          required
          minLength="2"
          maxLength="160"
        />
        <button>حفظ الاسم</button>
      </form>
      <button
        className="danger-action"
        onClick={() => activation.mutate(!item.isActive)}
      >
        {item.isActive ? 'تعطيل المنظمة' : 'تفعيل المنظمة'}
      </button>
      <section className="staff-panel">
        <h2>العضويات</h2>
        {item.memberships.length ? (
          <ul>
            {item.memberships.map((membership) => (
              <li key={membership.id}>
                <Link to={`/staff/users/${membership.staff.id}`}>
                  {membership.staff.displayName}
                </Link>{' '}
                — {membership.role} — {membership.isActive ? 'نشطة' : 'معطلة'}
              </li>
            ))}
          </ul>
        ) : (
          <p>لا توجد عضويات.</p>
        )}
      </section>
      <section className="staff-panel">
        <h2>سجل الإدارة</h2>
        <ul>
          {item.auditEvents.map((event) => (
            <li key={event.id}>
              {event.action} —{' '}
              {new Date(event.createdAt).toLocaleString('ar-EG')}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
