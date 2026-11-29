import { remember } from '../cache/recapCache.js';
import { createHttpClient } from './http.js';
import { getShowDetails } from './tmdbClient.js';

const tvmaze = createHttpClient('https://api.tvmaze.com');
const SIX_HOURS = 6 * 60 * 60;

async function lookup(params) {
  try {
    const { data } = await tvmaze.get('/lookup/shows', { params });
    return data?.id ? data : null;
  } catch (error) {
    if (error.response?.status === 404) return null;
    throw error;
  }
}

/**
 * Finds the TVmaze show for a request. A TMDB id is matched exactly through
 * IMDb or TheTVDB ids, so shows that share a title are never confused.
 * A bare name is only used as a last resort.
 */
export function resolveShow({ tmdbId, name }) {
  const key = tmdbId ? `tvmaze:resolve:tmdb:${tmdbId}` : `tvmaze:resolve:name:${name.toLocaleLowerCase()}`;
  return remember(key, SIX_HOURS, () => findShow({ tmdbId, name }));
}

async function findShow({ tmdbId, name }) {
  let show = null;
  if (tmdbId) {
    const details = await getShowDetails(tmdbId);
    const { imdb_id: imdb, tvdb_id: tvdb } = details.external_ids;
    if (imdb) show = await lookup({ imdb });
    if (!show && tvdb) show = await lookup({ thetvdb: tvdb });
    name = name || details.name;
  }
  if (!show && name) {
    try {
      ({ data: show } = await tvmaze.get('/singlesearch/shows', { params: { q: name } }));
    } catch (error) {
      if (error.response?.status !== 404) throw error;
    }
  }
  if (!show?.id) {
    const error = new Error(`Episode data for ${name || 'this show'} is not available.`);
    error.status = 404;
    throw error;
  }

  return { id: show.id, name: show.name };
}

function isBefore(episode, season, number) {
  return episode.season < season || (episode.season === season && episode.number <= number);
}

function allEpisodes(tvmazeId) {
  return remember(`tvmaze:episodes:${tvmazeId}`, SIX_HOURS, async () => {
    const { data } = await tvmaze.get(`/shows/${tvmazeId}/episodes`);
    return (data ?? []).map(({ season, number, name, summary }) => ({ season, number, name, summary }));
  });
}

export async function fetchEpisodes(tvmazeId, { from, to }) {
  return (await allEpisodes(tvmazeId))
    .filter((episode) => episode.number != null && isBefore(episode, to.season, to.episode))
    .filter((episode) => !from || !isBefore(episode, from.season, from.episode - 1))
    .map((episode) => ({
      season: episode.season,
      number: episode.number,
      name: episode.name,
      summary: episode.summary?.replace(/<[^>]*>/g, '').trim() || 'No summary available.',
    }));
}
