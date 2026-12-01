import {
  CircleCheck,
  CloudUpload,
  HandHeart,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react';
import { Link } from 'react-router';

import { Alert, EmptyState } from '../components/Feedback.jsx';
import { PageHeader } from '../components/PageHeader.jsx';
import { TrackingCodeBox } from '../components/TrackingCode.jsx';
import { Badge } from '../components/ui/Badge.jsx';
import { Button, buttonClass } from '../components/ui/Button.jsx';
import { formatDateTime } from '../lib/format.js';
import { useOffline } from '../offline/OfflineProvider.jsx';

const statusLabels = {
  pending: 'في انتظار الإرسال',
  syncing: 'جارٍ الإرسال',
  retry_wait: 'محفوظ على الجهاز — ستتم المحاولة لاحقًا',
  synchronized: 'تم الإرسال',
  needs_review: 'يحتاج إلى مراجعة',
  conflict: 'تعارض يتطلب مراجعة',
  expired: 'انتهت الصلاحية',
};
const statusTones = {
  pending: 'warning',
  syncing: 'info',
  retry_wait: 'warning',
  synchronized: 'success',
  needs_review: 'danger',
  conflict: 'danger',
  expired: 'danger',
};

export function OfflineQueuePage() {
  const {
    entries,
    online,
    syncing,
    storageError,
    sync,
    renewExpired,
    dismiss,
  } = useOffline();
  const syncable = entries.some((entry) =>
    ['pending', 'retry_wait', 'syncing'].includes(entry.status),
  );

  return (
    <>
      <PageHeader
        eyebrow="طلبات هذا الجهاز"
        title="الطلبات المحفوظة"
        description="الطلب المحفوظ على الجهاز لم يصل إلى المنظمة بعد. لا تمسح بيانات المتصفح قبل ظهور كود المتابعة."
        icon={CloudUpload}
      />
      <section className="section">
        <div className="container narrow queue-page">
          <div className="queue-toolbar">
            <div className="queue-toolbar-status">
              <span
                className={`connection-dot ${online ? 'online' : ''}`}
                aria-hidden="true"
              />
              <div>
                <p>{online ? 'الاتصال متاح.' : 'أنت غير متصل حاليًا.'}</p>
                <small>
                  {!syncable
                    ? 'لا توجد طلبات بانتظار الإرسال.'
                    : online
                      ? 'يمكنك مزامنة الطلبات المحفوظة الآن.'
                      : 'ستتم المحاولة تلقائيًا عند عودة الاتصال.'}
                </small>
              </div>
            </div>
            {syncable && (
              <Button
                variant="primary"
                icon={RefreshCw}
                onClick={() => sync({ force: true })}
                disabled={!online}
                loading={syncing}
              >
                {syncing ? 'جارٍ المزامنة...' : 'مزامنة الآن'}
              </Button>
            )}
          </div>

          {storageError && (
            <Alert
              tone="danger"
              role="alert"
              title="تعذر الوصول إلى تخزين الجهاز"
            >
              {storageError.message}
            </Alert>
          )}

          {entries.length === 0 ? (
            <EmptyState
              icon={CircleCheck}
              title="لا توجد طلبات معلقة"
              description="ستظهر هنا الطلبات التي حُفظت أثناء انقطاع الاتصال."
              action={
                <Link className={buttonClass()} to="/request">
                  <HandHeart className="btn-glyph" aria-hidden="true" />
                  إنشاء طلب مساعدة
                </Link>
              }
            />
          ) : (
            <div className="queue-list">
              {entries.map((entry) => (
                <article
                  className={`queue-card status-${entry.status}`}
                  key={entry.id}
                >
                  <div className="queue-card-heading">
                    <Badge tone={statusTones[entry.status] ?? 'neutral'} dot>
                      {statusLabels[entry.status] ?? 'حالة غير معروفة'}
                    </Badge>
                    <time dateTime={entry.createdAt}>
                      {formatDateTime(entry.createdAt)}
                    </time>
                  </div>
                  {entry.status === 'synchronized' ? (
                    <div className="sync-success" role="status">
                      <div className="sync-success-head">
                        <CircleCheck aria-hidden="true" />
                        <strong>وصل الطلب إلى المنظمة</strong>
                      </div>
                      <p>
                        احفظ كود المتابعة؛ هو الطريقة الوحيدة لمتابعة طلبك.
                        عامله ككلمة سر: من يعرفه يرى حالة طلبك، فلا تشاركه.
                        حذفنا نص الطلب من هذا الجهاز، ويُحذف الكود تلقائيًا بعد 7
                        أيام أو عندما تحذفه؛ على جهاز مشترك احذفه بعد حفظه.
                      </p>
                      <TrackingCodeBox code={entry.trackingCode} />
                      <div className="result-actions">
                        <Link
                          className={buttonClass({ variant: 'primary' })}
                          to="/track"
                        >
                          متابعة الطلب
                        </Link>
                        <Button onClick={() => dismiss(entry.id)}>
                          حذف الكود من هذا الجهاز
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="queue-card-text">{entry.text}</p>
                      <small>عدد محاولات الإرسال: {entry.attemptCount}</small>
                    </>
                  )}
                  {entry.status === 'expired' && (
                    <div className="expiration-warning">
                      <Alert tone="warning">
                        انتهت مهلة الحفظ. لن يُرسل هذا الطلب تلقائيًا. يمكنك إنشاء
                        محاولة جديدة بمفتاح جديد بعد مراجعة النص.
                      </Alert>
                      <Button
                        icon={RotateCcw}
                        onClick={() => renewExpired(entry.id)}
                      >
                        إنشاء محاولة جديدة
                      </Button>
                    </div>
                  )}
                  {['needs_review', 'conflict'].includes(entry.status) &&
                    (entry.lastError?.code === 'CENTER_NOT_ELIGIBLE' ? (
                      <div className="expiration-warning">
                        <Alert tone="warning">
                          لم يُرسل هذا الطلب لأن المركز الذي اخترته توقف عن
                          استقبال الطلبات. أنشئ طلبًا جديدًا واختر مركزًا متاحًا.
                        </Alert>
                        <Link className={buttonClass()} to="/request">
                          <HandHeart className="btn-glyph" aria-hidden="true" />
                          طلب جديد لمركز آخر
                        </Link>
                      </div>
                    ) : (
                      <p className="inline-feedback warning-text">
                        <TriangleAlert aria-hidden="true" />
                        لم نعد المحاولة تلقائيًا لأن الخادم رفض الطلب بشكل نهائي.
                      </p>
                    ))}
                </article>
              ))}
            </div>
          )}

          <div className="status-explainer">
            <strong>كيف تعمل الطلبات المحفوظة؟</strong>
            <ol>
              <li>عند انقطاع الاتصال يُحفظ الطلب على هذا الجهاز فقط.</li>
              <li>
                عند عودة الاتصال نحاول إرساله تلقائيًا، أو اضغط «مزامنة الآن».
              </li>
              <li>
                يُعتبر الطلب مُرسلًا فقط عند ظهور كود المتابعة هنا. احفظ الكود
                فورًا.
              </li>
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
