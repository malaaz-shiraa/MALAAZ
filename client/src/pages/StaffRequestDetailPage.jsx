import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api/client.js';

export function StaffRequestDetailPage() {
  const { id } = useParams();
  const query = useQuery({
    queryKey: ['staff-request', id],
    queryFn: () => api.getStaffRequest(id).then((result) => result.data),
  });
  if (query.isLoading) return <main className="staff-page">جاري التحميل…</main>;
  if (query.isError)
    return (
      <main className="staff-page">
        <h1>تعذر عرض الطلب</h1>
        <Link to="/staff/requests">العودة إلى القائمة</Link>
      </main>
    );
  const item = query.data;
  return (
    <main className="staff-page">
      <Link to="/staff/requests">العودة إلى القائمة</Link>
      <h1>تفاصيل الطلب</h1>
      <dl className="staff-panel">
        <dt>الحالة</dt>
        <dd>{item.status}</dd>
        <dt>نوع الاحتياج</dt>
        <dd>{item.needType ?? 'غير محدد'}</dd>
        <dt>المركز</dt>
        <dd>{item.center.name}</dd>
        <dt>نص الطلب — معلومات حساسة</dt>
        <dd>{item.requestText}</dd>
      </dl>
    </main>
  );
}
