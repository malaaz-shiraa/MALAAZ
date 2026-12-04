import {
  BookOpen,
  ChartPie,
  HandCoins,
  CloudUpload,
  HandHeart,
  House,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import { useOffline } from '../offline/OfflineProvider.jsx';
import { buttonClass } from './ui/Button.jsx';
import { CitizenChatWidget } from './CitizenChatWidget.jsx';

const primaryNavigation = [
  { to: '/', label: 'الرئيسية', icon: House },
  { to: '/centers', label: 'مراكز المساعدة', icon: MapPin },
  { to: '/track', label: 'متابعة طلب', icon: SearchCheck },
  { to: '/guide', label: 'دليل الطوارئ', icon: BookOpen },
  { to: '/donate', label: 'تبرّع', icon: HandCoins },
  { to: '/transparency', label: 'الشفافية', icon: ChartPie },
];

const mobileNavigation = [
  { to: '/', label: 'الرئيسية', icon: House },
  { to: '/centers', label: 'المراكز', icon: MapPin },
  { to: '/request', label: 'اطلب', icon: HandHeart, primary: true },
  { to: '/track', label: 'متابعة', icon: SearchCheck },
  { to: '/guide', label: 'الدليل', icon: BookOpen },
];

export function BrandMark({ subtitle = 'MALAZ' }) {
  return (
    <span className="brand">
      <img className="brand-logo" src="/icons/malaz-icon.svg" alt="" />
      <span className="brand-text">
        <strong>ملاذ</strong>
        <small>{subtitle}</small>
      </span>
    </span>
  );
}

function ConnectionStatus({ online, pendingCount, offlineReady }) {
  if (online && pendingCount === 0) return null;
  return (
    <div
      className={`connection-banner ${online ? 'is-online' : 'is-offline'}`}
      role="status"
    >
      <div className="container connection-banner-inner">
        {online ? (
          <CloudUpload aria-hidden="true" />
        ) : (
          <WifiOff aria-hidden="true" />
        )}
        <span>
          {online
            ? 'متصل — توجد طلبات محفوظة على هذا الجهاز لم تُرسل بعد.'
            : 'غير متصل — المحتوى المعروض قد يكون محفوظًا'}
        </span>
        {pendingCount > 0 && (
          <NavLink to="/offline-requests" className="connection-banner-link">
            {pendingCount} {pendingCount === 1 ? 'طلب محفوظ' : 'طلبات محفوظة'}
          </NavLink>
        )}
        {!online && offlineReady && (
          <small className="connection-banner-note">
            التطبيق جاهز للعمل دون اتصال
          </small>
        )}
      </div>
    </div>
  );
}

export function AppLayout() {
  const {
    online,
    pendingCount,
    offlineReady,
    updateAvailable,
    activateUpdate,
  } = useOffline();
  const { pathname } = useLocation();

  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [pathname]);

  return (
    <div className="site-shell">
      <a className="skip-link" href="#main-content">
        انتقل إلى المحتوى
      </a>
      <ConnectionStatus
        online={online}
        pendingCount={pendingCount}
        offlineReady={offlineReady}
      />
      {updateAvailable && (
        <div className="update-banner" role="status">
          <div className="container update-banner-inner">
            <RefreshCw aria-hidden="true" />
            <span>يتوفر تحديث آمن لملاذ.</span>
            <button
              type="button"
              className={buttonClass({ variant: 'secondary', size: 'sm' })}
              onClick={activateUpdate}
            >
              تحديث الآن
            </button>
          </div>
        </div>
      )}
      <header className="site-header">
        <div className="container header-inner">
          <NavLink to="/" className="brand-link" aria-label="ملاذ - الرئيسية">
            <BrandMark />
          </NavLink>
          <nav className="desktop-nav" aria-label="التنقل الرئيسي">
            {primaryNavigation.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `nav-link ${isActive ? 'active' : ''}`
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="header-actions">
            <NavLink
              to="/offline-requests"
              className={({ isActive }) =>
                `queue-chip ${pendingCount > 0 ? 'has-items' : ''} ${isActive ? 'active' : ''}`
              }
              aria-label={`الطلبات المحفوظة: ${pendingCount}`}
              title="الطلبات المحفوظة على هذا الجهاز"
            >
              <CloudUpload aria-hidden="true" />
              <span className="queue-chip-label">محفوظة</span>
              <span className="queue-chip-count tabular">{pendingCount}</span>
            </NavLink>
            {/* Staff and administrators: the existing /staff route signs in
                (if needed) and opens the dashboard for the account's role. */}
            <NavLink
              to="/staff"
              className={buttonClass({
                variant: 'secondary',
                className: 'header-staff',
              })}
              aria-label="دخول الإدارة"
              title="دخول الإدارة (للمنظمات وفرق العمل)"
            >
              <LayoutDashboard className="btn-glyph" aria-hidden="true" />
              <span className="header-staff-label">دخول الإدارة</span>
            </NavLink>
            <NavLink
              to="/request"
              className={buttonClass({
                variant: 'primary',
                className: 'header-cta',
              })}
            >
              <HandHeart className="btn-glyph" aria-hidden="true" />
              طلب مساعدة
            </NavLink>
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container footer-grid">
          <div className="footer-brand">
            <BrandMark />
            <p>وصول أوضح للمساعدة وقت الأزمات.</p>
          </div>
          <div className="footer-privacy">
            <ShieldCheck aria-hidden="true" />
            <div>
              <strong>خصوصيتك أولًا</strong>
              <p>لا نطلب اسمًا أو رقم هاتف أو نرسل موقعك للخادم.</p>
            </div>
          </div>
          <nav className="footer-links" aria-label="روابط مفيدة">
            <Link to="/guide">افتح دليل الطوارئ</Link>
            <Link to="/donate">تبرّع لدعم الاستجابة</Link>
            <Link to="/transparency">الشفافية: أين تذهب التبرعات</Link>
            <Link to="/offline-requests">الطلبات المحفوظة على الجهاز</Link>
            <Link to="/staff">دخول الإدارة</Link>
          </nav>
        </div>
        <div className="container footer-meta">
          <span>© ملاذ — منصة مساعدة إنسانية</span>
          {online && offlineReady && <span>التطبيق جاهز للعمل دون اتصال</span>}
        </div>
      </footer>
      <CitizenChatWidget />
      <nav className="mobile-tabbar" aria-label="التنقل على الهاتف">
        {mobileNavigation.map(({ to, label, icon: Icon, primary }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `tabbar-link ${primary ? 'is-primary' : ''} ${isActive ? 'active' : ''}`
            }
          >
            <span className="tabbar-icon">
              <Icon aria-hidden="true" />
            </span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
