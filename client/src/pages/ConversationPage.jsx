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
  Info,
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
import { LocationCombobox } from '../components/LocationCombobox.jsx';
import { Button, buttonClass, Spinner } from '../components/ui/Button.jsx';
import { Menu } from '../components/ui/Dropdown.jsx';
import { TrackingCodeBox } from '../components/TrackingCode.jsx';
import { TRIAGE_LABEL, TriageNotice } from '../components/TriageNotice.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { centerTypeLabels, labelFor } from '../lib/labels.js';
import { centerMatchesNeedTypes } from './assignment-locations.js';
import {
  distanceInKilometers,
  findNearestActiveAidCenter,
  formatDistance,
} from '../utils/geo.js';
import { generateIdempotencyKey } from '../utils/idempotency-key.js';
import {
  addPendingMessage,
  applyTurn,
  initialState,
  LocalInputError,
  localGuidedTurn,
  makeMessage,
  MAX_REQUEST_TEXT,
  migrateDraft,
  NEED_LABELS,
  removeMessage,
  setMessageStatus,
  startEdit,
  submissionTextOf,
  turnRequest,
} from '../chat/assistant.js';
import {
  deleteChatDraft,
  loadChatDraft,
  saveChatDraft,
} from '../chat/draft-store.js';

// Citizen assistant. Each message is understood by the MALAZ conversation
// endpoint (a deterministic provider today; a real model later, behind the
// same contract). If that endpoint is unreachable, the original guided
// questions continue locally. The request itself is created only after the
// citizen reviews and confirms, through the existing POST /requests, once.

const MAX_LENGTH = 5000;
// Who understood the last message, said plainly (never claim a live model
// when local rules answered).
const PROVENANCE_NOTES = {
  remote:
    'رسالتك اتفهمت بنموذج Gemini. القرار النهائي بتأكيدك إنت وفريق المركز.',
  fallback: 'نموذج Gemini مش متاح دلوقتي، فرسالتك اتفهمت بقواعد ثابتة.',
  mock: 'بيفهم رسالتك بقواعد ثابتة، من غير ذكاء اصطناعي.',
  local: 'المساعد مش متاح، فبنكمل بأسئلة بسيطة على جهازك.',
  none: 'المساعد بيجهّز الطلب، وإنت اللي بتأكده قبل ما يتبعت.',
};
const TURN_TIMEOUT_MS = 22000;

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

const COMPOSER = {
  description: { label: 'وصف احتياجك', placeholder: 'اكتب احتياجك هنا…' },
  needs: { label: 'وصف احتياجك', placeholder: 'اكتب نوع المساعدة…' },
  people_count: {
    label: 'عدد الأشخاص',
    placeholder: 'اكتب العدد، أو مثلًا: أنا ومراتي و3 عيال',
  },
  center: {
    label: 'رسالة لمساعد ملاذ',
    placeholder: 'تقدر تكتب أي تعديل أو تفاصيل زيادة…',
  },
  review: {
    label: 'رسالة لمساعد ملاذ',
    placeholder: 'تقدر تكتب أي تعديل أو تفاصيل زيادة…',
  },
};

// state.centerId when the citizen sends the request for triage (no verified
// aid center is available); submitted as center_id null.
const TRIAGE = 'pending-triage';

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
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
  const [state, setState] = useState(initialState);
  const [input, setInput] = useState('');
  const [result, setResult] = useState(null);
  const [inputError, setInputError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [locationMessage, setLocationMessage] = useState('');
  const [locating, setLocating] = useState(false);
  // In-memory only for local distance calculation; never transmitted.
  const [userPosition, setUserPosition] = useState(null);
  const [thinking, setThinking] = useState(false);
  // After the endpoint fails once, the guided questions continue locally
  // for the rest of this visit (no repeated waiting).
  const [guidedOnly, setGuidedOnly] = useState(false);
  const [provenanceMode, setProvenanceMode] = useState(null);
  const transcriptRef = useRef(null);
  const followRef = useRef(true);
  const composerRef = useRef(null);
  const reviewHeadingRef = useRef(null);
  const submissionIdentity = useRef(null);
  const submittingRef = useRef(false);
  const turnInFlight = useRef(false);

  const {
    step,
    description,
    structured,
    centerId,
    messages,
    recommendedCenters = [],
  } = state;

  const centers = useQuery({
    queryKey: ['active-assignment-locations'],
    queryFn: api.listActiveAssignmentLocations,
  });
  const centerList = useMemo(() => centers.data?.data ?? [], [centers.data]);
  const compatibleCenters = useMemo(() => {
    const needs = structured.need_types ?? [];
    if (!needs.length) return centerList;
    return centerList.filter((center) => centerMatchesNeedTypes(center, needs));
  }, [centerList, structured.need_types]);
  const verifiedRecommendations = useMemo(() => {
    if (!recommendedCenters?.length || !compatibleCenters.length) return [];
    const byId = new Map(
      compatibleCenters.map((center) => [center.id, center]),
    );
    return recommendedCenters.map((item) => byId.get(item.id)).filter(Boolean);
  }, [compatibleCenters, recommendedCenters]);
  const selectedCenter = centerList.find((center) => center.id === centerId);
  const triageChosen = centerId === TRIAGE;
  // A saved location that no longer exists is dropped. Eligibility is always
  // rechecked by the unified assignment-location service on submit.
  useEffect(() => {
    if (
      centers.isSuccess &&
      step === 'review' &&
      centerId &&
      !triageChosen &&
      !selectedCenter
    ) {
      setState((current) => ({
        ...current,
        centerId: '',
        step: 'center',
        messages: [
          ...current.messages,
          makeMessage(
            'assistant',
            'الموقع اللي اخترته مبقاش متاح. اختار موقع تاني.',
          ),
        ],
      }));
    }
  }, [centerId, centers.isSuccess, selectedCenter, step, triageChosen]);

  useEffect(() => {
    let alive = true;
    loadChatDraft()
      .then((draft) => {
        if (alive && draft) setState(migrateDraft(draft));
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
      saveChatDraft(state).catch(() =>
        setDraftWarning(
          'تعذر حفظ المحادثة على هذا الجهاز. لا تغلق الصفحة قبل إكمال الطلب.',
        ),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draftReady, result, state]);

  const submissionText = useMemo(() => submissionTextOf(state), [state]);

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
      setSubmitError(
        error?.code === 'CENTER_CATEGORY_INCOMPATIBLE'
          ? 'المركز الذي اخترته لا يدعم نوع المساعدة المطلوب. اختر مركزًا مطابقًا لاحتياجك.'
          : (error?.message ?? 'تعذر إرسال الطلب. حاول مرة أخرى.'),
      );
      if (
        ['CENTER_NOT_ELIGIBLE', 'CENTER_CATEGORY_INCOMPATIBLE'].includes(
          error?.code,
        )
      ) {
        setState((current) => ({ ...current, centerId: '', step: 'center' }));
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
    step,
    thinking,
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

  async function understand(current, text) {
    if (!guidedOnly && navigator.onLine !== false) {
      try {
        const response = await api.conversationTurn(
          turnRequest(current, text),
          { signal: AbortSignal.timeout?.(TURN_TIMEOUT_MS) },
        );
        if (response?.data?.next) return response.data;
      } catch {
        // Falls through to the guided questions below.
      }
      setGuidedOnly(true);
    }
    return localGuidedTurn(current, text);
  }

  // Runs one turn for a message already shown in the transcript. The
  // citizen's bubble stays put whatever happens; nothing is appended twice.
  async function runTurn(messageId, value, shown) {
    turnInFlight.current = true;
    followRef.current = true;
    setSubmitError('');
    setThinking(true);
    try {
      const reply = await understand(state, value);
      setProvenanceMode(reply.provenance?.mode ?? null);
      setState((current) =>
        applyTurn(current, { message: value, shown, messageId }, reply),
      );
      if (reply.next.step === 'review' || (state.editing && state.centerId))
        window.setTimeout(
          () => reviewHeadingRef.current?.focus({ preventScroll: true }),
          0,
        );
    } catch (error) {
      setState((current) =>
        error instanceof LocalInputError
          ? setMessageStatus(current, messageId, 'rejected', {
              note: error.message,
            })
          : setMessageStatus(current, messageId, 'failed', {
              note: 'الرسالة موصلتش. جرّب تاني.',
            }),
      );
    } finally {
      turnInFlight.current = false;
      setThinking(false);
    }
  }

  // Optimistic send: the message appears and the composer clears at once;
  // the reply is added when it arrives. One turn at a time keeps the order;
  // the citizen can keep typing the next message meanwhile.
  function sendMessage(text, shown, { fromComposer = false } = {}) {
    const clean = text.trim();
    if (!clean || turnInFlight.current || submission.isPending) return;
    if (clean.length > MAX_LENGTH) {
      setInputError(`الحد الأقصى ${MAX_LENGTH} حرف.`);
      return;
    }
    setInputError('');
    const message = makeMessage('user', shown ?? clean, {
      value: clean,
      status: 'pending',
    });
    followRef.current = true;
    setState((current) => addPendingMessage(current, message));
    if (fromComposer) {
      setInput('');
      // Desktop: keep typing (the Send button must not take the focus).
      const finePointer =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: fine)').matches;
      if (finePointer) composerRef.current?.focus({ preventScroll: true });
    }
    runTurn(message.id, clean, shown);
  }

  function retryMessage(message) {
    if (turnInFlight.current || submission.isPending) return;
    setState((current) =>
      setMessageStatus(current, message.id, 'pending', { note: undefined }),
    );
    runTurn(message.id, message.value ?? message.text, message.text);
  }

  // A message the guided questions could not use: back into the composer
  // (only if the citizen is not already typing something new).
  function editRejected(message) {
    setState((current) => removeMessage(current, message.id));
    setInput((current) =>
      current.trim() ? current : (message.value ?? message.text),
    );
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }

  function pickStarter(chip) {
    setInput(`${chip.text} `);
    setInputError('');
    composerRef.current?.focus();
  }

  function pickSuggestion(chip) {
    if (chip.kind === 'compose') {
      composerRef.current?.focus();
      return;
    }
    sendMessage(chip.value, chip.label);
  }

  function chooseCenter(center) {
    followRef.current = true;
    setLocationMessage('');
    setState((current) => ({
      ...current,
      centerId: center.id,
      step: 'review',
      editing: null,
      suggestions: [],
      messages: [
        ...current.messages,
        makeMessage('user', center.name),
        makeMessage(
          'assistant',
          'راجع طلبك قبل ما نبعته. تقدر تعدّل أي حاجة، ومش هيتبعت غير لما تأكد.',
        ),
      ],
    }));
    window.setTimeout(
      () => reviewHeadingRef.current?.focus({ preventScroll: true }),
      0,
    );
  }

  function chooseTriage() {
    followRef.current = true;
    setLocationMessage('');
    setState((current) => ({
      ...current,
      centerId: TRIAGE,
      step: 'review',
      editing: null,
      suggestions: [],
      messages: [
        ...current.messages,
        makeMessage('user', 'أرسل طلبي لفريق ملاذ للفرز'),
        makeMessage(
          'assistant',
          'تمام. طلبك هيتبعت لفريق ملاذ يراجعه ويحوّله لمركز مساعدة حقيقي لما يتوفر. راجع طلبك قبل ما نبعته.',
        ),
      ],
    }));
    window.setTimeout(
      () => reviewHeadingRef.current?.focus({ preventScroll: true }),
      0,
    );
  }

  function chooseNearestCenter() {
    setLocationMessage('');
    if (!navigator.geolocation) {
      setLocationMessage(
        'جهازك مش بيدعم تحديد الموقع. اختار المركز من القائمة.',
      );
      return;
    }
    if (!compatibleCenters.length) {
      setLocationMessage('لا توجد مراكز متاحة تطابق نوع المساعدة حاليًا.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const point = {
          latitude: coords.latitude,
          longitude: coords.longitude,
        };
        setUserPosition(point);
        const nearest = findNearestActiveAidCenter(compatibleCenters, point);
        if (nearest) chooseCenter(nearest.center);
        else
          setLocationMessage('لا توجد مراكز متاحة تطابق نوع المساعدة حاليًا.');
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

  function editStep(field) {
    followRef.current = true;
    setSubmitError('');
    setInputError('');
    setState((current) => startEdit(current, field));
    if (field === 'description') setInput(description);
    else if (field === 'people_count')
      setInput(structured.people_count ? String(structured.people_count) : '');
    else setInput('');
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }

  function confirmSubmission() {
    // One submission at a time: a double click or a repeated key press while
    // the request is in flight is ignored. A retry after a failure reuses the
    // same idempotency key, so the server never creates a duplicate.
    if (submittingRef.current || submission.isPending) return;
    if (!(selectedCenter || triageChosen) || !submissionText) return;
    if (submissionText.length > MAX_REQUEST_TEXT) {
      setSubmitError(
        'وصف الطلب طويل جدًا. اختصره من زرار «تعديل» جنب الوصف قبل الإرسال.',
      );
      return;
    }
    const identity = `${centerId}\0${submissionText}`;
    if (submissionIdentity.current?.identity !== identity) {
      submissionIdentity.current = { identity, key: generateIdempotencyKey() };
    }
    submittingRef.current = true;
    followRef.current = true;
    setSubmitError('');
    submission.mutate({
      centerId: triageChosen ? null : centerId,
      text: submissionText,
      idempotencyKey: submissionIdentity.current.key,
    });
  }

  async function clearDraft() {
    await deleteChatDraft().catch(() => {});
    setState(initialState());
    setInput('');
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
              ? `مساعد آلي · ${
                  {
                    remote: 'Gemini',
                    fallback: 'قواعد محلية',
                    mock: 'قواعد محلية',
                    local: 'أسئلة بسيطة',
                  }[provenanceMode] ?? 'متاح'
                }`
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
                {result.data.pending_triage && <TriageNotice variant="after" />}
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

  const composer = COMPOSER[step] ?? COMPOSER.description;
  const lastIndex = messages.length - 1;
  const busy = thinking || submission.isPending;
  const showStarters =
    step === 'description' && !description && !input.trim() && !state.editing;
  const needLabels = structured.need_types.map((need) => NEED_LABELS[need]);
  const countLabel =
    structured.people_count_status === 'stated'
      ? String(structured.people_count)
      : 'غير محدد';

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
            {online && guidedOnly && (
              <p className="chat-notice" role="status">
                <Info aria-hidden="true" />
                المساعد مش متاح دلوقتي، فهنكمل بأسئلة بسيطة.
              </p>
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
                  اكتب احتياجك بكلامك، والمساعد يجهّز الطلب ويسألك بس عن اللي
                  ناقص. مش موظف، وإنت اللي بتأكد الطلب قبل ما يتبعت.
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
                      message.status && `is-${message.status}`,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <span className="chat-message-label visually-hidden">
                      {message.role === 'assistant' ? 'مساعد ملاذ:' : 'أنت:'}
                    </span>
                    <p dir="auto">{message.text}</p>
                    {message.status === 'pending' && (
                      <span className="chat-message-status">
                        <span className="visually-hidden">جارٍ الإرسال</span>
                      </span>
                    )}
                    {['failed', 'rejected'].includes(message.status) && (
                      <span className="chat-message-failure" role="alert">
                        <span>{message.note}</span>
                        {message.status === 'failed' ? (
                          <button
                            type="button"
                            onClick={() => retryMessage(message)}
                            disabled={thinking}
                          >
                            إعادة المحاولة
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => editRejected(message)}
                          >
                            تعديل
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                );
              })}
              {thinking && <TypingIndicator label="بنراجع رسالتك…" />}
              {step === 'center' && !thinking && (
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
                  {centers.isSuccess && compatibleCenters.length === 0 && (
                    <>
                      <TriageNotice />
                      <button
                        type="button"
                        className="chat-chip chat-chip-action"
                        onClick={chooseTriage}
                      >
                        أرسل طلبي لفريق ملاذ للفرز
                      </button>
                    </>
                  )}
                  {centers.isSuccess && compatibleCenters.length > 0 && (
                    <>
                      {verifiedRecommendations.length > 0 && (
                        <div className="chat-recommended">
                          <small className="chat-step-note">
                            مقترحات مناسبة لطلبك من المراكز المتحققة والمفعلة:
                          </small>
                          <div className="chat-recommended-list">
                            {verifiedRecommendations.map((center) => {
                              const lat = Number(center.location?.latitude);
                              const lng = Number(center.location?.longitude);
                              const km =
                                userPosition &&
                                Number.isFinite(lat) &&
                                Number.isFinite(lng)
                                  ? distanceInKilometers(userPosition, {
                                      latitude: lat,
                                      longitude: lng,
                                    })
                                  : null;
                              return (
                                <button
                                  key={center.id}
                                  type="button"
                                  className="chat-chip chat-recommended-item"
                                  onClick={() => chooseCenter(center)}
                                >
                                  <span>{center.name}</span>
                                  <small>
                                    {labelFor(centerTypeLabels, center.type)} —{' '}
                                    {center.location?.city ||
                                      center.location?.governorate}
                                    {center.organization?.name
                                      ? ` · ${center.organization.name}`
                                      : ''}
                                    {km !== null
                                      ? ` · يبعد ${formatDistance(km)}`
                                      : ''}
                                  </small>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <LocationCombobox
                        id="chat-center"
                        label="مركز المساعدة"
                        placeholder="ابحث بالاسم أو المحافظة أو المدينة أو النوع…"
                        value={centerId}
                        locations={compatibleCenters}
                        userPosition={userPosition}
                        onChange={(value) => {
                          const center = compatibleCenters.find(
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
                      <button
                        type="button"
                        className="chat-chip"
                        onClick={chooseTriage}
                      >
                        إرسال للفرز اليدوي لدى فريق ملاذ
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
              {step === 'review' &&
                (selectedCenter || triageChosen) &&
                !thinking && (
                  <div className="chat-step-card chat-review">
                    <h2 ref={reviewHeadingRef} tabIndex={-1}>
                      مراجعة الطلب
                    </h2>
                    <div className="chat-review-row">
                      <span>وصف الاحتياج (بكلامك)</span>
                      <p dir="auto">{description}</p>
                      <button
                        type="button"
                        onClick={() => editStep('description')}
                        disabled={busy}
                        aria-label="تعديل وصف الاحتياج"
                      >
                        <Pencil aria-hidden="true" />
                        تعديل
                      </button>
                    </div>
                    <div className="chat-review-row">
                      <span>نوع المساعدة</span>
                      <p>
                        {needLabels.length
                          ? needLabels.join('، ')
                          : 'هيتحدد من الوصف'}
                      </p>
                      <button
                        type="button"
                        onClick={() => editStep('needs')}
                        disabled={busy}
                        aria-label="تعديل نوع المساعدة"
                      >
                        <Pencil aria-hidden="true" />
                        تعديل
                      </button>
                    </div>
                    <div className="chat-review-row">
                      <span>عدد الأشخاص</span>
                      <p>{countLabel}</p>
                      <button
                        type="button"
                        onClick={() => editStep('people_count')}
                        disabled={busy}
                        aria-label="تعديل عدد الأشخاص"
                      >
                        <Pencil aria-hidden="true" />
                        تعديل
                      </button>
                    </div>
                    <div className="chat-review-row">
                      <span>مركز المساعدة</span>
                      <p>{triageChosen ? TRIAGE_LABEL : selectedCenter.name}</p>
                      <button
                        type="button"
                        onClick={() => editStep('center')}
                        disabled={busy}
                        aria-label="تعديل مركز المساعدة"
                      >
                        <Pencil aria-hidden="true" />
                        تعديل
                      </button>
                    </div>
                    <p className="chat-review-note">
                      <ShieldCheck aria-hidden="true" />
                      مش هنطلب اسمك أو رقمك. نوع الاحتياج والأولوية توصيات
                      للفريق، مش قرار آلي.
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
                      disabled={thinking}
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
            <div className="chat-dock">
              {showStarters && (
                <ChatChips
                  label="اقتراحات لبداية الرسالة"
                  chips={NEED_STARTERS}
                  onPick={pickStarter}
                />
              )}
              {!showStarters && state.suggestions?.length > 0 && !busy && (
                <ChatChips
                  label="ردود مقترحة"
                  chips={state.suggestions.map((chip, index) => ({
                    ...chip,
                    id: `${index}-${chip.label}`,
                  }))}
                  onPick={pickSuggestion}
                />
              )}
              <ChatComposer
                ref={composerRef}
                id="chat-input"
                label={composer.label}
                value={input}
                onChange={(value) => {
                  setInput(value);
                  if (inputError) setInputError('');
                }}
                onSend={(value) =>
                  sendMessage(value, undefined, { fromComposer: true })
                }
                busy={busy}
                error={inputError}
                maxLength={MAX_LENGTH}
                placeholder={composer.placeholder}
              />
            </div>
            <div className="chat-footer">
              <span>
                {PROVENANCE_NOTES[provenanceMode] ?? PROVENANCE_NOTES.none}
              </span>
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
