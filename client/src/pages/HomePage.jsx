import {
  BookOpen,
  ChartPie,
  HandCoins,
  CircleCheck,
  ChevronLeft,
  HandHeart,
  KeyRound,
  ListChecks,
  LocateFixed,
  MapPin,
  MessageSquareText,
  MessageCircleHeart,
  SearchCheck,
  WifiOff,
} from 'lucide-react';
import { Link } from 'react-router';

import { EmergencyNumbers } from '../components/EmergencyNumbers.jsx';
import { buttonClass } from '../components/ui/Button.jsx';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { openCitizenChat } from '../chat/widget-events.js';

const steps = [
  {
    icon: MessageSquareText,
    title: 'اكتب طلبك',
    body: 'بالعربية، دون اسم أو رقم هاتف.',
  },
  {
    icon: MapPin,
    title: 'اختر مركزًا',
    body: 'أقرب مركز نشط يُحسب على جهازك، أو اختره بنفسك.',
  },
  {
    icon: KeyRound,
    title: 'احتفظ بالكود',
    body: 'الكود هو طريقتك الوحيدة لمتابعة الطلب.',
  },
];

// What really works without a connection (service worker + device queue).
const offlineFeatures = [
  'دليل الطوارئ وأرقام الطوارئ',
  'قائمة المراكز وحالتها عند آخر تحديث',
  'كتابة الطلب وحفظه على جهازك، ثم إرساله تلقائيًا عند عودة الاتصال',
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
  {
    to: '/donate',
    icon: HandCoins,
    title: 'تبرّع لدعم الاستجابة',
    body: 'تبرع عام أو مخصص لبند أو مركز',
  },
  {
    to: '/transparency',
    icon: ChartPie,
    title: 'أين تذهب التبرعات؟',
    body: 'أرقام الشفافية المجمعة والبنود الناقصة',
    tone: 'sand',
  },
];

export function HomePage() {
  const { offlineReady } = useOffline();
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <h1>
              اطلب المساعدة <em>وتابعها بأمان</em>
            </h1>
            <p>
              ملاذ يوصل طلبك إلى أقرب مركز مساعدة نشط، دون حسابات أو بيانات
              شخصية.
            </p>
            <div className="hero-actions">
              <Link
                className={buttonClass({ variant: 'primary', size: 'lg' })}
                to="/request"
              >
                <HandHeart className="btn-glyph" aria-hidden="true" />
                أرسل طلب مساعدة
              </Link>
              <button
                type="button"
                className={buttonClass({ variant: 'secondary', size: 'lg' })}
                onClick={openCitizenChat}
              >
                <MessageCircleHeart className="btn-glyph" aria-hidden="true" />
                تحدث مع مساعد ملاذ
              </button>
              <Link
                className={buttonClass({ variant: 'secondary', size: 'lg' })}
                to="/track"
              >
                <SearchCheck className="btn-glyph" aria-hidden="true" />
                تابع طلبك
              </Link>
            </div>
            <p className="privacy-note">
              <LocateFixed aria-hidden="true" />
              موقعك يُستخدم على جهازك فقط ولا يصل إلى خوادمنا.
            </p>
            <EmergencyNumbers
              id="home-emergency-title"
              className="home-emergency"
            />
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

      <section className="section home-info-section">
        <div className="container home-info">
          <div className="home-steps" aria-labelledby="how-it-works">
            <h2 id="how-it-works">
              <ListChecks aria-hidden="true" />
              كيف يعمل ملاذ
            </h2>
            <ol className="steps-inline">
              {steps.map(({ icon: Icon, title, body }) => (
                <li key={title}>
                  <span className="step-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <div>
                    <strong>{title}</strong>
                    <p>{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <aside className="home-offline" aria-labelledby="offline-title">
            <h2 id="offline-title">
              <WifiOff aria-hidden="true" />
              يعمل دون إنترنت
            </h2>
            <ul>
              {offlineFeatures.map((item) => (
                <li key={item}>
                  <CircleCheck aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="home-offline-status">
              {offlineReady
                ? 'هذا الجهاز جاهز للعمل دون اتصال.'
                : 'يُحفظ المحتوى على جهازك بعد أول زيارة متصلة.'}{' '}
              الخريطة نفسها تحتاج إلى إنترنت.
            </p>
          </aside>
        </div>
      </section>
    </>
  );
}
