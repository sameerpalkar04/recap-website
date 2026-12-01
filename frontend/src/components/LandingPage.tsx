import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { TVShow } from '../api/tmdb';
import { fetchPopularShows, fetchTrendingShows, getBackdropUrl, peekPopularShowPage, peekTrendingShows, showPath, yearOf } from '../api/tmdb';
import ShowAutocomplete from './ShowAutocomplete';
import ShowCard from './ShowCard';
import ContinueWatching from './ContinueWatching';
import { Notice } from './ui';

const SLIDE_MS = 6000;

function Hero({ shows }: { shows: TVShow[] }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const slides = shows.filter((show) => show.backdrop_path).slice(0, 5);
  const count = slides.length;
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const go = useCallback((next: number) => setIndex(((next % count) + count) % count), [count]);

  useEffect(() => {
    if (count < 2 || paused || reducedMotion) return;
    const timer = window.setTimeout(() => go(index + 1), SLIDE_MS);
    return () => window.clearTimeout(timer);
  }, [index, count, paused, reducedMotion, go]);

  const current = slides[index] ?? null;

  return (
    <section
      className="hero"
      aria-roledescription="carousel"
      aria-label="Trending shows"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {slides.map((show, slideIndex) => (
        <img
          key={show.id}
          className={`hero-slide ${slideIndex === index ? 'visible' : ''}`}
          src={getBackdropUrl(show.backdrop_path, 'w1280') ?? ''}
          alt=""
          aria-hidden="true"
          loading={slideIndex === 0 ? 'eager' : 'lazy'}
        />
      ))}
      <div className="hero-scrim" aria-hidden="true" />

      <div className="container hero-inner">
        <div className="hero-copy">
          <h1>Catch up without spoilers</h1>
          <p className="hero-lede">Recaps up to the episode you’re on.</p>
          <div className="hero-search" role="search">
            <div className="hero-search-field">
              <Search size={18} className="hero-search-icon" aria-hidden="true" />
              <ShowAutocomplete
                query={query}
                onQueryChange={setQuery}
                onSelect={(show) => navigate(showPath(show))}
                onSearch={(term) => navigate(`/shows?q=${encodeURIComponent(term)}`)}
                placeholder="Search shows"
                ariaLabel="Search shows"
                inputClassName="input-lg"
              />
            </div>
            <button type="button" className="button button-primary button-lg" onClick={() => navigate(query.trim() ? `/shows?q=${encodeURIComponent(query.trim())}` : '/shows')}>
              Search
            </button>
          </div>
        </div>

        {current && (
          <div className="hero-footer">
            <div className="hero-now" aria-live="polite">
              <strong>{current.name}</strong>
              <span className="tabular">{[yearOf(current.first_air_date), current.vote_average ? `★ ${current.vote_average.toFixed(1)}` : ''].filter(Boolean).join(' · ')}</span>
              <Link to={showPath(current)}>Get recap →</Link>
            </div>
            {count > 1 && (
              <div className="hero-controls">
                <div className={`hero-progress ${paused || reducedMotion ? 'paused' : ''}`} role="tablist" aria-label="Choose a show">
                  {slides.map((show, slideIndex) => (
                    <button
                      key={`${show.id}-${slideIndex === index ? index : 'idle'}`}
                      type="button"
                      role="tab"
                      aria-selected={slideIndex === index}
                      aria-label={show.name}
                      className={slideIndex < index ? 'done' : slideIndex === index ? 'current' : ''}
                      onClick={() => go(slideIndex)}
                    >
                      <span><i /></span>
                    </button>
                  ))}
                </div>
                <button type="button" className="round-button" aria-label="Previous show" onClick={() => go(index - 1)}><ChevronLeft size={18} /></button>
                <button type="button" className="round-button" aria-label="Next show" onClick={() => go(index + 1)}><ChevronRight size={18} /></button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function PopularSkeleton() {
  return (
    <div className="show-grid" aria-busy="true" aria-label="Loading shows">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} style={{ display: 'grid', gap: 10 }}>
          <div className="skeleton" style={{ aspectRatio: '2 / 3', borderRadius: 12 }} />
          <div className="skeleton" style={{ height: 14, width: '70%' }} />
        </div>
      ))}
    </div>
  );
}

export default function LandingPage() {
  // Start from cached data when coming back to this page, so nothing flashes or jumps.
  const [trending, setTrending] = useState<TVShow[]>(() => peekTrendingShows() ?? []);
  const [popular, setPopular] = useState<TVShow[]>(() => peekPopularShowPage()?.results ?? []);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() => (peekPopularShowPage() ? 'ready' : 'loading'));

  useEffect(() => {
    Promise.allSettled([fetchTrendingShows(), fetchPopularShows()]).then(([trendingResult, popularResult]) => {
      if (trendingResult.status === 'fulfilled') setTrending(trendingResult.value);
      if (popularResult.status === 'fulfilled') setPopular(popularResult.value);
      setStatus(trendingResult.status === 'rejected' && popularResult.status === 'rejected' ? 'error' : 'ready');
    });
  }, []);

  return (
    <div className="landing">
      <Hero shows={trending.length ? trending : popular} />
      <ContinueWatching />
      <section className="container landing-section">
        <div className="section-heading">
          <h2>Popular</h2>
          <Link to="/shows" className="link-accent">See all</Link>
        </div>
        {status === 'loading' && <PopularSkeleton />}
        {status === 'error' && <Notice>Shows couldn’t load. Refresh to try again.</Notice>}
        {status === 'ready' && (
          <div className="show-grid show-grid-6">
            {popular.slice(0, 12).map((show) => <ShowCard key={show.id} show={show} />)}
          </div>
        )}
      </section>
    </div>
  );
}
