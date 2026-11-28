import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api/client.js';
const roles = ['ngo_admin', 'ngo_operator', 'ngo_viewer'];
export function StaffUserDetailPage() {
  const { id } = useParams();
  const client = useQueryClient();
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
  const activation = useMutation({
    mutationFn: (active) => api.setStaffActive(id, active),
    onSuccess: refresh,
  });
  const revoke = useMutation({ mutationFn: () => api.revokeStaffSessions(id) });
  const addMembership = useMutation({
    mutationFn: (body) => api.createMembership(id, body),
    onSuccess: refresh,
  });
  const updateMembership = useMutation({
    mutationFn: ({ membershipId, body }) =>
      api.updateMembership(id, membershipId, body),
    onSuccess: refresh,
  });
  const removeMembership = useMutation({
    mutationFn: (membershipId) => api.deactivateMembership(id, membershipId),
    onSuccess: refresh,
  });
  if (query.isLoading) return <main className="staff-page">جاري التحميل…</main>;
  if (query.isError)
    return <main className="staff-page">المستخدم غير موجود.</main>;
  const user = query.data;
  const add = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    addMembership.mutate({
      organizationId: data.get('organizationId'),
      role: data.get('role'),
    });
  };
  return (
    <main className="staff-page">
      <Link to="/staff/users">العودة</Link>
      <h1>{user.displayName}</h1>
      <div className="staff-panel">
        <p>اسم المستخدم: {user.username}</p>
        <p>{user.isPlatformAdmin ? 'مدير منصة' : 'موظف منظمة'}</p>
        <p>{user.isActive ? 'الحساب نشط' : 'الحساب معطل'}</p>
        <button
          className="danger-action"
          onClick={() => activation.mutate(!user.isActive)}
        >
          {user.isActive ? 'تعطيل الحساب' : 'تفعيل الحساب'}
        </button>{' '}
        <button onClick={() => revoke.mutate()}>إلغاء جميع الجلسات</button>
      </div>
      <section className="staff-panel">
        <h2>العضويات</h2>
        <form className="admin-create" onSubmit={add}>
          <select name="organizationId" required>
            <option value="">اختر منظمة</option>
            {organizations.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <select name="role">
            {roles.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
          <button>إضافة عضوية</button>
        </form>
        <div className="admin-cards">
          {user.memberships.map((membership) => (
            <article key={membership.id}>
              <h3>{membership.organization.name}</h3>
              <select
                aria-label={`دور ${membership.organization.name}`}
                value={membership.role}
                onChange={(event) =>
                  updateMembership.mutate({
                    membershipId: membership.id,
                    body: { role: event.target.value },
                  })
                }
              >
                {roles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
              <p>{membership.isActive ? 'نشطة' : 'معطلة'}</p>
              {membership.isActive ? (
                <button
                  className="danger-action"
                  onClick={() => removeMembership.mutate(membership.id)}
                >
                  تعطيل العضوية
                </button>
              ) : (
                <button
                  onClick={() =>
                    updateMembership.mutate({
                      membershipId: membership.id,
                      body: { active: true },
                    })
                  }
                >
                  إعادة التفعيل
                </button>
              )}
            </article>
          ))}
        </div>
      </section>
      <section className="staff-panel">
        <h2>سجل الإدارة</h2>
        <ul>
          {user.auditEvents.map((event) => (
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
