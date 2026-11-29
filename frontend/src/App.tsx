import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth';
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
import SettingsPage from './components/SettingsPage';
import UserGuidePage from './components/UserGuidePage';
import DeveloperGuidePage from './components/DeveloperGuidePage';
import './styles.css';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function Layout() {
  const { pathname } = useLocation();
  const bare = pathname === '/login' || pathname === '/signup' || pathname === '/auth/callback';
  return (
    <>
      <ScrollToTop />
      {!bare && <Navbar />}
      <main className={bare ? 'main-bare' : 'main'}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/shows" element={<ShowsPage />} />
          <Route path="/show/:showId" element={<ShowPage />} />
          <Route path="/recaps" element={<MyRecapsPage />} />
          <Route path="/recaps/:recapId" element={<RecapPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/guide" element={<UserGuidePage />} />
          <Route path="/developers" element={<DeveloperGuidePage />} />
          <Route path="/r/:recapId" element={<SharedRecapPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      {!bare && <Footer />}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout />
      </BrowserRouter>
    </AuthProvider>
  );
}
