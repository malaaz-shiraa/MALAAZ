import { Route, Routes } from 'react-router';

import { AppLayout } from './components/AppLayout.jsx';
import { CenterDetailPage } from './pages/CenterDetailPage.jsx';
import { CentersPage } from './pages/CentersPage.jsx';
import { GuideArticlePage } from './pages/GuideArticlePage.jsx';
import { GuidePage } from './pages/GuidePage.jsx';
import { HomePage } from './pages/HomePage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { RequestPage } from './pages/RequestPage.jsx';
import { OfflineQueuePage } from './pages/OfflineQueuePage.jsx';
import { TrackingPage } from './pages/TrackingPage.jsx';
import { OfflineProvider } from './offline/OfflineProvider.jsx';
import { AuthProvider } from './auth/AuthProvider.jsx';
import { StaffLayout } from './components/StaffLayout.jsx';
import { StaffLoginPage } from './pages/StaffLoginPage.jsx';
import { StaffDashboardPage } from './pages/StaffDashboardPage.jsx';
import { StaffRequestsPage } from './pages/StaffRequestsPage.jsx';
import { StaffRequestDetailPage } from './pages/StaffRequestDetailPage.jsx';
import { AccessDeniedPage } from './pages/AccessDeniedPage.jsx';
import { AdminCentersPage } from './pages/AdminCentersPage.jsx';
import { PlatformAdminRoute } from './auth/PlatformAdminRoute.jsx';
import { OrganizationsPage } from './pages/OrganizationsPage.jsx';
import { OrganizationDetailPage } from './pages/OrganizationDetailPage.jsx';
import { StaffUsersPage } from './pages/StaffUsersPage.jsx';
import { StaffUserDetailPage } from './pages/StaffUserDetailPage.jsx';
import { CenterOwnershipPage } from './pages/CenterOwnershipPage.jsx';
import { ToastProvider } from './components/ui/Toast.jsx';

function App() {
  return (
    <OfflineProvider>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="staff/login" element={<StaffLoginPage />} />
            <Route path="staff" element={<StaffLayout />}>
              <Route index element={<StaffDashboardPage />} />
              <Route path="requests" element={<StaffRequestsPage />} />
              <Route path="requests/:id" element={<StaffRequestDetailPage />} />
              <Route path="access-denied" element={<AccessDeniedPage />} />
              <Route element={<PlatformAdminRoute />}>
                <Route path="organizations" element={<OrganizationsPage />} />
                <Route
                  path="organizations/:id"
                  element={<OrganizationDetailPage />}
                />
                <Route path="users" element={<StaffUsersPage />} />
                <Route path="users/:id" element={<StaffUserDetailPage />} />
                <Route path="centers" element={<AdminCentersPage />} />
                <Route
                  path="centers/:id/ownership"
                  element={<CenterOwnershipPage />}
                />
              </Route>
            </Route>
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="request" element={<RequestPage />} />
              <Route path="offline-requests" element={<OfflineQueuePage />} />
              <Route path="track" element={<TrackingPage />} />
              <Route path="centers" element={<CentersPage />} />
              <Route path="centers/:id" element={<CenterDetailPage />} />
              <Route path="guide" element={<GuidePage />} />
              <Route path="guide/:id" element={<GuideArticlePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </OfflineProvider>
  );
}

export default App;
