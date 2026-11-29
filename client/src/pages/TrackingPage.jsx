import { useMutation } from '@tanstack/react-query';
import {
  Clock,
  KeyRound,
  Lock,
  MapPin,
  SearchCheck,
  ShieldAlert,
} from 'lucide-react';
import { useState } from 'react';

import { api } from '../api/client.js';
import { Alert, ErrorState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { RequestStatusBadge } from '../components/ui/Badge.jsx';
import { Button } from '../components/ui/Button.jsx';
import { formatDateTime } from '../lib/format.js';
import { centerStatusLabels, labelFor } from '../lib/labels.js';

const statusCopy = {
  new: ['طلب جديد', 'تم استلام الطلب وسيظهر لفريق المنظمة.'],
  in_review: ['قيد المراجعة', 'يراجع الفريق طلبك ويجهز الاستجابة المناسبة.'],
  delivered: ['تم التسليم', 'تم تسجيل المساعدة على أنها سُلّمت.'],
  rejected: ['لم يُقبل الطلب', 'تعذر قبول الطلب وفق مراجعة المنظمة.'],
  cancelled: ['تم إلغاء الطلب', 'تم إلغاء هذا الطلب.'],
};

const progressSteps = [
  { key: 'new', label: 'استلام الطلب' },
  { key: 'in_review', label: 'مراجعة الفريق' },
  { key: 'delivered', label: 'تسليم المساعدة' },
];
const terminal = ['rejected', 'cancelled'];

function StatusProgress({ status }) {
  const index = progressSteps.findIndex((step) => step.key === status);
  const isTerminal = terminal.includes(status);
  return (
    <ol
      className={`status-steps ${isTerminal ? 'is-terminal' : ''}`}
      aria-label="مراحل الطلب"
    >
      {progressSteps.map((step, stepIndex) => {
        const done = !isTerminal && stepIndex <= index;
        return (
          <li
            key={step.key}
            className={`status-step ${done ? 'done' : ''}`}
            aria-current={stepIndex === index ? 'step' : undefined}
          >
            <span className="status-step-bar" aria-hidden="true" />
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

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
        icon={SearchCheck}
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
            <label className="field-label" htmlFor="tracking-code">
              كود المتابعة
            </label>
            <div className="inline-input">
              <input
                id="tracking-code"
                className="input"
                dir="ltr"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="MZ-XXXX-XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby="tracking-code-hint"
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
            <p className="field-hint" id="tracking-code-hint">
              <Lock aria-hidden="true" />
              لا تشارك هذا الكود إلا مع شخص تثق به.
            </p>
          </form>

          <div aria-live="polite">
            {tracking.isError && (
              <div className="gap-top">
                <ErrorState
                  error={tracking.error}
                  title="لم نتمكن من عرض حالة الطلب"
                />
              </div>
            )}
            {result && (
              <article className="tracking-result">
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
                  <h2>{statusCopy[result.status]?.[0]}</h2>
                  <p>{statusCopy[result.status]?.[1]}</p>
                </div>
                <StatusProgress status={result.status} />
                {result.center.operationalStatus !== 'active' &&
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
                <div className="pickup-card">
                  <span className="pickup-card-icon" aria-hidden="true">
                    <MapPin />
                  </span>
                  <div>
                    <span>مركز المساعدة</span>
                    <strong>{result.center.name}</strong>
                    <p>
                      {result.center.city}، {result.center.governorate}
                    </p>
                  </div>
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
