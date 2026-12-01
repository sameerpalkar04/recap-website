import { Link } from 'react-router-dom';
import { Logo } from './Navbar';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <Link to="/" aria-label="Afterword home" style={{ color: '#fff' }}><Logo /></Link>
        <nav className="footer-links" aria-label="Footer">
          <Link to="/guide">User guide</Link>
          <Link to="/shows">Browse</Link>
          <Link to="/developers">Developer guide</Link>
          <Link to="/settings">Settings</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </nav>
        <p className="footer-legal">
          © {new Date().getFullYear()} Afterword · Data from TMDB and TVmaze. This product uses the TMDB API but is not endorsed or certified by TMDB.
        </p>
      </div>
    </footer>
  );
}
