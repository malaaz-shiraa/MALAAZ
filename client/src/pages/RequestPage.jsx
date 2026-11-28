import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { ErrorState, LoadingState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';

function distanceKm(point, center) {
  const radians = (value) => (value * Math.PI) / 180;
  const earthRadius = 6371;
  const latitudeDelta = radians(center.location.latitude - point.latitude);
  const longitudeDelta = radians(center.location.longitude - point.longitude);
  const value =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(point.latitude)) *
      Math.cos(radians(center.location.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function RequestPage() {
  const { queueSubmission } = useOffline();
  const [text, setText] = useState('');
  const [centerId, setCenterId] = useState('');
  const [formError, setFormError] = useState('');
  const [locationState, setLocationState] = useState('idle');
  const submissionAttempt = useRef(null);
  const centers = useQuery({
    queryKey: ['active-aid-centers'],
    queryFn: () =>
      api.listCenters({ type: 'aid_center', status: 'active', pageSize: 100 }),
  });
  const submission = useMutation({
    async mutationFn(payload) {
      if (navigator.onLine === false) {
        const queued = await queueSubmission(payload);
        return { locallyQueued: true, queued };
      }
      try {
        return await api.submitRequest(payload);
      } catch (error) {
        if (!error.status || error.status === 429 || error.status >= 500) {
          const queued = await queueSubmission(payload);
          return { locallyQueued: true, queued };
        }
        throw error;
      }
    },
  });

  function chooseNearestCenter() {
    if (!navigator.geolocation) {
      setLocationState('unsupported');
      return;
    }
    setLocationState('loading');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const nearest = centers.data?.data.reduce((best, center) => {
          const distance = distanceKm(
            { latitude: coords.latitude, longitude: coords.longitude },
            center,
          );
          return !best || distance < best.distance
            ? { center, distance }
            : best;
        }, null);
        if (nearest) {
          setCenterId(nearest.center.id);
          setLocationState('success');
        } else setLocationState('unavailable');
      },
      () => setLocationState('denied'),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function submit(event) {
    event.preventDefault();
    setFormError('');
    if (!text.trim()) {
      setFormError('اكتب وصفًا موجزًا لاحتياجك.');
      return;
    }
    if (!centerId) {
      setFormError('اختر مركز المساعدة الذي يناسبك.');
      return;
    }
    const normalizedText = text.trim();
    const payloadIdentity = `${centerId}\0${normalizedText}`;
    if (submissionAttempt.current?.payloadIdentity !== payloadIdentity) {
      submissionAttempt.current = {
        payloadIdentity,
        idempotencyKey: generateIdempotencyKey(),
      };
    }
    submission.mutate({
      centerId,
      text: normalizedText,
      idempotencyKey: submissionAttempt.current.idempotencyKey,
    });
  }

  if (submission.isSuccess && submission.data.locallyQueued)
    return (
      <section className="section">
        <div className="container narrow">
          <div className="offline-saved-card">
            <span className="success-icon">⌁</span>
            <span className="eyebrow">محفوظ على هذا الجهاز</span>
            <h1>لم يصل الطلب إلى المنظمة بعد</h1>
            <p>
              سنحاول إرساله عند عودة الاتصال. احتفظ ببيانات هذا المتصفح ولا
              تمسحها قبل ظهور كود المتابعة.
            </p>
            <Link className="button primary" to="/offline-requests">
              مراجعة الطلبات المحفوظة
            </Link>
          </div>
        </div>
      </section>
    );

  if (submission.isSuccess)
    return (
      <section className="section">
        <div className="container narrow">
          <div className="success-card">
            <span className="success-icon">✓</span>
            <span className="eyebrow">تم استلام طلبك</span>
            <h1>احتفظ بكود المتابعة</h1>
            <p>
              هذا الكود هو وسيلتك الوحيدة لمتابعة الطلب. لن نتمكن من استعادته
              لك.
            </p>
            <div className="tracking-code" dir="ltr">
              {submission.data.data.tracking_code}
            </div>
            <button
              className="button primary"
              type="button"
              onClick={() =>
                navigator.clipboard?.writeText(
                  submission.data.data.tracking_code,
                )
              }
            >
              نسخ الكود
            </button>
            <Link className="text-link" to="/track">
              انتقل إلى متابعة الطلب
            </Link>
          </div>
        </div>
      </section>
    );

  return (
    <>
      <PageHeader
        eyebrow="طلب مساعدة"
        title="أخبرنا بما تحتاجه"
        description="اكتب طلبك بالعربية واختر مركزًا نشطًا. لا نطلب اسمك أو رقم هاتفك."
      />
      <section className="section">
        <div className="container request-layout">
          <form className="form-card" onSubmit={submit}>
            <div className="field">
              <label htmlFor="request-text">وصف الاحتياج</label>
              <textarea
                id="request-text"
                rows="7"
                maxLength="5000"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="مثال: نحتاج إلى مياه شرب لخمسة أشخاص..."
              />
              <small>{text.length} / 5000</small>
            </div>
            <div className="field">
              <div className="field-label-row">
                <label htmlFor="center">مركز المساعدة</label>
                <button
                  type="button"
                  className="location-button"
                  onClick={chooseNearestCenter}
                  disabled={centers.isLoading || locationState === 'loading'}
                >
                  ⌖{' '}
                  {locationState === 'loading'
                    ? 'جارٍ التحديد...'
                    : 'حدد أقرب مركز'}
                </button>
              </div>
              {centers.isLoading ? (
                <LoadingState label="جارٍ تحميل المراكز..." />
              ) : centers.isError ? (
                <ErrorState error={centers.error} />
              ) : (
                <select
                  id="center"
                  value={centerId}
                  onChange={(event) => setCenterId(event.target.value)}
                >
                  <option value="">اختر مركزًا يدويًا</option>
                  {centers.data.data.map((center) => (
                    <option key={center.id} value={center.id}>
                      {center.name} - {center.location.city}
                    </option>
                  ))}
                </select>
              )}
              {locationState === 'success' && (
                <small className="success-text">
                  تم اختيار أقرب مركز نشط على جهازك.
                </small>
              )}
              {['denied', 'unsupported', 'unavailable'].includes(
                locationState,
              ) && (
                <small className="warning-text">
                  تعذر استخدام الموقع. يمكنك اختيار المركز يدويًا.
                </small>
              )}
            </div>
            {formError && (
              <div className="alert alert-error" role="alert">
                {formError}
              </div>
            )}
            {submission.isError && <ErrorState error={submission.error} />}
            <button
              className="button primary full"
              disabled={submission.isPending}
            >
              {submission.isPending
                ? 'جارٍ إرسال الطلب...'
                : 'إرسال طلب المساعدة'}
            </button>
          </form>
          <aside className="privacy-card">
            <span className="privacy-shield">◈</span>
            <h2>بيانات أقل، أمان أكبر</h2>
            <ul>
              <li>لا نطلب اسمًا أو رقم هاتف.</li>
              <li>موقعك لا يغادر جهازك.</li>
              <li>نرسل فقط وصف الطلب ومعرّف المركز.</li>
              <li>التصنيف والأولوية توصيات للمنظمة.</li>
            </ul>
          </aside>
        </div>
      </section>
    </>
  );
}
