import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client.js';
export function OrganizationsPage() {
  const [search, setSearch] = useState('');
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['organizations', search],
    queryFn: () => api.listOrganizations({ page: 1, pageSize: 100, search }),
  });
  const create = useMutation({
    mutationFn: (name) => api.createOrganization({ name }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['organizations'] }),
  });
  const submit = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    create.mutate(form.get('name'));
    event.currentTarget.reset();
  };
  return (
    <main className="staff-page">
      <h1>المنظمات</h1>
      <form className="admin-create" onSubmit={submit}>
        <label>
          اسم المنظمة
          <input name="name" minLength="2" maxLength="160" required />
        </label>
        <button disabled={create.isPending}>إضافة منظمة</button>
      </form>
      <label className="staff-search">
        بحث
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      {create.isError && <p role="alert">تعذر إنشاء المنظمة.</p>}
      {query.isLoading ? (
        <p>جاري التحميل…</p>
      ) : (
        <div className="admin-cards">
          {query.data.data.map((item) => (
            <article key={item.id}>
              <h2>
                <Link to={`/staff/organizations/${item.id}`}>{item.name}</Link>
              </h2>
              <p>{item.isActive ? 'نشطة' : 'غير نشطة'}</p>
              <small>
                {item.counts.memberships} عضوية · {item.counts.centers} مركز
              </small>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
