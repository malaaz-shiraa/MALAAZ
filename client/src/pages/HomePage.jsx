import {
  BookOpen,
  ChevronLeft,
  CloudUpload,
  EyeOff,
  HandHeart,
  KeyRound,
  LocateFixed,
  MapPin,
  MessageSquareText,
  SearchCheck,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { Link } from 'react-router';

import { buttonClass } from '../components/ui/Button.jsx';

const steps = [
  {
    number: '01',
    icon: MessageSquareText,
    title: 'اكتب طلبك',
    body: 'اشرح احتياجك بالعربية دون اسم أو رقم هاتف.',
  },
  {
    number: '02',
    icon: MapPin,
    title: 'اختر مركزًا',
    body: 'استخدم أقرب مركز محليًا أو اختره بنفسك.',
  },
  {
    number: '03',
    icon: KeyRound,
    title: 'احتفظ بالكود',
    body: 'تابع حالة الطلب لاحقًا باستخدام الكود فقط.',
  },
];

const commitments = [
  {
    icon: UserX,
    title: 'دون حسابات أو بيانات شخصية',
    body: 'لا نطلب اسمك أو رقم هاتفك لإرسال الطلب أو متابعته.',
  },
  {
    icon: LocateFixed,
    title: 'موقعك يبقى على جهازك',
    body: 'نستخدم الموقع لحساب أقرب مركز محليًا فقط، ولا نرسله إلى الخادم.',
  },
  {
    icon: CloudUpload,
    title: 'يعمل عند ضعف الشبكة',
    body: 'إذا انقطع الاتصال يُحفظ طلبك على جهازك ونحاول إرساله عند عودة الشبكة.',
  },
  {
    icon: EyeOff,
    title: 'المتابعة بالكود فقط',
    body: 'كود المتابعة يعرض حالة الطلب والمركز، دون نص الطلب.',
  },
];

const quickLinks = [
  {
    to: '/centers',
    icon: MapPin,
    title: 'اعثر على مركز قريب',
    body: 'خريطة المراكز والمستشفيات ونقاط المياه',
  },
  {
    to: '/guide',
    icon: BookOpen,
    title: 'دليل الطوارئ',
    body: 'إرشادات عملية وأرقام مهمة',
    tone: 'sand',
  },
  {
    to: '/track',
    icon: SearchCheck,
    title: 'متابعة طلب سابق',
    body: 'أدخل كود المتابعة لمعرفة الحالة',
    tone: 'info',
  },
];

export function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="hero-kicker">
              <ShieldCheck aria-hidden="true" />
              منصة مساعدة إنسانية آمنة
            </span>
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
              <Link
                className={buttonClass({ variant: 'primary', size: 'lg' })}
                to="/request"
              >
                <HandHeart className="btn-glyph" aria-hidden="true" />
                أرسل طلب مساعدة
              </Link>
              <Link
                className={buttonClass({ variant: 'secondary', size: 'lg' })}
                to="/track"
              >
                تابع طلبك
              </Link>
            </div>
            <p className="privacy-note">
              <LocateFixed aria-hidden="true" />
              موقعك يُستخدم على جهازك فقط ولا يصل إلى خوادمنا.
            </p>
          </div>
          <nav className="quick-panel" aria-label="خدمات ملاذ">
            <span className="quick-panel-title">ماذا تحتاج الآن؟</span>
            {quickLinks.map(({ to, icon: Icon, title, body, tone }) => (
              <Link
                key={to}
                to={to}
                className={`quick-link ${tone ? `tone-${tone}` : ''}`}
              >
                <span className="quick-link-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="quick-link-copy">
                  <strong>{title}</strong>
                  <small>{body}</small>
                </span>
                <ChevronLeft
                  className="quick-link-chevron"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <section className="section" aria-labelledby="how-it-works">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">كيف يعمل ملاذ؟</span>
            <h2 id="how-it-works">من الطلب إلى المتابعة في ثلاث خطوات</h2>
          </div>
          <ol className="steps-grid" style={{ listStyle: 'none' }}>
            {steps.map(({ number, icon: Icon, title, body }) => (
              <li className="step-card" key={number}>
                <div className="step-card-top">
                  <span className="step-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="step-number" aria-hidden="true">
                    {number}
                  </span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="commitments" aria-labelledby="commitments-title">
        <div className="container commitments-grid">
          <div>
            <span className="eyebrow">التزاماتنا</span>
            <h2 id="commitments-title">صُمم ملاذ ليحمي من يطلب المساعدة</h2>
          </div>
          <ul className="commitments-list">
            {commitments.map(({ icon: Icon, title, body }) => (
              <li key={title}>
                <Icon aria-hidden="true" />
                <div>
                  <strong>{title}</strong>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section">
        <div className="container feature-grid">
          <Link to="/centers" className="feature-card">
            <span className="feature-icon" aria-hidden="true">
              <MapPin />
            </span>
            <div>
              <span className="eyebrow">بالقرب منك</span>
              <h2>اعثر على مركز مساعدة نشط</h2>
              <p>استعرض المراكز حسب المحافظة والمدينة ونوع الخدمة.</p>
              <span className="text-link">
                استعرض المراكز
                <ChevronLeft aria-hidden="true" />
              </span>
            </div>
          </Link>
          <Link to="/guide" className="feature-card sand">
            <span className="feature-icon" aria-hidden="true">
              <BookOpen />
            </span>
            <div>
              <span className="eyebrow">حتى عند الأزمات</span>
              <h2>إرشادات موثوقة للطوارئ</h2>
              <p>خطوات عملية ومصادر واضحة تساعدك على التصرف بأمان.</p>
              <span className="text-link">
                افتح الدليل
                <ChevronLeft aria-hidden="true" />
              </span>
            </div>
          </Link>
        </div>
      </section>
    </>
  );
}
