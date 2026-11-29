import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import ShowCard from './ShowCard';
import ShowAutocomplete from './ShowAutocomplete';
import { fetchPopularShowPage, searchShows, showPath } from '../api/tmdb';
import type { TVShow } from '../api/tmdb';
import { EmptyState, Loader, Notice, PageHeader } from './ui';

export default function ShowsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeQuery = searchParams.get('q')?.trim() ?? '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const [query, setQuery] = useState(activeQuery);
  const [data, setData] = useState<{ key: string; shows: TVShow[]; totalPages: number; error: string } | null>(null);
  const key = `${activeQuery}|${page}`;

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

      {loading ? <Loader label="Loading shows" /> : data?.error ? <Notice>{data.error}</Notice> : data && data.shows.length ? (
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
