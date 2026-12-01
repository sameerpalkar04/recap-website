import { remember } from '../cache/recapCache.js';
import { createHttpClient } from './http.js';

const tmdb = createHttpClient('https://api.themoviedb.org/3');
const MINUTE = 60;

function ensureApiKey() {
  if (!process.env.TMDB_API_KEY) {
    const error = new Error('TMDB_API_KEY is not configured');
    error.status = 503;
    error.code = 'MISSING_TMDB_API_KEY';
    throw error;
  }
}

async function get(path, params = {}) {
  ensureApiKey();
  try {
    const { data } = await tmdb.get(path, {
      params: { api_key: process.env.TMDB_API_KEY, language: 'en-US', ...params },
    });
    return data;
  } catch (error) {
    if (error.response?.status === 404) {
      const notFound = new Error('That show could not be found.');
      notFound.status = 404;
      throw notFound;
    }
    throw error;
  }
}

export function getPopularShows(page = 1) {
  return remember(`tmdb:popular:${page}`, 30 * MINUTE, () => get('/tv/popular', { page }));
}

export function getTopRatedShows(page = 1) {
  return remember(`tmdb:top-rated:${page}`, 6 * 60 * MINUTE, () => get('/tv/top_rated', { page }));
}

/** The shows the most people have rated: a good list of well-known shows to fuzzy-match against. */
export function getMostRatedShows(page = 1) {
  return remember(`tmdb:most-rated:${page}`, 24 * 60 * MINUTE, () => get('/discover/tv', { page, sort_by: 'vote_count.desc' }));
}

export function getTrendingShows() {
  return remember('tmdb:trending', 30 * MINUTE, () => get('/trending/tv/week'));
}

export function searchShows(query, page = 1) {
  const key = `tmdb:search:${query.toLocaleLowerCase().replace(/\s+/g, ' ')}:${page}`;
  return remember(key, 60 * MINUTE, () => get('/search/tv', { query, page }));
}

export function getShowDetails(tmdbId) {
  return remember(`tmdb:show:${tmdbId}`, 6 * 60 * MINUTE, () => loadShowDetails(tmdbId));
}

async function loadShowDetails(tmdbId) {
  const data = await get(`/tv/${tmdbId}`, { append_to_response: 'external_ids' });
  return {
    id: data.id,
    name: data.name,
    overview: data.overview,
    poster_path: data.poster_path,
    backdrop_path: data.backdrop_path,
    first_air_date: data.first_air_date,
    last_air_date: data.last_air_date,
    status: data.status,
    vote_average: data.vote_average,
    genres: (data.genres ?? []).map((genre) => genre.name),
    networks: (data.networks ?? []).map((network) => network.name),
    number_of_seasons: data.number_of_seasons,
    number_of_episodes: data.number_of_episodes,
    seasons: (data.seasons ?? [])
      .filter((season) => season.season_number > 0 && season.episode_count > 0)
      .map((season) => ({
        season_number: season.season_number,
        name: season.name,
        episode_count: season.episode_count,
        air_date: season.air_date,
      })),
    external_ids: {
      imdb_id: data.external_ids?.imdb_id ?? null,
      tvdb_id: data.external_ids?.tvdb_id ?? null,
    },
  };
}

export function getSeasonEpisodes(tmdbId, seasonNo) {
  return remember(`tmdb:season:${tmdbId}:${seasonNo}`, 6 * 60 * MINUTE, async () => {
    const data = await get(`/tv/${tmdbId}/season/${seasonNo}`);
    return {
      season_number: data.season_number,
      episodes: (data.episodes ?? []).map((episode) => ({
        episode_number: episode.episode_number,
        name: episode.name,
        air_date: episode.air_date,
        runtime: episode.runtime,
        still_path: episode.still_path,
      })),
    };
  });
}

/** Main cast with their character names, for matching people mentioned in recaps. */
export function getShowCast(tmdbId) {
  return remember(`tmdb:cast:${tmdbId}`, 24 * 60 * MINUTE, async () => {
    const data = await get(`/tv/${tmdbId}/aggregate_credits`);
    return (data.cast ?? []).slice(0, 40).map((person) => ({
      name: person.name,
      character: person.roles?.[0]?.character ?? '',
      profile_path: person.profile_path,
      episode_count: person.total_episode_count,
    })).filter((person) => person.character);
  });
}
