import { Link } from 'react-router';

const steps = [
  ['01', 'اكتب طلبك', 'اشرح احتياجك بالعربية دون اسم أو رقم هاتف.'],
  ['02', 'اختر مركزًا', 'استخدم أقرب مركز محليًا أو اختره بنفسك.'],
  ['03', 'احتفظ بالكود', 'تابع حالة الطلب لاحقًا باستخدام الكود فقط.'],
];

export function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="hero-kicker">منصة مساعدة إنسانية آمنة</span>
            <h1>
              المساعدة تبدأ
              <br />
              <em>بخطوة واضحة.</em>
            </h1>
            <p>
              ملاذ يربط المتضررين بمراكز المساعدة النشطة، دون حسابات أو بيانات
              شخصية غير ضرورية.
            </p>
            <div className="hero-actions">
              <Link className="button primary" to="/request">
                أرسل طلب مساعدة
              </Link>
              <Link className="button secondary" to="/track">
                تابع طلبك
              </Link>
            </div>
            <div className="privacy-note">
              <span aria-hidden="true">◉</span> موقعك يُستخدم على جهازك فقط ولا
              يصل إلى خوادمنا.
            </div>
          </div>
          <div className="hero-panel" aria-label="خدمات ملاذ">
            <div className="panel-orbit">
              <span>ملاذ</span>
            </div>
            <div className="floating-card card-a">
              <span>مراكز مساعدة موثّقة</span>
            </div>
            <div className="floating-card card-b">
              <span>دليل إرشادي واضح</span>
            </div>
            <div className="floating-card card-c">
              <span className="live-dot" />
              حالة تشغيل محدثة
            </div>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">كيف يعمل ملاذ؟</span>
            <h2>من الطلب إلى المتابعة في ثلاث خطوات</h2>
          </div>
          <div className="steps-grid">
            {steps.map(([number, title, body]) => (
              <article className="step-card" key={number}>
                <span>{number}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
      <section className="section soft-section">
        <div className="container feature-grid">
          <Link to="/centers" className="feature-card teal">
            <span className="feature-icon">⌖</span>
            <div>
              <span className="eyebrow">بالقرب منك</span>
              <h2>اعثر على مركز مساعدة نشط</h2>
              <p>استعرض المراكز حسب المحافظة والمدينة ونوع الخدمة.</p>
            </div>
            <strong>استعرض المراكز ←</strong>
          </Link>
          <Link to="/guide" className="feature-card sand">
            <span className="feature-icon">✦</span>
            <div>
              <span className="eyebrow">حتى عند الأزمات</span>
              <h2>إرشادات موثوقة للطوارئ</h2>
              <p>خطوات عملية ومصادر واضحة تساعدك على التصرف بأمان.</p>
            </div>
            <strong>افتح الدليل ←</strong>
          </Link>
        </div>
      </section>
    </>
  );
}
