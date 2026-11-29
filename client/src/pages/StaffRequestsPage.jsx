import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client.js';
export function StaffRequestsPage() {
  const [filters, setFilters] = useState({
    page: 1,
    pageSize: 20,
    status: '',
    needType: '',
    prioritySort: 'desc',
  });
  const query = useQuery({
    queryKey: ['staff-requests', filters],
    queryFn: () => api.listStaffRequests(filters),
  });
  return (
    <main className="staff-page">
      <h1>طلبات المساعدة</h1>
      <div className="staff-filters">
        <input
          aria-label="معرف الطلب"
          placeholder="بحث بمعرف الطلب"
          value={filters.search ?? ''}
          onChange={(event) =>
            setFilters({ ...filters, page: 1, search: event.target.value })
          }
        />
        <select
          aria-label="الحالة"
          value={filters.status}
          onChange={(event) =>
            setFilters({ ...filters, page: 1, status: event.target.value })
          }
        >
          <option value="">كل الحالات</option>
          <option value="new">جديدة</option>
          <option value="in_review">قيد المراجعة</option>
          <option value="delivered">تم التسليم</option>
          <option value="rejected">مرفوضة</option>
          <option value="cancelled">ملغاة</option>
        </select>
        <select
          aria-label="نوع الاحتياج"
          value={filters.needType}
          onChange={(event) =>
            setFilters({ ...filters, page: 1, needType: event.target.value })
          }
        >
          <option value="">كل الاحتياجات</option>
          {['food', 'medical', 'water', 'shelter', 'other'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </div>
      {query.isLoading ? (
        <p>جاري التحميل…</p>
      ) : query.isError ? (
        <p role="alert">تعذر تحميل الطلبات.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الحالة</th>
                <th>الاحتياج</th>
                <th>الأولوية</th>
                <th>المركز</th>
                <th>التاريخ</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {query.data.data.map((item) => (
                <tr key={item.id}>
                  <td>{item.status}</td>
                  <td>{item.needType ?? '—'}</td>
                  <td>{item.priority?.score ?? '—'}</td>
                  <td>{item.center.name}</td>
                  <td>
                    {new Date(item.createdAt).toLocaleDateString('ar-EG')}
                  </td>
                  <td>
                    <Link to={`/staff/requests/${item.id}`}>التفاصيل</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="staff-actions">
            <button
              disabled={filters.page <= 1}
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              السابق
            </button>
            <span>
              صفحة {filters.page} من {query.data.meta.totalPages || 1}
            </span>
            <button
              disabled={filters.page >= query.data.meta.totalPages}
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              التالي
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
