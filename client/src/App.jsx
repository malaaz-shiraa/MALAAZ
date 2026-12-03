import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';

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
import { PlatformAdminRoute } from './auth/PlatformAdminRoute.jsx';
import { ToastProvider } from './components/ui/Toast.jsx';
import { LoadingState } from './components/Feedback.jsx';
import { RouteErrorBoundary } from './components/RouteErrorBoundary.jsx';

// Staff and administration screens are split out so the citizen portal,
// often used on weak connections, downloads only what it needs.
const named = (loader, name) =>
  lazy(() => loader().then((module) => ({ default: module[name] })));
const StaffLayout = named(
  () => import('./components/StaffLayout.jsx'),
  'StaffLayout',
);
const StaffLoginPage = named(
  () => import('./pages/StaffLoginPage.jsx'),
  'StaffLoginPage',
);
const StaffDashboardPage = named(
  () => import('./pages/StaffDashboardPage.jsx'),
  'StaffDashboardPage',
);
const StaffRequestsPage = named(
  () => import('./pages/StaffRequestsPage.jsx'),
  'StaffRequestsPage',
);
const StaffRequestDetailPage = named(
  () => import('./pages/StaffRequestDetailPage.jsx'),
  'StaffRequestDetailPage',
);
const AccessDeniedPage = named(
  () => import('./pages/AccessDeniedPage.jsx'),
  'AccessDeniedPage',
);
const StaffCenterPage = named(
  () => import('./pages/StaffCenterPage.jsx'),
  'StaffCenterPage',
);
const AdminCentersPage = named(
  () => import('./pages/AdminCentersPage.jsx'),
  'AdminCentersPage',
);
const OrganizationsPage = named(
  () => import('./pages/OrganizationsPage.jsx'),
  'OrganizationsPage',
);
const OrganizationDetailPage = named(
  () => import('./pages/OrganizationDetailPage.jsx'),
  'OrganizationDetailPage',
);
const StaffUsersPage = named(
  () => import('./pages/StaffUsersPage.jsx'),
  'StaffUsersPage',
);
const StaffUserDetailPage = named(
  () => import('./pages/StaffUserDetailPage.jsx'),
  'StaffUserDetailPage',
);
const StaffFinancePage = named(
  () => import('./pages/StaffFinancePage.jsx'),
  'StaffFinancePage',
);
const StaffDonationsPage = named(
  () => import('./pages/StaffDonationsPage.jsx'),
  'StaffDonationsPage',
);
const DonatePage = named(() => import('./pages/DonatePage.jsx'), 'DonatePage');
const TransparencyPage = named(
  () => import('./pages/TransparencyPage.jsx'),
  'TransparencyPage',
);
const CenterOwnershipPage = named(
  () => import('./pages/CenterOwnershipPage.jsx'),
  'CenterOwnershipPage',
);

function App() {
  return (
    <OfflineProvider>
      <AuthProvider>
        <ToastProvider>
          <RouteErrorBoundary>
            <Suspense
              fallback={
                <div className="route-loading">
                  <LoadingState />
                </div>
              }
            >
              <Routes>
                <Route path="staff/login" element={<StaffLoginPage />} />
                <Route path="staff" element={<StaffLayout />}>
                  <Route index element={<StaffDashboardPage />} />
                  <Route path="requests" element={<StaffRequestsPage />} />
                  <Route
                    path="requests/:id"
                    element={<StaffRequestDetailPage />}
                  />
                  <Route path="centers/:id" element={<StaffCenterPage />} />
                  <Route path="finance" element={<StaffFinancePage />} />
                  <Route path="access-denied" element={<AccessDeniedPage />} />
                  <Route element={<PlatformAdminRoute />}>
                    <Route
                      path="organizations"
                      element={<OrganizationsPage />}
                    />
                    <Route
                      path="organizations/:id"
                      element={<OrganizationDetailPage />}
                    />
                    <Route path="users" element={<StaffUsersPage />} />
                    <Route path="users/:id" element={<StaffUserDetailPage />} />
                    <Route path="centers" element={<AdminCentersPage />} />
                    <Route path="donations" element={<StaffDonationsPage />} />
                    <Route
                      path="centers/:id/ownership"
                      element={<CenterOwnershipPage />}
                    />
                  </Route>
                </Route>
                <Route element={<AppLayout />}>
                  <Route index element={<HomePage />} />
                  <Route path="request" element={<RequestPage />} />
                  <Route
                    path="chat"
                    element={
                      <Navigate to="/" replace state={{ openChat: true }} />
                    }
                  />
                  <Route
                    path="offline-requests"
                    element={<OfflineQueuePage />}
                  />
                  <Route path="track" element={<TrackingPage />} />
                  <Route path="centers" element={<CentersPage />} />
                  <Route path="centers/:id" element={<CenterDetailPage />} />
                  <Route path="guide" element={<GuidePage />} />
                  <Route path="guide/:id" element={<GuideArticlePage />} />
                  <Route path="donate" element={<DonatePage />} />
                  <Route path="transparency" element={<TransparencyPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </Suspense>
          </RouteErrorBoundary>
        </ToastProvider>
      </AuthProvider>
    </OfflineProvider>
  );
}

export default App;
