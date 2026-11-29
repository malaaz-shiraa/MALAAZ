import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';

import { api } from '../api/client.js';

const labels = {
  new: 'جديد',
  in_review: 'قيد المراجعة',
  delivered: 'تم التسليم',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
};

export function StaffRequestDetailPage() {
  const { id } = useParams();
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ['staff-request', id],
    queryFn: () => api.getStaffRequest(id).then((result) => result.data),
  });
  const mutation = useMutation({
    mutationFn: (operation) => operation(),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ['staff-request', id] });
      await cache.invalidateQueries({ queryKey: ['staff-requests'] });
    },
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
  const can = (value) => item.capabilities.includes(value);
  const reason = (label) => window.prompt(`سبب ${label} (إلزامي):`)?.trim();
  const status = (next, label) =>
    window.confirm(`تأكيد ${label}؟`) &&
    mutation.mutate(() => api.changeRequestStatus(id, next));
  const terminal = (method, label) => {
    const value = reason(label);
    if (value) mutation.mutate(() => method(id, value));
  };
  const reassign = async () => {
    try {
      const result = await api.listEligibleRequestCenters(id);
      const centerId = window
        .prompt(
          `معرف المركز الجديد:\n${result.data.map((center) => `${center.id} — ${center.name}`).join('\n')}`,
        )
        ?.trim();
      if (!centerId) return;
      const value = reason('إعادة الإسناد');
      if (value)
        mutation.mutate(() => api.reassignRequest(id, centerId, value));
    } catch (error) {
      mutation.mutate(() => Promise.reject(error));
    }
  };
  const overridePriority = () => {
    const score = window.prompt('درجة الأولوية الجديدة (عدد صحيح):')?.trim();
    if (!score || !/^-?\d+$/.test(score)) return;
    const value = reason('تعديل الأولوية');
    if (value)
      mutation.mutate(() =>
        api.overrideRequestPriority(id, Number(score), value),
      );
  };
  return (
    <main className="staff-page">
      <Link to="/staff/requests">العودة إلى القائمة</Link>
      <h1>تفاصيل الطلب</h1>
      <dl className="staff-panel">
        <dt>الحالة</dt>
        <dd>{labels[item.status]}</dd>
        <dt>نوع الاحتياج</dt>
        <dd>{item.needType ?? 'غير محدد'}</dd>
        <dt>الأولوية الفعلية</dt>
        <dd>
          {item.priority?.score ?? 'غير متاحة'} ({item.priority?.source})
        </dd>
        <dt>المركز</dt>
        <dd>{item.center.name}</dd>
        <dt>نص الطلب — معلومات حساسة</dt>
        <dd>{item.requestText}</dd>
      </dl>
      <section className="staff-panel">
        <h2>إجراءات الطلب</h2>
        <div className="staff-actions">
          {item.status === 'new' && can('accept') && (
            <button
              disabled={mutation.isPending}
              onClick={() => status('in_review', 'قبول الطلب')}
            >
              قبول
            </button>
          )}
          {item.status === 'in_review' && can('deliver') && (
            <button
              disabled={mutation.isPending}
              onClick={() => status('delivered', 'تسليم الطلب')}
            >
              تم التسليم
            </button>
          )}
          {['new', 'in_review'].includes(item.status) && can('reject') && (
            <button
              disabled={mutation.isPending}
              onClick={() => terminal(api.rejectRequest, 'الرفض')}
            >
              رفض
            </button>
          )}
          {['new', 'in_review'].includes(item.status) && can('cancel') && (
            <button
              disabled={mutation.isPending}
              onClick={() => terminal(api.cancelRequest, 'الإلغاء')}
            >
              إلغاء
            </button>
          )}
          {['delivered', 'rejected', 'cancelled'].includes(item.status) &&
            can('reopen') && (
              <button
                disabled={mutation.isPending}
                onClick={() => terminal(api.reopenRequest, 'إعادة الفتح')}
              >
                إعادة الفتح
              </button>
            )}
          {['new', 'in_review'].includes(item.status) && can('reassign') && (
            <button disabled={mutation.isPending} onClick={reassign}>
              إعادة الإسناد
            </button>
          )}
          {can('priority_override') && (
            <button disabled={mutation.isPending} onClick={overridePriority}>
              تعديل الأولوية
            </button>
          )}
        </div>
        {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        {mutation.isSuccess && <p role="status">تم حفظ التغيير بنجاح.</p>}
      </section>
      <History
        title="سجل الحالة"
        entries={item.statusHistory}
        render={(entry) =>
          `${labels[entry.fromStatus] ?? 'إنشاء'} ← ${labels[entry.toStatus]} — ${entry.reason ?? 'دون سبب'}`
        }
      />
      <History
        title="سجل الإسناد"
        entries={item.assignmentHistory}
        render={(entry) =>
          `${entry.previousCenter?.name ?? '—'} ← ${entry.newCenter.name} — ${entry.reason}`
        }
      />
      <History
        title="تعديلات الأولوية"
        entries={item.priorityOverrides}
        render={(entry) =>
          `${entry.previousScore} ← ${entry.newScore} — ${entry.reason}`
        }
      />
    </main>
  );
}

function History({ title, entries, render }) {
  return (
    <section className="staff-panel">
      <h2>{title}</h2>
      {entries.length === 0 ? (
        <p>لا توجد أحداث.</p>
      ) : (
        <ol>
          {entries.map((entry) => (
            <li key={entry.id}>
              {render(entry)}{' '}
              <small>{new Date(entry.createdAt).toLocaleString('ar-EG')}</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
