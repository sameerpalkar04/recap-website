import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Recap } from '../api/recaps';
import { getSharedRecap } from '../api/recaps';
import type { ShowDetails } from '../api/tmdb';
import { fetchShowDetails, getBackdropUrl } from '../api/tmdb';
import RecapView from './RecapView';
import { EmptyState, Loader } from './ui';

export default function SharedRecapPage() {
  const { recapId = '' } = useParams();
  const [recap, setRecap] = useState<Recap | null>(null);
  const [show, setShow] = useState<ShowDetails | undefined>();
  const [error, setError] = useState('');

  useEffect(() => {
    getSharedRecap(recapId)
      .then((loaded) => {
        setRecap(loaded);
        document.title = `${loaded.show} recap · Afterword`;
        if (loaded.tmdbId) fetchShowDetails(loaded.tmdbId).then(setShow).catch(() => undefined);
      })
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : 'This recap is unavailable.'));
    return () => { document.title = 'Afterword · TV recaps'; };
  }, [recapId]);

  if (error) {
    return <div className="container page"><EmptyState title="Recap unavailable" action={<Link className="button button-primary" to="/shows">Make your own recap</Link>}>{error}</EmptyState></div>;
  }
  if (!recap) return <div className="container page"><Loader label="Loading recap" /></div>;

  const backdrop = getBackdropUrl(show?.backdrop_path);
  return (
    <div className="shared-page">
      {backdrop && <div className="shared-backdrop" style={{ backgroundImage: `url(${backdrop})` }} aria-hidden="true" />}
      <div className="container container-narrow page">
        <p className="eyebrow">{recap.sharedBy ? `Shared by ${recap.sharedBy}` : 'Shared recap'}</p>
        <div className="panel">
          <RecapView recap={recap} show={show} />
        </div>
        <div className="shared-cta">
          <p>Need a recap for something else you’re watching?</p>
          <Link className="button button-primary" to={recap.tmdbId ? `/show/${recap.tmdbId}` : '/shows'}>Make your own recap</Link>
        </div>
      </div>
    </div>
  );
}
