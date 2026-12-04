import { useMutation } from '@tanstack/react-query';
import {
  Clock,
  HandHeart,
  KeyRound,
  Lock,
  MapPin,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api/client.js';
import { Alert, ErrorState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { RequestStatusBadge } from '../components/ui/Badge.jsx';
import { TrackingTimeline } from '../components/TrackingTimeline.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { formatDateTime } from '../lib/format.js';
import { centerStatusLabels, labelFor } from '../lib/labels.js';
import { TRIAGE_LABEL, TriageNotice } from '../components/TriageNotice.jsx';
import {
  formatTrackingInput,
  TRACKING_PLACEHOLDER,
  trackingCodeProblem,
  trackingErrorMessage,
} from '../utils/tracking-code.js';

const statusCopy = {
  new: ['طلب جديد', 'تم استلام الطلب وسيظهر لفريق المنظمة.'],
  in_review: ['قيد المراجعة', 'يراجع الفريق طلبك ويجهز الاستجابة المناسبة.'],
  delivered: ['تم التسليم', 'تم تسجيل المساعدة على أنها سُلّمت.'],
  rejected: ['لم يُقبل الطلب', 'تعذر قبول الطلب وفق مراجعة المنظمة.'],
  cancelled: ['تم إلغاء الطلب', 'تم إلغاء هذا الطلب.'],
};

export function TrackingPage() {
  const [code, setCode] = useState('');
  const [inputProblem, setInputProblem] = useState('');
  const tracking = useMutation({ mutationFn: api.trackRequest });
  const result = tracking.data?.data;
  const resultRef = useRef(null);
  // On phones the result appears below the form: bring it into view. The
  // aria-live region already announces it, so focus stays on the form.
  useEffect(() => {
    if (!result) return;
    const reduce = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    resultRef.current?.scrollIntoView?.({
      block: 'start',
      behavior: reduce ? 'auto' : 'smooth',
    });
  }, [result]);
  return (
    <>
      <PageHeader
        eyebrow="متابعة الطلب"
        title="اعرف آخر حالة لطلبك"
        description="أدخل كود المتابعة الذي ظهر لك بعد إرسال الطلب."
        icon={SearchCheck}
      />
      <section className="section">
        <div className="container narrow">
          <form
            className="tracking-form"
            onSubmit={(event) => {
              event.preventDefault();
              const problem = trackingCodeProblem(code);
              setInputProblem(problem ?? '');
              if (!problem) tracking.mutate(code.trim());
            }}
          >
            <label className="field-label" htmlFor="tracking-code">
              كود المتابعة
            </label>
            <div className="inline-input">
              <input
                id="tracking-code"
                className="input"
                dir="ltr"
                value={code}
                onChange={(event) => {
                  // Typed or pasted: upper case, hyphens added, Arabic
                  // digits and stray spaces handled.
                  setCode(formatTrackingInput(event.target.value));
                  setInputProblem('');
                }}
                placeholder={TRACKING_PLACEHOLDER}
                aria-invalid={inputProblem ? true : undefined}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby={
                  inputProblem
                    ? 'tracking-code-error tracking-code-hint'
                    : 'tracking-code-hint'
                }
              />
              <Button
                type="submit"
                variant="primary"
                size="lg"
                icon={SearchCheck}
                loading={tracking.isPending}
              >
                {tracking.isPending ? 'جارٍ البحث...' : 'متابعة'}
              </Button>
            </div>
            {inputProblem && (
              <p className="field-error" id="tracking-code-error" role="alert">
                {inputProblem}
              </p>
            )}
            <p className="field-hint" id="tracking-code-hint">
              <Lock aria-hidden="true" />
              لا تشارك هذا الكود إلا مع شخص تثق به.
            </p>
          </form>

          <div aria-live="polite">
            {tracking.isError && (
              <div className="gap-top">
                <ErrorState
                  error={{ message: trackingErrorMessage(tracking.error) }}
                  title="لم نتمكن من عرض حالة الطلب"
                />
              </div>
            )}
            {result && (
              <article className="tracking-result" ref={resultRef}>
                <div className="result-top">
                  <RequestStatusBadge status={result.status} />
                  <span className="meta-inline">
                    <Clock aria-hidden="true" />
                    آخر تحديث{' '}
                    <time dateTime={result.updatedAt}>
                      {formatDateTime(result.updatedAt)}
                    </time>
                  </span>
                </div>
                <div className="tracking-status-copy">
                  <h2>{statusCopy[result.status]?.[0] ?? 'حالة غير معروفة'}</h2>
                  <p>
                    {statusCopy[result.status]?.[1] ??
                      'حالة الطلب مسجلة لدى المنظمة لكن لا يمكن عرض تفاصيلها هنا.'}
                  </p>
                </div>
                {!result.center && result.status === 'new' && (
                  <TriageNotice variant="after" />
                )}
                {result.center &&
                  result.center.operationalStatus !== 'active' &&
                  ['new', 'in_review'].includes(result.status) && (
                    <Alert tone="warning">
                      المركز المسند إلى طلبك غير متاح حاليًا (
                      {labelFor(
                        centerStatusLabels,
                        result.center.operationalStatus,
                      )}
                      ). لا تتوجه إليه الآن؛ قد يُسند فريق الاستجابة طلبك إلى
                      مركز آخر. تابع هذه الصفحة بالكود نفسه.
                    </Alert>
                  )}
                <TrackingTimeline
                  status={result.status}
                  history={result.history}
                  submittedAt={result.submittedAt}
                />
                {['rejected', 'cancelled'].includes(result.status) && (
                  <Link
                    className={buttonClass({ variant: 'primary' })}
                    to="/request"
                  >
                    <HandHeart className="btn-glyph" aria-hidden="true" />
                    إرسال طلب جديد
                  </Link>
                )}
                <div className="pickup-card">
                  <span className="pickup-card-icon" aria-hidden="true">
                    <MapPin />
                  </span>
                  {result.center ? (
                    <div>
                      <span>مركز المساعدة</span>
                      <strong>{result.center.name}</strong>
                      <p>
                        {result.center.city}، {result.center.governorate}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <span>مركز المساعدة</span>
                      <strong>{TRIAGE_LABEL}</strong>
                      <p>لم يُحدَّد مركز لهذا الطلب بعد.</p>
                    </div>
                  )}
                </div>
              </article>
            )}
          </div>

          {!result && (
            <ul className="help-list">
              <li>
                <KeyRound aria-hidden="true" />
                الكود يبدأ بـ MZ ويظهر مرة واحدة بعد إرسال الطلب بنجاح.
              </li>
              <li>
                <ShieldAlert aria-hidden="true" />
                الطلبات المحفوظة على الجهاز دون اتصال لا تملك كودًا حتى يتم
                إرسالها.
              </li>
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
