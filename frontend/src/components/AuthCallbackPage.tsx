import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../auth';
import { Logo } from './Navbar';
import { Spinner } from './ui';

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refresh, user, status } = useAuth();
  const [checked, setChecked] = useState(false);
  const success = params.get('status') === 'success';
  const next = params.get('next');
  const destination = next?.startsWith('/') && !next.startsWith('//') ? next : '/recaps';

  useEffect(() => {
    if (!success) { setChecked(true); return; }
    void refresh().finally(() => setChecked(true));
  }, [success, refresh]);

  useEffect(() => {
    if (checked && user) {
      const timer = window.setTimeout(() => navigate(destination, { replace: true }), 900);
      return () => window.clearTimeout(timer);
    }
  }, [checked, user, navigate, destination]);

  const verifying = !checked || status === 'checking';
  const signedIn = checked && Boolean(user);

  return (
    <div className="callback-page">
      <div className="callback-card">
        <Logo />
        {verifying ? (
          <><Spinner size={28} /><h1>Signing you in…</h1></>
        ) : signedIn ? (
          <><CheckCircle2 size={36} className="text-success" /><h1>You’re signed in</h1><p className="muted">Welcome, {user!.name.split(' ')[0]}. Taking you to your recaps…</p></>
        ) : (
          <>
            <XCircle size={36} className="text-danger" />
            <h1>Sign-in didn’t finish</h1>
            <p className="muted">Something went wrong while verifying your account. Please try again.</p>
            <Link className="button button-primary" to="/login">Try again</Link>
          </>
        )}
      </div>
    </div>
  );
}
