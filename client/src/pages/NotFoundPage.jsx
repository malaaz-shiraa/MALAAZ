import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="section">
      <div className="container narrow">
        <div className="empty-state">
          <span>404</span>
          <h1>الصفحة غير موجودة</h1>
          <p>ربما تغير الرابط أو لم يعد متاحًا.</p>
          <Link className="button primary" to="/">
            العودة إلى الرئيسية
          </Link>
        </div>
      </div>
    </section>
  );
}
