import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client.js';
export function StaffUsersPage() {
  const [search, setSearch] = useState('');
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['admin-staff', search],
    queryFn: () => api.listStaff({ page: 1, pageSize: 100, search }),
  });
  const create = useMutation({
    mutationFn: api.createStaff,
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin-staff'] }),
  });
  const submit = (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    create.mutate({
      username: data.get('username'),
      displayName: data.get('displayName'),
      password: data.get('password'),
      passwordConfirmation: data.get('passwordConfirmation'),
      memberships: [],
    });
    event.currentTarget.reset();
  };
  return (
    <main className="staff-page">
      <h1>حسابات الفريق</h1>
      <form className="admin-create admin-grid" onSubmit={submit}>
        <label>
          اسم المستخدم
          <input name="username" required minLength="3" />
        </label>
        <label>
          الاسم الظاهر
          <input name="displayName" required minLength="2" />
        </label>
        <label>
          كلمة مرور مؤقتة
          <input
            name="password"
            type="password"
            required
            autoComplete="new-password"
          />
        </label>
        <label>
          تأكيد كلمة المرور المؤقتة
          <input
            name="passwordConfirmation"
            type="password"
            required
            autoComplete="new-password"
          />
        </label>
        <button disabled={create.isPending}>إنشاء الحساب</button>
      </form>
      {create.isError && (
        <p role="alert">تعذر إنشاء الحساب. تحقق من عدم تكرار اسم المستخدم.</p>
      )}
      <label className="staff-search">
        بحث
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {query.isLoading ? (
        <p>جاري التحميل…</p>
      ) : (
        <div className="admin-cards">
          {query.data.data.map((item) => (
            <article key={item.id}>
              <h2>
                <Link to={`/staff/users/${item.id}`}>{item.displayName}</Link>
              </h2>
              <p>{item.username}</p>
              <small>
                {item.isPlatformAdmin
                  ? 'مدير المنصة'
                  : `${item.memberships.length} عضوية`}{' '}
                · {item.isActive ? 'نشط' : 'معطل'}
              </small>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
