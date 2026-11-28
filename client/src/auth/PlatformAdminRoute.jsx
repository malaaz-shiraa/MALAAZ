import { Navigate, Outlet } from 'react-router';
import { useAuth } from './AuthProvider.jsx';
export function PlatformAdminRoute() {
  const { user } = useAuth();
  return user?.roles.includes('platform_admin') ? (
    <Outlet />
  ) : (
    <Navigate to="/staff/access-denied" replace />
  );
}
