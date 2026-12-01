import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronLeft } from 'lucide-react';
import type { TVShow } from '../api/tmdb';
import { fetchPopularShows, fetchTrendingShows, getPosterUrl } from '../api/tmdb';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import { Notice, Spinner } from './ui';

interface AuthConfig { google: boolean; email: boolean; database: boolean; missing: string[] }
type Mode = 'login' | 'signup';

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="18" height="18">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.87c-.58 2.96-2.26 5.48-4.74 7.18l7.65 5.94c4.47-4.13 7.2-10.2 7.2-17.59Z" />
      <path fill="#FBBC05" d="M10.54 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.2a23.96 23.96 0 0 0 0 21.58l7.98-6.2Z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.81l-7.65-5.94c-2.13 1.43-4.85 2.27-8.25 2.27-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.2C6.51 42.63 14.62 48 24 48Z" />
    </svg>
  );
}

function PosterWall() {
  const [shows, setShows] = useState<TVShow[]>([]);
  useEffect(() => {
    Promise.allSettled([fetchTrendingShows(), fetchPopularShows()]).then((results) => {
      const all = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
      setShows([...new Map(all.map((show) => [show.id, show])).values()]);
    });
  }, []);
  const posters = shows.map((show) => getPosterUrl(show.poster_path, 'w342')).filter(Boolean) as string[];
  const columns = [0, 1, 2].map((column) => posters.filter((_, index) => index % 3 === column));
  return (
    <div className="poster-wall" aria-hidden="true">
      {columns.map((column, index) => (
        <div className={`poster-wall-col ${index === 1 ? 'reverse' : ''}`} key={index}>
          {[...column, ...column].map((src, posterIndex) => <img key={`${src}-${posterIndex}`} src={src} alt="" />)}
        </div>
      ))}
    </div>
  );
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthPage({ mode: initialMode }: { mode: Mode }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, status, refresh } = useAuth();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const isSignup = mode === 'signup';
  const next = params.get('next') || '';
  const destination = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const oauthError = params.get('error');

  useEffect(() => { setMode(initialMode); }, [initialMode]);

  useEffect(() => {
    fetch('/api/auth/config').then((response) => response.json()).then(setConfig).catch(() => setConfig({ google: false, email: false, database: false, missing: [] }));
  }, []);

  useEffect(() => {
    document.title = `${isSignup ? 'Create account' : 'Sign in'} · Afterword`;
    return () => { document.title = 'Afterword · TV recaps'; };
  }, [isSignup]);

  if (status === 'ready' && user) return <Navigate to={destination} replace />;

  function switchMode() {
    const nextMode: Mode = isSignup ? 'login' : 'signup';
    setMode(nextMode);
    setErrors({});
    navigate(`/${nextMode}${next ? `?next=${encodeURIComponent(next)}` : ''}`, { replace: true });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: typeof errors = {};
    if (!email.trim()) found.email = 'Email required';
    else if (!EMAIL_PATTERN.test(email.trim())) found.email = 'Invalid email';
    if (!password) found.password = 'Password required';
    else if (isSignup && password.length < 8) found.password = '8+ characters';
    if (Object.keys(found).length) {
      setErrors(found);
      setShake((value) => value + 1);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const response = await fetch(isSignup ? '/api/auth/signup' : '/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isSignup ? { name, email, password } : { email, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrors({ form: data.error || 'Something went wrong. Try again.' });
        setShake((value) => value + 1);
        return;
      }
      await refresh();
      const first = (data.user?.name || name || '').trim().split(' ')[0];
      toast(isSignup ? `Welcome to Afterword${first ? `, ${first}` : ''}!` : `Welcome back${first ? `, ${first}` : ''}! You’re signed in.`);
      navigate(destination, { replace: true });
    } catch {
      setErrors({ form: 'No connection. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  const googleReady = config?.google && config.database;
  const googleHref = `/api/auth/google?flow=${mode}&next=${encodeURIComponent(next)}`;
  const emailReady = !config || (config.email && config.database);

  return (
    <div className="auth-layout">
      <section className="auth-panel">
        <Link to="/" className="back-link" style={{ alignSelf: 'flex-start' }}><ChevronLeft size={18} /> Back</Link>
        <div className="auth-card">
          <h1>{isSignup ? 'Create account' : 'Sign in'}</h1>

          {oauthError && <Notice>{oauthError}</Notice>}
          {errors.form && <Notice>{errors.form}</Notice>}
          {config && !emailReady && <Notice tone="info">Accounts are unavailable right now.</Notice>}

          <form key={shake} className={`auth-form ${shake ? 'shake' : ''}`} onSubmit={submit} noValidate>
            {isSignup && (
              <div className="field">
                <label htmlFor="auth-name">Name</label>
                <input id="auth-name" className="input" type="text" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
              </div>
            )}
            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email" className="input" type="email" autoComplete="email" inputMode="email"
                value={email} onChange={(event) => setEmail(event.target.value)}
                aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'auth-email-error' : undefined}
              />
              {errors.email && <span id="auth-email-error" className="field-hint error">{errors.email}</span>}
            </div>
            <div className="field">
              <div className="field-head">
                <label htmlFor="auth-password">Password</label>
              </div>
              <div className="password-field">
                <input
                  id="auth-password" className="input" type={showPassword ? 'text' : 'password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  value={password} onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={Boolean(errors.password)} aria-describedby="auth-password-hint"
                />
                <button type="button" className="password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              {(errors.password || isSignup) && (
                <span id="auth-password-hint" className={`field-hint ${errors.password ? 'error' : ''}`}>{errors.password || '8+ characters'}</span>
              )}
            </div>
            <button type="submit" className="button button-primary button-block" style={{ height: 48 }} disabled={busy || !emailReady}>
              {busy && <Spinner size={16} />}
              {busy ? (isSignup ? 'Creating account…' : 'Signing in…') : (isSignup ? 'Create account' : 'Sign in')}
            </button>
          </form>

          <div className="divider"><span>or</span></div>

          {googleReady ? (
            <a className="button button-google button-block" href={googleHref}><GoogleIcon /> Continue with Google</a>
          ) : (
            <span className="button button-google button-block is-disabled" aria-disabled="true"><GoogleIcon /> Continue with Google</span>
          )}

          <div className="auth-switch">
            <p>
              {isSignup ? 'Have an account? ' : 'No account? '}
              <button type="button" className="text-button" onClick={switchMode}>{isSignup ? 'Sign in' : 'Create one'}</button>
            </p>
            <Link to="/shows" className="auth-guest">Continue as guest</Link>
            {isSignup && (
              <p className="auth-legal">By creating an account you agree to the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy policy</Link>.</p>
            )}
          </div>
        </div>
      </section>

      <section className="auth-visual" aria-label="Popular shows">
        <PosterWall />
        <div className="auth-visual-scrim" />
        <div className="auth-visual-copy">
          <h2>Never lose the plot</h2>
          <ul>
            <li><Check size={16} /> Spoiler-free recaps</li>
            <li><Check size={16} /> Saved library</li>
            <li><Check size={16} /> Share links</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
