import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import ShowCard from './ShowCard';
import ShowAutocomplete from './ShowAutocomplete';
import { fetchPopularShowPage, peekPopularShowPage, searchShows, showPath } from '../api/tmdb';
import type { TVShow } from '../api/tmdb';
import { EmptyState, Notice, PageHeader, usePageTitle } from './ui';

/** Placeholder grid the same shape as the results, so the page doesn't jump when they arrive. */
function ShowGridSkeleton() {
  return (
    <div className="show-grid" aria-busy="true" aria-label="Loading shows">
      {Array.from({ length: 12 }, (_, index) => (
        <div key={index} style={{ display: 'grid', gap: 10 }}>
          <div className="skeleton" style={{ aspectRatio: '2 / 3', borderRadius: 12 }} />
          <div className="skeleton" style={{ height: 14, width: '70%' }} />
        </div>
      ))}
    </div>
  );
}

export default function ShowsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeQuery = searchParams.get('q')?.trim() ?? '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const [query, setQuery] = useState(activeQuery);
  const key = `${activeQuery}|${page}`;
  usePageTitle(activeQuery ? `“${activeQuery}”` : 'Browse shows');
  const [data, setData] = useState<{ key: string; shows: TVShow[]; totalPages: number; error: string } | null>(() => {
    // Coming back to Browse: show the cached list straight away.
    const cached = activeQuery ? undefined : peekPopularShowPage(page);
    return cached ? { key, shows: cached.results, totalPages: Math.min(cached.total_pages || 1, 500), error: '' } : null;
  });

  useEffect(() => { setQuery(activeQuery); }, [activeQuery]);

  useEffect(() => {
    let active = true;
    (activeQuery ? searchShows(activeQuery, page) : fetchPopularShowPage(page))
      .then((result) => { if (active) setData({ key, shows: result.results, totalPages: Math.min(result.total_pages || 1, 500), error: '' }); })
      .catch((error: unknown) => { if (active) setData({ key, shows: [], totalPages: 1, error: error instanceof Error ? error.message : 'Could not load shows.' }); });
    return () => { active = false; };
  }, [activeQuery, page, key]);

  const loading = data?.key !== key;

  function apply(term: string, nextPage = 1) {
    const params: Record<string, string> = {};
    if (term.trim()) params.q = term.trim();
    if (nextPage > 1) params.page = String(nextPage);
    setSearchParams(params);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    apply(query);
  }

  return (
    <div className="container page">
      <PageHeader title={activeQuery ? `Results for “${activeQuery}”` : 'Find a show'}>
        {activeQuery ? '' : 'Popular right now'}
      </PageHeader>

      <form className="search-bar" onSubmit={handleSubmit} role="search">
        <Search size={18} aria-hidden="true" className="search-bar-icon" />
        <ShowAutocomplete
          query={query}
          onQueryChange={setQuery}
          onSelect={(show) => navigate(showPath(show))}
          onSearch={(term) => apply(term)}
          placeholder="Search TV shows"
          ariaLabel="Search TV shows"
          inputClassName="input-lg"
        />
        {activeQuery && <button type="button" className="icon-button" aria-label="Clear search" onClick={() => { setQuery(''); apply(''); }}><X size={18} /></button>}
        <button type="submit" className="button button-primary">Search</button>
      </form>

      {loading ? <ShowGridSkeleton /> : data?.error ? <Notice>{data.error}</Notice> : data && data.shows.length ? (
        <>
          <div className="show-grid">
            {data.shows.map((show) => <ShowCard key={show.id} show={show} />)}
          </div>
          {data.totalPages > 1 && (
            <nav className="pagination" aria-label="Pages">
              <button type="button" className="button button-secondary button-sm" disabled={page <= 1} onClick={() => apply(activeQuery, page - 1)}>Previous</button>
              <span>Page {page} of {data.totalPages}</span>
              <button type="button" className="button button-secondary button-sm" disabled={page >= data.totalPages} onClick={() => apply(activeQuery, page + 1)}>Next</button>
            </nav>
          )}
        </>
      ) : (
        <EmptyState title="No shows found">Check the spelling or try a different title.</EmptyState>
      )}
    </div>
  );
}
