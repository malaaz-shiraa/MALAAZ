import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  CircleCheck,
  CloudOff,
  MessageCircleHeart,
  LocateFixed,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { Alert, ErrorState, LoadingState } from '../components/Feedback.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { TrackingCodeBox } from '../components/TrackingCode.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';
import {
  extractPeopleCountFromDescription,
  formatConversationRequest,
  parsePeopleCount,
} from '../chat/conversation.js';
import {
  deleteChatDraft,
  loadChatDraft,
  saveChatDraft,
} from '../chat/draft-store.js';

const MAX_LENGTH = 5000;
const welcome = {
  id: 'welcome',
  role: 'assistant',
  text: 'أهلًا بيك في ملاذ. أنا مساعدك في تقديم طلب المساعدة. احكيلي بهدوء: إيه نوع المساعدة اللي محتاجها؟ ومش محتاج تكتب اسمك أو رقم تليفونك.',
};

function makeMessage(role, text) {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    role,
    text,
  };
}

export function ConversationPage({ embedded = false, onClose }) {
  const { queueSubmission, online } = useOffline();
  const [draftReady, setDraftReady] = useState(false);
  const [draftWarning, setDraftWarning] = useState('');
  const [step, setStep] = useState('describe');
  const [description, setDescription] = useState('');
  const [peopleCount, setPeopleCount] = useState('');
  const [centerId, setCenterId] = useState('');
  const [messages, setMessages] = useState([welcome]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [showReview, setShowReview] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const transcriptEnd = useRef(null);
  const submissionIdentity = useRef(null);

  const centers = useQuery({
    queryKey: ['active-aid-centers'],
    queryFn: api.listActiveAidCenters,
  });
  const centerList = centers.data?.data ?? [];
  const selectedCenter = centerList.find((center) => center.id === centerId);

  useEffect(() => {
    if (centers.isSuccess && step === 'review' && centerId && !selectedCenter) {
      setCenterId('');
      setStep('center');
      setShowReview(false);
      setMessages((current) => [
        ...current,
        makeMessage(
          'assistant',
          'المركز الذي اخترته لم يعد متاحًا. اختار مركزًا نشطًا آخر.',
        ),
      ]);
    }
  }, [centerId, centers.isSuccess, selectedCenter, step]);

  useEffect(() => {
    let active = true;
    loadChatDraft()
      .then((draft) => {
        if (!active || !draft) return;
        setStep(draft.step ?? 'describe');
        setDescription(draft.description ?? '');
        setPeopleCount(draft.peopleCount ?? '');
        setCenterId(draft.centerId ?? '');
        setMessages(
          Array.isArray(draft.messages) && draft.messages.length
            ? draft.messages
            : [welcome],
        );
        setShowReview(draft.step === 'review');
      })
      .catch(() => {
        if (active)
          setDraftWarning('تعذر استعادة المسودة المحفوظة على هذا الجهاز.');
      })
      .finally(() => active && setDraftReady(true));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!draftReady || result) return;
    const timer = window.setTimeout(() => {
      saveChatDraft({
        step,
        description,
        peopleCount,
        centerId,
        messages,
      }).catch(() =>
        setDraftWarning(
          'تعذر حفظ المحادثة على هذا الجهاز. لا تغلق الصفحة قبل إكمال الطلب.',
        ),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [centerId, description, draftReady, messages, peopleCount, result, step]);

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView?.({
      behavior: 'smooth',
      block: 'end',
    });
  }, [messages, showReview]);

  const submissionText = useMemo(
    () => formatConversationRequest(description, peopleCount),
    [description, peopleCount],
  );

  const submission = useMutation({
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
    onSuccess(data) {
      setResult(data);
      deleteChatDraft().catch(() => {});
    },
    onError(error) {
      setSubmitError(error?.message ?? 'تعذر إرسال الطلب. حاول مرة أخرى.');
      if (error?.code === 'CENTER_NOT_ELIGIBLE') {
        setCenterId('');
        setStep('center');
        setShowReview(false);
        centers.refetch();
      }
    },
  });

  function appendExchange(userText, assistantText) {
    setMessages((current) => [
      ...current.slice(-48),
      makeMessage('user', userText),
      makeMessage('assistant', assistantText),
    ]);
  }

  function continueFromDescription(value) {
    const clean = value.trim();
    if (clean.length < 5) {
      setSubmitError('احكي لنا بتفصيل بسيط عن نوع المساعدة المطلوبة.');
      return;
    }
    if (clean.length > MAX_LENGTH) {
      setSubmitError(`الحد الأقصى ${MAX_LENGTH} حرف.`);
      return;
    }
    setDescription(clean);
    setSubmitError('');
    const detectedCount = extractPeopleCountFromDescription(clean);
    if (detectedCount) {
      setPeopleCount(detectedCount);
      appendExchange(
        clean,
        `شكرًا، فهمت إن العدد ${detectedCount} أفراد. اختار مركز المساعدة المناسب من المراكز النشطة المتاحة.`,
      );
      setStep('center');
    } else {
      appendExchange(
        clean,
        'شكرًا إنك وضحت احتياجك. علشان ننقل الطلب بشكل أدق: كام شخص محتاج المساعدة؟ تقدر تكتب العدد أو تختار «مش متأكد».',
      );
      setStep('people');
    }
    setInput('');
  }

  function continueFromPeople(value) {
    const parsed = parsePeopleCount(value);
    if (!parsed.valid) {
      setSubmitError('اكتب عددًا من 1 إلى 500، أو اختر «مش متأكد».');
      return;
    }
    setPeopleCount(parsed.value);
    appendExchange(
      value.trim() || 'مش متأكد',
      'تمام. اختار مركز المساعدة المناسب من المراكز النشطة المتاحة. تقدر تختار يدويًا، وموقعك مش بيتبعت لنا.',
    );
    setInput('');
    setStep('center');
  }

  function chooseNearestCenter() {
    setLocationMessage('');
    if (!navigator.geolocation) {
      setLocationMessage(
        'متصفحك لا يدعم تحديد الموقع. اختار مركزًا من القائمة.',
      );
      return;
    }
    if (!centerList.length) {
      setLocationMessage('لا توجد مراكز نشطة متاحة حاليًا.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const radians = (value) => (value * Math.PI) / 180;
        const distance = (center) => {
          const lat = radians(center.location.latitude - coords.latitude);
          const lon = radians(center.location.longitude - coords.longitude);
          const a =
            Math.sin(lat / 2) ** 2 +
            Math.cos(radians(coords.latitude)) *
              Math.cos(radians(center.location.latitude)) *
              Math.sin(lon / 2) ** 2;
          return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };
        const locatedCenters = centerList.filter(
          (center) =>
            Number.isFinite(center.location?.latitude) &&
            Number.isFinite(center.location?.longitude),
        );
        const nearest = locatedCenters.reduce((best, center) => {
          const km = distance(center);
          return !best || km < best.km ? { center, km } : best;
        }, null);
        if (nearest) chooseCenter(nearest.center);
      },
      (error) =>
        setLocationMessage(
          error.code === 1
            ? 'لم تسمح بالوصول إلى موقعك. اختار المركز يدويًا.'
            : 'تعذر تحديد موقعك الآن. اختار المركز يدويًا.',
        ),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function chooseCenter(center) {
    setCenterId(center.id);
    appendExchange(
      center.name,
      'راجع ملخص طلبك قبل الإرسال. تقدر ترجع وتعدّل أي معلومة. مش هنرسل الطلب إلا بعد تأكيدك.',
    );
    setStep('review');
    setShowReview(true);
  }

  function sendMessage(event) {
    event.preventDefault();
    setSubmitError('');
    if (step === 'describe') continueFromDescription(input);
    else if (step === 'people') continueFromPeople(input);
  }

  function editStep(target) {
    setShowReview(false);
    setSubmitError('');
    if (target === 'describe') {
      setStep('describe');
      setInput(description);
      setMessages((current) => [
        ...current,
        makeMessage('assistant', 'أكيد، عدّل وصف احتياجك واكتب النسخة الصحيحة.'),
      ]);
    } else if (target === 'people') {
      setStep('people');
      setInput(peopleCount);
      setMessages((current) => [
        ...current,
        makeMessage('assistant', 'ما عدد الأشخاص المحتاجين للمساعدة؟'),
      ]);
    } else {
      setStep('center');
      setMessages((current) => [
        ...current,
        makeMessage('assistant', 'اختار مركزًا نشطًا من القائمة.'),
      ]);
    }
  }

  function confirmSubmission() {
    if (!selectedCenter || !submissionText) return;
    const identity = `${centerId}\0${submissionText}`;
    if (submissionIdentity.current?.identity !== identity) {
      submissionIdentity.current = { identity, key: generateIdempotencyKey() };
    }
    setSubmitError('');
    submission.mutate({
      centerId,
      text: submissionText,
      idempotencyKey: submissionIdentity.current.key,
    });
  }

  async function clearDraft() {
    await deleteChatDraft().catch(() => {});
    setStep('describe');
    setDescription('');
    setPeopleCount('');
    setCenterId('');
    setInput('');
    setMessages([welcome]);
    setShowReview(false);
    setSubmitError('');
    submissionIdentity.current = null;
    setDraftWarning('');
  }

  if (!draftReady)
    return (
      <div className={embedded ? 'chat-embedded-loading' : 'section'}>
        <div className={embedded ? '' : 'container narrow'}>
          <LoadingState />
        </div>
      </div>
    );

  if (result?.locallyQueued) {
    return (
      <section className={`section ${embedded ? 'chat-embedded-result' : ''}`}>
        <div className={embedded ? '' : 'container narrow'}>
          <div className="result-card tone-warning" role="status">
            <span className="result-icon">
              <CloudOff />
            </span>
            <span className="eyebrow">محفوظ على هذا الجهاز</span>
            <h1>طلبك جاهز للإرسال عند عودة الاتصال</h1>
            <p>
              حفظنا الطلب على جهازك، لكنه لم يصل إلى المنظمة بعد. افتح صفحة
              الطلبات المحفوظة لمتابعة المزامنة.
            </p>
            <Link
              className={buttonClass({ variant: 'primary', size: 'lg' })}
              to="/offline-requests"
            >
              مراجعة الطلبات المحفوظة
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (result) {
    return (
      <section className={`section ${embedded ? 'chat-embedded-result' : ''}`}>
        <div className={embedded ? '' : 'container narrow'}>
          <div className="result-card" role="status">
            <span className="result-icon">
              <CircleCheck />
            </span>
            <span className="eyebrow">تم استلام طلبك</span>
            <h1>احتفظ بكود المتابعة</h1>
            {result.data.urgent && (
              <Alert
                tone="danger"
                role="alert"
                title="إذا كانت الحالة خطرة الآن"
              >
                اتصل بالإسعاف فورًا على <a href="tel:123">123</a>. وصل طلبك، لكن
                الاستجابة قد تستغرق وقتًا.
              </Alert>
            )}
            <TrackingCodeBox code={result.data.tracking_code} />
            <p>لن نتمكن من استعادة كود المتابعة لك. احتفظ به في مكان آمن.</p>
            <Link
              className={buttonClass({ variant: 'primary', size: 'lg' })}
              to="/track"
            >
              متابعة الطلب
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <>
      {!embedded && (
        <section className="page-header">
          <div className="container">
            <div className="page-header-inner">
              <span className="page-header-icon">
                <MessageCircleHeart />
              </span>
              <div className="page-header-copy">
                <span className="eyebrow">مساعد ملاذ</span>
                <h1>خلّينا نفهم احتياجك سوا</h1>
                <p>
                  محادثة قصيرة تساعدك تجهّز طلب المساعدة. تقدر تراجع كل حاجة قبل
                  الإرسال.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}
      <section className={embedded ? 'chat-embedded-content' : 'section'}>
        <div
          className={
            embedded ? 'chat-embedded-grid' : 'container chat-page-grid'
          }
        >
          <div
            className={`chat-card ${embedded ? 'chat-card-embedded' : ''}`}
            dir="rtl"
          >
            <div className="chat-topbar">
              <span className="chat-avatar">
                <MessageCircleHeart aria-hidden="true" />
              </span>
              <div>
                <strong>مساعد ملاذ</strong>
                <small>
                  {online
                    ? 'متاح للمساعدة'
                    : 'أنت غير متصل — المسودة محفوظة على جهازك'}
                </small>
              </div>
              <div className="chat-topbar-actions">
                <Button
                  variant="ghost"
                  onClick={clearDraft}
                  icon={Trash2}
                  disabled={submission.isPending}
                >
                  مسح المحادثة
                </Button>
                {embedded && (
                  <Button
                    variant="ghost"
                    icon={X}
                    onClick={onClose}
                    aria-label="إغلاق مساعد ملاذ"
                  />
                )}
              </div>
            </div>
            {!online && (
              <Alert tone="warning" icon={CloudOff}>
                تقدر تكمل المحادثة التجريبية إذا كانت المراكز محفوظة على جهازك.
                عند التأكيد سيُحفظ الطلب محليًا حتى يعود الاتصال.
              </Alert>
            )}
            {draftWarning && <Alert tone="warning">{draftWarning}</Alert>}
            <div
              className="chat-transcript"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`chat-message chat-message-${message.role}`}
                >
                  <span className="chat-message-label">
                    {message.role === 'assistant' ? 'مساعد ملاذ' : 'أنت'}
                  </span>
                  <p>{message.text}</p>
                </div>
              ))}
              {step === 'center' && (
                <div className="chat-center-options">
                  {centers.isLoading && <LoadingState />}
                  {!centers.isLoading &&
                    !centers.isError &&
                    centerList.length > 0 && (
                      <Button
                        variant="secondary"
                        icon={LocateFixed}
                        onClick={chooseNearestCenter}
                      >
                        تحديد أقرب مركز باستخدام موقعي
                      </Button>
                    )}
                  {locationMessage && (
                    <Alert tone="warning">{locationMessage}</Alert>
                  )}
                  {centers.isError && (
                    <ErrorState
                      message="تعذر تحميل المراكز النشطة. حاول إعادة التحميل أو استخدم النموذج العادي."
                      onRetry={() => centers.refetch()}
                    />
                  )}
                  {!centers.isLoading &&
                    !centers.isError &&
                    centerList.map((center) => (
                      <button
                        type="button"
                        key={center.id}
                        className={`chat-center-option ${centerId === center.id ? 'is-selected' : ''}`}
                        onClick={() => chooseCenter(center)}
                      >
                        <span>
                          <strong>{center.name}</strong>
                          <small>
                            {center.area ?? center.address ?? 'مركز مساعدة'}
                          </small>
                        </span>
                        {centerId === center.id && <Check aria-hidden="true" />}
                      </button>
                    ))}
                  {!centers.isLoading &&
                    !centers.isError &&
                    centerList.length === 0 && (
                      <Alert tone="warning">
                        لا توجد مراكز مساعدة نشطة حاليًا.
                      </Alert>
                    )}
                </div>
              )}
              {showReview && selectedCenter && (
                <div className="chat-review">
                  <h2>مراجعة الطلب</h2>
                  <div className="chat-review-row">
                    <span>وصف الاحتياج</span>
                    <p>{description}</p>
                    <button type="button" onClick={() => editStep('describe')}>
                      تعديل
                    </button>
                  </div>
                  <div className="chat-review-row">
                    <span>عدد الأشخاص</span>
                    <p>{peopleCount || 'غير محدد'}</p>
                    <button type="button" onClick={() => editStep('people')}>
                      تعديل
                    </button>
                  </div>
                  <div className="chat-review-row">
                    <span>مركز المساعدة</span>
                    <p>{selectedCenter.name}</p>
                    <button type="button" onClick={() => editStep('center')}>
                      تعديل
                    </button>
                  </div>
                  <Alert tone="neutral" icon={ShieldCheck}>
                    لن نطلب اسمك أو رقم هاتفك. موقعك لا يغادر جهازك. التصنيف
                    والأولوية توصيات وليست قرارًا آليًا.
                  </Alert>
                  {submitError && <Alert tone="danger">{submitError}</Alert>}
                  <Button
                    variant="primary"
                    size="lg"
                    block
                    loading={submission.isPending}
                    onClick={confirmSubmission}
                  >
                    تأكيد وإرسال الطلب
                  </Button>
                </div>
              )}
              <div ref={transcriptEnd} />
            </div>
            {(step === 'describe' || step === 'people') && (
              <>
                {submitError && (
                  <div className="chat-inline-error" role="alert">
                    {submitError}
                  </div>
                )}
                {step === 'people' && (
                  <div className="chat-quick-replies">
                    <button
                      type="button"
                      onClick={() => continueFromPeople('مش متأكد')}
                    >
                      مش متأكد
                    </button>
                  </div>
                )}
                <form className="chat-composer" onSubmit={sendMessage}>
                  <label className="visually-hidden" htmlFor="chat-input">
                    {step === 'describe' ? 'وصف احتياجك' : 'عدد الأشخاص'}
                  </label>
                  {step === 'describe' ? (
                    <textarea
                      id="chat-input"
                      rows="3"
                      maxLength={MAX_LENGTH}
                      value={input}
                      onChange={(event) => {
                        setInput(event.target.value);
                        setSubmitError('');
                      }}
                      placeholder="اكتب رسالتك هنا..."
                    />
                  ) : (
                    <input
                      id="chat-input"
                      inputMode="numeric"
                      value={input}
                      onChange={(event) => {
                        setInput(event.target.value);
                        setSubmitError('');
                      }}
                      placeholder="مثال: 5 أو مش متأكد"
                    />
                  )}
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!input.trim()}
                    icon={Send}
                  >
                    إرسال
                  </Button>
                </form>
              </>
            )}
            <div className="chat-footer">
              <span>
                مساعد ملاذ — نسخة تجريبية موجهة، لم يُربط نموذج المحادثة بعد.
              </span>
              <Link to="/request">
                النموذج العادي <ArrowLeft size={15} />
              </Link>
            </div>
          </div>
          {!embedded && (
            <aside className="chat-side-note">
              <ShieldCheck aria-hidden="true" />
              <h2>خصوصيتك مهمة</h2>
              <p>
                اكتب الاحتياج فقط. لا تضف اسمك أو رقم هاتفك أو بيانات تعريفية
                غير ضرورية.
              </p>
              <p>
                تُحفظ مسودة المحادثة على هذا الجهاز لمدة تصل إلى 24 ساعة، ويمكنك
                مسحها في أي وقت.
              </p>
              <Link to="/request">تفضّل تعبئة النموذج؟</Link>
            </aside>
          )}
        </div>
      </section>
    </>
  );
}
