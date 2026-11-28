import { Link } from 'react-router';

import { PageHeader } from '../components/PageHeader.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';

const statusLabels = {
  pending: 'في انتظار الإرسال',
  syncing: 'جارٍ الإرسال',
  retry_wait: 'محفوظ على الجهاز — ستتم المحاولة لاحقًا',
  needs_review: 'يحتاج إلى مراجعة',
  conflict: 'تعارض يتطلب مراجعة',
  expired: 'انتهت الصلاحية',
};

export function OfflineQueuePage() {
  const {
    entries,
    online,
    syncing,
    storageError,
    recentSuccesses,
    sync,
    renewExpired,
  } = useOffline();

  return (
    <>
      <PageHeader
        eyebrow="طلبات هذا الجهاز"
        title="الطلبات المحفوظة"
        description="الطلب المحفوظ على الجهاز لم يصل إلى المنظمة بعد. لا تغلق بيانات المتصفح قبل تأكيد الإرسال."
      />
      <section className="section">
        <div className="container narrow queue-page">
          <div className="queue-toolbar">
            <p>{online ? 'الاتصال متاح.' : 'أنت غير متصل حاليًا.'}</p>
            <button
              className="button primary"
              type="button"
              onClick={() => sync({ force: true })}
              disabled={!online || syncing}
            >
              {syncing ? 'جارٍ المزامنة...' : 'مزامنة الآن'}
            </button>
          </div>

          {storageError && (
            <div className="alert alert-error" role="alert">
              {storageError.message}
            </div>
          )}

          {recentSuccesses.map(({ localId, data }) => (
            <article className="success-card compact" key={localId}>
              <strong>تم إرسال الطلب بنجاح</strong>
              <p>احفظ كود المتابعة الآن؛ لا نخزنه في قائمة الجهاز.</p>
              <div className="tracking-code" dir="ltr">
                {data.tracking_code}
              </div>
            </article>
          ))}

          {entries.length === 0 ? (
            <div className="empty-state">
              <span aria-hidden="true">✓</span>
              <h2>لا توجد طلبات معلقة</h2>
              <p>ستظهر هنا الطلبات التي حُفظت أثناء انقطاع الاتصال.</p>
              <Link className="button secondary" to="/request">
                إنشاء طلب مساعدة
              </Link>
            </div>
          ) : (
            <div className="queue-list">
              {entries.map((entry) => (
                <article
                  className={`queue-card status-${entry.status}`}
                  key={entry.id}
                >
                  <div className="queue-card-heading">
                    <strong>
                      {statusLabels[entry.status] ?? 'حالة غير معروفة'}
                    </strong>
                    <time dateTime={entry.createdAt}>
                      {new Date(entry.createdAt).toLocaleString('ar-EG')}
                    </time>
                  </div>
                  <p>{entry.text}</p>
                  <small>عدد محاولات الإرسال: {entry.attemptCount}</small>
                  {entry.status === 'expired' && (
                    <div className="expiration-warning">
                      <p>
                        انتهت مهلة الحفظ. لن يُرسل هذا الطلب تلقائيًا. يمكنك إنشاء
                        محاولة جديدة بمفتاح جديد بعد مراجعة النص.
                      </p>
                      <button
                        className="button secondary"
                        type="button"
                        onClick={() => renewExpired(entry.id)}
                      >
                        إنشاء محاولة جديدة
                      </button>
                    </div>
                  )}
                  {['needs_review', 'conflict'].includes(entry.status) && (
                    <p className="warning-text">
                      لم نعد المحاولة تلقائيًا لأن الخادم رفض الطلب بشكل نهائي.
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
