import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Film } from 'lucide-react';

/** Seconds since `active` became true; resets when it turns false. */
// eslint-disable-next-line react-refresh/only-export-components
export function useElapsed(active: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active) { setSeconds(0); return; }
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return seconds;
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Loader({ label }: { label: string }) {
  const elapsed = useElapsed(true);
  return (
    <div className="loader" role="status">
      <Spinner />
      <span>{label}{elapsed >= 3 ? ` · ${elapsed}s` : ''}</span>
    </div>
  );
}

export function Notice({ tone = 'error', children }: { tone?: 'error' | 'info'; children: ReactNode }) {
  return <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

/** Sets the browser tab title while a page is open. */
// eslint-disable-next-line react-refresh/only-export-components
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} · Afterword`;
    return () => { document.title = 'Afterword · TV recaps'; };
  }, [title]);
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Film size={22} /></div>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Poster({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  return src
    ? <img className={`poster ${className}`} src={src} alt={alt} loading="lazy" />
    : <div className={`poster poster-fallback ${className}`} role="img" aria-label={alt}><Film size={28} /></div>;
}

export function PageHeader({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <header className="page-header">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {children && <p className="page-lede">{children}</p>}
    </header>
  );
}

/** Goes back within the app, or to `fallback` when the page was opened directly. */
export function BackButton({ fallback = '/shows', label = 'Back', className = '' }: { fallback?: string; label?: string; className?: string }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className={`back-button ${className}`}
      onClick={() => {
        const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
        if (idx > 0) navigate(-1);
        else navigate(fallback);
      }}
    >
      <ChevronLeft size={18} aria-hidden="true" /> {label}
    </button>
  );
}
