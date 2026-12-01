import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import type { ThemePreference } from '../theme';
import { useTheme } from '../theme';
import type { NarrationSettings, VoiceGender } from './narration';
import { loadSettings, NARRATION_RATES, saveNarrationSettings, VOICE_LABELS } from './narration';
import { Notice, Spinner } from './ui';
import UsageMeter from './UsageMeter';

type Section = 'appearance' | 'narration' | 'password';

const THEMES: { value: ThemePreference; label: string; hint: string; preview: string; line: string; accent: string }[] = [
  { value: 'system', label: 'System', hint: 'Match your device', preview: 'linear-gradient(90deg, #f6f7f9 50%, #131317 50%)', line: '#9aa1ae', accent: '#3f7df4' },
  { value: 'light', label: 'Light', hint: 'Always light', preview: '#f6f7f9', line: '#cfd4dd', accent: '#2563eb' },
  { value: 'dark', label: 'Dark', hint: 'Always dark', preview: '#131317', line: '#34343c', accent: '#5b9bff' },
];

const VOICE_HINTS: Record<VoiceGender, string> = { female: 'Warm and conversational', male: 'Clear and measured' };

function Saved({ show }: { show: boolean }) {
  if (!show) return null;
  return <span className="saved-flag" role="status"><Check size={14} strokeWidth={2.5} /> Saved</span>;
}

function PasswordForm({ hasPassword, onDone }: { hasPassword: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next.length < 8) { setError('New password: 8+ characters'); return; }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Couldn’t change the password.');
      onDone();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Couldn’t change the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="inline-form" onSubmit={submit} noValidate>
      {error && <Notice>{error}</Notice>}
      {hasPassword && (
        <div className="field">
          <label htmlFor="current-password">Current password</label>
          <input id="current-password" className="input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
        </div>
      )}
      <div className="field">
        <label htmlFor="new-password">New password</label>
        <input id="new-password" className="input" type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} aria-describedby="new-password-hint" />
        <span id="new-password-hint" className="field-hint">8+ characters. Other devices will be signed out.</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" className="button button-primary button-sm" disabled={busy}>{busy && <Spinner size={14} />}{hasPassword ? 'Change password' : 'Set password'}</button>
      </div>
    </form>
  );
}

function DangerZone() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function deleteAccount() {
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/account', { method: 'DELETE', credentials: 'include' });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Couldn’t delete your account.');
      await signOut();
      navigate('/', { replace: true });
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Couldn’t delete your account.');
      setBusy(false);
    }
  }

  return (
    <div className="danger-zone">
      <div style={{ minWidth: 0 }}>
        <strong>Delete account</strong>
        <p>Removes your account and every saved recap. Shared links stop working. This can’t be undone.</p>
        {error && <p className="field-hint error">{error}</p>}
      </div>
      {confirming ? (
        <div className="danger-actions">
          <button type="button" className="button button-ghost button-sm" onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
          <button type="button" className="button button-danger button-sm" onClick={deleteAccount} disabled={busy}>{busy && <Spinner size={14} />}Delete everything</button>
        </div>
      ) : (
        <button type="button" className="button button-secondary button-sm" onClick={() => setConfirming(true)}>Delete account…</button>
      )}
    </div>
  );
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user, refresh, signOut } = useAuth();
  const toast = useToast();
  const { preference, setPreference } = useTheme();
  const [narration, setNarration] = useState<NarrationSettings>(loadSettings);
  const [saved, setSaved] = useState<Section | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    document.title = 'Settings · Afterword';
    return () => { document.title = 'Afterword · TV recaps'; window.clearTimeout(timer.current); };
  }, []);

  function flash(section: Section) {
    setSaved(section);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(null), 1600);
  }

  function updateNarration(patch: Partial<NarrationSettings>) {
    setNarration(saveNarrationSettings(patch));
    flash('narration');
  }

  const methods = user?.methods;
  const signInWith = methods ? [methods.password && 'Email and password', methods.google && 'Google'].filter(Boolean).join(' · ') || '—' : '—';

  return (
    <div className="container page">
      <div className="settings">
        <h1>Settings</h1>

        <section className="settings-section" aria-labelledby="appearance-heading">
          <div className="settings-section-head">
            <div>
              <h2 id="appearance-heading">Appearance</h2>
              <p>Story mode always plays in dark.</p>
            </div>
            <Saved show={saved === 'appearance'} />
          </div>
          <div className="theme-options" role="radiogroup" aria-labelledby="appearance-heading">
            {THEMES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={preference === option.value}
                className="choice"
                onClick={() => { setPreference(option.value); flash('appearance'); }}
              >
                <span className="choice-preview" aria-hidden="true" style={{ background: option.preview }}>
                  <i style={{ width: '40%', background: option.line }} />
                  <i style={{ width: '70%', background: option.line }} />
                  <i style={{ width: '30%', height: 10, marginTop: 6, background: option.accent }} />
                </span>
                <span className="choice-label"><strong>{option.label}</strong><span>{option.hint}</span></span>
              </button>
            ))}
          </div>
        </section>

        <section className="settings-section" aria-labelledby="narration-heading">
          <div className="settings-section-head">
            <div>
              <h2 id="narration-heading">Story mode narration</h2>
              <p>Used when you press Listen.</p>
            </div>
            <Saved show={saved === 'narration'} />
          </div>
          <div className="voice-choices" role="radiogroup" aria-label="Narrator">
            {(['female', 'male'] as VoiceGender[]).map((gender) => (
              <button key={gender} type="button" role="radio" aria-checked={narration.gender === gender} className="choice voice-choice" onClick={() => updateNarration({ gender })}>
                <span className="choice-label" style={{ padding: 0 }}><strong>{VOICE_LABELS[gender]}</strong><span>{VOICE_HINTS[gender]}</span></span>
                <span className="radio-dot" aria-hidden="true" />
              </button>
            ))}
          </div>
          <div className="setting-row">
            <span className="setting-name" id="speed-label">Speed</span>
            <div className="segmented segmented-sm" role="radiogroup" aria-labelledby="speed-label" style={{ minWidth: 280 }}>
              {NARRATION_RATES.map((rate) => (
                <button key={rate} type="button" role="radio" aria-checked={narration.rate === rate} className={narration.rate === rate ? 'active' : ''} onClick={() => updateNarration({ rate })}>
                  <span className="tabular">{rate}×</span>
                </button>
              ))}
            </div>
          </div>
          <div className="setting-row">
            <div>
              <span className="setting-name" id="ai-voices-label">Natural AI voices</span>
              <p>Falls back to your device’s voice when unavailable.</p>
            </div>
            <button type="button" role="switch" className="switch" aria-labelledby="ai-voices-label" aria-checked={narration.engine === 'ai'} onClick={() => updateNarration({ engine: narration.engine === 'ai' ? 'device' : 'ai' })}>
              <span aria-hidden="true" />
            </button>
          </div>
        </section>

        <section className="settings-section" aria-labelledby="usage-heading">
          <div className="settings-section-head">
            <div>
              <h2 id="usage-heading">Recap usage</h2>
              <p>New recaps are written by AI, so there’s a daily allowance.</p>
            </div>
          </div>
          <UsageMeter />
        </section>

        <section className="settings-section" aria-labelledby="account-heading">
          <div className="settings-section-head">
            <h2 id="account-heading">Account</h2>
            <Saved show={saved === 'password'} />
          </div>
          {user ? (
            <>
              <dl className="account-details">
                <dt>Name</dt><dd>{user.name}</dd>
                <dt>Email</dt><dd>{user.email}</dd>
                <dt>Signs in with</dt><dd>{signInWith}</dd>
              </dl>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button type="button" className="button button-secondary button-sm" onClick={() => setChangingPassword((value) => !value)} aria-expanded={changingPassword}>
                  {methods?.password ? 'Change password' : 'Set a password'}
                </button>
                <button type="button" className="button button-secondary button-sm" onClick={async () => { navigate('/'); await signOut(); toast('You’ve signed out. See you soon!'); }}>Sign out</button>
              </div>
              {changingPassword && (
                <PasswordForm
                  hasPassword={Boolean(methods?.password)}
                  onDone={() => { setChangingPassword(false); flash('password'); void refresh(); }}
                />
              )}
              <DangerZone />
            </>
          ) : (
            <p className="muted"><Link to="/login?next=%2Fsettings">Sign in</Link> to manage your account. Appearance and narration are saved on this device.</p>
          )}
        </section>
      </div>
    </div>
  );
}
