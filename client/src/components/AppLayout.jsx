import { NavLink, Outlet } from 'react-router';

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
  return (
    <div className="site-shell">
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
