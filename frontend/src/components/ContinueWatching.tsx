import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { WatchProgress } from '../api/progress';
import { listProgress } from '../api/progress';
import { getPosterUrl } from '../api/tmdb';
import { useAuth } from '../auth';
import { Poster } from './ui';

/** Home page row of shows you're part-way through, with how many episodes have aired since your place. */
export default function ContinueWatching() {
  const { user } = useAuth();
  const [items, setItems] = useState<WatchProgress[] | null>(null);

  useEffect(() => {
    if (!user) { setItems(null); return; }
    let active = true;
    listProgress().then((progress) => { if (active) setItems(progress); }).catch(() => { if (active) setItems([]); });
    return () => { active = false; };
  }, [user]);

  if (!user || !items?.length) return null;

  return (
    <section className="container landing-section" aria-labelledby="continue-heading">
      <div className="section-heading">
        <h2 id="continue-heading">Continue watching</h2>
      </div>
      <div className="show-grid show-grid-6">
        {items.slice(0, 6).map((item) => (
          <Link key={item.tmdbId} className="show-card continue-card" to={`/show/${item.tmdbId}`}>
            <span className="continue-poster">
              <Poster src={getPosterUrl(item.posterPath)} alt={item.show} />
              {item.newEpisodes > 0 && <span className="continue-badge" title={item.next ? `Next: S${item.next.season} E${item.next.episode}` : undefined}>{item.newEpisodes} new</span>}
            </span>
            <div className="show-card-body">
              <span className="show-card-title">{item.show}</span>
              <span className="show-card-meta">
                {item.newEpisodes > 0 ? `Up to S${item.season} E${item.episode}` : `S${item.season} E${item.episode} · caught up`}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
