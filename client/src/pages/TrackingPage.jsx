import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { api } from '../api/client.js';
import { ErrorState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';

const statusCopy = {
  new: ['طلب جديد', 'تم استلام الطلب وسيظهر لفريق المنظمة.'],
  in_review: ['قيد المراجعة', 'يراجع الفريق طلبك ويجهز الاستجابة المناسبة.'],
  delivered: ['تم التسليم', 'تم تسجيل المساعدة على أنها سُلّمت.'],
  rejected: ['لم يُقبل الطلب', 'تعذر قبول الطلب وفق مراجعة المنظمة.'],
  cancelled: ['تم إلغاء الطلب', 'تم إلغاء هذا الطلب.'],
};

export function TrackingPage() {
  const [code, setCode] = useState('');
  const tracking = useMutation({ mutationFn: api.trackRequest });
  const result = tracking.data?.data;
  return (
    <>
      <PageHeader
        eyebrow="متابعة الطلب"
        title="اعرف آخر حالة لطلبك"
        description="أدخل كود المتابعة الذي ظهر لك بعد إرسال الطلب."
      />
      <section className="section">
        <div className="container narrow">
          <form
            className="tracking-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (code.trim()) tracking.mutate(code.trim());
            }}
          >
            <label htmlFor="tracking-code">كود المتابعة</label>
            <div className="inline-input">
              <input
                id="tracking-code"
                dir="ltr"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="MZ-XXXX-XXXX-XXXX"
                autoComplete="off"
              />
              <button className="button primary" disabled={tracking.isPending}>
                {tracking.isPending ? 'جارٍ البحث...' : 'متابعة'}
              </button>
            </div>
            <small>لا تشارك هذا الكود إلا مع شخص تثق به.</small>
          </form>
          {tracking.isError && <ErrorState error={tracking.error} />}
          {result && (
            <article className="tracking-result">
              <div className="result-top">
                <span className={`request-status ${result.status}`}>
                  {statusCopy[result.status]?.[0]}
                </span>
                <time>
                  {new Date(result.updatedAt).toLocaleString('ar-EG')}
                </time>
              </div>
              <h2>{statusCopy[result.status]?.[0]}</h2>
              <p>{statusCopy[result.status]?.[1]}</p>
              <div className="pickup-card">
                <span>مركز المساعدة</span>
                <strong>{result.center.name}</strong>
                <p>
                  {result.center.city}، {result.center.governorate}
                </p>
              </div>
            </article>
          )}
        </div>
      </section>
    </>
  );
}
