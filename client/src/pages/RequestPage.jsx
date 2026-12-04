import { useMutation, useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  CloudOff,
  HandHeart,
  Info,
  LocateFixed,
  MapPin,
  MessageCircleHeart,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { api } from '../api/client.js';
import { Alert, ErrorState, LoadingState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { emergencyNumbers } from '../components/EmergencyNumbers.jsx';
import { TrackingCodeBox } from '../components/TrackingCode.jsx';
import { TriageNotice } from '../components/TriageNotice.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { formatNumber } from '../lib/format.js';
import { Field } from '../components/ui/Field.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';
import { openCitizenChat } from '../chat/widget-events.js';

// Starters only fill an empty field; the citizen edits the rest. They show
// the useful details (need, number of people) without asking for identity.
// Advisory for requests the assessment marks urgent (Egyptian demo context).
const AMBULANCE = emergencyNumbers.find(
  (item) => item.label === 'الإسعاف',
).number;

const REQUEST_EXAMPLES = [
  { label: 'مياه', text: 'نحتاج مياه شرب، وعددنا ' },
  { label: 'طعام', text: 'نحتاج طعامًا، وعددنا ' },
  { label: 'علاج', text: 'نحتاج دواءً أو علاجًا لـ' },
  { label: 'مأوى', text: 'نحتاج مكانًا آمنًا للمبيت، وعددنا ' },
];

const MAX_LENGTH = 5000;

const locationMessages = {
  denied:
    'لم يُسمح بالوصول إلى الموقع. اختر المركز من القائمة، أو اسمح بالموقع من إعدادات المتصفح ثم حاول مجددًا.',
  unavailable:
    'تعذر تحديد موقعك الآن، وقد تكون خدمة الموقع متوقفة على جهازك. اختر المركز من القائمة.',
  timeout:
    'استغرق تحديد الموقع وقتًا طويلًا. حاول مرة أخرى أو اختر المركز من القائمة.',
  unsupported: 'متصفحك لا يدعم تحديد الموقع. اختر المركز من القائمة.',
  'no-centers': 'لا توجد مراكز تعمل الآن لحساب الأقرب.',
};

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
  // Only the computed distance is kept; coordinates never leave the callback.
  const [nearestKm, setNearestKm] = useState(null);
  const submissionAttempt = useRef(null);
  const centers = useQuery({
    queryKey: ['active-aid-centers'],
    queryFn: api.listActiveAidCenters,
  });
  const submission = useMutation({
    // Must run while offline: it saves the request on the device itself.
    networkMode: 'always',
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
  // No verified aid center is available: the request is received for triage
  // by MALAZ staff (disclosed below), never routed to a placeholder.
  const triage = centers.isSuccess && (centerList?.length ?? 0) === 0;

  // A preselected center from a link is only kept if it is an active aid center.
  useEffect(() => {
    if (centerList && centerId && !selectedCenter) setCenterId('');
  }, [centerList, centerId, selectedCenter]);

  // GPS is read once, used in memory to rank the already-loaded centers, and
  // discarded. Only `center_id` is ever submitted.
  function chooseNearestCenter() {
    if (!navigator.geolocation) {
      setLocationState('unsupported');
      return;
    }
    if (!centerList?.length) {
      setLocationState('no-centers');
      return;
    }
    setLocationState('loading');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const nearest = centerList.reduce((best, center) => {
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
          setNearestKm(Math.max(0.1, Math.round(nearest.distance * 10) / 10));
          setLocationState('success');
        } else setLocationState('no-centers');
      },
      (error) => {
        setNearestKm(null);
        setLocationState(
          error?.code === 1
            ? 'denied'
            : error?.code === 3
              ? 'timeout'
              : 'unavailable',
        );
      },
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
    if (!centerId && !triage) {
      setFormError(
        centers.isSuccess
          ? 'اختر مركز المساعدة الذي يناسبك.'
          : 'انتظر حتى تُحمَّل قائمة المراكز، ثم أرسل الطلب.',
      );
      return;
    }
    const routedCenterId = triage ? null : centerId;
    const normalizedText = text.trim();
    const payloadIdentity = `${routedCenterId ?? 'triage'}\0${normalizedText}`;
    if (submissionAttempt.current?.payloadIdentity !== payloadIdentity) {
      submissionAttempt.current = {
        payloadIdentity,
        idempotencyKey: generateIdempotencyKey(),
      };
    }
    submission.mutate({
      centerId: routedCenterId,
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
            {submission.data.data.urgent && (
              <Alert
                tone="danger"
                role="alert"
                title="إذا كانت الحالة خطرة الآن"
              >
                اتصل بالإسعاف فورًا على{' '}
                <a href={`tel:${AMBULANCE}`} className="tabular">
                  {AMBULANCE}
                </a>
                . وصل طلبك إلى المنظمة، لكن الاستجابة قد تستغرق وقتًا.
              </Alert>
            )}
            {submission.data.data.pending_triage && (
              <TriageNotice variant="after" />
            )}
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
        description={
          triage
            ? 'اكتب طلبك بالعربية، وسيراجعه فريق ملاذ ويحيله إلى مركز مساعدة. لا نطلب اسمك أو رقم هاتفك.'
            : 'اكتب طلبك بالعربية واختر مركزًا نشطًا. لا نطلب اسمك أو رقم هاتفك.'
        }
        icon={HandHeart}
      />
      <div className="container request-chat-alternative">
        <MessageCircleHeart aria-hidden="true" />
        <span>تفضّل تحكي احتياجك بدل الكتابة في النموذج؟</span>
        <button
          type="button"
          className="request-chat-trigger"
          onClick={openCitizenChat}
        >
          تحدث مع مساعد ملاذ
        </button>
      </div>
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
                  {text.trim() === '' ? (
                    <div
                      className="example-chips"
                      role="group"
                      aria-label="أمثلة للبدء"
                    >
                      <span className="example-chips-label">ابدأ بمثال:</span>
                      {REQUEST_EXAMPLES.map(({ label, text: example }) => (
                        <button
                          key={label}
                          type="button"
                          className="example-chip"
                          onClick={() => {
                            setText(example);
                            // Caret at the end, ready to type the details.
                            requestAnimationFrame(() => {
                              const field =
                                document.getElementById('request-text');
                              field?.focus();
                              field?.setSelectionRange(
                                example.length,
                                example.length,
                              );
                            });
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span />
                  )}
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
              {triage ? (
                <div className="form-step-body">
                  <TriageNotice />
                </div>
              ) : (
                <div className="form-step-body">
                  <div className="locate-panel">
                    <div className="locate-panel-copy">
                      <strong>أسرع طريقة: أقرب مركز يعمل الآن</strong>
                      <p id="locate-why">
                        نستخدم موقعك على جهازك فقط لحساب أقرب مركز. لا يُرسل
                        الموقع إلى الخادم ولا يُحفظ. سيطلب المتصفح إذنك.
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="lg"
                      block
                      icon={LocateFixed}
                      onClick={chooseNearestCenter}
                      loading={locationState === 'loading'}
                      disabled={centers.isLoading || centers.isError}
                      aria-describedby="locate-why"
                    >
                      {locationState === 'loading'
                        ? 'جارٍ تحديد موقعك…'
                        : locationState === 'success'
                          ? 'حدد أقرب مركز مرة أخرى'
                          : 'حدد أقرب مركز متاح'}
                    </Button>
                    <div aria-live="polite">
                      {locationState === 'success' && (
                        <p className="inline-feedback success-text">
                          <CircleCheck aria-hidden="true" />
                          تم اختيار أقرب مركز نشط على جهازك.
                        </p>
                      )}
                      {locationMessages[locationState] && (
                        <p className="inline-feedback warning-text">
                          <TriangleAlert aria-hidden="true" />
                          {locationMessages[locationState]}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="or-divider">
                    <span>أو اختر مركزًا بنفسك</span>
                  </div>

                  <Field label="مركز المساعدة" htmlFor="center" required>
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
                        onChange={(event) => {
                          setCenterId(event.target.value);
                          setNearestKm(null);
                          if (locationState === 'success')
                            setLocationState('idle');
                        }}
                      >
                        <option value="">اختر مركزًا من القائمة</option>
                        {centers.data.data.map((center) => (
                          <option key={center.id} value={center.id}>
                            {center.name} - {center.location.city}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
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
                          {nearestKm !== null &&
                            ` · نحو ${formatNumber(nearestKm)} كم من موقعك`}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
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
                'نرسل فقط وصف الطلب ومعرّف المركز إن اخترته.',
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
