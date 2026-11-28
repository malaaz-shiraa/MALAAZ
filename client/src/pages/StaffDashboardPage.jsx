import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';
const labels = {
  new: 'جديدة',
  in_review: 'قيد المراجعة',
  delivered: 'تم التسليم',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};
export function StaffDashboardPage() {
  const query = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => api.dashboardSummary().then((result) => result.data),
  });
  if (query.isLoading)
    return <main className="staff-page">جاري تحميل الإحصاءات…</main>;
  if (query.isError)
    return (
      <main className="staff-page">
        <h1>تعذر تحميل لوحة المتابعة</h1>
        <button onClick={() => query.refetch()}>إعادة المحاولة</button>
      </main>
    );
  const data = query.data;
  return (
    <main className="staff-page">
      <h1>نظرة عامة</h1>
      <div className="metric-grid">
        <article>
          <span>إجمالي الطلبات</span>
          <strong>{data.total}</strong>
        </article>
        {Object.entries(labels).map(([key, label]) => (
          <article key={key}>
            <span>{label}</span>
            <strong>{data.byStatus[key] ?? 0}</strong>
          </article>
        ))}
      </div>
      <section className="staff-panel">
        <h2>حسب نوع الاحتياج</h2>
        <ul>
          {data.byNeedType.map((item) => (
            <li key={item.needType}>
              {item.needType}: {item.count}
            </li>
          ))}
        </ul>
      </section>
      <section className="staff-panel">
        <h2>آخر النشاطات</h2>
        <ul>
          {data.recentActivity.map((item) => (
            <li key={item.id}>
              {labels[item.status] ?? item.status} —{' '}
              {new Date(item.createdAt).toLocaleString('ar-EG')}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
