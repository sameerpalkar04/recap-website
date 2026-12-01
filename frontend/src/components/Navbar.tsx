import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Library, LogOut, Settings } from 'lucide-react';
import { useAuth } from '../auth';
import { useToast } from '../toast';

export function Logo() {
  return (
    <span className="logo">
      <span className="logo-mark" aria-hidden="true">A</span>
      <span className="logo-word">Afterword</span>
    </span>
  );
}

export default function Navbar() {
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const toast = useToast();
  const location = useLocation();
  // Come back to the current page after signing in (but not to the sign-in pages themselves).
  const here = `${location.pathname}${location.search}`;
  const signInHref = /^\/(login|signup|auth)/.test(location.pathname) || here === '/' ? '/login' : `/login?next=${encodeURIComponent(here)}`;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Link to="/" className="navbar-brand" aria-label="Afterword home"><Logo /></Link>

        <nav className="navbar-links" aria-label="Main">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/shows">Browse</NavLink>
          <NavLink to="/recaps">My recaps</NavLink>
        </nav>

        <div className="navbar-actions">
          <NavLink to="/settings" className="icon-button navbar-settings" aria-label="Settings" title="Settings">
            <Settings size={18} />
          </NavLink>
          {user ? (
            <div className="account" ref={menuRef}>
              <button type="button" className="avatar-button" aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Account menu" onClick={() => setMenuOpen((open) => !open)}>
                {user.picture
                  ? <img src={user.picture} alt="" referrerPolicy="no-referrer" />
                  : <span>{user.name.trim().charAt(0).toUpperCase()}</span>}
              </button>
              {menuOpen && (
                <div className="menu" role="menu">
                  <div className="menu-header">
                    <strong>{user.name}</strong>
                    <span>{user.email}</span>
                  </div>
                  <Link role="menuitem" to="/recaps" onClick={() => setMenuOpen(false)}><Library size={16} /> My recaps</Link>
                  <Link role="menuitem" to="/settings" onClick={() => setMenuOpen(false)}><Settings size={16} /> Settings</Link>
                  <button role="menuitem" type="button" onClick={async () => { setMenuOpen(false); navigate('/'); await signOut(); toast('You’ve signed out. See you soon!'); }}><LogOut size={16} /> Sign out</button>
                </div>
              )}
            </div>
          ) : (
            <Link to={signInHref} className="button button-primary button-sm">Sign in</Link>
          )}
        </div>
      </div>
    </header>
  );
}
