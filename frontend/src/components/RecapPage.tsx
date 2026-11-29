import { useEffect, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import type { Recap } from '../api/recaps';
import { getSavedRecap } from '../api/recaps';
import type { ShowDetails } from '../api/tmdb';
import { fetchShowDetails, getPosterUrl } from '../api/tmdb';
import { useAuth } from '../auth';
import RecapView from './RecapView';
import { BackButton, EmptyState, Poster } from './ui';

/** One saved recap from the signed-in user's library. */
export default function RecapPage() {
  const { recapId = '' } = useParams();
  const [params] = useSearchParams();
  const { user, status } = useAuth();
  const [recap, setRecap] = useState<Recap | null>(null);
  const [show, setShow] = useState<ShowDetails | undefined>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    let active = true;
    getSavedRecap(recapId)
      .then((loaded) => {
        if (!active) return;
        setRecap(loaded);
        document.title = `${loaded.show} recap · Afterword`;
        if (loaded.tmdbId) fetchShowDetails(loaded.tmdbId).then((details) => { if (active) setShow(details); }).catch(() => undefined);
      })
      .catch((loadError: unknown) => { if (active) setError(loadError instanceof Error ? loadError.message : 'Recap not found.'); });
    return () => { active = false; document.title = 'Afterword · TV recaps'; };
  }, [recapId, user]);

  if (status === 'checking') return <div className="container page"><div className="skeleton" style={{ height: 320, borderRadius: 16 }} /></div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(`/recaps/${recapId}`)}`} replace />;

  if (error) {
    return (
      <div className="container page">
        <BackButton label="Back to My recaps" fallback="/recaps" />
        <EmptyState title="Recap not found" action={<Link className="button button-primary" to="/recaps">Open My recaps</Link>}>{error}</EmptyState>
      </div>
    );
  }

  return (
    <div className="container container-narrow page">
      <BackButton label="Back to My recaps" fallback="/recaps" />
      {!recap ? (
        <div aria-busy="true" style={{ display: 'grid', gap: 16, marginTop: 16 }}>
          <div className="skeleton" style={{ height: 32, width: '55%' }} />
          <div className="skeleton" style={{ height: 240, borderRadius: 16 }} />
        </div>
      ) : (
        <>
          <div className="saved-recap-show">
            <Poster src={getPosterUrl(show?.poster_path, 'w185')} alt="" />
            <div>
              {recap.tmdbId ? <Link to={`/show/${recap.tmdbId}`} className="saved-recap-title">{recap.show}</Link> : <span className="saved-recap-title">{recap.show}</span>}
            </div>
          </div>
          <RecapView
            recap={recap}
            show={show}
            canShare
            savedNote="saved to your library"
            autoPlay={params.get('play') === '1'}
            onChange={(updated) => setRecap((current) => (current ? { ...current, ...updated } : updated))}
          />
        </>
      )}
    </div>
  );
}
