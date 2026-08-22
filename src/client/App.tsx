import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { LoadingBlock } from './components/ui';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const RepositoryPage = lazy(() => import('./pages/RepositoryPage'));
const ImportVerificationPage = lazy(() => import('./pages/ImportVerificationPage'));
const ThesisDetailPage = lazy(() => import('./pages/ThesisDetailPage'));
const RelatedComparePage = lazy(() => import('./pages/RelatedComparePage'));
const AnalyticsContinuityPage = lazy(() => import('./pages/AnalyticsContinuityPage'));
const PqlWorkbenchPage = lazy(() => import('./pages/PqlWorkbenchPage'));
const EvaluationWorkbenchPage = lazy(() => import('./pages/EvaluationWorkbenchPage'));
const SettingsBackupPage = lazy(() => import('./pages/SettingsBackupPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));

function RouteFallback() {
  return (
    <div className="route-fallback">
      <LoadingBlock label="Opening this desk section…" />
    </div>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="repository" element={<RepositoryPage />} />
            <Route path="import" element={<ImportVerificationPage />} />
            <Route path="theses/:thesisId" element={<ThesisDetailPage />} />
            <Route path="related" element={<RelatedComparePage />} />
            <Route path="analytics" element={<AnalyticsContinuityPage />} />
            <Route path="pql" element={<PqlWorkbenchPage />} />
            <Route path="evaluation" element={<EvaluationWorkbenchPage />} />
            <Route path="settings" element={<SettingsBackupPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
