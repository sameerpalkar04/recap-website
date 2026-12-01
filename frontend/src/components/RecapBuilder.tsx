import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Bookmark, BookmarkCheck } from 'lucide-react';
import type { EpisodeInfo, ShowDetails } from '../api/tmdb';
import { fetchSeasonEpisodes } from '../api/tmdb';
import type { RecapLength } from '../api/recaps';
import { LENGTH_LABELS } from '../api/recaps';
import type { WatchProgress } from '../api/progress';
import { Spinner } from './ui';

export interface RecapSelection {
  to: { season: number; episode: number };
  from: { season: number; episode: number } | null;
  length: RecapLength;
}

interface Props {
  show: ShowDetails;
  loading: boolean;
  onSubmit: (selection: RecapSelection) => void;
  /** Signed-in users: the last episode they told us they'd watched. */
  progress?: WatchProgress | null;
  /** Signed-in users: save the chosen "To" episode as where they're up to. */
  onSaveProgress?: (position: { season: number; episode: number }) => Promise<void>;
}

type SeasonEpisodes = { season: number; episodes: EpisodeInfo[] };

const today = new Date().toISOString().slice(0, 10);
const hasAired = (episode: EpisodeInfo) => Boolean(episode.air_date && episode.air_date <= today);
const storageKey = (id: number) => `afterword:range:${id}`;
const keyOf = (season: number, episode: number) => `${season}-${episode}`;
const parseKey = (key: string) => { const [season, episode] = key.split('-').map(Number); return { season, episode }; };

function readSaved(id: number): { from?: string; to?: string; length?: RecapLength } | null {
  try { return JSON.parse(localStorage.getItem(storageKey(id)) || 'null'); } catch { return null; }
}

/** Loads every season's episode list (cached per season) so both pickers can list them all. */
function useAllEpisodes(show: ShowDetails) {
  const [data, setData] = useState<{ id: number; seasons: SeasonEpisodes[] } | null>(null);
  useEffect(() => {
    let active = true;
    Promise.all(show.seasons.map((season) =>
      fetchSeasonEpisodes(show.id, season.season_number)
        .then((episodes) => ({ season: season.season_number, episodes }))
        .catch(() => ({
          // Fall back to numbered episodes if one season fails to load.
          season: season.season_number,
          episodes: Array.from({ length: season.episode_count }, (_, index) => ({ episode_number: index + 1, name: `Episode ${index + 1}`, air_date: season.air_date, runtime: null })),
        })),
    )).then((seasons) => { if (active) setData({ id: show.id, seasons }); });
    return () => { active = false; };
  }, [show]);
  return data?.id === show.id ? data.seasons : null;
}

interface PickerProps {
  id: string;
  name: string;
  seasons: SeasonEpisodes[] | null;
  value: string | null;
  /** Which aired episode to select when the season changes: the first (for "From") or the last (for "To"). */
  edge: 'first' | 'last';
  onChange: (key: string) => void;
}

/** A season dropdown plus an episode dropdown for that season, so no list gets very long. */
function EpisodePicker({ id, name, seasons, value, edge, onChange }: PickerProps) {
  const current = value ? parseKey(value) : null;
  const season = seasons?.find((s) => s.season === current?.season) ?? null;

  function selectSeason(seasonNumber: number) {
    const next = seasons?.find((s) => s.season === seasonNumber);
    const airedEpisodes = next?.episodes.filter(hasAired) ?? [];
    const episode = edge === 'first' ? airedEpisodes[0] : airedEpisodes.at(-1);
    if (next && episode) onChange(keyOf(next.season, episode.episode_number));
  }

  return (
    <div className="range-pair">
      <select id={id} className="range-select range-season" aria-label={`${name} season`} value={current?.season ?? ''} disabled={!seasons} onChange={(event) => selectSeason(Number(event.target.value))}>
        {!seasons
          ? <option value="">Loading…</option>
          : seasons.map((s) => (
            <option key={s.season} value={s.season} disabled={!s.episodes.some(hasAired)}>
              {s.season === 0 ? 'Specials' : `Season ${s.season}`}
            </option>
          ))}
      </select>
      <select id={`${id}-episode`} className="range-select range-episode" aria-label={`${name} episode`} value={value ?? ''} disabled={!season} onChange={(event) => onChange(event.target.value)}>
        {!season
          ? <option value="">Loading episodes…</option>
          : season.episodes.map((episode) => (
            <option key={episode.episode_number} value={keyOf(season.season, episode.episode_number)} disabled={!hasAired(episode)}>
              {`E${episode.episode_number} · ${episode.name}${hasAired(episode) ? '' : ' (not aired)'}`}
            </option>
          ))}
      </select>
    </div>
  );
}

export default function RecapBuilder({ show, loading, onSubmit, progress = null, onSaveProgress }: Props) {
  const seasons = useAllEpisodes(show);
  const saved = useMemo(() => readSaved(show.id), [show.id]);
  const progressKey = progress ? keyOf(progress.season, progress.episode) : null;
  // Where you're up to wins over the last range you picked on this device.
  const [from, setFrom] = useState<string | null>(progressKey ? null : saved?.from ?? null);
  const [to, setTo] = useState<string | null>(progressKey ?? saved?.to ?? null);
  const [length, setLength] = useState<RecapLength>(saved?.length ?? 'standard');
  const [savingProgress, setSavingProgress] = useState(false);

  // Ordered list of every aired episode, used for defaults, validation and counting.
  const aired = useMemo(() => (seasons ?? []).flatMap((s) => s.episodes.filter(hasAired).map((e) => keyOf(s.season, e.episode_number))), [seasons]);
  const firstKey = aired[0] ?? null;
  const lastKey = aired.at(-1) ?? null;
  const fromKey = from && aired.includes(from) ? from : firstKey;
  const toKey = to && aired.includes(to) ? to : lastKey;
  const fromIndex = fromKey ? aired.indexOf(fromKey) : -1;
  const toIndex = toKey ? aired.indexOf(toKey) : -1;
  const invalid = fromIndex > toIndex;
  const count = invalid || fromIndex < 0 ? 0 : toIndex - fromIndex + 1;
  const start = fromKey ? parseKey(fromKey) : null;
  const end = toKey ? parseKey(toKey) : null;
  const seasonSpan = start && end && !invalid ? end.season - start.season + 1 : 0;

  // "Since last time": you've moved past your saved place, so offer to recap only the new stretch.
  const progressIndex = progressKey ? aired.indexOf(progressKey) : -1;
  const sinceKey = progressIndex >= 0 ? aired[progressIndex + 1] ?? null : null;
  const sinceCount = sinceKey && toIndex > progressIndex ? toIndex - progressIndex : 0;
  const sinceActive = Boolean(sinceKey) && fromKey === sinceKey;
  const atProgress = Boolean(progressKey) && toKey === progressKey;
  const progressLabel = progress && seasons
    ? (() => {
      const name = seasons.find((s) => s.season === progress.season)?.episodes.find((e) => e.episode_number === progress.episode)?.name;
      return `S${progress.season} E${progress.episode}${name ? ` · ${name}` : ''}`;
    })()
    : null;

  async function saveProgress() {
    if (!end || !onSaveProgress || savingProgress) return;
    setSavingProgress(true);
    try { await onSaveProgress(end); } finally { setSavingProgress(false); }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || !start || !end || invalid) return;
    try { localStorage.setItem(storageKey(show.id), JSON.stringify({ from: fromKey, to: toKey, length })); } catch { /* storage unavailable */ }
    onSubmit({ from: fromKey === firstKey ? null : start, to: end, length });
  }

  if (!show.seasons.length) return <p className="muted">Episode information isn’t available for this show yet.</p>;

  return (
    <form className="range-form" onSubmit={handleSubmit} aria-label="Choose episodes to recap">
      {progress && progressLabel && (
        <div className="progress-banner" role="status">
          <BookmarkCheck size={18} aria-hidden="true" />
          <span>
            {atProgress
              ? <>You’re up to <strong>{progressLabel}</strong>. Watched more since? Pick your new episode under “To”.</>
              : toIndex > progressIndex
                ? <>Last time you were up to <strong>{progressLabel}</strong>.</>
                : <>You’re up to <strong>{progressLabel}</strong>. This recap stops before that.</>}
          </span>
        </div>
      )}
      <div className="range-fields">
        <div className="field range-field">
          <div className="field-head">
            <label htmlFor="range-from">From</label>
            <button type="button" className="text-button range-reset" onClick={() => setFrom(firstKey)} disabled={!seasons || fromKey === firstKey}>
              From the beginning
            </button>
          </div>
          <EpisodePicker id="range-from" name="From" seasons={seasons} value={fromKey} edge="first" onChange={setFrom} />
        </div>
        <span className="range-arrow" aria-hidden="true"><ArrowRight size={20} /></span>
        <div className="field range-field">
          <div className="field-head">
            <label htmlFor="range-to">To (last episode you watched)</label>
            {onSaveProgress && end && !invalid && (
              <button type="button" className="text-button range-reset" onClick={saveProgress} disabled={!seasons || atProgress || savingProgress} title="Remember this as the last episode you watched">
                {atProgress ? <><BookmarkCheck size={14} aria-hidden="true" /> Your place</> : <><Bookmark size={14} aria-hidden="true" /> {savingProgress ? 'Saving…' : 'Save my place'}</>}
              </button>
            )}
          </div>
          <EpisodePicker id="range-to" name="To" seasons={seasons} value={toKey} edge="last" onChange={setTo} />
        </div>
      </div>

      {seasons && (
        <div className="range-coverage">
          <div className="season-strip" role="group" aria-label="Seasons covered" style={{ gridTemplateColumns: `repeat(${seasons.length}, minmax(0, 1fr))` }}>
            {seasons.map((season) => {
              const episodes = season.episodes.length || 1;
              let left = 0;
              let width = 0;
              if (start && end && !invalid && season.season >= start.season && season.season <= end.season) {
                const first = season.season === start.season ? start.episode - 1 : 0;
                const last = season.season === end.season ? end.episode : episodes;
                left = (first / episodes) * 100;
                width = (Math.max(0, last - first) / episodes) * 100;
              }
              const airedInSeason = season.episodes.filter(hasAired);
              return (
                <button
                  key={season.season}
                  type="button"
                  className={`season-cell ${width > 0 ? 'covered' : ''}`}
                  disabled={!airedInSeason.length}
                  aria-label={`Recap season ${season.season} only`}
                  title={`Season ${season.season}`}
                  onClick={() => {
                    setFrom(keyOf(season.season, airedInSeason[0].episode_number));
                    setTo(keyOf(season.season, airedInSeason.at(-1)!.episode_number));
                  }}
                >
                  <span className="season-bar"><i style={{ left: `${left}%`, width: `${width}%` }} /></span>
                  <span className="season-label">S{season.season}</span>
                </button>
              );
            })}
          </div>
          {sinceKey && sinceCount > 0 && (
            <label className="since-toggle">
              <input type="checkbox" checked={sinceActive} onChange={(event) => setFrom(event.target.checked ? sinceKey : firstKey)} />
              <span>Only what’s new since last time <span className="muted">({sinceCount} episode{sinceCount === 1 ? '' : 's'}, from S{parseKey(sinceKey).season} E{parseKey(sinceKey).episode})</span></span>
            </label>
          )}
          <p className="range-summary" aria-live="polite">
            {invalid
              ? <span className="field-hint error">“From” must come before “To”.</span>
              : start && end && `${count} episode${count === 1 ? '' : 's'} across ${seasonSpan} season${seasonSpan === 1 ? '' : 's'} · S${start.season} E${start.episode} to S${end.season} E${end.episode}`}
          </p>
        </div>
      )}

      <div className="range-actions">
        <div className="segmented range-detail" role="radiogroup" aria-label="Detail">
          {(Object.keys(LENGTH_LABELS) as RecapLength[]).map((option) => (
            <button type="button" key={option} role="radio" aria-checked={length === option} className={length === option ? 'active' : ''} onClick={() => setLength(option)}>
              {LENGTH_LABELS[option]}
            </button>
          ))}
        </div>
        <button type="submit" className="button button-primary button-lg" disabled={loading || !seasons || invalid || !count}>
          {loading && <Spinner size={16} />}
          {loading ? 'Writing your recap…' : 'Write my recap'}
        </button>
      </div>
    </form>
  );
}
