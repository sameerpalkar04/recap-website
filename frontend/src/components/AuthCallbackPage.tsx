import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { XCircle } from 'lucide-react';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import { Logo } from './Navbar';
import { Spinner, usePageTitle } from './ui';

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  usePageTitle('Signing in');
  const { refresh, user, status } = useAuth();
  const [checked, setChecked] = useState(false);
  const success = params.get('status') === 'success';
  const next = params.get('next');
  const destination = next?.startsWith('/') && !next.startsWith('//') ? next : '/';

  useEffect(() => {
    if (!success) { setChecked(true); return; }
    void refresh().finally(() => setChecked(true));
  }, [success, refresh]);

  const verifying = !checked || status === 'checking';
  const signedIn = checked && Boolean(user);
  const toast = useToast();
  const greeted = useRef(false);

  useEffect(() => {
    if (!signedIn || greeted.current) return;
    greeted.current = true;
    const first = user!.name.split(' ')[0];
    toast(params.get('flow') === 'signup' ? `Welcome to Afterword, ${first}!` : `Welcome back, ${first}! You’re signed in.`);
  }, [signedIn, user, params, toast]);

  // Signed in: go straight on, with no in-between screen.
  if (signedIn) return <Navigate to={destination} replace />;

  if (verifying) {
    return (
      <div className="callback-page" role="status" aria-live="polite">
        <div className="callback-loader">
          <Spinner size={28} />
          <span className="muted">Signing you in…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="callback-page">
      <div className="callback-card">
        <Logo />
        <XCircle size={36} className="text-danger" />
        <h1>Sign-in didn’t finish</h1>
        <p className="muted">Something went wrong while verifying your account. Please try again.</p>
        <Link className="button button-primary" to="/login">Try again</Link>
      </div>
    </div>
  );
}
