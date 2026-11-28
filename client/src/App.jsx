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

function App() {
  return (
    <OfflineProvider>
      <Routes>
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
    </OfflineProvider>
  );
}

export default App;
