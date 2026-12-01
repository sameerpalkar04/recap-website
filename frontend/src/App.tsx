import { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth';
import { ToastProvider } from './toast';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import LandingPage from './components/LandingPage';
import ShowsPage from './components/ShowsPage';
import ShowPage from './components/ShowPage';
import MyRecapsPage from './components/MyRecapsPage';
import AuthPage from './components/AuthPage';
import AuthCallbackPage from './components/AuthCallbackPage';
import SharedRecapPage from './components/SharedRecapPage';
import NotFoundPage from './components/NotFoundPage';
import RecapPage from './components/RecapPage';
import ErrorBoundary from './components/ErrorBoundary';
import OfflineBanner from './components/OfflineBanner';
import { Loader } from './components/ui';
import './styles.css';

// Pages most visits never open load on demand, so the first load is smaller.
const SettingsPage = lazy(() => import('./components/SettingsPage'));
const UserGuidePage = lazy(() => import('./components/UserGuidePage'));
const DeveloperGuidePage = lazy(() => import('./components/DeveloperGuidePage'));
const LegalPage = lazy(() => import('./components/LegalPage'));

/** On each page change: scroll to the top and move keyboard focus to the new page (not on first load). */
function RouteChangeEffects() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (first.current) { first.current = false; return; }
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}

function PageLoading() {
  return <div className="container page"><Loader label="Loading" /></div>;
}

function Layout() {
  const { pathname } = useLocation();
  const bare = pathname === '/login' || pathname === '/signup' || pathname === '/auth/callback';
  return (
    <>
      <RouteChangeEffects />
      <a className="skip-link" href="#main">Skip to content</a>
      <OfflineBanner />
      {!bare && <Navbar />}
      <main id="main" tabIndex={-1} className={bare ? 'main-bare' : 'main'}>
        <ErrorBoundary resetKey={pathname}>
        <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/shows" element={<ShowsPage />} />
          <Route path="/show/:showId" element={<ShowPage />} />
          <Route path="/recaps" element={<MyRecapsPage />} />
          <Route path="/recaps/:recapId" element={<RecapPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/guide" element={<UserGuidePage />} />
          <Route path="/developers" element={<DeveloperGuidePage />} />
          <Route path="/privacy" element={<LegalPage page="privacy" />} />
          <Route path="/terms" element={<LegalPage page="terms" />} />
          <Route path="/r/:recapId" element={<SharedRecapPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      {!bare && <Footer />}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ToastProvider>
          <Layout />
        </ToastProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
