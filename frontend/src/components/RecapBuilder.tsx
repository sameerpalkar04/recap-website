import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import type { EpisodeInfo, ShowDetails } from '../api/tmdb';
import { fetchSeasonEpisodes } from '../api/tmdb';
import type { RecapLength } from '../api/recaps';
import { LENGTH_LABELS } from '../api/recaps';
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

export default function RecapBuilder({ show, loading, onSubmit }: Props) {
  const seasons = useAllEpisodes(show);
  const saved = useMemo(() => readSaved(show.id), [show.id]);
  const [from, setFrom] = useState<string | null>(saved?.from ?? null);
  const [to, setTo] = useState<string | null>(saved?.to ?? null);
  const [length, setLength] = useState<RecapLength>(saved?.length ?? 'standard');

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

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || !start || !end || invalid) return;
    try { localStorage.setItem(storageKey(show.id), JSON.stringify({ from: fromKey, to: toKey, length })); } catch { /* storage unavailable */ }
    onSubmit({ from: fromKey === firstKey ? null : start, to: end, length });
  }

  if (!show.seasons.length) return <p className="muted">Episode information isn’t available for this show yet.</p>;

  const options = (seasons ?? []).map((season) => (
    <optgroup key={season.season} label={`Season ${season.season}`}>
      {season.episodes.map((episode) => (
        <option key={episode.episode_number} value={keyOf(season.season, episode.episode_number)} disabled={!hasAired(episode)}>
          {`S${season.season} E${episode.episode_number} · ${episode.name}${hasAired(episode) ? '' : ' (not aired)'}`}
        </option>
      ))}
    </optgroup>
  ));

  return (
    <form className="range-form" onSubmit={handleSubmit} aria-label="Choose episodes to recap">
      <div className="range-fields">
        <div className="field range-field">
          <div className="field-head">
            <label htmlFor="range-from">From</label>
            <button type="button" className="text-button range-reset" onClick={() => setFrom(firstKey)} disabled={!seasons || fromKey === firstKey}>
              From the beginning
            </button>
          </div>
          <select id="range-from" className="range-select" value={fromKey ?? ''} disabled={!seasons} onChange={(event) => setFrom(event.target.value)}>
            {!seasons ? <option value="">Loading episodes…</option> : options}
          </select>
        </div>
        <span className="range-arrow" aria-hidden="true"><ArrowRight size={20} /></span>
        <div className="field range-field">
          <div className="field-head"><label htmlFor="range-to">To (last episode you watched)</label></div>
          <select id="range-to" className="range-select" value={toKey ?? ''} disabled={!seasons} onChange={(event) => setTo(event.target.value)}>
            {!seasons ? <option value="">Loading episodes…</option> : options}
          </select>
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
