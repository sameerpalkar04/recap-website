import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import ErrorPage from './ErrorPage';
import { usePageTitle } from './ui';

export default function NotFoundPage() {
  usePageTitle('Page not found');
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Guess a search from the missing address, e.g. /breaking-bad → "breaking bad".
  const guess = decodeURIComponent(pathname.split('/').filter(Boolean).at(-1) ?? '').replace(/[-_+]+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 60);
  const [query, setQuery] = useState(guess.length >= 3 && !/^\d+$/.test(guess) ? guess : '');

  function search(event: FormEvent) {
    event.preventDefault();
    navigate(query.trim() ? `/shows?q=${encodeURIComponent(query.trim())}` : '/shows');
  }

  return (
    <ErrorPage
      code="404"
      title="This page doesn’t exist"
      actions={
        <form className="error-search" role="search" onSubmit={search}>
          <div className="input-icon">
            <Search size={16} aria-hidden="true" />
            <input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search for a show" aria-label="Search for a show" />
          </div>
          <button type="submit" className="button button-primary">Search</button>
        </form>
      }
      footer={<><Link to="/">Home</Link><Link to="/shows">Browse shows</Link><Link to="/recaps">My recaps</Link><Link to="/guide">User guide</Link></>}
    >
      The link may be mistyped, or the page may have moved. Try searching for the show instead.
    </ErrorPage>
  );
}
