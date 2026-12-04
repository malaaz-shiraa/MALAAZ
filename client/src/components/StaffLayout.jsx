import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  HandCoins,
  KeyRound,
  Wallet,
  MapPinned,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  UsersRound,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import {
  NavLink,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router';

import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { labelFor, staffRoleLabels } from '../lib/labels.js';
import { useOffline } from '../offline/OfflineProvider.jsx';
import { BrandMark } from './AppLayout.jsx';
import { ChangePasswordDialog } from './ChangePasswordDialog.jsx';
import { Button, Spinner } from './ui/Button.jsx';
import { LoadingState } from './Feedback.jsx';
import { Avatar } from './ui/DataDisplay.jsx';
import { useToast } from './ui/Toast.jsx';

const operations = [
  { to: '/staff', label: 'نظرة عامة', icon: LayoutDashboard, end: true },
  { to: '/staff/requests', label: 'طلبات المساعدة', icon: ClipboardList },
  { to: '/staff/finance', label: 'المالية', icon: Wallet },
];
const administration = [
  { to: '/staff/organizations', label: 'المنظمات', icon: Building2 },
  { to: '/staff/centers', label: 'المراكز', icon: MapPinned },
  { to: '/staff/users', label: 'حسابات الفريق', icon: UsersRound },
  { to: '/staff/donations', label: 'سجل التبرعات', icon: HandCoins },
];

function NavGroup({ label, items }) {
  return (
    <div className="sidebar-group">
      <p className="sidebar-group-label">{label}</p>
      <ul>
        {items.map(({ to, label: itemLabel, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'active' : ''}`
              }
            >
              <Icon aria-hidden="true" />
              <span>{itemLabel}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StaffLayout() {
  const { user, loading } = useAuth();
  const { online } = useOffline();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (loading)
    return (
      <main className="staff-boot" role="status">
        <Spinner />
        <span>جاري التحقق من الجلسة…</span>
      </main>
    );
  if (!user) return <Navigate to="/staff/login" replace />;

  const isPlatformAdmin = user.roles.includes('platform_admin');
  const organizations = user.organizations ?? [];
  const primaryRole = isPlatformAdmin ? 'platform_admin' : user.roles[0];

  const logout = async () => {
    setSigningOut(true);
    try {
      await api.logout();
      queryClient.setQueryData(['staff-session'], null);
      navigate('/staff/login');
    } catch (error) {
      toast.error('تعذر تسجيل الخروج', error?.message);
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="staff-shell">
      <a className="skip-link" href="#staff-content">
        انتقل إلى المحتوى
      </a>
      <aside
        id="staff-sidebar"
        className={`staff-sidebar ${open ? 'is-open' : ''}`}
        aria-label="قائمة لوحة العمليات"
      >
        <div className="sidebar-head">
          <NavLink
            to="/staff"
            className="brand-link"
            aria-label="لوحة العمليات"
          >
            <BrandMark subtitle="لوحة العمليات" />
          </NavLink>
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            className="sidebar-close"
            onClick={() => setOpen(false)}
            aria-label="إغلاق القائمة"
          />
        </div>
        <nav className="sidebar-nav" aria-label="التنقل في لوحة العمليات">
          <NavGroup label="العمليات" items={operations} />
          {isPlatformAdmin && (
            <NavGroup label="إدارة المنصة" items={administration} />
          )}
        </nav>
        <div className="sidebar-foot">
          <div className="sidebar-scope">
            <span className="sidebar-group-label">نطاق الوصول</span>
            {isPlatformAdmin ? (
              <p>كل المنظمات والمراكز</p>
            ) : organizations.length ? (
              <ul>
                {organizations.map((organization) => (
                  <li key={organization.id}>
                    <Building2 aria-hidden="true" />
                    <span>{organization.name}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>لا توجد عضوية نشطة</p>
            )}
          </div>
          <div
            className={`sidebar-connection ${online ? 'is-online' : 'is-offline'}`}
          >
            {online ? (
              <Wifi aria-hidden="true" />
            ) : (
              <WifiOff aria-hidden="true" />
            )}
            <span>
              {online ? 'متصل بالشبكة' : 'غير متصل — قد تفشل التعديلات'}
            </span>
          </div>
        </div>
      </aside>
      {open && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="إغلاق القائمة"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="staff-main">
        <header className="staff-topbar">
          <Button
            variant="ghost"
            icon={Menu}
            className="staff-menu-button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-controls="staff-sidebar"
            aria-label="فتح القائمة"
          />
          <div className="staff-topbar-spacer" />
          <div className="staff-identity">
            <Avatar name={user.displayName} />
            <div className="staff-identity-copy">
              <strong>{user.displayName}</strong>
              <small>{labelFor(staffRoleLabels, primaryRole, 'موظف')}</small>
            </div>
          </div>
          <Button
            variant="ghost"
            icon={KeyRound}
            onClick={() => setChangingPassword(true)}
            className="staff-logout"
            aria-label="تغيير كلمة المرور"
          >
            <span className="staff-logout-label">كلمة المرور</span>
          </Button>
          <Button
            variant="ghost"
            icon={LogOut}
            onClick={logout}
            loading={signingOut}
            className="staff-logout"
            aria-label="تسجيل الخروج"
          >
            <span className="staff-logout-label">تسجيل الخروج</span>
          </Button>
        </header>
        <ChangePasswordDialog
          open={changingPassword}
          onClose={() => setChangingPassword(false)}
          username={user.username}
        />
        <main id="staff-content" className="staff-content" tabIndex={-1}>
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
