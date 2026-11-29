import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  CloudOff,
  HandHeart,
  Info,
  LocateFixed,
  MapPin,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api } from '../api/client.js';
import { Alert, ErrorState, LoadingState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { TrackingCodeBox } from '../components/TrackingCode.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { Field } from '../components/ui/Field.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';

const MAX_LENGTH = 5000;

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
  const { queueSubmission, online } = useOffline();
  const [searchParams] = useSearchParams();
  const [text, setText] = useState('');
  const [centerId, setCenterId] = useState(
    () => searchParams.get('center') ?? '',
  );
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
    onError(error) {
      // The center closed after the list was loaded: clear the stale choice
      // and refresh the list so the citizen can pick an open center.
      if (error?.code === 'CENTER_NOT_ELIGIBLE') {
        setCenterId('');
        centers.refetch();
      }
    },
  });

  const centerList = centers.data?.data;
  const selectedCenter = centerList?.find((center) => center.id === centerId);

  // A preselected center from a link is only kept if it is an active aid center.
  useEffect(() => {
    if (centerList && centerId && !selectedCenter) setCenterId('');
  }, [centerList, centerId, selectedCenter]);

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
          <div className="result-card tone-warning" role="status">
            <span className="result-icon" aria-hidden="true">
              <CloudOff />
            </span>
            <span className="eyebrow">محفوظ على هذا الجهاز</span>
            <h1>لم يصل الطلب إلى المنظمة بعد</h1>
            <p>
              سنحاول إرساله عند عودة الاتصال. احتفظ ببيانات هذا المتصفح ولا
              تمسحها قبل ظهور كود المتابعة.
            </p>
            <Alert tone="warning">
              لن يظهر كود المتابعة إلا بعد أن يؤكد الخادم استلام الطلب. راجع
              صفحة الطلبات المحفوظة لمعرفة حالة الإرسال.
            </Alert>
            <div className="result-actions">
              <Link
                className={buttonClass({ variant: 'primary', size: 'lg' })}
                to="/offline-requests"
              >
                مراجعة الطلبات المحفوظة
              </Link>
              <Link className={buttonClass({ size: 'lg' })} to="/guide">
                دليل الطوارئ
              </Link>
            </div>
          </div>
        </div>
      </section>
    );

  if (submission.isSuccess)
    return (
      <section className="section">
        <div className="container narrow">
          <div className="result-card" role="status">
            <span className="result-icon" aria-hidden="true">
              <CircleCheck />
            </span>
            <span className="eyebrow">تم استلام طلبك</span>
            <h1>احتفظ بكود المتابعة</h1>
            <p>
              هذا الكود هو وسيلتك الوحيدة لمتابعة الطلب. لن نتمكن من استعادته
              لك.
            </p>
            <TrackingCodeBox code={submission.data.data.tracking_code} />
            <Alert tone="info">
              اكتب الكود في مكان آمن أو التقط صورة للشاشة. لا تشاركه إلا مع شخص
              تثق به.
            </Alert>
            <Link className="text-link" to="/track">
              انتقل إلى متابعة الطلب
            </Link>
          </div>
        </div>
      </section>
    );

  const remaining = MAX_LENGTH - text.length;

  return (
    <>
      <PageHeader
        eyebrow="طلب مساعدة"
        title="أخبرنا بما تحتاجه"
        description="اكتب طلبك بالعربية واختر مركزًا نشطًا. لا نطلب اسمك أو رقم هاتفك."
        icon={HandHeart}
      />
      <section className="section">
        <div className="container request-layout">
          <form className="form-card" onSubmit={submit} noValidate>
            {!online && (
              <Alert tone="warning" icon={CloudOff} title="أنت غير متصل الآن">
                يمكنك كتابة الطلب، وسيُحفظ على هذا الجهاز فقط. لن يصل إلى المنظمة
                حتى يعود الاتصال ويتم إرساله بنجاح.
              </Alert>
            )}
            <div className="form-step">
              <span className="form-step-index" aria-hidden="true">
                1
              </span>
              <div className="form-step-body">
                <Field
                  label="وصف الاحتياج"
                  htmlFor="request-text"
                  required
                  hint="اذكر نوع المساعدة وعدد الأشخاص إن أمكن. لا تكتب اسمك أو رقم هاتفك."
                >
                  <textarea
                    id="request-text"
                    rows="7"
                    maxLength={MAX_LENGTH}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    placeholder="مثال: نحتاج إلى مياه شرب لخمسة أشخاص..."
                    aria-describedby="request-text-hint request-text-count"
                    aria-invalid={formError && !text.trim() ? true : undefined}
                  />
                </Field>
                <div className="textarea-footer">
                  <span />
                  <span id="request-text-count" className="char-counter">
                    {text.length} / {MAX_LENGTH}
                    {remaining < 200 && (
                      <span className="visually-hidden">
                        {' '}
                        متبقٍ {remaining} حرفًا
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="form-step">
              <span className="form-step-index" aria-hidden="true">
                2
              </span>
              <div className="form-step-body">
                <Field
                  label="مركز المساعدة"
                  htmlFor="center"
                  required
                  action={
                    <button
                      type="button"
                      className="location-button"
                      onClick={chooseNearestCenter}
                      disabled={
                        centers.isLoading || locationState === 'loading'
                      }
                    >
                      <LocateFixed aria-hidden="true" />
                      {locationState === 'loading'
                        ? 'جارٍ التحديد...'
                        : 'حدد أقرب مركز'}
                    </button>
                  }
                >
                  {centers.isLoading ? (
                    <LoadingState label="جارٍ تحميل المراكز..." />
                  ) : centers.isError ? (
                    <ErrorState
                      error={centers.error}
                      onRetry={() => centers.refetch()}
                    />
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
                </Field>
                {locationState === 'success' && (
                  <p className="inline-feedback success-text" role="status">
                    <CircleCheck aria-hidden="true" />
                    تم اختيار أقرب مركز نشط على جهازك.
                  </p>
                )}
                {['denied', 'unsupported', 'unavailable'].includes(
                  locationState,
                ) && (
                  <p className="inline-feedback warning-text" role="status">
                    <TriangleAlert aria-hidden="true" />
                    تعذر استخدام الموقع. يمكنك اختيار المركز يدويًا.
                  </p>
                )}
                {selectedCenter && (
                  <div className="pickup-card">
                    <span className="pickup-card-icon" aria-hidden="true">
                      <MapPin />
                    </span>
                    <div>
                      <span>سيُرسل طلبك إلى</span>
                      <strong>{selectedCenter.name}</strong>
                      <p>
                        {selectedCenter.location.city}،{' '}
                        {selectedCenter.location.governorate}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {formError && (
              <Alert tone="danger" role="alert">
                {formError}
              </Alert>
            )}
            {submission.isError &&
              (submission.error?.code === 'CENTER_NOT_ELIGIBLE' ? (
                <Alert tone="warning" role="alert">
                  المركز الذي اخترته توقف عن استقبال الطلبات قبل قليل. حدّثنا
                  قائمة المراكز؛ اختر مركزًا آخر ثم أرسل الطلب مرة أخرى.
                </Alert>
              ) : (
                <ErrorState error={submission.error} />
              ))}

            <div className="form-submit">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                block
                loading={submission.isPending}
              >
                {submission.isPending
                  ? 'جارٍ إرسال الطلب...'
                  : online
                    ? 'إرسال طلب المساعدة'
                    : 'حفظ الطلب على الجهاز'}
              </Button>
              <p className="form-submit-note">
                {online
                  ? 'بعد الإرسال سيظهر لك كود متابعة. احتفظ به.'
                  : 'سيُرسل الطلب تلقائيًا عند عودة الاتصال، ولن يظهر كود المتابعة قبل ذلك.'}
              </p>
            </div>
          </form>
          <aside className="privacy-card" aria-labelledby="privacy-title">
            <span className="privacy-shield" aria-hidden="true">
              <ShieldCheck />
            </span>
            <h2 id="privacy-title">بيانات أقل، أمان أكبر</h2>
            <ul>
              {[
                'لا نطلب اسمًا أو رقم هاتف.',
                'موقعك لا يغادر جهازك.',
                'نرسل فقط وصف الطلب ومعرّف المركز.',
                'التصنيف والأولوية توصيات للمنظمة.',
              ].map((item) => (
                <li key={item}>
                  <CircleCheck aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <Alert tone="neutral" icon={Info}>
              في حالة الخطر المباشر اتصل بالإسعاف <b dir="ltr">123</b> أو الشرطة{' '}
              <b dir="ltr">122</b>.
            </Alert>
          </aside>
        </div>
      </section>
    </>
  );
}
