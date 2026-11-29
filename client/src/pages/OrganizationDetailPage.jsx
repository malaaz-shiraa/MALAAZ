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
  const centers = useQuery({
    queryKey: ['organization-centers', id],
    queryFn: () =>
      api
        .listOwnedCenters({ organizationId: id, page: 1, pageSize: 100 })
        .then((result) => result.data),
  });
  const unassigned = useQuery({
    queryKey: ['unassigned-centers'],
    queryFn: () =>
      api
        .listOwnedCenters({ unassigned: true, page: 1, pageSize: 100 })
        .then((result) => result.data),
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
  const assign = useMutation({
    mutationFn: ({ centerId, reason }) =>
      api.changeCenterOwnership(centerId, { organizationId: id, reason }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['organization-centers', id] });
      client.invalidateQueries({ queryKey: ['unassigned-centers'] });
      refresh();
    },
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
        <h2>المراكز التابعة</h2>
        <form
          className="admin-create"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            assign.mutate({
              centerId: data.get('centerId'),
              reason: data.get('reason'),
            });
          }}
        >
          <label>
            مركز غير مسند
            <select name="centerId" required>
              <option value="">اختر مركزًا</option>
              {unassigned.data?.map((center) => (
                <option key={center.id} value={center.id}>
                  {center.name} — {center.city}
                </option>
              ))}
            </select>
          </label>
          <label>
            سبب الإسناد
            <input name="reason" required maxLength="1000" />
          </label>
          <button disabled={assign.isPending}>إسناد المركز</button>
        </form>
        {centers.data?.length ? (
          <ul>
            {centers.data.map((center) => (
              <li key={center.id}>
                <Link to={`/staff/centers/${center.id}/ownership`}>
                  {center.name}
                </Link>{' '}
                — {center.city}
              </li>
            ))}
          </ul>
        ) : (
          <p>لا توجد مراكز مسندة لهذه المنظمة.</p>
        )}
      </section>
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
