import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CloudOff,
  Droplets,
  FileText,
  HeartPulse,
  House,
  LocateFixed,
  MessageCircleHeart,
  MoreVertical,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { api } from '../api/client.js';
import {
  ChatChips,
  ChatComposer,
  TypingIndicator,
} from '../components/chat/ChatControls.jsx';
import { Alert, ErrorState } from '../components/Feedback.jsx';
import { Button, buttonClass, Spinner } from '../components/ui/Button.jsx';
import { Menu, Select } from '../components/ui/Dropdown.jsx';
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

// Guided citizen conversation (deterministic, no AI model): it collects a
// description, an optional people count and a center, shows a review, and
// submits through the existing request API exactly once.

const MAX_LENGTH = 5000;
const welcome = {
  id: 'welcome',
  role: 'assistant',
  text: 'أهلًا بيك في ملاذ. احكيلي باختصار: محتاج مساعدة في إيه؟',
};

const NEED_STARTERS = [
  { id: 'water', label: 'مياه شرب', icon: Droplets, text: 'محتاجين مياه شرب' },
  { id: 'food', label: 'أكل', icon: Utensils, text: 'محتاجين أكل' },
  {
    id: 'medical',
    label: 'علاج أو دواء',
    icon: HeartPulse,
    text: 'محتاجين علاج أو دواء',
  },
  { id: 'shelter', label: 'مكان نقعد فيه', icon: House, text: 'محتاجين مأوى' },
];
const PEOPLE_CHIPS = [
  { id: '1', label: 'شخص واحد', value: '1' },
  { id: '2', label: '2', value: '2' },
  { id: '3', label: '3', value: '3' },
  { id: '4', label: '4', value: '4' },
  { id: '5', label: '5', value: '5' },
  { id: 'unknown', label: 'مش متأكد', value: '' },
];

const COPY = {
  askPeople:
    'تمام، وصلتني. كام شخص محتاج المساعدة؟ لو مش متأكد عادي، تقدر تتخطى السؤال.',
  askCenter: 'تمام. فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.',
  review: 'راجع طلبك قبل ما نبعته. تقدر تعدّل أي حاجة، ومش هيتبعت غير لما تأكد.',
  editDescription: 'اكتب وصف احتياجك من جديد.',
  editPeople: 'كام شخص محتاج المساعدة؟',
  editCenter: 'اختار المركز المناسب.',
  centerGone: 'المركز اللي اخترته مبقاش متاح. اختار مركز تاني.',
  shortDescription: 'اكتب تفاصيل أكتر شوية علشان نفهم احتياجك.',
  badCount: 'اكتب عدد من 1 لـ 500، أو اختار «مش متأكد».',
};

function makeMessage(role, text) {
  return {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    role,
    text,
  };
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function centerPlace(center) {
  const { city, governorate } = center.location ?? {};
  return (
    [city, governorate].filter(Boolean).join('، ') ||
    center.area ||
    center.address ||
    'مركز مساعدة'
  );
}

export function ConversationPage({
  embedded = false,
  active = true,
  minimized = false,
  onClose,
  onMinimize,
  onRestore,
}) {
  const { queueSubmission, online } = useOffline();
  const navigate = useNavigate();
  const [draftReady, setDraftReady] = useState(false);
  const [draftWarning, setDraftWarning] = useState('');
  const [step, setStep] = useState('describe');
  const [description, setDescription] = useState('');
  const [peopleCount, setPeopleCount] = useState('');
  const [centerId, setCenterId] = useState('');
  const [messages, setMessages] = useState([welcome]);
  const [input, setInput] = useState('');
  const [result, setResult] = useState(null);
  const [inputError, setInputError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [showReview, setShowReview] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [locating, setLocating] = useState(false);
  const transcriptRef = useRef(null);
  const followRef = useRef(true);
  const composerRef = useRef(null);
  const reviewHeadingRef = useRef(null);
  const submissionIdentity = useRef(null);
  const submittingRef = useRef(false);

  const centers = useQuery({
    queryKey: ['active-aid-centers'],
    queryFn: api.listActiveAidCenters,
  });
  const centerList = useMemo(() => centers.data?.data ?? [], [centers.data]);
  const selectedCenter = centerList.find((center) => center.id === centerId);
  const centerOptions = useMemo(
    () =>
      centerList.map((center) => ({
        value: center.id,
        label: center.name,
        description: centerPlace(center),
      })),
    [centerList],
  );

  useEffect(() => {
    if (centers.isSuccess && step === 'review' && centerId && !selectedCenter) {
      setCenterId('');
      setStep('center');
      setShowReview(false);
      setMessages((current) => [
        ...current,
        makeMessage('assistant', COPY.centerGone),
      ]);
    }
  }, [centerId, centers.isSuccess, selectedCenter, step]);

  useEffect(() => {
    let alive = true;
    loadChatDraft()
      .then((draft) => {
        if (!alive || !draft) return;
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
        if (alive)
          setDraftWarning('تعذر استعادة المسودة المحفوظة على هذا الجهاز.');
      })
      .finally(() => alive && setDraftReady(true));
    return () => {
      alive = false;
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
    onSettled() {
      submittingRef.current = false;
    },
  });

  // Follow new messages only while the reader is at (or near) the bottom,
  // or right after the citizen acted, so manual scrolling is never hijacked.
  useEffect(() => {
    const transcript = transcriptRef.current;
    if (!transcript || !followRef.current) return;
    if (typeof transcript.scrollTo === 'function') {
      transcript.scrollTo({
        top: transcript.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    } else {
      transcript.scrollTop = transcript.scrollHeight;
    }
  }, [
    messages,
    showReview,
    step,
    submission.isPending,
    centers.isLoading,
    inputError,
  ]);

  // Desktop: put the cursor in the composer when the panel opens. Touch
  // devices are left alone so the keyboard does not cover the conversation.
  useEffect(() => {
    if (!embedded || !active || minimized || !draftReady) return;
    const finePointer =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: fine)').matches;
    if (finePointer) composerRef.current?.focus({ preventScroll: true });
  }, [active, draftReady, embedded, minimized]);

  function onTranscriptScroll(event) {
    const element = event.currentTarget;
    followRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 96;
  }

  function appendExchange(userText, assistantText) {
    followRef.current = true;
    setMessages((current) => [
      ...current.slice(-48),
      makeMessage('user', userText),
      makeMessage('assistant', assistantText),
    ]);
  }

  function continueFromDescription(value) {
    const clean = value.trim();
    if (clean.length < 5) {
      setInputError(COPY.shortDescription);
      return;
    }
    if (clean.length > MAX_LENGTH) {
      setInputError(`الحد الأقصى ${MAX_LENGTH} حرف.`);
      return;
    }
    setDescription(clean);
    setInputError('');
    const detectedCount = extractPeopleCountFromDescription(clean);
    if (detectedCount) {
      setPeopleCount(detectedCount);
      appendExchange(
        clean,
        `تمام، فهمت إنكم ${detectedCount} أفراد. فاضل خطوة واحدة: اختار مركز المساعدة اللي يناسبك.`,
      );
      setStep('center');
    } else {
      appendExchange(clean, COPY.askPeople);
      setStep('people');
    }
    setInput('');
  }

  function continueFromPeople(value, shown) {
    const parsed = parsePeopleCount(value);
    if (!parsed.valid) {
      setInputError(COPY.badCount);
      return;
    }
    setInputError('');
    setPeopleCount(parsed.value);
    appendExchange(shown ?? (value.trim() || 'مش متأكد'), COPY.askCenter);
    setInput('');
    setStep('center');
  }

  function sendMessage(value) {
    setSubmitError('');
    if (step === 'describe') continueFromDescription(value);
    else if (step === 'people') continueFromPeople(value);
  }

  function pickStarter(chip) {
    setInput(`${chip.text} `);
    setInputError('');
    composerRef.current?.focus();
  }

  function pickPeople(chip) {
    continueFromPeople(chip.value, chip.label);
  }

  function chooseNearestCenter() {
    setLocationMessage('');
    if (!navigator.geolocation) {
      setLocationMessage(
        'جهازك مش بيدعم تحديد الموقع. اختار المركز من القائمة.',
      );
      return;
    }
    if (!centerList.length) {
      setLocationMessage('مفيش مراكز نشطة متاحة دلوقتي.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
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
      (error) => {
        setLocating(false);
        setLocationMessage(
          error.code === 1
            ? 'مسمحتش بالوصول لموقعك. اختار المركز من القائمة.'
            : 'معرفناش نحدد موقعك دلوقتي. اختار المركز من القائمة.',
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function chooseCenter(center) {
    setCenterId(center.id);
    setLocationMessage('');
    appendExchange(center.name, COPY.review);
    setStep('review');
    setShowReview(true);
    window.setTimeout(
      () => reviewHeadingRef.current?.focus({ preventScroll: true }),
      0,
    );
  }

  function editStep(target) {
    setShowReview(false);
    setSubmitError('');
    setInputError('');
    followRef.current = true;
    if (target === 'describe') {
      setStep('describe');
      setInput(description);
      setMessages((current) => [
        ...current,
        makeMessage('assistant', COPY.editDescription),
      ]);
    } else if (target === 'people') {
      setStep('people');
      setInput(peopleCount);
      setMessages((current) => [
        ...current,
        makeMessage('assistant', COPY.editPeople),
      ]);
    } else {
      setStep('center');
      setMessages((current) => [
        ...current,
        makeMessage('assistant', COPY.editCenter),
      ]);
    }
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }

  function confirmSubmission() {
    // One submission at a time: a double click or a repeated key press while
    // the request is in flight is ignored. A retry after a failure reuses the
    // same idempotency key, so the server never creates a duplicate.
    if (submittingRef.current || submission.isPending) return;
    if (!selectedCenter || !submissionText) return;
    const identity = `${centerId}\0${submissionText}`;
    if (submissionIdentity.current?.identity !== identity) {
      submissionIdentity.current = { identity, key: generateIdempotencyKey() };
    }
    submittingRef.current = true;
    followRef.current = true;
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
    setInputError('');
    setLocationMessage('');
    submissionIdentity.current = null;
    setDraftWarning('');
    setResult(null);
    submission.reset();
    followRef.current = true;
  }

  const menuItems = [
    {
      id: 'restart',
      label: 'مسح المحادثة والبدء من جديد',
      icon: RotateCcw,
      tone: 'danger',
      disabled: submission.isPending,
      onSelect: clearDraft,
    },
    {
      id: 'form',
      label: 'استخدام النموذج العادي',
      icon: FileText,
      onSelect: () => {
        navigate('/request');
        onClose?.();
      },
    },
  ];

  const header = (
    <div className="chat-topbar">
      {/* When minimized, clicking the bar restores it (the expand button
          below is the keyboard-accessible control). */}
      <div
        className="chat-identity"
        onClick={minimized ? onRestore : undefined}
      >
        <span className="chat-avatar">
          <MessageCircleHeart aria-hidden="true" />
        </span>
        <span className="chat-identity-text">
          <strong>مساعد ملاذ</strong>
          <small className={online ? 'is-available' : 'is-offline'}>
            <span className="chat-status-dot" aria-hidden="true" />
            {online
              ? 'محادثة موجّهة · متاحة'
              : 'غير متصل · المسودة محفوظة على جهازك'}
          </small>
        </span>
      </div>
      <div className="chat-topbar-actions">
        {!minimized && (
          <Menu
            label="خيارات المحادثة"
            icon={MoreVertical}
            items={menuItems}
            align="end"
          />
        )}
        {embedded && (
          <Button
            variant="ghost"
            icon={minimized ? ChevronUp : ChevronDown}
            onClick={minimized ? onRestore : onMinimize}
            aria-label={minimized ? 'توسيع المحادثة' : 'تصغير المحادثة'}
          />
        )}
        {embedded && (
          <Button
            variant="ghost"
            icon={X}
            onClick={onClose}
            aria-label="إغلاق المحادثة"
          />
        )}
      </div>
    </div>
  );

  if (!draftReady)
    return (
      <div className={embedded ? 'chat-embedded-loading' : 'section'}>
        <div className={embedded ? '' : 'container narrow'}>
          <Spinner />
          <span>جارٍ فتح المحادثة…</span>
        </div>
      </div>
    );

  if (result) {
    const queued = result.locallyQueued;
    return (
      <div
        className={embedded ? 'chat-card chat-card-embedded' : 'section'}
        dir="rtl"
      >
        {embedded && header}
        <section className={embedded ? 'chat-embedded-result' : ''}>
          <div className={embedded ? '' : 'container narrow'}>
            {queued ? (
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
            ) : (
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
                    اتصل بالإسعاف فورًا على <a href="tel:123">123</a>. وصل طلبك،
                    لكن الاستجابة قد تستغرق وقتًا.
                  </Alert>
                )}
                <TrackingCodeBox code={result.data.tracking_code} />
                <p>
                  لن نتمكن من استعادة كود المتابعة لك. احتفظ به في مكان آمن.
                </p>
                <Link
                  className={buttonClass({ variant: 'primary', size: 'lg' })}
                  to="/track"
                >
                  متابعة الطلب
                </Link>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  const composing = step === 'describe' || step === 'people';
  const lastIndex = messages.length - 1;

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
            {header}
            {!online && (
              <Alert tone="warning" icon={CloudOff}>
                تقدر تكمل المحادثة لو المراكز محفوظة على جهازك. عند التأكيد
                هيتحفظ الطلب على الجهاز لحد ما الاتصال يرجع.
              </Alert>
            )}
            {draftWarning && <Alert tone="warning">{draftWarning}</Alert>}
            <div
              className="chat-transcript"
              ref={transcriptRef}
              onScroll={onTranscriptScroll}
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-label="المحادثة"
            >
              <div className="chat-intro">
                <span className="chat-intro-avatar" aria-hidden="true">
                  <MessageCircleHeart />
                </span>
                <strong>مساعد ملاذ</strong>
                <p>
                  بيساعدك تجهّز طلب مساعدة خطوة بخطوة. مش موظف ومش ذكاء اصطناعي،
                  وإنت اللي بتأكد الطلب قبل ما يتبعت.
                </p>
                <span className="chat-intro-privacy">
                  <ShieldCheck aria-hidden="true" />
                  مش محتاج اسمك أو رقمك، وموقعك ما بيتبعتش.
                </span>
              </div>
              {messages.map((message, index) => {
                const previous = messages[index - 1];
                const grouped = previous?.role === message.role;
                return (
                  <div
                    key={message.id}
                    className={[
                      'chat-message',
                      `chat-message-${message.role}`,
                      grouped && 'is-grouped',
                      index === lastIndex && 'is-latest',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <span className="chat-message-label visually-hidden">
                      {message.role === 'assistant' ? 'مساعد ملاذ:' : 'أنت:'}
                    </span>
                    <p dir="auto">{message.text}</p>
                  </div>
                );
              })}
              {step === 'center' && (
                <div className="chat-step-card chat-center-step">
                  {centers.isLoading && (
                    <TypingIndicator label="بنجهّز قائمة المراكز…" />
                  )}
                  {centers.isError && (
                    <ErrorState
                      message="تعذر تحميل المراكز النشطة. حاول تاني أو استخدم النموذج العادي."
                      onRetry={() => centers.refetch()}
                    />
                  )}
                  {centers.isSuccess && centerList.length === 0 && (
                    <Alert tone="warning">مفيش مراكز مساعدة نشطة دلوقتي.</Alert>
                  )}
                  {centers.isSuccess && centerList.length > 0 && (
                    <>
                      <Select
                        id="chat-center"
                        label="مركز المساعدة"
                        placeholder="اختار من المراكز النشطة"
                        value={centerId}
                        options={centerOptions}
                        onChange={(value) => {
                          const center = centerList.find(
                            (item) => item.id === value,
                          );
                          if (center) chooseCenter(center);
                        }}
                      />
                      <button
                        type="button"
                        className="chat-chip chat-chip-action"
                        onClick={chooseNearestCenter}
                        disabled={locating}
                      >
                        {locating ? (
                          <Spinner />
                        ) : (
                          <LocateFixed aria-hidden="true" />
                        )}
                        أقرب مركز لموقعي
                      </button>
                      <small className="chat-step-note">
                        موقعك بيتستخدم على جهازك بس لاختيار الأقرب.
                      </small>
                    </>
                  )}
                  {locationMessage && (
                    <Alert tone="warning">{locationMessage}</Alert>
                  )}
                </div>
              )}
              {showReview && selectedCenter && (
                <div className="chat-step-card chat-review">
                  <h2 ref={reviewHeadingRef} tabIndex={-1}>
                    مراجعة الطلب
                  </h2>
                  <div className="chat-review-row">
                    <span>وصف الاحتياج</span>
                    <p dir="auto">{description}</p>
                    <button
                      type="button"
                      onClick={() => editStep('describe')}
                      disabled={submission.isPending}
                      aria-label="تعديل وصف الاحتياج"
                    >
                      <Pencil aria-hidden="true" />
                      تعديل
                    </button>
                  </div>
                  <div className="chat-review-row">
                    <span>عدد الأشخاص</span>
                    <p>{peopleCount || 'غير محدد'}</p>
                    <button
                      type="button"
                      onClick={() => editStep('people')}
                      disabled={submission.isPending}
                      aria-label="تعديل عدد الأشخاص"
                    >
                      <Pencil aria-hidden="true" />
                      تعديل
                    </button>
                  </div>
                  <div className="chat-review-row">
                    <span>مركز المساعدة</span>
                    <p>{selectedCenter.name}</p>
                    <button
                      type="button"
                      onClick={() => editStep('center')}
                      disabled={submission.isPending}
                      aria-label="تعديل مركز المساعدة"
                    >
                      <Pencil aria-hidden="true" />
                      تعديل
                    </button>
                  </div>
                  <p className="chat-review-note">
                    <ShieldCheck aria-hidden="true" />
                    مش هنطلب اسمك أو رقمك. نوع الاحتياج والأولوية توصيات للفريق،
                    مش قرار آلي.
                  </p>
                  {submitError && (
                    <Alert tone="danger" role="alert">
                      {submitError}
                    </Alert>
                  )}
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
              {submission.isPending && (
                <TypingIndicator label="جارٍ إرسال طلبك…" />
              )}
            </div>
            {composing && (
              <div className="chat-dock">
                {step === 'describe' && !input.trim() && !description && (
                  <ChatChips
                    label="اقتراحات لبداية الرسالة"
                    chips={NEED_STARTERS}
                    onPick={pickStarter}
                  />
                )}
                {step === 'people' && (
                  <ChatChips
                    label="ردود مقترحة لعدد الأشخاص"
                    chips={PEOPLE_CHIPS}
                    onPick={pickPeople}
                  />
                )}
                <ChatComposer
                  ref={composerRef}
                  id="chat-input"
                  label={step === 'describe' ? 'وصف احتياجك' : 'عدد الأشخاص'}
                  value={input}
                  onChange={(value) => {
                    setInput(value);
                    if (inputError) setInputError('');
                  }}
                  onSend={sendMessage}
                  error={inputError}
                  maxLength={step === 'describe' ? MAX_LENGTH : 40}
                  inputMode={step === 'people' ? 'numeric' : undefined}
                  placeholder={
                    step === 'describe'
                      ? 'اكتب احتياجك هنا…'
                      : 'اكتب العدد، مثلًا 5'
                  }
                />
              </div>
            )}
            <div className="chat-footer">
              <span>محادثة موجّهة لتجهيز الطلب، من غير ذكاء اصطناعي.</span>
              <Link to="/request" onClick={() => embedded && onClose?.()}>
                النموذج العادي <ArrowLeft size={15} aria-hidden="true" />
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
