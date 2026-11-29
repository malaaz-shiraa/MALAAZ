import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Navigate, Outlet, useNavigate } from 'react-router';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.jsx';
export function StaffLayout() {
  const { user, loading } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (loading)
    return <main className="staff-loading">جاري التحقق من الجلسة…</main>;
  if (!user) return <Navigate to="/staff/login" replace />;
  const logout = async () => {
    await api.logout();
    queryClient.setQueryData(['staff-session'], null);
    navigate('/staff/login');
  };
  return (
    <div className="staff-shell" dir="rtl">
      <button
        className="staff-menu-button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <span aria-hidden="true">☰</span> القائمة
      </button>
      <aside className={`staff-sidebar ${open ? 'is-open' : ''}`}>
        <div className="staff-brand">
          <img src="/icons/malaz.svg" alt="" />
          <span>
            <strong>ملاذ</strong>
            <small>لوحة العمليات</small>
          </span>
        </div>
        <p className="staff-nav-label">مساحة العمل</p>
        <nav>
          <NavLink to="/staff" end>
            <span aria-hidden="true">◫</span> نظرة عامة
          </NavLink>
          <NavLink to="/staff/requests">
            <span aria-hidden="true">≡</span> طلبات المساعدة
          </NavLink>
          {user.roles.includes('platform_admin') && (
            <>
              <NavLink to="/staff/organizations">
                <span aria-hidden="true">◇</span> المنظمات
              </NavLink>
              <NavLink to="/staff/users">
                <span aria-hidden="true">♙</span> حسابات الفريق
              </NavLink>
            </>
          )}
        </nav>
        <div className="staff-sidebar-foot">
          <span aria-hidden="true">●</span>
          <div>
            <strong>النظام متصل</strong>
            <small>تحديثات العمليات متاحة</small>
          </div>
        </div>
      </aside>
      <div className="staff-main">
        <header className="staff-header">
          <div className="staff-header-identity">
            <span className="staff-avatar" aria-hidden="true">
              {user.displayName.slice(0, 1)}
            </span>
            <div>
              <strong>{user.displayName}</strong>
              <small>{user.roles.join('، ')}</small>
            </div>
          </div>
          <button className="staff-logout" onClick={logout}>
            تسجيل الخروج
          </button>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
