import { NavLink, Outlet } from 'react-router';

import { useOffline } from '../offline/OfflineProvider.jsx';

const navigation = [
  ['/', 'الرئيسية'],
  ['/request', 'طلب مساعدة'],
  ['/track', 'متابعة طلب'],
  ['/centers', 'مراكز المساعدة'],
  ['/guide', 'دليل الطوارئ'],
];

function NavigationLinks({ mobile = false }) {
  return navigation.map(([to, label]) => (
    <NavLink
      key={to}
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        `${mobile ? 'mobile-nav-link' : 'nav-link'} ${isActive ? 'active' : ''}`
      }
    >
      {label}
    </NavLink>
  ));
}

export function AppLayout() {
  const {
    online,
    pendingCount,
    offlineReady,
    updateAvailable,
    activateUpdate,
  } = useOffline();
  return (
    <div className="site-shell">
      <div
        className={`connection-banner ${online ? 'online' : 'offline'}`}
        role="status"
      >
        <span>
          {online ? 'متصل' : 'غير متصل — المحتوى المعروض قد يكون محفوظًا'}
        </span>
        {pendingCount > 0 && (
          <NavLink to="/offline-requests">
            {pendingCount} {pendingCount === 1 ? 'طلب محفوظ' : 'طلبات محفوظة'}
          </NavLink>
        )}
        {online && offlineReady && <small>التطبيق جاهز للعمل دون اتصال</small>}
      </div>
      {updateAvailable && (
        <div className="update-banner" role="status">
          <span>يتوفر تحديث آمن لملاذ.</span>
          <button type="button" onClick={activateUpdate}>
            تحديث الآن
          </button>
        </div>
      )}
      <header className="site-header">
        <div className="container header-inner">
          <NavLink to="/" className="brand" aria-label="ملاذ - الرئيسية">
            <span className="brand-mark" aria-hidden="true">
              م
            </span>
            <span>
              <strong>ملاذ</strong>
              <small>MALAZ</small>
            </span>
          </NavLink>
          <nav className="desktop-nav" aria-label="التنقل الرئيسي">
            <NavigationLinks />
          </nav>
          <details className="mobile-menu">
            <summary aria-label="فتح القائمة">القائمة</summary>
            <nav aria-label="التنقل على الهاتف">
              <NavigationLinks mobile />
            </nav>
          </details>
          <NavLink
            to="/offline-requests"
            className="queue-chip"
            aria-label={`الطلبات المحفوظة: ${pendingCount}`}
          >
            محفوظة {pendingCount}
          </NavLink>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <strong>ملاذ</strong>
            <p>وصول أوضح للمساعدة وقت الأزمات.</p>
          </div>
          <div>
            <span>خصوصيتك أولًا</span>
            <p>لا نطلب اسمًا أو رقم هاتف أو نرسل موقعك للخادم.</p>
          </div>
          <NavLink to="/guide" className="text-link">
            افتح دليل الطوارئ
          </NavLink>
        </div>
      </footer>
    </div>
  );
}
