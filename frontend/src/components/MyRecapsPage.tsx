import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Play, Search, Trash2 } from 'lucide-react';
import type { Recap } from '../api/recaps';
import { deleteRecap, getSavedRecaps, LENGTH_LABELS, rangeLabel } from '../api/recaps';
import type { ShowDetails } from '../api/tmdb';
import { fetchShowDetails, getPosterUrl } from '../api/tmdb';
import { useAuth } from '../auth';
import { EmptyState, Notice, Poster } from './ui';

const UNDO_MS = 5000;

function useShowPosters(recaps: Recap[]) {
  const [shows, setShows] = useState<Record<number, ShowDetails>>({});
  const ids = useMemo(() => [...new Set(recaps.map((recap) => recap.tmdbId).filter((id): id is number => Boolean(id)))], [recaps]);
  useEffect(() => {
    ids.filter((id) => !shows[id]).slice(0, 30).forEach((id) => {
      fetchShowDetails(id).then((show) => setShows((current) => ({ ...current, [id]: show }))).catch(() => undefined);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  return shows;
}

function LibrarySkeleton() {
  return (
    <ul className="library-grid" aria-busy="true" aria-label="Loading recaps">
      {[0, 1, 2, 3].map((card) => (
        <li className="library-card" key={card}>
          <div className="skeleton library-card-poster" />
          <div className="library-card-body" style={{ gap: 8 }}>
            <div className="skeleton" style={{ height: 14, width: '70%' }} />
            <div className="skeleton" style={{ height: 12, width: '50%' }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });

export default function MyRecapsPage() {
  const { user, status } = useAuth();
  const [recaps, setRecaps] = useState<Recap[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{ recap: Recap; index: number } | null>(null);
  const deleteTimer = useRef<number | undefined>(undefined);
  const shows = useShowPosters(recaps ?? []);

  useEffect(() => {
    if (!user) return;
    getSavedRecaps().then(setRecaps).catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'Couldn’t load your recaps.'));
  }, [user]);

  useEffect(() => {
    document.title = 'My recaps · Afterword';
    return () => { document.title = 'Afterword · TV recaps'; };
  }, []);

  // Commit a pending delete if the page closes before the undo window ends.
  const pendingRef = useRef(pendingDelete);
  pendingRef.current = pendingDelete;
  useEffect(() => () => {
    window.clearTimeout(deleteTimer.current);
    if (pendingRef.current) void deleteRecap(pendingRef.current.recap.id).catch(() => undefined);
  }, []);

  if (status === 'checking') return <div className="container page"><LibrarySkeleton /></div>;
  if (!user) return <Navigate to="/login?next=%2Frecaps" replace />;

  async function commitDelete(target: { recap: Recap; index: number }) {
    try {
      await deleteRecap(target.recap.id);
    } catch (deleteError) {
      // Put it back if the server refused.
      setRecaps((current) => {
        if (!current || current.some((item) => item.id === target.recap.id)) return current;
        const next = current.slice();
        next.splice(target.index, 0, target.recap);
        return next;
      });
      setError(deleteError instanceof Error ? deleteError.message : 'Couldn’t delete that recap.');
    }
  }

  function remove(recap: Recap) {
    if (!recaps) return;
    if (pendingDelete) { window.clearTimeout(deleteTimer.current); void commitDelete(pendingDelete); }
    const target = { recap, index: recaps.findIndex((item) => item.id === recap.id) };
    setRecaps(recaps.filter((item) => item.id !== recap.id));
    setPendingDelete(target);
    deleteTimer.current = window.setTimeout(() => {
      setPendingDelete(null);
      void commitDelete(target);
    }, UNDO_MS);
  }

  function undo() {
    if (!pendingDelete) return;
    window.clearTimeout(deleteTimer.current);
    setRecaps((current) => {
      const next = (current ?? []).slice();
      next.splice(pendingDelete.index, 0, pendingDelete.recap);
      return next;
    });
    setPendingDelete(null);
  }

  const term = filter.trim().toLowerCase();
  const visible = (recaps ?? []).filter((recap) => !term || recap.show.toLowerCase().includes(term));
  const count = recaps?.length ?? 0;

  return (
    <div className="container page">
      <div className="library-head">
        <div>
          <h1>My recaps</h1>
          {recaps && <p>{count === 1 ? '1 saved recap' : `${count} saved recaps`}</p>}
        </div>
        {recaps && count > 0 && (
          <div className="input-icon">
            <Search size={16} aria-hidden="true" />
            <input className="input" type="search" placeholder="Filter by show" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter recaps by show" />
          </div>
        )}
      </div>

      {error && <Notice>{error}</Notice>}
      {!recaps && !error && <LibrarySkeleton />}

      {recaps && count === 0 && (
        <EmptyState title="No recaps yet" action={<Link className="button button-primary" to="/shows">Find a show</Link>}>
          Pick a show and the last episode you watched.
        </EmptyState>
      )}

      {recaps && count > 0 && visible.length === 0 && <p className="muted">No recaps match “{filter}”.</p>}

      {visible.length > 0 && (
        <ul className="library-grid">
          {visible.map((recap) => {
            const show = recap.tmdbId ? shows[recap.tmdbId] : undefined;
            return (
              <li className="library-card" key={recap.id}>
                <Link className="library-card-link" to={`/recaps/${recap.id}`}>
                  <Poster className="library-card-poster" src={getPosterUrl(show?.poster_path, 'w342')} alt="" />
                  <span className="library-card-body">
                    <span className="library-title">{recap.show}</span>
                    <span className="library-meta">{rangeLabel(recap)} · {LENGTH_LABELS[recap.length] ?? 'Standard'}</span>
                    {(recap.fromSeason || recap.shared) && (
                      <span className="library-badges">
                        {recap.fromSeason && <span className="badge badge-accent">Catch-up</span>}
                        {recap.shared && <span className="badge badge-success">Shared</span>}
                      </span>
                    )}
                  </span>
                </Link>
                <div className="library-card-foot">
                  <span className="library-date">{formatDate(recap.generatedAt)}</span>
                  <div className="library-actions">
                    {recap.story && (
                      <Link className="icon-button" to={`/recaps/${recap.id}?play=1`} aria-label={`Play ${recap.show} in story mode`} title="Play story">
                        <Play size={16} style={{ marginLeft: 2 }} />
                      </Link>
                    )}
                    <button type="button" className="icon-button icon-button-danger" aria-label={`Delete recap for ${recap.show}`} title="Delete" onClick={() => remove(recap)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingDelete && (
        <div className="toast" role="status">
          <span>Deleted {pendingDelete.recap.show}</span>
          <button type="button" onClick={undo}>Undo</button>
        </div>
      )}
    </div>
  );
}
