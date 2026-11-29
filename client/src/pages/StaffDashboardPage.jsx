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
      <div className="staff-page-heading">
        <div>
          <span>لوحة المتابعة</span>
          <h1>نظرة عامة</h1>
          <p>ملخص مباشر لحالة طلبات المساعدة ونشاط فريق الاستجابة.</p>
        </div>
        <time>
          {new Date().toLocaleDateString('ar-EG', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          })}
        </time>
      </div>
      <div className="metric-grid">
        <article className="metric-total">
          <span>إجمالي الطلبات</span>
          <strong>{data.total}</strong>
          <small>كل الطلبات المسجلة</small>
        </article>
        {Object.entries(labels).map(([key, label]) => (
          <article key={key} className={`metric-${key}`}>
            <span>{label}</span>
            <strong>{data.byStatus[key] ?? 0}</strong>
            <small>
              {data.total
                ? Math.round(((data.byStatus[key] ?? 0) / data.total) * 100)
                : 0}
              % من الإجمالي
            </small>
          </article>
        ))}
      </div>
      <div className="staff-dashboard-grid">
        <section className="staff-panel">
          <h2>حسب نوع الاحتياج</h2>
          <ul className="need-summary">
            {data.byNeedType.map((item) => (
              <li key={item.needType}>
                <span>{item.needType}</span>
                <strong>{item.count}</strong>
              </li>
            ))}
          </ul>
        </section>
        <section className="staff-panel">
          <h2>آخر النشاطات</h2>
          <ul className="activity-list">
            {data.recentActivity.map((item) => (
              <li key={item.id}>
                {labels[item.status] ?? item.status} —{' '}
                {new Date(item.createdAt).toLocaleString('ar-EG')}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
