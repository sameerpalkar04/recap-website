import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import type { ShowDetails } from '../api/tmdb';
import { fetchShowByName, fetchShowDetails, getPosterUrl, yearOf } from '../api/tmdb';
import type { Recap } from '../api/recaps';
import { generateRecap } from '../api/recaps';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import type { WatchProgress } from '../api/progress';
import { getProgress, saveProgress } from '../api/progress';
import RecapBuilder from './RecapBuilder';
import type { RecapSelection } from './RecapBuilder';
import RecapView from './RecapView';
import UsageMeter from './UsageMeter';
import { BackButton, EmptyState, Notice, Poster, useElapsed } from './ui';

/** How many episodes and seasons a selection covers, for the progress panel. */
function selectionSize(show: ShowDetails, selection: RecapSelection) {
  const start = selection.from ?? { season: show.seasons[0]?.season_number ?? 1, episode: 1 };
  let episodes = 0;
  for (const season of show.seasons) {
    const n = season.season_number;
    if (n < start.season || n > selection.to.season) continue;
    const first = n === start.season ? start.episode : 1;
    const last = n === selection.to.season ? selection.to.episode : season.episode_count;
    episodes += Math.max(0, last - first + 1);
  }
  return { episodes, seasons: selection.to.season - start.season + 1 };
}

function RecapProgress({ showName, size }: { showName: string; size: { episodes: number; seasons: number } }) {
  const elapsed = useElapsed(true);
  const step = elapsed < 4 ? 0 : elapsed < 12 ? 1 : 2;
  const steps = [
    `Read ${size.episodes} episode ${size.episodes === 1 ? 'summary' : 'summaries'}`,
    'Following the main plot threads',
    size.seasons === 1 ? 'Writing the chapter' : `Writing chapters for ${size.seasons} seasons`,
  ];
  // Eases toward 92% so the bar never claims to be finished before it is.
  const percent = Math.min(92, Math.round((1 - Math.exp(-elapsed / 14)) * 100));
  return (
    <div className="panel recap-progress" role="status" aria-live="polite">
      <div className="recap-progress-head">
        <h2>Writing your recap of {showName}</h2>
        <span>{elapsed} s</span>
      </div>
      <div className="progress-track" aria-hidden="true"><div className="progress-fill" style={{ width: `${percent}%` }} /></div>
      <ol>
        {steps.map((label, index) => (
          <li key={label} className={index < step ? 'done' : index === step ? 'current' : ''}>
            <span className="step-dot" aria-hidden="true">{index < step && <Check size={12} strokeWidth={3} />}</span>
            {label}
          </li>
        ))}
      </ol>
      {elapsed > 45 && <p className="muted small">Taking longer than usual. Hang tight.</p>}
    </div>
  );
}

function GuestLimitCard({ next }: { next: string }) {
  const query = `?next=${encodeURIComponent(next)}`;
  return (
    <section className="panel guest-limit" role="alert">
      <h2>You’ve used your free recap</h2>
      <p>Sign in to keep going. Your recaps are saved and you can share them.</p>
      <div className="guest-limit-actions">
        <Link className="button button-primary" to={`/signup${query}`}>Create account</Link>
        <a className="button button-google" href={`/api/auth/google?flow=signup&next=${encodeURIComponent(next)}`}>Continue with Google</a>
      </div>
      <p className="guest-limit-signin">Have an account? <Link to={`/login${query}`}>Sign in</Link></p>
    </section>
  );
}

function ShowSkeleton() {
  return (
    <div className="container page" aria-busy="true" aria-label="Loading show">
      <div className="skeleton" style={{ height: 20, width: 120, marginBottom: 16 }} />
      <div className="show-header">
        <div className="skeleton" style={{ width: 168, aspectRatio: '2 / 3', borderRadius: 12 }} />
        <div className="show-header-text" style={{ gap: 14 }}>
          <div className="skeleton" style={{ height: 40, width: '40%', borderRadius: 8 }} />
          <div className="skeleton" style={{ height: 14, width: '55%' }} />
          <div className="skeleton" style={{ height: 14, width: '85%', marginTop: 10 }} />
          <div className="skeleton" style={{ height: 14, width: '75%' }} />
        </div>
      </div>
      <div className="skeleton" style={{ height: 220, borderRadius: 16 }} />
    </div>
  );
}

export default function ShowPage() {
  const { showId = '' } = useParams<{ showId: string }>();
  const navigate = useNavigate();
  const { user, status: authStatus } = useAuth();
  const toast = useToast();
  const numericId = /^\d+$/.test(showId) ? Number(showId) : null;

  const [show, setShow] = useState<ShowDetails | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState<{ episodes: number; seasons: number } | null>(null);
  const [requestError, setRequestError] = useState('');
  const [guestLimited, setGuestLimited] = useState(false);
  const [result, setResult] = useState<{ recap: Recap; persisted: boolean; guestRecapsLeft: number | null } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  // undefined while loading; null when there's none (or you're signed out).
  const [progress, setProgress] = useState<WatchProgress | null | undefined>(undefined);

  useEffect(() => {
    if (!numericId || authStatus === 'checking') return;
    if (!user) { setProgress(null); return; }
    let active = true;
    setProgress(undefined);
    getProgress(numericId).then((value) => { if (active) setProgress(value); }).catch(() => { if (active) setProgress(null); });
    return () => { active = false; };
  }, [numericId, user, authStatus]);

  async function handleSaveProgress(position: { season: number; episode: number }) {
    if (!show) return;
    try {
      setProgress(await saveProgress(show.id, show.name, position));
      toast(`Saved: you’re up to S${position.season} E${position.episode}.`);
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Couldn’t save your place.');
    }
  }

  // Older links used the show name; resolve those to the TMDB id.
  useEffect(() => {
    if (numericId) return;
    let active = true;
    fetchShowByName(decodeURIComponent(showId).replace(/-/g, ' '))
      .then((match) => {
        if (!active) return;
        if (match) navigate(`/show/${match.id}`, { replace: true });
        else setLoadError('We couldn’t find that show.');
      })
      .catch(() => { if (active) setLoadError('We couldn’t find that show.'); });
    return () => { active = false; };
  }, [numericId, showId, navigate]);

  useEffect(() => {
    if (!numericId) return;
    let active = true;
    setShow(null);
    setResult(null);
    setLoadError('');
    fetchShowDetails(numericId)
      .then((details) => { if (active) setShow(details); })
      .catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : 'Could not load this show.'); });
    return () => { active = false; };
  }, [numericId]);

  useEffect(() => {
    if (show) document.title = `${show.name} · Afterword`;
    return () => { document.title = 'Afterword · TV recaps'; };
  }, [show]);

  async function handleGenerate(selection: RecapSelection) {
    if (!show) return;
    setPending(selectionSize(show, selection));
    setRequestError('');
    setGuestLimited(false);
    setResult(null);
    window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    try {
      const response = await generateRecap({ tmdbId: show.id, show: show.name, ...selection });
      setResult({ recap: response.recap, persisted: response.persisted, guestRecapsLeft: response.guestRecapsLeft });
      // The server moves your place forward after a recap; pick that up quietly.
      if (user) getProgress(show.id).then((value) => setProgress(value)).catch(() => undefined);
    } catch (error) {
      if ((error as { code?: string }).code === 'GUEST_LIMIT') setGuestLimited(true);
      else setRequestError(error instanceof Error ? error.message : 'Could not write the recap.');
    } finally {
      setPending(null);
    }
  }

  if (loadError) {
    return (
      <div className="container page">
        <BackButton label="Back to Browse" />
        <EmptyState title="Show not available" action={<Link className="button button-secondary" to="/shows">Browse shows</Link>}>{loadError}</EmptyState>
      </div>
    );
  }
  if (!show || progress === undefined) return <ShowSkeleton />;

  const years = [yearOf(show.first_air_date), show.status === 'Ended' || show.status === 'Canceled' ? yearOf(show.last_air_date) : 'present'].filter(Boolean).join('–');
  const meta = [
    years,
    `${show.number_of_seasons} ${show.number_of_seasons === 1 ? 'season' : 'seasons'}`,
    `${show.number_of_episodes} episodes`,
    show.vote_average ? `★ ${show.vote_average.toFixed(1)}` : '',
    show.genres.slice(0, 2).join(', '),
    show.networks[0] ?? '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="container page show-page">
      <BackButton label="Back to Browse" />

      <section className="show-header">
        <Poster src={getPosterUrl(show.poster_path, 'w342')} alt={`${show.name} poster`} />
        <div className="show-header-text">
          <h1>{show.name}</h1>
          <p className="show-meta">{meta}</p>
          {show.overview && <p className="show-overview">{show.overview}</p>}
        </div>
      </section>

      <section className="panel range-panel" aria-labelledby="range-heading">
        <h2 id="range-heading" className="panel-title">Choose episodes</h2>
        <RecapBuilder
          key={show.id} // progress has loaded by now; later changes flow in as props without resetting your picks
          show={show}
          loading={Boolean(pending)}
          onSubmit={handleGenerate}
          progress={progress}
          onSaveProgress={user ? handleSaveProgress : undefined}
        />
        <UsageMeter compact refreshKey={`${user?.id ?? 'guest'}:${pending ? 'pending' : result?.recap.id ?? ''}:${requestError}`} />
      </section>

      <div className="result-column" ref={resultRef}>
        {requestError && <Notice>{requestError}</Notice>}
        {pending && <RecapProgress showName={show.name} size={pending} />}
        {result && !pending && (
          <>
            <RecapView
              recap={result.recap}
              show={show}
              canShare={result.persisted}
              savedNote={result.persisted ? 'saved to your library' : user ? 'couldn’t be saved' : 'guest recap, not saved'}
              onChange={(recap) => setResult((current) => current && { ...current, recap })}
            />
            {!result.persisted && !user && (
              <p className="recap-footnote">
                {result.guestRecapsLeft === 0 ? 'That was your free recap. ' : ''}
                <Link to={`/signup?next=${encodeURIComponent(`/show/${show.id}`)}`}>Create an account</Link> to make more, save and share them.
              </p>
            )}
          </>
        )}
        {guestLimited && !pending && <GuestLimitCard next={`/show/${show.id}`} />}
      </div>
    </div>
  );
}
