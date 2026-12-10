import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from '@/app/AppContext';
import { UpdaterProvider } from '@/app/Updater';
import { Layout } from '@/app/Layout';
import { DemoWatcher } from '@/app/DemoWatcher';
import { Alert, Button, Skeleton, UiProvider } from '@/ui';
import { isTauri } from '@/native/runtime';

const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Ranking = lazy(() => import('@/pages/Ranking'));
const CrosshairPage = lazy(() => import('@/pages/Crosshair'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Maps = lazy(() => import('@/pages/Maps'));
const Optimizer = lazy(() => import('@/pages/Optimizer'));
const Games = lazy(() => import('@/pages/Games'));
const DataSync = lazy(() => import('@/pages/DataSync'));
const Profile = lazy(() => import('@/pages/Profile'));
const SettingsPage = lazy(() => import('@/pages/Settings'));
const Help = lazy(() => import('@/pages/Help'));
const Onboarding = lazy(() => import('@/pages/Onboarding'));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ maxWidth: 720, paddingTop: 40 }}>
        <Alert tone="danger" title="Esta tela encontrou um erro inesperado">
          <p className="mono small" style={{ margin: '6px 0 10px' }}>{this.state.error.message}</p>
          <div className="row">
            <Button onClick={() => this.setState({ error: null })}>Tentar de novo</Button>
            <Button variant="ghost" onClick={() => { window.location.hash = '#/'; this.setState({ error: null }); }}>Voltar ao Dashboard</Button>
          </div>
        </Alert>
      </div>
    );
  }
}

const Loading = () => (
  <div className="page"><Skeleton h={34} w={280} /><div className="grid g3"><Skeleton h={120} /><Skeleton h={120} /><Skeleton h={120} /></div></div>
);

function Gate() {
  const { ready, profile } = useApp();
  if (!ready) return <Loading />;
  if (isTauri() && profile && !profile.onboardedAt) return <Suspense fallback={<Loading />}><Onboarding /></Suspense>;
  return (
    <>
    {isTauri() && <DemoWatcher />}
    <Routes>
      <Route element={<Layout />}>
        {([
          ['/', Dashboard], ['/ranking', Ranking], ['/pros', Ranking], ['/crosshair', CrosshairPage], ['/analytics', Analytics], ['/maps', Maps],
          ['/optimizer', Optimizer], ['/games', Games], ['/datasync', DataSync], ['/profile', Profile], ['/settings', SettingsPage], ['/help', Help],
        ] as const).map(([path, Page]) => (
          <Route key={path} path={path} element={<ErrorBoundary key={path}><Suspense fallback={<Loading />}><Page /></Suspense></ErrorBoundary>} />
        ))}
        <Route path="*" element={<Suspense fallback={<Loading />}><Dashboard /></Suspense>} />
      </Route>
    </Routes>
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <UiProvider>
        <AppProvider>
          <UpdaterProvider>
            <Gate />
          </UpdaterProvider>
        </AppProvider>
      </UiProvider>
    </HashRouter>
  );
}
