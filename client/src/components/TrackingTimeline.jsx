import { Check, CircleDot, Clock, RotateCcw, X } from 'lucide-react';

import { formatDateTime } from '../lib/format.js';

// Citizen-facing explanation of every supported status. Times come only from
// the request's recorded history (or its submission time for the first
// stage); nothing is estimated or invented.
export const trackingStages = {
  new: {
    title: 'استلام الطلب',
    explanation: 'وصل طلبك إلى المنظمة المسؤولة عن المركز.',
    next: 'سيراجع فريق المنظمة طلبك. لا تحتاج إلى فعل شيء الآن؛ عُد إلى هذه الصفحة بالكود نفسه.',
  },
  in_review: {
    title: 'مراجعة الفريق',
    explanation: 'يراجع الفريق طلبك ويجهّز الاستجابة المناسبة.',
    upcoming: 'سيراجع فريق المنظمة طلبك ويجهّز الاستجابة.',
    next: 'ستتغير الحالة هنا عند تسجيل التسليم. للاستفسار تواصل مع المركز واذكر كود المتابعة.',
  },
  delivered: {
    title: 'تسليم المساعدة',
    explanation: 'سُجّلت المساعدة على أنها سُلّمت.',
    upcoming: 'ستظهر هنا عند تسجيل تسليم المساعدة.',
    next: 'إن لم تستلم المساعدة فعلًا، تواصل مع المركز واذكر كود المتابعة.',
  },
  rejected: {
    title: 'لم يُقبل الطلب',
    explanation: 'قررت المنظمة عدم قبول هذا الطلب.',
    next: 'إن كنت ما زلت بحاجة إلى المساعدة، أرسل طلبًا جديدًا بتفاصيل أوضح أو لمركز آخر.',
  },
  cancelled: {
    title: 'أُلغي الطلب',
    explanation: 'أُلغي هذا الطلب ولن تتم متابعته.',
    next: 'إن كنت ما زلت بحاجة إلى المساعدة، أرسل طلبًا جديدًا.',
  },
};

const MAIN_PATH = ['new', 'in_review', 'delivered'];
const TERMINAL = ['rejected', 'cancelled'];

// Imported entries prove a state was reached but not when.
function lastTimeOf(history, status) {
  for (let index = history.length - 1; index >= 0; index -= 1)
    if (history[index].status === status && !history[index].imported)
      return history[index].at;
  return null;
}

// Builds the stages to show. Exported for tests.
export function buildTimeline({ status, history = [], submittedAt = null }) {
  if (!trackingStages[status]) return { known: false, stages: [] };
  const timeOf = (key) =>
    lastTimeOf(history, key) ?? (key === 'new' ? submittedAt : null);
  const reached = new Set([...history.map((entry) => entry.status), status]);

  if (TERMINAL.includes(status)) {
    // Show only the main stages that actually happened, then the outcome.
    const stages = MAIN_PATH.filter(
      (key) => key === 'new' || reached.has(key),
    ).map((key) => ({ key, state: 'complete', at: timeOf(key) }));
    stages.push({ key: status, state: 'final', at: timeOf(status) });
    return {
      known: true,
      stages,
      legacy: history.some((entry) => entry.imported),
    };
  }

  const current = MAIN_PATH.indexOf(status);
  const stages = MAIN_PATH.map((key, index) => ({
    key,
    state:
      index < current
        ? 'complete'
        : index === current
          ? status === 'delivered'
            ? 'final'
            : 'current'
          : 'pending',
    at: index <= current ? timeOf(key) : null,
  }));
  // A request that was closed and then reopened by a platform administrator.
  const lastTerminal = [...history]
    .reverse()
    .find((entry) => TERMINAL.includes(entry.status));
  const reopenedAt =
    lastTerminal && status !== lastTerminal.status
      ? history
          .slice(history.lastIndexOf(lastTerminal) + 1)
          .find((entry) => !TERMINAL.includes(entry.status))?.at
      : null;
  return {
    known: true,
    stages,
    reopenedAt: reopenedAt ?? null,
    legacy: history.some((entry) => entry.imported),
  };
}

const stateIcons = {
  complete: Check,
  current: CircleDot,
  final: Check,
  pending: Clock,
};

export function TrackingTimeline({ status, history, submittedAt }) {
  const timeline = buildTimeline({ status, history, submittedAt });
  if (!timeline.known)
    return (
      <p className="timeline-unknown">
        لا يمكن عرض مراحل هذا الطلب حاليًا. حالته مسجلة لدى المنظمة؛ تواصل مع
        المركز واذكر كود المتابعة.
      </p>
    );
  return (
    <>
      <ol className="tracking-timeline" aria-label="مراحل الطلب">
        {timeline.stages.map(({ key, state, at }) => {
          const stage = trackingStages[key];
          const negative = TERMINAL.includes(key);
          const Icon = negative ? X : stateIcons[state];
          const stateLabel = {
            complete: 'مكتملة',
            current: 'المرحلة الحالية',
            final: negative ? 'النتيجة' : 'مكتملة',
            pending: 'لم تبدأ بعد',
          }[state];
          return (
            <li
              key={key}
              className={`tracking-stage is-${state}${negative ? ' is-negative' : ''}`}
              aria-current={
                state === 'current' || state === 'final' ? 'step' : undefined
              }
            >
              <span className="tracking-stage-marker" aria-hidden="true">
                <Icon />
              </span>
              <div className="tracking-stage-body">
                <div className="tracking-stage-head">
                  <strong>{stage.title}</strong>
                  <span className="tracking-stage-state">{stateLabel}</span>
                </div>
                <p>
                  {state === 'pending'
                    ? (stage.upcoming ?? stage.explanation)
                    : stage.explanation}
                </p>
                {state !== 'pending' &&
                  (at ? (
                    <time dateTime={at}>{formatDateTime(at)}</time>
                  ) : (
                    <small className="text-subtle">
                      لم يُسجَّل وقت هذه المرحلة.
                    </small>
                  ))}
              </div>
            </li>
          );
        })}
      </ol>
      {timeline.legacy && (
        <p className="tracking-reopened">
          هذا الطلب منقول من سجل سابق، لذلك لا تتوفر أوقات بعض المراحل.
        </p>
      )}
      {timeline.reopenedAt && (
        <p className="tracking-reopened">
          <RotateCcw aria-hidden="true" />
          أُعيد فتح طلبك للمراجعة في{' '}
          <time dateTime={timeline.reopenedAt}>
            {formatDateTime(timeline.reopenedAt)}
          </time>
          .
        </p>
      )}
      {history?.length > 0 && (
        <section className="tracking-log" aria-labelledby="tracking-log-title">
          <h3 id="tracking-log-title">ما سُجّل على طلبك</h3>
          <p className="text-subtle">
            تغييرات الحالة المسجلة فعلًا، بالترتيب الزمني. المراحل القادمة لا
            تظهر هنا.
          </p>
          <ol>
            {history.map((entry, index) => (
              <li key={`${entry.status}-${entry.at ?? 'none'}-${index}`}>
                <span>
                  {trackingStages[entry.status]?.title ?? 'حالة غير معروفة'}
                </span>
                {entry.imported ? (
                  <small>منقولة من سجل سابق، دون وقت محدد</small>
                ) : entry.at ? (
                  <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
                ) : (
                  <small>وقت غير متوفر</small>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="tracking-next">
        <strong>ماذا بعد؟</strong>
        <p>{trackingStages[status].next}</p>
      </div>
    </>
  );
}
