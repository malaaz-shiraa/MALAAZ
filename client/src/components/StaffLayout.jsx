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
        القائمة
      </button>
      <aside className={`staff-sidebar ${open ? 'is-open' : ''}`}>
        <div className="staff-brand">ملاذ | لوحة المنظمة</div>
        <nav>
          <NavLink to="/staff" end>
            نظرة عامة
          </NavLink>
          <NavLink to="/staff/requests">طلبات المساعدة</NavLink>
          {user.roles.includes('platform_admin') && (
            <>
              <NavLink to="/staff/organizations">المنظمات</NavLink>
              <NavLink to="/staff/users">حسابات الفريق</NavLink>
            </>
          )}
        </nav>
      </aside>
      <div className="staff-main">
        <header className="staff-header">
          <div>
            <strong>{user.displayName}</strong>
            <small>{user.roles.join('، ')}</small>
          </div>
          <button onClick={logout}>تسجيل الخروج</button>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
